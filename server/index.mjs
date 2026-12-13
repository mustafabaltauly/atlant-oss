import {createServer} from 'node:http';
import {createReadStream,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve,extname,sep} from 'node:path';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {OfficeStore,digest} from './store.mjs';
import {createUser,verifyPassword,startSession,authenticate,issueToken,cookie,randomToken,requireMutation} from './auth.mjs';
import {agentResponse} from './agent.mjs';
import {oauthResponse} from './oauth.mjs';
const root=resolve(fileURLToPath(new URL('../public',import.meta.url)));
const mime={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.json':'application/json'};
export async function readBody(req,max=1000000){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>max)throw Object.assign(new Error('Слишком большой запрос.'),{status:413});chunks.push(chunk);}return Buffer.concat(chunks);}
export async function readJson(req){if(!req.headers['content-type']?.startsWith('application/json'))throw new Error('Нужен JSON-запрос.');return JSON.parse((await readBody(req)).toString('utf8'));}
export function json(res,value,status=200,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(value));}
export function makeOffice({directory,origin,bootstrapToken='',testMode=false,allowHttp=false}){
 origin=new URL(origin).origin;if(!allowHttp&&!origin.startsWith('https://'))throw new Error('Для рабочего сервера требуется HTTPS.');
 const store=new OfficeStore(directory),limits=new Map(),secure=origin.startsWith('https://');
 function originOnly(req){if(req.headers.origin!==origin)throw Object.assign(new Error('Запрос должен прийти со страницы Атланта.'),{status:403});}
 function throttle(req,key){const id=req.socket.remoteAddress+':'+key,now=Date.now(),old=limits.get(id);if(!old||old.start<now-900000){limits.set(id,{start:now,count:1});return;}if(++old.count>20)throw Object.assign(new Error('Слишком много попыток. Попробуй позже.'),{status:429});}
 function requireRead(auth){if(!auth||!auth.scope.split(' ').includes('atlant.read'))throw Object.assign(new Error('Войди в Атлант.'),{status:auth?403:401});}
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,origin),auth=authenticate(store,req,origin),user=auth?.user;
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  try{
   if(url.pathname==='/healthz')return json(res,{ok:true,service:'atlant'});
   if(await oauthResponse({req,res,url,auth,store,origin,json,readBody,originOnly,secure}))return;
   if(url.pathname==='/api/setup'){
    if(req.method==='GET')return json(res,{needsSetup:!store.db.prepare('SELECT 1 FROM users').get()});
    if(req.method!=='POST')return json(res,{error:'method_not_allowed'},405);
    originOnly(req);throttle(req,'setup');const body=await readJson(req);
    if(!bootstrapToken||typeof body.code!=='string'||!timingSafeEqual(Buffer.from(digest(body.code)),Buffer.from(digest(bootstrapToken))))return json(res,{error:'Неверный код настройки.'},403);
    if(store.db.prepare('SELECT 1 FROM users').get())return json(res,{error:'Первый участник уже создан.'},409);
    const created=await createUser(store,body,'owner');
    const session=startSession(store,created);return json(res,{ok:true},200,{'Set-Cookie':cookie(session.value,secure)});
   }
   if(url.pathname==='/api/login'&&req.method==='POST'){
    originOnly(req);const body=await readJson(req);throttle(req,'login:'+String(body.username).toLowerCase());
    const row=store.db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(String(body.username??'').toLowerCase().trim());
    const password=typeof body.password==='string'&&body.password.length<=200?body.password:'';
    const ok=await verifyPassword(password,row?.password??'00000000000000000000000000000000:'+''.padStart(128,'0'));
    if(!row||!ok)return json(res,{error:'Неверный логин или пароль.'},401);
    const session=startSession(store,store.actor(row));return json(res,{ok:true},200,{'Set-Cookie':cookie(session.value,secure)});
   }
   if(url.pathname==='/api/join'&&req.method==='POST'){
    originOnly(req);throttle(req,'join');const body=await readJson(req),invitation=store.db.prepare('SELECT * FROM invitations WHERE hash=? AND used=0 AND expires>?').get(digest(String(body.code??'')),Date.now());
    if(!invitation)return json(res,{error:'Приглашение истекло или уже использовано.'},400);
    const created=await createUser(store,body,'member',invitation.root_id);
    if(store.db.prepare('UPDATE invitations SET used=1 WHERE hash=? AND used=0').run(digest(body.code)).changes!==1){store.db.prepare('DELETE FROM users WHERE id=?').run(created.id);throw new Error('Приглашение уже использовано.');}
    const session=startSession(store,created);return json(res,{ok:true},200,{'Set-Cookie':cookie(session.value,secure)});
   }
   if(url.pathname==='/api/session'){
    requireRead(auth);return json(res,{user,members:store.members(user),csrf:auth.csrf??null,testMode,agent:{mcp:origin+'/mcp',openapi:origin+'/api/agent/openapi.json'}});
   }
   if(url.pathname==='/api/logout'&&req.method==='POST'){requireMutation(req,auth,origin);if(auth.sessionHash)store.db.prepare('DELETE FROM sessions WHERE hash=?').run(auth.sessionHash);return json(res,{ok:true},200,{'Set-Cookie':cookie('',secure,true)});}
   if(url.pathname==='/api/members'){
    requireRead(auth);
    if(req.method==='DELETE'){requireMutation(req,auth,origin);if(user.role!=='owner')return json(res,{error:'Только владелец меняет доступ.'},403);store.db.prepare("UPDATE users SET active=0 WHERE id=? AND role<>'owner'").run(url.searchParams.get('id'));return json(res,{ok:true});}
    if(req.method!=='GET')return json(res,{error:'method_not_allowed'},405);
    return json(res,{members:store.members(user)});
   }
   if(url.pathname==='/api/invitations'&&req.method==='POST'){
    requireMutation(req,auth,origin);if(user.role!=='owner')return json(res,{error:'Только владелец приглашает участников.'},403);
    if(!store.full().board.nodes.some(n=>n.id==='project'))throw new Error('В карте не найден блок проекта.');
    const code=randomToken(),expires=Date.now()+3*86400000;store.db.prepare('INSERT INTO invitations VALUES(?,?,?,0)').run(digest(code),'project',expires);return json(res,{url:origin+'/join?code='+code,expires});
   }
   if(url.pathname==='/api/tokens'){
    requireRead(auth);
    if(req.method==='GET')return json(res,{tokens:store.db.prepare('SELECT id,label,scope,expires FROM api_tokens WHERE user_id=? AND expires>?').all(user.id,Date.now())});
    requireMutation(req,auth,origin);
    if(req.method==='POST'){const body=await readJson(req);return json(res,issueToken(store,user,body.label,body.readOnly?'atlant.read':'atlant.read atlant.write',origin));}
    if(req.method==='DELETE'){
     const token=store.db.prepare('SELECT * FROM api_tokens WHERE id=? AND user_id=?').get(url.searchParams.get('id'),user.id);
     if(token?.label.startsWith('OAuth: '))store.db.prepare('DELETE FROM oauth_refresh WHERE user_id=? AND client_id=?').run(user.id,token.label.slice(7));
     store.db.prepare('DELETE FROM api_tokens WHERE id=? AND user_id=?').run(url.searchParams.get('id'),user.id);return json(res,{ok:true});
    }
   }
   if(await agentResponse({req,res,url,auth,store,origin,json,readJson,requireMutation}))return;
   if(url.pathname==='/api/board'){
    requireRead(auth);
    if(req.method==='GET')return json(res,store.snapshot(user));
    if(req.method!=='PUT')return json(res,{error:'method_not_allowed'},405);
    requireMutation(req,auth,origin);const payload=await readJson(req);if(!Number.isSafeInteger(payload.revision)||payload.revision<1)throw new Error('Нужна версия карты.');
    const key=req.headers['idempotency-key']??randomUUID();return json(res,store.replay(user,key,payload,()=>store.apply(user,payload.revision,payload.board,auth.client)));
   }
   if(url.pathname==='/api/files'){
    requireRead(auth);
    if(req.method==='GET'){
     const id=url.searchParams.get('id'),file=id&&store.db.prepare('SELECT * FROM files WHERE id=?').get(id);
     if(!file||!store.canReadFile(user,id)||!existsSync(store.filePath(id)))return json(res,{error:'Файл не найден.'},404);
     const name=encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':file.size,'Content-Disposition':"attachment; filename*=UTF-8''"+name,'Cache-Control':'private, no-store'});const stream=createReadStream(store.filePath(id));stream.on('error',()=>res.destroy());stream.pipe(res);return;
    }
    if(req.method==='POST'){
     requireMutation(req,auth,origin);const name=url.searchParams.get('name');if(!name||name.length>255)throw new Error('Нужно имя файла.');const data=await readBody(req,10*1024*1024);
     const key=req.headers['idempotency-key']??randomUUID();const result=store.replay(user,key,{name,digest:digest(data)},()=>{
      const id=randomUUID();writeFileSync(store.filePath(id),data,{flag:'wx',mode:0o600});store.db.prepare('INSERT INTO files VALUES(?,?,?,?,?)').run(id,name,data.length,user.id,Date.now());return {id,name,size:data.length};
     });return json(res,result);
    }
   }
   if(['/login','/setup','/join'].includes(url.pathname)){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(readFileSync(new URL('./auth.html',import.meta.url)));
   }
   if(url.pathname==='/auth.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});return res.end(readFileSync(new URL('./auth-client.js',import.meta.url)));}
   if(url.pathname==='/'||url.pathname==='/board'||url.pathname==='/board/'){
    if(!user){res.writeHead(302,{Location:(store.db.prepare('SELECT 1 FROM users').get()?'/login':'/setup')});return res.end();}
    let html=readFileSync(join(root,'board/index.html'),'utf8');if(testMode)html=html.replace('</body>','<div class="test-banner">Тестовая версия · рабочая карта не меняется</div></body>');res.writeHead(200,{'Content-Type':mime['.html'],'Cache-Control':'no-store'});return res.end(html);
   }
   if(req.method==='GET'&&url.pathname.startsWith('/board/')){
    const filename=resolve(root,'.'+decodeURIComponent(url.pathname));if(!filename.startsWith(root+sep)||!existsSync(filename)||!mime[extname(filename)])return json(res,{error:'not_found'},404);
    res.writeHead(200,{'Content-Type':mime[extname(filename)],'Cache-Control':'no-cache'});return createReadStream(filename).pipe(res);
   }
   return json(res,{error:'not_found'},404);
  }catch(error){
   if(res.headersSent){res.destroy();return;}
   const status=error.status??(error instanceof SyntaxError?400:400),message=String(error.message);
   const body={error:status===409?'version_conflict':message.includes('UNIQUE constraint')?'Такой логин уже используется.':message};
   if(status===409&&user){try{Object.assign(body,store.snapshot(user));}catch{}}
   json(res,body,status);
  }
 });
 return {server,store,origin};
}
if(import.meta.url===pathToFileURL(resolve(process.argv[1]??'')).href){
 const origin=process.env.ATLANT_PUBLIC_ORIGIN??'http://127.0.0.1:4319';
 const office=makeOffice({directory:process.env.ATLANT_DATA_DIR??'./.local/atlant',origin,bootstrapToken:process.env.ATLANT_BOOTSTRAP_TOKEN??'',allowHttp:process.env.ATLANT_ALLOW_HTTP==='true',testMode:process.env.ATLANT_TEST_MODE==='true'});
 office.server.listen(Number(process.env.PORT??3000),process.env.HOST??'0.0.0.0',()=>console.log('Atlant listening on port '+(process.env.PORT??3000)));
}
