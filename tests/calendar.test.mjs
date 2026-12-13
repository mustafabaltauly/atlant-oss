import test from 'node:test';import assert from 'node:assert/strict';
import {calendarDays,pickerTasks} from '../public/board/planner.js';import {layout,SEED} from '../public/board/model.js';
test('месяц и неделя имеют ровные недели; выбор задачи не создаёт копию',()=>{
 const month=calendarDays('month','2026-11-15');assert.equal(month.length%7,0);assert.equal(new Date(month[0]+'T12:00:00').getDay(),1);assert(month.includes('2026-11-30'));
 assert.deepEqual(calendarDays('week','2026-11-15'),['2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-11-13','2026-11-14','2026-11-15']);
 const board=layout(SEED),todo={id:'task',text:'Важная',done:false,starredAt:1,schedule:{kind:'backlog'}};board.nodes[1].todos.push(todo);
 assert.equal(pickerTasks(board,'important','2026-11-15')[0].todo,todo);assert.equal(pickerTasks(board,'backlog','2026-11-15').length,1);
 todo.archived=true;assert.equal(pickerTasks(board,'important','2026-11-15').length,0);
});
