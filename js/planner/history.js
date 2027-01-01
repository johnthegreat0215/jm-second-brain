// Carried over from the Beaverks year planner.
/** Undo and redo for records. Every change is kept as what a row was and what it became. */

const plain = (o) => JSON.stringify(o, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? '';
/** Same contents, whatever the order. A field that is undefined is the same as none. */
export const same = (a, b) => a === b || plain(a) === plain(b);
const TYPING = 3000, MOST = 200, noText = (o) => ({ ...o, text: '', title: '' });

export class History {
          past = []; future = []; told;
  constructor(told) { this.told = told; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  add(edits, year, at = Date.now()) {
    const real = edits.filter((e) => !same(e.was, e.now)); if (!real.length) return; this.future = [];
    // words saved while someone goes on typing are one change
    const last = this.past.at(-1), a = last?.edits[0], b = real[0]; if (last && a && last.edits.length === 1 && real.length === 1 && a.table === b.table && a.id === b.id && at - last.at < TYPING && a.now && b.now && same(a.now, b.was) && same(noText(a.now), noText(b.now))) { a.now = b.now; last.at = at; if (same(a.was, a.now)) this.past.pop(); }
    else { this.past.push({ edits: real.map((e) => ({ ...e })), year, at }); if (this.past.length > MOST) this.past.shift(); }
    this.told();
  }
  /** Takes the last change back, or does it again. `put` answers false when a row has been changed elsewhere since: that step is then dropped, never forced. */
  async go(back, put) {
    const from = back ? this.past : this.future, to = back ? this.future : this.past, step = from.pop(); if (!step) return; this.told();
    try { const ok = await put(back ? step.edits.map((e) => ({ ...e, was: e.now, now: e.was })) : step.edits); if (ok) { to.push({ ...step, at: 0 }); this.told(); return step; } return 'changed'; }
    catch (e) { from.push(step); this.told(); throw e; }
  }
}
