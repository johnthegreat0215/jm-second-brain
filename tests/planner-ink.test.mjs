// Carried over from the Beaverks year planner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isInk, NOTE, NOTE_MAX, NOTE_MIN, noteAt, noteSize, penWidth, thin, touches, trail } from '../js/planner/ink.js';
import { History, same, } from '../js/planner/history.js';
import { HEIGHT, WIDTH } from '../js/planner/grid.js';

const line = (pts, w = 4) => ({ id: 'a', year: 2027, made: 1, ink: 'pen', color: 'ink', w, pts });
test('a stroke keeps its shape with fewer points', () => {
  assert.deepEqual(thin([0, 0, 5, 0.01, 10, 0], 0.5), [0, 0, 10, 0]); assert.deepEqual(thin([0, 0, 5, 9, 10, 0], 0.5), [0, 0, 5, 9, 10, 0]); const c = Array.from({ length: 2000 }, (_, i) => [500 + 200 * Math.cos(i / 318), 500 + 200 * Math.sin(i / 318)]).flat(), t = thin(c, 0.5); assert.ok(t.length < c.length / 10); for (let i = 0; i < c.length; i += 40) assert.ok(touches(line(t, 0), c[i], c[i + 1], 0.7), 'every point is still on the line');
  assert.match(trail([3, 4]), /^M3 4h/); assert.match(trail([0, 0, 5, 5, 9, 9]), /^M0 0Q5 5 7 7L9 9$/); assert.equal(penWidth(1), 3); assert.equal(penWidth(0.11), 24); assert.equal(penWidth(0.3), 10);
});
test('the eraser takes what it touches', () => { const l = line([0, 0, 100, 0]); assert.ok(touches(l, 50, 8, 6)); assert.ok(!touches(l, 50, 9, 6)); assert.ok(!touches(l, 120, 0, 6)); assert.ok(touches(line([5, 5]), 7, 5, 1)); const n = { id: 'n', year: 2027, made: 1, ink: 'note', color: 'yellow', x: 10, y: 10, text: 'x' }; assert.ok(touches(n, 11, 11, 0)); assert.ok(!touches(n, 9, 11, 5)); });
test('a note stays on the board', () => { assert.deepEqual(noteAt(-50, 1e6), { x: 0, y: HEIGHT - NOTE.h }); assert.equal(noteAt(1e6, 0).x, WIDTH - NOTE.w); assert.deepEqual(noteAt(1000, 1000), { x: 908, y: 925 }); });
test('a resized note: least, most, never off the board, and erased by its real size', () => {
  assert.deepEqual(noteSize({ x: 0, y: 0 }, 5, 5), NOTE_MIN); assert.deepEqual(noteSize({ x: 0, y: 0 }, 1e5, 1e5), NOTE_MAX); assert.deepEqual(noteSize({ x: WIDTH - 200, y: HEIGHT - 160 }, 900, 600), { w: 200, h: 160 }); const big = { w: 400, h: 300 }; assert.equal(noteAt(1e6, 0, big).x, WIDTH - 400);
  const n = { id: 'n', year: 2027, made: 1, ink: 'note', color: 'yellow', x: 10, y: 10, text: 'x', size: big }; assert.ok(touches(n, 400, 300, 0)); assert.ok(isInk(n)); for (const size of [{ w: -1, h: 5 }, { w: 1e9, h: 5 }, { w: '5', h: 5 }]) assert.ok(!isInk({ ...n, size }));
});
test('damaged drawings are refused', () => { assert.ok(isInk(line([1, 2]))); for (const bad of [line([1]), line([]), line([1, NaN]), { ...line([1, 2]), color: 'url(x)' }, { ...line([1, 2]), ink: 'x' }]) assert.ok(!isInk(bad)); });
test('undo and redo', async () => {
  const rows = new Map (), put = async (l) => { if (l.some((e) => !same(rows.get(e.id), e.was))) return false; for (const e of l) if (e.now) rows.set(e.id, e.now); else rows.delete(e.id); return true; }; const h = new History(() => {}), t = 'lines', at = 1e6, act = async (id, now, when) => { const was = rows.get(id); await put([{ table: t, id, was, now }]); h.add([{ table: t, id, was, now }], 2027, when); };
  await act('a', { text: 'F' }, at); await act('a', { text: 'Fin' }, at + 900); await act('a', { text: 'Finish' }, at + 1800); await act('a', { text: 'Finish', done: true }, at + 2000); await act('b', { text: 'x' }, at + 2100);
  await h.go(true, put); assert.equal(rows.has('b'), false); await h.go(true, put); assert.deepEqual(rows.get('a'), { text: 'Finish' }); await h.go(true, put); assert.equal(rows.has('a'), false, 'typing is one change'); assert.equal(h.canUndo, false); assert.equal(await h.go(true, put), undefined);
  await h.go(false, put); await h.go(false, put); await h.go(false, put); assert.deepEqual([...rows.values()], [{ text: 'Finish', done: true }, { text: 'x' }]); assert.equal(h.canRedo, false);
  rows.set('b', { text: 'from another phone' }); assert.equal(await h.go(true, put), 'changed'); assert.deepEqual(rows.get('b'), { text: 'from another phone' }, 'never overwritten'); await h.go(true, put); assert.ok(h.canRedo); await act('c', { text: 'new' }, at + 9e5); assert.equal(h.canRedo, false, 'a new change ends redo');
  await assert.rejects(h.go(true, async () => { throw new Error('full'); })); assert.ok(h.canUndo, 'a failed undo can be tried again'); h.add([{ table: t, id: 'z', was: { a: 1, b: undefined }, now: { a: 1 } }], 2027); await h.go(true, put); assert.equal(h.canUndo && rows.has('c'), false);
});
