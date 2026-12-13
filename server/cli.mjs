import {constants} from 'node:fs';
import {readFile,copyFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {OfficeStore} from './store.mjs';
import {createUser} from './auth.mjs';
import {validate} from '../public/board/model.js';
export async function importBoard(store,board,filesDirectory){
 if(store.full().revision!==1)throw Error('Перенос разрешён только в новый пустой штаб. Текущие данные не будут заменены.');
 const owner=store.db.prepare("SELECT * FROM users WHERE role='owner' AND active=1").get();if(!owner)throw Error('Сначала создай владельца.');
 board=validate(board);if(!board.nodes.some(n=>n.id==='project'))throw Error('В переносимой карте не найден блок проекта.');
 const files=new Map(board.nodes.flatMap(n=>(n.documents??[]).filter(d=>d.kind==='file').map(d=>[d.fileId,d])));
 for(const file of files.values()){
  if(!filesDirectory)throw Error('В карте есть файлы. Нужна папка с их содержимым.');const source=join(resolve(filesDirectory),file.fileId);if((await stat(source)).size!==file.size)throw Error('Размер переносимого файла не совпал.');
 }
 for(const file of files.values())await copyFile(join(resolve(filesDirectory),file.fileId),store.filePath(file.fileId),constants.COPYFILE_EXCL);
 return store.transaction(()=>{
  for(const file of files.values())store.db.prepare('INSERT INTO files VALUES(?,?,?,?,?)').run(file.fileId,file.name,file.size,owner.id,Date.now());
  return store.apply(store.actor(owner),1,board,'migration');
 });
}
if(import.meta.url===pathToFileURL(resolve(process.argv[1]??'')).href){
 const [action,...args]=process.argv.slice(2),store=new OfficeStore(process.env.ATLANT_DATA_DIR??'./.local/atlant');
 try{
  if(action==='create-owner'){
   if(store.db.prepare('SELECT 1 FROM users').get())throw Error('Владелец уже создан.');
   const password=process.env.ATLANT_OWNER_PASSWORD;if(!password)throw Error('Задай ATLANT_OWNER_PASSWORD вне командной строки.');
   const user=await createUser(store,{username:args[0],name:args[1],password},'owner');console.log('Владелец создан: '+user.username);
  }else if(action==='create-user'){
   if(!store.db.prepare("SELECT 1 FROM users WHERE role='owner' AND active=1").get())throw Error('Сначала создай владельца.');
   if(!['all','project'].includes(args[2]))throw Error('Область доступа: all или project.');
   const password=process.env.ATLANT_USER_PASSWORD;if(!password)throw Error('Задай ATLANT_USER_PASSWORD вне командной строки.');
   const user=await createUser(store,{username:args[0],name:args[1],password},args[2]==='all'?'assistant':'member',args[2]==='all'?null:'project');
   console.log('Учётная запись создана: '+user.username);
  }else if(action==='import'){
   const result=await importBoard(store,JSON.parse(await readFile(resolve(args[0]),'utf8')),args[1]);console.log('Карта перенесена. Версия: '+result.revision);
  }else throw Error('Команды: create-owner USERNAME NAME | create-user USERNAME NAME all|project | import BOARD_JSON [FILES_DIRECTORY]');
 }finally{store.close();}
}
