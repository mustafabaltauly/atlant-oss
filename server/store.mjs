import {DatabaseSync,backup} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {layout,SEED,validate} from '../public/board/model.js';
import {tagScopes,visibleBoard,mergeBoards,Conflict,hasFullAccess} from './merge.mjs';
export const digest=value=>createHash('sha256').update(value).digest('hex');
export class OfficeStore{
 constructor(directory){
  this.directory=resolve(directory);mkdirSync(this.directory,{recursive:true,mode:0o700});mkdirSync(join(this.directory,'files'),{recursive:true,mode:0o700});
  this.db=new DatabaseSync(join(this.directory,'office.sqlite'));
  this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  this.db.exec([
   'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL,root_id TEXT,active INTEGER NOT NULL DEFAULT 1)',
   'CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),csrf TEXT NOT NULL,expires INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS invitations(hash TEXT PRIMARY KEY,root_id TEXT NOT NULL,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0)',
   'CREATE TABLE IF NOT EXISTS boards(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,body TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS history(revision INTEGER PRIMARY KEY,body TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL,owner TEXT NOT NULL REFERENCES users(id),created INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS api_tokens(id TEXT PRIMARY KEY,hash TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL REFERENCES users(id),label TEXT NOT NULL,scope TEXT NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL,resource TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS requests(user_id TEXT NOT NULL,key TEXT NOT NULL,digest TEXT NOT NULL,response TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(user_id,key))',
   'CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,client TEXT,operation TEXT NOT NULL,revision INTEGER,created INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_clients(id TEXT PRIMARY KEY,name TEXT NOT NULL,redirects TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_codes(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,client_id TEXT NOT NULL,redirect_uri TEXT NOT NULL,challenge TEXT NOT NULL,scope TEXT NOT NULL,resource TEXT NOT NULL,expires INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_refresh(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,client_id TEXT NOT NULL,scope TEXT NOT NULL,resource TEXT NOT NULL,expires INTEGER NOT NULL)'
  ].join(';')+';');
  this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON users(role) WHERE role='owner';");
  if(!this.db.prepare('SELECT 1 FROM boards').get()){const b=tagScopes(layout(structuredClone(SEED)));this.db.prepare('INSERT INTO boards VALUES(1,1,?)').run(JSON.stringify(b));this.db.prepare('INSERT INTO history VALUES(1,?)').run(JSON.stringify(b));}
 }
 actor(row){return row?{id:row.id,username:row.username,name:row.name,role:row.role,rootId:row.root_id}:null;}
 user(id){return this.actor(this.db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(id));}
 members(user){return this.db.prepare('SELECT * FROM users WHERE active=1').all().map(r=>this.actor(r)).filter(p=>hasFullAccess(user)||hasFullAccess(p)||p.rootId===user.rootId);}
 rootIds(){return [...new Set(['project',...this.db.prepare('SELECT root_id FROM users WHERE root_id IS NOT NULL').all().map(x=>x.root_id)])].filter(id=>this.full().board.nodes.some(n=>n.id===id));}
 full(){const r=this.db.prepare('SELECT * FROM boards WHERE id=1').get();return {revision:r.revision,board:JSON.parse(r.body)};}
 snapshot(user){const s=this.full();return {revision:s.revision,board:visibleBoard(s.board,user),merge:true};}
 apply(user,revision,proposed,client='browser'){
  const base=this.db.prepare('SELECT body FROM history WHERE revision=?').get(revision);if(!base)throw new Conflict('Старая версия уже недоступна для объединения. Скачай свою копию перед обновлением.');
  const current=this.full(),roots=this.rootIds(),merged=mergeBoards(visibleBoard(JSON.parse(base.body),user),current.board,proposed,{user,rootIds:roots});
  for(const n of merged.nodes)for(const task of n.todos)if(task.assignee){
   const member=this.user(task.assignee),previous=current.board.nodes.find(p=>p.id===n.id)?.todos.find(t=>t.id===task.id);
   const keptInactive=!member&&previous?.assignee===task.assignee;
   if(!keptInactive&&(!member||!hasFullAccess(member)&&n.scope!==member.rootId))throw new Error('Исполнитель не имеет доступа к этому блоку.');
  }
  const visibleIds=new Set(visibleBoard(merged,user).nodes.map(n=>n.id));
  for(const n of merged.nodes)for(const doc of n.documents??[])if(doc.kind==='file'){
   if(!this.db.prepare('SELECT id FROM files WHERE id=?').get(doc.fileId))throw new Error('В карте есть файл без содержимого. Используй полный перенос с файлами.');
   if(!hasFullAccess(user)&&visibleIds.has(n.id)&&!this.canReadFile(user,doc.fileId))throw Object.assign(new Error('Нет доступа к этому файлу.'),{status:403});
  }
  const next=current.revision+1;merged.revision=next;const body=JSON.stringify(validate(merged));
  return this.transaction(()=>{
   if(this.db.prepare('UPDATE boards SET revision=?,body=? WHERE id=1 AND revision=?').run(next,body,current.revision).changes!==1)throw new Conflict();
   this.db.prepare('INSERT INTO history VALUES(?,?)').run(next,body);this.db.prepare('DELETE FROM history WHERE revision < ?').run(next-100);
   this.db.prepare('INSERT INTO audit(actor,client,operation,revision,created) VALUES(?,?,?,?,?)').run(user.id,client,'board.update',next,Date.now());return this.snapshot(user);
  });
 }
 transaction(fn){
  if(this.inTransaction)return fn();
  this.db.exec('BEGIN IMMEDIATE');this.inTransaction=true;
  try{const result=fn();this.db.exec('COMMIT');return result;}
  catch(error){this.db.exec('ROLLBACK');throw error;}finally{this.inTransaction=false;}
 }
 replay(user,key,payload,perform){
  if(!key||key.length>100)throw new Error('Нужен уникальный requestId.');
  return this.transaction(()=>{
   const hash=digest(JSON.stringify(payload)),old=this.db.prepare('SELECT * FROM requests WHERE user_id=? AND key=?').get(user.id,key);
   if(old){if(old.digest!==hash)throw new Conflict('Этот requestId уже использован с другим содержимым.');return JSON.parse(old.response);}
   const result=perform();this.db.prepare('INSERT INTO requests VALUES(?,?,?,?,?)').run(user.id,key,hash,JSON.stringify(result),Date.now());
   this.db.prepare('DELETE FROM requests WHERE created < ?').run(Date.now()-7*86400000);return result;
  });
 }
 filePath(id){if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Некорректный файл.');return join(this.directory,'files',id);}
 canReadFile(user,id){const file=this.db.prepare('SELECT * FROM files WHERE id=?').get(id);return !!file&&(hasFullAccess(user)||file.owner===user.id||this.snapshot(user).board.nodes.some(n=>n.documents?.some(d=>d.kind==='file'&&d.fileId===id)));}
 async backupTo(destination){mkdirSync(destination,{recursive:true,mode:0o700});await backup(this.db,join(destination,'office.sqlite'));}
 close(){this.db.close();}
}
