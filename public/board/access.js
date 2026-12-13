export async function initAccess(){
 const response=await fetch('/api/session',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(response.status===404)return null;
 if(response.status===401){location.replace('/login');throw Error('Нужен вход.');}
 if(!response.ok)throw Error('Не удалось проверить вход.');
 const session=await response.json();window.atlantSession=session;
 const api=async(path,options={})=>{
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...options,headers:{'Content-Type':'application/json','X-Atlant-CSRF':window.atlantSession.csrf,...options.headers}});
  if(response.status===401){location.replace('/login');throw Error('Войди ещё раз.');}const result=await response.json();if(!response.ok)throw Error(result.error??'Не удалось выполнить действие.');return result;
 };
 const menu=document.querySelector('.menu-panel');
 const button=(text,id)=>{const b=document.createElement('button');b.type='button';b.id=id;b.textContent=text;menu.append(b);return b;};
 const membersButton=session.user.role==='owner'?button('Участники Атланта','access-members'):null;
 const tokensButton=button('Доступ для ИИ','access-tokens');const logout=button('Выйти · '+session.user.name,'access-logout');
 const dialog=document.createElement('dialog');dialog.id='access-dialog';dialog.innerHTML='<div class="dialog-top"><h2 id="access-title"></h2><button id="access-close" type="button" aria-label="Закрыть доступ">×</button></div><div id="access-content"></div><p id="access-error" class="form-error" role="alert"></p>';document.body.append(dialog);
 const $=id=>document.getElementById(id),text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
 $('access-close').onclick=()=>dialog.close();
 async function showMembers(){
  const result=await api('/api/members');window.atlantSession.members=result.members;
  const container=$('access-content');container.replaceChildren(text('p','У каждого участника свой вход и доступ к указанным разделам. Управлять доступами может только владелец.'));
  for(const member of result.members){
   const line=document.createElement('div');line.className='member-row';line.append(text('span',member.name+(member.role==='owner'?' · владелец':member.role==='assistant'?' · весь Атлант':' · Проект')));
   if(member.role!=='owner'){const revoke=text('button','Отозвать доступ');revoke.type='button';revoke.onclick=async()=>{if(confirm('Отозвать доступ у '+member.name+'?'))try{await api('/api/members?id='+encodeURIComponent(member.id),{method:'DELETE'});await showMembers();}catch(e){$('access-error').textContent=e.message;}};line.append(revoke);}
   container.append(line);
  }
  const create=text('button','Создать приглашение');create.type='button';create.className='primary';create.onclick=async()=>{
   try{const result=await api('/api/invitations',{method:'POST',body:'{}'});const label=text('label','Ссылка действует три дня. Передай её участнику.');const value=document.createElement('input');value.readOnly=true;value.value=result.url;label.append(value);container.append(label);value.select();}catch(e){$('access-error').textContent=e.message;}
  };container.append(create);
 }
 async function showTokens(){
  const container=$('access-content');container.replaceChildren(text('p','Помощник работает с правами твоей учётной записи. Для ИИ-ассистент можно использовать обычный вход в Атлант. Прямое подключение зависит от возможностей помощника.'));
  const endpoint=text('label','MCP');const url=document.createElement('input');url.readOnly=true;url.value=session.agent.mcp;endpoint.append(url);container.append(endpoint);
  const schema=text('a','Описание API для помощника');schema.href=session.agent.openapi;schema.target='_blank';schema.rel='noopener';container.append(schema);
  const result=await api('/api/tokens');
  for(const token of result.tokens){const row=document.createElement('div');row.className='member-row';row.append(text('span',token.label+' · '+(token.scope.includes('write')?'чтение и изменения':'чтение')));const revoke=text('button','Отозвать');revoke.type='button';revoke.onclick=async()=>{try{await api('/api/tokens?id='+encodeURIComponent(token.id),{method:'DELETE'});await showTokens();}catch(e){$('access-error').textContent=e.message;}};row.append(revoke);container.append(row);}
  const form=document.createElement('form');const label=text('label','Название помощника');const name=document.createElement('input');name.required=true;name.maxLength=100;name.placeholder='Например, ИИ-ассистент';label.append(name);
  const rights=text('label','Права');const select=document.createElement('select');select.append(new Option('Чтение и изменения','write'),new Option('Только чтение','read'));rights.append(select);
  const submit=text('button','Создать ключ');submit.type='submit';submit.className='primary';form.append(label,rights,submit);
  form.onsubmit=async e=>{e.preventDefault();try{const result=await api('/api/tokens',{method:'POST',body:JSON.stringify({label:name.value,readOnly:select.value==='read'})});await showTokens();const saved=text('label','Скопируй ключ сейчас — повторно он не показывается.');const value=document.createElement('textarea');value.readOnly=true;value.value=result.token;saved.append(value);$('access-content').prepend(saved);value.select();}catch(e){$('access-error').textContent=e.message;}};
  container.append(form);
 }
 const show=async(kind)=>{document.getElementById('board-menu').open=false;$('access-title').textContent=kind==='members'?'Участники Атланта':'Доступ для ИИ';$('access-error').textContent='';if(!dialog.open)dialog.showModal();try{await(kind==='members'?showMembers():showTokens());}catch(e){$('access-error').textContent=e.message;}};
 if(membersButton)membersButton.onclick=()=>show('members');tokensButton.onclick=()=>show('tokens');
 logout.onclick=async()=>{try{await api('/api/logout',{method:'POST',body:'{}'});location.href='/login';}catch(e){alert(e.message);}};
 window.addEventListener('focus',async()=>{try{const result=await api('/api/members');window.atlantSession.members=result.members;}catch{}});
 return session;
}
