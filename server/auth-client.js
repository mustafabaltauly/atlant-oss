const $=id=>document.getElementById(id),mode=location.pathname.slice(1),params=new URLSearchParams(location.search);
try{document.documentElement.dataset.theme=localStorage.getItem('atlant-theme')??'light';}catch{}
if(mode==='setup'||mode==='join'){
 $('auth-title').textContent=mode==='setup'?'Создать владельца штаба':'Присоединиться к проекте';$('auth-description').textContent=mode==='setup'?'Первый вход на собственном сервере.':'Доступ к общей проекте. Личные разделы владельца останутся закрытыми.';
 $('auth-name-label').hidden=false;$('auth-name').required=true;$('auth-password').minLength=10;$('auth-password').autocomplete='new-password';$('auth-submit').textContent='Создать учётную запись';
 if(mode==='setup'){$('auth-code-label').hidden=false;$('auth-code').required=true;}
}
$('auth-form').onsubmit=async e=>{
 e.preventDefault();$('auth-error').textContent='';$('auth-submit').disabled=true;
 try{
  const body={username:$('auth-username').value,password:$('auth-password').value,name:$('auth-name').value,code:mode==='setup'?$('auth-code').value:params.get('code')};
  const response=await fetch('/api/'+(mode==='join'?'join':mode==='setup'?'setup':'login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'same-origin'});
  const result=await response.json();if(!response.ok)throw Error(result.error??'Не удалось войти.');
  const next=new URL(params.get('next')??'/board/',location.origin);location.href=next.origin===location.origin&&['/board/','/oauth/authorize'].includes(next.pathname)?next.href:'/board/';
 }catch(error){$('auth-error').textContent=error.message;}finally{$('auth-submit').disabled=false;}
};
