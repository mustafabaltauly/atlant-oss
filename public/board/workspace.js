import {colorOf,displayBreadcrumb} from './model.js';

export function createWorkspace({getState,getSelected,onSelect,onEdit}){
 const $=id=>document.getElementById(id);
 const panel=$('workspace-panel');
 const content=$('panel-content');
 let view='map';
 let activePanel=null;
 let renderedTree='';
 const names={planner:'Планер',tasks:'Задачи',documents:'Документы'};
 const menu=$('board-menu');
 for(const b of document.querySelectorAll('.main-menu button'))b.setAttribute('aria-label',b.querySelector('.menu-label')?.textContent??b.title);
 function setTheme(theme){
  document.documentElement.dataset.theme=theme;
  $('theme-toggle').setAttribute('aria-pressed',String(theme==='dark'));
  $('theme-toggle').textContent=theme==='dark'?'☀ Светлая тема':'☾ Тёмная тема';
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#151b19':'#fafcf9';
 }
 let theme='light';
 try{if(localStorage.getItem('atlant-theme')==='dark')theme='dark';}catch{}
 setTheme(theme);
 $('theme-toggle').onclick=()=>{
  theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  setTheme(theme);
  try{localStorage.setItem('atlant-theme',theme);}catch{}
 };
 document.addEventListener('click',event=>{if(!menu.contains(event.target))menu.open=false;});
 document.addEventListener('keydown',event=>{if(event.key==='Escape')menu.open=false;});

 function showBlockTab(name){
  for(const tab of document.querySelectorAll('[data-block-tab]')){
   const active=tab.dataset.blockTab===name;
   tab.setAttribute('aria-selected',String(active));
   tab.tabIndex=active?0:-1;
  }
  for(const section of document.querySelectorAll('[data-block-content]'))section.hidden=section.dataset.blockContent!==name;
 }
 const blockTabs=Array.from(document.querySelectorAll('[data-block-tab]'));
 for(const tab of blockTabs){
  tab.onclick=()=>showBlockTab(tab.dataset.blockTab);
  tab.onkeydown=event=>{
   const index=blockTabs.indexOf(tab);
   const next=event.key==='ArrowRight'?(index+1)%3:event.key==='ArrowLeft'?(index+2)%3:event.key==='Home'?0:event.key==='End'?2:null;
   if(next===null)return;
   event.preventDefault();showBlockTab(blockTabs[next].dataset.blockTab);blockTabs[next].focus();
  };
 }

 function positionPanel(x,y){
  const area=panel.parentElement;
  panel.style.left=Math.max(8,Math.min(x,area.clientWidth-panel.offsetWidth-8))+'px';
  panel.style.top=Math.max(8,Math.min(y,area.clientHeight-panel.offsetHeight-8))+'px';
 }
 function initialPanelPosition(){const toolbar=document.querySelector('.toolbar');positionPanel(matchMedia('(max-width:650px)').matches?68:toolbar.offsetLeft+12,toolbar.offsetTop+toolbar.offsetHeight+(matchMedia('(max-width:650px)').matches?10:70));}
 const panelHeader=panel.querySelector('.panel-header');
 let moving=null;
 panelHeader.addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary||event.target.closest('button'))return;
  moving={id:event.pointerId,x:event.clientX,y:event.clientY,left:panel.offsetLeft,top:panel.offsetTop};
  panelHeader.setPointerCapture(event.pointerId);
  event.preventDefault();
 });
 panelHeader.addEventListener('pointermove',event=>{
  if(!moving||event.pointerId!==moving.id)return;
  positionPanel(moving.left+event.clientX-moving.x,moving.top+event.clientY-moving.y);
 });
 for(const eventName of ['pointerup','pointercancel','lostpointercapture'])panelHeader.addEventListener(eventName,()=>{moving=null;});
 window.addEventListener('resize',()=>{if(!panel.hidden)positionPanel(panel.offsetLeft,panel.offsetTop);});

 function render(){
  if(view!=='structure')return;
  const state=getState();
  const treeKey=JSON.stringify(state.nodes.map(({id,parent,title,color})=>({id,parent,title,color})));
  if(treeKey===renderedTree){
   for(const button of $('structure-tree').querySelectorAll('[data-node-id]')){
    if(button.dataset.nodeId===getSelected())button.setAttribute('aria-current','true');
    else button.removeAttribute('aria-current');
   }
   return;
  }
  const children=new Map();
  for(const node of state.nodes){
   if(!children.has(node.parent))children.set(node.parent,[]);
   children.get(node.parent).push(node);
  }
  function branch(parent){
   const list=document.createElement('ul');
   for(const node of children.get(parent)??[]){
    const item=document.createElement('li');
    const button=document.createElement('button');
    button.type='button';
    button.className='structure-node '+colorOf(state,node.id);
    button.dataset.nodeId=node.id;
    button.textContent=node.title;
    button.title=displayBreadcrumb(state,node.id)||node.title;
    if(node.id===getSelected())button.setAttribute('aria-current','true');
    button.onclick=()=>onSelect(node.id);
    button.ondblclick=()=>onEdit(node.id);
    item.append(button);
    if(children.has(node.id))item.append(branch(node.id));
    list.append(item);
   }
   return list;
  }
  const heading=document.createElement('h1');
  heading.textContent='Структура';
  const description=document.createElement('p');
  description.className='empty-note';
  description.textContent='Те же блоки карты. Двойной щелчок открывает блок.';
  $('structure-tree').replaceChildren(heading,description,branch(null));
  renderedTree=treeKey;
 }

 function showView(next){
  view=next;
  $('world').hidden=view==='structure';
  $('structure-tree').hidden=view!=='structure';
  document.querySelector('.zoom').hidden=view==='structure';
  for(const button of document.querySelectorAll('[data-view]')){
   if(button.dataset.view===view)button.setAttribute('aria-current','page');
   else button.removeAttribute('aria-current');
  }
  render();
 }

 function collapse(collapsed){
  panel.classList.toggle('is-collapsed',collapsed);
  content.hidden=collapsed;
  $('panel-collapse').textContent=collapsed?'+':'−';
  $('panel-collapse').setAttribute('aria-label',collapsed?'Развернуть панель':'Свернуть панель');
  $('panel-collapse').title=collapsed?'Развернуть':'Свернуть';
  if(!panel.hidden)positionPanel(panel.offsetLeft,panel.offsetTop);
 }

 function showPanel(next){
  activePanel=next;
  panel.hidden=next===null;
  if(next)$('panel-title').textContent=names[next];
  for(const button of document.querySelectorAll('[data-panel]'))button.setAttribute('aria-expanded',String(button.dataset.panel===next));
  for(const section of document.querySelectorAll('[data-panel-content]'))section.hidden=section.dataset.panelContent!==next;
  collapse(false);
  if(next)initialPanelPosition();
 }

 for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>showView(button.dataset.view);
 for(const button of document.querySelectorAll('[data-panel]'))button.onclick=()=>showPanel(button.dataset.panel);
 $('panel-close').onclick=()=>{
  const previous=activePanel;
  showPanel(null);
  document.querySelector('[data-panel="'+previous+'"]')?.focus();
 };
 $('panel-collapse').onclick=()=>collapse(!content.hidden);
 $('panel-expand').onclick=()=>{
  const expanded=panel.classList.toggle('is-expanded');
  $('panel-expand').setAttribute('aria-pressed',String(expanded));
  $('panel-expand').setAttribute('aria-label',expanded?'Уменьшить панель':'Расширить панель');
  $('panel-expand').title=expanded?'Уменьшить':'Расширить';
  collapse(false);

 };

 return {render,showBlockTab,openBlock(adding){$('block-tabs').hidden=adding;showBlockTab('overview');}};
}
