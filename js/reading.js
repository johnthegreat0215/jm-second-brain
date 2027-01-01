// The reading list's text handling. No storage. Covered by tests/reading.test.mjs.
export const MAX_PAGE = 100_000;

// Runs inside other people's pages as part of the browser button, so it must stand entirely on its own.
// Returns the article as lines: "## heading", "- item", "> quote", or a paragraph, with a blank line between.
export function grabPage(doc, max) {
  const want = 'h1,h2,h3,h4,p,li,blockquote,pre,figcaption', skip = 'nav,aside,footer,form,button,dialog,script,style,noscript,[hidden],[aria-hidden=true],[role=navigation],[role=complementary]';
  const size = (el) => [...el.querySelectorAll('p')].reduce((n, p) => n + (p.closest(skip) ? 0 : p.textContent.trim().length), 0);
  const all = size(doc.body);
  const root = [...doc.querySelectorAll('article,main,[role=main],[itemprop=articleBody]')].map((el) => [el, size(el)]).filter((x) => x[1] >= all * 0.6 && x[1] > 200).sort((a, b) => a[1] - b[1])[0];
  const lines = [];
  for (const el of (root ? root[0] : doc.body).querySelectorAll(want)) {
    if (el.closest(skip) || (el.parentElement && el.parentElement.closest(want))) continue;
    const text = (el.innerText || el.textContent).replace(/\s+/g, ' ').trim(), tag = el.tagName;
    if (text) lines.push((/^H/.test(tag) ? '## ' : tag === 'LI' ? '- ' : tag === 'BLOCKQUOTE' ? '> ' : '') + text);
  }
  const text = lines.join('\n\n').slice(0, max);
  return all > 400 ? text : '';
}

export const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
export function articleBlocks(text) {
  return String(text || '').split(/\n\s*\n|\n(?=(?:## |- |> ))/).map(tidy).filter(Boolean).map((v) => {
    const m = v.match(/^(#{1,4}|-|>) (.+)$/);
    return m ? { t: m[1][0] === '#' ? 'h' : m[1] === '-' ? 'li' : 'quote', v: m[2] } : { t: 'p', v };
  });
}
// At 220 words a minute; scripts without spaces are counted by letters.
export function minutes(text) {
  const s = tidy(text), cjk = (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) || []).length;
  return s ? Math.max(1, Math.round((s.split(' ').length + cjk / 2) / 220)) : 0;
}
// Cuts a paragraph into pieces, saying which pieces are highlighted.
export function markParts(text, highlights) {
  const hits = [];
  for (const q of highlights.map(tidy)) for (let i = q ? text.indexOf(q) : -1; i >= 0; i = text.indexOf(q, i + q.length)) hits.push([i, i + q.length, q]);
  hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out = [];
  let at = 0;
  for (const [a, b, q] of hits) {
    if (a < at) continue;
    if (a > at) out.push({ v: text.slice(at, a) });
    out.push({ v: text.slice(a, b), mark: q });
    at = b;
  }
  if (at < text.length) out.push({ v: text.slice(at) });
  return out;
}
// Highlights live in the note's own text, one to a line, so they distil, search and come back like any other.
export const highlightLines = (picked) => String(picked || '').split(/\n+/).map((l) => tidy(l).replace(/={2,}/g, '=').replace(/^=+|=+$/g, '').trim()).filter((l) => l.length > 2);
export function addHighlights(body, picked) {
  const fresh = highlightLines(picked).filter((l) => !String(body || '').includes(`==${l}==`));
  return [String(body || '').trimEnd(), ...fresh.map((l) => `==${l}==`)].filter(Boolean).join('\n\n');
}
export function dropHighlight(body, text) {
  const mark = `==${text}==`, blocks = body.split('\n\n'), i = blocks.findIndex((b) => b.trim() === mark);
  return i >= 0 ? blocks.filter((_, k) => k !== i).join('\n\n') : body.replace(mark, () => text);
}
