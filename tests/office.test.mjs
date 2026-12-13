import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID,createHash} from 'node:crypto';
import {makeOffice} from '../server/index.mjs';
import {createUser} from '../server/auth.mjs';
import {runAgentTool} from '../server/agent.mjs';
async function fixture(){
 const directory=await mkdtemp(join(tmpdir(),'atlant-office-')),origin='http://127.0.0.1:4319',app=makeOffice({directory,origin,allowHttp:true,bootstrapToken:'bootstrap-test'});
 const owner=await createUser(app.store,{username:'owner',name:'Owner',password:'testing-password-owner'},'owner');
 const member=await createUser(app.store,{username:'cofounder',name:'CTO',password:'testing-password-member'},'member','project');
 app.server.listen(0,'127.0.0.1');await once(app.server,'listening');const base='http://127.0.0.1:'+app.server.address().port;
 async function login(username,password){const r=await fetch(base+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];const me=await(await fetch(base+'/api/session',{headers:{Cookie:cookie}})).json();return {Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Atlant-CSRF':me.csrf};}
 const oh=await login('owner','testing-password-owner'),mh=await login('cofounder','testing-password-member');
 const call=(path,headers=oh,method='GET',body)=>fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
 return {...app,directory,origin,base,owner,member,oh,mh,call,async close(){app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));app.store.close();}};
}
test('два входа: CTO видит всю проект, личное закрыто; CSRF защищает изменения',async()=>{
 const f=await fixture();try{
  assert.equal((await fetch(f.base+'/api/board')).status,401);
  const all=await(await f.call('/api/board')).json(),scoped=await(await f.call('/api/board',f.mh)).json();assert.equal(all.board.nodes.length,9);assert.equal(scoped.board.rootId,'project');assert(!scoped.board.nodes.some(n=>n.id==='brand'));assert(scoped.board.nodes.some(n=>n.id==='marketing'));
  assert.equal((await f.call('/api/invitations',f.mh,'POST',{})).status,403);
  assert.equal((await f.call('/api/board',{...f.oh,'X-Atlant-CSRF':'wrong'},'PUT',all)).status,403);
  assert.equal((await f.call('/api/board',{...f.oh,Origin:'https://other.test'},'PUT',all)).status,403);
 }finally{await f.close();}
});
test('одновременные правки объединяются, одинаковое поле конфликтует, повтор не дублируется',async()=>{
 const f=await fixture();try{
  const a=f.store.snapshot(f.owner),b=f.store.snapshot(f.member);
  a.board.nodes.find(n=>n.id==='brand').title='Личное новое';
  const saved=f.store.apply(f.owner,a.revision,a.board);
  b.board.nodes.find(n=>n.id==='product').title='Продукт CTO';const second=f.store.apply(f.member,b.revision,b.board);
  assert.equal(second.board.nodes.find(n=>n.id==='product').title,'Продукт CTO');assert.equal(f.store.full().board.nodes.find(n=>n.id==='brand').title,'Личное новое');
  const stale=structuredClone(a);stale.board.nodes.find(n=>n.id==='product').title='Иное';assert.throws(()=>f.store.apply(f.owner,a.revision,stale.board),/Карта изменилась/);
  const args={nodeId:'product',title:'Один раз',requestId:randomUUID()};const one=runAgentTool(f.store,f.member,'create_task',args);const two=runAgentTool(f.store,f.member,'create_task',args);assert.deepEqual(one,two);assert.equal(f.store.snapshot(f.member).board.nodes.find(n=>n.id==='product').todos.length,1);
  assert.throws(()=>runAgentTool(f.store,f.member,'read',{nodeId:'brand'}),/Нет доступа/);
  assert.equal(runAgentTool(f.store,f.member,'search',{query:'Личное'}).items.length,0);
 }finally{await f.close();}
});
test('доступ к файлам проверяется по проекту; ключ только для чтения не меняет задачи',async()=>{
 const f=await fixture();try{
  async function upload(name){const r=await fetch(f.base+'/api/files?name='+name,{method:'POST',headers:f.oh,body:'private bytes'});assert.equal(r.status,200);return r.json();}
  const file=await upload('test.txt');assert.equal((await f.call('/api/files?id='+file.id,f.mh)).status,404);
  const snapshot=f.store.snapshot(f.owner);snapshot.board.nodes.find(n=>n.id==='product').documents=[{id:'doc',title:'Общий файл',kind:'file',fileId:file.id,name:file.name,size:file.size}];f.store.apply(f.owner,snapshot.revision,snapshot.board);
  assert.equal((await f.call('/api/files?id='+file.id,f.mh)).status,200);
  const r=await f.call('/api/tokens',f.mh,'POST',{label:'Reader',readOnly:true});const token=await r.json(),headers={Authorization:'Bearer '+token.token,'Content-Type':'application/json'};
  assert.equal((await f.call('/api/agent/search',headers,'POST',{query:''})).status,200);
  assert.equal((await f.call('/api/agent/create_task',headers,'POST',{nodeId:'product',title:'No',requestId:randomUUID()})).status,403);
  await f.call('/api/tokens?id='+token.id,f.mh,'DELETE');assert.equal((await f.call('/api/agent/search',headers,'POST',{query:''})).status,401);
 }finally{await f.close();}
});
test('MCP использует те же права и команды; приватный раздел не попадает в результат',async()=>{
 const f=await fixture();try{
  const token=await(await f.call('/api/tokens',f.mh,'POST',{label:'Agent',readOnly:false})).json(),headers={Authorization:'Bearer '+token.token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'};
  const list=await(await f.call('/mcp',headers,'POST',{jsonrpc:'2.0',id:1,method:'tools/list'})).json();assert(list.result.tools.some(t=>t.name==='atlant_create_task'));
  const result=await(await f.call('/mcp',headers,'POST',{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'atlant_read',arguments:{}}})).json();const data=JSON.parse(result.result.content[0].text);assert(data.blocks.every(n=>!['brand','manage','root'].includes(n.id)));
 }finally{await f.close();}
});
test('OAuth проверяет PKCE, одноразовый код и адрес возврата',async()=>{
 const f=await fixture();try{
  const client=await(await f.call('/oauth/register',{'Content-Type':'application/json'},'POST',{client_name:'Test MCP',redirect_uris:['https://client.test/callback']})).json();assert(client.client_id);
  const verifier='a'.repeat(43),challenge=createHash('sha256').update(verifier).digest('base64url');
  const args={client_id:client.client_id,redirect_uri:'https://client.test/callback',response_type:'code',code_challenge_method:'S256',code_challenge:challenge,scope:'atlant.read',resource:f.origin,state:'state',decision:'allow',csrf:f.mh['X-Atlant-CSRF']};
  const response=await fetch(f.base+'/oauth/authorize',{method:'POST',headers:{Cookie:f.mh.Cookie,Origin:f.origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(args),redirect:'manual'});assert.equal(response.status,302);
  const redirect=new URL(response.headers.get('location'));assert.equal(redirect.searchParams.get('state'),'state');const code=redirect.searchParams.get('code');assert(code);
  const grant={grant_type:'authorization_code',client_id:client.client_id,redirect_uri:args.redirect_uri,code,code_verifier:verifier,resource:f.origin};
  const invalid=await f.call('/oauth/token',{'Content-Type':'application/json'},'POST',{...grant,code_verifier:'b'.repeat(43)});assert.equal(invalid.status,400);
  const token=await(await f.call('/oauth/token',{'Content-Type':'application/json'},'POST',grant)).json();assert(token.access_token);
  assert.equal((await f.call('/oauth/token',{'Content-Type':'application/json'},'POST',grant)).status,400);
  const session=await(await f.call('/api/session',{Authorization:'Bearer '+token.access_token})).json();assert.equal(session.user.id,f.member.id);
  assert.equal((await f.call('/oauth/revoke',{'Content-Type':'application/json'},'POST',{token:token.access_token})).status,200);
  assert.equal((await f.call('/api/session',{Authorization:'Bearer '+token.access_token})).status,401);
  assert.equal((await f.call('/oauth/token',{'Content-Type':'application/json'},'POST',{grant_type:'refresh_token',client_id:client.client_id,refresh_token:token.refresh_token})).status,400);
 }finally{await f.close();}
});

test('знание ID личного файла не позволяет прикрепить его к проекту',async()=>{
 const f=await fixture();try{
  const r=await fetch(f.base+'/api/files?name=private.txt',{method:'POST',headers:f.oh,body:'secret'}),file=await r.json();
  const own=f.store.snapshot(f.owner);own.board.nodes.find(n=>n.id==='brand').documents=[{id:'private',kind:'file',title:'Личное',fileId:file.id,name:file.name,size:file.size}];f.store.apply(f.owner,own.revision,own.board);const edit=f.store.snapshot(f.member);edit.board.nodes.find(n=>n.id==='product').title='Можно менять проект';f.store.apply(f.member,edit.revision,edit.board);
  const snapshot=f.store.snapshot(f.member);snapshot.board.nodes.find(n=>n.id==='product').documents=[{id:'attack',kind:'file',title:'X',fileId:file.id,name:file.name,size:file.size}];
  assert.throws(()=>f.store.apply(f.member,snapshot.revision,snapshot.board),/Нет доступа/);assert.equal((await f.call('/api/files?id='+file.id,f.mh)).status,404);
 }finally{await f.close();}
});

test('копия восстанавливает карту, учётные записи и файлы в новую папку',async()=>{
 const f=await fixture();try{
  const {createBackup,restoreBackup}=await import('../server/backup.mjs');
  const r=await fetch(f.base+'/api/files?name=backup.txt',{method:'POST',headers:f.oh,body:'backup content'}),file=await r.json();
  const snap=f.store.snapshot(f.owner);snap.board.nodes.find(n=>n.id==='product').documents=[{id:'saved',kind:'file',title:'Файл',fileId:file.id,name:file.name,size:file.size}];f.store.apply(f.owner,snap.revision,snap.board);
  const parent=await mkdtemp(join(tmpdir(),'atlant-restore-')),copy=join(parent,'backup'),target=join(parent,'restored');
  await createBackup(f.directory,copy);await restoreBackup(copy,target);
  const {OfficeStore}=await import('../server/store.mjs'),restored=new OfficeStore(target);
  try{assert.deepEqual(restored.full(),f.store.full());assert.equal(restored.user(f.member.id).name,'CTO');assert.equal(await readFile(restored.filePath(file.id),'utf8'),'backup content');}finally{restored.close();}
  await assert.rejects(()=>restoreBackup(copy,f.directory),/пустую/);
 }finally{await f.close();}
});
test('свободный блок CTO остаётся общим после отсоединения; чужой родитель недоступен',async()=>{
 const f=await fixture();try{
  const created=runAgentTool(f.store,f.member,'create_block',{title:'Свободная идея',parentId:null,requestId:randomUUID()});
  assert.equal(f.store.snapshot(f.member).board.nodes.find(n=>n.id===created.entityId).scope,'project');
  const snap=f.store.snapshot(f.member),node=snap.board.nodes.find(n=>n.id===created.entityId);node.parent='brand';
  assert.throws(()=>f.store.apply(f.member,snap.revision,snap.board));
  assert(!f.store.snapshot(f.member).board.nodes.some(n=>n.id==='brand'));
 }finally{await f.close();}
});

test('отключение участника не блокирует карту с назначенными ему задачами',async()=>{const f=await fixture();try{const snap=f.store.snapshot(f.owner);snap.board.nodes.find(n=>n.id==='product').todos.push({id:'assigned',text:'История назначения',done:false,starredAt:null,assignee:f.member.id});f.store.apply(f.owner,snap.revision,snap.board);f.store.db.prepare('UPDATE users SET active=0 WHERE id=?').run(f.member.id);const next=f.store.snapshot(f.owner);next.board.nodes.find(n=>n.id==='marketing').title='Работа продолжается';f.store.apply(f.owner,next.revision,next.board);assert.equal(f.store.full().board.nodes.find(n=>n.id==='product').todos[0].assignee,f.member.id);}finally{await f.close();}});

test('перенос в новый штаб сохраняет документы и байты файлов, повтор запрещён',async()=>{const f=await fixture();try{const {importBoard}=await import('../server/cli.mjs');const {writeFile}=await import('node:fs/promises');const source=await mkdtemp(join(tmpdir(),'atlant-import-')),id=randomUUID(),bytes=Buffer.from('original attachment');await writeFile(join(source,id),bytes);const board=f.store.full().board;board.nodes.find(n=>n.id==='product').documents=[{id:'note-import',kind:'note',title:'Заметка',content:'<p>Исходный текст</p>'},{id:'file-import',kind:'file',title:'Файл',name:'source.txt',fileId:id,size:bytes.length}];await importBoard(f.store,board,source);assert.equal(f.store.full().board.nodes.find(n=>n.id==='product').documents[0].content,'<p>Исходный текст</p>');assert.deepEqual(await readFile(f.store.filePath(id)),bytes);assert.deepEqual(await readFile(join(source,id)),bytes);await assert.rejects(()=>importBoard(f.store,board,source),/новый пустой/);}finally{await f.close();}});

test('готовый вход Assistant видит весь штаб, CTO только проект; администрирование закрыто',async()=>{
 const f=await fixture();try{
  const assistant=await createUser(f.store,{username:'assistant',name:'Assistant',password:'Test-assistant-password'},'assistant');
  const r=await fetch(f.base+'/api/login',{method:'POST',headers:{Origin:f.origin,'Content-Type':'application/json'},body:JSON.stringify({username:'assistant',password:'Test-assistant-password'})});
  assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0],session=await(await f.call('/api/session',{Cookie:cookie})).json();
  const ah={Cookie:cookie,Origin:f.origin,'Content-Type':'application/json','X-Atlant-CSRF':session.csrf};
  assert.equal(session.user.role,'assistant');assert.deepEqual((await(await f.call('/api/board',ah)).json()).board,f.store.full().board);
  const snap=f.store.snapshot(assistant),brand=snap.board.nodes.find(n=>n.id==='brand');brand.title='Личное доступно помощнику';brand.todos.push({id:'private-task',text:'Личная задача',done:false,starredAt:null,assignee:assistant.id});
  f.store.apply(assistant,snap.revision,snap.board);
  const scoped=await(await f.call('/api/board',f.mh)).json();assert(!JSON.stringify(scoped).includes('Личная задача'));assert(!scoped.board.nodes.some(n=>n.id==='brand'));
  assert.equal((await f.call('/api/invitations',ah,'POST',{})).status,403);
  assert.equal((await f.call('/api/members?id='+f.owner.id,ah,'DELETE')).status,403);
  assert.equal((await f.call('/api/members',ah,'POST',{role:'owner'})).status,405);
  assert.equal((await f.call('/api/password',ah,'POST',{password:'different-password'})).status,404);
  const fileResp=await fetch(f.base+'/api/files?name=owner-private.txt',{method:'POST',headers:f.oh,body:'private material'}),file=await fileResp.json();
  const a=f.store.snapshot(f.owner);a.board.nodes.find(n=>n.id==='brand').documents=[{id:'private-file',kind:'file',title:'Личный файл',fileId:file.id,name:file.name,size:file.size}];f.store.apply(f.owner,a.revision,a.board);
  assert.equal((await f.call('/api/files?id='+file.id,ah)).status,200);assert.equal((await f.call('/api/files?id='+file.id,f.mh)).status,404);
  const token=await(await f.call('/api/tokens',ah,'POST',{label:'Assistant test',readOnly:false})).json(),bearer={Authorization:'Bearer '+token.token,'Content-Type':'application/json'};
  const read=await(await f.call('/api/agent/read',bearer,'POST',{nodeId:'brand'})).json();assert.equal(read.node.id,'brand');
  assert.equal((await f.call('/api/members?id='+assistant.id,f.oh,'DELETE')).status,200);assert.equal((await f.call('/api/board',ah)).status,401);assert.equal((await f.call('/api/agent/read',bearer,'POST',{nodeId:'brand'})).status,401);
  assert.equal(f.store.user(f.owner.id).role,'owner');assert.equal(f.store.user(f.member.id).rootId,'project');
 }finally{await f.close();}
});
