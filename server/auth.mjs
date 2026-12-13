import {randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {digest} from './store.mjs';
const derive=promisify(scrypt);
export const randomToken=()=>randomBytes(32).toString('base64url');
export async function passwordHash(password){const salt=randomBytes(16).toString('hex');return salt+':'+Buffer.from(await derive(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024})).toString('hex');}
export async function verifyPassword(password,encoded){try{const [salt,hex]=encoded.split(':'),actual=Buffer.from(await derive(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024})),expected=Buffer.from(hex,'hex');return actual.length===expected.length&&timingSafeEqual(actual,expected);}catch{return false;}}
export async function createUser(store,{username,name,password},role='member',rootId=null){
 username=typeof username==='string'?username.toLowerCase().trim():'';
 if(!/^[a-z0-9._-]{3,64}$/.test(username)||typeof name!=='string'||!name.trim()||name.length>100||typeof password!=='string'||password.length<10||password.length>200)throw new Error('Укажи имя, логин латиницей (3–64 знака) и пароль не короче 10 знаков.');
 const hash=await passwordHash(password),id=randomUUID();
 store.db.prepare('INSERT INTO users(id,username,name,password,role,root_id) VALUES(?,?,?,?,?,?)').run(id,username,name.trim(),hash,role,rootId);
 return store.user(id);
}
export function startSession(store,user){
 const value=randomToken(),csrf=randomToken(),expires=Date.now()+14*86400000;
 store.db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());store.db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(digest(value),user.id,csrf,expires);
 return {value,csrf,expires};
}
export function authenticate(store,request,origin){
 const bearer=request.headers.authorization?.match(/^Bearer ([a-zA-Z0-9_-]+)$/)?.[1];
 if(bearer){const row=store.db.prepare('SELECT * FROM api_tokens WHERE hash=? AND expires>?').get(digest(bearer),Date.now());if(!row||row.resource!==origin)return null;const user=store.user(row.user_id);return user?{user,bearer:true,scope:row.scope,client:row.label,tokenId:row.id}:null;}
 const cookies=Object.fromEntries((request.headers.cookie??'').split(';').map(s=>s.trim().split('=')));
 const value=cookies.atlant_session;if(!value)return null;
 const session=store.db.prepare('SELECT * FROM sessions WHERE hash=? AND expires>?').get(digest(value),Date.now()),user=session&&store.user(session.user_id);
 return user?{user,csrf:session.csrf,sessionHash:digest(value),scope:'atlant.read atlant.write',client:'browser'}:null;
}
export function issueToken(store,user,label,scope,resource,lifetime=90*86400000){
 if(typeof label!=='string'||!label.trim()||label.length>100)throw new Error('Укажи название подключения.');
 const scopes=scope.split(' ').filter(Boolean);if(!scopes.length||scopes.some(s=>!['atlant.read','atlant.write'].includes(s)))throw new Error('Некорректные права.');
 const value=randomToken(),id=randomUUID(),expires=Date.now()+lifetime;
 store.db.prepare('INSERT INTO api_tokens(id,hash,user_id,label,scope,expires,created,resource) VALUES(?,?,?,?,?,?,?,?)').run(id,digest(value),user.id,label.trim(),scopes.join(' '),expires,Date.now(),resource);
 return {id,token:value,expires,scope:scopes.join(' ')};
}
export function cookie(value,secure=true,remove=false){return 'atlant_session='+value+'; Path=/; HttpOnly; SameSite=Lax; '+(secure?'Secure; ':'')+'Max-Age='+(remove?'0':String(14*86400));}
export function requireMutation(request,auth,origin){
 if(!auth)throw Object.assign(new Error('Войди в Атлант.'),{status:401});
 if(!auth.scope.split(' ').includes('atlant.write'))throw Object.assign(new Error('Подключению разрешено только чтение.'),{status:403});
 if(!auth.bearer&&(request.headers.origin!==origin||request.headers['x-atlant-csrf']!==auth.csrf))throw Object.assign(new Error('Обнови страницу и повтори действие.'),{status:403});
}
