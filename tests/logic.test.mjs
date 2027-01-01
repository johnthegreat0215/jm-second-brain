import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, streak, addDays, distill, driveType, safeUrl, splitIdea, splitLines, inline, refs, linkKey, plainText } from '../js/logic.js';

const note = (id, updatedAt, body = '', x = {}) => ({ id, kind: 'note', title: id, body, updatedAt, ...x });
const byId = (r) => Object.fromEntries(r.records.map((x) => [x.id, x]));

test('merge: union, newest wins, both directions agree', () => {
  const a = [note('1', 5, 'new'), note('2', 1)], b = [note('1', 3, 'old'), note('3', 1)];
  const ab = merge(a, b), ba = merge(b, a);
  assert.deepEqual(byId(ab), byId(ba));
  assert.equal(byId(ab)['1'].body, 'new');
  assert.equal(ab.changed.length, 1);
  assert.equal(ab.remoteStale, true);
});
test('merge: settles after one pass, regardless of key order', () => {
  const r = merge([note('1', 5)], [note('2', 5)]).records;
  const again = merge(r, r.map((x) => Object.fromEntries(Object.entries(x).reverse())));
  assert.equal(again.remoteStale, false);
  assert.equal(again.changed.length, 0);
});
test('merge: both sides edited -> both versions survive', () => {
  const r = merge([note('1', 10, 'mine')], [note('1', 12, 'theirs')], { 1: 5 });
  assert.deepEqual(r.records.map((x) => x.body).sort(), ['mine', 'theirs']);
});
test('merge: one side edited -> no extra copy', () => {
  assert.equal(merge([note('1', 5, 'a')], [note('1', 12, 'b')], { 1: 5 }).records.length, 1);
  assert.equal(merge([note('1', 9, 'a')], [note('1', 3, 'b')], { 1: 5 }).records.length, 1);
});
test('merge: deletion propagates and is not resurrected by an old copy', () => {
  const r = merge([{ id: '1', kind: 'note', deleted: true, updatedAt: 9 }], [note('1', 4)], { 1: 4 });
  assert.equal(byId(r)['1'].deleted, true);
});
test('merge: junk records are ignored', () => {
  assert.equal(merge([], [null, 3, {}, { id: 'x', kind: 'note' }]).records.length, 0);
});
test('streak: pending today keeps it, missed day breaks it, off days skipped', () => {
  const all = [0, 1, 2, 3, 4, 5, 6];
  assert.equal(streak(all, new Set(['2026-12-30', '2026-12-31']), '2027-01-01'), 2);
  assert.equal(streak(all, new Set(['2027-01-01', '2026-12-30']), '2027-01-01'), 1);
  assert.equal(streak([1, 5], new Set(['2027-01-01', '2026-12-28']), '2027-01-01'), 2); // Fri + Mon
  assert.equal(streak([], new Set(), '2027-01-01'), 0);
});
test('dates cross month, year and DST edges', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-14', 1), '2027-03-15');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
});
test('distill layers', () => {
  const s = 'a **bold** b\n- x ==key **in** it== y\n> **q ==deep==**';
  assert.deepEqual(distill(s, 'bold'), ['bold', 'key in it', 'q deep']);
  assert.deepEqual(distill(s, 'highlight'), ['key in it', 'deep']);
});
test('links', () => {
  assert.equal(driveType('https://docs.google.com/spreadsheets/d/abc/edit'), 'Google Sheet');
  assert.equal(driveType('https://drive.google.com/drive/folders/abc'), 'Drive folder');
  assert.equal(driveType('https://drive.google.com.evil.com/file/d/1'), null);
  assert.equal(safeUrl('javascript:alert(1)'), null);
  const t = inline('see https://x.com/a. ok');
  assert.equal(t[1].href, 'https://x.com/a');
  assert.equal(t[2].v, '. ok');
});
test('capture splitting loses nothing', () => {
  assert.deepEqual(splitIdea('One\ntwo\nthree'), { title: 'One', body: 'two\nthree' });
  const long = 'word '.repeat(40).trim();
  assert.equal(splitIdea(long).body, long);
  assert.deepEqual(splitLines('- a\n\n2. b\n  c'), ['a', 'b', 'c']);
});
test('links, tags and photos are found, and code and addresses are left alone', () => {
  const r = refs('See [[Trip  Plan]] and **[[Budget]]** #Travel (#japan-2027)\n`#no [[no]]`\n```\n#no\n```\nhttps://x.com/a#frag C# #1 a#b\n# Heading\n![me](photo:pab12)');
  assert.deepEqual(r, { links: ['trip plan', 'budget'], tags: ['travel', 'japan-2027'], photos: ['pab12'] });
  assert.equal(linkKey('A [draft]'), linkKey('a (draft)'));
  assert.deepEqual(refs('#éclair #日本').tags, ['éclair', '日本']);
});
test('previews show words only, and distilling still works around links', () => {
  assert.equal(plainText('## Hi\n- a **b** [[C]] #d ![x](photo:p1)\n\n> q'), 'Hi a b C #d q');
  assert.deepEqual(distill('x ==see [[Plan]] #now==', 'highlight'), ['see Plan #now']);
  assert.equal(inline('a [b](https://x.com) c')[1].t, 'a');
});
