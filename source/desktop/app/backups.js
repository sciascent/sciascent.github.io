/* The dated backup files, as BackupStore and BackupFolder do on the phone: DATE_SUITE_APP.json, the last KEEP of each app (and
   of its pre-restore copies). The store in the user's profile is the one that counts; every file is also written to
   Documents/SciAscent for people to find, or to SciAscent in the home folder if Documents cannot be written (Windows can
   protect it from programs it does not know). */
"use strict";
const fs = require("fs"), path = require("path");
const FILE = /^(\d{4}-\d{2}-\d{2})_([a-z0-9-]+)_([a-z0-9-]+?)(?:_(pre-restore))?\.json$/, KEEP = 60;

class Backups {
  constructor(dir, places) { this.dir = dir; this.places = places; this.keep = KEEP; this.FILE = FILE; this.at = null; fs.mkdirSync(dir, { recursive: true }); }
  put(dir, name, data) { const f = path.join(dir, name), t = path.join(dir, "." + name + ".part"); const h = fs.openSync(t, "w"); try { fs.writeSync(h, data); fs.fsyncSync(h); } finally { fs.closeSync(h); } fs.renameSync(t, f); }
  mirror(name, data) { for (const p of this.places) try { fs.mkdirSync(p, { recursive: true }); this.put(p, name, data); this.at = p; return; } catch (e) { /* the next place */ } this.at = null; }
  where() { if (this.at == null) for (const p of this.places) try { fs.mkdirSync(p, { recursive: true }); fs.accessSync(p, fs.constants.W_OK); this.at = p; break; } catch (e) { /* the next place */ } return this.at || this.dir; }
  shown() { return this.where(); }
  list(suite, app) {
    const out = []; let names = []; try { names = fs.readdirSync(this.dir); } catch (e) { /* none */ }
    for (const n of names) { const m = FILE.exec(n); if (!m || m[2] !== suite || (app && m[3] !== app)) continue; try { const s = fs.statSync(path.join(this.dir, n)); out.push({ file: n, date: m[1], app: m[3], tag: m[4] || "", bytes: s.size, mtime: Math.round(s.mtimeMs) }); } catch (e) { /* gone meanwhile */ } }
    return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.mtime - a.mtime);
  }
  read(name) { if (!FILE.test(name)) return null; try { return fs.readFileSync(path.join(this.dir, name)); } catch (e) { return null; } }
  save(suite, app, tag, data) {
    const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-"), name = `${day}_${suite}_${app}${tag ? "_" + tag : ""}.json`; if (!FILE.test(name)) throw new Error("bad suite or app");
    this.put(this.dir, name, data); this.mirror(name, data);
    const L = this.list(suite, app); for (const old of [...L.filter(f => !f.tag).slice(KEEP), ...L.filter(f => f.tag).slice(KEEP)]) for (const p of [this.dir, ...this.places]) try { fs.unlinkSync(path.join(p, old.file)); } catch (e) { /* not there */ }
    return { file: name, bytes: data.length };
  }
}
module.exports = { Backups, FILE };
