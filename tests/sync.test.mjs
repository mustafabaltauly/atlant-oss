import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardSync} from '../public/board/cloud.js';
import {rebaseBoards} from '../public/board/sync-merge.js';
import {SEED,layout} from '../public/board/model.js';
const fresh=()=>layout(structuredClone(SEED));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function client(request){const values=new Map(),result={phase:'',board:null};result.sync=createBoardSync({request,apply:b=>result.board=b,report:p=>result.phase=p,storage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}});return result;}
test('правка во время отправки сохраняется вместе с параллельной правкой CTO',async()=>{
 const initial=fresh(),ack=deferred(),sent=deferred();let calls=0,last;
 const c=client(async(_,opts)=>{if(opts.method!=='PUT')return Response.json({revision:1,board:initial,merge:true});calls++;last=JSON.parse(opts.body);if(calls===1){sent.resolve();return ack.promise;}return Response.json({revision:3,board:last.board,merge:true});});
 try{
  await c.sync.load();const one=structuredClone(initial);one.nodes.find(n=>n.id==='product').title='Моя правка';c.sync.queue(one);const sending=c.sync.flush();await sent.promise;
  const two=structuredClone(one);two.nodes.find(n=>n.id==='product').todos.push({id:'later',text:'Написано во время отправки',done:false,starredAt:null});c.sync.queue(two);
  const merged=structuredClone(one);merged.nodes.find(n=>n.id==='marketing').title='Маркетинг CTO';merged.revision=2;ack.resolve(Response.json({revision:2,board:merged,merge:true}));await sending;await c.sync.flush();
  assert.equal(c.phase,'saved');assert.equal(last.revision,2);assert.equal(c.board.nodes.find(n=>n.id==='marketing').title,'Маркетинг CTO');assert.equal(c.board.nodes.find(n=>n.id==='product').todos[0].id,'later');
 }finally{c.sync.stop();}
});
test('обновление из сети не затирает правку, начатую пока ответ был в пути',async()=>{
 const initial=fresh(),remote=structuredClone(initial),wait=deferred();let count=0;remote.nodes[0].title='Сервер';const c=client(async()=>++count===1?Response.json({revision:1,board:initial,merge:true}):wait.promise);
 try{await c.sync.load();const refresh=c.sync.refresh(),local=structuredClone(initial);local.nodes[0].title='Локальная правка';c.sync.queue(local);wait.resolve(Response.json({revision:2,board:remote,merge:true}));await refresh;assert.equal(c.phase,'saving');assert.equal(c.board.nodes[0].title,initial.nodes[0].title);assert(c.sync.canEdit());}finally{c.sync.stop();}
});
test('одновременная правка одного поля сохраняет конфликт вместо выбора победителя',()=>{
 const base=fresh(),local=structuredClone(base),remote=structuredClone(base);local.nodes[0].title='Я';remote.nodes[0].title='CTO';assert.throws(()=>rebaseBoards(base,local,remote),/conflict/);
});
