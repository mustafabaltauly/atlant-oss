import {validate,ancestors} from '../public/board/model.js';
export class Conflict extends Error{constructor(message='Карта изменилась в этом месте. Твои правки сохранены локально.'){super(message);this.status=409;}}
export class Denied extends Error{constructor(){super('Нет доступа к этому разделу.');this.status=403;}}
export const hasFullAccess=user=>user.role==='owner'||user.role==='assistant';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function tagScopes(input,roots=['project']){const board=validate(input);for(const n of board.nodes)for(const root of roots)if(ancestors(board,n.id).some(p=>p.id===root))n.scope=root;return board;}
export function visibleBoard(board,user){
 if(hasFullAccess(user))return structuredClone(board);
 const ids=new Set(board.nodes.filter(n=>n.scope===user.rootId||n.id===user.rootId).map(n=>n.id));if(!ids.has(user.rootId))throw new Denied();
 return validate({...structuredClone(board),rootId:user.rootId,nodes:board.nodes.filter(n=>ids.has(n.id)).map(n=>({...structuredClone(n),parent:ids.has(n.parent)?n.parent:null}))});
}
export function mergeBoards(base,current,proposed,{user={role:'owner'},rootIds=['project']}={}){
 base=validate(base);current=validate(current);proposed=validate(proposed);
 const view=visibleBoard(current,user),allowed=new Set(view.nodes.map(n=>n.id)),draft=structuredClone(current),nodeMap=new Map(draft.nodes.map(n=>[n.id,n]));
 const fields=(a,b,target,actual,skip=[])=>{for(const key of new Set([...Object.keys(a),...Object.keys(b)])){if(skip.includes(key)||same(a[key],b[key]))continue;if(!same(actual[key],a[key])&&!same(actual[key],b[key]))throw new Conflict();if(b[key]===undefined)delete target[key];else target[key]=structuredClone(b[key]);}};
 const collection=(before,after,target)=>{
  const a=new Map((before??[]).map(n=>[n.id,n])),b=new Map((after??[]).map(n=>[n.id,n]));
  for(const [id,old] of a)if(!b.has(id)){const at=target.findIndex(n=>n.id===id);if(at>=0){if(!same(target[at],old))throw new Conflict();target.splice(at,1);}}
  for(const [id,next] of b){const old=a.get(id),found=target.find(n=>n.id===id);if(!old){if(found&&!same(found,next))throw new Conflict();if(!found)target.push(structuredClone(next));}else{if(!found)throw new Conflict();fields(old,next,found,found,['id']);}}
 };
 const a=new Map(base.nodes.map(n=>[n.id,n])),b=new Map(proposed.nodes.map(n=>[n.id,n]));
 for(const [id,old] of a)if(!b.has(id)){
  if(!hasFullAccess(user)&&(!allowed.has(id)||id===user.rootId))throw new Denied();
  const actual=view.nodes.find(n=>n.id===id);if(actual&&!same(actual,old))throw new Conflict();
  if(rootIds.includes(id))throw new Error('Нельзя удалить раздел, к которому настроен общий доступ.');
  draft.nodes=draft.nodes.filter(n=>n.id!==id);nodeMap.delete(id);
 }
 for(const [id,next] of b){
  const old=a.get(id);let target=nodeMap.get(id);
  if(!old){
   if(!hasFullAccess(user)&&next.parent!==null&&!allowed.has(next.parent)&&!b.has(next.parent))throw new Denied();
   if(target)throw new Conflict();target=structuredClone(next);if(!hasFullAccess(user))target.scope=user.rootId;draft.nodes.push(target);nodeMap.set(id,target);allowed.add(id);continue;
  }
  if(!target)throw new Conflict();if(!hasFullAccess(user)&&!allowed.has(id))throw new Denied();
  if(!hasFullAccess(user)&&(next.scope!==old.scope||id===user.rootId&&next.parent!==old.parent))throw new Denied();
  const actual=view.nodes.find(n=>n.id===id);if(!actual)throw new Denied();
  fields(old,next,target,actual,['id','todos','documents',...(hasFullAccess(user)?[]:['scope','parent'])]);
  if(!hasFullAccess(user)&&next.parent!==old.parent){if(!same(actual.parent,old.parent)&&!same(actual.parent,next.parent))throw new Conflict();if(next.parent!==null&&!allowed.has(next.parent)&&!b.has(next.parent))throw new Denied();target.parent=next.parent;}
  target.todos??=[];collection(old.todos,next.todos,target.todos);target.documents??=[];collection(old.documents,next.documents,target.documents);
 }
 if(base.rootId!==proposed.rootId){if(!hasFullAccess(user))throw new Denied();if(current.rootId!==base.rootId&&current.rootId!==proposed.rootId)throw new Conflict();draft.rootId=proposed.rootId;}
 return tagScopes(draft,rootIds);
}
