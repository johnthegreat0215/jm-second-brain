// Carried over from the Beaverks year planner.
/** Pan and zoom for a big board. It moves one element with a transform and never asks React to draw, so nothing inside is worked out again while a finger moves. */

export const MAX = 2.5, /** Share of the screen that may be empty beside a big board. */ EDGE = 0.4;
export const lodOf = (z) => (z < 0.24 ? 'far' : z < 0.52 ? 'mid' : 'near');
/** The view that shows a whole box, in the middle. */
export const fitView = (b, s, margin = 8) => { const z = Math.min((s.w - margin * 2) / b.w, (s.h - margin * 2) / b.h, MAX); return { z, x: (s.w - b.w * z) / 2 - b.x * z, y: (s.h - b.h * z) / 2 - b.y * z }; };
/** Zooms while the point under the fingers stays under the fingers. */
export const zoomAt = (v, to, px, py, min) => { const z = Math.min(MAX, Math.max(min, to)), k = z / v.z; return { z, x: px - (px - v.x) * k, y: py - (py - v.y) * k }; };
/** The board can't be lost off the screen: a small one stays inside it, a big one leaves at most a margin. */
export const hold = (v, board, s) => {
  const one = (at, size, room) => { const slack = room - size, edge = room * EDGE; return slack >= 0 ? Math.min(slack + edge, Math.max(-edge, at)) : Math.min(edge, Math.max(slack - edge, at)); };
  return { z: v.z, x: one(v.x, board.w * v.z, s.w), y: one(v.y, board.h * v.z, s.h) };
};
export const toBoard = (v, px, py) => ({ x: (px - v.x) / v.z, y: (py - v.y) / v.z });

/** Something dragged across the board instead of the board itself. Places are in board units. */

const HOLD = 380, RIM = 44, /** Longest quick tap, in ms. */ TAP = 350;
export class Board {
  /** Asked at each first touch: is there something to drag here? */
  pick = () => undefined;
  /** Asked at each tap: did the tool use it? Then nothing under the finger is pressed. */
  tap = () => false;
  /** A quick tap with two or more fingers. Answers whether it meant something: then the board goes back to where it was before it. */
  tapMany = () => false;
          taps; pen = -1; penAt = -1e9;
          drag; lifted = false; timer = 0; roll = 0;
  view = { x: 0, y: 0, z: 1 };
          frame; el; size; room = { w: 1, h: 1 }; fitted = true; raf = 0; anim = 0; still = 0;
          fingers = new Map (); from = { x: 0, y: 0 }; moved = false; speed = { x: 0, y: 0, t: 0 }; pinch = 1;
          stop = new AbortController(); watch; told;
  constructor(frame, el, size, told) {
    this.frame = frame; this.el = el; this.size = size; this.told = told;
    const on = (t, f, o = {}) => frame.addEventListener(t, f, { ...o, signal: this.stop.signal });
    on('pointerdown', (e) => this.down(e)); on('pointermove', (e) => this.move(e)); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(t, (e) => { this.up(e); this.tapUp(e); });
    on('click', (e) => { if (e.detail && (this.moved || ((e.target).closest('.yearboard') && this.tap(toBoard(this.view, this.at(e).x, this.at(e).y))))) { e.stopPropagation(); e.preventDefault(); } }, { capture: true }); // the end of a drag is not a tap
    on('contextmenu', (e) => { if (this.fingers.size) e.preventDefault(); });
    on('wheel', (e) => this.wheel(e), { passive: false }); on('scroll', () => { frame.scrollTop = frame.scrollLeft = 0; }); on('dragstart', (e) => e.preventDefault());
    // Safari's own pinch: on a trackpad this is the only sign of it, on a phone the fingers are already followed above
    on('gesturestart', (e) => { e.preventDefault(); this.pinch = this.view.z; }, { passive: false }); on('gesturechange', (e) => { e.preventDefault(); if (!this.fingers.size) { const p = this.at(e); this.set(zoomAt(this.view, this.pinch * e.scale, p.x, p.y, this.min())); } }, { passive: false }); on('gestureend', (e) => e.preventDefault(), { passive: false });
    this.watch = new ResizeObserver(() => { const r = this.measure(); if (r.w === this.room.w && r.h === this.room.h) return; const mid = toBoard(this.view, this.room.w / 2, this.room.h / 2); this.room = r; if (this.fitted) this.fit(false); else this.set({ z: this.view.z, x: r.w / 2 - mid.x * this.view.z, y: r.h / 2 - mid.y * this.view.z }); });
    this.room = this.measure(); this.fit(false); this.watch.observe(frame);
  }
  close() { this.letGo(); this.stop.abort(); this.watch.disconnect(); cancelAnimationFrame(this.raf); cancelAnimationFrame(this.anim); clearTimeout(this.still); }
          measure() { return { w: Math.max(1, this.frame.clientWidth), h: Math.max(1, this.frame.clientHeight) }; }
          at(e) { const r = this.frame.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  min() { return fitView({ x: 0, y: 0, ...this.size }, this.room).z * 0.85; }
  /** Moves happen as often as the finger reports them; the screen is touched once a frame. */
          set(v, fitted = false) {
    this.view = hold(v, this.size, this.room); this.fitted = fitted; if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; const { x, y, z } = this.view, lod = lodOf(z); this.el.style.willChange = 'transform'; this.el.style.transform = `translate(${x}px, ${y}px) scale(${z})`; if (this.el.dataset.lod !== lod) this.el.dataset.lod = lod; clearTimeout(this.still); this.still = window.setTimeout(() => { this.el.style.willChange = ''; this.told(this.view.z); }, 140); }); // drawn again sharp once it rests
  }
          halt() { cancelAnimationFrame(this.anim); this.anim = 0; }
          glide(to, fitted = false, smooth = true) {
    this.halt(); const end = hold(to, this.size, this.room), a = this.view; if (!smooth || matchMedia('(prefers-reduced-motion: reduce)').matches) return this.set(end, fitted);
    const s = this.room, c = toBoard(a, s.w / 2, s.h / 2), d = toBoard(end, s.w / 2, s.h / 2), start = performance.now();
    const step = (now) => { const t = Math.min(1, (now - start) / 320), k = 1 - (1 - t) ** 3, z = a.z * (end.z / a.z) ** k; this.set(t === 1 ? end : { z, x: s.w / 2 - (c.x + (d.x - c.x) * k) * z, y: s.h / 2 - (c.y + (d.y - c.y) * k) * z }, fitted && t === 1); this.anim = t < 1 ? requestAnimationFrame(step) : 0; }; this.anim = requestAnimationFrame(step);
  }
  /** The whole board, clear of the zoom buttons in the lower left corner. */
  fit(smooth = true) { const all = { x: 0, y: 0, ...this.size }, v = fitView(all, this.room); this.glide(v.x < 206 && v.y + this.size.h * v.z > this.room.h - 64 ? fitView(all, { w: this.room.w, h: this.room.h - 64 }) : v, true, smooth); }
  zoom(by) { this.glide(zoomAt(this.view, this.view.z * by, this.room.w / 2, this.room.h / 2, this.min())); }
  /** A box as big as fits, but never so small that it can't be read: then it starts at `from`. */
  show(b, from, least = 0.6) {
    const v = fitView(b, this.room, 12); if (v.z >= least) return this.glide(v);
    this.glide({ z: least, x: Math.min(12 - b.x * least, Math.max(this.room.w - 12 - (b.x + b.w) * least, 12 - from * least)), y: (this.room.h - b.h * least) / 2 - b.y * least });
  }
  /** Brings a box into sight without zooming, for the keyboard. */
  reveal(b) {
    const { x, y, z } = this.view, one = (at, a, size, room) => { const lo = a * z + at, hi = lo + size * z; return lo < 8 ? at + 8 - lo : hi > room - 8 ? at - (hi - room + 8) : at; }, v = { z, x: one(x, b.x, b.w, this.room.w), y: one(y, b.y, b.h, this.room.h) };
    if (v.x !== x || v.y !== y) this.glide(v);
  }
          lift() { clearTimeout(this.timer); if (!this.drag || this.lifted) return; this.lifted = this.moved = true; this.grab(); this.drag.start?.(); this.follow(); if (!this.drag.now) this.roll = requestAnimationFrame(this.edge); }
          follow() { const p = [...this.fingers.values()][0]; if (p) { const b = toBoard(this.view, p.x, p.y); this.drag?.move(b.x, b.y); } }
  /** Near the rim of the screen the board rolls on, so a drag can go further than what is in sight. */
          edge = () => {
    const p = [...this.fingers.values()][0]; if (!this.lifted || !p) return; const push = (at, room) => (at < RIM ? RIM - Math.max(0, at) : at > room - RIM ? room - RIM - Math.min(room, at) : 0) / RIM * 9, x = push(p.x, this.room.w), y = push(p.y, this.room.h), was = this.view;
    if (x || y) { this.set({ z: was.z, x: was.x + x, y: was.y + y }); if (this.view.x !== was.x || this.view.y !== was.y) this.follow(); } this.roll = requestAnimationFrame(this.edge);
  };
  /** Ends a drag without doing it. */
          letGo() { clearTimeout(this.timer); cancelAnimationFrame(this.roll); const d = this.drag, was = this.lifted; this.drag = undefined; this.lifted = false; if (d && was) d.cancel(); }
          tapDown(e) { this.taps ??= { down: new Map(), most: 0, t: e.timeStamp, view: this.view, fitted: this.fitted, bad: e.timeStamp - this.penAt < 500 }; const t = this.taps; t.down.set(e.pointerId, this.at(e)); t.most = Math.max(t.most, t.down.size); }
          tapUp(e) {
    if (e.pointerId === this.pen) { this.pen = -1; this.penAt = e.timeStamp; } const t = this.taps; if (!t?.down.delete(e.pointerId)) return; if (e.type === 'pointercancel') t.bad = true; if (t.down.size) return; this.taps = undefined;
    if (!t.bad && t.most > 1 && e.timeStamp - t.t < TAP && this.tapMany(t.most)) { this.halt(); this.set(t.view, t.fitted); }
  }
          down(e) {
    if (e.pointerType === 'touch') { if (this.pen >= 0) return; this.tapDown(e); } // a hand resting beside a pen does nothing
    if (e.pointerType === 'pen') { this.pen = e.pointerId; if (this.taps) this.taps.bad = true; if (this.fingers.size) { this.letGo(); this.fingers.clear(); } }
    if (e.pointerType === 'mouse' && e.button > 1) return; const p = this.at(e); this.halt(); if (!this.fingers.size) { this.moved = false; this.from = p; } else { this.moved = true; this.letGo(); }
    const first = !this.fingers.size; this.fingers.set(e.pointerId, p); if (first && !e.button && this.el.contains(e.target)) { const touch = e.pointerType !== 'mouse'; this.drag = this.pick(toBoard(this.view, p.x, p.y), e.target, touch, e.pointerType === 'pen'); if (this.drag?.hold) this.timer = window.setTimeout(() => this.lift(), HOLD); else if (this.drag?.now) this.lift(); }
    this.speed = { x: 0, y: 0, t: e.timeStamp };
  }
          move(e) {
    const tapped = this.taps?.down.get(e.pointerId), was = this.fingers.get(e.pointerId); if (!tapped && !was) return; const p = this.at(e); if (tapped && Math.hypot(p.x - tapped.x, p.y - tapped.y) > 14) this.taps .bad = true; if (!was) return;
    if (!this.moved) { if (Math.hypot(p.x - this.from.x, p.y - this.from.y) < 7) return; if (this.drag?.hold) this.letGo(); this.moved = true; this.grab(); if (this.drag) { this.lift(); } this.fingers.set(e.pointerId, p); if (this.lifted) this.follow(); return; } // a small shake is still a tap
    if (this.lifted) { const all = this.drag?.now ? e.getCoalescedEvents?.() ?? [] : []; for (const q of all.length ? all : [e]) { this.fingers.set(e.pointerId, this.at(q)); this.follow(); } return; } // a quick stroke has more points than frames
    this.grab(); const others = [...this.fingers].filter(([id]) => id !== e.pointerId).map(([, q]) => q)[0]; this.fingers.set(e.pointerId, p);
    if (others) { const gap = (q) => Math.max(20, Math.hypot(q.x - others.x, q.y - others.y)), mx = (p.x + others.x) / 2, my = (p.y + others.y) / 2, v = zoomAt(this.view, this.view.z * gap(p) / gap(was), (was.x + others.x) / 2, (was.y + others.y) / 2, this.min()); return this.set({ z: v.z, x: v.x + mx - (was.x + others.x) / 2, y: v.y + my - (was.y + others.y) / 2 }); }
    const dt = Math.max(1, e.timeStamp - this.speed.t), k = 0.6; this.speed = { x: this.speed.x * (1 - k) + (p.x - was.x) / dt * k, y: this.speed.y * (1 - k) + (p.y - was.y) / dt * k, t: e.timeStamp };
    this.set({ z: this.view.z, x: this.view.x + p.x - was.x, y: this.view.y + p.y - was.y });
  }
          grab() { for (const id of this.fingers.keys()) if (!this.frame.hasPointerCapture(id)) try { this.frame.setPointerCapture(id); } catch { /* that finger is already up */ } }
          up(e) {
    if (e.type === 'lostpointercapture' && e.target !== this.frame) return; // the day under the finger let go because the board took over: the finger is still down
    if (this.drag && this.fingers.has(e.pointerId)) { const d = this.drag, was = this.lifted; if (e.type === 'pointerup' && was) { this.drag = undefined; this.lifted = false; cancelAnimationFrame(this.roll); d.drop(); } else this.letGo(); if (was) { this.fingers.delete(e.pointerId); return; } }
    if (!this.fingers.delete(e.pointerId) || this.fingers.size || !this.moved || e.type !== 'pointerup') return;
    let { x, y } = this.speed; if (e.timeStamp - this.speed.t > 60 || Math.hypot(x, y) < 0.25 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let last = performance.now(); const step = (now) => { const dt = Math.min(40, now - last); last = now; this.set({ z: this.view.z, x: this.view.x + x * dt, y: this.view.y + y * dt }); const slow = Math.exp(-dt / 260); x *= slow; y *= slow; this.anim = Math.hypot(x, y) > 0.03 ? requestAnimationFrame(step) : 0; }; this.anim = requestAnimationFrame(step);
  }
          wheel(e) {
    e.preventDefault(); this.halt(); const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.room.h : 1, dx = e.deltaX * unit, dy = e.deltaY * unit, p = this.at(e);
    if (e.ctrlKey || e.metaKey) this.set(zoomAt(this.view, this.view.z * Math.exp(-Math.max(-80, Math.min(80, dy)) * 0.006), p.x, p.y, this.min()));
    else this.set({ z: this.view.z, x: this.view.x - (e.shiftKey && !dx ? dy : dx), y: this.view.y - (e.shiftKey && !dx ? 0 : dy) });
  }
}
