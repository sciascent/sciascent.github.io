  /* ================================================================ keeping several devices the same (Sync/)
     The data of each app is one file, Sync/SUITE/APP.json: {format: "suite-sync", suite, app, label, saved, by: {id, name}, json: {key: value}, text: {}},
     encrypted like a backup if a passphrase is set. A round reads the files that changed since the last one, puts them together with
     what is here (SuiteData.merge: base is what this device and the repository last agreed on, kept in IndexedDB "suite-sync"),
     stores the result here, and sends what the repository does not have yet in one commit on top of exactly what was read. If
     another device was faster, the commit is refused and the round starts again. Photos and structures never change, so they are
     only fetched and sent, as the backup files they are (Backups/photos, Backups/structures).
     Nothing is ever deleted elsewhere because it is missing here as a whole: that takes a deletion inside the app.

     state().sync = {on, at, sentAt, head, etag, n, id, name, broken, err}: head is the commit of the last round, n counts the changes of the
     bases, broken the files there that cannot be read.  suite.sync.log: what both had changed, and what was kept.
     The choice of apps goes along too. Stays on each device: colours, privacy switches, the passphrase, views, and everything about GitHub itself. */
  const APPS = /*__SYNC_APPS__*/[];
  const SLOG = "suite.sync.log", IDB = "suite-sync", PUSH_GAP = 90e3, QUIET = 8e3, SPATH = a => "Sync/" + a.suite + "/" + a.file + ".json";
  const LOCAL = { "controlcenter.v1": ["auto"] };                       /* settings of the device itself, inside a document that is shared */
  const LEDGERS = { "hpctracker.sync": "hpctracker.v1", "benchlog.sync": "benchlog.v1" }, SD = () => window.SuiteData;
  const TIES = { jobs: "jobs", allocs: "jobs", papers: "papers" };
  const desk = () => { try { return window.SuitesDesktop || (window.top && window.top.SuitesDesktop) || null; } catch (e) { return null; } };
  function thisDevice() {
    const d = desk(); if (d) return { kind: "computer", name: (d.platform === "win32" ? "Windows PC" : d.platform === "darwin" ? "Mac" : "Computer") + (d.host ? " (" + d.host + ")" : "") };
    const m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/|\))/.exec(navigator.userAgent), n = m && !/^(K|wv|Mobile)$/i.test(m[1]) ? m[1].trim() : "";
    return window.SuitesAndroid ? { kind: "phone", name: n || "Android phone" } : { kind: "browser", name: "Browser" };
  }
  const setSync = p => { const s = state(); return s && patch({ sync: { ...s.sync, ...p } }); };

  /* ---------------------------------------------------------------- what the repository and this device last agreed on */
  let sdb = null;
  function openDB() {
    if (!sdb) sdb = new Promise((ok, no) => {
      const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => { r.result.createObjectStore("base", { keyPath: "path" }); };
      r.onerror = () => { sdb = null; no(new Trouble("local", "This device cannot remember what was synced: its storage is blocked or full")); };
      r.onsuccess = () => { const d = r.result; d.onversionchange = d.onclose = () => { try { d.close(); } catch (e) { /* closed */ } sdb = null; }; ok(d); };
    });
    return sdb;
  }
  async function dbx(mode, fn) {
    const d = await openDB();
    return new Promise((ok, no) => { const t = d.transaction("base", mode); let out; const q = fn(t.objectStore("base")); if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(new Trouble("local", "This device cannot remember what was synced: its storage is full")); });
  }
  let cache = { n: -1, full: "", m: new Map() };                        /* read again when another window has synced */
  async function bases(s) {
    const n = +s.sync.n || 0; if (cache.n === n && cache.full === s.full) return cache.m;
    const m = new Map(); for (const x of await dbx("readonly", o => o.getAll())) if (x && x.repo === s.full) m.set(x.path, x);
    cache = { n, full: s.full, m }; return m;
  }
  async function remember(s, list, more) {
    if (list.length) await dbx("readwrite", o => { list.forEach(x => o.put({ ...x, repo: s.full })); });
    const now = state(); if (!now) return null; const n = (+now.sync.n || 0) + (list.length ? 1 : 0), m = await bases(now); list.forEach(x => m.set(x.path, { ...x, repo: s.full }));
    cache = { n, full: s.full, m }; return setSync({ n, ...more });
  }
  const forgetSync = async () => { cache = { n: -1, full: "", m: new Map() }; try { await dbx("readwrite", o => { o.clear(); }); } catch (e) { /* none */ } };
  /* the browser threw a text away (lib/store.js): that is no deletion, so what was agreed on is forgotten and the other devices give it back */
  if (window.SuiteStore && SuiteStore.lost.length) forgetSync();

  /* ---------------------------------------------------------------- what is here */
  const keysOf = a => { const out = new Set(); try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k != null && (a.keys.includes(k) || a.prefixes.some(p => k.startsWith(p) && !a.not.includes(k)))) out.add(k); } } catch (e) { /* blocked */ } return out; };
  const rawOf = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  /* a stored text as a value: JSON documents as what they say, other texts (an address, a name) as they are */
  const val = r => { if (r == null) return undefined; if (/^\s*[[{]/.test(r)) try { return JSON.parse(r); } catch (e) { return undefined; } return r; };
  const cut = (k, v) => { if (!LOCAL[k] || !v || typeof v !== "object") return v; v = { ...v }; for (const f of LOCAL[k]) delete v[f]; return v; };
  const put1 = (k, v) => { if (v === undefined) { localStorage.removeItem(k); return; } if (LOCAL[k]) { const o = obj(val(rawOf(k))); v = { ...v }; for (const f of LOCAL[k]) if (f in o) v[f] = o[f]; } localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); };
  /* is there anything the repository has not seen? Compares texts, so it is quick enough to ask often */
  function changedHere(m) { return APPS.some(a => { const b = m.get(SPATH(a)), raw = obj(b && b.raw), K = keysOf(a); for (const k of K) if (raw[k] !== rawOf(k)) return true; return Object.keys(raw).some(k => !K.has(k)); }); }

  const packDoc = (a, v, me) => { const json = {}, text = {}; for (const k of Object.keys(v).sort()) if (typeof v[k] === "string") text[k] = v[k]; else if (v[k] !== undefined) json[k] = v[k];
    return { format: "suite-sync", version: 1, suite: a.suite, suiteTitle: a.suiteTitle, app: a.file, label: a.label, saved: new Date().toISOString(), by: me, json, text }; };
  const LOCK = () => window.SuiteLock || null;
  async function unseal(d) {
    if (!d || d.format !== "suite-backup-sealed") return d; const L = LOCK(); if (!L) throw new Trouble("locked", "What is on GitHub is encrypted, and this browser cannot decrypt");
    const x = await L.openQuiet(d); if (!x) throw new Trouble("locked", "Your other device encrypts what it sends. Type the same passphrase here to go on."); return x;
  }
  const flat = d => { const o = {}; for (const [k, v] of Object.entries(obj(d.json))) if (v && typeof v === "object") o[k] = v; for (const [k, v] of Object.entries(obj(d.text))) if (typeof v === "string") o[k] = v; return o; };

  /* ---------------------------------------------------------------- one commit on top of exactly the one that was read; null if there is a newer one by now */
  async function commitOn(s, head, files, message) {
    const base = (await call("GET", at(s) + "/git/commits/" + head)).tree.sha; let tree = base; for (const p of await entries(s, files)) tree = (await call("POST", at(s) + "/git/trees", { base_tree: tree, tree: p })).sha;
    if (tree === base) return head;
    const c = await call("POST", at(s) + "/git/commits", { message, tree, parents: [head] });
    try { await call("PATCH", at(s) + "/git/refs/heads/" + encodeURIComponent(s.branch), { sha: c.sha }); return c.sha; } catch (e) { if (e.code === "clash") return null; throw e; }
  }
  const isOpen = async s => { const repo = await call("GET", at(s)); if (!repo.private) throw new Trouble("public", REPO + " is public now, so nothing was sent. Make it private again on GitHub."); };

  /* ---------------------------------------------------------------- one round; null if another device was faster */
  const PARTS = "parts", DEVS = "Sync/devices.json";
  async function once(s) {
    const refs = at(s) + "/git/ref/heads/" + encodeURIComponent(s.branch), ask = () => call("GET", refs, null, { full: true, etag: s.sync.head ? S(s.sync.etag) : "" });
    const ref = await ask().catch(async e => { if (e.code !== "clash") throw e; await tip(s); return ask(); });                      /* a repository without a first file */
    const head = ref.same ? s.sync.head : ref.data.object.sha, etag = ref.same ? s.sync.etag : ref.headers.get("etag") || "", m = await bases(s), first = !s.sync.head || !m.size, moved = first || head !== s.sync.head;
    const L = LOCK(), key = L && L.enabled() ? L.id() : "", plainThere = key && APPS.some(a => { const b = m.get(SPATH(a)); return b && b.enc !== key; });      /* a passphrase was set here since: what is there gets encrypted too */
    if (!moved && !plainThere && !changedHere(m)) return { got: 0, sent: 0, both: 0 };

    /* what changed there */
    const tree = moved ? (await call("GET", at(s) + "/git/trees/" + (await call("GET", at(s) + "/git/commits/" + head)).tree.sha + "?recursive=1")).tree.filter(f => f.type === "blob") : null;
    const there = tree && new Map(tree.map(f => [f.path, f.sha])), theirs = new Map(), broken = tree ? [] : arr(s.sync.broken).slice(), extra = [];
    if (tree) extra.push({ path: PARTS, raw: {}, map: partsIn(tree) });
    const seed = first && !APPS.some(a => there.has(SPATH(a))) && !Object.keys(s.sent).length ? newest(tree) : null;                /* the other device only sends backups so far: start from those */
    for (const a of tree ? APPS : []) {
      const p = SPATH(a), b = m.get(p), sha = there.get(p) || (seed && seed.get(a.suite + "/" + a.file)); if (!sha || (b && b.sha === sha)) continue;
      const text = await call("GET", at(s) + "/git/blobs/" + sha, null, { raw: true }); let d = null; try { d = JSON.parse(text); } catch (e) { /* somebody edited it by hand */ }
      const enc = d && d.format === "suite-backup-sealed" ? S(obj(d.key).id) : ""; if (d) d = await unseal(d);
      if (!d || !/^suite-(sync|backup)$/.test(d.format) || d.app !== a.file) { broken.push(p); continue; }                          /* left as it is, and said */
      theirs.set(p, { sha: there.has(p) ? sha : "", v: flat(d), by: obj(d.by), enc });
    }
    const dv = there && there.get(DEVS), was = m.get(DEVS); if (dv && !(was && was.sha === dv)) { let map = {}; try { map = obj(JSON.parse(await call("GET", at(s) + "/git/blobs/" + dv, null, { raw: true }))); } catch (e) { if (e.code) throw e; } extra.push({ path: DEVS, sha: dv, raw: {}, map }); }

    /* from here until everything is stored nothing waits, so nobody writes in between */
    const log = [], remap = {}, plan = [], names = new Set();
    for (const a of APPS) {
      const p = SPATH(a), b = m.get(p), T = theirs.get(p); if (broken.includes(p)) continue;
      const B = b ? Object.fromEntries(Object.entries(obj(b.raw)).map(([k, r]) => [k, cut(k, val(r))])) : null, R = T ? T.v : B || {}, here = keysOf(a), out = {};
      const keys = [...new Set([...here, ...Object.keys(R), ...Object.keys(B || {})])].filter(k => mineKey(a, k)).sort((x, y) => (x in LEDGERS) - (y in LEDGERS) || (x < y ? -1 : 1));      /* a ledger after what it is about */
      for (const k of keys) {
        const mine = cut(k, val(rawOf(k))), other = cut(k, R[k]), base = B ? B[k] : undefined, drawing = !a.keys.includes(k); let x;
        if (mine === undefined && other === undefined) continue;
        if (mine === undefined) { if (drawing && base !== undefined && dropped(k) && SD().same(base, other)) continue; x = other; }  /* a whole document that is missing here is fetched again; a drawing may have been deleted */
        else if (other === undefined) { if (drawing && base !== undefined && T && SD().same(base, mine)) continue; x = mine; }
        else x = k in LEDGERS ? ledger(base, mine, other, remap) : SD().merge(base, mine, other, { key: k, prefer: base === undefined ? "theirs" : "mine", log, remap });
        out[k] = x;
      }
      plan.push({ a, p, b, T, R, out });
    }
    if (Object.keys(remap).length) for (const x of plan) if (x.out["controlcenter.v1"]) x.out["controlcenter.v1"] = retie(x.out["controlcenter.v1"], remap);
    for (const x of plan) if (Object.keys(x.out).some(k => shrink(val(rawOf(k)), x.out[k]) >= 5)) keepCopy(x.a);                     /* much is about to go here: it stays in the backups of this device */
    for (const x of plan) {
      for (const k of new Set([...keysOf(x.a), ...Object.keys(x.out)])) {
        const raw = rawOf(k); if (x.out[k] === undefined ? val(raw) === undefined : raw != null && SD().same(cut(k, val(raw)), x.out[k])) continue;
        try { put1(k, x.out[k]); } catch (e) { throw new Trouble("local", "There is no room left on this device for what your other devices sent"); } names.add(k);
      }
      x.raw = {}; for (const k of new Set([...keysOf(x.a), ...Object.keys(x.out)])) x.raw[k] = rawOf(k);
    }
    if (log.length) noteBoth(log);
    const who = [...theirs.values()].map(x => S(x.by.name)).find(n => n && n !== s.sync.name) || "";
    if (names.size) tell("sync", { keys: [...names], from: who });

    /* what the repository does not have yet */
    const me = { id: s.sync.id, name: s.sync.name }, put = [], keep = extra;
    for (const x of plan) {
      const sha = x.T ? x.T.sha : x.b ? x.b.sha : "", enc = x.T ? x.T.enc : x.b ? S(x.b.enc) : "", any = Object.keys(x.out).length;
      if (any && (!sha || !SD().same(x.out, x.R) || (key && enc !== key))) { let d = packDoc(x.a, x.out, me); if (key) d = await L.seal(d); put.push({ x, text: JSON.stringify(d, null, 1) + "\n" }); }
      else if (any && sha && (x.T || !x.b || Object.keys(x.raw).some(k => x.raw[k] !== x.b.raw[k]))) keep.push({ path: x.p, sha, raw: x.raw, enc, by: x.T ? x.T.by : x.b.by });
    }
    let last = head;
    if (put.length) {
      await isOpen(s); const known = obj((extra.find(x => x.path === DEVS) || was || {}).map), map = { ...known, [me.id]: { name: me.name, kind: thisDevice().kind, at: Date.now() } }, dt = JSON.stringify(map, null, 1) + "\n";
      last = await commitOn(s, head, put.map(f => ({ path: f.x.p, text: f.text })).concat({ path: DEVS, text: dt }), "Sync from " + me.name + ": " + (put.length > 3 ? put.length + " apps" : put.map(f => f.x.a.label).join(", "))); if (!last) return null;
      for (const f of put) keep.push({ path: f.x.p, sha: await blobSha(f.text), raw: f.x.raw, enc: key, by: me }); keep.push({ path: DEVS, sha: await blobSha(dt), raw: {}, map });
    }
    if (window.SuiteStore) await SuiteStore.settled();                      /* what came is written, before this device says that it has it */
    await remember(s, keep, { head: last, etag: last === head ? etag : "", at: Date.now(), ...(put.length ? { sentAt: Date.now() } : {}), broken: broken.length ? broken : undefined, err: null });
    return { got: names.size, sent: put.length, both: log.length, from: who };
  }
  const mineKey = (a, k) => a.keys.includes(k) || (a.prefixes.some(p => k.startsWith(p)) && !a.not.includes(k));
  function keepCopy(a) {
    const json = {}, text = {}; for (const k of keysOf(a)) { const v = val(rawOf(k)); if (typeof v === "string") text[k] = v; else if (v !== undefined) json[k] = v; }
    const p = { format: "suite-backup", version: 1, suite: a.suite, suiteTitle: a.suiteTitle, app: a.file, label: a.label, saved: new Date().toISOString(), json, text }, L = LOCK();
    (L && L.enabled() ? L.seal(p) : Promise.resolve(p)).then(payload => fetch("/api/backup/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suite: a.suite, app: a.file, tag: "pre-restore", payload }) })).catch(() => {});
  }
  /* the newest backup of each app */
  function newest(tree) {
    const m = new Map(), d = {}; for (const f of tree) { const x = /^Backups\/([a-z0-9-]+)\/([^/]+)$/.exec(f.path), n = x && FILE.exec(x[2]); if (n && n[2] === x[1] && !n[4] && !ONCE.includes(n[2])) { const k = n[2] + "/" + n[3]; if (!d[k] || d[k] < n[1]) { d[k] = n[1]; m.set(k, f.sha); } } } return m;
  }

  /* ---------------------------------------------------------------- photos and structures: {id: sha} of those in the repository */
  function partsIn(tree) { const o = {}; for (const f of tree) { const m = /^Backups\/(photos|structures)\/\d{4}-\d{2}-\d{2}_\1_([a-z0-9]+)\.json$/.exec(f.path); if (m) o[m[2]] = f.sha; } return o; }
  const KITS = () => [["photos", "photo", window.SuitePhotos], ["structures", "structure", window.SuiteStructures]].filter(x => x[2]);
  function wantedParts(kind) {
    if (kind === "photos") return [...new Set(arr(obj(load("researchlog.v1")).entries).slice().sort((a, b) => (+obj(b).updated || 0) - (+obj(a).updated || 0)).flatMap(e => arr(obj(e).photos)))].filter(id => window.SuitePhotos.isId(id));
    const d = window.SuiteStructures.lib(); return [...new Set([...d.items.map(x => x.id), ...d.preps.map(x => x.sid)])].filter(window.SuiteStructures.isId);
  }
  async function takePart(s, sha, id, at1, KIT) {
    const d = await unseal(JSON.parse(await call("GET", at(s) + "/git/blobs/" + sha, null, { raw: true }))), p = obj(obj(d).json)[at1]; return p && p.id === id ? KIT.unpack([p], true) : 0;
  }
  const done1 = new Set(); let partsNow = null;                          /* those that are here and there; this page only */
  async function parts(s) {
    const rec = (await bases(s)).get(PARTS), have = obj(rec && rec.map), up = [], out = { up: 0, down: 0, left: 0 }, phone = !!window.SuitesAndroid, net = navigator.connection, dear = phone && net && (net.type === "cellular" || net.saveData);
    for (const [kind, one, KIT] of KITS()) {
      let n = 0;
      for (const id of wantedParts(kind)) {
        if (done1.has(id)) continue; const here = await KIT.has(id);
        if (here && have[id]) { done1.add(id); continue; }
        if (here) { up.push([kind, id, KIT]); continue; }
        if (!have[id]) continue; if ((dear && n >= 6) || (phone && document.hidden)) { out.left++; continue; }                       /* on a phone's data plan only the latest ones; the others when they are looked at */
        n++; try { out.down += await takePart(s, have[id], id, one, KIT) ? 1 : 0; } catch (e) { if (e.code && !["gone", "locked"].includes(e.code)) throw e; }                               /* one from before the passphrase was changed stays away */
        if (out.down && out.down % 4 === 0) tell("parts", out);
      }
    }
    const L = LOCK(); let head = s.sync.head, map = { ...have };
    while (up.length && head) {
      const batch = [], ids = []; let size = 0; while (up.length && size < COMMIT / 2) { const [kind, id, KIT] = up.shift(), f = await KIT.file(id); if (!f) continue; const text = JSON.stringify(L && L.enabled() ? await L.seal(f.payload) : f.payload, null, 1); size += text.length; batch.push({ path: "Backups/" + kind + "/" + f.name, text }); ids.push(id); }
      if (!batch.length) break; if (!out.up) await isOpen(s); const next = await commitOn(s, head, batch, "Sync: " + batch.length + (batch.length === 1 ? " file" : " files") + " (photos, structures)"); if (!next) break;      /* somebody was faster: with the next round */
      head = next; out.up += ids.length; for (let i = 0; i < ids.length; i++) map[ids[i]] = await blobSha(batch[i].text); await remember(state() || s, [{ path: PARTS, raw: {}, map }], { head, etag: "" });
    }
    if (out.down) tell("parts", out); return out;
  }
  /* one that is missing here, because somebody looks at it now */
  async function part(kind, id) {
    const s = state(); if (!s || !s.sync.on || !ready(s)) return false; const rec = (await bases(s)).get(PARTS), sha = obj(rec && rec.map)[id], k = KITS().find(x => x[0] === kind); if (!sha || !k) return false;
    try { return !!await takePart(s, sha, id, k[1], k[2]) || await k[2].has(id); } catch (e) { return false; }
  }

  /* ---------------------------------------------------------------- the whole thing */
  async function sync(now) {
    return alone(now, async () => {
      let s = state(); if (!s || s.hold || !s.sync.on || (!now && (!ready(s) || s.sync.err))) return null;
      try {
        let r = null; for (let i = 0; !(r = await once(state() || s)); i++) { if (i > 5) throw new Trouble("busy", "Your other devices are sending right now. It goes on in a minute."); await sleep(300 + 900 * Math.random()); }
        seen.sync = Date.now(); dirtyAt = 0; s = state(); if (!s) return null; if (s.err && !HARD.includes(s.err.code)) patch({ err: null });
        r.parts = await parts(s); return r;
      } catch (e) {
        if (e && e.code === "locked") { seen.sync = Date.now(); setSync({ err: { code: "locked", msg: e.message } }); tell("trouble", { code: "locked", msg: e.message }); if (now) throw e; return null; }
        return fail(e, now);
      }
    });
  }
  let dirtyAt = 0;
  /* a change here goes out by itself a little later, when it has been quiet */
  async function watch() {
    const s = state(); if (!s || !s.sync.on || s.hold || s.sync.err || !s.sync.head || document.hidden || Date.now() < quiet || !ready(s)) return;
    if (!changedHere(await bases(s))) { dirtyAt = 0; return; } if (!dirtyAt) { dirtyAt = Date.now(); return; }
    if (Date.now() - dirtyAt >= QUIET && Date.now() - (+s.sync.sentAt || 0) > PUSH_GAP) await sync(false);
  }
  function setOn(on) {
    const s = state(); if (!s) return null; const d = thisDevice();
    return patch({ ...(on ? { hold: false } : {}), sync: { ...s.sync, on, err: null, id: s.sync.id || uid(), name: s.sync.name || d.name } });
  }
  /* the passphrase of the other device, for what it encrypts: kept here from now on, like one that was set here */
  async function unlock(pass) {
    const s = state(), L = LOCK(); if (!s || !L) return false; const files = (await whole(s)).files.filter(f => /^Sync\/.+\/.+\.json$|^Backups\/(?!photos|structures)/.test(f.path)).sort((a, b) => (a.path < b.path ? 1 : -1));
    for (const f of files) { let d = null; try { d = JSON.parse(await call("GET", at(s) + "/git/blobs/" + f.sha, null, { raw: true })); } catch (e) { if (e.code) throw e; continue; } if (d && d.format === "suite-backup-sealed") { if (!await L.adopt(pass, d)) return false; setSync({ err: null }); return true; } }
    setSync({ err: null }); return true;
  }
  /* what both had changed */
  function noteBoth(L) {
    const now = Date.now(), old = arr(load(SLOG)), small = v => JSON.stringify(v ?? null).length < 2e4 ? v ?? null : "(too long to show)";
    try { localStorage.setItem(SLOG, JSON.stringify(L.slice(0, 60).map((x, i) => ({ n: now.toString(36) + i, at: now, key: x.key, path: x.path, title: x.title, field: x.field, kept: small(x.kept), lost: small(x.lost) })).concat(old).slice(0, 60))); } catch (e) { /* full */ }
  }
  function both() { return arr(load(SLOG)).filter(x => x && typeof x === "object" && Array.isArray(x.path)); }
  /* swap: the other version after all */
  function settle(n, swap) {
    const L = both(), x = L.find(y => y.n === n); if (!x) return false;
    if (swap) { const d = val(rawOf(x.key)); if (!d || typeof d !== "object" || !SD().put(d, x.path, x.lost ?? undefined)) return false; let o = d; for (const k of x.path.slice(0, -1)) { o = Array.isArray(o) ? o.find(y => y && ["id", "key"].some(f => "\u0001" + y[f] === k)) : o && o[k]; if (o && +o.updated) o.updated = Date.now(); } localStorage.setItem(x.key, JSON.stringify(d)); tell("sync", { keys: [x.key], from: "" }); }
    localStorage.setItem(SLOG, JSON.stringify(L.filter(y => y !== x))); return true;
  }
  const devices = async () => { const s = state(); if (!s || !s.sync.on) return []; const m = { [s.sync.id]: { name: s.sync.name, kind: thisDevice().kind, at: 0 }, ...obj(((await bases(s)).get(DEVS) || {}).map) }; m[s.sync.id] = { ...obj(m[s.sync.id]), name: s.sync.name }; return Object.entries(m).filter(([, d]) => d && typeof d === "object").map(([id, d]) => ({ id, name: S(d.name) || "Device", kind: S(d.kind), at: +d.at || 0, me: id === s.sync.id })).sort((a, b) => b.me - a.me || b.at - a.at); };
  const waitingHere = async () => { const s = state(); return !!s && s.sync.on && changedHere(await bases(s)); };

  /* a drawing that its own list no longer has was deleted by hand */
  const dropped = k => { const m = /^mech\.(?:scheme|svg)_(.+)$/.exec(k), ix = val(rawOf("mech.index")); return !!m && !!ix && typeof ix === "object" && !(m[1] in ix); };
  /* the table reader's memory: what it says about rows is put together, and the tables are read once more if both had read some */
  function ledger(b, m, t, remap) {
    if (SD().same(m, t)) return m; if (b !== undefined && SD().same(b, m)) return t; if (b !== undefined && SD().same(b, t)) return m;
    const x = SD().merge(b, m, t, { prefer: (+m.at || 0) >= (+t.at || 0) ? "mine" : "theirs" }), rows = {};
    for (const [k, r] of Object.entries(obj(x.rows))) if (r && typeof r === "object") rows[k] = remap[r.id] ? { ...r, id: remap[r.id] } : r; return { ...x, rows, files: {}, etag: "" };
  }
  const retie = (c, remap) => Array.isArray(c.ties) ? { ...c, ties: c.ties.map(t => { if (!t || typeof t.n !== "string") return t; const i = t.n.indexOf("|"), id = t.n.slice(i + 1); return TIES[t.n.slice(0, i)] && remap[id] ? { ...t, n: t.n.slice(0, i + 1) + remap[id] } : t; }) } : c;
  /* how many items a list, or the lists of a document, would lose */
  function shrink(a, b) { if (Array.isArray(a)) { const n = new Set(arr(b).map(x => x && x.id)); return a.filter(x => x && x.id && !n.has(x.id)).length; } return a && typeof a === "object" ? Object.keys(a).reduce((n, k) => n + (Array.isArray(a[k]) ? shrink(a[k], obj(b)[k]) : 0), 0) : 0; }
