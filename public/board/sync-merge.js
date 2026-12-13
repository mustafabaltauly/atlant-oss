import {validate} from './model.js';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=v=>v===undefined?undefined:structuredClone(v);
export function rebaseBoards(base,local,remote){
 function merge(before,ours,theirs,key=''){
  if(key==='revision')return theirs;
  if(equal(ours,before))return copy(theirs);if(equal(theirs,before)||equal(ours,theirs))return copy(ours);
  if(ours===undefined||theirs===undefined)throw Error('conflict');
  if(Array.isArray(before)&&Array.isArray(ours)&&Array.isArray(theirs)&&['nodes','todos','documents'].includes(key)){
   const a=new Map(before.map(x=>[x.id,x])),b=new Map(ours.map(x=>[x.id,x])),c=new Map(theirs.map(x=>[x.id,x])),out=[];
   for(const id of new Set([...c.keys(),...b.keys()])){const result=merge(a.get(id),b.get(id),c.get(id));if(result!==undefined)out.push(result);}return out;
  }
  if(before&&ours&&theirs&&typeof before==='object'&&!Array.isArray(before)&&typeof ours==='object'&&typeof theirs==='object'){
   const result={};for(const name of new Set([...Object.keys(before),...Object.keys(ours),...Object.keys(theirs)])){const value=merge(before[name],ours[name],theirs[name],name);if(value!==undefined)result[name]=value;}return result;
  }
  throw Error('conflict');
 }
 return validate(merge(base,local,remote));
}
