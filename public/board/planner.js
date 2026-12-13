import {dayKey,shiftedDay,weekKey} from './planning.js';
export const parseDay=value=>new Date(value+'T12:00:00');
export function calendarDays(mode,selected){
 const date=parseDay(selected);
 if(mode==='today')return [selected];
 if(mode==='week'){const start=weekKey(date);return Array.from({length:7},(_,i)=>shiftedDay(i,parseDay(start)));}
 const first=new Date(date.getFullYear(),date.getMonth(),1,12),start=weekKey(first),count=Math.ceil((((first.getDay()+6)%7)+new Date(date.getFullYear(),date.getMonth()+1,0).getDate())/7)*7;
 return Array.from({length:count},(_,i)=>shiftedDay(i,parseDay(start)));
}
export function pickerTasks(board,filter,selected,query=''){
 const normalized=query.toLocaleLowerCase('ru').trim(),end=shiftedDay(7,parseDay(selected));
 return board.nodes.flatMap(node=>node.todos.map(todo=>({node,todo}))).filter(({node,todo:t})=>{
  if(t.done||t.archived||!(t.text+' '+node.title).toLocaleLowerCase('ru').includes(normalized))return false;
  if(filter==='important')return t.starredAt!==null;
  if(filter==='backlog')return !t.schedule||t.schedule.kind==='backlog';
  return t.schedule?.kind==='date'&&t.schedule.date<=end||t.schedule?.kind==='week'&&t.schedule.date<=end;
 }).sort((a,b)=>filter==='important'?a.todo.starredAt-b.todo.starredAt:(a.todo.schedule?.date??'9999').localeCompare(b.todo.schedule?.date??'9999'));
}
export function createPlanner({getState,getSelected,todos,canEdit}){
 const $=id=>document.getElementById(id);
 let mode='week',selected=dayKey(),filter='near';
 const human=date=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(parseDay(date));
 const all=()=>getState().nodes.flatMap(node=>node.todos.filter(t=>!t.archived).map(todo=>({node,todo})));
 function render(){
  const days=calendarDays(mode,selected),current=parseDay(selected),month=current.getMonth();
  $('calendar-range').textContent=mode==='week'?human(days[0])+' — '+human(days[6]):mode==='month'?new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(current):human(selected);
  $('calendar-date').value=selected;
  for(const b of document.querySelectorAll('[data-calendar-mode]'))b.setAttribute('aria-selected',String(b.dataset.calendarMode===mode));
  const grid=$('calendar-grid');grid.className='calendar-grid '+mode;grid.hidden=mode==='today';$('calendar-range').hidden=mode==='today';
  const rows=all();grid.replaceChildren(...days.map(date=>{
   const button=document.createElement('button');button.type='button';button.className='calendar-day';button.setAttribute('aria-label',human(date));button.setAttribute('aria-pressed',String(date===selected));if(date===dayKey())button.classList.add('is-today');if(parseDay(date).getMonth()!==month)button.classList.add('other-month');
   const weekday=document.createElement('small');weekday.textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'short'}).format(parseDay(date));const number=document.createElement('span');number.textContent=parseDay(date).getDate();
   const count=rows.filter(x=>!x.todo.done&&x.todo.schedule?.kind==='date'&&x.todo.schedule.date===date).length;const dot=document.createElement('small');dot.className='calendar-dot';dot.textContent=count?'•':' ';dot.title=count?'Задач: '+count:'';
   button.append(weekday,number,dot);button.onclick=()=>{selected=date;render();};return button;
  }));
  $('calendar-selected').textContent=human(selected);$('calendar-add').disabled=!canEdit();
  const exact=rows.filter(x=>x.todo.schedule?.kind==='date'&&x.todo.schedule.date===selected).sort((a,b)=>Number(a.todo.done)-Number(b.todo.done));
  $('calendar-task-list').replaceChildren(...exact.map(x=>todos.row(x.node,x.todo,true)));$('calendar-empty').hidden=exact.length>0;
  const week=mode==='week'?rows.filter(x=>x.todo.schedule?.kind==='week'&&x.todo.schedule.date===weekKey(current)):[];$('calendar-weekly').hidden=week.length===0;$('calendar-weekly-list').replaceChildren(...week.map(x=>todos.row(x.node,x.todo,true)));
  if($('calendar-picker').open)renderPicker();
 }
 function renderPicker(){
  $('calendar-picker-date').textContent='На '+human(selected);
  for(const b of document.querySelectorAll('[data-picker-filter]'))b.setAttribute('aria-selected',String(b.dataset.pickerFilter===filter));
  const matches=pickerTasks(getState(),filter,selected,$('calendar-task-query').value),list=$('calendar-picker-list');
  list.replaceChildren(...matches.slice(0,100).map(({node,todo})=>{
   const b=document.createElement('button');b.type='button';b.className='calendar-pick-task';const text=document.createElement('span');text.textContent=todo.text;const path=document.createElement('small');path.textContent=node.title;b.append(text,path);b.onclick=()=>{if(todos.setSchedule(node.id,todo.id,selected))$('calendar-picker').close();};return b;
  }));$('calendar-picker-empty').hidden=matches.length>0;
 }
 function openPicker(){
  $('calendar-task-query').value='';filter='near';$('calendar-new-title').value='';
  $('calendar-new-block').replaceChildren(...getState().nodes.map(n=>new Option(n.title,n.id)));$('calendar-new-block').value=getSelected();renderPicker();$('calendar-picker').showModal();
 }
 for(const b of document.querySelectorAll('[data-calendar-mode]'))b.onclick=()=>{mode=b.dataset.calendarMode;if(mode==='today')selected=dayKey();render();};
 for(const [id,step] of [['calendar-prev',-1],['calendar-next',1]])$(id).onclick=()=>{
  const date=parseDay(selected);if(mode==='month')selected=dayKey(new Date(date.getFullYear(),date.getMonth()+step,1,12));else selected=shiftedDay((mode==='week'?7:1)*step,date);render();
 };
 $('calendar-date').onchange=()=>{if($('calendar-date').value){selected=$('calendar-date').value;render();}};
 $('calendar-add').onclick=openPicker;$('calendar-picker-close').onclick=()=>$('calendar-picker').close();$('calendar-task-query').oninput=renderPicker;
 for(const b of document.querySelectorAll('[data-picker-filter]'))b.onclick=()=>{filter=b.dataset.pickerFilter;renderPicker();};
 $('calendar-new-form').onsubmit=e=>{e.preventDefault();const title=$('calendar-new-title').value.trim();if(title&&todos.create($('calendar-new-block').value,title,{kind:'date',date:selected}))$('calendar-picker').close();};
 window.addEventListener('focus',render);
 return {render};
}
