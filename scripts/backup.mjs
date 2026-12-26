import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const source=resolve(process.env.DB_PATH??'demo.sqlite');
const dir=resolve(process.env.BACKUP_DIR??'backups');
mkdirSync(dir,{recursive:true});
const destination=resolve(dir,`igaming-${new Date().toISOString().replace(/[:.]/g,'-')}.sqlite`);
const db=new DatabaseSync(source,{readOnly:true});
try{
 await backup(db,destination);
 const check=new DatabaseSync(destination,{readOnly:true});
 try{if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw new Error('Backup integrity check failed');console.log(destination)}finally{check.close()}
}finally{db.close()}
