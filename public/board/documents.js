import {validate,displayBreadcrumb,safeUrl} from './model.js';
export function safeFragment(html){
 const template=document.createElement('template');template.innerHTML=html;
 const allowed=new Set(['P','BR','DIV','H1','H2','H3','STRONG','B','EM','I','UL','OL','LI','BLOCKQUOTE','TABLE','TBODY','THEAD','TR','TD','TH','A','INPUT']);
 function copy(node){
  if(node.nodeType===3)return document.createTextNode(node.textContent);
  if(node.nodeType!==1)return document.createDocumentFragment();
  if(['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH'].includes(node.tagName))return document.createDocumentFragment();
  const children=()=>Array.from(node.childNodes,copy);
  if(!allowed.has(node.tagName)){const f=document.createDocumentFragment();f.append(...children());return f;}
  if(node.tagName==='INPUT'){if(node.type!=='checkbox')return document.createDocumentFragment();const input=document.createElement('input');input.type='checkbox';input.checked=node.hasAttribute('checked');if(input.checked)input.setAttribute('checked','');return input;}
  const el=document.createElement(node.tagName.toLowerCase());
  if(node.tagName==='A'&&safeUrl(node.getAttribute('href'))){el.href=node.getAttribute('href');el.target='_blank';el.rel='noopener noreferrer';}
  el.append(...children());return el;
 }
 const result=document.createDocumentFragment();result.append(...Array.from(template.content.childNodes,copy));return result;
}
export function createDocuments({getState,canEdit,onChange,onError,onOpenBlock,hosted}){
 const $=id=>document.getElementById(id);
 let blockId=null,editing=null,timer=null,uploading=false;
 function change(fn){
  if(!canEdit()){onError('Карта пока недоступна для изменений.');return false;}
  try{const draft=structuredClone(getState());fn(draft);onChange(validate(draft));return true;}catch(error){onError(error.message);return false;}
 }
 const find=(state,nodeId,docId)=>state.nodes.find(n=>n.id===nodeId)?.documents?.find(d=>d.id===docId);
 function saveNote(){
  clearTimeout(timer);if(!editing)return true;
  const title=$('document-title').value.trim();if(!title){$('document-save-status').textContent='Укажи название, чтобы сохранить документ.';return false;}
  const clean=document.createElement('div');clean.append(safeFragment($('document-body').innerHTML));
  const ok=change(draft=>{const doc=find(draft,editing.node,editing.id);if(!doc)throw Error('Этот документ больше не находится в карте.');doc.title=title;doc.content=clean.innerHTML;});
  $('document-save-status').textContent=ok?'Документ добавлен в автосохранение карты.':'Не удалось сохранить — документ оставлен открытым.';
  return ok;
 }
 function openNote(nodeId,docId){
  const doc=find(getState(),nodeId,docId);if(!doc)return;
  editing={node:nodeId,id:docId};$('document-title').value=doc.title;$('document-body').replaceChildren(safeFragment(doc.content));$('document-save-status').textContent='Изменения сохраняются автоматически.';
  $('document-editor').showModal();
 }
 function list(container,items,global){
  container.replaceChildren();
  if(!items.length){const p=document.createElement('p');p.className='empty-note';p.textContent=global?'Документов пока нет. Добавь документ, ссылку или файл внутри блока.':'В этом блоке пока нет документов.';container.append(p);return;}
  for(const {node,doc} of items){
   const row=document.createElement('div');row.className='document-row';row.dataset.documentId=doc.id;
   const main=document.createElement(doc.kind==='note'?'button':'a');main.className='document-open';main.textContent=(doc.kind==='note'?'▤ ':doc.kind==='link'?'↗ ':'↓ ')+doc.title;
   if(doc.kind==='note'){main.type='button';main.onclick=()=>openNote(node.id,doc.id);}
   else{main.href=doc.kind==='link'?doc.url:'/api/files?id='+encodeURIComponent(doc.fileId);if(doc.kind==='link'){main.target='_blank';main.rel='noopener noreferrer';}}
   const meta=document.createElement('small');meta.textContent=doc.kind==='note'?'Документ':doc.kind==='link'?'Ссылка':doc.name+' · '+Math.ceil(doc.size/1024)+' КБ';row.append(main,meta);
   if(global){const context=document.createElement('button');context.type='button';context.className='todo-context';context.textContent=displayBreadcrumb(getState(),node.id)||node.title;context.onclick=()=>onOpenBlock(node.id);row.append(context);}
   container.append(row);
  }
 }
 function render(){
  const state=getState();const all=state.nodes.flatMap(node=>(node.documents??[]).map(doc=>({node,doc})));
  const query=$('document-query').value.toLocaleLowerCase('ru').trim();
  list($('document-list'),all.filter(({node,doc})=>(doc.title+' '+displayBreadcrumb(state,node.id)+' '+(doc.name??'')+' '+(doc.url??'')).toLocaleLowerCase('ru').includes(query)),true);
  list($('block-document-list'),all.filter(({node})=>node.id===blockId),false);
  for(const id of ['doc-new','doc-link','doc-upload'])$(id).disabled=!canEdit()||!blockId||uploading;
 }
 function add(doc){
  return change(draft=>{const node=draft.nodes.find(n=>n.id===blockId);if(!node)throw Error('Сначала выбери блок.');(node.documents??=[]).push(doc);});
 }
 $('doc-new').onclick=()=>{const id=crypto.randomUUID();if(add({id,title:'Новый документ',kind:'note',content:'<p></p>'}))openNote(blockId,id);};
 $('doc-link').onclick=()=>{$('document-link-form').reset();$('document-link-editor').showModal();};
 $('document-link-close').onclick=()=>$('document-link-editor').close();
 $('document-link-form').onsubmit=event=>{
  event.preventDefault();const url=$('document-link-url').value.trim();
  if(!safeUrl(url)){onError('Укажи ссылку с https:// или http://.');return;}
  if(add({id:crypto.randomUUID(),title:$('document-link-title').value.trim(),kind:'link',url}))$('document-link-editor').close();
 };
 $('doc-upload').onclick=()=>{if(!hosted){onError('Загрузка файлов доступна на серверной доске.');return;}$('doc-file').click();};
 $('doc-file').onchange=async()=>{
  const file=$('doc-file').files[0];$('doc-file').value='';if(!file||!canEdit())return;
  const destination=blockId;if(file.size>10485760){onError('Максимальный размер файла — 10 МБ.');return;}
  uploading=true;render();$('document-upload-status').textContent='Загружаем файл…';
  try{
   const response=await fetch('/api/files?name='+encodeURIComponent(file.name),{method:'POST',credentials:'same-origin',body:file,headers:{'Content-Type':'application/octet-stream',...(window.atlantSession?{'X-Atlant-CSRF':window.atlantSession.csrf}:{})},signal:AbortSignal.timeout(60000)});
   if(!response.ok)throw Error(response.status===413?'Файл слишком большой.':'Файл не удалось загрузить. Попробуй ещё раз.');
   const stored=await response.json();
   if(!change(draft=>{const node=draft.nodes.find(n=>n.id===destination);if(!node)throw Error('Исходный блок был удалён.');(node.documents??=[]).push({id:crypto.randomUUID(),kind:'file',title:file.name.slice(0,200),fileId:stored.id,name:stored.name,size:stored.size});}))throw Error('Файл загружен, но его привязка к карте не сохранена.');
   $('document-upload-status').textContent='Файл загружен. Привязка сохраняется с картой.';
  }catch(error){onError(error.message);$('document-upload-status').textContent='Загрузка не завершена.';}
  finally{uploading=false;render();}
 };
 $('document-query').oninput=render;
 for(const id of ['document-title','document-body'])$(id).addEventListener('input',()=>{clearTimeout(timer);$('document-save-status').textContent='Сохраняем…';timer=setTimeout(saveNote,600);});
 $('document-body').addEventListener('paste',event=>{
  event.preventDefault();const body=$('document-body');const html=event.clipboardData.getData('text/html');const content=html?safeFragment(html):document.createTextNode(event.clipboardData.getData('text/plain'));
  const selection=getSelection();let range=selection.rangeCount?selection.getRangeAt(0):null;if(!range||!body.contains(range.commonAncestorContainer)){range=document.createRange();range.selectNodeContents(body);range.collapse(false);}range.deleteContents();range.insertNode(content);range.collapse(false);selection.removeAllRanges();selection.addRange(range);body.dispatchEvent(new Event('input',{bubbles:true}));
 });
 $('document-body').addEventListener('drop',event=>event.preventDefault());
 $('document-body').addEventListener('change',event=>{if(event.target.matches('input[type=checkbox]')){event.target.toggleAttribute('checked',event.target.checked);clearTimeout(timer);timer=setTimeout(saveNote,200);}});
 function closeNote(){if(saveNote()){$('document-editor').close();editing=null;}}
 $('document-close').onclick=closeNote;
 $('document-editor').addEventListener('cancel',event=>{event.preventDefault();closeNote();});
 $('document-form').onsubmit=event=>{event.preventDefault();closeNote();};
 $('document-format').onmousedown=event=>{if(event.target.closest('button'))event.preventDefault();};
 $('document-format').onclick=event=>{
  const kind=event.target.closest('[data-format]')?.dataset.format;if(!kind)return;
  const body=$('document-body');body.focus();const selection=getSelection();let range=selection.rangeCount?selection.getRangeAt(0):null;
  if(!range||!body.contains(range.commonAncestorContainer)){range=document.createRange();range.selectNodeContents(body);range.collapse(false);}
  let el;
  if(kind==='table'){el=document.createElement('table');for(let r=0;r<3;r++){const tr=el.insertRow();for(let c=0;c<2;c++){const cell=document.createElement(r===0?'th':'td');cell.textContent=r===0?'Заголовок':'Текст';tr.append(cell);}}}
  else if(['ul','ol','check'].includes(kind)){el=document.createElement(kind==='ol'?'ol':'ul');const li=document.createElement('li');if(kind==='check'){const check=document.createElement('input');check.type='checkbox';li.append(check);}li.append(document.createTextNode(range.toString()||'Пункт списка'));el.append(li);range.deleteContents();}
  else{el=document.createElement(kind);if(kind==='a'){const url=prompt('Адрес ссылки (https://)');if(!safeUrl(url)){if(url)onError('Нужна ссылка с https:// или http://.');return;}el.href=url;el.target='_blank';el.rel='noopener noreferrer';}el.append(range.extractContents());if(!el.textContent)el.textContent=kind==='h2'?'Заголовок':kind==='a'?'Ссылка':'Текст';}
  range.insertNode(el);range.selectNodeContents(el);range.collapse(false);selection.removeAllRanges();selection.addRange(range);body.dispatchEvent(new Event('input',{bubbles:true}));
 };
 return {render,open(nodeId){blockId=nodeId;render();}};
}
