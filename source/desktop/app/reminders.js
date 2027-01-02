/* Reminders, while SciAscent is open: the pages work out what there is to remind of and hand over the whole list (src/lib/remind.js);
   here it is kept and told when its time comes. The clock is looked at every half minute, and not waited for in one go: a computer
   that slept, or whose clock was put right, is then right too. Apart from Electron, so that it can be tried (tests/test_desktop.py). */
"use strict";
const LATE = 12 * 3600e3, MAX = 200, str = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

class Reminders {
  /* tell(item): shows one */
  constructor(tell, now = Date.now) { this.tell = tell; this.now = now; this.list = []; this.timer = null; this.told = new Set(); }
  /* the new list, and with it what fell due a moment ago and has not been told yet: the page leaves that out already */
  take(list) {
    const t = this.now(), keep = this.list.filter(i => i.at <= t && i.at > t - 60e3), L = (Array.isArray(list) ? list : []).slice(0, MAX)
      .map(i => i && typeof i === "object" ? { id: str(i.id, 80), at: Number(i.at), kind: i.kind === "timer" ? "timer" : "day", title: str(i.title, 200), text: str(i.text, 1500), open: Reminders.page(i.open) } : {})
      .filter(i => i.id && i.title && Number.isFinite(i.at));
    this.list = keep.concat(L).sort((a, b) => a.at - b.at); this.look();
  }
  look() {
    clearTimeout(this.timer); this.timer = null; const t = this.now(), due = this.list.filter(i => i.at <= t); this.list = this.list.filter(i => i.at > t);
    for (const i of due) { const k = i.id + "@" + i.at; if (i.at > t - LATE && !this.told.has(k)) { this.told.add(k); this.tell(i); } }
    if (this.list.length) this.timer = setTimeout(() => this.look(), Math.max(50, Math.min(30e3, this.list[0].at - t)));
  }
  /* only a page of our own: [suite, the rest of the address] */
  static page(s) { s = str(s, 400); return /^[a-z-]+\.html(\?[^#\s]*)?(#[a-z]*)?$/.test(s) ? s : ""; }
}
module.exports = { Reminders };
