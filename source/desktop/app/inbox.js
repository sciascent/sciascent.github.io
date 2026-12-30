/* What came from outside, for Main's Import: dropped on a window, pasted, sent with Explorer's "Send to", or dropped on the icon in a Mac's Dock.
   One folder for each, meta.json last, so that a half-written one is never seen; as Inbox.java does for shares on the phone. */
"use strict";
const fs = require("fs"), path = require("path");
const PIC = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp", ".avif": "image/avif", ".heic": "image/heic", ".heif": "image/heif" };
const MAX_FILES = 10, MAX_FILE = 30 * 1024 * 1024, MAX_TEXT = 200000;

class Inbox {
  constructor(dir) { this.dir = dir; }
  drop(n) { try { fs.rmSync(path.join(this.dir, n), { recursive: true, force: true }); } catch (e) { /* next time */ } }
  ids() { try { return fs.readdirSync(this.dir).filter(n => /^\d{1,18}$/.test(n)); } catch (e) { return []; } }
  newest() { return this.ids().filter(n => fs.existsSync(path.join(this.dir, n, "meta.json"))).sort((a, b) => b - a)[0] || ""; }
  add({ text, subject, files }) {
    const id = String(Date.now()), into = path.join(this.dir, id), list = []; text = String(text || "").trim().slice(0, MAX_TEXT); subject = String(subject || "").trim().slice(0, 1000);
    const pics = (Array.isArray(files) ? files : []).filter(f => f && Object.values(PIC).includes(f.type) && f.data && f.data.byteLength > 0 && f.data.byteLength <= MAX_FILE).slice(0, MAX_FILES); if (!pics.length && !text && !subject) return "";
    fs.mkdirSync(into, { recursive: true }); for (const f of pics) { fs.writeFileSync(path.join(into, String(list.length)), Buffer.from(f.data)); list.push({ name: String(f.name || "").slice(0, 200), type: f.type, bytes: f.data.byteLength }); }
    fs.writeFileSync(path.join(into, "meta.json"), JSON.stringify({ ok: true, id, text, subject, files: list })); for (const n of this.ids()) if (n !== id) this.drop(n); return id;
  }
  addFiles(paths) {
    const files = [], words = [];
    for (const p of paths) try {
      const t = PIC[path.extname(p).toLowerCase()], size = fs.statSync(p).size;
      if (t) { if (size <= MAX_FILE) files.push({ name: path.basename(p), type: t, data: fs.readFileSync(p) }); }
      else if (size <= MAX_TEXT * 2) { const b = fs.readFileSync(p); if (!b.includes(0)) { const s = b.toString("utf8").replace(/^\uFEFF/, ""), u = /^\[InternetShortcut\][\s\S]*?^URL=(.+)$/mi.exec(s); words.push(u ? u[1].trim() : s); } }
    } catch (e) { /* that one cannot be read; take the others */ }
    return this.add({ text: words.join("\n\n"), subject: words.length === 1 && !/^https?:\S+$/.test(words[0]) ? path.basename(paths[0]) : "", files });
  }
  now() { const id = this.newest(); if (id) try { return JSON.parse(fs.readFileSync(path.join(this.dir, id, "meta.json"), "utf8")); } catch (e) { this.drop(id); } return { ok: true, id: "" }; }
  file(n) { const id = this.newest(); try { return id ? fs.readFileSync(path.join(this.dir, id, String(n))) : null; } catch (e) { return null; } }
  done(id) { if (/^\d{1,18}$/.test(id)) this.drop(id); }
}
module.exports = { Inbox };
