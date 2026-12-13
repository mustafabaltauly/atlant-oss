export function dayKey(date=new Date()){return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');}
export function shiftedDay(amount,date=new Date()){return dayKey(new Date(date.getFullYear(),date.getMonth(),date.getDate()+amount));}
export function weekKey(date=new Date()){return shiftedDay(-((date.getDay()+6)%7),date);}
export function scheduleLabel(todo,now=new Date()){
 const value=todo.schedule??{kind:'backlog'};
 if(value.kind==='ideas')return 'Парковка идей';
 if(value.kind==='backlog')return 'В бэклоге';
 if(value.kind==='week')return value.date===weekKey(now)?'На этой неделе':'Неделя с '+value.date.split('-').reverse().join('.');
 if(value.date===dayKey(now))return 'Сегодня';
 if(value.date===shiftedDay(1,now))return 'Завтра';
 return value.date.split('-').reverse().join('.');
}
export function isOverdue(todo,now=new Date()){
 if(todo.done||!todo.schedule)return false;
 const s=todo.schedule;
 if(s.kind==='date')return s.date<dayKey(now);
 if(s.kind==='week'){const end=new Date(s.date+'T12:00:00');return shiftedDay(6,end)<dayKey(now);}
 return false;
}
