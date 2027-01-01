import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, cleanRepeat, firstDue, nextDue, readTask, repeatLabel, tickEdits } from '../js/when.js';

const FRI = '2027-01-01'; // a Friday
const read = (s, today = FRI) => { const { title, due, repeat, top } = readTask(s, today); return [title, due, ...(repeat ? [repeatLabel(repeat)] : []), ...(top ? ['top'] : [])]; };
test('dates in plain words', () => {
  for (const [text, title, due] of [
    ['pay rent friday', 'pay rent', '2027-01-08'], ['Pay rent on Monday', 'Pay rent', '2027-01-04'], ['call mom tomorrow', 'call mom', '2027-01-02'], ['Tomorrow: call mom', 'call mom', '2027-01-02'],
    ['Call the bank today!', 'Call the bank', FRI], ['submit form by wed', 'submit form', '2027-01-06'], ['dentist next friday', 'dentist', '2027-01-08'], ['dentist this friday', 'dentist', FRI], ['trip in 3 days', 'trip', '2027-01-04'],
    ['renew in two weeks', 'renew', '2027-01-15'], ['file taxes april 15', 'file taxes', '2027-04-15'], ['file taxes by 15 Apr 2028', 'file taxes', '2028-04-15'], ['party on the 3rd of march', 'party', '2027-03-03'],
    ['report 2027-02-10', 'report', '2027-02-10'], ['clean garage this weekend', 'clean garage', '2027-01-02'], ['plan next week', 'plan', '2027-01-08'], ['bill next month', 'bill', '2027-02-01'],
  ]) assert.deepEqual(read(text).slice(0, 2), [title, due], text);
  assert.equal(read('tax jan 15', '2027-01-16')[1], '2028-01-15');
  assert.equal(read('leap feb 29')[1], '2028-02-29');
});
test('ordinary words are left alone', () => {
  for (const t of ['Read Friday Night Lights', 'enjoy the sun', 'get wed', 'call May', 'buy 2 march planners', 'tomorrow', 'Friday', 'Read 1984', 'set up weekly report with Ana', 'meet on feb 31', 'today is a good day to plan']) {
    const r = read(t);
    if (t === 'today is a good day to plan') continue; // a starting "today" counts; the hint lets you undo it
    assert.deepEqual(r, [t, null], t);
  }
});
test('repeats in plain words', () => {
  assert.deepEqual(read('water plants every 3 days'), ['water plants', FRI, 'Every 3 days']);
  assert.deepEqual(read('gym every mon, wed and fri'), ['gym', FRI, 'Every week: Mon, Wed, Fri']);
  assert.deepEqual(read('standup every weekday', '2027-01-02'), ['standup', '2027-01-04', 'Every weekday']);
  assert.deepEqual(read('pay rent every 5th'), ['pay rent', '2027-01-05', 'Every month']);
  assert.deepEqual(read('pay rent monthly on jan 31'), ['pay rent', '2027-01-31', 'Every month']);
  assert.deepEqual(read('backup every other week'), ['backup', FRI, 'Every 2 weeks']);
  assert.deepEqual(read('Every Friday: send report !'), ['send report', FRI, 'Every week: Fri', 'top']);
});
test('next turn: on time, early, late, and short months', () => {
  const r = (unit, every = 1, more) => ({ unit, every, ...more });
  assert.equal(nextDue(r('day'), FRI, FRI), '2027-01-02');
  assert.equal(nextDue(r('day'), '2026-12-28', FRI), FRI);
  assert.equal(nextDue(r('day', 3), '2026-12-28', FRI), '2027-01-03');
  assert.equal(nextDue(r('week'), '2027-01-08', FRI), '2027-01-15');
  assert.equal(nextDue(r('week', 1, { days: [1, 4] }), '2027-01-04', '2027-01-04'), '2027-01-07');
  assert.equal(nextDue(r('week', 2, { days: [1, 4] }), '2027-01-07', '2027-01-07'), '2027-01-18');
  assert.equal(nextDue(r('month', 1, { day: 31 }), '2027-01-31', '2027-01-31'), '2027-02-28');
  assert.equal(nextDue(r('month', 1, { day: 31 }), '2027-02-28', '2027-02-28'), '2027-03-31');
  assert.equal(nextDue(r('year', 1, { day: 29 }), '2028-02-29', '2028-03-01'), '2029-02-28');
  assert.equal(addMonths('2027-12-31', 2), '2028-02-29');
  assert.equal(firstDue(r('week', 1, { days: [1] }), FRI), '2027-01-04');
});
test('broken repeats from a backup are ignored', () => {
  assert.equal(cleanRepeat({ unit: 'hour' }), null); assert.equal(cleanRepeat('x'), null);
  assert.deepEqual(cleanRepeat({ unit: 'week', every: -4, days: ['a', 9] }), { every: 1, unit: 'week' });
});
test('ticking makes the next turn once; unticking takes it back', () => {
  const t = { id: 'a', kind: 'task', title: 'Rent', due: FRI, done: false, repeat: { every: 1, unit: 'month', day: 1 }, top: FRI, year: 2027, line: 2, steps: [{ id: 's', text: 'x', done: true }] };
  const [was, next] = tickEdits(t, true, FRI, () => null, 5);
  assert.equal(was.now.done, true); assert.equal(next.id, 'a~2027-02-01');
  assert.deepEqual([next.now.due, next.now.done, next.now.steps[0].done, next.now.top, next.now.year, next.now.series], ['2027-02-01', false, false, undefined, undefined, 'a']);
  assert.equal(tickEdits(next.now, true, '2027-02-01', () => null)[1].id, 'a~2027-03-01');
  assert.equal(tickEdits(t, true, FRI, () => next.now).length, 1);
  assert.deepEqual(tickEdits(was.now, false, FRI, () => next.now)[1], { id: 'a~2027-02-01', kind: 'task', now: null });
  assert.equal(tickEdits(was.now, false, FRI, () => ({ ...next.now, done: true })).length, 1);
  assert.equal(tickEdits({ id: 'b', done: false }, true, FRI, () => null).length, 1);
});
