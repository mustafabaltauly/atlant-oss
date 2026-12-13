import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,readdir,copyFile,readFile,writeFile,chmod,stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const validId=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id);
export async function createBackup(source,destination){
 source=resolve(source);destination=resolve(destination);if(source===destination)throw Error('Копия должна храниться отдельно от рабочих данных.');
 await mkdir(dirname(destination),{recursive:true});await mkdir(destination,{mode:0o700});await mkdir(join(destination,'files'),{mode:0o700});
 const database=new DatabaseSync(join(source,'office.sqlite'),{readOnly:true});
 try{await backup(database,join(destination,'office.sqlite'));}finally{database.close();}
 await chmod(join(destination,'office.sqlite'),0o600);
 const snapshot=new DatabaseSync(join(destination,'office.sqlite'),{readOnly:true});
 let files,revision;
 try{files=snapshot.prepare('SELECT id,name,size FROM files').all();revision=snapshot.prepare('SELECT revision FROM boards WHERE id=1').get().revision;if(snapshot.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Проверка базы не пройдена.');}finally{snapshot.close();}
 const entries=[];
 for(const file of files){if(!validId(file.id))throw Error('Некорректный ID файла.');const bytes=await readFile(join(source,'files',file.id));if(bytes.length!==file.size)throw Error('Размер файла не совпал: '+file.id);await copyFile(join(source,'files',file.id),join(destination,'files',file.id),constants.COPYFILE_EXCL);await chmod(join(destination,'files',file.id),0o600);entries.push({...file,sha256:hash(bytes)});}
 const manifest={version:1,created:new Date().toISOString(),revision,databaseSha256:hash(await readFile(join(destination,'office.sqlite'))),files:entries};
 await writeFile(join(destination,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});return {revision,files:entries.length,destination};
}
export async function restoreBackup(source,destination){
 source=resolve(source);destination=resolve(destination);
 const manifest=JSON.parse(await readFile(join(source,'manifest.json'),'utf8'));if(manifest.version!==1||!Array.isArray(manifest.files)||manifest.files.length>10000)throw Error('Некорректная резервная копия.');
 const database=await readFile(join(source,'office.sqlite'));if(hash(database)!==manifest.databaseSha256)throw Error('База в копии повреждена.');
 for(const file of manifest.files){if(!validId(file.id)||hash(await readFile(join(source,'files',file.id)))!==file.sha256)throw Error('Файл в копии повреждён.');}
 try{if((await readdir(destination)).length)throw Error('Восстановление разрешено только в пустую новую папку.');}catch(error){if(error.code!=='ENOENT')throw error;await mkdir(destination,{recursive:true,mode:0o700});}
 await mkdir(join(destination,'files'),{mode:0o700});
 for(const file of manifest.files){await copyFile(join(source,'files',file.id),join(destination,'files',file.id),constants.COPYFILE_EXCL);await chmod(join(destination,'files',file.id),0o600);}
 await writeFile(join(destination,'office.sqlite'),database,{flag:'wx',mode:0o600});
 const restored=new DatabaseSync(join(destination,'office.sqlite'),{readOnly:true});try{if(restored.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Восстановленная база не прошла проверку.');}finally{restored.close();}
 return {revision:manifest.revision,files:manifest.files.length,destination};
}
if(import.meta.url===pathToFileURL(resolve(process.argv[1]??'')).href){
 const [action,source,destination]=process.argv.slice(2);
 if(!['create','restore'].includes(action)||!source||!destination)throw Error('Использование: node server/backup.mjs create|restore SOURCE DESTINATION');
 console.log(JSON.stringify(await(action==='create'?createBackup(source,destination):restoreBackup(source,destination))));
}
