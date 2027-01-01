// Which highlights come back today. No DOM, no storage. Covered by tests/resurface.test.mjs.
// A card is one highlight or summary. Its record, kind 'recall', holds {noteId, step, due, seen, off}.
import { addDays, dayKey, distill } from './logic.js';
import { addMonths } from './when.js';

export const A_DAY = 5;
const WAIT = [3, 7, 16, 35, 80, 180, 365]; // days until it returns, growing each time
const hash = (s) => { let n = 0x811c9dc5; for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 0x01000193); return (n >>> 0).toString(36); };
// The id comes from the words, so every device agrees on it and an edited highlight starts afresh.
export const cardId = (noteId, text) => `recall:${noteId}:${hash(text.trim().toLowerCase().replace(/\s+/g, ' '))}`;

export function cardsOf(note) {
  const texts = [note.summary, ...distill(note.body, 'highlight')].map((t) => (t || '').trim()).filter((t) => t.length > 2), seen = new Set();
  return texts.map((text) => ({ id: cardId(note.id, text), noteId: note.id, text })).filter((c) => !seen.has(c.id) && seen.add(c.id));
}
const stepOf = (rec) => Math.min(WAIT.length, Math.max(0, Math.round(Number(rec?.step)) || 0));
export const waits = (rec) => ({ soon: WAIT[0], later: WAIT[Math.min(WAIT.length - 1, Math.max(1, stepOf(rec)))] });
// The record after an answer: 'soon' starts over, 'later' waits longer each time, 'off' stops it.
export function answer(card, rec, choice, today) {
  const days = waits(rec)[choice === 'soon' ? 'soon' : 'later'];
  return { ...rec, id: card.id, noteId: card.noteId, seen: today, off: choice === 'off', due: addDays(today, days), step: choice === 'soon' ? 1 : Math.min(WAIT.length, Math.max(1, stepOf(rec)) + 1) };
}
// Today's set: {done, left}. Answered cards count, so the day ends after five however often the page is opened.
export function daily(notes, get, today) {
  const done = [], open = [];
  for (const n of notes) {
    if (dayKey(new Date(n.createdAt)) >= today) continue; // something written today is still fresh
    for (const c of cardsOf(n)) {
      const rec = get(c.id);
      if (rec?.seen === today) done.push(c);
      else if (!rec?.off && (!rec?.due || rec.due <= today)) open.push({ ...c, due: rec?.due || '9', order: hash(today + c.id) });
    }
  }
  open.sort((a, b) => a.due.localeCompare(b.due) || a.order.localeCompare(b.order)); // what was promised first, then new ones in a daily shuffle
  const perNote = new Map();
  done.forEach((c) => perNote.set(c.noteId, (perNote.get(c.noteId) || 0) + 1));
  const first = [], rest = []; // at most two from one note, unless there is nothing else
  for (const c of open) { const k = perNote.get(c.noteId) || 0; perNote.set(c.noteId, k + 1); (k < 2 ? first : rest).push(c); }
  return { done, left: [...first, ...rest].slice(0, Math.max(0, A_DAY - done.length)) };
}
// Notes and journal pages from this day one and six months ago, and in earlier years.
export function onThisDay(notes, today) {
  const wanted = new Map([[addMonths(today, -1), 'A month ago'], [addMonths(today, -6), 'Six months ago']]);
  for (let y = 1; y <= 30; y++) wanted.set(addMonths(today, -12 * y), y === 1 ? 'A year ago' : `${y} years ago`);
  return [...wanted].map(([day, label]) => ({ day, label, notes: notes.filter((n) => (n.journal || dayKey(new Date(n.createdAt))) === day) })).filter((x) => x.notes.length);
}
export const waitLabel = (days) => (days < 14 ? `${days} days` : days < 60 ? `${Math.round(days / 7)} weeks` : days < 365 ? `${Math.round(days / 30)} months` : 'a year');
