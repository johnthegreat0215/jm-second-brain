// Carried over from the Beaverks year planner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayAt, layRow, moved, turns, wrongDates, yearTodos } from '../js/planner/plans.js';
import { cellAt } from '../js/planner/grid.js';

const P = (start, end = start, x = {}) => ({ id: start + end, title: 'Site visit', start, end, color: 'blue', made: 1, ...x }), row = (l, y, m, pins = (_) => 0) => layRow(l.flatMap((p) => turns(p, y)), y, m, pins);
test('an event from Jan 30 to Feb 2 shows on both rows', () => {
  const p = [P('2027-01-30', '2027-02-02')], [a] = row(p, 2027, 1).bars, [b] = row(p, 2027, 2).bars; assert.deepEqual([a.from, a.to, a.first, a.last], [30, 31, true, false]); assert.deepEqual([b.from, b.to, b.first, b.last], [1, 2, false, true]); assert.equal(row(p, 2027, 3).bars.length, 0);
  const ny = [P('2027-12-30', '2028-01-02')]; assert.equal(row(ny, 2027, 12).bars[0].to, 31); assert.equal(row(ny, 2028, 1).bars[0].to, 2); assert.equal(turns(ny[0], 2029).length, 0);
});
test('events on the same days stack, and never cover each other', () => {
  const l = [P('2027-03-01', '2027-03-10'), P('2027-03-05', '2027-03-06'), P('2027-03-06', '2027-03-20'), P('2027-03-07'), P('2027-03-11')], { bars } = row(l, 2027, 3);
  for (const a of bars) for (const b of bars) if (a !== b && a.lane === b.lane) assert.ok(a.to < b.from || b.to < a.from); assert.equal(bars.length, 5); assert.equal(bars.find((b) => b.from === 11) .lane, 0, 'a freed place is used again');
});
test('a full day says how many more there are, and counts every one', () => {
  for (let k = 0; k < 400; k++) { let s = k + 1; const r = (n) => { s = (s * 48271) % 2147483647; return s % n; }, l = Array.from({ length: r(14) }, (_, i) => { const a = 1 + r(28), b = Math.min(31, a + r(9)); return P(`2027-05-${String(a).padStart(2, '0')}`, `2027-05-${String(b).padStart(2, '0')}`, { id: `${i}`, made: i }); }), pins = Array.from({ length: 32 }, () => r(4) ? 0 : r(7)), { bars, days } = row(l, 2027, 5, (d) => pins[d]);
    for (let d = 1; d <= 31; d++) { const date = `2027-05-${String(d).padStart(2, '0')}`, here = bars.filter((b) => b.from <= d && b.to >= d), x = days.get(d) ?? { slots: [], more: 0 }, used = [...here.map((b) => b.lane), ...x.slots, ...(x.more ? [3] : [])]; assert.equal(new Set(used).size, used.length, 'nothing on top of anything'); assert.ok(used.every((i) => i < 4)); assert.equal(here.length + x.slots.length + x.more, l.filter((p) => p.start <= date && p.end >= date).length + pins[d]); } }
});
test('repeating every year', () => {
  const b = P('2024-02-29', '2024-02-29', { yearly: true }); assert.equal(turns(b, 2027)[0].start, '2027-02-28'); assert.equal(turns(b, 2028)[0].start, '2028-02-29'); assert.equal(turns(b, 2023).length, 0, 'not before it began');
  const n = P('2026-12-30', '2027-01-02', { yearly: true }); assert.deepEqual(turns(n, 2028).map((t) => [t.start, t.end]), [['2027-12-30', '2028-01-02'], ['2028-12-30', '2029-01-02']]); assert.equal(turns(P('2026-05-01'), 2027).length, 0);
  const t = turns(P('2026-06-10', '2026-06-12', { yearly: true }), 2029)[0], m = moved(t, 5); assert.deepEqual([m.start, m.end], ['2026-06-15', '2026-06-17'], 'moved in every year'); assert.equal(turns(m, 2027)[0].start, '2027-06-15');
  assert.equal(moved(turns(b, 2027)[0], 0).start, '2024-02-29', 'not moving changes nothing'); assert.ok(wrongDates('2027-02-02', '2027-02-01')); assert.ok(wrongDates('2027-02-02', '2028-02-02', true)); assert.equal(wrongDates('2027-02-02', '2028-02-01', true), ''); assert.equal(wrongDates('2027-02-02', '2029-02-02'), '');
});
test('moving keeps the length, over a month and a leap day', () => { const m = moved(turns(P('2028-02-27', '2028-02-28'), 2028)[0], 2); assert.deepEqual([m.start, m.end], ['2028-02-29', '2028-03-01']); });
test('the day under a finger', () => { for (const d of ['2027-01-01', '2027-02-28', '2027-12-31']) { const c = cellAt(d); assert.equal(dayAt(2027, c.x + 5, c.y + 5), d); } assert.equal(dayAt(2027, 99999, cellAt('2027-02-01').y + 9), '2027-02-28', 'no Feb 31'); assert.equal(dayAt(2027, -50, -50), '2027-01-01'); });
test('to-dos keep their line, and none is lost when two phones use the same one', () => {
  const T = (id, made, line, year = 2027) => ({ id, text: id, made, year, line }), { lines, more } = yearTodos([T('b', 2, 3), T('a', 1, 3), T('c', 3), T('x', 1, 0, 2028)], 2027); assert.deepEqual(lines.map((t) => t?.id), ['b', 'c', undefined, 'a', undefined, undefined, undefined, undefined]); assert.equal(more, 0); assert.equal(yearTodos(Array.from({ length: 10 }, (_, i) => T(`${i}`, i, 0)), 2027).more, 2);
});
