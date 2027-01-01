import test from 'node:test';
import assert from 'node:assert/strict';
import { A_DAY, answer, cardsOf, daily, onThisDay, waitLabel, waits } from '../js/resurface.js';
import { addDays } from '../js/logic.js';

const T = '2027-03-31', at = (d) => new Date(`${d}T12:00:00`).getTime();
const note = (id, n = 1, day = '2027-01-01') => ({ id, createdAt: at(day), body: Array.from({ length: n }, (_, i) => `x ==${id} idea ${i}==`).join('\n') });
test('cards are highlights and summaries, each once', () => {
  assert.deepEqual(cardsOf({ id: 'n', summary: 'Sum up', body: '==One thing== **bold** ==one  thing== ==a==' }).map((c) => c.text), ['Sum up', 'One thing']);
});
test('five a day, at most two from one note, and the day ends', () => {
  const recs = new Map(), get = (id) => recs.get(id), notes = [note('a', 9), note('b', 9), note('c', 1)];
  let d = daily(notes, get, T);
  assert.equal(d.left.length, A_DAY); for (const id of ['a', 'b']) assert.ok(d.left.filter((c) => c.noteId === id).length <= 2);
  assert.deepEqual(daily(notes, get, T), d);
  for (let i = 0; i < A_DAY; i++) { const c = daily(notes, get, T).left[0]; recs.set(c.id, answer(c, get(c.id), ['later', 'soon', 'off'][i % 3], T)); }
  d = daily(notes, get, T); assert.equal(d.done.length, A_DAY); assert.equal(d.left.length, 0);
  assert.equal(daily(notes, get, addDays(T, 1)).left.length, A_DAY);
  assert.equal(daily([note('solo', 4)], () => null, T).left.length, 4);
});
test('the wait grows, "soon" starts over, "off" never returns', () => {
  const n = note('a'), c = cardsOf(n)[0]; let rec = null, day = T; const gaps = [];
  for (let i = 0; i < 8; i++) { const w = waits(rec).later; rec = answer(c, rec, 'later', day); assert.equal(rec.due, addDays(day, w)); gaps.push(w); day = rec.due; }
  assert.deepEqual(gaps, [7, 16, 35, 80, 180, 365, 365, 365]);
  rec = answer(c, rec, 'soon', day); assert.equal(rec.due, addDays(day, 3)); assert.equal(waits(rec).later, 7);
  assert.equal(daily([n], () => rec, addDays(day, 2)).left.length, 0); assert.equal(daily([n], () => rec, addDays(day, 3)).left.length, 1);
  rec = answer(c, rec, 'off', day); assert.equal(daily([n], () => rec, addDays(day, 999)).left.length, 0);
});
test('promised cards come before new ones; notes from today wait', () => {
  const old = note('old'), id = cardsOf(old)[0].id, many = Array.from({ length: 20 }, (_, i) => note(`n${i}`));
  assert.equal(daily([...many, old], (x) => (x === id ? { due: '2027-03-01' } : null), T).left[0].noteId, 'old');
  assert.equal(daily([note('new', 2, T)], () => null, T).left.length, 0);
});
test('on this day, including short months', () => {
  const r = onThisDay([note('m', 1, '2027-02-28'), note('y', 1, '2026-03-31'), note('z', 1, '2025-03-31'), { ...note('j', 1, T), journal: '2026-09-30' }, note('no', 1, '2027-02-27')], T);
  assert.deepEqual(r.map((x) => [x.label, x.notes[0].id]), [['A month ago', 'm'], ['Six months ago', 'j'], ['A year ago', 'y'], ['2 years ago', 'z']]);
  assert.deepEqual([3, 16, 35, 80, 365].map(waitLabel), ['3 days', '2 weeks', '5 weeks', '3 months', 'a year']);
});
