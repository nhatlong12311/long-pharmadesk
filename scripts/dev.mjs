import {createServer} from 'node:http';
import {mkdirSync} from 'node:fs';
import './build.mjs';
import {localDB} from './local-db.mjs';
const {default:worker}=await import('../dist/server/index.js');
mkdirSync('.local',{recursive:true});
const env={DB:localDB('.local/inventory.sqlite'),WARD_CODE:process.env.WARD_CODE,SESSION_KEY:process.env.SESSION_KEY};
const args=process.argv.slice(2);
const port=Number(process.env.PORT||args[args.indexOf('--port')+1])||3000;
createServer(async(req,res)=>{
 try{
   const buffers=[];for await(const data of req)buffers.push(data);
   const payload=Buffer.concat(buffers);
   const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,body:payload.length?payload:undefined});
   const response=await worker.fetch(request,env);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch{res.writeHead(500);res.end();}
}).listen(port,'0.0.0.0');
