import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
const file=p=>readFile(p,'utf8');
const [html,css,js,importer,logic,access,ledger,server,gate,sheet,license]=await Promise.all([
 'src/index.html','src/style.css','src/app.js','src/report.js','src/logic.js','src/access.js','src/ledger.js','src/server.js','src/gate.html',
 'node_modules/@e965/xlsx/dist/xlsx.full.min.js','node_modules/@e965/xlsx/LICENSE'
].map(file));
const shared=logic.replace(/^export /gm,'');
const page=html.replace('/*STYLE*/',()=>css).replace('/*SCRIPT*/',()=>[shared,js,importer].join('\n'));
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',[shared,access,ledger,'const PAGE='+JSON.stringify(page)+';',
 'const GATE='+JSON.stringify(gate)+';', 'const SHEET_READER='+JSON.stringify(sheet+'\n/*\n'+license+'\n*/')+';',server].join('\n'));
await cp('.openai/hosting.json','dist/.openai/hosting.json');
await cp('drizzle','dist/drizzle',{recursive:true});
