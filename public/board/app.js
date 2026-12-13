import {SEED,validate,ancestors,displayBreadcrumb,colorOf,departmentTone,visibleNodes,addNode,deleteNode,layout,searchNodes,SIDES,SIDE_NAMES,attachNode,connectionPath,connectionEnds} from './model.js';
import {createBoardSync} from './cloud.js';
import {createTodoLists} from './todos.js';
import {installLinks} from './links.js';
import {createWorkspace} from './workspace.js';
import {createDocuments} from './documents.js';
import {createPlanner} from './planner.js';
import {initAccess} from './access.js';
if(document.documentElement.dataset.storage==='server')await initAccess();
const $=id=>document.getElementById(id),key='atlant-board-v1';
let state=layout(structuredClone(SEED)),selected='root',view={x:0,y:0,scale:1},mode='edit',drag=null,loadedRaw=null,noticeTimer,importing=null,addingOrigin=null;
const viewport=$('viewport'),world=$('world'),nodes=$('nodes'),connections=$('connections');
const hosted=document.documentElement.dataset.storage==='server';
const revealed=new Set();
const touches=new Map();
let pinch=null,multitouch=false,suppressClickUntil=0;
let boardLoaded=false;
let links=null;
const shownNodes=()=>visibleNodes(state,revealed);
const sync=hosted?createBoardSync({
 apply(board){
  const moving=drag?.node&&drag.moved?{id:drag.node.id,x:drag.node.x,y:drag.node.y}:null;
  state=board??layout(structuredClone(SEED));
  if(moving){const node=state.nodes.find(n=>n.id===moving.id);if(node){node.x=moving.x;node.y=moving.y;drag.node=node;}else drag=null;}
  if(!boardLoaded||!state.nodes.some(n=>n.id===selected))selected=state.rootId;
  draw();if(!boardLoaded){fit();boardLoaded=true;}
 },
 report(phase){
  const labels={loading:'Загружаем карту с сервера…',saved:'Сохранено на сервере',empty:'Новая карта · правки сохраняются на сервере',saving:'Сохраняем на сервере…',offline:'Сохранено в браузере · ждём сеть',memory:'Копия пока только в открытой вкладке · скачай карту',conflict:'На сервере есть более свежая карта · скачай свою копию',unavailable:'Сервер недоступен · попробуй загрузить снова'};
  $('save-status').textContent=labels[phase];
  if(phase==='waiting')$('save-status').textContent='Нет связи · карта осталась открытой';
  $('cloud-reload').hidden=!['conflict','unavailable'].includes(phase);
  $('cloud-reload').textContent=phase==='conflict'?'Открыть версию с сервера':'Повторить загрузку';
  $('cloud-reload').onclick=()=>{
   if(phase==='conflict'&&!confirm('Открыть версию с сервера? Скачай текущую карту, если хочешь сохранить её правки.'))return;
   sync.load(phase==='conflict');
  };
  const blocked=['loading','conflict','unavailable'].includes(phase);
  for(const id of ['add','add-free','edit','import'])$(id).disabled=blocked;
  todos.render();documents.render();planner.render();
 }
 ,draftKey:window.atlantSession?'atlant-board-draft:'+window.atlantSession.user.id:'atlant-board-cloud-draft-v1',
 isBusy:()=>!!drag||multitouch||!!document.querySelector('dialog[open]')||viewport.classList.contains('linking'),
 storage:{
  getItem:name=>localStorage.getItem(name),
  setItem:(name,value)=>localStorage.setItem(name,value),
  removeItem:name=>localStorage.removeItem(name)
 }
}):null;
function message(text){$('notice').textContent=text;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,5000);}
if(!hosted){try{loadedRaw=localStorage.getItem(key);if(loadedRaw){state=validate(JSON.parse(loadedRaw));selected=state.rootId;}}catch{message('Сохранённую карту не удалось открыть. Сначала скачай доступную версию; автоматическая перезапись отключена.');loadedRaw='unreadable';}}
function save(){
 if(sync){sync.queue(state);return true;}
 try{const current=localStorage.getItem(key);if(current!==loadedRaw){$('save-status').textContent='Есть другая версия — скачай свою карту';message('Карта изменилась в другой вкладке. Скачай свою версию перед обновлением страницы.');return false;}
 state.revision+=1;const raw=JSON.stringify(state);localStorage.setItem(key,raw);loadedRaw=raw;$('save-status').textContent='Сохранено в этом браузере';return true;
 }catch{$('save-status').textContent='Не сохранено — скачай карту';message('Браузер не разрешил сохранение. Скачай карту, чтобы сохранить изменения.');return false;}
}
window.addEventListener('storage',e=>{if(!hosted&&e.key===key&&e.newValue!==loadedRaw){$('save-status').textContent='В другой вкладке появилась новая версия';message('Другая вкладка изменила карту. Скачай свою версию перед обновлением страницы.');}});
function transform(){world.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.scale})`;world.style.setProperty('--label-scale',Math.max(.45,Math.min(1,view.scale)));$('scale').textContent=Math.round(view.scale*100)+'%';links?.refresh();}
function branchIds(shown){
 const children=new Map();
 for(const node of shown){
  if(!children.has(node.parent))children.set(node.parent,[]);
  children.get(node.parent).push(node.id);
 }
 const ids=new Set([selected]);
 for(const id of ids)for(const child of children.get(id)??[])ids.add(child);
 return ids;
}
function updateFocus(shown=shownNodes()){
 workspace.render();
 const path=ancestors(state,selected);
 const active=branchIds(shown);
 const above=new Set(path.slice(0,-1).map(node=>node.id));
 const overview=selected===state.rootId;
 const byId=new Map(shown.map(node=>[node.id,node]));
 const sizes=new Map();
 for(const el of nodes.children){
  const id=el.dataset.id;
  let size=1;
  if(!overview){
   if(id===selected)size=1.26;
   else if(active.has(id))size=1.09;
   else size=above.has(id) ? .88 : .8;
  }
  sizes.set(id,size);
  el.style.setProperty('--node-size',size);
  el.classList.toggle('selected',id===selected);
  el.classList.toggle('ancestor',above.has(id));
  el.classList.toggle('muted',!overview&&!above.has(id)&&!active.has(id));
  el.firstElementChild.setAttribute('aria-pressed',String(id===selected));

 }
 for(const line of connections.querySelectorAll('.wire,.wire-hit')){
  const node=byId.get(line.dataset.id);
  const parent=byId.get(node.parent);
  const curve=connectionPath(parent,node,sizes.get(parent.id),sizes.get(node.id));
  line.setAttribute('d',curve);
  line.style.d=`path("${curve}")`;
  line.classList.toggle('muted',!overview&&(!active.has(node.id)||node.id===selected));
 }

 links?.refresh();
}
function focusBranch(id,moveKeyboardFocus=false){
 const node=state.nodes.find(node=>node.id===id);
 if(!node)return;
 selected=id;
 if(node.collapsed&&!revealed.has(id)){
  revealed.add(id);
  draw();
 }else updateFocus();
 if(moveKeyboardFocus)Array.from(nodes.children).find(el=>el.dataset.id===id)?.firstElementChild.focus({preventScroll:true});
}
function draw(){
 nodes.replaceChildren();connections.replaceChildren();const shown=shownNodes();
 for(const n of shown){const color=colorOf(state,n.id);const el=document.createElement('div');el.className=`node ${color} ${n.id===state.rootId?'node-root':''}`;el.dataset.id=n.id;el.style.left=n.x+'px';el.style.top=n.y+'px';
 const block=document.createElement('button');block.className='node-main';block.type='button';block.setAttribute('aria-label',displayBreadcrumb(state,n.id)||n.title);
 const title=document.createElement('span');const tone=departmentTone(state,n.id);title.className='node-title'+(tone===null?'':' department-tone-'+tone);title.textContent=n.title;block.append(title);
 block.addEventListener('click',e=>focusBranch(n.id,e.detail===0));
 block.addEventListener('dblclick',()=>{selected=n.id;openEditor('edit');});el.append(block);
 if(n.todos.length){
  const count=document.createElement('small');
  count.className='node-task-count';
  count.textContent=n.todos.filter(todo=>todo.done).length+' / '+n.todos.length;
  block.append(count);
 }
 const path=document.createElement('p');path.className='node-path';path.textContent=n.id===state.rootId?'Мой оперативный штаб':n.parent===null?'Свободный блок':displayBreadcrumb(state,n.id);el.append(path);
 if(state.nodes.some(c=>c.parent===n.id)){const fold=document.createElement('button');const collapsed=n.collapsed&&!revealed.has(n.id);fold.className='fold';fold.textContent=collapsed?'+':'−';fold.setAttribute('aria-label',(collapsed?'Раскрыть':'Свернуть')+' ветку «'+n.title+'»');fold.setAttribute('aria-expanded',String(!collapsed));fold.addEventListener('click',()=>{if(sync&&!sync.canEdit())return;revealed.delete(n.id);n.collapsed=!collapsed;if(!shownNodes().some(v=>v.id===selected))selected=n.id;save();draw();});el.append(fold);}
 nodes.append(el);
 if(n.parent!==null){for(const kind of ['wire','wire-hit']){const line=document.createElementNS('http://www.w3.org/2000/svg','path');line.setAttribute('class',kind+' '+color);line.dataset.id=n.id;if(kind==='wire-hit'){line.setAttribute('tabindex','0');line.setAttribute('role','button');line.setAttribute('aria-label','Связь: '+state.nodes.find(p=>p.id===n.parent).title+' → '+n.title);}connections.append(line);}}
 }updateFocus(shown);transform();renderSearch();todos.render();documents.render();planner.render();
}
function fit(){
 selected=state.rootId;
 updateFocus();
 frameOverview();
}
function frameOverview(){
 const branch=shownNodes();
 const minX=Math.min(...branch.map(node=>node.x-16));
 const maxX=Math.max(...branch.map(node=>node.x+252));
 const minY=Math.min(...branch.map(node=>node.y-10));
 const maxY=Math.max(...branch.map(node=>node.y+170));
 const top=72;
 const width=viewport.clientWidth,height=Math.max(80,viewport.clientHeight-top-72);
 view.scale=Math.min(1.1,Math.max(.12,Math.min((width-44)/(maxX-minX),height/(maxY-minY))));
 view.x=width/2-(minX+maxX)/2*view.scale;
 view.y=top+height/2-(minY+maxY)/2*view.scale;
 transform();
}
function showIfOffscreen(node){
 const x=view.x+(node.x+118)*view.scale,y=view.y+(node.y+50)*view.scale;
 const width=viewport.clientWidth,height=viewport.clientHeight;
 if(x>=32&&x<=width-32&&y>=108&&y<=height-54)return;
 view.x+=width/2-x;
 view.y+=height/2-y;
 transform();
}
function zoom(factor,x=viewport.clientWidth/2,y=viewport.clientHeight/2){const next=Math.min(2.3,Math.max(.12,view.scale*factor));const ratio=next/view.scale;view.x=x-(x-view.x)*ratio;view.y=y-(y-view.y)*ratio;view.scale=next;transform();}
function cancelDrag(){
 const previous=drag;
 drag=null;
 viewport.classList.remove('dragging');
 if(previous?.node&&previous.moved){
  previous.node.x=previous.x;
  previous.node.y=previous.y;
  draw();
 }
}
function touchFrame(){
 const [first,second]=Array.from(touches.values());
 const rect=viewport.getBoundingClientRect();
 return {
  x:(first.x+second.x)/2-rect.left,
  y:(first.y+second.y)/2-rect.top,
  distance:Math.max(1,Math.hypot(second.x-first.x,second.y-first.y))
 };
}
function startPinch(){
 multitouch=true;
 cancelDrag();
 links.cancel();
 pinch={...touchFrame(),view:{...view}};
 suppressClickUntil=performance.now()+400;
}
function suppressGestureClick(event){
 if(performance.now()<suppressClickUntil){
  event.preventDefault();
  event.stopImmediatePropagation();
 }
}
viewport.addEventListener('click',suppressGestureClick,true);
viewport.addEventListener('dblclick',suppressGestureClick,true);
viewport.addEventListener('wheel',e=>{
 if(e.target.closest('#structure-tree'))return;
 e.preventDefault();
 if(multitouch)return;
 cancelDrag();
 links.cancel();
 const rect=viewport.getBoundingClientRect();
 const unit=e.deltaMode===1?16:e.deltaMode===2?viewport.clientHeight:1;
 const sensitivity=e.ctrlKey ? .01 : .0015;
 zoom(Math.exp(-e.deltaY*unit*sensitivity),e.clientX-rect.left,e.clientY-rect.top);
},{passive:false});
viewport.addEventListener('pointerdown',e=>{
 if(e.target.closest('#structure-tree'))return;
 if(e.pointerType==='touch'){
  touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(touches.size>=2){
   startPinch();
   for(const id of touches.keys())viewport.setPointerCapture(id);
  }
  if(multitouch){e.preventDefault();e.stopImmediatePropagation();return;}
 }
 if(e.button!==0||!e.isPrimary||e.target.closest('.fold,.wire-hit,.link-handle'))return;
 const node=state.nodes.find(node=>node.id===e.target.closest('.node')?.dataset.id);
 drag={node,clientX:e.clientX,clientY:e.clientY,x:node?.x??view.x,y:node?.y??view.y,moved:false,pointerId:e.pointerId};
 if(!node)viewport.setPointerCapture(e.pointerId);
});
viewport.addEventListener('pointermove',e=>{
 if(e.pointerType==='touch'&&touches.has(e.pointerId))touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(multitouch){
  if(pinch){
   const current=touchFrame();
   const scale=Math.min(2.3,Math.max(.12,pinch.view.scale*current.distance/pinch.distance));
   const ratio=scale/pinch.view.scale;
   view={x:current.x-(pinch.x-pinch.view.x)*ratio,y:current.y-(pinch.y-pinch.view.y)*ratio,scale};
   transform();
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  return;
 }
 if(!drag||drag.pointerId!==e.pointerId)return;
 const dx=e.clientX-drag.clientX,dy=e.clientY-drag.clientY;
 if(!drag.moved){
  if(Math.abs(dx)+Math.abs(dy)<4)return;
  drag.moved=true;
  viewport.setPointerCapture(e.pointerId);
  viewport.classList.add('dragging');
 }
 if(!drag.node){view.x=drag.x+dx;view.y=drag.y+dy;transform();}
 else if(!sync||sync.canEdit()){drag.node.x=drag.x+dx/view.scale;drag.node.y=drag.y+dy/view.scale;draw();}
});
function endDrag(e){
 if(e.type==='lostpointercapture'&&e.target!==viewport)return;
 touches.delete(e.pointerId);
 if(multitouch){
  pinch=touches.size>=2?{...touchFrame(),view:{...view}}:null;
  multitouch=touches.size>0;
  suppressClickUntil=performance.now()+400;
  e.preventDefault();
  e.stopImmediatePropagation();
  return;
 }
 if(!drag||drag.pointerId!==e.pointerId)return;
 if(e.type==='pointercancel'){cancelDrag();return;}
 const {node,moved}=drag;
 drag=null;
 viewport.classList.remove('dragging');
 if(node&&moved&&(!sync||sync.canEdit()))save();
}
viewport.addEventListener('pointerup',endDrag);viewport.addEventListener('pointercancel',endDrag);viewport.addEventListener('lostpointercapture',endDrag);
function updateEditorControls(){
 const parent=$('editor-parent').value;
 const depth=parent?ancestors(state,parent).length:0;
 $('parent-side').disabled=!parent;
 $('color').disabled=depth>=2;
 $('color-hint').hidden=depth<2;
}
function openEditor(which,origin=null){
 if(sync&&!sync.canEdit())return;
 mode=which;
 const adding=mode!=='edit';
 addingOrigin=origin;
 const node=state.nodes.find(node=>node.id===selected);
 $('dialog-title').textContent=adding?(mode==='free'?'Свободный блок':'Добавить ветку'):node.title;
 $('title').value=adding?'':node.title;
 $('color').value=adding?'':(node.color||'');
 const parentSelect=$('editor-parent');
 const options=[new Option('Свободный блок','')];
 for(const candidate of state.nodes){
  if(!adding&&ancestors(state,candidate.id).some(ancestor=>ancestor.id===node.id))continue;
  options.push(new Option(displayBreadcrumb(state,candidate.id)||candidate.title,candidate.id));
 }
 parentSelect.replaceChildren(...options);
 parentSelect.value=mode==='add'?selected:adding?'':(node.parent??'');
 parentSelect.disabled=!adding&&node.id===state.rootId;
 $('parent-side').value=adding?'':node.parentSide;
 $('block-settings').open=adding;
 updateEditorControls();
 if(parentSelect.disabled)$('parent-side').disabled=true;
 $('dialog-path').textContent=adding?'':(displayBreadcrumb(state,node.id)||node.title);
 $('delete-block').hidden=adding||node.id===state.rootId;
 todos.open(adding?null:node.id);
 documents.open(adding?null:node.id);
 workspace.openBlock(adding);
 $('editor').showModal();
 $('title').focus();
}
$('editor-parent').onchange=()=>{$('parent-side').value='';updateEditorControls();};
$('add').onclick=()=>openEditor('add');
$('add-free').onclick=()=>openEditor('free');
$('edit').onclick=()=>openEditor('edit');
$('cancel').onclick=$('close').onclick=()=>$('editor').close();
viewport.addEventListener('dblclick',e=>{
 if(e.target.closest('.node,#structure-tree'))return;
 const rect=viewport.getBoundingClientRect();
 openEditor('free',{x:(e.clientX-rect.left-view.x)/view.scale-118,y:(e.clientY-rect.top-view.y)/view.scale-50});
});
$('delete-block').onclick=()=>{
 if(sync&&!sync.canEdit())return;
 const board=state;
 const node=board.nodes.find(node=>node.id===selected);
 if(mode!=='edit'||!node||node.id===state.rootId)return;
 const parent=board.nodes.find(parent=>parent.id===node.parent);
 const hasChildren=board.nodes.some(child=>child.parent===node.id);
 $('delete-title').textContent='Удалить «'+node.title+'»?';
 const childrenNote=parent?'Дочерние ветки перейдут в «'+parent.title+'».':'Дочерние ветки станут свободными блоками.';
 $('delete-description').textContent=(hasChildren?childrenNote:'Блок будет удалён с доски.')+(node.todos.length?' Дела этого блока тоже будут удалены.':'')+(node.documents?.length?' Документы этого блока исчезнут из каталога.':'');
 const dialog=$('confirm-delete');
 dialog.returnValue='';
 dialog.onclose=()=>{
  if(dialog.returnValue!=='delete'||state!==board||(sync&&!sync.canEdit()))return;
  state=deleteNode(state,node.id);
  revealed.delete(node.id);
  selected=parent?.id??state.rootId;
  $('editor').close();
  save();
  draw();
  Array.from(nodes.children).find(el=>el.dataset.id===selected)?.firstElementChild.focus({preventScroll:true});
 };
 dialog.showModal();
};
$('node-form').onsubmit=e=>{
 e.preventDefault();
 if(sync&&!sync.canEdit())return;
 const name=$('title').value.trim();
 if(!name){workspace.showBlockTab('overview');$('title').setCustomValidity('Напиши название блока.');$('title').reportValidity();return;}
 try{
  const adding=mode!=='edit';
  const parent=$('editor-parent').value||null;
  const side=$('parent-side').value||null;
  let draft=structuredClone(state);
  let id=selected;
  if(adding){
   id=crypto.randomUUID();
   const origin=addingOrigin??{x:(viewport.clientWidth/2-view.x)/view.scale-118,y:(viewport.clientHeight/2-view.y)/view.scale-50};
   draft=addNode(draft,parent,name,id,origin);
   if(parent&&side)draft=attachNode(draft,id,parent,side);
  }else{
   const previous=draft.nodes.find(node=>node.id===id);
   if(id!==draft.rootId&&(parent!==previous.parent||(parent&&side!==previous.parentSide))){
    draft=attachNode(draft,id,parent,side);
   }
  }
  const node=draft.nodes.find(node=>node.id===id);
  node.title=name;
  if(!$('color').disabled){
   if($('color').value)node.color=$('color').value;
   else delete node.color;
  }
  state=validate(draft);
  selected=id;
  save();
  draw();
  $('editor').close();
  if(adding)showIfOffscreen(state.nodes.find(node=>node.id===id));
 }catch(error){message(error.message);}
};
$('title').oninput=()=>$('title').setCustomValidity('');$('fit').onclick=fit;$('in').onclick=()=>zoom(1.2);$('out').onclick=()=>zoom(1/1.2);
$('export').onclick=()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='Атлант-карта-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);message('Файл карты подготовлен.');};
$('import').onclick=()=>$('file').click();$('file').onchange=async()=>{const file=$('file').files[0];$('file').value='';if(!file)return;try{if(file.size>1e6)throw Error('Файл слишком большой. Максимум — 1 МБ.');importing=validate(JSON.parse(await file.text()));$('confirm-import').showModal();}catch(err){message(err instanceof SyntaxError?'Не удалось прочитать файл карты.':err.message);}};
$('confirm-import').addEventListener('close',()=>{if($('confirm-import').returnValue==='load'&&importing&&(!sync||sync.canEdit())){state=importing;selected=state.rootId;save();draw();fit();message('Карта загружена.');}importing=null;});
function jumpTo(node){
 for(const parent of ancestors(state,node.id).slice(0,-1))revealed.add(parent.id);
 selected=node.id;
 $('board-query').value='';
 draw();
 focusBranch(node.id,true);
 showIfOffscreen(node);
}
function renderSearch(){
 const query=$('board-query').value.trim();
 const matches=query?searchNodes(state,query):[];
 $('board-results').hidden=!query;
 $('board-result-count').textContent=matches.length>30?'Показаны первые 30 из '+matches.length:matches.length?'Найдено: '+matches.length:'Ничего не найдено';
 const list=$('board-result-list');
 list.replaceChildren();
 for(const {node} of matches.slice(0,30)){
  const item=document.createElement('li');
  const button=document.createElement('button');
  const label=document.createElement('small');
  button.type='button';
  button.textContent=node.title;
  label.textContent=displayBreadcrumb(state,node.id)||node.title;
  button.append(label);
  button.addEventListener('click',()=>jumpTo(node));
  item.append(button);
  list.append(item);
 }
}
$('board-query').addEventListener('input',renderSearch);
$('board-query').addEventListener('keydown',e=>{
 if(e.key==='Enter'){$('board-result-list').querySelector('button')?.click();e.preventDefault();}
 if(e.key==='Escape'){$('board-query').value='';renderSearch();}
});
const canEdit=()=>!sync||sync.canEdit();
const workspace=createWorkspace({
 getState:()=>state,getSelected:()=>selected,
 onSelect:id=>focusBranch(id),
 onEdit(id){selected=id;openEditor('edit');}
});
const todos=createTodoLists({
 getState:()=>state,canEdit,getMembers:()=>window.atlantSession?.members??[],
 onChange(board){state=board;save();draw();},
 onOpen(id){jumpTo(state.nodes.find(node=>node.id===id));openEditor('edit');},
 onError:message
});
const planner=createPlanner({getState:()=>state,getSelected:()=>selected,todos,canEdit});
const documents=createDocuments({
 getState:()=>state,canEdit,hosted,
 onChange(board){state=board;save();draw();},
 onError:message,
 onOpenBlock(id){selected=id;openEditor('edit');workspace.showBlockTab('documents');}
});
links=installLinks({
 viewport,world,connections,getState:()=>state,canEdit,
 getZoom:()=>view.scale,
 getGeometry(id){const node=state.nodes.find(n=>n.id===id),parent=state.nodes.find(n=>n.id===node?.parent);if(!parent||!shownNodes().some(n=>n.id===id))return null;const size=n=>Number(Array.from(nodes.children).find(el=>el.dataset.id===n.id)?.style.getPropertyValue('--node-size')||1);return {...connectionEnds(parent,node,size(parent),size(node)),parentSide:node.parentSide,childSide:node.childSide};},
 toWorld:(x,y)=>{const rect=viewport.getBoundingClientRect();return {x:(x-rect.left-view.x)/view.scale,y:(y-rect.top-view.y)/view.scale};},
 onChange(board,id){state=board;selected=id;save();draw();},
 onError:message
});
draw();frameOverview();new ResizeObserver(()=>{if(selected===state.rootId)frameOverview();}).observe(viewport);
if(sync){
 $('storage-note').textContent='Правки сохраняются на сервере. Для переноса прежней карты загрузи её файл.';
 $('import-warning').textContent='Загруженная карта заменит текущую. Перед заменой можно скачать копию.';
 window.addEventListener('online',sync.flush);
 sync.load();
}else if(!loadedRaw)save();
