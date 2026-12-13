export const PALETTE={neutral:'Штаб',green:'Проект',purple:'Личное развитие',orange:'Управление'};
export const SEED={version:1,revision:0,nodes:[
 {id:'root',parent:null,title:'Атлант',color:'neutral',x:0,y:0},
 {id:'project',parent:'root',title:'Проект',color:'green',x:0,y:0},
 {id:'brand',parent:'root',title:'Личное развитие',color:'purple',x:0,y:0},
 {id:'manage',parent:'root',title:'Управление',color:'orange',x:0,y:0},
 {id:'product',parent:'project',title:'Продукт',x:0,y:0},
 {id:'marketing',parent:'project',title:'Маркетинг',x:0,y:0},
 {id:'operations',parent:'project',title:'Операционка',x:0,y:0},
 {id:'content',parent:'brand',title:'Контент',x:0,y:0},
 {id:'priorities',parent:'manage',title:'Приоритеты и решения',x:0,y:0}
]};
export function validate(input){
 if(!input||![1,2,3,4,5].includes(input.version)||!Array.isArray(input.nodes)||!input.nodes.length||input.nodes.length>500)throw Error('Нужен файл карты Атланта: от 1 до 500 блоков.');
 let todoCount=0;
 const nodes=input.nodes.map(n=>{
  if(!n||typeof n.id!=='string'||!n.id||n.id.length>100||typeof n.title!=='string'||!n.title.trim()||n.title.trim().length>100||!Number.isFinite(n.x)||!Number.isFinite(n.y)||Math.abs(n.x)>1e6||Math.abs(n.y)>1e6||(n.parent!==null&&typeof n.parent!=='string')||(n.color!==undefined&&!Object.hasOwn(PALETTE,n.color)))throw Error('В файле есть некорректный блок.');
  const parentSide=n.parentSide??'bottom',childSide=n.childSide??'top';
  if(!SIDES.includes(parentSide)||!SIDES.includes(childSide))throw Error('Некорректная сторона связи.');
  for(const key of ['parentOffset','childOffset'])if(n[key]!==undefined&&(!Number.isFinite(n[key])||n[key]<0||n[key]>1))throw Error('Некорректное место крепления связи.');
  const todos=n.todos??[];
  if(!Array.isArray(todos)||todos.length>200)throw Error('В блоке может быть до 200 дел.');
  todoCount+=todos.length;
  const ids=new Set();
  const tasks=todos.map(todo=>{
   if(!todo||typeof todo.id!=='string'||!todo.id||todo.id.length>100||ids.has(todo.id)||typeof todo.text!=='string'||!todo.text.trim()||todo.text.trim().length>500||typeof todo.done!=='boolean'||(todo.starredAt!==null&&(!Number.isSafeInteger(todo.starredAt)||todo.starredAt<0)))throw Error('В файле есть некорректное дело.');
   ids.add(todo.id);
   let schedule;
   if(todo.schedule!==undefined){
    const value=todo.schedule;
    if(!value||!['date','week','backlog','ideas'].includes(value.kind))throw Error('Некорректное планирование задачи.');
    if(['date','week'].includes(value.kind)&&(!validDate(value.date)||(value.kind==='week'&&new Date(value.date+'T12:00:00Z').getUTCDay()!==1)))throw Error('Некорректная дата задачи.');
    schedule={kind:value.kind,...(['date','week'].includes(value.kind)?{date:value.date}:{})};
   }
   const extra={};
   if(todo.description!==undefined){if(typeof todo.description!=='string'||todo.description.length>10000)throw Error('Описание задачи слишком большое.');extra.description=todo.description;}
   if(todo.links!==undefined){if(!Array.isArray(todo.links)||todo.links.length>20)throw Error('В задаче может быть до 20 ссылок.');extra.links=todo.links.map(link=>{if(!link||!safeUrl(link.url)||typeof link.title!=='string'||link.title.length>200)throw Error('Некорректная ссылка задачи.');return {title:link.title,url:link.url};});}
   if(todo.status!==undefined){if(!['not_started','in_progress','blocked','done'].includes(todo.status))throw Error('Некорректный статус задачи.');extra.status=todo.status;}
   if(todo.assignee!==undefined){if(todo.assignee!==null&&(typeof todo.assignee!=='string'||todo.assignee.length>100))throw Error('Некорректный исполнитель.');extra.assignee=todo.assignee;}
   if(todo.archived!==undefined){if(typeof todo.archived!=='boolean')throw Error('Некорректный архив задачи.');extra.archived=todo.archived;}
   if(todo.parentTask!==undefined){const p=todo.parentTask;if(!p||typeof p.nodeId!=='string'||typeof p.taskId!=='string'||p.nodeId.length>100||p.taskId.length>100)throw Error('Некорректная родительская задача.');extra.parentTask={nodeId:p.nodeId,taskId:p.taskId};}
   return {id:todo.id,text:todo.text.trim(),done:extra.status?extra.status==='done':todo.done,starredAt:todo.starredAt,...(schedule?{schedule}:{}),...extra};
  });
  if(n.documents!==undefined&&!Array.isArray(n.documents))throw Error('Некорректный список документов.');
  if(n.scope!==undefined&&(typeof n.scope!=='string'||n.scope.length>100))throw Error('Некорректная область блока.');
  return {id:n.id,parent:n.parent,title:n.title.trim(),x:n.x,y:n.y,...(n.color?{color:n.color}:{}),...(n.scope?{scope:n.scope}:{}),collapsed:!!n.collapsed,parentSide,childSide,...(n.parentOffset!==undefined?{parentOffset:n.parentOffset}:{}),...(n.childOffset!==undefined?{childOffset:n.childOffset}:{}),todos:tasks,...(n.documents?.length?{documents:validateDocuments(n.documents)}:{})};
 });
 if(todoCount>2000)throw Error('На доске может быть до 2000 дел.');
 const byId=new Map(nodes.map(n=>[n.id,n]));
 const roots=nodes.filter(n=>n.parent===null);
 const rootId=input.version===1?roots[0]?.id:input.rootId;
 if(byId.size!==nodes.length||!byId.has(rootId)||byId.get(rootId).parent!==null||(input.version===1&&roots.length!==1))throw Error('У карты должен быть главный блок и уникальные блоки.');
 for(const node of nodes){const seen=new Set();let n=node;while(n){if(seen.has(n.id))throw Error('Ветки не могут замыкаться в круг.');seen.add(n.id);if(n.parent!==null&&!byId.has(n.parent))throw Error('У одного из блоков потеряна верхняя ветка.');n=byId.get(n.parent);}}
 const taskKey=(nodeId,taskId)=>JSON.stringify([nodeId,taskId]);
 const allTasks=new Map(nodes.flatMap(node=>node.todos.map(todo=>[taskKey(node.id,todo.id),todo])));
 for(const node of nodes)for(const todo of node.todos){
  if(todo.parentTask&&!allTasks.has(taskKey(todo.parentTask.nodeId,todo.parentTask.taskId)))delete todo.parentTask;
  const seen=new Set([taskKey(node.id,todo.id)]);let parent=todo.parentTask;
  while(parent){const key=taskKey(parent.nodeId,parent.taskId);if(seen.has(key))throw Error('Подзадачи не могут замыкаться в круг.');seen.add(key);parent=allTasks.get(key)?.parentTask;}
 }
 const board={version:5,rootId,revision:Number.isSafeInteger(input.revision)&&input.revision>=0?input.revision:0,nodes};
 if(new TextEncoder().encode(JSON.stringify(board)).length>950000)throw Error('Карта слишком большая. Сократи текст дел или количество блоков.');
 return board;
}
export function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
export function safeUrl(value){if(typeof value!=='string'||value.length>4000)return false;try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}}
function validateDocuments(documents){
 if(!Array.isArray(documents)||documents.length>200)throw Error('В блоке может быть до 200 документов.');
 const ids=new Set();
 return documents.map(doc=>{
  if(!doc||typeof doc.id!=='string'||!doc.id||doc.id.length>100||ids.has(doc.id)||typeof doc.title!=='string'||!doc.title.trim()||doc.title.length>200||!['note','link','file'].includes(doc.kind))throw Error('Некорректный документ.');
  ids.add(doc.id);const base={id:doc.id,title:doc.title.trim(),kind:doc.kind};
  if(doc.kind==='note'){if(typeof doc.content!=='string'||doc.content.length>100000)throw Error('Заметка слишком большая.');return {...base,content:doc.content};}
  if(doc.kind==='link'){if(!safeUrl(doc.url))throw Error('Укажи ссылку с https:// или http://.');return {...base,url:doc.url};}
  if(typeof doc.fileId!=='string'||!/^[0-9a-f-]{36}$/.test(doc.fileId)||typeof doc.name!=='string'||doc.name.length>255||!Number.isSafeInteger(doc.size)||doc.size<0||doc.size>10485760)throw Error('Некорректный файл.');
  return {...base,fileId:doc.fileId,name:doc.name,size:doc.size};
 });
}
export const SIDES=['bottom','right','left','top'];
export const SIDE_NAMES={bottom:'Снизу',right:'Справа',left:'Слева',top:'Сверху'};
const vectors={bottom:[0,1],right:[1,0],left:[-1,0],top:[0,-1]};
const opposite={bottom:'top',top:'bottom',left:'right',right:'left'};
export function ancestors(state,id){const result=[];let n=state.nodes.find(n=>n.id===id);while(n){result.unshift(n);n=state.nodes.find(p=>p.id===n.parent);}return result;}
export function breadcrumb(state,id){return ancestors(state,id).map(n=>n.title).join(' → ');}
export function searchNodes(state, query){
 const normalize=value=>value.toLocaleLowerCase('ru').replaceAll('ё','е');
 const words=normalize(query).trim().split(/\s+/).filter(Boolean);
 if(!words.length)return [];
 const matches=state.nodes.map(node=>{
  const path=breadcrumb(state,node.id);
  const title=normalize(node.title);
  const normalizedPath=normalize(path);
  return {node,path,byTitle:words.every(word=>title.includes(word)),matches:words.every(word=>normalizedPath.includes(word))};
 });
 return matches.filter(match=>match.matches).sort((a,b)=>Number(b.byTitle)-Number(a.byTitle));
}
export function displayBreadcrumb(state,id){return ancestors(state,id).filter(n=>n.id!==state.rootId).slice(-3).map(n=>n.title).join(' → ');}
export function colorOf(state,id){const path=ancestors(state,id);const root=path[0];return path.slice(0,root.id===state.rootId?2:1).reverse().find(n=>n.color)?.color||'neutral';}
export function departmentTone(state,id){const path=ancestors(state,id);const department=path[path[0].id===state.rootId?2:1];if(!department)return null;const siblings=state.nodes.filter(n=>n.parent===department.parent);return siblings.findIndex(n=>n.id===department.id)%4;}
export function visibleNodes(state,revealed=new Set()){return state.nodes.filter(n=>ancestors(state,n.id).slice(0,-1).every(p=>!p.collapsed||revealed.has(p.id)));}
function clearance(point,node){
 const dx=Math.max(node.x-point.x-300,point.x-node.x-300,0);
 const dy=Math.max(node.y-point.y-190,point.y-node.y-190,0);
 return dx*dx+dy*dy;
}
export function findSpace(state,origin,excludeId=null){
 const occupied=state.nodes.filter(n=>n.id!==excludeId);
 for(let ring=1;ring<=state.nodes.length+1;ring++){
  const candidates=SIDES.map(side=>{
   const [dx,dy]=vectors[side];
   const point={x:origin.x+dx*350*ring,y:origin.y+dy*240*ring,side};
   return {...point,space:Math.min(...occupied.map(node=>clearance(point,node)),Infinity)};
  }).sort((a,b)=>b.space-a.space);
  if(candidates[0].space>0)return candidates[0];
 }
 throw Error('Для нового блока не удалось найти свободное место.');
}
export function addNode(state,parent,title,id,origin={x:0,y:0}){
 const draft=validate(state);
 const p=draft.nodes.find(n=>n.id===parent);
 if(parent!==null&&!p)throw Error('Выберите верхний блок.');
 const place=!p&&draft.nodes.every(node=>clearance(origin,node)>0)
  ?{...origin,side:'bottom'}
  :findSpace(draft,p??origin,p?.id??null);
 if(p)p.collapsed=false;
 draft.nodes.push({id,parent,title,x:place.x,y:place.y,parentSide:place.side,childSide:opposite[place.side],todos:[]});
 return validate(draft);
}
export function attachNode(state,id,parent,parentSide=null,childSide=null){
 const node=state.nodes.find(node=>node.id===id);
 const target=state.nodes.find(node=>node.id===parent);
 if(!node||id===state.rootId||(parent!==null&&!target))throw Error('Эту связь нельзя изменить.');
 if(parent!==null&&ancestors(state,parent).some(node=>node.id===id))throw Error('Нельзя прикрепить блок к его собственной ветке.');
 const draft=structuredClone(state);
 const changed=draft.nodes.find(node=>node.id===id);
 changed.parent=parent;
 if(target){
  const dx=node.x-target.x,dy=node.y-target.y;
  const side=parentSide??(Math.abs(dx)/350>Math.abs(dy)/240?(dx>0?'right':'left'):(dy>0?'bottom':'top'));
  changed.parentSide=side;
  changed.childSide=childSide??opposite[side];
  draft.nodes.find(node=>node.id===parent).collapsed=false;
 }
 return validate(draft);
}
export function borderPoint(node,side,offset=.5,scale=1){
 const dx=side==='left'?-118:side==='right'?118:(offset-.5)*236;
 const dy=side==='top'?-50:side==='bottom'?50:(offset-.5)*100;
 return {x:node.x+118+dx*scale,y:node.y+50+dy*scale};
}
export function connectionEnds(parent,node,parentScale=1,nodeScale=1){return {start:borderPoint(parent,node.parentSide,node.parentOffset??.5,parentScale),end:borderPoint(node,node.childSide,node.childOffset??.5,nodeScale)};}
export function curveBetween(start,end,fromSide='bottom',toSide='top'){
 const from=vectors[fromSide],to=vectors[toSide],bend=Math.max(50,Math.min(180,Math.hypot(end.x-start.x,end.y-start.y)*.4));
 return `M ${start.x} ${start.y} C ${start.x+from[0]*bend} ${start.y+from[1]*bend}, ${end.x+to[0]*bend} ${end.y+to[1]*bend}, ${end.x} ${end.y}`;
}
export function connectionPath(parent,node,parentScale=1,nodeScale=1){const {start,end}=connectionEnds(parent,node,parentScale,nodeScale);return curveBetween(start,end,node.parentSide,node.childSide);}
export function projectToBorder(rect,x,y){
 const distances={left:Math.abs(x-rect.left),right:Math.abs(x-(rect.left+rect.width)),top:Math.abs(y-rect.top),bottom:Math.abs(y-(rect.top+rect.height))};
 const side=Object.keys(distances).sort((a,b)=>distances[a]-distances[b])[0],vertical=side==='left'||side==='right';
 const offset=Math.max(0,Math.min(1,vertical?(y-rect.top)/rect.height:(x-rect.left)/rect.width));
 return {side,offset};
}
export function reconnect(state,id,end,targetId,anchor){
 const original=state.nodes.find(n=>n.id===id);if(!original||original.parent===null)throw Error('Связь больше не существует.');
 let draft=validate(state),changedId=id;
 if(end==='start'){
  draft=attachNode(draft,id,targetId,anchor?.side??original.parentSide,original.childSide);
  const node=draft.nodes.find(n=>n.id===id);if(targetId!==null)node.parentOffset=anchor.offset;
 }else if(end==='end'){
  if(targetId===null)draft=attachNode(draft,id,null);
  else{
   changedId=targetId;
   if(targetId!==id)draft=attachNode(draft,id,null);
   draft=attachNode(draft,targetId,original.parent,original.parentSide,anchor.side);
   const node=draft.nodes.find(n=>n.id===targetId);node.parentOffset=original.parentOffset??.5;node.childOffset=anchor.offset;
  }
 }else throw Error('Некорректный конец связи.');
 return {board:validate(draft),id:changedId};
}
export function deleteNode(state,id){
 const node=state.nodes.find(node=>node.id===id);
 if(!node||node.id===state.rootId)throw Error('Этот блок нельзя удалить.');
 const nodes=state.nodes.filter(node=>node.id!==id).map(child=>
  child.parent===id?{...child,parent:node.parent}:child
 );
 return validate({...state,nodes});
}
export function layout(state){
 state=validate(state);
 const shown=visibleNodes(state);const kids=id=>shown.filter(n=>n.parent===id);const widths=new Map();
 function measure(n){const k=kids(n.id);const width=Math.max(236,k.reduce((s,c)=>s+measure(c),0)+Math.max(0,k.length-1)*42);widths.set(n.id,width);return width;}
 function place(n,left,depth){n.x=left+widths.get(n.id)/2-118;n.y=depth*198;let at=left;for(const child of kids(n.id)){place(child,at,depth+1);at+=widths.get(child.id)+42;}}
 let left=0;
 for(const root of shown.filter(n=>n.parent===null)){measure(root);place(root,left,0);left+=widths.get(root.id)+100;}
 return state;
}
