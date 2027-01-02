import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReminders, clock, momentOf } from '../js/remind.js';
import { readTask } from '../js/when.js';

const now = momentOf('2026-12-25', '10:00'); // a Friday
const at = (r) => { const d = new Date(r.at); return `${d.getMonth() + 1}/${d.getDate()} ${clock(d)} ${r.title}`; };
const task = (x) => ({ id: x.title, due: '2026-12-25', done: false, ...x });
test('tasks ring at their time, never for the past, done or timeless ones', () => {
  const tasks = [task({ title: 'later', remind: '15:00' }), task({ title: 'past', remind: '09:00' }), task({ title: 'done', remind: '16:00', done: true }), task({ title: 'none' }), task({ title: 'bad', remind: '99:00' }), task({ title: 'no day', due: null, remind: '11:00' })];
  assert.deepEqual(buildReminders({ tasks }, now).map(at), ['12/25 15:00 later']);
});
test('repeating tasks ring on every turn ahead, also when overdue', () => {
  const weekly = buildReminders({ tasks: [task({ title: 'bins', due: '2026-12-14', remind: '07:00', repeat: { every: 1, unit: 'week', days: [1] } })] }, now).map(at);
  assert.deepEqual(weekly.slice(0, 2), ['12/28 07:00 bins', '1/4 07:00 bins']); assert.equal(weekly.length, 9);
  assert.equal(buildReminders({ tasks: [task({ title: 'x', remind: '11:00', repeat: { every: 1, unit: 'day' } })] }, now).length, 61);
});
test('habits ring on their days, until ticked', () => {
  const habits = [{ id: 'h', title: 'Read', days: [5, 6], remind: '20:00' }];
  assert.deepEqual(buildReminders({ habits }, now).slice(0, 3).map(at), ['12/25 20:00 Read', '12/26 20:00 Read', '1/1 20:00 Read']);
  assert.equal(at(buildReminders({ habits, checks: new Set(['h:2026-12-25']) }, now)[0]), '12/26 20:00 Read');
});
test('the morning plan says what is there, and keeps quiet on empty days', () => {
  const tasks = ['a', 'b', 'c', 'd'].map((t) => task({ title: t, due: '2026-12-27' }));
  const all = buildReminders({ tasks, morning: '07:30' }, now);
  assert.deepEqual(all.map((r) => r.body), ['4 tasks: a, b and 2 more']);
  const early = momentOf('2026-12-25', '06:00');
  assert.equal(buildReminders({ tasks: [task({ title: 'old', due: '2026-12-20' }), task({ title: 'now' })], dailies: [{ id: 'd' }], morning: '07:30' }, early)[0].body, '1 task: now. 1 overdue. 1 on your daily list');
});
test('times in words', () => {
  const read = (s, c = '10:00') => { const t = readTask(s, '2026-12-25', c); return [t.title, t.due, t.at]; };
  assert.deepEqual(read('call mom tomorrow at 3pm'), ['call mom', '2026-12-26', '15:00']);
  assert.deepEqual(read('call mom at 12:30 am friday'), ['call mom', '2027-01-01', '00:30']);
  assert.deepEqual(read('stand-up 9am'), ['stand-up', '2026-12-26', '09:00']);
  assert.deepEqual(read('lunch at 12:15'), ['lunch', '2026-12-25', '12:15']);
  assert.deepEqual(read('meet at 5'), ['meet at 5', null, null]);
  assert.deepEqual(read('fix the 3 pm report'), ['fix the 3 pm report', null, null]);
  const t = readTask('take vitamins every day at 8am', '2026-12-25', '07:00'); assert.deepEqual([t.title, t.due, t.at, t.repeat.unit], ['take vitamins', '2026-12-25', '08:00', 'day']);
});
