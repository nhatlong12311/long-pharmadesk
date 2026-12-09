import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function localDB(path=':memory:'){
 const sqlite=new DatabaseSync(path);
 if(!sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='drugs'").get())
   sqlite.exec(readFileSync(new URL('../drizzle/0000_inventory.sql',import.meta.url),'utf8'));
 if(!sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='daily_reports'").get())
   sqlite.exec(readFileSync(new URL('../drizzle/0001_daily_reports.sql',import.meta.url),'utf8'));
 class Statement{
   constructor(query,args=[]){this.query=query;this.args=args;}
   bind(...args){return new Statement(this.query,args);}
   async all(){return {results:sqlite.prepare(this.query).all(...this.args)};}
   async first(){return sqlite.prepare(this.query).get(...this.args)||null;}
   async run(){const {changes}=sqlite.prepare(this.query).run(...this.args);return {meta:{changes}};}
 }
 return {prepare:s=>new Statement(s),async batch(queries){
   sqlite.exec('BEGIN');try{for(const query of queries)await query.run();sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e;}
 }};
}
