import test from 'node:test';
import assert from 'node:assert/strict';
import { bookmarklet, cleanUrl, fromHash, readClip, titleFromUrl } from '../js/clip.js';

test('tracking goes, the rest of the address stays', () => {
  assert.equal(cleanUrl('https://a.com/x?id=5&utm_source=n&fbclid=1#part'), 'https://a.com/x?id=5#part');
  assert.equal(cleanUrl('https://a.com/x#:~:text=hello%20you'), 'https://a.com/x');
  assert.equal(cleanUrl('https://youtu.be/abc?si=zz&t=30'), 'https://youtu.be/abc?t=30');
  assert.equal(cleanUrl('https://a.com/?q=a+b%20c'), 'https://a.com/?q=a+b%20c');
  assert.equal(cleanUrl('javascript:alert(1)'), null);
});
test('a title from the address', () => {
  assert.equal(titleFromUrl('https://www.site.com/blog/how-to-build-a-second-brain.html'), 'How to build a second brain');
  assert.equal(titleFromUrl('https://www.site.com/p/12345'), 'site.com'); assert.equal(titleFromUrl('https://site.com/%E0%A4%A-x'), 'site.com');
  assert.equal(titleFromUrl('https://docs.google.com/document/d/1/edit'), 'Google Doc');
});
test('what phones share', () => {
  const r = (o) => { const c = readClip(o); return [c.url, c.title, c.text]; };
  assert.deepEqual(r({ title: 'Nice video', text: 'https://youtu.be/abc?si=1' }), ['https://youtu.be/abc', 'Nice video', '']);
  assert.deepEqual(r({ text: 'Great article https://a.com/x' }), ['https://a.com/x', 'Great article', '']);
  assert.deepEqual(r({ title: 'Page', text: '"A quoted line"\n https://a.com/x#:~:text=A' }), ['https://a.com/x', 'Page', 'A quoted line']);
  assert.deepEqual(r({ text: 'https://a.com/my-long-post' }), ['https://a.com/my-long-post', 'My long post', '']);
  assert.deepEqual(r({ url: 'https://a.com/', title: 'T', text: 'T' }), ['https://a.com/', 'T', '']);
  assert.deepEqual(r({ text: 'see https://a.com and then\nmore words' }), ['', '', 'see https://a.com and then\nmore words']);
  assert.deepEqual(r({}), ['', '', '']);
});
test('the browser button carries the page over, whatever is in it', () => {
  let opened; const code = decodeURIComponent(bookmarklet('https://me.io/app/').slice('javascript:'.length));
  new Function('open', 'location', 'document', 'getSelection', code)((u) => { opened = u; return {}; }, { href: 'https://a.com/x?utm_source=q' }, { title: '100% "quotes" & #tags', body: { querySelectorAll: () => [] }, querySelectorAll: () => [] }, () => 'Line 1\nLine 2 %41');
  assert.ok(opened.startsWith('https://me.io/app/#clip='));
  assert.deepEqual(fromHash(new URL(opened).hash), { url: 'https://a.com/x', title: '100% "quotes" & #tags', text: 'Line 1\nLine 2 %41', popup: true, page: '' });
  for (const bad of ['#clip=', '#clip=%', '#clip=5', '#clip=null', '#/today']) assert.equal(fromHash(bad), null);
});
