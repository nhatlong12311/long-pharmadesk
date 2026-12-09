import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
const file=p=>readFile(p,'utf8');
const [html,css,js,logic,server]=await Promise.all(['src/index.html','src/style.css','src/app.js','src/logic.js','src/server.js'].map(file));
const shared=logic.replace(/^export /gm,'');
const page=html.replace('/*STYLE*/',()=>css).replace('/*SCRIPT*/',()=>shared+'\n'+js);
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',shared+'\nconst PAGE='+JSON.stringify(page)+';\n'+server);
await cp('.openai/hosting.json','dist/.openai/hosting.json');
await cp('drizzle','dist/drizzle',{recursive:true});
