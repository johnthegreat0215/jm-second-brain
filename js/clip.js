// Turning something shared or pasted into a link, a title and a text. No DOM, no storage. Covered by tests/clip.test.mjs.
import { MAX_PAGE, grabPage } from './reading.js';
import { driveType, safeUrl } from './logic.js';

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|igshid?|mc_[ce]id|ref_src|si|_hs\w+)$/i;
export const MAX_TEXT = 20_000;

// The same page without the parts that only track where the click came from.
export function cleanUrl(s) {
  const safe = safeUrl(s);
  if (!safe) return null;
  const u = new URL(safe), extra = [...u.searchParams.keys()].filter((k) => TRACKING.test(k));
  extra.forEach((k) => u.searchParams.delete(k)); // untouched when there is nothing to remove, so odd addresses survive
  if (u.hash.includes(':~:')) u.hash = u.hash.slice(0, u.hash.indexOf(':~:')).replace(/^#$/, '');
  return u.href;
}
export function titleFromUrl(url) {
  const safe = safeUrl(url);
  if (!safe) return '';
  if (driveType(safe)) return driveType(safe);
  const u = new URL(safe), last = u.pathname.split('/').filter(Boolean).at(-1) || '';
  let words = last;
  try { words = decodeURIComponent(last); } catch { words = ''; }
  words = words.replace(/\.\w{2,5}$/, '').split(/[-_+\s]+/).filter((w) => /\p{L}/u.test(w) && !/^(?=.*\d)[0-9a-f]{6,}$/i.test(w));
  const host = u.hostname.replace(/^www\./, '');
  return words.length > 1 ? `${words[0][0].toUpperCase()}${words.join(' ').slice(1)}` : host;
}
// Phones often put the address inside the text, or repeat the title there.
export function readClip({ url = '', title = '', text = '' } = {}) {
  let link = cleanUrl(url), words = String(text || '').slice(0, MAX_TEXT).replace(/\r\n?/g, '\n').trim(), name = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!link) {
    const found = words.match(/https?:\/\/[^\s<>"]+/g) || [], at = found.at(-1)?.replace(/[.,;:!?)\]}'’”]+$/, '');
    // Only when the address stands first or last; in the middle of a paragraph it belongs to the words.
    if (at && (words.startsWith(at) || words.endsWith(at)) && cleanUrl(at)) { link = cleanUrl(at); words = words.replace(at, '').trim(); }
  } else if (words.endsWith(String(url).trim())) words = words.slice(0, -String(url).trim().length).trim();
  words = words.replace(/^["“]([^"“”]+)["”]$/, '$1').trim();
  if (safeUrl(name)) name = '';
  if (link && !name && words && words.length <= 200 && !words.includes('\n')) { name = words; words = ''; } // "Title https://…"
  if (words === name) words = '';
  return { url: link || '', title: name || titleFromUrl(link), text: words };
}
// "#clip=…" keeps what is saved out of server logs: browsers never send the part after #.
export function fromHash(hash) {
  if (!hash.startsWith('#clip=')) return null;
  try {
    const d = JSON.parse(decodeURIComponent(hash.slice(6)));
    return d && typeof d === 'object' ? { ...readClip({ url: String(d.url || ''), title: String(d.title || ''), text: String(d.text || '') }), popup: d.pop === 1, page: String(d.page || '').slice(0, MAX_PAGE) } : null;
  } catch { return null; }
}
// The button for a computer's bookmarks bar.
export const bookmarklet = (app) => `javascript:${encodeURIComponent(`(()=>{const t=String(getSelection()).slice(0,${MAX_TEXT}),g=${grabPage},w=open(${JSON.stringify(`${app}#clip=`)}+encodeURIComponent(JSON.stringify({url:location.href,title:document.title,text:t,page:g(document,${MAX_PAGE}),pop:1})),"_blank","width=500,height=720");if(!w)alert("Allow pop-ups for this site, then try again.")})()`)}`;
