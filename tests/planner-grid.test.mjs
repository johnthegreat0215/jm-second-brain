// Carried over from the Beaverks year planner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, cellAt, HEIGHT, monthCells, NOTES, openingYear, rowTop, WEEK, WIDTH } from '../js/planner/grid.js';
import { HOLIDAYS } from '../js/planner/holidays.js';
import { EDGE, fitView, hold, lodOf, MAX, toBoard, zoomAt } from '../js/planner/board.js';
import { isDay } from '../js/planner/days.js';

const days = (y, m) => monthCells(y, m).filter((c) => c !== undefined);
test('dates and weekdays of any year', () => {
  assert.equal(WEEK[days(2027, 1)[0].week], 'Fri'); assert.equal(days(2027, 2).length, 28); assert.equal(days(2028, 2).length, 29); assert.equal(days(2100, 2).length, 28, '2100 is not a leap year'); assert.equal(days(2000, 2).length, 29);
  assert.equal(monthCells(2027, 2).length, 31); assert.equal(monthCells(2027, 2)[29], undefined, 'Feb 30 is blank'); assert.equal(monthCells(2027, 4)[30], undefined);
  for (const y of [1900, 2024, 2026, 2027, 2028, 2199]) { let n = 0; for (let m = 1; m <= 12; m++) for (const c of days(y, m)) { n++; const [a, b, d] = c.day.split('-').map(Number); assert.ok(isDay(c.day)); assert.equal(c.week, new Date(a, b - 1, d).getDay(), c.day); } assert.equal(n, new Date(y, 1, 29).getMonth() === 1 ? 366 : 365); }
});
test('which year opens', () => { assert.equal(openingYear('2026-12-01'), 2027); assert.equal(openingYear('2026-11-30'), 2026); assert.equal(openingYear('2027-01-01'), 2027); assert.equal(openingYear('2026-12-27', 2026), 2026, 'the last one seen'); assert.equal(openingYear('2026-05-01', NaN), 2026); assert.equal(openingYear('2026-05-01', 99999), 2026); });
test('holidays of 2027, as proclaimed', () => {
  const h = HOLIDAYS[2027], n = (k) => h.list.filter((x) => x.kind === k).length; assert.deepEqual([n('regular'), n('special'), n('working')], [10, 8, 1]); assert.equal(new Set(h.list.map((x) => x.day)).size, 19); assert.ok(h.list.every((x) => isDay(x.day) && x.day.startsWith('2027-')));
  const wk = (name) => new Date(`${h.list.find((x) => x.name === name) .day}T00:00Z`).getUTCDay(); assert.equal(wk('Maundy Thursday'), 4); assert.equal(wk('Good Friday'), 5); assert.equal(wk('Black Saturday'), 6); assert.equal(wk('National Heroes Day'), 1, 'the last Monday of August');
  assert.deepEqual(h.awaited, ['Eidul Fitr', 'Eidul Adha']); assert.ok(!h.list.some((x) => /eid/i.test(x.name)), 'no guessed dates'); assert.equal(HOLIDAYS[2026], undefined);
});
test('the board: places, fit, zoom and edges', () => {
  const s = { w: 390, h: 700 }, size = { w: WIDTH, h: HEIGHT }, v = fitView({ x: 0, y: 0, ...size }, s); assert.ok(WIDTH * v.z <= 390 && HEIGHT * v.z <= 700); assert.equal(lodOf(v.z), 'far'); assert.equal(lodOf(1), 'near');
  const p = toBoard(v, 100, 300), z = zoomAt(v, 0.8, 100, 300, 0.05), q = toBoard(z, 100, 300); assert.ok(Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6, 'the point under the finger stays'); assert.equal(zoomAt(v, 99, 0, 0, 0.05).z, MAX); assert.equal(zoomAt(v, 0, 0, 0, 0.05).z, 0.05);
  const far = hold({ z: 1, x: 1e6, y: -1e6 }, size, s); assert.equal(far.x, s.w * EDGE); assert.equal(far.y, s.h - HEIGHT - s.h * EDGE);
  const a = cellAt('2027-12-31'); assert.ok(a.x + B.cell < NOTES && a.y + B.row <= HEIGHT); assert.equal(rowTop(2) - rowTop(1), B.row + B.gap);
});
