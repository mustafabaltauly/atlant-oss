import test from 'node:test';import assert from 'node:assert/strict';
import {SEED,validate,layout,breadcrumb,colorOf,visibleNodes,addNode,attachNode,deleteNode} from '../public/board/model.js';
const fresh=()=>validate(structuredClone(SEED));
test('путь и цвет наследуются и обновляются после переименования',()=>{const s=fresh();assert.equal(colorOf(s,'marketing'),'green');s.nodes.find(n=>n.id==='project').title='Моя Проект';assert.equal(breadcrumb(s,'marketing'),'Атлант → Моя Проект → Маркетинг');});
test('импорт отклоняет цикл, потерянного родителя и повтор',()=>{for(const change of [s=>s.nodes[1].parent='product',s=>s.nodes[1].parent='missing',s=>s.nodes[1].id='root']){const s=fresh();change(s);assert.throws(()=>validate(s));}});
test('импорт ограничивает поля и не пропускает опасные значения цвета',()=>{const s=fresh();s.nodes[1].color='__proto__';assert.throws(()=>validate(s));s.nodes[1].color='green';s.nodes[1].x=Infinity;assert.throws(()=>validate(s));});
test('раскладка не перекрывает соседние блоки и сохраняется при обмене файлом',()=>{const s=layout(fresh());for(const a of s.nodes)for(const b of s.nodes){if(a.id!==b.id&&a.y===b.y)assert.ok(Math.abs(a.x-b.x)>=236);}assert.deepEqual(validate(JSON.parse(JSON.stringify(s))),s);});
test('свёрнутая ветка сохраняет скрытые блоки; добавление раскрывает её',()=>{let s=layout(fresh());s.nodes.find(n=>n.id==='project').collapsed=true;assert.equal(visibleNodes(s).length,6);s=addNode(s,'project','Новая ветка','new');assert.equal(visibleNodes(s).length,10);assert.equal(colorOf(s,'new'),'green');assert.equal(s.nodes.length,10);});
test('старая карта мигрирует без перемещения, новая допускает свободные ветки',()=>{
 const legacy=structuredClone(SEED);
 legacy.nodes[1].x=785;
 const migrated=validate(legacy);
 assert.equal(migrated.version,5);
 assert.equal(migrated.rootId,'root');
 assert.equal(migrated.nodes[1].x,785);
 assert.deepEqual(migrated.nodes[1].todos,[]);
 legacy.nodes[1].parent=null;
 assert.throws(()=>validate(legacy));
 const floating=addNode(migrated,null,'Идея','idea',{x:3000,y:2000});
 assert.equal(floating.nodes.find(n=>n.id==='idea').parent,null);
 assert.deepEqual(validate(JSON.parse(JSON.stringify(floating))),floating);
 const linked=attachNode(floating,'idea','project','top','bottom');
 assert.equal(linked.nodes.find(n=>n.id==='idea').parentSide,'top');
 assert.equal(linked.nodes.find(n=>n.id==='idea').childSide,'bottom');
 assert.throws(()=>attachNode(linked,'project','idea'));
 assert.throws(()=>attachNode(linked,'root','idea'));
 const detached=attachNode(linked,'project',null);
 const deleted=deleteNode(detached,'project');
 assert.equal(deleted.nodes.find(n=>n.id==='idea').parent,null);
 assert.ok(visibleNodes(deleted).some(n=>n.id==='idea'));
});
test('новые блоки выбирают свободное место без изменения сохранённых позиций',()=>{
 let board=layout(fresh());
 const before=board.nodes.map(n=>[n.id,n.x,n.y]);
 for(let i=0;i<12;i++){
  const previous=board;
  board=addNode(board,'project','Блок '+i,'added-'+i);
  const added=board.nodes.at(-1);
  for(const node of previous.nodes)assert.ok(Math.abs(added.x-node.x)>=300||Math.abs(added.y-node.y)>=190);
 }
 assert.deepEqual(board.nodes.slice(0,before.length).map(n=>[n.id,n.x,n.y]),before);
});
test('дела и порядок звёзд сохраняются, некорректные дела отклоняются',()=>{
 const board=fresh();
 board.nodes[1].todos=[{id:'a',text:'Первое дело',done:false,starredAt:123},{id:'b',text:'Сделанное дело',done:true,starredAt:124}];
 assert.deepEqual(validate(JSON.parse(JSON.stringify(board))),board);
 const invalid=structuredClone(board);
 invalid.nodes[1].todos.push({...invalid.nodes[1].todos[0]});
 assert.throws(()=>validate(invalid));
 invalid.nodes[1].todos=[{id:'c',text:'Дело',done:false,starredAt:-1}];
 assert.throws(()=>validate(invalid));
});

test('старые карты сохраняют блоки и дела, новые даты и документы переживают обмен JSON',()=>{
 const old=layout(structuredClone(SEED));const node=old.nodes[1];
 node.todos=[{id:'planned',text:'Задача',done:false,starredAt:null,schedule:{kind:'date',date:'2026-11-13'}}];
 node.documents=[{id:'note',kind:'note',title:'Заметка',content:'<h2>План</h2><p>Текст</p>'},{id:'url',kind:'link',title:'Сайт',url:'https://example.org'},{id:'file',kind:'file',title:'Файл',fileId:'00000000-0000-4000-8000-000000000001',name:'Файл.pdf',size:12}];
 const restored=validate(JSON.parse(JSON.stringify(old)));
 assert.equal(restored.version,5);assert.deepEqual(restored.nodes[1].documents,node.documents);assert.deepEqual(restored.nodes[1].todos,node.todos);assert.equal(restored.nodes[1].x,node.x);
 const older=validate({version:2,rootId:'root',nodes:structuredClone(old.nodes)});assert.deepEqual(older.nodes[1].documents,node.documents);
});
test('документы и даты отклоняют опасные ссылки, дубли и невозможные даты',()=>{
 const board=layout(structuredClone(SEED));
 board.nodes[1].documents=[{id:'x',title:'X',kind:'link',url:'javascript:alert(1)'}];assert.throws(()=>validate(board));
 board.nodes[1].documents=[{id:'x',title:'X',kind:'note',content:'text'},{id:'x',title:'Y',kind:'note',content:'text'}];assert.throws(()=>validate(board));
 delete board.nodes[1].documents;board.nodes[1].todos=[{id:'t',text:'X',done:false,starredAt:null,schedule:{kind:'date',date:'2026-02-30'}}];assert.throws(()=>validate(board));
});
