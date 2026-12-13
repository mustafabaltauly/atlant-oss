import test from 'node:test';import assert from 'node:assert/strict';import {scheduleLabel,isOverdue,dayKey,shiftedDay,weekKey} from '../public/board/planning.js';
test('прошедшая дата остаётся прежней; завершённая задача не просрочена',()=>{
 const now=new Date(2026,10,14,12),todo={done:false,schedule:{kind:'date',date:'2026-11-13'}};
 assert.equal(isOverdue(todo,now),true);assert.equal(todo.schedule.date,'2026-11-13');assert.equal(isOverdue({...todo,done:true},now),false);
 assert.equal(scheduleLabel({schedule:{kind:'date',date:'2026-11-15'}},now),'Завтра');assert.equal(weekKey(now),'2026-11-09');
 assert.equal(isOverdue({done:false,schedule:{kind:'week',date:'2026-11-09'}},now),false);assert.equal(isOverdue({done:false,schedule:{kind:'week',date:'2026-11-02'}},now),true);
 assert.equal(shiftedDay(1,new Date(2026,11,31,12)),'2027-01-01');
});