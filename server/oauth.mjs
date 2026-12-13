import {createHash} from 'node:crypto';
import {digest} from './store.mjs';
import {issueToken,randomToken} from './auth.mjs';
const html=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const validRedirect=value=>{try{const u=new URL(value);return !u.hash&&!u.username&&!u.password&&(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname));}catch{return false;}};
export async function oauthResponse({req,res,url,auth,store,origin,json,readBody,originOnly}){
 const path=url.pathname,db=store.db;
 if(path==='/.well-known/oauth-protected-resource'||path==='/.well-known/oauth-protected-resource/mcp'){
  json(res,{resource:origin,authorization_servers:[origin],scopes_supported:['atlant.read','atlant.write'],bearer_methods_supported:['header']});return true;
 }
 if(path==='/.well-known/oauth-authorization-server'){
  json(res,{issuer:origin,authorization_endpoint:origin+'/oauth/authorize',token_endpoint:origin+'/oauth/token',registration_endpoint:origin+'/oauth/register',revocation_endpoint:origin+'/oauth/revoke',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],scopes_supported:['atlant.read','atlant.write']});return true;
 }
 if(!path.startsWith('/oauth/'))return false;
 const body=req.method==='POST'?await readBody(req,65536):null;
 const params=req.method==='POST'?(req.headers['content-type']?.startsWith('application/json')?JSON.parse(body.toString('utf8')):Object.fromEntries(new URLSearchParams(body.toString('utf8')))):Object.fromEntries(url.searchParams);
 const fail=error=>{json(res,{error},400);return true;};
 if(path==='/oauth/register'&&req.method==='POST'){
  const list=params.redirect_uris;
  if(typeof params.client_name!=='string'||params.client_name.length>100||!Array.isArray(list)||!list.length||list.length>8||list.some(x=>!validRedirect(x)))return fail('invalid_client_metadata');
  if(db.prepare('SELECT count(*) AS n FROM oauth_clients').get().n>=1000)return fail('temporarily_unavailable');
  const id=randomToken();db.prepare('INSERT INTO oauth_clients VALUES(?,?,?)').run(id,params.client_name,JSON.stringify(list));
  json(res,{client_id:id,client_name:params.client_name,redirect_uris:list,grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'},201);return true;
 }
 if(path==='/oauth/authorize'){
  if(!auth||auth.bearer){res.writeHead(302,{Location:'/login?next='+encodeURIComponent(req.url)});res.end();return true;}
  const client=db.prepare('SELECT * FROM oauth_clients WHERE id=?').get(params.client_id);
  if(!client||!JSON.parse(client.redirects).includes(params.redirect_uri))return fail('invalid_client');
  const resource=params.resource??origin;if(resource!==origin)return fail('invalid_target');
  const scopes=String(params.scope??'atlant.read').split(' ').filter(Boolean);if(scopes.some(s=>!['atlant.read','atlant.write'].includes(s)))return fail('invalid_scope');
  if(params.response_type!=='code'||params.code_challenge_method!=='S256'||!/^[a-zA-Z0-9_-]{43}$/.test(params.code_challenge??''))return fail('invalid_request');
  if(req.method==='GET'){
   const hidden=['client_id','redirect_uri','resource','scope','response_type','code_challenge','code_challenge_method','state'].map(key=>'<input type="hidden" name="'+key+'" value="'+html(params[key]??(key==='resource'?origin:''))+'">').join('');
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   res.end('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/board/styles.css"><title>Доступ к Атланту</title><body class="auth-page"><main class="auth-card"><h1>Подключить '+html(client.name)+'?</h1><p>Вход: '+html(auth.user.name)+'. Помощник получит доступ только к твоим разделам.</p><p>'+(scopes.includes('atlant.write')?'Чтение и изменение задач, блоков и документов.':'Только чтение данных.')+'</p><p class="empty-note">Возврат в '+html(new URL(params.redirect_uri).hostname)+'</p><form method="post" action="/oauth/authorize">'+hidden+'<input type="hidden" name="csrf" value="'+html(auth.csrf)+'"><button name="decision" value="allow" class="primary">Разрешить</button> <button name="decision" value="deny">Отмена</button></form></main></body></html>');return true;
  }
  if(req.method!=='POST')return fail('invalid_request');originOnly(req);if(params.csrf!==auth.csrf)return fail('invalid_request');
  const redirect=new URL(params.redirect_uri);if(params.state)redirect.searchParams.set('state',params.state);
  if(params.decision!=='allow')redirect.searchParams.set('error','access_denied');
  else{
   const code=randomToken();db.prepare('INSERT INTO oauth_codes VALUES(?,?,?,?,?,?,?,?)').run(digest(code),auth.user.id,client.id,params.redirect_uri,params.code_challenge,scopes.join(' '),resource,Date.now()+300000);
   redirect.searchParams.set('code',code);
  }
  res.writeHead(302,{Location:redirect.href});res.end();return true;
 }
 if(path==='/oauth/token'&&req.method==='POST'){
  let record;
  if(params.grant_type==='authorization_code'){
   record=db.prepare('SELECT * FROM oauth_codes WHERE hash=? AND expires>?').get(digest(String(params.code??'')),Date.now());
   if(!record||record.client_id!==params.client_id||record.redirect_uri!==params.redirect_uri||!/^[a-zA-Z0-9._~-]{43,128}$/.test(params.code_verifier??'')||createHash('sha256').update(params.code_verifier).digest('base64url')!==record.challenge)return fail('invalid_grant');
   if(params.resource&&params.resource!==record.resource)return fail('invalid_target');
   db.prepare('DELETE FROM oauth_codes WHERE hash=?').run(digest(params.code));
  }else if(params.grant_type==='refresh_token'){
   record=db.prepare('SELECT * FROM oauth_refresh WHERE hash=? AND expires>?').get(digest(String(params.refresh_token??'')),Date.now());
   if(!record||record.client_id!==params.client_id||params.resource&&params.resource!==record.resource)return fail('invalid_grant');
   db.prepare('DELETE FROM oauth_refresh WHERE hash=?').run(digest(params.refresh_token));
  }else return fail('unsupported_grant_type');
  const user=store.user(record.user_id);if(!user)return fail('invalid_grant');
  const token=issueToken(store,user,'OAuth: '+record.client_id,record.scope,record.resource,3600000),refresh=randomToken();
  db.prepare('INSERT INTO oauth_refresh VALUES(?,?,?,?,?,?)').run(digest(refresh),user.id,record.client_id,record.scope,record.resource,Date.now()+7*86400000);
  json(res,{access_token:token.token,token_type:'Bearer',expires_in:3600,refresh_token:refresh,scope:record.scope});return true;
 }
 if(path==='/oauth/revoke'&&req.method==='POST'){
  const hash=digest(String(params.token??''));
  store.transaction(()=>{
   const access=db.prepare('SELECT user_id,label FROM api_tokens WHERE hash=?').get(hash);
   if(access?.label.startsWith('OAuth: '))db.prepare('DELETE FROM oauth_refresh WHERE user_id=? AND client_id=?').run(access.user_id,access.label.slice(7));
   const refresh=db.prepare('SELECT user_id,client_id FROM oauth_refresh WHERE hash=?').get(hash);
   if(refresh)db.prepare('DELETE FROM api_tokens WHERE user_id=? AND label=?').run(refresh.user_id,'OAuth: '+refresh.client_id);
   db.prepare('DELETE FROM api_tokens WHERE hash=?').run(hash);db.prepare('DELETE FROM oauth_refresh WHERE hash=?').run(hash);
  });json(res,{});return true;
 }
 return fail('invalid_request');
}
