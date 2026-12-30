/* SciAscent: the structures and the QM/MM preparations you keep.

   What there is to know about each (name, project, notes, how it is shown, the QM region) is in localStorage, structlib.v1:
     {items: [{id, name, fmt, size, atoms, residues, chains, ligs, proj, notes, view, added, updated}],
      preps: [{id, name, sid, proj, notes, region, opts, sum, added, updated}]}      sid: the structure it was made on
   so that search, projects, the map and the backups treat them like everything else. The coordinates are large and live in
   IndexedDB ("suite-structures"), compressed. They never change once kept, so each is written once to a backup file of its own
   (DATE_structures_ID.json) and looked for there if it is missing here, the way photos are (suite-photos.js).

     SuiteStructures.lib()                the list, always complete and safe to read
     SuiteStructures.keep({name, fmt, text, ...})   -> id; the same coordinates are kept once
     SuiteStructures.text(id)             -> the coordinates, or ""
     SuiteStructures.change(fn)           fn(lib) changes the list
     SuiteStructures.tidy()               forgets coordinates nothing in the list uses
     SuiteStructures.pack(ids) / unpack(list)       for the one-file backup */
(function () {
  "use strict";
  const DB = "suite-structures", KEY = "structlib.v1", MAX = 40e6, HOUR = 36e5;
  const arr = v => Array.isArray(v) ? v : [], obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {}, S = v => v == null ? "" : String(v);
  const isId = s => typeof s === "string" && /^s[a-z0-9]{6,40}$/.test(s);
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const good = x => x && typeof x === "object" && !Array.isArray(x) && typeof x.id === "string" && x.id;
  function lib() {
    const v = obj(read(KEY)), T = (x, d) => ({ ...x, name: S(x.name).trim() || d, proj: S(x.proj), notes: S(x.notes) });
    return { ...v, items: arr(v.items).filter(x => good(x) && isId(x.id)).map(x => T({ ...x, fmt: S(x.fmt) || "pdb" }, "Structure")), preps: arr(v.preps).filter(good).map(x => T({ ...x, sid: S(x.sid), region: arr(x.region), opts: obj(x.opts), sum: obj(x.sum) }, "QM/MM region")) };
  }
  function change(fn) { const d = lib(), r = fn(d); localStorage.setItem(KEY, JSON.stringify(d)); return r; }

  /* ---------------------------------------------------------------- the coordinates */
  let opening = null;
  function open() {
    if (!opening) opening = new Promise((ok, no) => {
      if (!window.indexedDB) { no(new Error("This browser cannot keep structures")); return; }
      const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("t", { keyPath: "id" });
      r.onerror = () => { opening = null; no(r.error); };
      r.onsuccess = () => { const d = r.result; d.onversionchange = d.onclose = () => { try { d.close(); } catch (e) { /* closed */ } opening = null; }; ok(d); };
    });
    return opening;
  }
  async function tx(mode, fn) {
    const d = await open();
    return new Promise((ok, no) => {
      const t = d.transaction("t", mode); let out; const q = fn(t.objectStore("t")); if (q) q.onsuccess = () => { out = q.result; };
      t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(t.error && t.error.name === "QuotaExceededError" ? new Error("There is no room left on this device") : t.error || new Error("Could not keep the structure"));
    });
  }
  const has = id => tx("readonly", s => s.getKey(id)).then(k => k != null, () => false);
  const zip = async text => { if (!window.CompressionStream) return { blob: new Blob([text]), z: false }; return { blob: await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob(), z: true }; };
  const unzip = async x => x.z ? await new Response(x.blob.stream().pipeThrough(new DecompressionStream("gzip"))).text() : await x.blob.text();
  async function idOf(text) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))); let n = "";
    for (const b of h.subarray(0, 12)) n += b.toString(16).padStart(2, "0"); return "s" + n;
  }
  /* the text into the store, under a name made from what it says: the same coordinates are there once. A draft is only what is open
     now: it is not backed up, and it goes a day after the last use */
  async function store(text, draft) {
    if (!S(text).trim()) throw new Error("There is nothing to keep"); if (text.length > MAX) throw new Error("That structure is over 40 MB. Take out the water or keep fewer frames.");
    const id = await idOf(text); if (!await has(id)) { const c = await zip(text), x = { id, at: Date.now(), size: text.length, blob: c.blob, z: c.z, saved: false, draft: !!draft }; await tx("readwrite", s => s.put(x)); if (!draft) save(x).catch(() => {}); }
    else if (!draft) { const x = await tx("readonly", s => s.get(id)); if (x.draft) { x.draft = false; await tx("readwrite", s => s.put(x)); save(x).catch(() => {}); } }
    return id;
  }
  async function keep(x) {
    const id = await store(x.text), now = Date.now();
    change(d => {
      const old = d.items.find(i => i.id === id), more = {}; for (const k of ["fmt", "atoms", "residues", "chains", "ligs", "proj", "notes", "view"]) if (x[k] != null) more[k] = x[k];
      if (old) Object.assign(old, more, { name: x.name || old.name, updated: now }); else d.items.push({ id, name: x.name || "Structure", fmt: "pdb", proj: "", notes: "", ...more, size: x.text.length, added: now, updated: now });
    });
    return id;
  }
  async function text(id) {
    if (!isId(id)) return ""; let x = null; try { x = await tx("readonly", s => s.get(id)); } catch (e) { return ""; }
    if (!x) x = await fetchBack(id); if (!x) return ""; try { return await unzip(x); } catch (e) { return ""; }
  }

  /* ---------------------------------------------------------------- one backup file each, written once */
  const wanted = () => { const s = read("suite.structure-studio.backup"), c = read("controlcenter.v1"); return (s && typeof s === "object" ? s.on !== false : window.SuiteHost.app) || !!(c && c.auto); };
  const b64 = async blob => { const a = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a]); };
  const packed = async x => ({ id: x.id, at: x.at, size: x.size, z: !!x.z, data: await b64(x.blob) });
  const doc = p => ({ format: "suite-backup", version: 1, suite: "structures", suiteTitle: "Structures", app: p.id, label: "Structure", saved: new Date().toISOString(), json: { structure: p }, text: {} });
  let server = null;
  async function save(x) {
    if (!wanted() || server === false) return false;
    let p = doc(await packed(x)); const L = window.SuiteLock; if (L && L.enabled()) p = await L.seal(p);
    let r; try { r = await fetch("/api/backup/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suite: "structures", app: x.id, tag: "", payload: p }) }); } catch (e) { server = false; return false; }
    if (r.status === 404 || r.status === 405 || r.status === 501) { server = false; return false; }
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.error || "HTTP " + r.status);
    x.saved = true; await tx("readwrite", s => s.put(x)); return true;
  }
  let syncing = false;
  async function sync() {
    if (syncing || !wanted()) return; syncing = true;
    try { for (const id of await tx("readonly", s => s.getAllKeys())) { const x = await tx("readonly", s => s.get(id)); if (x && !x.saved && !x.draft) { server = null; if (!await save(x)) break; } } } catch (e) { /* next time */ } finally { syncing = false; }
  }
  let erased = 0; const erase = () => { erased = Date.now() + 8000; }; window.addEventListener("storage", e => { if (e.key === null) erase(); });
  const looked = new Map();
  /* or on GitHub, if this device is kept the same as another one (suite-github.js, in the page around this one) */
  const away = async id => { try { const g = window.SuiteGitHub || (window.top && window.top.SuiteGitHub); return !!g && await g.part("structures", id); } catch (e) { return false; } };
  const file = async id => { const x = await tx("readonly", s => s.get(id)); return x ? { name: new Date(x.at || Date.now()).toISOString().slice(0, 10) + "_structures_" + id + ".json", payload: doc(await packed(x)) } : null; };
  function fetchBack(id) {
    if (Date.now() < erased) return Promise.resolve(null);
    if (!looked.has(id)) looked.set(id, (async () => {
      const r = await fetch("/api/backup/list?suite=structures&app=" + encodeURIComponent(id), { cache: "no-store" }), j = r.ok ? await r.json() : {}, f = arr(j.files)[0]; if (!f) return null;
      let d = await (await fetch("/" + encodeURIComponent(f.file), { cache: "no-store" })).json();
      if (d && d.format === "suite-backup-sealed") { const L = window.SuiteLock; if (!L || L.id() !== (d.key || {}).id) return null; d = await L.open(d); }
      const p = obj(obj(d).json).structure; if (!p || p.id !== id) return null; await unpack([p], true); return tx("readonly", s => s.get(id));
    })().catch(() => null).then(async x => { if (!x && await away(id)) x = await tx("readonly", s => s.get(id)).catch(() => null); if (!x) setTimeout(() => looked.delete(id), 6e4); return x; }));
    return looked.get(id);
  }
  async function pack(ids) { const out = []; for (const id of ids) { let x = null; try { x = await tx("readonly", s => s.get(id)) || await fetchBack(id); } catch (e) { /* not there */ } if (x) out.push(await packed(x)); } return out; }
  async function unpack(list, saved) {
    let n = 0;
    for (const p of arr(list)) {
      if (!p || !isId(p.id) || typeof p.data !== "string" || await has(p.id)) continue;
      try { const x = { id: p.id, at: +p.at || Date.now(), size: +p.size || 0, blob: unb64(p.data), z: !!p.z, saved: !!saved }; if (await idOf(await unzip(x)) !== p.id) continue; await tx("readwrite", s => s.put(x)); n++; } catch (e) { /* a damaged one: the others still count */ }
    }
    if (n) { looked.clear(); if (!saved) sync(); } return n;
  }
  const used = () => { const d = lib(); return new Set([...d.items.map(x => x.id), ...d.preps.map(x => x.sid), obj(read("qmmm.draft")).sid].filter(isId)); };
  async function tidy() { try { const keepIds = used(), all = await tx("readonly", s => s.getAll()), old = all.filter(x => !keepIds.has(x.id) && Date.now() - x.at > 24 * HOUR); if (old.length) await tx("readwrite", s => { old.forEach(x => s.delete(x.id)); }); } catch (e) { /* next time */ } }
  async function stats() { const out = { n: 0, bytes: 0, saved: 0 }; try { (await tx("readonly", s => s.getAll())).forEach(x => { out.n++; out.bytes += x.blob.size; if (x.saved) out.saved++; }); } catch (e) { /* none */ } return out; }
  setTimeout(() => { sync(); tidy(); }, 6000);
  window.SuiteStructures = { KEY, file, lib, change, keep, store, text, has, pack, unpack, sync, tidy, stats, erase, used, isId };
})();
