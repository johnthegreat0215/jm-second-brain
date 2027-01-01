import test from 'node:test';
import assert from 'node:assert/strict';
import { addHighlights, articleBlocks, dropHighlight, markParts, minutes } from '../js/reading.js';
import { distill } from '../js/logic.js';

test('article text becomes headings, items, quotes and paragraphs', () => {
  assert.deepEqual(articleBlocks('## Title\n\nOne\ntwo.\n\n- a\n- b\n\n> q\n\n#nothing'), [{ t: 'h', v: 'Title' }, { t: 'p', v: 'One two.' }, { t: 'li', v: 'a' }, { t: 'li', v: 'b' }, { t: 'quote', v: 'q' }, { t: 'p', v: '#nothing' }]);
});
test('reading time', () => { assert.equal(minutes(''), 0); assert.equal(minutes('hi'), 1); assert.equal(minutes('word '.repeat(2200)), 10); assert.ok(minutes('日本'.repeat(1100)) >= 4); });
test('highlights are added once, distil, show in the text, and come off again', () => {
  let b = addHighlights('My thoughts', 'First  line\n\nSecond == line =\nok');
  assert.equal(b, 'My thoughts\n\n==First line==\n\n==Second = line==');
  assert.equal(addHighlights(b, 'First line'), b);
  assert.deepEqual(distill(b, 'highlight'), ['First line', 'Second = line']);
  b = dropHighlight(b, 'First line'); assert.equal(b, 'My thoughts\n\n==Second = line==');
  assert.equal(dropHighlight('x ==a $& b== y', 'a $& b'), 'x a $& b y');
  assert.equal(addHighlights('', 'Only this'), '==Only this==');
});
test('marking a paragraph, with overlaps and repeats', () => {
  assert.deepEqual(markParts('a big cat, a big dog', ['a big', 'big cat']), [{ v: 'a big', mark: 'a big' }, { v: ' cat, ' }, { v: 'a big', mark: 'a big' }, { v: ' dog' }]);
  assert.deepEqual(markParts('none', ['']), [{ v: 'none' }]);
});
