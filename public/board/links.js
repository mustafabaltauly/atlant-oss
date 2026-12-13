import {projectToBorder,reconnect,curveBetween} from './model.js';

export function closestBorderTarget(candidates,x,y,maxDistance=56,accept=()=>true){
 const ranked=candidates.map(candidate=>{
  const r=candidate.rect,right=r.left+r.width,bottom=r.top+r.height;
  return {...candidate,distance:Math.hypot(Math.max(r.left-x,x-right,0),Math.max(r.top-y,y-bottom,0)),centerDistance:Math.hypot(x-(r.left+r.width/2),y-(r.top+r.height/2))};
 }).filter(c=>c.distance<=maxDistance).sort((a,b)=>a.distance-b.distance||a.centerDistance-b.centerDistance);
 for(const candidate of ranked){const target={...candidate,anchor:projectToBorder(candidate.rect,x,y)};if(accept(target))return target;}
 return null;
}

export function installLinks({viewport,world,connections,getState,canEdit,toWorld,getGeometry,getZoom,onChange,onError}){
 let selected=null,drag=null;
 const handles=document.createElement('div');handles.id='link-handles';world.append(handles);
 const ns='http://www.w3.org/2000/svg';
 function clearTarget(){for(const el of viewport.querySelectorAll('.link-target'))el.classList.remove('link-target');}
 function geometry(){return selected?getGeometry(selected):null;}
 function clearDrag(){drag?.line.remove();drag=null;viewport.classList.remove('linking');clearTarget();}
 function cancel(){clearDrag();selected=null;refresh();}
 function refresh(){
  const g=geometry();
  if(!g){selected=null;handles.replaceChildren();}
  for(const wire of connections.querySelectorAll('.wire,.wire-hit')){
   wire.classList.toggle('link-selected',wire.dataset.id===selected);
   if(wire.classList.contains('wire-hit'))wire.setAttribute('aria-pressed',String(wire.dataset.id===selected));
  }
  if(!g||drag)return;
  handles.replaceChildren();
  for(const end of ['start','end']){
   const point=g[end],button=document.createElement('button');
   button.type='button';button.className='link-handle';button.dataset.end=end;
   button.setAttribute('aria-label',end==='start'?'Перенести начало связи':'Перенести конец связи');
   button.title='Перетащи конец линии к рамке блока';button.disabled=!canEdit();
   button.style.left=point.x+'px';button.style.top=point.y+'px';
   button.style.transform='translate(-50%,-50%) scale('+(1/getZoom())+')';
   handles.append(button);
  }
 }
 function targetAt(x,y){
  const candidates=Array.from(viewport.querySelectorAll('.node')).map(el=>({id:el.dataset.id,el,rect:el.querySelector('.node-main').getBoundingClientRect()}));
  return closestBorderTarget(candidates,x,y,56,target=>{
   try{reconnect(getState(),selected,drag.end,target.id,target.anchor);return true;}catch{return false;}
  });
 }
 function finish(event){
  if(!drag||drag.pointerId!==event.pointerId)return;
  const current=drag,target=targetAt(event.clientX,event.clientY);
  clearDrag();
  if(!current.moved||!canEdit()||!target){refresh();event.preventDefault();return;}
  try{
   const result=reconnect(getState(),selected,current.end,target.id,target.anchor);
   selected=result.id;onChange(result.board,result.id);refresh();
  }catch(error){onError(error.message);refresh();}
  event.preventDefault();
 }
 viewport.addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary)return;
  const handle=event.target.closest('.link-handle'),wire=event.target.closest('.wire-hit');
  if(wire){selected=wire.dataset.id;refresh();event.preventDefault();return;}
  if(!handle){if(selected)cancel();return;}
  if(!canEdit())return;
  const g=geometry();if(!g)return;
  const line=document.createElementNS(ns,'path');line.setAttribute('class','link-preview');connections.append(line);
  drag={end:handle.dataset.end,pointerId:event.pointerId,x:event.clientX,y:event.clientY,moved:false,line,g};
  viewport.classList.add('linking');viewport.setPointerCapture(event.pointerId);event.preventDefault();
 });
 viewport.addEventListener('pointermove',event=>{
  if(!drag||drag.pointerId!==event.pointerId)return;
  if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>5)drag.moved=true;
  const target=targetAt(event.clientX,event.clientY);clearTarget();
  let moving=toWorld(event.clientX,event.clientY);
  if(target){
   target.el.classList.add('link-target');
   const r=target.rect,a=target.anchor;
   moving=toWorld(a.side==='left'?r.left:a.side==='right'?r.right:r.left+r.width*a.offset,a.side==='top'?r.top:a.side==='bottom'?r.bottom:r.top+r.height*a.offset);
  }
  const g=drag.g,from=drag.end==='start'?moving:g.start,to=drag.end==='end'?moving:g.end;
  drag.line.setAttribute('d',curveBetween(from,to,drag.end==='start'?(target?.anchor.side??g.parentSide):g.parentSide,drag.end==='end'?(target?.anchor.side??g.childSide):g.childSide));
  event.preventDefault();
 });
 viewport.addEventListener('pointerup',finish);
 for(const name of ['pointercancel','lostpointercapture'])viewport.addEventListener(name,event=>{
  if(name==='lostpointercapture'&&event.target!==viewport)return;
  if(drag?.pointerId===event.pointerId){clearDrag();refresh();}
 });
 viewport.addEventListener('keydown',event=>{
  if(event.key==='Escape'){cancel();return;}
  if(event.target.closest('.wire-hit')&&['Enter',' '].includes(event.key)){
   selected=event.target.dataset.id;refresh();handles.firstElementChild?.focus({preventScroll:true});event.preventDefault();
  }
 });
 return {cancel,refresh};
}
