import {validate,displayBreadcrumb,safeUrl,ancestors} from './model.js';
import {dayKey,shiftedDay,weekKey,scheduleLabel,isOverdue} from './planning.js';
export function createTodoLists({getState,canEdit,onChange,onOpen,onError,getMembers=()=>[]}){
 const $=id=>document.getElementById(id);
 let editorId=null,planning=null,filter='all';
 const find=(board,nodeId,taskId)=>board.nodes.find(n=>n.id===nodeId)?.todos.find(t=>t.id===taskId);
 function change(fn){
  if(!canEdit())return false;
  try{const draft=structuredClone(getState());fn(draft);onChange(validate(draft));return true;}
  catch(error){onError(error.message);if($('task-planner').open)$('task-error').textContent=error.message;return false;}
 }
 function updateTodo(nodeId,taskId,fn){return change(draft=>{const task=find(draft,nodeId,taskId);if(!task)throw Error('Задача больше не находится в карте.');fn(task,draft);});}
 function star(nodeId,taskId){
  return updateTodo(nodeId,taskId,(task,draft)=>{const last=Math.max(0,...draft.nodes.flatMap(n=>n.todos.map(t=>t.starredAt??0)));task.starredAt=task.starredAt===null?Math.max(Date.now(),last+1):null;});
 }
 function row(node,task,global=false){
  const li=document.createElement('li');li.className='todo-row'+(task.done?' done':'');li.dataset.todoId=task.id;
  const check=document.createElement('input');check.type='checkbox';check.checked=task.done;check.disabled=!canEdit();
  check.setAttribute('aria-label','Сделано: '+task.text);
  check.onchange=()=>updateTodo(node.id,task.id,t=>{t.done=check.checked;t.status=check.checked?'done':'not_started';});
  const content=document.createElement('div');
  const title=document.createElement('button');title.type='button';title.className='task-open todo-label';title.textContent=task.text;title.onclick=()=>openPlanning(node.id,task.id);content.append(title);
  const plan=document.createElement('button');plan.type='button';plan.className='task-plan-trigger'+(isOverdue(task)?' overdue':'');plan.textContent=(isOverdue(task)?'Просрочено · ':'')+scheduleLabel(task);plan.setAttribute('aria-label','Планирование: '+task.text);plan.onclick=()=>openPlanning(node.id,task.id);content.append(plan);
  if(task.assignee){const person=document.createElement('small');person.className='task-meta';person.textContent=getMembers().find(p=>p.id===task.assignee)?.name??'Исполнитель';content.append(person);}
  if(task.status&&task.status!=='not_started'){const status=document.createElement('small');status.className='task-meta';status.textContent={in_progress:'В работе',blocked:'Ожидает',done:'Сделано'}[task.status];content.append(status);}
  if(global){const context=document.createElement('button');context.type='button';context.className='todo-context';context.textContent=displayBreadcrumb(getState(),node.id)||node.title;context.onclick=()=>onOpen(node.id);content.append(context);}
  const important=document.createElement('button');important.type='button';important.className='todo-star';important.textContent=task.starredAt===null?'☆':'★';important.disabled=!canEdit();important.setAttribute('aria-pressed',String(task.starredAt!==null));important.setAttribute('aria-label',(task.starredAt===null?'Важное: ':'Убрать важное: ')+task.text);important.onclick=()=>star(node.id,task.id);
  li.append(check,content,important);return li;
 }
 function render(){
  const state=getState(),node=state.nodes.find(n=>n.id===editorId),tasks=(node?.todos??[]).filter(t=>!t.archived);
  $('todo-active').replaceChildren(...tasks.filter(t=>!t.done).map(t=>row(node,t)));
  $('todo-done').replaceChildren(...tasks.filter(t=>t.done).map(t=>row(node,t)));$('todo-done-count').textContent=tasks.filter(t=>t.done).length;$('todo-completed').hidden=!tasks.some(t=>t.done);
  $('todo-input').disabled=$('todo-add').disabled=!canEdit();
  const query=$('task-query').value.toLocaleLowerCase('ru').trim();
  const all=state.nodes.flatMap(node=>node.todos.map(todo=>({node,todo}))).filter(({node,todo:t})=>{
   if(filter==='archive'?!t.archived:t.archived)return false;
   if(filter==='important'&&t.starredAt===null||filter==='backlog'&&t.schedule&&t.schedule.kind!=='backlog'||filter==='ideas'&&t.schedule?.kind!=='ideas')return false;
   return (t.text+' '+(t.description??'')+' '+displayBreadcrumb(state,node.id)).toLocaleLowerCase('ru').includes(query);
  }).sort((a,b)=>(a.todo.starredAt??Number.MAX_SAFE_INTEGER)-(b.todo.starredAt??Number.MAX_SAFE_INTEGER)||a.todo.id.localeCompare(b.todo.id));
  $('star-active').replaceChildren(...all.filter(x=>!x.todo.done).map(x=>row(x.node,x.todo,true)));$('star-done').replaceChildren(...all.filter(x=>x.todo.done).map(x=>row(x.node,x.todo,true)));$('star-count').textContent=all.filter(x=>!x.todo.done).length;$('star-empty').hidden=all.length>0;$('star-done-count').textContent=all.filter(x=>x.todo.done).length;$('star-completed').hidden=!all.some(x=>x.todo.done);
 }
 function current(){return planning&&find(getState(),planning.node,planning.todo);}
 function refreshDetails(){
  const task=current();if(!task)return;
  $('task-plan-star').textContent=task.starredAt===null?'☆ Важное':'★ Важное';$('task-plan-star').setAttribute('aria-pressed',String(task.starredAt!==null));
  $('task-plan-current').textContent=(task.archived?'В архиве · ':'')+(isOverdue(task)?'Просрочено · ':'')+scheduleLabel(task);$('task-archive').textContent=task.archived?'Вернуть из архива':'В архив';
  const parent=task.parentTask&&find(getState(),task.parentTask.nodeId,task.parentTask.taskId);$('task-parent-link').hidden=!parent;$('task-parent-link').textContent=parent?'↑ '+parent.text:'';
  const children=getState().nodes.flatMap(n=>n.todos.filter(t=>t.parentTask?.nodeId===planning.node&&t.parentTask?.taskId===planning.todo).map(t=>({n,t})));
  $('task-children').replaceChildren(...children.map(({n,t})=>{const b=document.createElement('button');b.type='button';b.className='subtask-link';b.textContent=(t.done?'✓ ':'↳ ')+t.text;b.onclick=()=>{if(saveCard(false))openPlanning(n.id,t.id);};return b;}));
 }
 function openPlanning(nodeId,taskId){
  const task=find(getState(),nodeId,taskId),node=getState().nodes.find(n=>n.id===nodeId);if(!task||!node)return;
  planning={node:nodeId,todo:taskId};$('task-plan-form').reset();$('task-error').textContent='';$('task-plan-title').textContent='Задача';$('task-plan-path').textContent=displayBreadcrumb(getState(),nodeId)||node.title;
  $('task-card-title').value=task.text;$('task-description').value=task.description??'';$('task-links').value=(task.links??[]).map(l=>l.url).join('\n');$('task-status').value=task.status??(task.done?'done':'not_started');
  const members=getMembers().filter(p=>p.role==='owner'||p.role==='assistant'||p.rootId&&(node.scope===p.rootId||ancestors(getState(),nodeId).some(n=>n.id===p.rootId)));
  $('task-assignee').replaceChildren(new Option('Не назначен',''),...members.map(p=>new Option(p.name,p.id)));$('task-assignee').value=task.assignee??'';
  const schedule=task.schedule??{kind:'backlog'};let choice=schedule.kind;
  if(choice==='date')choice=schedule.date===dayKey()?'today':schedule.date===shiftedDay(1)?'tomorrow':'date';
  if(choice==='week'&&schedule.date!==weekKey())choice=null;
  const radio=$('task-plan-form').querySelector('input[name=schedule][value="'+choice+'"]');if(radio)radio.checked=true;
  $('task-plan-date').value=schedule.date??dayKey();updateDate();refreshDetails();
  if(!$('task-planner').open)$('task-planner').showModal();
 }
 function updateDate(){const useDate=$('task-plan-form').elements.schedule.value==='date';$('task-plan-date').hidden=!useDate;$('task-plan-date').required=useDate;}
 function saveCard(close=true){
  if(!planning||!current())return false;
  const text=$('task-card-title').value.trim();if(!text){$('task-error').textContent='Укажи название задачи.';$('task-card-title').focus();return false;}
  const choice=$('task-plan-form').elements.schedule.value;if(choice==='date'&&!$('task-plan-date').value){$('task-error').textContent='Выбери дату.';return false;}
  const urls=$('task-links').value.split('\n').map(s=>s.trim()).filter(Boolean);if(urls.some(url=>!safeUrl(url))){$('task-error').textContent='Ссылки должны начинаться с https:// или http://.';return false;}
  const ok=updateTodo(planning.node,planning.todo,task=>{
   task.text=text;task.description=$('task-description').value;task.links=urls.map(url=>({title:task.links?.find(l=>l.url===url)?.title??new URL(url).hostname,url}));
   task.status=$('task-status').value;task.done=task.status==='done';task.assignee=$('task-assignee').value||null;
   if(choice)task.schedule=choice==='today'?{kind:'date',date:dayKey()}:choice==='tomorrow'?{kind:'date',date:shiftedDay(1)}:choice==='week'?{kind:'week',date:weekKey()}:choice==='date'?{kind:'date',date:$('task-plan-date').value}:{kind:choice};
  });
  if(ok){$('task-error').textContent='';if(close)$('task-planner').close();else refreshDetails();}return ok;
 }
 $('task-plan-form').onchange=updateDate;$('task-plan-form').onsubmit=e=>{e.preventDefault();saveCard();};
 $('task-plan-close').onclick=()=>$('task-planner').close();
 $('task-plan-star').onclick=()=>{if(planning&&star(planning.node,planning.todo))refreshDetails();};
 $('task-parent-link').onclick=()=>{const parent=current()?.parentTask;if(parent&&saveCard(false))openPlanning(parent.nodeId,parent.taskId);};
 $('task-archive').onclick=()=>{if(!saveCard(false))return;if(updateTodo(planning.node,planning.todo,t=>{t.archived=!t.archived;}))$('task-planner').close();};
 $('task-decompose').onclick=()=>{
  const titles=$('subtask-input').value.split('\n').map(t=>t.trim()).filter(Boolean);if(!titles.length){$('task-error').textContent='Напиши подзадачи, каждую с новой строки.';return;}
  if(!saveCard(false))return;
  if(change(draft=>{const node=draft.nodes.find(n=>n.id===planning.node);for(const text of titles)node.todos.push({id:crypto.randomUUID(),text,done:false,starredAt:null,status:'not_started',schedule:{kind:'backlog'},parentTask:{nodeId:planning.node,taskId:planning.todo}});})){ $('subtask-input').value='';refreshDetails();}
 };
 for(const button of document.querySelectorAll('[data-task-filter]'))button.onclick=()=>{filter=button.dataset.taskFilter;for(const b of document.querySelectorAll('[data-task-filter]'))b.setAttribute('aria-pressed',String(b===button));render();};
 $('task-query').oninput=render;
 function create(nodeId,text,schedule={kind:'backlog'}){
  const id=crypto.randomUUID();
  if(!change(draft=>{const node=draft.nodes.find(n=>n.id===nodeId);if(!node)throw Error('Выбери блок для задачи.');node.todos.push({id,text,done:false,starredAt:null,status:'not_started',schedule});}))return null;return id;
 }
 function add(){const text=$('todo-input').value.trim();if(text&&editorId&&create(editorId,text)){$('todo-input').value='';$('todo-input').focus();}}
 $('todo-add').onclick=add;$('todo-input').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add();}};
 return {render,row,create,openTask:openPlanning,setSchedule(nodeId,id,date){return updateTodo(nodeId,id,t=>{t.schedule={kind:'date',date};});},open(nodeId){editorId=nodeId;$('block-todos').hidden=nodeId===null;$('todo-input').value='';$('todo-completed').open=false;render();}};
}
