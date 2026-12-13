import test from 'node:test';
import assert from 'node:assert/strict';
import {SEED,layout,validate,reconnect,connectionEnds,projectToBorder} from '../public/board/model.js';
import {closestBorderTarget} from '../public/board/links.js';
const fresh=()=>layout(structuredClone(SEED));
test('произвольные места крепления сохраняются, старые связи остаются в центрах сторон',()=>{
 const old=fresh(),before=connectionEnds(old.nodes.find(n=>n.id==='project'),old.nodes.find(n=>n.id==='product'));
 let {board}=reconnect(old,'product','start','project',{side:'right',offset:.23});
 board=reconnect(board,'product','end','product',{side:'left',offset:.74}).board;
 const saved=validate(JSON.parse(JSON.stringify(board))),node=saved.nodes.find(n=>n.id==='product');
 assert.equal(saved.version,5);assert.equal(node.parentOffset,.23);assert.equal(node.childOffset,.74);
 assert.deepEqual([node.x,node.y],[old.nodes.find(n=>n.id==='product').x,old.nodes.find(n=>n.id==='product').y]);
 const legacy=validate({...old,version:4}),ends=connectionEnds(legacy.nodes.find(n=>n.id==='project'),legacy.nodes.find(n=>n.id==='product'));
 assert.deepEqual(ends,before);assert.notDeepEqual(connectionEnds(saved.nodes.find(n=>n.id==='project'),node),before);
 for(const offset of [-.1,1.1,NaN,Infinity])assert.throws(()=>validate({...saved,nodes:saved.nodes.map(n=>n.id==='product'?{...n,parentOffset:offset}:n)}));
});
test('перенос обоих концов изменяет связь без потери блоков и отклоняет цикл',()=>{
 const old=fresh();let {board}=reconnect(old,'product','start','brand',{side:'left',offset:.4});
 assert.equal(board.nodes.find(n=>n.id==='product').parent,'brand');
 board=reconnect(board,'product','end','operations',{side:'top',offset:.8}).board;
 assert.equal(board.nodes.find(n=>n.id==='product').parent,null);assert.equal(board.nodes.find(n=>n.id==='operations').parent,'brand');assert.equal(board.nodes.length,old.nodes.length);
 assert.throws(()=>reconnect(old,'project','start','product',{side:'top',offset:.4}),/собственной/);
 assert.throws(()=>reconnect(old,'product','end','root',{side:'bottom',offset:.4}));
 assert.equal(reconnect(old,'product','start',null).board.nodes.find(n=>n.id==='product').parent,null);
 assert.equal(old.nodes.find(n=>n.id==='product').parent,'project');
});
test('координата у рамки проецируется на ближайшую сторону',()=>{
 assert.deepEqual(projectToBorder({left:10,top:20,width:200,height:100},209,47),{side:'right',offset:.27});
 assert.deepEqual(projectToBorder({left:10,top:20,width:200,height:100},80,19),{side:'top',offset:.35});
});

test('промах притягивается к ближайшей допустимой рамке, а не к центру блока',()=>{
 const items=[{id:'large',rect:{left:0,top:0,width:300,height:100}},{id:'small',rect:{left:340,top:0,width:30,height:100}}];
 assert.equal(closestBorderTarget(items,308,30).id,'large');assert.equal(closestBorderTarget(items,308,30).anchor.side,'right');assert.equal(closestBorderTarget(items,308,30,56,t=>t.id!=='large').id,'small');assert.equal(closestBorderTarget(items,310,150).id,'large');
});
test('далёкий промах или отсутствие допустимой рамки не выбирает цель',()=>{
 const items=[{id:'one',rect:{left:0,top:0,width:100,height:100}}];assert.equal(closestBorderTarget(items,1000,1000),null);assert.equal(closestBorderTarget(items,120,50,56,()=>false),null);assert.equal(closestBorderTarget(items,120,50,10),null);
});
