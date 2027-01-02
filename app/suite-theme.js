/* suite-theme.js: shared by Main, every suite and every app in it.

   Every page loads this file at the top of <head>. It provides:

   1. SuiteTheme   - colour schemes. localStorage "suite.theme" = {mode, palette, v, own}
                     mode: "dark" | "light" | "system"; palette: a key of PALETTES, or "own": three colours of
                     your own, own = {look, c: [first, middle, last]}, from which ownPalette() makes the rest.
                     Palettes have a look, "neon" (saturated colours on near-black) or "classic" (the
                     softer colours of version 1); type and layout are the same in both.
                     It defines CSS custom properties named --t-*; the pages use them with their
                     original colours as fallbacks, so a page opened without this file still works.
   2. SuitePrivacy - online lookups: an offline switch, one switch per service, and a log of every
                     request kept on this device (localStorage "suite.privacy", "privacy.log").
                     The pages also carry a Content-Security-Policy that lets the browser refuse any
                     host not listed in SERVICES, whatever the code does.
   3. SuiteLock    - optional encryption of backup files with a passphrase (AES-GCM, PBKDF2-SHA256).
                     The key is kept as a non-extractable CryptoKey in IndexedDB; the passphrase
                     itself is never stored.
   4. SuiteStore   - no 5 MB limit: texts that outgrow localStorage go to IndexedDB, and nobody notices (lib/store.js,
                     which comes first, because everything else reads what is stored).

   Inside the computer app (SuitesDesktop) it adds what lib/desk.js has: the strip at the top, questions, drops and pastes.
   Inside the Android app (which provides window.SuitesAndroid) this file also sends the files the
   apps download to the phone's Download folder, copies text through the app and colours the
   system bars to match. */
/* ======================================================================== store.js: room for as much text as the device has room for
   Browsers give localStorage about 5 MB, on a phone with 200 GB free as well. The apps keep their text there, because it can be read
   at once and every open page hears about a change. This file keeps both, and takes the limit away:

   - Up to START characters nothing changes: everything is in localStorage.
   - Beyond that the largest texts move to IndexedDB ("suite-text"), which may use the free space of the device. A short note stays
     behind in localStorage under the same key, and pages go on using localStorage: getItem, setItem, removeItem, key, length and
     clear() answer as if the text were there, and the storage event brings the text, not the note.
   - What has moved is read into memory before the scripts of a page run (hold(), below). The page around the apps does this once;
     the frames inside it use the same memory.
   - IndexedDB answers later, so a change is first written down in the note: what is different from the text that was stored last. If the
     app is closed in that moment, the next start puts it together again.

   The note: MARK + {b: version in IndexedDB} or {b, n: version now, d: [from, how many go, what comes]}. s: 1 as long as b is the text
   that was in localStorage itself before, which other open windows still know.
   A version is a time and a few letters, so of two the later one is the larger string.

     SuiteStore.settled()       a promise: everything is written
     SuiteStore.wrote(fn)       fn(key, text or null, window) for every change made by a page or frame here
     SuiteStore.moved(key)      is this text in IndexedDB? Its storage events have suiteFrom: the window here that made the change, or null
     SuiteStore.lost            keys whose text the browser has thrown away (it can, when the device is full)
     SuiteStore.broken()        the texts are there, but could not be read: writing over them is refused */
(function () {
  "use strict";
  var W = window, D = document, MARK = "\u0001suite-text:", START = 2.5e6, REST = 1.25e6, LEAST = 4096, JOURNAL = 1e6, NAME = "suite-text";
  var isMark = function (s) { return typeof s === "string" && s.charCodeAt(0) === 1 && s.slice(0, MARK.length) === MARK; };
  var local = null; try { local = W.localStorage; } catch (e) { /* blocked: nothing to do here */ }
  if (!local) return;

  /* a page that was held is written once more into the same window: everything below is still there, only its listeners are gone */
  if (W.SuiteStore) { W.SuiteStore.listen(); return; }

  /* ---------------------------------------------------------------- the browser's own, before anything is changed */
  var P = W.Storage.prototype, own = { get: P.getItem, set: P.setItem, del: P.removeItem, key: P.key, clear: P.clear, len: Object.getOwnPropertyDescriptor(P, "length").get };
  var raw = function (k) { return own.get.call(local, k); };
  var root = null; try { for (var up = W; up.parent !== up;) { up = up.parent; if (up.SuiteStore) root = up.SuiteStore.root; } } catch (e) { /* framed elsewhere */ }
  var first = !root; if (first) root = make();

  /* ---------------------------------------------------------------- what every page and frame sees */
  var ours = function (s) { return s === local; };
  P.getItem = function (k) { return ours(this) && arguments.length ? root.read(String(k)) : own.get.apply(this, arguments); };
  P.setItem = function (k, v) {
    if (!ours(this) || arguments.length < 2) return own.set.apply(this, arguments);
    k = String(k); v = String(v); root.write(k, v, W, function () { own.set.call(local, k, v); });
  };
  P.removeItem = function (k) {
    if (!ours(this) || !arguments.length) return own.del.apply(this, arguments);
    k = String(k); root.drop(k, W, function () { own.del.call(local, k); });
  };
  P.clear = function () { if (!ours(this)) return own.clear.apply(this, arguments); root.clear(function () { own.clear.call(local); }); };
  P.key = function (i) { if (!ours(this)) return own.key.apply(this, arguments); var n = own.len.call(local); i = i >>> 0; if (i < n) return own.key.call(local, i); var L = root.fresh(); return i - n < L.length ? L[i - n] : null; };
  Object.defineProperty(P, "length", { configurable: true, enumerable: true, get: function () { var n = own.len.call(this); return ours(this) ? n + root.fresh().length : n; } });

  /* the browser tells other pages about the notes: they get the text instead, from tell() */
  function heard(e) {
    if (!e.isTrusted || (e.storageArea && e.storageArea !== local)) return;
    if (e.key === null) { if (first) root.forget(); return; }
    if (isMark(e.newValue) || isMark(e.oldValue)) { e.stopImmediatePropagation(); if (first) root.heard(e.key, e.oldValue); }
  }
  function listen() { W.removeEventListener("storage", heard, true); W.addEventListener("storage", heard, true); root.windows.add(W); }
  W.SuiteStore = { root: root, listen: listen, lost: root.lost, settled: root.settled, wrote: function (fn) { root.watchers.push(fn); }, moved: root.moved, broken: root.broken };
  listen();
  if (first) root.start();

  /* ---------------------------------------------------------------- one for each window: the texts that have moved */
  function make() {
    var big = new Map(), prev = new Map(), lost = [], windows = new Set(), watchers = [], ready = false, broken = false, full = false, last = 0, busy = 0, waiting = [];
    var me = Math.random().toString(36).slice(2, 6).padEnd(4, "0");
    /* big: the texts that have moved. v the text now and n its version; base the version that is in IndexedDB and bv its text (null: none yet); note: what
       localStorage says; s the version that was there itself. prev: longer texts still in localStorage, as they were read last: another window may move them */
    var next = function () { last = Math.max(Date.now(), last + 1); return last.toString(36).padStart(9, "0") + "." + me; };
    var seen = function (n) { var t = parseInt(String(n).split(".")[0], 36); if (t > last) last = t; };
    var noted = function (s) { try { var m = JSON.parse(s.slice(MARK.length)); if (m && typeof m.b === "string") { seen(m.n || m.b); return m; } } catch (e) { /* damaged */ } return { b: "" }; };

    /* ------------------------------------------------ IndexedDB. text: the texts, about: the version of each, so that it can be checked without reading a text */
    var dbp = null;
    function open() {
      return dbp = dbp || new Promise(function (ok, no) {
        if (!W.indexedDB) { no(new Error("This browser keeps no more than 5 MB")); return; }
        var r = W.indexedDB.open(NAME, 1); r.onupgradeneeded = function () { r.result.createObjectStore("text"); r.result.createObjectStore("about"); };
        r.onsuccess = function () { var d = r.result; d.onversionchange = function () { d.close(); dbp = null; }; d.onclose = function () { dbp = null; }; ok(d); };
        r.onerror = function () { no(r.error || new Error("The storage could not be opened")); };
      }).catch(function (e) { dbp = null; throw e; });
    }
    function run(mode, fn, safe) {
      var go = function (again) {
        return open().then(function (d) {
          return new Promise(function (ok, no) {
            var t, out = {}; try { t = safe ? d.transaction(["text", "about"], mode, { durability: "strict" }) : d.transaction(["text", "about"], mode); } catch (e) { dbp = null; no(e); return; }
            t.oncomplete = function () { ok(out); }; t.onabort = t.onerror = function () { no(t.error || new Error("Could not be stored")); };
            fn(t.objectStore("text"), t.objectStore("about"), out);
          });
        }).catch(function (e) { if (again && e && /InvalidState|closing/i.test(e.name + e.message)) return go(false); throw e; });
      };
      busy++; return go(true).finally(function () { busy--; Promise.resolve().then(rested); });
    }
    function rested() { if (busy) return; var L = waiting; waiting = []; L.forEach(function (f) { f(); }); }
    /* never over a later version, which another window may have written */
    var put = function (k, n, v, safe) {
      return run("readwrite", function (T, A, out) { A.get(k).onsuccess = function () { var a = this.result; if (a && a.n > n) { seen(a.n); return; } out.done = true; T.put(v, k); A.put({ n: n }, k); }; }, safe);
    };
    /* up to version n only: the same key may be in use again, and its new text on the way */
    var erase = function (k, n) { run("readwrite", function (T, A) { A.get(k).onsuccess = function () { if (this.result && this.result.n > n) return; T.delete(k); A.delete(k); }; }).catch(function () { /* it stays as a leftover that nothing points to */ }); };
    var take = function (keys) { return run("readonly", function (T, A, out) { keys.forEach(function (k) { A.get(k).onsuccess = function () { var a = this.result; if (a) T.get(k).onsuccess = function () { if (typeof this.result === "string") out[k] = { n: a.n, v: this.result }; }; }; }); }); };

    /* ------------------------------------------------ what changed between two texts: one place, which is what an edit is */
    function diff(a, b) {
      var n = Math.min(a.length, b.length), i = 0, j = 0, S = 4096;
      while (i + S <= n && a.slice(i, i + S) === b.slice(i, i + S)) i += S; while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++; n -= i;
      while (j + S <= n && a.slice(a.length - j - S, a.length - j) === b.slice(b.length - j - S, b.length - j)) j += S; while (j < n && a.charCodeAt(a.length - 1 - j) === b.charCodeAt(b.length - 1 - j)) j++;
      return [i, a.length - i - j, b.slice(i, b.length - j)];
    }
    var patch = function (a, d) { return a.slice(0, d[0]) + d[2] + a.slice(d[0] + d[1]); };

    /* ------------------------------------------------ the note in localStorage. false if there is no room for it: then it says something older, which is still true of what IndexedDB has */
    function note(k, r) {
      var d = r.n === r.base ? null : diff(r.bv, r.v); if (d && d[2].length > JOURNAL) return false;
      var m = { b: r.base }; if (r.s === r.base) m.s = 1; if (d) { m.n = r.n; m.d = d; } var s = MARK + JSON.stringify(m);
      try { own.set.call(local, k, s); r.note = s; return true; } catch (e) { return false; }
    }
    function store(k) {
      var r = big.get(k); if (!r || r.busy) return; r.busy = true; var n = r.n, v = r.v, fresh = r.base === null;
      put(k, n, v, fresh).then(function (o) {
        r.busy = false; full = false; if (big.get(k) !== r) { if (!big.has(k) && !isMark(raw(k))) erase(k, n); return; }
        if (!fresh) look(k, r); if (big.get(k) !== r) return;
        if (!o.done) { if (r.n === n) r.n = next(); store(k); return; }           /* a later one is there, and nobody told: what is on the screen here goes on top */
        if (r.base === null || r.base < n) { r.base = n; r.bv = v; }
        if (!note(k, r) && fresh) {
          r.base = null; if (r.n !== n) { store(k); return; }                       /* too much has changed since for a note: once more */
          r.busy = true; busy++; tidy().then(function () {                          /* no room even for the note: others move first */
            busy--; r.busy = false; if (big.get(k) === r) { if (r.n === n) { r.base = n; r.bv = v; if (!note(k, r)) { r.base = null; setTimeout(function () { if (big.get(k) === r) store(k); }, 1000); } } else store(k); }
            rested();
          }); return;
        }
        if (r.n !== n) store(k);
      }, function (e) { r.busy = false; trouble(e); setTimeout(function () { if (big.get(k) === r) store(k); }, 15000); });
    }
    function trouble(e) {
      if (!full) try { if (W.SuiteKit) W.SuiteKit.notice("There is no room left on this device"); } catch (x) { /* no page yet */ }
      full = true; console.warn("SuiteStore", e);
    }

    /* ------------------------------------------------ another window changed something: its note says what */
    function look(k, r) {
      var s = raw(k); if (!isMark(s) || s === r.note) return; var m = noted(s), n = m.n || m.b, old = r.v; r.note = s;
      if (n <= r.n) { if (m.b === r.n) { r.base = r.n; r.bv = r.v; } return; }
      var from = m.b === r.base ? r.bv : m.b === r.n ? r.v : recent(k, m.b); if (!m.d || from == null) { load(k); return; }
      if (m.b >= r.base) { r.base = m.b; r.bv = from; } var v = patch(from, m.d); was(k, r); r.v = v; r.n = n; tell(k, old, v);
    }
    /* the texts of the last few seconds: when two windows write at the same time, the note of one can start from any of them */
    var past = [], forget = null;
    function was(k, r) { past.push([k, r.n, r.v, Date.now()]); clearTimeout(forget); forget = setTimeout(function () { past = []; }, 4000); while (past.length > Math.max(1, Math.min(8, 2e7 / r.v.length)) || Date.now() - past[0][3] > 4000) past.shift(); }
    function recent(k, n) { for (var i = past.length - 1; i >= 0; i--) if (past[i][0] === k && past[i][1] === n) return past[i][2]; return null; }
    /* it moved a text that was read here before: nothing to wait for. was: what the browser says was there */
    function adopt(k, s, was) {
      var m = noted(s), old = was != null ? was : prev.has(k) ? prev.get(k) : null; prev.delete(k); if (!m.s || old === null) { load(k, old); return null; }
      var r = { v: m.d ? patch(old, m.d) : old, n: m.n || m.b, base: m.b, bv: old, s: m.b, note: s, busy: false }; big.set(k, r); if (r.v !== old) tell(k, old, r.v); return r;
    }
    var loading = new Set();
    function load(k, old) {
      if (loading.has(k)) return; loading.add(k); if (old != null) prev.set(k, old);
      take([k]).then(function (o) {
        loading.delete(k); var s = raw(k), r = big.get(k); if (!isMark(s)) return; var x = join(noted(s), o[k]); if (!x || (r && x.n <= r.n)) return;
        var before = r ? r.v : prev.has(k) ? prev.get(k) : null; prev.delete(k); x.note = s; big.set(k, x); if (before !== x.v) tell(k, before, x.v);
      }, function () { loading.delete(k); });
    }
    /* the note and what IndexedDB has, put together */
    function join(m, o) {
      if (!o) return null; seen(o.n); var r = { v: o.v, n: o.n, base: o.n, bv: o.v, note: null, busy: false };
      if (m.d && m.b === o.n) { r.v = patch(o.v, m.d); r.n = m.n; } return r;
    }

    /* ------------------------------------------------ every page and frame here, except the one that did it, hears of a change like from the browser */
    function tell(k, was, now, from) {
      setTimeout(function () {
        windows.forEach(function (w) {
          if (w === from) return; try { if (w.closed) { windows.delete(w); return; } var e = new w.StorageEvent("storage", { key: k, oldValue: was, newValue: now, url: location.href, storageArea: w.localStorage }); e.suiteFrom = from || null; w.dispatchEvent(e); } catch (e) { windows.delete(w); }
        });
      }, 0);
    }
    var watched = function (k, v, w) { for (var i = 0; i < watchers.length; i++) try { watchers[i](k, v, w); } catch (e) { /* the next one */ } };

    /* ------------------------------------------------ moving: the largest first, until localStorage is a quarter full. The text stays where it is until IndexedDB has it */
    var later = null, moving = null;
    function tidySoon() { clearTimeout(later); later = setTimeout(tidy, 400); }
    function sizes() { var L = [], all = 0; for (var i = 0, n = own.len.call(local); i < n; i++) { var k = own.key.call(local, i), v = k == null ? null : raw(k); if (v == null) continue; all += k.length + v.length; if (v.length >= LEAST && !isMark(v)) L.push([k, v.length]); } return { all: all, list: L.sort(function (a, b) { return b[1] - a[1]; }) }; }
    function tidy() {
      if (moving) return moving; if (!ready || broken || full || sizes().all <= START) return Promise.resolve();
      var work = function () {
        var s = sizes(), all = s.all, p = Promise.resolve(); if (all <= START) return p;
        s.list.forEach(function (x) { if (all <= REST) return; all -= x[1]; p = p.then(function () { return move(x[0]); }); }); return p;
      };
      keep(); var L = W.navigator.locks;
      return moving = Promise.resolve(L ? L.request(NAME, work) : work()).catch(function (e) { full = true; console.warn("SuiteStore", e); setTimeout(function () { full = false; tidy(); }, 60000); }).then(function () { moving = null; });
    }
    function move(k) {
      var v = raw(k), n = next(); if (v === null || isMark(v) || big.has(k)) return;
      return put(k, n, v, true).then(function (o) {
        if (big.has(k) || raw(k) !== v) return;                                  /* changed meanwhile: it goes with the next round */
        if (!o.done) { n = next(); return move(k); }
        var r = { v: v, n: n, base: n, bv: v, s: n, note: null, busy: false }; if (note(k, r)) { prev.delete(k); big.set(k, r); }
      });
    }
    /* the browser is asked not to throw anything away when the device runs out of space */
    var kept = false; function keep() { if (kept) return; kept = true; try { W.navigator.storage.persist().catch(function () { /* it does not say */ }); } catch (e) { /* an old one */ } }

    var blocked = function () { return new W.DOMException("The stored text could not be read", "InvalidStateError"); };
    var api = {
      windows: windows, watchers: watchers, lost: lost,
      read: function (k) {
        var s = raw(k), r = big.get(k);
        if (!r) {
          if (!isMark(s)) { if (s !== null && s.length >= LEAST) prev.set(k, s); else prev.delete(k); return s; }
          if (!ready || broken || lost.indexOf(k) >= 0) return null; r = adopt(k, s); return r ? r.v : prev.has(k) ? prev.get(k) : null;
        }
        if (r.base === null) return r.v; if (s === r.note) return r.v; if (isMark(s)) { look(k, r); return r.v; }
        big.delete(k); return s;                                                 /* another window took it away, or put something short there */
      },
      write: function (k, v, w, plain) {
        var before = api.read(k), r = big.get(k);
        if (!r) {
          var note1 = isMark(raw(k)) && lost.indexOf(k) < 0; if (note1 && !prev.has(k)) throw blocked();              /* there is a text, but it is not known: nothing may be written over it */
          if (!note1) try { plain(); if (v.length >= LEAST) { prev.set(k, v); tidySoon(); } watched(k, v, w); return; }
          catch (e) { if (!e || !/quota/i.test(e.name) || !W.indexedDB || full || broken) throw e; }
          keep(); prev.delete(k); big.set(k, { v: v, n: next(), base: null, bv: null, note: null, busy: false }); store(k); watched(k, v, w); tell(k, before, v, w); return;
        }
        if (r.v === v) return; var n = r.n; was(k, r); r.v = v; r.n = next(); var safe = r.base !== null && note(k, r);
        if (full && !safe) { r.v = before; r.n = n; throw new W.DOMException("There is no room left on this device", "QuotaExceededError"); }      /* a small change still fits in the note */
        store(k); watched(k, v, w); tell(k, before, v, w);
      },
      drop: function (k, w, plain) {
        api.read(k); var r = big.get(k); if (!r) { plain(); watched(k, null, w); var i = lost.indexOf(k); if (i >= 0) lost.splice(i, 1); return; }
        big.delete(k); own.del.call(local, k); erase(k, r.n); watched(k, null, w); tell(k, r.v, null, w);
      },
      clear: function (plain) { var some = big.size || lost.length || dbp; past = []; api.forget(); lost.length = 0; plain(); if (some) run("readwrite", function (T, A) { T.clear(); A.clear(); }).catch(function () { /* nothing points to it any more */ }); },
      forget: function () { big.clear(); prev.clear(); },
      broken: function () { return broken; },
      moved: function (k) { return big.has(k); },
      /* new ones that localStorage does not list yet */
      fresh: function () { var L = []; big.forEach(function (r, k) { if (r.base === null && raw(k) === null) L.push(k); }); return L; },
      heard: function (k, was) {
        var s = raw(k), r = big.get(k); if (isMark(s)) { if (r) look(k, r); else if (ready && !broken) adopt(k, s, isMark(was) ? null : was); return; }
        if (r && r.base === null) return; big.delete(k); tell(k, r ? r.v : null, s);
      },
      settled: function () { return busy ? new Promise(function (ok) { waiting.push(ok); }).then(function () { return api.settled(); }) : Promise.resolve(); },
      start: start
    };

    /* ------------------------------------------------ the start of a page */
    function start() {
      var keys = []; for (var i = 0, n = own.len.call(local); i < n; i++) { var k = own.key.call(local, i); if (k != null && isMark(raw(k))) keys.push(k); }
      if (!keys.length) { ready = true; setTimeout(tidy, 3000); return; }
      var release = hold(), tries = 0, give = function (e) { ready = broken = true; clearTimeout(limit); console.warn("SuiteStore", e); if (release) release(); }, limit = setTimeout(give, 20000, "no answer");
      (function go() {
        take(keys).then(function (o) {
          if (broken) return; clearTimeout(limit);
          keys.forEach(function (k) { var s = raw(k); if (!isMark(s)) return; var r = join(noted(s), o[k]); if (!r) { lost.push(k); return; } r.note = s; big.set(k, r); if (!release) tell(k, null, r.v); });
          ready = true; keep(); big.forEach(function (r, k) { if (r.n !== r.base) store(k); }); setTimeout(tidy, 3000); if (release) release();
        }, function (e) { if (broken) return; if (++tries < 6) setTimeout(go, 150 * tries); else give(e); });
      })();
    }
    return api;
  }

  /* ---------------------------------------------------------------- the page waits
     Its scripts read what is stored as soon as they run. So the rest of the page is taken as mere text (<plaintext> has no end), and once
     everything is in memory it is written again from the top, this time as a page. That costs a few hundredths of a second, and only where
     something has moved. */
  function hold() {
    var me = D.currentScript; if (!me || D.readyState !== "loading") return null;          /* too late to wait: writing over what is not known is refused until it is there */
    var h = D.documentElement, open = "<!doctype html><html" + [].map.call(h.attributes, function (a) { return " " + a.name + '="' + a.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"'; }).join("") + "><head>";
    for (var x = D.head.firstChild; x; x = x.nextSibling) { open += x.nodeType === 1 ? x.outerHTML : x.nodeType === 3 ? x.data : ""; if (x === me) break; }
    var light = false; try { var t = JSON.parse(raw("suite.theme") || "{}"); light = t.mode === "light" || (t.mode === "system" && !W.matchMedia("(prefers-color-scheme:dark)").matches); } catch (e) { /* dark */ }
    h.style.cssText = "background:" + (light ? "#F4F3F7" : "#000") + ";color-scheme:" + (light ? "light" : "dark");
    W.SuiteStore.holding = true; D.write('<plaintext id="suiteHold" hidden>');
    var done = false, parsed = false, finish = function () {
      if (!done || !parsed) return; var rest = D.getElementById("suiteHold"); rest = rest ? rest.textContent : ""; W.SuiteStore.holding = false;
      D.open(); D.write(open + rest); D.close();
    };
    D.addEventListener("DOMContentLoaded", function () { parsed = true; finish(); });
    setTimeout(function () { if (W.SuiteStore.holding && parsed) D.body.insertAdjacentHTML("afterbegin", '<p style="font:16px system-ui,sans-serif;color:#888;text-align:center;margin:40vh 20px 0">Opening your data</p>'); }, 1500);
    return function () { done = true; finish(); };
  }
})();

(function () {
  "use strict";
  var W = window, D = document;
  if (W.SuiteStore && W.SuiteStore.holding) return;      /* this page is written once more in a moment (store.js) */
  var droid = W.SuitesAndroid || null;
  var desk = null; try { desk = W.SuitesDesktop || (W.top !== W && W.top.SuitesDesktop) || null; } catch (e) { /* framed elsewhere */ }
  /* app: one of the installed apps, with its own backup folder, and not a page in a browser. here: what to call the device */
  W.SuiteHost = { app: !!(droid || desk), phone: !!droid, desk: !!desk, here: droid ? "phone" : desk ? "computer" : "device" };
  var LS = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* blocked */ } },
    json: function (k, fb) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? fb : v; } catch (e) { return fb; } }
  };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  function listeners() {
    var l = [];
    return { add: function (f) { l.push(f); }, fire: function (v) { for (var i = 0; i < l.length; i++) { try { l[i](v); } catch (e) { /* keep going */ } } } };
  }

  /* ======================================================================== 1. THEME */
  var KEY = "suite.theme";
  var DEF = { mode: "dark", palette: "orchid" };

  /* surfaces, text and status colours. classic: version 1; neon: black glass, or white, with lit edges */
  var NEUTRAL = {
    classic: {
      dark: {
        bg: "#000000", surface: "#131316", raised: "#1D1D22", raised2: "#26262C", field: "#0F0F12",
        line: "#2E2E35", faint: "#28282E", edge: "#3B3B43", ink: "#F4F4F6", muted: "#B0B0B9", dim: "#92929B",
        knob: "#F2F2F4", fab: "#17171C", "on-grad": "#17161C", "on-accent": "#14161B",
        pinbg: "#2A2413", "danger-soft": "#3A1A1A", "info-bg": "#12141B", "info-line": "#232838", track: "#2A2A31",
        danger: "#EF5A50", red: "#F28B82", gold: "#E6C170", orange: "#F0A97C", green: "#7DCB9C", violet: "#C3A6F0", pink: "#EE93AF",
        teal: "#8CC3CC", sky: "#A6CCF5", blue: "#9DB2FF",
        backdrop: "rgba(0,0,0,.6)", shadow: "rgba(0,0,0,.45)", glass: "rgba(19,19,22,.9)",
        "mol-cartoon": "#4A4A55", "mol-ctx": "#8A8A94", "mol-h": "#E8E8EC", viewer: "#000000"
      },
      light: {
        bg: "#F4F3F7", surface: "#FFFFFF", raised: "#FFFFFF", raised2: "#EAE8EF", field: "#F0EEF4",
        line: "#DCD8E3", faint: "#E7E4EC", edge: "#C5C0CE", ink: "#1D1B22", muted: "#5D5967", dim: "#706C7A",
        knob: "#FFFFFF", fab: "#FFFFFF", "on-grad": "#1D1B22", "on-accent": "#FFFFFF",
        pinbg: "#FBF1D6", "danger-soft": "#FCE4E2", "info-bg": "#EDF1FA", "info-line": "#D3DBEE", track: "#E2DFE8",
        danger: "#C42F26", red: "#B42318", gold: "#8A6300", orange: "#A34A0C", green: "#1E7A47", violet: "#6942B4", pink: "#AD3466",
        teal: "#22707B", sky: "#2A68A6", blue: "#3553C6",
        backdrop: "rgba(25,22,32,.38)", shadow: "rgba(25,22,32,.16)", glass: "rgba(255,255,255,.92)",
        "mol-cartoon": "#A7A3B3", "mol-ctx": "#6A6676", "mol-h": "#CFCBD8", viewer: "#FFFFFF"
      }
    },
    neon: {
      dark: {
        bg: "#000000", surface: "#0B0B0D", raised: "#0A0A0C", raised2: "#18181C", field: "#070708",
        line: "#26262B", faint: "#1D1D21", edge: "#3C3C44", ink: "#F7F8FC", muted: "#B7B9C4", dim: "#94969F",
        knob: "#FFFFFF", fab: "#0B0B0D", "on-grad": "#000000", "on-accent": "#000000",
        pinbg: "#1A1707", "danger-soft": "#2A0B13", "info-bg": "#0B0B0D", "info-line": "#2A2A30", track: "#1F1F24",
        danger: "#FF4D6D", red: "#FF6B81", gold: "#FFD23D", orange: "#FF9A4D", green: "#3DFFA8", violet: "#B98CFF", pink: "#FF6FCF",
        teal: "#3DE8D6", sky: "#5CCBFF", blue: "#7C9CFF",
        backdrop: "rgba(0,0,0,.72)", shadow: "rgba(0,0,0,.6)", glass: "rgba(8,8,10,.72)",
        "mol-cartoon": "#4C4C58", "mol-ctx": "#8C8C98", "mol-h": "#ECECF2", viewer: "#000000", navbg: "rgba(5,5,6,.9)"
      },
      light: {
        bg: "#F3F5FB", surface: "#FFFFFF", raised: "#FFFFFF", raised2: "#E9EDF8", field: "#EEF1F9",
        line: "#DCE1F0", faint: "#E6EAF5", edge: "#C3CAE0", ink: "#0D1124", muted: "#48506F", dim: "#5F6786",
        knob: "#FFFFFF", fab: "#FFFFFF", "on-grad": "#FFFFFF", "on-accent": "#FFFFFF",
        pinbg: "#FFF6D6", "danger-soft": "#FFE3E8", "info-bg": "#EEF3FF", "info-line": "#D2DCF5", track: "#E2E6F2",
        danger: "#D0123F", red: "#B01538", gold: "#8A6400", orange: "#A84600", green: "#08704B", violet: "#6B33D6", pink: "#B8217F",
        teal: "#086A63", sky: "#0B65B0", blue: "#3046C8",
        backdrop: "rgba(13,17,36,.38)", shadow: "rgba(30,40,90,.14)", glass: "rgba(255,255,255,.86)",
        "mol-cartoon": "#A9B0C9", "mol-ctx": "#5C6585", "mol-h": "#CBD1E3", viewer: "#FFFFFF", navbg: "rgba(255,255,255,.94)"
      }
    }
  };

  /* accent colours. grad1-3: the gradient behind selected buttons (text on it uses on-grad);
     accent and accent2: links and highlighted text, with good contrast on the page;
     head to headbar: the band at the top of each page and the browser's theme colour;
     glow: the light around active things in the neon look (rgb triplet, used with alpha) */
  var PALETTES = {
    /* neon palettes are named after things that glow, in the lab and in the sky */
    cherenkov: { name: "Cherenkov", look: "neon", note: "reactor blue",
      dark: { grad1: "#2EF2FF", grad2: "#5B7CFF", grad3: "#B44DFF", accent: "#4FE8FF", accent2: "#A98BFF", focus: "#4FE8FF", glow: "46,242,255", glow2: "180,77,255",
              "accent-soft": "#0A1D20", "fab-ink": "#4FE8FF", head: "#000000", head2: "#000000", head3: "#000000", headbar: "#0A0A0C", headicon: "#0A0A0C" },
      light: { grad1: "#00A9D6", grad2: "#3D5BFF", grad3: "#9B2DF0", accent: "#0070B8", accent2: "#5B2DD6", focus: "#0090D0", glow: "0,169,214", glow2: "155,45,240",
               "accent-soft": "#DDF3FB", "fab-ink": "#0070B8", head: "#F3F5FB", head2: "#F3F5FB", head3: "#F3F5FB", headbar: "#E8EEFA", headicon: "#0E0E11" } },
    rhodamine: { name: "Rhodamine", look: "neon", note: "magenta to orange",
      dark: { grad1: "#FF4FD8", grad2: "#FF5C8A", grad3: "#FFA24D", accent: "#FF7AD9", accent2: "#FFB36B", focus: "#FF7AD9", glow: "255,79,216", glow2: "255,162,77",
              "accent-soft": "#2C0C24", "fab-ink": "#FF7AD9", head: "#000000", head2: "#000000", head3: "#000000", headbar: "#0A0A0C", headicon: "#0A0A0C" },
      light: { grad1: "#E0249E", grad2: "#F0365F", grad3: "#F07A14", accent: "#B0137C", accent2: "#B24E00", focus: "#D01E8E", glow: "224,36,158", glow2: "240,122,20",
               "accent-soft": "#FCE2F3", "fab-ink": "#B0137C", head: "#F3F5FB", head2: "#F3F5FB", head3: "#F3F5FB", headbar: "#F8E8F2", headicon: "#0E0E11" } },
    fluorescein: { name: "Fluorescein", look: "neon", note: "green under UV",
      dark: { grad1: "#D4FF3D", grad2: "#4DFFA0", grad3: "#2EE6D6", accent: "#6CFFA8", accent2: "#D4FF5C", focus: "#6CFFA8", glow: "77,255,160", glow2: "212,255,61",
              "accent-soft": "#0B261A", "fab-ink": "#6CFFA8", head: "#000000", head2: "#000000", head3: "#000000", headbar: "#0A0A0C", headicon: "#0A0A0C" },
      light: { grad1: "#7DB800", grad2: "#00A862", grad3: "#00968A", accent: "#007A47", accent2: "#557A00", focus: "#00A862", glow: "0,168,98", glow2: "125,184,0",
               "accent-soft": "#DDF6E8", "fab-ink": "#007A47", head: "#F3F5FB", head2: "#F3F5FB", head3: "#F3F5FB", headbar: "#E6F4EC", headicon: "#0E0E11" } },
    cy5: { name: "Cy5", look: "neon", note: "far red",
      dark: { grad1: "#FF3D6E", grad2: "#E04DFF", grad3: "#7A5CFF", accent: "#FF6B93", accent2: "#C98BFF", focus: "#FF6B93", glow: "255,61,110", glow2: "122,92,255",
              "accent-soft": "#2A0C16", "fab-ink": "#FF6B93", head: "#000000", head2: "#000000", head3: "#000000", headbar: "#0A0A0C", headicon: "#0A0A0C" },
      light: { grad1: "#E0154A", grad2: "#B91FD6", grad3: "#5B36E8", accent: "#B80D3E", accent2: "#7A1FC2", focus: "#D0154A", glow: "224,21,74", glow2: "91,54,232",
               "accent-soft": "#FCE1E8", "fab-ink": "#B80D3E", head: "#F3F5FB", head2: "#F3F5FB", head3: "#F3F5FB", headbar: "#F8E6EC", headicon: "#0E0E11" } },
    dapi: { name: "DAPI", look: "neon", note: "violet blue",
      dark: { grad1: "#8F6BFF", grad2: "#4D8BFF", grad3: "#3DD6FF", accent: "#9DA8FF", accent2: "#5CE1FF", focus: "#9DA8FF", glow: "120,110,255", glow2: "61,214,255",
              "accent-soft": "#16161F", "fab-ink": "#9DA8FF", head: "#000000", head2: "#000000", head3: "#000000", headbar: "#0A0A0C", headicon: "#0A0A0C" },
      light: { grad1: "#6A3DF0", grad2: "#2E68F0", grad3: "#0097C4", accent: "#4A2FC9", accent2: "#00739A", focus: "#5A3DE0", glow: "106,61,240", glow2: "0,151,196",
               "accent-soft": "#E7E4FC", "fab-ink": "#4A2FC9", head: "#F3F5FB", head2: "#F3F5FB", head3: "#F3F5FB", headbar: "#ECEAFA", headicon: "#0E0E11" } },
    aurora: { name: "Aurora", look: "neon", note: "green and red of the polar lights",
      dark: { grad1: "#3DFFA0", grad2: "#F2D25A", grad3: "#FF3D5E", accent: "#5CFFB0", accent2: "#FF7584", focus: "#5CFFB0", glow: "61,255,160", glow2: "255,61,94",
              "accent-soft": "#0A2619", "fab-ink": "#5CFFB0", head: "#000000", head2: "#000000", head3: "#000000", headbar: "#0A0A0C", headicon: "#0A0A0C" },
      light: { grad1: "#00B86E", grad2: "#D99A12", grad3: "#E0244A", accent: "#00784A", accent2: "#B51C38", focus: "#00A866", glow: "0,184,110", glow2: "224,36,74",
               "accent-soft": "#DDF6EA", "fab-ink": "#00784A", head: "#F3F5FB", head2: "#F3F5FB", head3: "#F3F5FB", headbar: "#EAF3EE", headicon: "#0E0E11" } },
    /* the version 1 palettes */
    orchid: { name: "Orchid", look: "classic",
      dark:  { grad1: "#F0A8DC", grad2: "#C9B6EF", grad3: "#A6CCF5", accent: "#EBA8E4", accent2: "#A7CBF4", focus: "#9C8BC0", glow: "235,168,228", glow2: "167,203,244",
               "accent-soft": "#35263A", "fab-ink": "#D9B9EE", head: "#5A4360", head2: "#352C3F", head3: "#15121A", headbar: "#2A2432", headicon: "#241E2B" },
      light: { grad1: "#EE9AD5", grad2: "#BEA5EE", grad3: "#94BFF2", accent: "#A23A98", accent2: "#2F6CAE", focus: "#8E6BB8", glow: "162,58,152", glow2: "47,108,174",
               "accent-soft": "#F6E2F2", "fab-ink": "#A23A98", head: "#E7D5EE", head2: "#EFE5F3", head3: "#F3EEF6", headbar: "#EADCF0", headicon: "#241E2B" } },
    ocean: { name: "Ocean", look: "classic",
      dark:  { grad1: "#8EE3D8", grad2: "#8FC9F4", grad3: "#A7B5F7", accent: "#8CCBF2", accent2: "#8EE3D8", focus: "#6E9CC2", glow: "140,203,242", glow2: "142,227,216",
               "accent-soft": "#18303F", "fab-ink": "#A9D7F6", head: "#24475F", head2: "#1A3142", head3: "#0C151C", headbar: "#1D2E3B", headicon: "#182630" },
      light: { grad1: "#7FDCCF", grad2: "#86C1F0", grad3: "#9FAEF5", accent: "#1D6FA6", accent2: "#0E726D", focus: "#4C86B8", glow: "29,111,166", glow2: "14,114,109",
               "accent-soft": "#DFEDF8", "fab-ink": "#1D6FA6", head: "#D3E6F2", head2: "#E3EFF6", head3: "#EDF3F8", headbar: "#D9E9F3", headicon: "#182630" } },
    forest: { name: "Forest", look: "classic",
      dark:  { grad1: "#C4E59A", grad2: "#92D7AE", grad3: "#7FC8C8", accent: "#9FDBB0", accent2: "#C4E59A", focus: "#7DAA8C", glow: "159,219,176", glow2: "196,229,154",
               "accent-soft": "#1B3326", "fab-ink": "#B8E6C6", head: "#2C4D3C", head2: "#1F362B", head3: "#0E1913", headbar: "#213229", headicon: "#1A2820" },
      light: { grad1: "#B7DE86", grad2: "#83D0A2", grad3: "#6FC0C0", accent: "#2C7A4D", accent2: "#4D6E12", focus: "#4E946A", glow: "44,122,77", glow2: "77,110,18",
               "accent-soft": "#E0F1E6", "fab-ink": "#2C7A4D", head: "#D6EADC", head2: "#E4F1E8", head3: "#EDF5EF", headbar: "#DCEDE1", headicon: "#1A2820" } },
    ember: { name: "Ember", look: "classic",
      dark:  { grad1: "#FAD08A", grad2: "#F6A88C", grad3: "#EE91AE", accent: "#F6B48C", accent2: "#FAD08A", focus: "#C08D6B", glow: "246,180,140", glow2: "250,208,138",
               "accent-soft": "#3B2419", "fab-ink": "#F8CCA8", head: "#5B3727", head2: "#3C261C", head3: "#19100C", headbar: "#33241D", headicon: "#2B1E18" },
      light: { grad1: "#F9C576", grad2: "#F59A7E", grad3: "#EC84A3", accent: "#AF4E1C", accent2: "#8F5D00", focus: "#C0703F", glow: "175,78,28", glow2: "143,93,0",
               "accent-soft": "#FBE6DA", "fab-ink": "#AF4E1C", head: "#F4DFD3", head2: "#F7E9E1", head3: "#F8F0EB", headbar: "#F3E2D8", headicon: "#2B1E18" } },
    graphite: { name: "Graphite", look: "classic",
      dark:  { grad1: "#E6E7EC", grad2: "#C9CCD5", grad3: "#AEB4C1", accent: "#C5CAD6", accent2: "#A9BCD8", focus: "#8C92A0", glow: "197,202,214", glow2: "169,188,216",
               "accent-soft": "#2A2C33", "fab-ink": "#D8DBE3", head: "#3A3C44", head2: "#26272D", head3: "#111215", headbar: "#26272C", headicon: "#1F2024" },
      light: { grad1: "#DDDFE5", grad2: "#C3C7D0", grad3: "#A9AFBC", accent: "#3F4655", accent2: "#3B5A88", focus: "#6B7280", glow: "63,70,85", glow2: "59,90,136",
               "accent-soft": "#E6E7EC", "fab-ink": "#3F4655", head: "#E1E2E7", head2: "#EAEBEE", head3: "#F0F0F3", headbar: "#E4E5E9", headicon: "#1F2024" } }
  };
  /* ---- three colours of your own. Hue and strength stay as chosen; how light a colour is gives way where it must, so that text
     on it and links in it can be read in both modes. OKLCH, because in it a step of lightness looks the same in every hue */
  var HEX = /^#[0-9a-f]{6}$/i, OWN0 = { look: "classic", c: ["#FFB3D1", "#C9A7FF", "#8FD3FF"] };
  var rgbOf = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }); };
  var linear = function (v) { return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }, gamma = function (v) { return v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055; };
  function toLch(h) {
    var c = rgbOf(h).map(linear), l = Math.cbrt(.4122214708 * c[0] + .5363325363 * c[1] + .0514459929 * c[2]), m = Math.cbrt(.2119034982 * c[0] + .6806995451 * c[1] + .1073969566 * c[2]), s = Math.cbrt(.0883024619 * c[0] + .2817188376 * c[1] + .6299787005 * c[2]);
    var a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, b = .0259040371 * l + .7827717662 * m - .808675766 * s; return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.sqrt(a * a + b * b), Math.atan2(b, a)];
  }
  function fromLch(L, C, h) {
    for (;; C -= .004) {
      var a = Math.max(0, C) * Math.cos(h), b = Math.max(0, C) * Math.sin(h), l = Math.pow(L + .3963377774 * a + .2158037573 * b, 3), m = Math.pow(L - .1055613458 * a - .0638541728 * b, 3), s = Math.pow(L - .0894841775 * a - 1.291485548 * b, 3);
      var c = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
      /* a hue that a screen cannot show this light gives up strength, never hue */
      if (C <= 0 || c.every(function (v) { return v > -.0005 && v < 1.0005; })) return "#" + c.map(function (v) { return ("0" + Math.round(255 * gamma(Math.min(1, Math.max(0, v)))).toString(16)).slice(-2); }).join("").toUpperCase();
    }
  }
  var lumOf = function (h) { var c = rgbOf(h).map(linear); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  function contrast(a, b) { var x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  /* the nearest lightness, up or down, at which a colour stands out enough from another */
  function until(h, on, need, way) { var q = toLch(h), L = q[0], c = h.toUpperCase(); while (contrast(c, on) < need && (way > 0 ? L < .99 : L > .02)) { L += way * .01; c = fromLch(L, q[1], q[2]); } return c; }
  function ownOf(o) { return o && typeof o === "object" && /^(neon|classic)$/.test(o.look) && Array.isArray(o.c) && o.c.length === 3 && o.c.every(function (x) { return typeof x === "string" && HEX.test(x); }) ? { look: o.look, c: o.c.map(function (x) { return x.toUpperCase(); }) } : null; }
  var madeKey = "", made = null;
  function ownPalette(o) {
    o = ownOf(o) || OWN0; var key = o.look + o.c; if (key === madeKey) return made; var neon = o.look === "neon", N = NEUTRAL[o.look], out = { name: "Yours", look: o.look };
    ["dark", "light"].forEach(function (m) {
      var d = m === "dark", n = N[m], g = o.c.map(function (c) { return d ? until(c, n["on-grad"], neon ? 5 : 7, 1) : neon ? until(c, n.bg, 2.3, -1) : until(c, n["on-grad"], 6.5, 1); }), panes = d ? n.raised2 : n.bg;
      var link = function (c) { return until(c, panes, d ? 6.5 : 5, d ? 1 : -1); }, a = link(o.c[0]), a2 = link(o.c[2]), rgb = function (h) { return rgbOf(h).map(function (v) { return Math.round(v * 255); }).join(","); }, on = function (w) { return mix(n.bg, g[0], w); };
      out[m] = { grad1: g[0], grad2: g[1], grad3: g[2], accent: a, accent2: a2, focus: mix(a, n.dim, .3), glow: rgb(d ? g[0] : a), glow2: rgb(d ? g[2] : a2), "accent-soft": mix(n.bg, a, d ? .17 : .12), "fab-ink": a,
        head: neon ? n.bg : on(d ? .36 : .22), head2: neon ? n.bg : on(d ? .2 : .13), head3: neon ? n.bg : on(d ? .07 : .06), headbar: neon ? (d ? "#0A0A0C" : on(.1)) : on(d ? .16 : .15), headicon: neon ? (d ? "#0A0A0C" : "#0E0E11") : mix(NEUTRAL.classic.dark.surface, a, .08) };
    });
    madeKey = key; return made = out;
  }
  var palOf = function (t) { return t.palette === "own" ? ownPalette(t.own) : PALETTES[t.palette] || PALETTES[DEF.palette]; };

  var mq = W.matchMedia ? W.matchMedia("(prefers-color-scheme: light)") : null;
  function read() {
    var v = LS.json(KEY, null);
    if (v && typeof v === "object") {
      var own = ownOf(v.own), pal = (v.palette === "own" && own) || Object.prototype.hasOwnProperty.call(PALETTES, v.palette) ? v.palette : DEF.palette, r = { mode: /^(dark|light|system)$/.test(v.mode) ? v.mode : DEF.mode, palette: pal };
      if (own) r.own = own; return r;
    }
    return { mode: DEF.mode, palette: DEF.palette };
  }
  function resolve(t) { return t.mode === "system" ? (mq && mq.matches ? "light" : "dark") : t.mode; }
  function lookOf(t) { return palOf(t).look; }
  function tokens(t) {
    var m = resolve(t), p = palOf(t), look = p.look, out = {}, k;
    for (k in NEUTRAL[look][m]) out[k] = NEUTRAL[look][m][k];
    for (k in p[m]) out[k] = p[m][k];
    return out;
  }
  /* one type family for every look and palette: IBM Plex Sans for text and numbers, IBM Plex Mono for code */
  var FONTS = "@font-face{font-family:'IBM Plex Sans';font-weight:400;font-display:swap;src:url(fonts/plex-sans-latin-400.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:400;font-display:swap;src:url(fonts/plex-sans-latin-ext-400.woff2) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:400;font-display:swap;src:url(fonts/plex-sans-greek-400.woff2) format('woff2');unicode-range:U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:500;font-display:swap;src:url(fonts/plex-sans-latin-500.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:500;font-display:swap;src:url(fonts/plex-sans-latin-ext-500.woff2) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:500;font-display:swap;src:url(fonts/plex-sans-greek-500.woff2) format('woff2');unicode-range:U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:600;font-display:swap;src:url(fonts/plex-sans-latin-600.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:600;font-display:swap;src:url(fonts/plex-sans-latin-ext-600.woff2) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}" +
    "@font-face{font-family:'IBM Plex Sans';font-weight:600;font-display:swap;src:url(fonts/plex-sans-greek-600.woff2) format('woff2');unicode-range:U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF}" +
    "@font-face{font-family:'IBM Plex Mono';font-weight:400;font-display:swap;src:url(fonts/plex-mono-latin-400.woff2) format('woff2')}" +
    "@font-face{font-family:'IBM Plex Mono';font-weight:500;font-display:swap;src:url(fonts/plex-mono-latin-500.woff2) format('woff2')}";
  function css(t) {
    var tk = tokens(t), parts = [], k;
    for (k in tk) {
      if (k === "glow" || k === "glow2") parts.push("--t-" + k + "-rgb:" + tk[k]);
      else parts.push("--t-" + k + ":" + tk[k]);
    }
    var pic = function (d, col, w) { return "url(\"data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='" + col + "' stroke-width='" + w + "' stroke-linecap='round' stroke-linejoin='round'>" + d + "</svg>").replace(/'/g, "%27") + "\")"; };
    parts.push("--g-floor:" + edges(tk, resolve(t)).bottom);
    parts.push("--g-land:" + land(tk, resolve(t), lookOf(t) === "neon"));
    parts.push("--g-mark:" + MARK);
    parts.push("--g-lens:" + pic("<circle cx='11' cy='11' r='6.5'/><path d='M20 20l-4.3-4.3'/>", tk.muted, 2));
    parts.push("--g-caret:" + pic("<path d='M6 9.5l6 6 6-6'/>", tk.muted, 2.2));
    parts.push("--g-tick:" + pic("<path d='M5 12.5l4.6 4.6L19 7.5'/>", tk["on-accent"], 3.2));
    parts.push("--t-font:'IBM Plex Sans',Roboto,system-ui,-apple-system,'Segoe UI',sans-serif");
    parts.push("--t-display:var(--t-font)");
    parts.push("--t-mono:'IBM Plex Mono',ui-monospace,'Roboto Mono',Menlo,Consolas,monospace");
    return FONTS + "html:root{color-scheme:" + resolve(t) + ";" + parts.join(";") + "}";
  }

  /* the design layer (src/glass.css, put in here by build.py), shared by every look and palette */
  var NEON = "html[data-look]:root{\n  --mono:var(--t-mono);--font:var(--t-font);--sans:var(--t-font);--display:var(--t-font);\n  --grad:linear-gradient(var(--t-accent),var(--t-accent))!important;\n  --dock:0px;\n  --g-fill:rgba(255,255,255,.03);\n  --g-spec:linear-gradient(168deg,rgba(255,255,255,.075) 0,rgba(255,255,255,.018) 34%,rgba(255,255,255,0) 62%);\n  --g-line:rgba(255,255,255,.1);\n  --g-edge:rgba(255,255,255,.07);\n  --g-lit:rgba(255,255,255,.1);\n  --g-low:rgba(255,255,255,0);\n  --g-drop:0 0 0 0 transparent;\n  --g-cast:rgba(0,0,0,.82);\n  --g-rim:inset 0 1px 0 0 var(--g-lit);\n  --g-well:rgba(255,255,255,.06);\n  --g-wellin:inset 0 0 0 1px rgba(255,255,255,.05);\n  --g-clear:rgba(255,255,255,.06);\n  --g-frost:rgba(9,9,11,.6);\n  --g-deep:rgba(9,9,11,.7);\n  --g-blur:blur(24px) saturate(190%);\n  --n-blur:blur(14px) saturate(190%);\n  --g-sel:color-mix(in srgb,var(--t-accent) 15%,transparent);\n  --g-hair:rgba(255,255,255,.09);\n  --g-selink:color-mix(in srgb,var(--t-accent) 42%,#fff);--g-tint:17%;\n  --n-on:inset 0 0 0 1px color-mix(in srgb,var(--t-accent) 22%,transparent);\n  --n-out:0 0 0 0 transparent;\n  --n-pri:0 0 0 0 transparent;\n  --n-rim:var(--g-rim);--n-edge:var(--g-edge);--n-bar:0 0 0 0 transparent;\n  --n-title:none;\n  --g-pri:linear-gradient(var(--t-accent),var(--t-accent));\n  --o1:7%;--o2:8%;--o3:11%;\n}\nhtml[data-look][data-mode='light']:root{\n  --g-fill:rgba(255,255,255,.62);\n  --g-spec:linear-gradient(180deg,rgba(255,255,255,.35) 0,rgba(255,255,255,0) 90px);\n  --g-line:rgba(40,50,95,.1);--g-edge:rgba(40,50,95,.07);--g-lit:rgba(255,255,255,.9);--g-low:rgba(255,255,255,0);\n  --g-drop:0 0 0 0 transparent;\n  --g-cast:rgba(38,48,92,.34);\n  --g-rim:inset 0 1px 0 0 var(--g-lit);\n  --g-well:rgba(40,50,95,.055);\n  --g-wellin:inset 0 0 0 1px rgba(40,50,95,.045);\n  --g-clear:rgba(40,50,95,.05);\n  --g-frost:rgba(255,255,255,.62);--g-deep:rgba(255,255,255,.78);--g-blur:blur(24px) saturate(180%);\n  --g-sel:color-mix(in srgb,var(--t-accent) 12%,transparent);\n  --g-hair:color-mix(in srgb,var(--t-ink) 10%,transparent);\n  --g-selink:color-mix(in srgb,var(--t-accent) 66%,#000);--g-tint:9%;\n  --o1:10%;--o2:10%;--o3:10%;\n}\nhtml[data-look='neon']:root{\n  --grad:var(--g-pri)!important;\n  --e1:color-mix(in srgb,var(--t-grad1) 46%,transparent);--e3:color-mix(in srgb,var(--t-grad3) 46%,transparent);\n  --g-fill:rgba(17,17,20,.6);--g-well:rgba(30,30,34,.8);\n  --n-edge:transparent;\n  --n-rim:inset 1px 1px 0 0 var(--e1),inset -1px -1px 0 0 var(--e3),inset 0 0 26px -16px var(--t-grad2);\n  --n-bar:0 0 34px -14px var(--t-grad2);\n  --n-on:inset 0 0 0 1px color-mix(in srgb,var(--t-accent) 62%,transparent),inset 0 0 16px -5px color-mix(in srgb,var(--t-accent) 72%,transparent);\n  --n-out:0 0 22px -6px color-mix(in srgb,var(--t-accent) 70%,transparent);\n  --n-pri:0 0 26px -5px color-mix(in srgb,var(--t-accent) 78%,transparent),inset 0 1px 0 rgba(255,255,255,.5);\n  --n-title:drop-shadow(0 0 1px color-mix(in srgb,var(--t-grad1) 90%,transparent)) drop-shadow(0 0 7px color-mix(in srgb,var(--t-grad1) 62%,transparent)) drop-shadow(0 0 18px color-mix(in srgb,var(--t-grad2) 70%,transparent));\n  --n-tube:linear-gradient(100deg,color-mix(in srgb,var(--t-grad1) 26%,#fff),color-mix(in srgb,var(--t-grad2) 30%,#fff) 55%,color-mix(in srgb,var(--t-grad3) 38%,#fff));\n  --g-pri:linear-gradient(105deg,var(--t-accent),var(--t-accent2));\n  --o1:13%;--o2:14%;--o3:7%;\n}\nhtml[data-look='neon'][data-mode='light']:root{\n  --e1:color-mix(in srgb,var(--t-grad1) 62%,transparent);--e3:color-mix(in srgb,var(--t-grad3) 56%,transparent);\n  --g-fill:rgba(255,255,255,.7);--g-well:rgba(233,237,247,.86);\n  --n-rim:inset 1px 1px 0 0 var(--e1),inset -1px -1px 0 0 var(--e3);\n  --n-bar:0 0 30px -14px var(--t-grad1);\n  --n-on:inset 0 0 0 1px color-mix(in srgb,var(--t-accent) 58%,transparent),inset 0 0 14px -6px color-mix(in srgb,var(--t-grad1) 80%,transparent);\n  --n-out:0 0 20px -7px var(--t-grad1);\n  --n-pri:0 6px 22px -7px var(--t-accent2),0 0 18px -6px var(--t-grad1);\n  --n-title:drop-shadow(0 0 5px color-mix(in srgb,var(--t-grad1) 46%,transparent)) drop-shadow(0 0 15px color-mix(in srgb,var(--t-grad3) 40%,transparent));\n  --n-tube:linear-gradient(100deg,var(--t-accent),color-mix(in srgb,var(--t-grad2) 66%,#06061c) 52%,var(--t-accent2));\n  --o1:20%;--o2:19%;--o3:16%;\n}\n@media (max-width:899px) and (min-height:481px){html[data-look][data-framed]:root{--dock:70px}}\nhtml[data-look]{scrollbar-color:var(--t-edge) transparent;scrollbar-width:thin}\nhtml[data-look] ::selection{background:color-mix(in srgb,var(--t-accent) 30%,transparent)}\nhtml[data-look] body{font-family:var(--t-font)!important;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}\nhtml[data-look] :is(button,input,select,textarea,optgroup){font-family:var(--t-font)!important}\nhtml[data-look] :is(code,pre,kbd,samp,.mono,.code,.cmdtext,.term,textarea.mono,textarea.code,input.mono){font-family:var(--t-mono)!important;font-variant-ligatures:none}\nhtml[data-look] h1{font-family:var(--t-font)!important;font-style:normal!important;font-weight:600!important;letter-spacing:-.025em!important;text-shadow:none!important}\nhtml[data-look='neon'] .wrap > header h1{color:transparent!important;background:var(--n-tube);-webkit-background-clip:text;background-clip:text;filter:var(--n-title);width:fit-content;max-width:100%!important}\nhtml[data-look] h1 .n{font-weight:400!important;color:var(--t-muted)!important;letter-spacing:0;text-shadow:none!important}\nhtml[data-look] :is(.card > h2,.sech,.projhead h2,.ghead,.colhead,.secth,.sheet h2,dialog h2){font-family:var(--t-font)!important;font-weight:600!important;letter-spacing:-.01em;text-shadow:none!important}\nhtml[data-look] :is(.tile b,.stat b,.sum b,.big,.kpi b,.num b,.count b,.cd,.res-big){font-family:var(--t-font)!important;font-weight:500!important;font-variant-numeric:tabular-nums;letter-spacing:-.02em;text-shadow:none!important}\nhtml[data-look] :is(.meta,.hint,.note,small){font-variant-numeric:tabular-nums}\nhtml[data-look] :is(h3,h4,.lab,.sect,.plab,.card h3){text-transform:none!important;letter-spacing:normal!important}\nhtml[data-look] body{background-color:var(--t-bg)!important;background-image:none!important}\nhtml[data-look] body::after{content:'';position:fixed;inset:0;z-index:-2;pointer-events:none;background:\n  var(--g-land) 50% 100%/max(100vw,900px) auto no-repeat,\n  radial-gradient(90vmax 46vmax at 50% calc(100% - 120px),color-mix(in srgb,var(--t-grad2) var(--o3),transparent) 0%,color-mix(in srgb,var(--t-grad2) 3%,transparent) 48%,transparent 78%),\n  radial-gradient(70vmax 34vmax at -14vmax 22%,color-mix(in srgb,var(--t-grad1) var(--o1),transparent) 0%,color-mix(in srgb,var(--t-grad1) 2.5%,transparent) 46%,transparent 76%),\n  radial-gradient(60vmax 36vmax at calc(100% + 14vmax) 34%,color-mix(in srgb,var(--t-grad3) var(--o2),transparent) 0%,color-mix(in srgb,var(--t-grad3) 2.5%,transparent) 46%,transparent 76%)}\nhtml[data-look][data-framed] body:not(.hq){background-color:transparent!important}\nhtml[data-look][data-framed] body:not(.hq)::after{display:none}\nhtml[data-look] .scroller::before{display:none}\nhtml[data-look] body::before{display:none}\nhtml[data-look] body.hq::before,html[data-look] body.suite-shell::before{content:'';display:none;position:fixed;left:0;right:0;top:auto;bottom:0;height:84px;z-index:5;pointer-events:none;background:linear-gradient(180deg,transparent 0%,color-mix(in srgb,var(--g-floor) 58%,transparent) 44%,color-mix(in srgb,var(--g-floor) 88%,transparent) 100%)}\n@media (max-width:899px) and (min-height:481px){html[data-look]:not([data-sheet]) body.hq::before,html[data-look]:not([data-sheet]) body.suite-shell::before{display:block}}\nhtml[data-look] .scroller{background-color:transparent!important;background-image:none!important;isolation:isolate}\nhtml[data-look] .scroller > .wrap{position:relative;z-index:1}\nhtml[data-look] .stage iframe{background:transparent}\nhtml[data-look] .wrap{padding-top:10px!important;padding-bottom:calc(100px + var(--dock) + env(safe-area-inset-bottom,0px))!important}\nhtml[data-look] .wrap > header{position:sticky!important;top:calc(8px + env(safe-area-inset-top,0px));z-index:9;margin:0 0 10px!important;padding:0!important;min-height:52px;display:flex;align-items:center!important;justify-content:space-between;gap:8px;flex-wrap:nowrap;background:none!important;border:0!important;max-width:none!important}\nhtml[data-look] .wrap > header > :first-child{min-width:0}\nhtml[data-look] .wrap > header h1{font-size:1.7rem!important;line-height:1.2!important;margin:0!important;max-width:none!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transform-origin:0 50%;transition:transform .2s ease}\nhtml[data-look] .wrap > header .sub{margin:1px 0 0!important;font-size:.84rem!important;color:var(--t-muted)!important;transition:opacity .15s ease;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\nhtml[data-look] .wrap > header .hbtns{flex:0 0 auto}\nhtml[data-look] .wrap > header::before{content:'';position:absolute;inset:0 -8px;border-radius:26px;opacity:0;pointer-events:none;z-index:-1;background:var(--g-spec),var(--g-frost);border:1px solid var(--n-edge);box-shadow:var(--n-rim),var(--n-out),0 16px 34px -18px rgba(0,0,0,.7);-webkit-backdrop-filter:blur(14px) saturate(190%);backdrop-filter:var(--n-blur);transition:opacity .2s ease}\nhtml[data-look][data-scrolled] .wrap > header::before{opacity:1}\nhtml[data-look][data-scrolled] .wrap > header h1{transform:scale(.8)}\nhtml[data-look][data-scrolled] .wrap > header > :first-child{padding-left:8px}\nhtml[data-look][data-scrolled] body.hq .wrap > header > div:not(.hbtns){padding-left:8px}\nhtml[data-look][data-scrolled] .wrap > header .sub{display:none}\nhtml[data-look][data-mode='light'] .wrap > header::before{box-shadow:var(--n-rim),var(--n-out),0 14px 30px -18px rgba(30,40,80,.5)}\nhtml[data-look] :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox){background:var(--g-spec),var(--g-fill)!important;border:1px solid var(--g-edge)!important;box-shadow:var(--g-rim),var(--g-drop)!important;border-radius:20px!important;padding-left:16px!important;padding-right:16px!important}\nhtml[data-look] :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox) :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox){background:transparent!important;border:0!important;border-bottom:1px solid var(--g-hair)!important;border-radius:0!important;box-shadow:none!important;padding-left:0!important;padding-right:0!important}\nhtml[data-look] .q-pane{display:block!important;background:var(--g-spec),var(--g-fill);border:1px solid var(--g-edge);box-shadow:var(--g-rim),var(--g-drop);border-radius:20px;overflow:hidden}\nhtml[data-look] .q-pane > :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox){position:relative;display:block;background:none!important;border:0!important;border-radius:0!important;box-shadow:none!important;margin:0!important;padding-top:13px!important;padding-bottom:13px!important;width:100%}\nhtml[data-look] .q-pane > :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox) + :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox)::after{content:'';position:absolute;top:0;left:16px;right:0;height:1px;background:var(--g-hair)}\nhtml[data-look] .q-pane > :is(button,[data-tap],.tappable):active{background:var(--g-clear)!important}\nhtml[data-look] :is(.tile,.stat,.sum,.kpi){background:var(--g-spec),var(--g-fill)!important;border:1px solid var(--g-edge)!important;box-shadow:var(--g-rim),var(--g-drop)!important;border-radius:18px!important;min-height:0!important;padding:12px 14px!important}\nhtml[data-look] :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox) :is(.tile,.kpi){background:var(--g-clear)!important;border-color:transparent!important;box-shadow:inset 0 1px 0 var(--g-low)!important;border-radius:14px!important}\nhtml[data-look] .tile span{color:var(--t-muted)}\nhtml[data-look] :is(.row,.rows > .row){border-top-color:var(--g-hair)}\nhtml[data-look] .row > .bar:empty{display:none!important}\nhtml[data-look] :is(.summary,.stats){display:grid;grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:0!important;background:var(--g-spec),var(--g-fill);border:1px solid var(--g-edge);box-shadow:var(--g-rim),var(--g-drop);border-radius:22px;padding:4px 0}\nhtml[data-look] body :is(.summary,.stats) > :is(.sum,.stat){background:none!important;border:0!important;border-radius:0!important;box-shadow:none!important;padding:9px 4px!important;text-align:center}\nhtml[data-look] body :is(.summary,.stats) > :is(.sum,.stat) + :is(.sum,.stat){box-shadow:-1px 0 0 var(--g-hair)!important}\nhtml[data-look] :is(.card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,.prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox) :is(.summary,.stats){background:var(--g-clear);border-color:transparent;box-shadow:inset 0 1px 0 var(--g-low);border-radius:16px;margin-top:12px}\n.refchip{display:inline-flex;align-items:center;gap:7px;max-width:100%;margin-top:8px;padding:5px 12px 5px 9px;border-radius:999px;border:0;font-size:.8rem;color:var(--t-ink);background:color-mix(in srgb,var(--c) 14%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 26%,transparent);cursor:pointer}\n.refchip svg{width:15px;height:15px;flex:0 0 auto;stroke:var(--c);fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}\n.refchip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\nhtml[data-look] .chips{-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 16px,#000 calc(100% - 28px),transparent 100%);mask-image:linear-gradient(90deg,transparent 0,#000 16px,#000 calc(100% - 28px),transparent 100%);padding-right:28px}\nhtml[data-look] .chip{background:transparent!important;border:0!important;color:var(--t-muted)!important;box-shadow:none!important;font-weight:400!important;padding:6px 12px!important;min-height:36px!important;border-radius:999px!important}\nhtml[data-look] .chip :is(.c,.x){opacity:1!important;color:inherit}\nhtml[data-look] .chips{gap:2px!important;margin-bottom:10px!important}\nhtml[data-look] .chips > .chip:first-child{margin-left:-4px}\nhtml[data-look] .chip:is([aria-pressed='true'],[aria-selected='true'],.active){background:var(--g-sel)!important;color:var(--g-selink)!important;font-weight:500!important;box-shadow:var(--n-on)!important}\nhtml[data-look] .chip:is([aria-pressed='true'],[aria-selected='true'],.active) .c{color:inherit}\nhtml[data-look] :is(.btn,.bk-btn,.cd-btn,.sx-btn):not(.primary):not(.pri):not(.ghost):not(.danger){background:var(--g-spec),var(--g-clear)!important;color:var(--t-ink);border:1px solid var(--n-edge)!important;box-shadow:var(--n-rim)!important}\nhtml[data-look] :is(.btn,.bk-btn,.cd-btn,.sx-btn){border-radius:14px!important;font-weight:500!important;transition:transform .12s ease}\nhtml[data-look] :is(.btn,.bk-btn,.cd-btn,.sx-btn,.chip,.tile,.fab):active{transform:scale(.97)}\nhtml[data-look] .btn.danger{background:color-mix(in srgb,var(--t-danger) 11%,transparent)!important;color:var(--t-red)!important;border:1px solid transparent!important;box-shadow:none!important}\nhtml[data-look] .btn.ghost{background:transparent!important;border:1px solid transparent!important;color:var(--t-muted)}\nhtml[data-look] :is(.btn.primary,.bk-btn.primary,.cd-btn.primary,.sx-btn.pri,.bkgo,button.primary,.primary.btn){background:var(--g-pri) padding-box,var(--t-accent)!important;color:var(--t-on-accent)!important;border:1px solid transparent!important;box-shadow:var(--n-pri)!important;text-shadow:none!important;font-weight:600!important}\nhtml[data-look] :is(.ibtn,.ib){border-radius:50%}\nhtml[data-look] .ibtn:active{background:var(--g-clear)!important}\nhtml[data-look] .hbtns .ibtn:not(.menu *){background:none;box-shadow:none;border-radius:50%;color:var(--t-muted);width:44px;height:44px}\nhtml[data-look] .hbtns{gap:0!important;margin-right:-10px}\nhtml[data-look] .srcchip{background:var(--g-spec),var(--g-clear)!important;border:1px solid transparent!important;box-shadow:var(--g-rim),inset 0 0 0 1px var(--g-line)!important;min-height:44px!important}\nhtml[data-look][data-scrolled] .srcchip{background:none!important;box-shadow:none!important}\nhtml[data-look] .acts{gap:0 2px;margin-right:-8px}\nhtml[data-look] .acts .ibtn{color:var(--t-muted)}\nhtml[data-look] .acts :is(.txt,.txtbtn){color:var(--t-accent)!important;font-weight:500}\nhtml[data-look] :is(.seg button,.tab,.stagebtn){box-shadow:none;text-shadow:none!important}\nhtml[data-look] :is(button[aria-pressed='true'],button[aria-checked='true'],.seg button[aria-selected='true']):not(.fab):not(.tab):not(.chip):not(.ibtn):not(.pm-k){background:var(--g-sel)!important;color:var(--g-selink)!important;border-color:transparent!important;outline:0!important;box-shadow:var(--n-on)!important;text-shadow:none!important}\nhtml[data-look] .ibtn[aria-pressed='true']{color:var(--t-accent)}\nhtml[data-look] :is(.kinds,.statuses,.kindgrid) button:not([aria-pressed='true']),html[data-look] :is(.sx-opt,.opt,.pal,.catlist button,.picker button,.recent button,.hit,.models button):not([aria-checked='true']):not([aria-pressed='true']){background:var(--g-clear)!important;border:1px solid transparent!important;box-shadow:none!important}\nhtml[data-look] :is(.kinds,.statuses,.kindgrid) button{border:1px solid transparent!important;border-radius:14px!important}\nhtml[data-look] :is(.kinds,.statuses,.kindgrid) button[aria-pressed='true']{color:var(--cc,var(--sc,var(--t-accent)))!important;background:color-mix(in srgb,var(--cc,var(--sc,var(--t-accent))) 18%,transparent)!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--cc,var(--sc,var(--t-accent))) 48%,transparent)!important}\nhtml[data-look] :is(input,select,textarea):where(:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[role=switch])){background-color:var(--g-well)!important;border:1px solid transparent!important;border-radius:14px!important;box-shadow:var(--g-wellin)!important}\nhtml[data-look] .search{border-radius:999px!important;min-height:46px!important;padding:10px 18px 10px 44px!important;background-image:var(--g-lens)!important;background-repeat:no-repeat!important;background-position:16px 50%!important;background-size:18px 18px!important}\nhtml[data-look] :is(input,select,textarea,.search):focus-visible{outline:none!important;box-shadow:var(--g-wellin),0 0 0 1.5px color-mix(in srgb,var(--t-accent) 85%,transparent),var(--n-out)!important}\nhtml[data-look] :is(input,textarea)::placeholder{color:var(--t-dim);opacity:1}\nhtml[data-look] select{-webkit-appearance:none;appearance:none;background-image:var(--g-caret)!important;background-repeat:no-repeat!important;background-position:right 12px center!important;background-size:16px 16px!important;padding-right:34px!important;text-overflow:ellipsis}\nhtml[data-look] .bar{flex-wrap:wrap;color:color-mix(in srgb,var(--t-ink) 74%,var(--t-muted))}\nhtml[data-look] .sync{color:var(--t-muted)!important}\nhtml[data-look] .bar select{width:auto!important;max-width:min(62vw,280px)!important;min-width:0;min-height:38px!important;padding:6px 34px 6px 14px!important;border-radius:999px!important;font-size:.86rem;color:var(--t-ink)!important}\nhtml[data-look] .bar label{display:block;max-width:100%}\nhtml[data-look] :focus-visible{outline-color:var(--t-accent)}\nhtml[data-look] dialog .ibtn[autofocus]:focus-visible{outline:none}\nhtml[data-look] input[type=range]{accent-color:var(--t-accent)}\nhtml[data-look] :is(input[type=checkbox],input[type=radio]):not([role=switch]):not(.sw input){-webkit-appearance:none;appearance:none;width:22px!important;height:22px!important;flex:0 0 auto;margin:0;border-radius:8px;background-color:var(--g-well);box-shadow:var(--g-wellin),inset 0 0 0 1.5px color-mix(in srgb,var(--t-muted) 60%,transparent);cursor:pointer;transition:background-color .12s ease}\nhtml[data-look] input[type=radio]:not(.sw input){border-radius:50%}\nhtml[data-look] :is(input[type=checkbox],input[type=radio]):not([role=switch]):not(.sw input):checked{background:var(--g-tick) center/16px 16px no-repeat,linear-gradient(var(--t-accent),var(--t-accent));box-shadow:var(--n-out)}\nhtml[data-look] :is(input[type=checkbox],input[type=radio]):not([role=switch]):focus-visible{outline:2px solid var(--t-accent);outline-offset:2px}\nhtml[data-look] :is(.tabs,.seg):not(.plain){display:flex;gap:3px;padding:4px!important;border:0!important;border-radius:14px!important;background:var(--g-well)!important;box-shadow:none!important;overflow-x:auto;scrollbar-width:none}\nhtml[data-look] :is(.tabs,.seg):not(.plain)::-webkit-scrollbar{display:none}\nhtml[data-look] .tabs{margin:0 0 10px!important;padding:3px!important}\nhtml[data-look] .tabs > .tab{flex:1 1 0;min-width:0;min-height:36px;padding:6px 6px;border:0!important;border-radius:11px!important;color:var(--t-muted)!important;font-weight:500!important;white-space:nowrap}\nhtml[data-look] .tabs > .tab::after{display:none!important}\nhtml[data-look] .tabs > .tab :is(.c,.n){color:inherit!important;opacity:.85}\nhtml[data-look] .tabs > .tab[aria-selected='true']{background:color-mix(in srgb,var(--t-ink) 11%,transparent)!important;color:var(--t-ink)!important;box-shadow:none!important}\nhtml[data-look='neon'] .tabs > .tab[aria-selected='true']{background:var(--g-sel)!important;color:var(--g-selink)!important;box-shadow:var(--n-on)!important}\nhtml[data-look='classic'][data-mode='light'] .tabs > .tab[aria-selected='true']{background:rgba(255,255,255,.9)!important}\nhtml[data-look] .seg:not(.plain) > button{background:none;border:0!important;border-radius:14px!important;color:var(--t-muted);min-height:40px}\nhtml[data-look] .sw{background:none!important;border:0!important;box-shadow:none!important;border-radius:0!important;padding-left:0!important;padding-right:0!important}\nhtml[data-look] .sw input{background:var(--g-well)!important;box-shadow:var(--g-wellin)!important;border:0!important}\nhtml[data-look] .sw input::after{background:#fff!important;box-shadow:0 1px 3px rgba(0,0,0,.3)!important}\nhtml[data-look] .sw input:checked{background:var(--t-accent)!important;box-shadow:var(--n-out)!important}\nhtml[data-look] :is(.track,.meter){background:var(--g-well)!important;box-shadow:var(--g-wellin)!important;border-radius:999px!important}\nhtml[data-look] :is(.fill,.meter > div,.bar > i,.pfill){box-shadow:none!important;animation:none!important;border-radius:999px!important}\nhtml[data-look] :is(.pill,.state,.badge:not(nav .badge),.tag.st,.lang){text-shadow:none!important;box-shadow:none!important;border:0!important;background:none!important;padding:0!important;font-weight:500!important;font-size:.78rem!important;line-height:1.6!important}\nhtml[data-look] .tag{text-shadow:none!important;box-shadow:none!important;border:0!important;background:none!important;padding:0!important;font-weight:500!important}\nhtml[data-look] .tag + .tag,html[data-look] .t .tag{margin-left:8px}\nhtml[data-look] .card[data-cat] p{flex:0 0 auto!important;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\nhtml[data-look] .card[data-cat] .lib{display:none}\nhtml[data-look] :is(.proj-tag,.meta .proj){display:inline-flex;align-items:center;gap:5px;color:var(--t-muted)!important}\nhtml[data-look] :is(.proj-tag,.meta .proj)::before{content:'';width:13px;height:13px;flex:0 0 auto;border-radius:0;background:currentColor;opacity:.8;-webkit-mask:var(--i-folder) center/contain no-repeat;mask:var(--i-folder) center/contain no-repeat}\nhtml[data-look] :is(.cat,.lang,.meta .kind){display:inline-flex;align-items:center;gap:6px;color:var(--t-muted)!important;font-weight:400!important}\nhtml[data-look] :is(.cat,.lang,.meta .kind)::before{content:'';width:7px;height:7px;flex:0 0 auto;border-radius:50%;background:var(--cc,var(--kc,var(--t-muted)))}\nhtml[data-look] .row .m .app{color:var(--t-muted)!important}\nhtml[data-look] .row .m a.app{color:var(--t-muted)!important;text-decoration:underline;text-decoration-color:var(--t-edge);text-underline-offset:2px}\nhtml[data-look] .bk{border:1px solid color-mix(in srgb,var(--t-gold) 26%,transparent)!important;background:var(--g-spec),color-mix(in srgb,var(--t-gold) 12%,transparent)!important;border-radius:22px!important;box-shadow:var(--g-rim)!important}\nhtml[data-look] :is(.warnbox){background:var(--g-spec),color-mix(in srgb,var(--t-gold) 12%,transparent)!important;border-radius:18px!important;box-shadow:var(--g-rim)!important}\nhtml[data-look] .fab{display:grid;place-items:center;padding:0;line-height:0;bottom:calc(16px + var(--dock) + env(safe-area-inset-bottom,0px))!important;right:18px!important;width:52px!important;height:52px!important;border-radius:50%!important;background:var(--g-spec),color-mix(in srgb,var(--t-accent) 24%,var(--g-frost))!important;color:var(--g-selink)!important;border:1px solid color-mix(in srgb,var(--t-accent) 60%,transparent)!important;box-shadow:var(--n-on),0 0 34px -8px var(--t-accent),0 10px 26px -14px rgba(0,0,0,.7)!important;-webkit-backdrop-filter:blur(14px) saturate(190%);backdrop-filter:var(--n-blur);text-shadow:none!important;transition:transform .15s ease}\nhtml[data-look] dialog:not([data-plain]),html[data-look] .panelsheet{background:var(--g-spec),var(--g-deep)!important;border:1px solid var(--g-edge)!important;border-bottom-color:transparent!important;border-radius:30px 30px 0 0!important;box-shadow:var(--g-rim),0 -24px 70px -26px var(--g-cast)!important;-webkit-backdrop-filter:blur(34px) saturate(190%);backdrop-filter:blur(34px) saturate(190%)}\n@media (min-width:640px){html[data-look] dialog:not([data-plain]){border-radius:30px!important;border-bottom-color:var(--g-edge)!important}}\nhtml[data-look] dialog::backdrop{background:color-mix(in srgb,var(--t-bg) 52%,transparent)!important;-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}\nhtml[data-look] .sheet{padding-top:26px!important}\nhtml[data-look] dialog.lk-pop{border-radius:22px!important;border-bottom-color:var(--g-edge)!important;box-shadow:var(--g-rim),0 24px 54px -14px var(--g-cast)!important;background:var(--g-spec),color-mix(in srgb,var(--t-raised) 84%,transparent)!important}\nhtml[data-look] dialog.lk-pop > :first-child::before{display:none!important}\nhtml[data-look] dialog.lk-pop::backdrop{background:color-mix(in srgb,var(--t-bg) 34%,transparent)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}\nhtml[data-look] .q-held{background:color-mix(in srgb,var(--t-accent) 9%,transparent)!important;transition:background .15s}\n@media (pointer:coarse){html[data-look] :is(article,.row,.chip,.ghd,nav#nav button,.lk-g > *,[data-hold]){-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}}\nhtml[data-look] .gby{display:flex;align-items:center;justify-content:space-between;gap:4px 8px;margin:0 2px 8px;min-height:36px;font-size:.86rem;color:var(--t-muted)}\nhtml[data-look] .gby > span{display:flex;align-items:center;gap:2px;flex:0 0 auto}\nhtml[data-look] .gby button{display:inline-flex;align-items:center;gap:6px;min-width:0;min-height:36px;padding:4px 8px;margin:0 -4px;border:0;border-radius:12px;background:none;color:var(--t-muted);font-size:.86rem;white-space:nowrap}\nhtml[data-look] .gby > span button{margin:0}\nhtml[data-look] .gby button b{font-weight:500;color:var(--t-ink);overflow:hidden;text-overflow:ellipsis}\nhtml[data-look] .gby .i{width:15px;height:15px;flex:0 0 auto}\nhtml[data-look] .fds{background:var(--g-spec),var(--g-fill);border:1px solid var(--g-edge);box-shadow:var(--g-rim),var(--g-drop);border-radius:20px;overflow:hidden;margin:0 0 14px}\nhtml[data-look] .fd{position:relative;min-width:0}\nhtml[data-look] .fds > .fd + .fd::before{content:'';position:absolute;top:0;left:16px;right:0;height:1px;background:var(--g-hair)}\nhtml[data-look] .ghd{display:flex;align-items:center;gap:10px;width:100%;min-height:58px;padding:9px 14px 9px 16px;border:0;border-radius:0;background:none;color:var(--t-ink);text-align:left;cursor:pointer}\nhtml[data-look] .ghd:active{background:var(--g-clear)}\nhtml[data-look] .ghd:focus-visible{outline-offset:-3px;border-radius:16px}\nhtml[data-look] .ghd > .i{width:16px;height:16px;flex:0 0 auto;color:var(--t-muted);transition:transform .18s ease}\nhtml[data-look] .ghd[aria-expanded='false'] > .i{transform:rotate(-90deg)}\nhtml[data-look] .ghd .gt{flex:1 1 0;min-width:0}\nhtml[data-look] .ghd b{display:block;font-weight:500;font-size:1rem;line-height:1.32;overflow-wrap:anywhere}\nhtml[data-look] .fd.on > .ghd b{font-weight:600}\nhtml[data-look] .ghd small{display:block;font-size:.8rem;color:var(--t-muted);font-weight:400;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\nhtml[data-look] .ghd small .over{color:var(--danger)}html[data-look] .ghd small .soon{color:var(--gold)}html[data-look] .ghd small .ok{color:var(--green)}\nhtml[data-look] .fdb > .targetrow{margin:0;padding:10px 16px 6px}\nhtml[data-look] .ghd em{flex:0 0 auto;font-style:normal;font-size:.86rem;color:var(--t-muted);font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}\nhtml[data-look] .gbr{display:flex;gap:2px;height:3px;border-radius:9px;overflow:hidden;margin:7px 0 2px}\nhtml[data-look] .gbr i{display:block;background:var(--c);min-width:3px}\nhtml[data-look] .fdb{position:relative;background:color-mix(in srgb,var(--t-ink) 2.5%,transparent);border-top:1px solid var(--g-hair)}\nhtml[data-look] .fdb .fds{background:none;border:0;border-radius:0;box-shadow:none;margin:0}\nhtml[data-look] .fdb .fds .ghd{min-height:50px;padding-left:28px}\nhtml[data-look] .fdb .fds > .fd + .fd::before{left:28px}\nhtml[data-look] .fdb .fdb .fds .ghd{padding-left:40px}html[data-look] .fdb .fdb .fds > .fd + .fd::before{left:40px}\nhtml[data-look] .fdb .fdb .fdb .fds .ghd{padding-left:52px}html[data-look] .fdb .fdb .fdb .fds > .fd + .fd::before{left:52px}\nhtml[data-look] .fdb > .acard{background:none!important;border:0!important;box-shadow:none!important;border-radius:0!important;margin:0!important}\nhtml[data-look] .fdb .mlist{background:none;border-radius:0}\nhtml[data-look] .fdb .day{margin:0}\nhtml[data-look] .fdb .day .dayhead{margin:0;padding:12px 16px 0}\nhtml[data-look] .fdb .day + .day{border-top:1px solid var(--g-hair)}\nhtml[data-look] .rows > .fd{border-top:1px solid var(--g-hair)}\nhtml[data-look] .rows > .fd:first-child{border-top:0}\nhtml[data-look] .rows > .fd > .ghd{gap:13px;padding:8px 2px 8px 0;min-height:52px}\nhtml[data-look] .rows > .fd > .fdb{background:none;border-top:0;margin:0 0 6px 9px;padding-left:14px;border-left:1px solid var(--g-line)}\nhtml[data-look] .rows .gmo{padding:6px 0;min-height:40px;border-top-color:var(--g-hair)}\nhtml[data-look] .rows .ghd b{font-size:.95rem}\nhtml[data-look] .rows .ghd small{font-size:.78rem}\nhtml[data-look] .tickall{width:22px;height:22px;border-radius:7px;border:2px solid var(--t-muted);display:grid;place-items:center}\nhtml[data-look] .tickall::after{content:'';width:12px;height:12px;border-radius:3px}\nhtml[data-look] .tickall:not([aria-checked='false']){border-color:var(--t-accent)}\nhtml[data-look] .tickall[aria-checked='true']::after{background:var(--t-accent)}\nhtml[data-look] .tickall[aria-checked='mixed']::after{background:var(--t-accent);height:3px}\nhtml[data-look] .gbyc:not(:empty){margin:0 0 2px}\nhtml[data-look] .fds .fdb :is(.q-pane,.list,.cards){background:none;border:0;box-shadow:none;border-radius:0;margin:0}\nhtml[data-look] .fd.in > .fdb{animation:fdin .2s ease}\n@keyframes fdin{from{opacity:0;transform:translateY(-5px)}}\n@media (prefers-reduced-motion:reduce){html[data-look] .fd.in > .fdb{animation:none}html[data-look] .ghd > .i{transition:none}}\nhtml[data-look] .gmo{display:block;width:100%;min-height:46px;padding:8px 16px;border:0;border-top:1px solid var(--g-hair);background:none;color:var(--t-accent);font-size:.9rem;text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\nhtml[data-look] .gmo[data-gend]{color:var(--t-muted)}\n@media (max-width:639px){html[data-look] dialog:not([data-plain]) > :first-child::before{content:'';position:absolute;top:9px;left:50%;width:38px;height:4px;margin-left:-19px;border-radius:9px;background:color-mix(in srgb,var(--t-ink) 28%,transparent)}}\nhtml[data-look] .menu{background:var(--g-spec),var(--g-deep)!important;border:1px solid var(--g-edge)!important;border-radius:22px!important;box-shadow:var(--g-rim),0 24px 54px -18px var(--g-cast)!important;-webkit-backdrop-filter:blur(24px) saturate(190%);backdrop-filter:var(--g-blur);padding:7px!important;top:54px!important}\nhtml[data-look] .menu button{border-radius:15px!important}\nhtml[data-look] .menu button:active{background:var(--g-clear)!important}@media (hover:hover){html[data-look] .menu button:hover{background:var(--g-clear)!important}}\nhtml[data-look] .menu hr{border-top-color:var(--g-hair)!important}\nhtml[data-look] :is(.toast,.bk-toast,.sx-toast){background:var(--g-spec),var(--g-deep)!important;border:1px solid var(--g-edge)!important;border-radius:999px!important;box-shadow:var(--g-rim),0 20px 44px -18px var(--g-cast)!important;-webkit-backdrop-filter:blur(14px) saturate(190%);backdrop-filter:var(--n-blur);padding:11px 18px!important;color:var(--t-ink)!important}\nhtml[data-look] :is(.toast,.bk-toast){bottom:calc(88px + var(--dock) + env(safe-area-inset-bottom,0px))!important}\nhtml[data-look] nav#nav{position:fixed;z-index:6;left:10px;right:10px;bottom:calc(9px + env(safe-area-inset-bottom,0px));max-width:560px;margin:0 auto;padding:5px!important;display:flex;gap:1px!important;border:1px solid var(--n-edge)!important;border-radius:28px;background:var(--g-spec),var(--g-frost)!important;box-shadow:var(--n-rim),var(--n-bar),0 14px 34px -18px rgba(0,0,0,.8)!important;-webkit-backdrop-filter:blur(14px) saturate(190%);backdrop-filter:var(--n-blur);transition:transform .24s cubic-bezier(.3,.7,.2,1),opacity .2s ease}\nhtml[data-look][data-mode='light'] nav#nav{box-shadow:var(--n-rim),var(--n-bar),0 12px 28px -16px rgba(30,40,80,.4)!important}\nhtml[data-look][data-sheet] nav#nav{transform:translateY(calc(100% + 24px));opacity:0;pointer-events:none}\nhtml[data-look] nav#nav button{flex:1 1 0;min-width:0;min-height:50px!important;border-radius:23px;gap:2px!important;padding:4px 1px!important;font-size:.69rem!important;color:var(--t-muted)!important;display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;background:none!important}\nhtml[data-look] nav#nav .ic{width:30px!important;height:26px!important;background:none!important;border:0!important;box-shadow:none!important;display:grid;place-items:center;position:relative;color:inherit}\nhtml[data-look] nav#nav svg{width:23px;height:23px}\nhtml[data-look] nav#nav .lb{color:inherit!important;font-weight:500!important;letter-spacing:-.005em;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\nhtml[data-look] nav#nav button[aria-current='page'] .lb{color:var(--g-selink)!important}\nhtml[data-look] nav#nav button[aria-current='page']{color:var(--t-accent)!important;background:var(--g-sel)!important;box-shadow:var(--n-on),var(--n-out)!important}\nhtml[data-look='neon'] nav#nav button[aria-current='page'] svg{filter:drop-shadow(0 0 5px color-mix(in srgb,var(--t-accent) 80%,transparent))}\nhtml[data-look] nav#nav .sep{width:1px;align-self:stretch;margin:12px 3px;background:var(--g-hair);flex:0 0 auto}\nhtml[data-look] nav#nav .badge{position:absolute;top:-3px;left:19px;right:auto;min-width:17px;height:17px;border-radius:999px;background:var(--t-danger);color:#fff;font-size:.63rem;font-weight:700;display:grid;place-items:center;padding:0 4px;box-shadow:0 2px 6px rgba(0,0,0,.4)}\nhtml[data-look] nav#nav .dot{position:absolute;top:0;right:1px;width:8px;height:8px;border-radius:50%;box-shadow:0 0 8px currentColor}\n@media (max-width:899px){\n  html[data-look] nav#nav .lb{display:none}\n  html[data-look] nav#nav button{transition:background-color .18s,color .18s,box-shadow .18s}\n  html[data-look] nav#nav svg{width:24px;height:24px}\n}\n@media (max-height:480px) and (max-width:899px){html[data-look] nav#nav{display:none}}\n@media (min-width:900px){\n  html[data-look] nav#nav{left:14px;right:auto;top:14px;bottom:14px;width:92px;margin:0;flex-direction:column;justify-content:flex-start;gap:6px!important;padding:8px 6px!important}\n  html[data-look][data-sheet] nav#nav{transform:none;opacity:1}\n  html[data-look] nav#nav button{flex:none}\n  html[data-look] nav#nav .sep{width:auto;height:1px;margin:4px 14px}\n}\nhtml[data-look] .q-row > :is(.ibtn,span):not(.q-k):not(.txt):not(.q-t){display:none!important}\nhtml[data-look] .q-row{margin:0!important;padding:0!important;min-height:0!important;border:0!important;gap:0 18px!important;justify-content:flex-start!important}\nhtml[data-look] .q-row :is(.txt,.txtbtn){padding:8px 0 0!important;min-height:36px!important;min-width:0!important;margin:0!important;font-size:.88rem}\nhtml[data-look] .q-row > :is(.txt,.txtbtn){margin-top:9px!important;padding:0 2px!important;min-height:34px!important;display:inline-flex!important;align-items:center}\nhtml[data-look] .q-row > :is(.txt,.txtbtn):nth-child(1 of .txt,.txtbtn){padding:0 14px!important;border-radius:999px!important;background:var(--g-sel)!important;color:var(--g-selink)!important}\nhtml[data-look] .q-k{position:absolute!important;top:4px;right:calc(4px + 38px*var(--k,0));min-width:38px!important;width:38px;min-height:40px!important;height:40px;padding:0!important;display:grid!important;place-items:center;color:var(--t-dim)!important}\nhtml[data-look] .q-k.star-on{color:var(--t-gold)!important}\nhtml[data-look] .q-k .i{width:18px;height:18px}\nhtml[data-look] .q-card{position:relative}\nhtml[data-look] .q-card::before{content:'';float:right;width:calc(38px*var(--n,1) - 6px);height:26px;display:block!important}\nhtml[data-findable]:not([data-find]) :is(.search,.filters2,.bar:not(.q-bar),.bar > :not(.linkbtn),.fold){display:none!important}\nhtml[data-look] :is(.q-one,.sync.q-ok){display:none!important}\nhtml[data-look] .chip[hidden]{display:none!important}\nhtml[data-look] .q-find{position:relative}\nhtml[data-look] .q-find[aria-expanded='true']{color:var(--t-accent)!important}\nhtml[data-filtered] .q-find::after{content:'';position:absolute;top:9px;right:8px;width:7px;height:7px;border-radius:50%;background:var(--t-accent)}\nhtml[data-look] details *{box-sizing:border-box}\nhtml[data-look] .more-d{margin-top:4px}\nhtml[data-look] .more-d > summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;gap:5px;min-height:34px;font-size:.82rem;color:var(--t-muted)}\nhtml[data-look] .more-d > summary::-webkit-details-marker{display:none}\nhtml[data-look] .more-d > summary::after{content:'';width:7px;height:7px;border-right:1.6px solid currentColor;border-bottom:1.6px solid currentColor;transform:rotate(45deg) translateY(-2px);transition:transform .15s ease}\nhtml[data-look] .more-d[open] > summary::after{transform:rotate(-135deg) translate(-2px,-2px)}\nhtml[data-look] .ri{flex:0 0 auto;width:34px;height:34px;margin-top:1px;border-radius:11px;display:grid;place-items:center;color:var(--cc,var(--t-muted));background:color-mix(in srgb,var(--cc,var(--t-muted)) 13%,transparent)}\nhtml[data-look='neon'] .ri{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--cc,var(--t-accent)) 38%,transparent),0 0 14px -5px color-mix(in srgb,var(--cc,var(--t-accent)) 80%,transparent)}\nhtml[data-look] .ri svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}\nhtml[data-look] .rows > .row{gap:13px!important;padding:11px 0!important}\nhtml[data-look] .rows > .row > input[type=checkbox]{margin:5px 6px!important}\nhtml[data-look] h3 + .rows .ri{display:none}\nhtml[data-look] .src{display:none!important}\n.ridge{position:relative;margin:2px 0 6px}\n.ridge svg{display:block;width:100%;height:58px;overflow:visible}\nhtml[data-look='neon'] .ridge .rl{filter:drop-shadow(0 0 5px color-mix(in srgb,var(--t-grad2) 85%,transparent))}\nhtml[data-look] .rows .btnrow > .txtbtn:first-child{margin:6px 6px 0 8px;padding:0 13px!important;min-height:34px;border-radius:999px;background:var(--g-sel);color:var(--g-selink)}\nhtml[data-look] .rows .btnrow > .txtbtn:not(:first-child){margin-top:6px;min-height:34px}\n.ridge .rl{fill:none;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}\n.ridge .rd{position:absolute;inset:0;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}\n.ridge .rd > *{position:relative;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;padding:0;border-radius:10px;font-size:.7rem;color:var(--t-muted);background:none;border:0;min-width:0}\n.ridge .rd > button:active{background:var(--g-clear)}\n.ridge .rd .on{color:var(--t-ink);font-weight:600}\n.ridge .rd .now{color:var(--t-accent)}\n.ridge .rd i{position:absolute;left:50%;width:7px;height:7px;margin:-3.500px 0 0 -3.500px;border-radius:50%;background:var(--rc,var(--t-ink));box-shadow:0 0 0 3px color-mix(in srgb,var(--t-bg) 62%,transparent)}\n.ridge.has-l{padding-bottom:20px}\n.ridge.has-l .rd{bottom:0}\nhtml[data-look] .panel.open-form{background:none!important;border:0!important;box-shadow:none!important;padding:0!important}\nhtml[data-look] .fs{margin:14px 0 10px!important;font-size:.95rem!important;font-weight:600!important}\n.mark{display:block;width:auto;height:1em;color:var(--t-ink)}\n.brandline{display:flex;align-items:center;gap:12px;color:var(--t-muted);font-size:.85rem}\n.brandline .mark{height:34px}\n.brandline b{display:block;color:var(--t-ink);font-size:1.1rem;font-weight:400;letter-spacing:-.01em;line-height:1.2}\n.brandline b strong{font-weight:600}\nhtml[data-look] :is(main,.list,#list,#jobs,#allocs) > .empty{padding:9vh 22px 24px!important;max-width:460px;margin:0 auto;line-height:1.55;font-size:.95rem}\nhtml[data-look] :is(main,.list,#list,#jobs,#allocs) > .empty::before{content:'';display:block;width:104px;height:74px;margin:0 auto 20px;background:linear-gradient(90deg,var(--t-grad1),var(--t-grad2) 50%,var(--t-grad3));opacity:.62;-webkit-mask:var(--g-mark) center/contain no-repeat;mask:var(--g-mark) center/contain no-repeat}\nhtml[data-look] :is(.params,.outs){gap:0!important;background:var(--g-clear);border-radius:18px;overflow:hidden}\nhtml[data-look] :is(.params,.outs) > :is(.par,.out){background:none!important;border:0!important;border-radius:0!important;box-shadow:none!important;margin:0!important}\nhtml[data-look] :is(.params,.outs) > :is(.par,.out) + :is(.par,.out){border-top:1px solid var(--g-hair)!important}\nhtml[data-look] .q-k.go{color:var(--t-accent)!important}\nhtml[data-look] .q-pane.q-pane > article :is(.cmd,.stats){border:0!important;box-shadow:none!important}\nhtml[data-look] .q-pane > .cc{min-height:0!important}\nhtml[data-look] .metric{clear:both}\nhtml[data-look] .more-d > summary{flex-wrap:wrap;column-gap:10px}\nhtml[data-look] article:has(> .wacts) > :is(.more-d:not([open]),.more){float:right;margin:0!important;padding:8px 0 0!important;min-height:36px;color:var(--t-muted)!important}\nhtml[data-look] .q-pane > article .cmd{padding:0!important;margin:0 0 6px!important}\nhtml[data-look] .q-all .c{display:none}\nhtml[data-look] .live{background:color-mix(in srgb,var(--t-green) 8%,transparent)!important;border:0!important;border-radius:18px!important}\nhtml[data-look] .live .dotp{box-shadow:none!important}\nhtml[data-look] .yrh{display:flex;align-items:center;gap:4px;margin:0 -8px 8px 0;font-size:.88rem;color:var(--t-muted)}\nhtml[data-look] .yrh span{margin-right:auto}\nhtml[data-look] .yrh button{padding:6px 11px;min-height:34px;border-radius:999px;color:var(--t-muted);background:none}\nhtml[data-look] .metric .wt{margin-left:auto;color:var(--t-muted);font-size:.85rem;text-align:right}\nhtml[data-look] .metric .wt b{font-size:1rem!important;color:var(--t-ink)}\nhtml[data-look] .wacts.q-row{display:flex;flex-wrap:wrap}\nhtml[data-look] .fbar{background:none!important;box-shadow:none!important;padding:0 2px!important;margin:0!important;min-height:36px!important}\nhtml[data-look] :is(.topicbar,.fbar)[hidden]{display:none!important}\nhtml[data-look] .btn.small.danger{background:none!important}\nhtml[data-look] .mored{display:flex;flex-direction:column;gap:12px;padding-top:4px}\n.i.i-none{background:none}.i{display:inline-block;flex:0 0 auto;width:20px;height:20px;vertical-align:-.28em;background:currentColor;-webkit-mask:var(--i) center/contain no-repeat;mask:var(--i) center/contain no-repeat}\n.i.s{width:16px;height:16px}\n.i.l{width:26px;height:26px}\n.i-more{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='5' r='1.4' fill='%23000'/%3E%3Ccircle cx='12' cy='12' r='1.4' fill='%23000'/%3E%3Ccircle cx='12' cy='19' r='1.4' fill='%23000'/%3E%3C/svg%3E\")}\n.i-move{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3v18M3 12h18M9.500 5.500L12 3l2.500 2.500M9.500 18.500L12 21l2.500-2.500M5.500 9.500L3 12l2.500 2.500M18.500 9.500L21 12l-2.500 2.500'/%3E%3C/svg%3E\")}\n.i-edit{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z'/%3E%3Cpath d='M14.5 7.5l3 3'/%3E%3C/svg%3E\")}\n.i-star{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.2-4.1 5.8-.8z'/%3E%3C/svg%3E\")}\n.i-starf{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath fill='%23000' d='M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.2-4.1 5.8-.8z'/%3E%3C/svg%3E\")}\n.i-pin{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 3.5h6l-.8 6 3.3 3.8v1.2h-11v-1.2l3.3-3.8z'/%3E%3Cpath d='M12 14.5V21'/%3E%3C/svg%3E\")}\n.i-pinf{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath fill='%23000' d='M9 3.5h6l-.8 6 3.3 3.8v1.2h-11v-1.2l3.3-3.8z'/%3E%3Cpath d='M12 14.5V21'/%3E%3C/svg%3E\")}\n.i-copy{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='8.5' y='8.5' width='12' height='12' rx='3'/%3E%3Cpath d='M15.5 5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2'/%3E%3C/svg%3E\")}\n.i-dup{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='8.5' y='8.5' width='12' height='12' rx='3'/%3E%3Cpath d='M15.5 5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2'/%3E%3Cpath d='M14.5 11.8v5.4M11.8 14.5h5.4'/%3E%3C/svg%3E\")}\n.i-x{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 6l12 12M18 6L6 18'/%3E%3C/svg%3E\")}\n.i-check{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.6 4.6L19 7.5'/%3E%3C/svg%3E\")}\n.i-undo{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8.5 5L4 9.5 8.5 14'/%3E%3Cpath d='M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11'/%3E%3C/svg%3E\")}\n.i-redo{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M15.5 5L20 9.5 15.5 14'/%3E%3Cpath d='M20 9.5H9.5a5.5 5.5 0 0 0 0 11H13'/%3E%3C/svg%3E\")}\n.i-refresh{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 11a8 8 0 1 0-2.3 5.7'/%3E%3Cpath d='M20 4.5V11h-6.5'/%3E%3C/svg%3E\")}\n.i-follow{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 12a8 8 0 0 1 13.7-5.6L20 8.5'/%3E%3Cpath d='M20 4v4.5h-4.5'/%3E%3Cpath d='M20 12a8 8 0 0 1-13.7 5.6L4 15.5'/%3E%3Cpath d='M4 20v-4.5h4.5'/%3E%3C/svg%3E\")}\n.i-up{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 19V5M6 11l6-6 6 6'/%3E%3C/svg%3E\")}\n.i-down{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 5v14M6 13l6 6 6-6'/%3E%3C/svg%3E\")}\n.i-left{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14.5 5.5L8 12l6.5 6.5'/%3E%3C/svg%3E\")}\n.i-right{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9.5 5.5L16 12l-6.5 6.5'/%3E%3C/svg%3E\")}\n.i-out{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 16L18 6M9.5 6H18v8.5'/%3E%3C/svg%3E\")}\n.i-quote{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9.5 7C6.6 8 5 10.2 5 13.4V17h5v-5H7.4M18.5 7c-2.9 1-4.5 3.2-4.5 6.4V17h5v-5h-2.6'/%3E%3C/svg%3E\")}\n.i-share{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 15V4M8 7.5L12 3.5l4 4'/%3E%3Cpath d='M7 11.5H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.5a2 2 0 0 0-2-2h-1'/%3E%3C/svg%3E\")}\n.i-play{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath fill='%23000' d='M8 5.5v13l10.5-6.5z'/%3E%3C/svg%3E\")}\n.i-pause{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 6v12M15 6v12' stroke-width='3'/%3E%3C/svg%3E\")}\n.i-spin{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cellipse cx='12' cy='12' rx='9' ry='3.8'/%3E%3Cpath d='M12 3.5c2.2 0 3.8 3.8 3.8 8.5s-1.600 8.500-3.800 8.500-3.800-3.800-3.800-8.500 1.600-8.500 3.800-8.500z'/%3E%3C/svg%3E\")}\n.i-target{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='6.5'/%3E%3Cpath d='M12 2.500v4M12 17.500v4M2.500 12h4M17.500 12h4'/%3E%3C/svg%3E\")}\n.i-download{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 4v11M7.500 11l4.500 4.500 4.500-4.500'/%3E%3Cpath d='M4.500 19.500h15'/%3E%3C/svg%3E\")}\n.i-sparkle{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3.500l1.900 5.600L19.500 11l-5.600 1.900L12 18.500l-1.900-5.600L4.500 11l5.600-1.900z'/%3E%3Cpath d='M19 16.500v4M17 18.500h4'/%3E%3C/svg%3E\")}\n.i-link{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9.6 14.4l4.8-4.8'/%3E%3Cpath d='M11 6.800l1.600-1.600a4.200 4.200 0 0 1 6 6L17 12.800'/%3E%3Cpath d='M13 17.200l-1.600 1.600a4.200 4.200 0 0 1-6-6L7 11.200'/%3E%3C/svg%3E\")}\n.i-plus{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 5v14M5 12h14'/%3E%3C/svg%3E\")}\n.i-minus{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12h14'/%3E%3C/svg%3E\")}\n.i-search{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='6.500'/%3E%3Cpath d='M20 20l-4.300-4.300'/%3E%3C/svg%3E\")}\n.i-folder{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.500 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z'/%3E%3C/svg%3E\")}\n.i-home{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 11l8-7 8 7v7.500a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18.500z'/%3E%3Cpath d='M9.500 20v-6h5v6'/%3E%3C/svg%3E\")}\n.i-trash{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 7h14M9.500 7V4.500h5V7M7 7l.8 12.500h8.400L17 7'/%3E%3C/svg%3E\")}\n.i-gear{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='3.200'/%3E%3Cpath d='M12 3v2.600M12 18.400V21M3 12h2.600M18.400 12H21M5.600 5.600l1.900 1.900M16.500 16.500l1.900 1.900M5.600 18.400l1.900-1.900M16.500 7.500l1.900-1.900'/%3E%3C/svg%3E\")}\n.i-backup{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3v11M8 10l4 4 4-4'/%3E%3Cpath d='M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3'/%3E%3C/svg%3E\")}\n.i-swap{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 8h13l-3-3M20 16H7l3 3'/%3E%3C/svg%3E\")}\n.i-info{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='8.500'/%3E%3Cpath d='M12 11v5.500'/%3E%3Ccircle cx='12' cy='7.800' r='.6' fill='%23000'/%3E%3C/svg%3E\")}\n.i-log{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z'/%3E%3Cpath d='M5 17a3 3 0 0 1 3-3h11M9 8h6'/%3E%3C/svg%3E\")}\n.i-bulb{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 18h6M10 21h4'/%3E%3Cpath d='M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2.100h5c0-.9.400-1.600 1-2.100A6 6 0 0 0 12 3z'/%3E%3C/svg%3E\")}\n.i-calendar{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='4' y='5' width='16' height='15' rx='3'/%3E%3Cpath d='M4 10h16M8.500 3v4M15.500 3v4'/%3E%3C/svg%3E\")}\n.i-sliders{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 7h9M17 7h3M4 17h3M11 17h9'/%3E%3Ccircle cx='15' cy='7' r='2'/%3E%3Ccircle cx='9' cy='17' r='2'/%3E%3C/svg%3E\")}\n.i-eye{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z'/%3E%3Ccircle cx='12' cy='12' r='2.800'/%3E%3C/svg%3E\")}\n.i-open{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 18V7a2 2 0 0 1 2-2h4l2 2h5a2 2 0 0 1 2 2v1'/%3E%3Cpath d='M4 18l2.600-7.200H22L19.300 18a1.500 1.500 0 0 1-1.400 1H5a1 1 0 0 1-1-1z'/%3E%3C/svg%3E\")}\n.i-ruler{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.500 12h17M3.500 12l3-3M3.500 12l3 3M20.500 12l-3-3M20.500 12l-3 3'/%3E%3C/svg%3E\")}\n.i-chart{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 4v16h16'/%3E%3Cpath d='M8 16v-4M12.500 16V8M17 16v-6'/%3E%3C/svg%3E\")}\n.i-terminal{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.500' y='4.500' width='17' height='15' rx='3'/%3E%3Cpath d='M7.500 9.500l3 2.500-3 2.500M12.500 15h4'/%3E%3C/svg%3E\")}\n.i-server{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='4' y='4' width='16' height='7' rx='2'/%3E%3Crect x='4' y='13' width='16' height='7' rx='2'/%3E%3Cpath d='M8 7.500h.01M8 16.500h.01'/%3E%3C/svg%3E\")}\n.i-flask{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 3v6.500L4.600 17.400A2.400 2.400 0 0 0 6.700 21h10.600a2.400 2.400 0 0 0 2.100-3.600L15 9.500V3M8 3h8M7 15h10'/%3E%3C/svg%3E\")}\n.i-pm{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 4v9M7.5 8.500h9M7.500 19h9'/%3E%3C/svg%3E\")}\n.i-apps{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='6.500' cy='6.500' r='2.500'/%3E%3Ccircle cx='17.500' cy='6.500' r='2.500'/%3E%3Ccircle cx='6.500' cy='17.500' r='2.500'/%3E%3Ccircle cx='17.500' cy='17.500' r='2.500'/%3E%3C/svg%3E\")}\n.i-graph{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='6' cy='7.500' r='2.600'/%3E%3Ccircle cx='18' cy='6' r='2.600'/%3E%3Ccircle cx='12.500' cy='18' r='2.600'/%3E%3Cpath d='M8.600 7.200l6.800-.850M7.200 9.800l4 5.900M16.900 8.400l-3.300 7.200'/%3E%3C/svg%3E\")}\n.i-camera{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 8.500A1.500 1.500 0 0 1 5.500 7H8l1.500-2.500h5L16 7h2.500A1.500 1.500 0 0 1 20 8.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500z'/%3E%3Ccircle cx='12' cy='12.800' r='3.400'/%3E%3C/svg%3E\")}\n.i-image{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.500' y='5' width='17' height='14' rx='2'/%3E%3Cpath d='M4 16.500l4.700-4.700 3.600 3.600 2.200-2.200 5.500 5.300'/%3E%3Ccircle cx='15.500' cy='9.300' r='1.300'/%3E%3C/svg%3E\")}\n.i-clock{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='8.500'/%3E%3Cpath d='M12 7v5l3.500 2'/%3E%3C/svg%3E\")}\n.i-paste{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 5H7a1.500 1.500 0 0 0-1.500 1.500v12A1.500 1.500 0 0 0 7 20h10a1.500 1.500 0 0 0 1.500-1.500v-12A1.500 1.500 0 0 0 17 5h-2'/%3E%3Crect x='9' y='3.500' width='6' height='3.500' rx='1'/%3E%3Cpath d='M9 11.500h6M9 15h4'/%3E%3C/svg%3E\")}\n.i-text{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 7V5h16v2M12 5v14M9 19h6'/%3E%3C/svg%3E\")}\n.i-chev{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6.500 9.500l5.500 5.500 5.500-5.500'/%3E%3C/svg%3E\")}\n.i-layers{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 4l8.500 4.500L12 13 3.500 8.500zM4 12.500l8 4.300 8-4.300M4 16.300l8 4.300 8-4.300'/%3E%3C/svg%3E\")}\n.i-atom{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='1.800'/%3E%3Cellipse cx='12' cy='12' rx='9' ry='3.800' transform='rotate(35 12 12)'/%3E%3Cellipse cx='12' cy='12' rx='9' ry='3.800' transform='rotate(-35 12 12)'/%3E%3C/svg%3E\")}\n.i-bookmark{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 4.500h10v15.500l-5-4-5 4z'/%3E%3C/svg%3E\")}\n.i-github{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9.500 20v-3c-3 .9-4.200-1-4.800-2.200M14.500 20.200v-3.100c0-1 .1-1.500-.5-2.100 2.700-.3 5-1.400 5-5.300 0-1.200-.4-2.200-1.100-3 .1-.4.400-1.500-.1-2.900 0 0-1-.3-3.200 1.200a11 11 0 0 0-5.700 0C6.700 3.500 5.700 3.800 5.700 3.800c-.5 1.400-.2 2.500-.1 2.900-.7.8-1.100 1.800-1.100 3 0 3.900 2.300 5 5 5.300-.4.400-.6 1-.6 1.800'/%3E%3C/svg%3E\")}\n.i-cut{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='6' cy='6.500' r='2.600'/%3E%3Ccircle cx='6' cy='17.500' r='2.600'/%3E%3Cpath d='M8.200 8L20 17.500M8.200 16L20 6.500'/%3E%3C/svg%3E\")}\n.i-user{--i:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='8.2' r='3.7'/%3E%3Cpath d='M4.8 20c.5-3.900 3.500-6.200 7.200-6.200s6.700 2.300 7.200 6.200'/%3E%3C/svg%3E\")}\n:root{--i-folder:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.500 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z'/%3E%3C/svg%3E\")}\nhtml[data-look] .star-on{color:var(--t-gold)!important}\nhtml[data-desk]{--desk:38px}\nhtml[data-desk] body{padding-top:var(--desk)!important}\n#deskBar{position:fixed;top:0;left:0;right:0;height:var(--desk);z-index:20;display:flex;align-items:center;gap:8px;padding:0 max(150px,calc(100vw - env(titlebar-area-x,0px) - env(titlebar-area-width,calc(100vw - 150px)) + 12px)) 0 12px;-webkit-app-region:drag;app-region:drag;user-select:none;color:var(--t-muted);font-size:.8rem}\n#deskBar button{-webkit-app-region:no-drag;app-region:no-drag;border:0;background:none;color:inherit;font:inherit;cursor:pointer;border-radius:9px;height:28px;padding:0 9px;display:inline-flex;align-items:center}\n@media (hover:hover){#deskBar button:hover:not(:disabled){background:var(--g-clear);color:var(--t-ink)}}#deskBar button:disabled{opacity:.3;cursor:default}\n#deskBar .i{width:17px;height:17px}#deskBar .db-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n#deskBar .db-s::before{content:'';width:7px;height:7px;border-radius:50%;background:var(--t-green);margin-right:7px}#deskBar .db-s.bad{color:var(--t-gold)}#deskBar .db-s.bad::before{background:var(--t-gold)}#deskBar [hidden]{display:none}\n@media (min-width:900px){html[data-look][data-desk] nav#nav{top:calc(var(--desk) + 8px)}}\nhtml[data-desk] .sx-toast{top:calc(var(--desk,0px) + 12px)}\nhtml,html *{-webkit-tap-highlight-color:transparent!important}\nhtml[data-touch] :focus-visible:not(input:not([type=checkbox],[type=radio],[type=range]),textarea,select,[contenteditable]){outline:none!important}\n@keyframes mo-in{from{opacity:.6}}\nhtml[data-look] dialog[open]:not(.pm-back,.lk-pop){animation:mo-in .09s cubic-bezier(.05,.8,.3,1)}\n@media (prefers-reduced-motion:reduce){html[data-look] *,html[data-look] *::before,html[data-look] *::after{animation:none!important;transition:none!important}}\n@media (prefers-reduced-transparency:reduce){html[data-look]:root{--g-frost:var(--t-raised);--g-fill:var(--t-surface);--g-blur:none;--n-blur:none}}";

  /* the landscape at the foot of every page: ridges that fade into mist, each one hiding what is behind it.
     Drawn once per palette as an SVG, so it costs nothing to scroll over. */
  var RIDGES = [
    "M0 214L70 168L118 190L196 112L262 168L318 138L402 206L470 158L540 196L610 128L690 190L748 160L836 214L900 176L960 204V420H0Z",
    "M0 262L84 220L150 250L236 186L300 236L352 206L436 262L520 172L604 246L660 216L742 268L820 210L890 252L960 226V420H0Z",
    "M0 318L96 276L170 306L270 250L352 304L430 272L524 322L622 262L700 310L786 280L870 322L960 288V420H0Z",
    "M0 372L120 338L216 362L330 322L446 368L560 332L668 370L780 336L872 366L960 346V420H0Z"];
  /* the ascent line, on the highest summit of the second ridge; the ridges in front hide its foot (src/lib/logo.json) */
  var LAND_ROUTE = "M560.7 339.6L543.5 337L520.8 333.2L501.7 329.4L491 326.7L481.9 324.1L478 322.7L471.5 320L468.9 318.6L465 315.9L463.7 314.6L462.8 313.4L462.2 312.4L462 311.3L462 310.3L462.2 309.1L462.8 307.7L463.7 306.1L465.1 304.4L466.9 302.5L471.7 298.5L477.7 294.9L484.6 291.9L488.3 290.5L496.1 288.1L508.3 285L531.7 279.6L541.6 276.6L547.1 274.2L549.5 272.9L551.6 271.3L553.3 269.6L554.7 267.6L555.6 265.4L555.9 263L555.7 260.4L555 257.8L553.7 255.1L552.2 252.9L550.5 251L548.6 249.3L544.4 246.5L542 245.2L537.2 243.2L532 241.4L517 237L510.7 234.6L507.3 232.7L505.9 231.7L503.9 229.3L503.3 228L502.9 226.5L502.7 224.9L502.9 223L503.3 220.9L505.2 215.9L507.7 211.8L513.1 205.5L515.4 202.4L517.5 198.6L519.2 194L520 190.2L520.6 185.8L520.9 178L520.8 175L519.2 175L519.2 180.8L518.8 185.7L518.2 189.9L516.8 195L515.6 197.8L513.6 201.2L511.4 204.1L505.8 210.4L504.4 212.5L503 214.9L500.9 220.1L500.3 222.6L500 224.8L500.2 227L500.7 228.9L501.5 230.7L502.7 232.3L504 233.8L505.6 235.1L509.4 237.3L516 240L531 244.7L535.9 246.4L540.4 248.5L544.5 250.9L547.8 253.7L549.2 255.3L550.3 256.9L551.3 259.2L551.8 261.1L551.9 262.8L551.6 264.3L551.1 265.6L550.1 266.9L548.9 268.1L547.2 269.3L545.2 270.4L540.1 272.5L530.6 275.1L503 280.9L490.6 284L482.7 286.6L478.8 288.1L471.7 291.5L468.3 293.5L465.3 295.8L462.7 298.1L460.5 300.3L458.7 302.5L457.2 304.8L456.2 307.1L455.6 309.6L455.6 312.1L456.2 314.5L457.2 316.8L458.7 318.9L460.6 320.8L462.9 322.6L465.5 324.4L471.8 327.6L475.6 329.2L484.2 332.2L494.3 335.2L506 338.1L526.5 342.5L559.3 348.4Z";
  function land(tk, m, neon) {
    var d = m === "dark", c = [tk.grad3, tk.grad2, tk.grad1, tk.grad2],
      top = d ? (neon ? [.1, .085, .07, .05] : [.125, .15, .115, .085]) : neon ? [.2, .2, .18, .13] : [.13, .15, .14, .1], low = d ? (neon ? [0, 0, 0, 0] : [.025, .045, .045, .045]) : [.02, .035, .04, .05];
    /* the light on a crest: three strokes of one line, wide and faint to thin and bright */
    var lit = function (p, i) {
      var k = [.26, .5, .4, .24][i];
      return [[9, .1], [4, .22], [1.3, 1]].map(function (s) { return "<path d='" + p.replace(/V420H0Z$/, "") + "' fill='none' stroke='url(#s)' stroke-linejoin='round' stroke-width='" + s[0] + "' stroke-opacity='" + (k * s[1]).toFixed(3) + "'/>"; }).join("");
    };
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 960 420' preserveAspectRatio='xMidYMax slice'><defs>" + RIDGES.map(function (_, i) {
      return "<linearGradient id='r" + i + "' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='" + mix(tk.bg, c[i], top[i]) + "'/><stop offset='" + [.62, .6, .62, .9][i] + "' stop-color='" + mix(tk.bg, c[i], low[i]) + "'/></linearGradient>";
    }).join("") + (neon ? "<linearGradient id='s' gradientUnits='userSpaceOnUse' x1='0' y1='0' x2='960' y2='0'><stop offset='0' stop-color='" + tk.grad1 + "'/><stop offset='.5' stop-color='" + tk.grad2 + "'/><stop offset='1' stop-color='" + tk.grad3 + "'/></linearGradient>" : "") + "</defs>" + RIDGES.map(function (p, i) {
      return "<path d='" + p + "' fill='url(#r" + i + ")'/>" + (neon ? lit(p, i) : "") + (i === 1 ? "<path d='" + LAND_ROUTE + "' fill='" + mix(tk.bg, neon ? tk.accent : tk.grad2, neon ? (d ? .5 : .55) : d ? .28 : .34) + "'/>" : "");
    }).join("") + "</svg>";
    return "url(\"data:image/svg+xml," + encodeURIComponent(svg) + "\")";
  }
  /* the SciAscent mark as a mask, for empty lists (src/lib/logo.json, put in by build.py) */
  var MARK = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='12.6 12.7 96.9 69.1'%3E%3Cg stroke='%23000' stroke-width='1.6' stroke-linejoin='round'%3E%3Cpath d='M43.6 13.5H56.4a2.6 2.6 0 0 1 0 5.2H56V30L69.2 52L60.4 60.2L55.2 52.6L50 60.4L44.8 52.6L39.6 60.2L30.8 52L44 30V18.7H43.6a2.6 2.6 0 0 1 0-5.2Z'/%3E%3C/g%3E%3Cpath d='M15.71 75.59L15.23 76.48L14.91 77.21L14.69 77.97L14.6 78.78L14.67 79.39L14.96 80.16L15.42 80.72L16.01 81.14L16.77 81.46L17.55 81.65L18.36 81.76L19.4 81.8L39.13 81.8L39.05 81.53L39.14 81.39L41.65 80.69L45.42 79.73L54.62 77.59L57.44 76.85L59.02 76.36L60.3 75.87L61.23 75.42L61.59 75.18L61 74.85L59.89 74.44L57.67 73.88L55.03 73.41L48.61 72.43L46.22 71.91L44.86 71.46L44.24 71.18L43.66 70.82L43.13 70.34L42.69 69.66L42.49 68.84L42.57 68.07L42.76 67.56L42.98 67.16L43.48 66.53L44.05 66.02L44.62 65.63L46.26 64.67L47.19 63.97L47.77 63.31L48.11 62.76L48.33 62.26L45.47 57.96L45.16 57.68L44.96 57.62L44.65 57.61L44.36 57.73L44.2 57.87L39.39 64.9L27.76 57.13L27.36 57L26.94 57.09L26.63 57.39ZM102.65 81.8L103.69 81.76L104.5 81.65L105.28 81.46L106.04 81.14L106.62 80.71L107.07 80.15L107.35 79.38L107.41 78.77L107.32 78.09L107.06 77.2L106.7 76.4L106.23 75.58L90.27 49.84L90.02 49.48L89.58 49.01L89.2 48.77L88.84 48.64L88.34 48.61L87.78 48.78L87.35 49.06L86.85 49.6L77.39 64.09L73.37 57.39L73.15 57.15L72.86 57.02L72.53 57.01L72.24 57.13L60.61 64.9L55.86 57.95L55.72 57.79L55.45 57.64L55.04 57.62L54.75 57.74L54.53 57.96L50 64.76L49.98 64.72L49.36 65.55L48.74 66.18L48.1 66.71L46.18 68L45.6 68.48L46.41 68.76L46.97 68.89L48.33 69.14L49.94 69.35L57.39 70.13L59.22 70.41L60.93 70.78L62.5 71.28L63.24 71.61L63.93 72.02L64.56 72.52L65.16 73.2L65.58 74.04L65.78 74.88L65.77 75.8L65.52 76.68L65.12 77.39L64.61 78L64.05 78.5L63.45 78.94L62.07 79.71L59.67 80.72L56.42 81.8Z'/%3E%3C/svg%3E\")";

  /* the colours at the top and bottom edge of the page, for the phone's bars */
  function mix(a, b, w) {
    var h = function (x) { return [1, 3, 5].map(function (i) { return parseInt(x.substr(i, 2), 16); }); }, p = h(a), q = h(b);
    return "#" + p.map(function (v, i) { return ("0" + Math.round(v + (q[i] - v) * w).toString(16)).slice(-2); }).join("");
  }
  function edges(tk, m) {
    var d = m === "dark";
    return d ? { top: tk.bg, bottom: tk.bg } : { top: mix(tk.bg, mix(tk.grad2, tk.grad3, .35), .05), bottom: mix(tk.bg, tk.grad2, .05) };
  }
  function apply(doc, t) {
    doc = doc || D; t = t || read();
    var m = resolve(t), look = lookOf(t), el = doc.getElementById("suite-theme"), c = css(t), root = doc.documentElement;
    if (!el) { el = doc.createElement("style"); el.id = "suite-theme"; (doc.head || root).appendChild(el); }
    if (el.textContent !== c) el.textContent = c;
    if (root.getAttribute("data-theme") !== m) root.setAttribute("data-theme", m);
    root.setAttribute("data-mode", m);
    if (root.getAttribute("data-palette") !== t.palette) root.setAttribute("data-palette", t.palette);
    if (root.getAttribute("data-look") !== look) root.setAttribute("data-look", look);
    placeNeon(doc);
    var tk = tokens(t), eg = edges(tk, m);
    var tc = doc.querySelector('meta[name="theme-color"]'); if (tc) tc.setAttribute("content", eg.top);
    var cs = doc.querySelector('meta[name="color-scheme"]'); if (cs) cs.setAttribute("content", m);
    if (droid && doc === D && W.top === W) {
      try { droid.setBars(eg.top, eg.bottom, m === "light"); } catch (e) { /* older app version */ }
    }
    if (desk && doc === D && W.top === W) desk.bars(eg.top, tk.muted, m);
  }
  /* the neon rules go last in <head> (once the page's own styles are in) so they win ties */
  function placeNeon(doc) {
    var n = doc.getElementById("suite-neon");
    if (!n) { n = doc.createElement("style"); n.id = "suite-neon"; n.textContent = NEON; }
    var head = doc.head || doc.documentElement;
    if (n.parentNode !== head || n !== head.lastElementChild) head.appendChild(n);
  }
  var themeL = listeners();
  function set(t) {
    var own = ownOf(t.own), v = { mode: /^(dark|light|system)$/.test(t.mode) ? t.mode : DEF.mode, palette: (t.palette === "own" && own) || PALETTES[t.palette] ? t.palette : DEF.palette, v: 2 };
    if (own) v.own = own;
    LS.set(KEY, JSON.stringify(v));
    apply(D, v); themeL.fire(v);
    return v;
  }
  W.SuiteTheme = { KEY: KEY, DEFAULT: DEF, NEUTRAL: NEUTRAL.classic, NEUTRALS: NEUTRAL, PALETTES: PALETTES, OWN: OWN0, own: ownPalette, contrast: contrast, read: read, resolve: resolve,
    look: function () { return lookOf(read()); }, tokens: tokens, css: css, apply: apply, set: set, onChange: themeL.add };

  /* ======================================================================== small UI kit
     used by the app chooser, the passphrase sheet and the privacy notices, so they look the
     same in every page without depending on the page's own styles */
  var KIT = ".sx-dlg{border:0;padding:0;width:100%;max-width:520px;margin:auto auto 0;border-radius:22px 22px 0 0;max-height:94vh;max-height:94dvh;overflow:auto;color:var(--t-ink,#F7F8FC);background:var(--t-raised,#0A0A0C);font-family:var(--t-font,Roboto,system-ui,sans-serif)}" +
    "@media (min-width:600px){.sx-dlg{margin:auto;border-radius:22px}}" +
    ".sx-dlg::backdrop{background:var(--t-backdrop,rgba(0,0,0,.72))}" +
    ".sx-in{padding:22px 20px calc(20px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px}" +
    ".sx-in h2{margin:0;font:600 1.3rem/1.2 var(--t-display,Roboto,sans-serif)}.sx-in p{margin:0;color:var(--t-muted,#B7B9C4);font-size:.9rem;line-height:1.45}" +
    ".sx-opt{display:flex;flex-direction:column;gap:4px;text-align:left;width:100%;border-radius:16px;padding:14px 16px;cursor:pointer;color:inherit;font:inherit;background:var(--t-surface,#0B0B0D);border:1.5px solid var(--t-line,#26262B)}" +
    ".sx-opt b{font:600 1.05rem/1.2 var(--t-display,Roboto,sans-serif);display:flex;align-items:center;gap:8px}.sx-opt span{color:var(--t-muted,#B7B9C4);font-size:.85rem;line-height:1.4}" +
    ".sx-opt[aria-checked='true']{border-color:var(--t-accent,#4FE8FF);box-shadow:0 0 0 3px rgba(var(--t-glow-rgb,46,242,255),.18),0 0 26px -8px rgba(var(--t-glow-rgb,46,242,255),.6)}" +
    ".sx-opt i{width:10px;height:10px;border-radius:50%;flex:0 0 auto;background:var(--c)}" +
    ".sx-row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:4px}" +
    ".sx-btn{border:0;border-radius:12px;padding:12px 18px;min-height:48px;font:inherit;cursor:pointer;color:var(--t-ink,#F7F8FC);background:var(--t-surface,#0B0B0D)}" +
    ".sx-btn.pri{font-weight:700;color:var(--t-on-grad,#000000);background:linear-gradient(90deg,var(--t-grad1,#2EF2FF),var(--t-grad2,#5B7CFF),var(--t-grad3,#B44DFF));box-shadow:0 6px 22px -8px rgba(var(--t-glow-rgb,46,242,255),.55)}" +
    ".sx-in label{display:flex;flex-direction:column;gap:6px;font-size:.85rem;color:var(--t-muted,#B7B9C4)}" +
    ".sx-in input{background:var(--t-field,#070708);border:1px solid var(--t-line,#26262B);border-radius:12px;padding:12px;min-height:48px;color:var(--t-ink,#F7F8FC);font:inherit}" +
    ".sx-in input:focus{outline:none;border-color:var(--t-accent,#4FE8FF);box-shadow:0 0 0 3px rgba(var(--t-glow-rgb,46,242,255),.2)}" +
    ".sx-err{color:var(--t-danger,#FF4D6D)!important;min-height:1.2em}" +
    ".sx-toast{position:fixed;left:50%;top:calc(12px + env(safe-area-inset-top,0px));transform:translate(-50%,-140%);z-index:2147483000;max-width:92vw;padding:10px 14px;border-radius:14px;font:500 .88rem/1.35 var(--t-font,Roboto,system-ui,sans-serif);color:var(--t-ink,#F7F8FC);background:var(--t-glass,rgba(8,8,10,.86));border:1px solid var(--t-edge,#3C3C44);box-shadow:0 10px 30px -10px rgba(0,0,0,.7);transition:transform .25s cubic-bezier(.2,.8,.2,1);display:flex;gap:10px;align-items:center}" +
    ".sx-toast.on{transform:translate(-50%,0)}.sx-toast i{width:8px;height:8px;border-radius:50%;background:var(--t-gold,#FFD23D);box-shadow:0 0 10px var(--t-gold,#FFD23D);flex:0 0 auto}";
  function kit(doc) {
    doc = doc || D;
    if (!doc.getElementById("suite-kit")) { var s = doc.createElement("style"); s.id = "suite-kit"; s.textContent = KIT; (doc.head || doc.documentElement).appendChild(s); }
  }
  function sheet(html, doc) {
    doc = doc || D; kit(doc);
    var d = doc.createElement("dialog"); d.className = "sx-dlg"; d.innerHTML = '<div class="sx-in">' + html + "</div>";
    doc.body.appendChild(d);
    d.addEventListener("close", function () { setTimeout(function () { d.remove(); }, 50); });
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
    return d;
  }
  var toastT = null;
  /* act: {label, run}, a button such as Undo */
  function notice(msg, doc, tone, act) {
    try {
      doc = doc || D; if (!doc.body) return; kit(doc);
      var t = doc.getElementById("sx-toast");
      if (!t) { t = doc.createElement("div"); t.id = "sx-toast"; t.className = "sx-toast"; t.setAttribute("role", "status"); doc.body.appendChild(t); }
      t.innerHTML = (tone === "ok" ? '<i style="background:var(--t-green);box-shadow:0 0 10px var(--t-green)"></i>' : "<i></i>") + "<span>" + esc(msg) + "</span>";
      if (act) { var b = doc.createElement("button"); b.type = "button"; b.textContent = act.label; b.style.cssText = "border:0;background:none;color:var(--t-accent);font:inherit;font-weight:600;padding:8px 6px;margin:-8px -6px -8px 2px;min-height:40px;cursor:pointer"; b.addEventListener("click", function () { t.classList.remove("on"); act.run(); }); t.appendChild(b); }
      requestAnimationFrame(function () { t.classList.add("on"); });
      clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("on"); }, act ? 7000 : 3600);
    } catch (e) { /* no UI here */ }
  }

  W.SuiteKit = { sheet: sheet, notice: notice, esc: esc };

  /* page state the design layer reacts to:
     data-framed   an app inside a suite page, so it leaves room for the dock floating over it
     data-scrolled the title bar turns to frosted glass
     data-sheet    (on the outermost page) a sheet is open somewhere, so the dock steps aside */
  (function () {
    var root = D.documentElement, up = null;
    try { if (W.parent !== W && W.parent.document.body && W.parent.document.body.classList.contains("suite-shell")) { root.setAttribute("data-framed", ""); up = W.parent.document.documentElement; } } catch (e) { /* framed elsewhere */ }
    D.addEventListener("scroll", function (e) {
      var t = e.target, y = t === D ? (D.scrollingElement || root).scrollTop : t.classList && t.classList.contains("scroller") ? t.scrollTop : -1;
      if (y < 0) return;
      if (y > 30) root.setAttribute("data-scrolled", ""); else if (y < 8) root.removeAttribute("data-scrolled");
    }, { capture: true, passive: true });
    var host = up || root, was = false;
    function look() { var on = !!D.querySelector("dialog[open]:not(.pm-back):not(.lk-pop)"); if (on === was) return;
      if (up && W.parent.suiteSheet) { was = on; W.parent.suiteSheet(); return; } was = on; if (on) host.setAttribute("data-sheet", ""); else host.removeAttribute("data-sheet"); }
    D.addEventListener("DOMContentLoaded", function () { if (W.MutationObserver) new MutationObserver(look).observe(D.body, { attributes: true, attributeFilter: ["open"], childList: true, subtree: true }); });
    W.addEventListener("pagehide", function () { if (was) host.removeAttribute("data-sheet"); });
  })();

  /* ======================================================================== motion.js: a new screen is there at once, and only settles in
     SuiteMotion.show(el)    el goes from .6 to full strength in less than a tenth of a second
     The screen that is left is gone in the same frame, nothing slides, and no script ever waits for this: a tap is answered by the next
     picture the device draws. Before (5.6.0) the old one faded first and pages were carried over by the browser, and every switch took
     100 to 300 ms longer on a slow processor. Nothing fades on a device that asks for less motion. */
  W.SuiteMotion = (function () {
    var root = D.documentElement, calm = function () { return !root.animate || !!(W.matchMedia && W.matchMedia("(prefers-reduced-motion:reduce)").matches); };
    function show(el) { if (!el || calm()) return null; if (el._mo) el._mo.cancel(); return el._mo = el.animate([{ opacity: .6 }, { opacity: 1 }], { duration: 90, easing: "cubic-bezier(.05,.8,.3,1)" }); }

    /* A ring around what has the focus is for the keyboard. After a finger or a mouse there is none, also not on what a script puts the focus on (the first button of a sheet) */
    var mark = function (on) { if (on !== root.hasAttribute("data-touch")) root.toggleAttribute("data-touch", on); };
    mark(!!(W.matchMedia && W.matchMedia("(pointer:coarse)").matches));
    D.addEventListener("pointerdown", function () { mark(true); }, { capture: true, passive: true });
    D.addEventListener("keydown", function (e) { if (/^(Tab|Arrow|Enter| |Home|End|Page)/.test(e.key) && !(e.target.closest && e.target.closest("input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,[contenteditable]") && e.key !== "Tab")) mark(false); }, true);
    return { show: show, calm: calm };
  })();

  /* ======================================================================== 2. PRIVACY */
  var PRKEY = "suite.privacy", LOGKEY = "privacy.log", LOG_MAX = 250, LOG_DAYS = 30;
  var SERVICES = {
    crossref: { name: "Crossref", hosts: ["api.crossref.org"], gets: "DOIs and the title words you search for", used: "Paper library, Main" },
    openalex: { name: "OpenAlex", hosts: ["api.openalex.org"], gets: "radar topics, names of authors you look for, author IDs, journal names and your API key", used: "Radar, citations, journal selector" },
    rcsb: { name: "RCSB PDB", hosts: ["search.rcsb.org", "data.rcsb.org", "files.rcsb.org", "models.rcsb.org"], gets: "PDB IDs, keywords and EC numbers", used: "Viewer, watcher" },
    uniprot: { name: "UniProt", hosts: ["rest.uniprot.org"], gets: "accessions, keywords and sequences you search", used: "Watcher" },
    alphafold: { name: "AlphaFold DB", hosts: ["alphafold.ebi.ac.uk"], gets: "UniProt accessions", used: "Viewer" },
    pubchem: { name: "PubChem", hosts: ["pubchem.ncbi.nlm.nih.gov"], gets: "compound names and CIDs", used: "Viewer, calculators, inventory" },
    github: { name: "GitHub", hosts: ["api.github.com"], gets: "your backups, for your own private repository, and only after you connect it", used: "Backup, HPC tracker" },
    reports: { name: "Problem reports", hosts: ["report.sciascent.workers.dev"], gets: "what you write in a report to the maker of SciAscent, only when you press Send", used: "Report a problem" },
    updates: { name: "Updates", hosts: ["sciascent.github.io"], gets: "only the question whether there is a newer version, once a day", used: "Main" }
  };
  function prSettings() {
    var v = LS.json(PRKEY, null); v = v && typeof v === "object" ? v : {};
    return { offline: !!v.offline, off: v.off && typeof v.off === "object" ? v.off : {}, log: v.log !== false };
  }
  var prL = listeners();
  function prSave(p) { LS.set(PRKEY, JSON.stringify({ offline: !!p.offline, off: p.off || {}, log: p.log !== false })); if (!p.log) LS.del(LOGKEY); prL.fire(p); }
  function serviceOf(host) {
    for (var k in SERVICES) if (SERVICES[k].hosts.indexOf(host) >= 0) return k;
    return null;
  }
  /* never write keys, emails or tokens into the log */
  function redact(u) {
    try {
      var x = new URL(u);
      ["api_key", "apikey", "key", "mailto", "email", "token"].forEach(function (p) { if (x.searchParams.has(p)) x.searchParams.set(p, "…"); });
      var s = x.pathname + (x.search ? decodeURIComponent(x.search.replace(/\+/g, " ")) : "");
      return s.length > 300 ? s.slice(0, 300) + "…" : s;
    } catch (e) { return ""; }
  }
  var pending = [], flushT = null;
  function logIt(e) {
    if (!prSettings().log) return;
    pending.push(e);
    clearTimeout(flushT); flushT = setTimeout(flushLog, 800);
  }
  function flushLog() {
    if (!pending.length) return;
    var L = LS.json(LOGKEY, []); if (!Array.isArray(L)) L = [];
    var cut = Date.now() - LOG_DAYS * 864e5;
    L = L.concat(pending).filter(function (x) { return x && x.t > cut; });
    if (L.length > LOG_MAX) L = L.slice(L.length - LOG_MAX);
    pending = [];
    LS.set(LOGKEY, JSON.stringify(L));
  }
  W.addEventListener("pagehide", flushLog);
  function where() { try { return (W.top !== W && D.title) ? D.title : (D.title || ""); } catch (e) { return ""; } }
  /* decide about one request: null to let it go, or the reason it is refused */
  function verdict(url) {
    var u; try { u = new URL(url, location.href); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    var selfOrigin = self.origin && self.origin !== "null" ? self.origin : location.origin;
    if (u.origin === selfOrigin || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) {
      /* the app's own relay (serve_apps.py, the Android app) fetches ?url=... for the page: judge that address */
      if (u.pathname === "/api/relay" && u.searchParams.get("url")) { var r = verdict(u.searchParams.get("url")); if (r && r.rec) r.rec.via = "relay"; return r; }
      return null;
    }
    var p = prSettings(), svc = serviceOf(u.hostname);
    var rec = { t: Date.now(), svc: svc || "other", host: u.hostname, path: redact(u.href), app: where() };
    if (p.offline) { rec.st = "blocked"; logIt(rec); return { msg: "Offline mode is on: no lookups leave this device. Turn it off in Settings, Privacy.", rec: rec }; }
    if (svc && p.off[svc]) { rec.st = "blocked"; logIt(rec); return { msg: SERVICES[svc].name + " is switched off in Settings, Privacy.", rec: rec }; }
    if (!svc) { rec.st = "blocked"; logIt(rec); return { msg: u.hostname + " is not on the list of services this app may contact.", rec: rec }; }
    return { ok: true, rec: rec };
  }
  var nativeFetch = W.fetch ? W.fetch.bind(W) : null;
  if (nativeFetch) {
    W.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : String(input);
      var v = verdict(url);
      if (!v) return nativeFetch(input, init);
      if (!v.ok) { notice(v.msg); var err = new TypeError(v.msg); err.blocked = true; return Promise.reject(err); }
      var rec = v.rec;
      return nativeFetch(input, init).then(function (r) { rec.st = r.status; logIt(rec); return r; },
        function (e) { rec.st = e && e.name === "AbortError" ? "aborted" : "failed"; logIt(rec); throw e; });
    };
  }
  if (W.XMLHttpRequest) {
    var XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, url) { this.__sv = verdict(url); return XO.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () {
      var v = this.__sv, x = this;
      if (v && !v.ok) { notice(v.msg); setTimeout(function () { try { x.abort(); } catch (e) { /* gone */ } x.dispatchEvent(new Event("error")); }, 0); return; }
      if (v && v.ok) x.addEventListener("loadend", function () { v.rec.st = x.status || "failed"; logIt(v.rec); });
      return XS.apply(this, arguments);
    };
  }
  W.SuitePrivacy = {
    SERVICES: SERVICES, KEY: PRKEY, LOGKEY: LOGKEY,
    read: prSettings, save: prSave, onChange: prL.add,
    log: function () { flushLog(); var L = LS.json(LOGKEY, []); return Array.isArray(L) ? L : []; },
    clearLog: function () { pending = []; LS.del(LOGKEY); },
    allowed: function (svc) { var p = prSettings(); return !p.offline && !p.off[svc]; },
    notice: notice
  };

  /* ======================================================================== 3. BACKUP ENCRYPTION */
  var LKEY = "suite.lock", IDB = "suite-lock", ITER = 310000;
  var subtle = W.crypto && W.crypto.subtle ? W.crypto.subtle : null;
  var b64 = function (buf) { var s = "", a = new Uint8Array(buf); for (var i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  var unb64 = function (s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  function idb(mode, fn) {
    return new Promise(function (res, rej) {
      if (!W.indexedDB) { rej(new Error("IndexedDB is not available")); return; }
      var r = indexedDB.open(IDB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("keys"); };
      r.onerror = function () { rej(r.error); };
      r.onsuccess = function () {
        var db = r.result, tx = db.transaction("keys", mode), st = tx.objectStore("keys"), out;
        var q = fn(st); if (q) q.onsuccess = function () { out = q.result; };
        tx.oncomplete = function () { db.close(); res(out); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      };
    });
  }
  function derive(pass, salt, iter) {
    return subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  var lockState = function () { var v = LS.json(LKEY, null); return v && v.on && v.id ? v : null; };
  var keyCache = {};
  function storedKey(id) {
    if (keyCache[id]) return Promise.resolve(keyCache[id]);
    return idb("readonly", function (st) { return st.get(id); }).then(function (k) { if (k) keyCache[id] = k; return k || null; });
  }
  function seal(payload) {
    var L = lockState(); if (!L || !subtle) return Promise.resolve(payload);
    return storedKey(L.id).then(function (key) {
      if (!key) throw new Error("The backup key is missing on this device. Set the passphrase again in Settings, Privacy.");
      var iv = W.crypto.getRandomValues(new Uint8Array(12));
      var clear = new TextEncoder().encode(JSON.stringify(payload));
      return subtle.encrypt({ name: "AES-GCM", iv: iv }, key, clear).then(function (ct) {
        return { format: "suite-backup-sealed", version: 1, suite: payload.suite, suiteTitle: payload.suiteTitle, app: payload.app, label: payload.label,
          saved: payload.saved, inner: payload.format, key: { id: L.id, kdf: "PBKDF2-SHA256", iter: L.iter, salt: L.salt },
          cipher: "AES-256-GCM", iv: b64(iv), data: b64(ct), json: {}, text: {} };
      });
    });
  }
  function askPass(doc, title, text) {
    return new Promise(function (res) {
      var d = sheet("<h2>" + esc(title) + "</h2><p>" + esc(text) + '</p><label>Passphrase<input type="password" autocomplete="current-password" data-p></label><p class="sx-err" data-e></p><div class="sx-row"><button type="button" class="sx-btn" data-x>Cancel</button><button type="button" class="sx-btn pri" data-ok>Unlock</button></div>', doc);
      var inp = d.querySelector("[data-p]"), got = false;
      setTimeout(function () { inp.focus(); }, 50);
      var ok = function () { if (!inp.value) return; got = true; d.close(); res(inp.value); };
      d.querySelector("[data-ok]").onclick = ok;
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); ok(); } });
      d.querySelector("[data-x]").onclick = function () { d.close(); };
      d.addEventListener("close", function () { if (!got) res(null); });
    });
  }
  function openSealed(doc) {
    if (!doc || doc.format !== "suite-backup-sealed") return Promise.resolve(doc);
    if (!subtle) return Promise.reject(new Error("This browser cannot decrypt backups"));
    var k = doc.key || {}, iv = unb64(doc.iv), data = unb64(doc.data);
    var tryKey = function (key) { return subtle.decrypt({ name: "AES-GCM", iv: iv }, key, data).then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); }); };
    return storedKey(k.id).then(function (key) {
      if (key) return tryKey(key);
      throw new Error("ask");
    }).catch(function () {
      var attempt = function (n) {
        return askPass(D, "Encrypted backup", "This file (" + (doc.label || doc.app || "backup") + ", " + String(doc.saved || "").slice(0, 10) + ") was encrypted with a backup passphrase. Type it to restore.").then(function (p) {
          if (p == null) throw new Error("Restore cancelled");
          return derive(p, unb64(k.salt), k.iter || ITER).then(function (key) { return tryKey(key).then(function (v) { keyCache[k.id] = key; return v; }); }).catch(function () {
            if (n >= 2) throw new Error("Wrong passphrase");
            notice("That passphrase does not open this file"); return attempt(n + 1);
          });
        });
      };
      return attempt(0);
    });
  }
  /* the same without asking: null if the key of that file is not on this device */
  function openQuiet(doc) {
    if (!doc || doc.format !== "suite-backup-sealed") return Promise.resolve(doc);
    if (!subtle) return Promise.resolve(null);
    return storedKey((doc.key || {}).id).then(function (key) { return key ? subtle.decrypt({ name: "AES-GCM", iv: unb64(doc.iv) }, key, unb64(doc.data)).then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); }) : null; }, function () { return null; });
  }
  /* take over the passphrase another device encrypts with: right if it opens this file. New files here are encrypted with it too */
  function adopt(pass, doc) {
    var k = doc && doc.key || {}; if (!subtle || !k.id || !k.salt) return Promise.resolve(false);
    return derive(pass, unb64(k.salt), k.iter || ITER).then(function (key) {
      return subtle.decrypt({ name: "AES-GCM", iv: unb64(doc.iv) }, key, unb64(doc.data)).then(function () {
        return idb("readwrite", function (st) { return st.put(key, k.id); }).then(function () { keyCache[k.id] = key; LS.set(LKEY, JSON.stringify({ on: true, id: k.id, salt: k.salt, iter: k.iter || ITER, at: Date.now() })); return true; });
      }, function () { return false; });
    });
  }
  W.SuiteLock = !subtle ? null : {
    enabled: function () { return !!lockState(); },
    id: function () { var L = lockState(); return L ? L.id : ""; },
    state: lockState,
    seal: seal,
    open: openSealed,
    openQuiet: openQuiet,
    adopt: adopt,
    /* turn on (or change) with a new passphrase: a fresh salt and key id */
    enable: function (pass) {
      var salt = W.crypto.getRandomValues(new Uint8Array(16)), id = b64(W.crypto.getRandomValues(new Uint8Array(9))).replace(/[+/=]/g, "x");
      return derive(pass, salt, ITER).then(function (key) {
        return idb("readwrite", function (st) { return st.put(key, id); }).then(function () {
          keyCache[id] = key;
          LS.set(LKEY, JSON.stringify({ on: true, id: id, salt: b64(salt), iter: ITER, at: Date.now() }));
          return id;
        });
      });
    },
    /* check a passphrase against the current key (by sealing and opening a probe) */
    verify: function (pass) {
      var L = lockState(); if (!L) return Promise.resolve(false);
      return derive(pass, unb64(L.salt), L.iter).then(function (k2) {
        var iv = W.crypto.getRandomValues(new Uint8Array(12));
        return storedKey(L.id).then(function (k1) {
          if (!k1) return false;
          return subtle.encrypt({ name: "AES-GCM", iv: iv }, k1, new Uint8Array([1, 2, 3])).then(function (ct) {
            return subtle.decrypt({ name: "AES-GCM", iv: iv }, k2, ct).then(function () { return true; }, function () { return false; });
          });
        });
      });
    },
    disable: function () { var L = lockState(); LS.del(LKEY); if (L) idb("readwrite", function (st) { return st.delete(L.id); }).catch(function () {}); },
    askPass: askPass
  };

  /* ======================================================================== Android bridge */
  /* a WebView cannot save blob: or data: links, so hand them to the app instead */
  if (droid) {
    var isFile = function (a) {
      return !!a && a.hasAttribute && a.hasAttribute("download") && /^(blob:|data:)/.test(a.href || "");
    };
    var save = function (a) {
      var name = a.getAttribute("download") || "download";
      fetch(a.href).then(function (r) { return r.blob(); }).then(function (b) {
        var fr = new FileReader();
        fr.onload = function () {
          var s = String(fr.result);
          droid.saveFile(name, b.type || "application/octet-stream", s.slice(s.indexOf(",") + 1));
        };
        fr.onerror = function () { droid.toast("Could not save " + name); };
        fr.readAsDataURL(b);
      }).catch(function () { droid.toast("Could not save " + name); });
    };
    var nativeClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (isFile(this)) { save(this); return; }
      return nativeClick.apply(this, arguments);
    };
    D.addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
      if (isFile(a)) { e.preventDefault(); save(a); }
    }, true);
    /* navigator.clipboard is not dependable in a WebView either: copy through the app */
    if (droid.copy) {
      var writeText = function (text) {
        try {
          return droid.copy(String(text)) === false ? Promise.reject(new Error("too long to copy")) : Promise.resolve();
        } catch (e) { return Promise.reject(e); }
      };
      try {
        if (navigator.clipboard) navigator.clipboard.writeText = writeText;
        else Object.defineProperty(navigator, "clipboard", { value: { writeText: writeText }, configurable: true });
      } catch (e) { /* keep the WebView's own */ }
    }
    /* a web link inside an app frame would open the site inside the frame: open it in the
       browser instead, like every other web link (registered on window, so the apps' own click
       handlers run first and can still cancel it) */
    if (W.top !== W) {
      W.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button !== 0) return;
        var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
        if (!a || a.hasAttribute("download")) return;
        var t = (a.getAttribute("target") || "").toLowerCase();
        if (t && t !== "_self") return;
        var u;
        try { u = new URL(a.href); } catch (err) { return; }
        if (!/^(https?|mailto|tel):$/.test(u.protocol)) return;
        /* location.origin is "null" in the srcdoc app frames; self.origin is the real one */
        if (/^https?:$/.test(u.protocol) && u.origin === (self.origin || location.origin)) return;
        e.preventDefault();
        W.open(u.href, "_blank", "noopener,noreferrer");
      });
    }
  }
  /* ======================================================================== the computer app
     desktop/preload.js gives the page around everything a bridge, SuitesDesktop: {platform, host, version, bars(), ask(), share(), saved(), show(), ...}.
     The pages are the same as on a phone; what follows is what a window on a computer has instead: a strip at the top to hold
     it by, questions in windows of their own, files dropped or pasted anywhere, and where a download went. */
  if (desk) {
    if (W.top === W) D.documentElement.setAttribute("data-desk", desk.platform);
    /* Electron has no prompt(), and its confirm() can leave text fields without the keyboard */
    W.prompt = function (m, v) { var r = desk.ask("prompt", String(m == null ? "" : m), String(v == null ? "" : v), look()); return r == null ? null : r; };
    W.confirm = function (m) { return desk.ask("confirm", String(m == null ? "" : m), "", look()) === "ok"; };
    W.alert = function (m) { desk.ask("alert", String(m == null ? "" : m), "", look()); };
    var look = function () { var t = read(), k = tokens(t); return { mode: resolve(t), bg: k.raised, ink: k.ink, muted: k.muted, field: k.field, line: k.edge, accent: k.accent, g1: k.grad1, g2: k.grad2, g3: k.grad3, on: k["on-grad"] }; };

    /* pictures, links and text from outside: dropped on a window, or pasted where no text field is waiting for them. They go to Import, like a share on a phone */
    var inside = false, editable = function (e) { var t = e.target; return !!(t && t.closest && t.closest("input,textarea,select,[contenteditable]")); };
    W.addEventListener("dragstart", function () { inside = true; }, true); W.addEventListener("dragend", function () { inside = false; }, true);
    var takes = function (d) { var t = d ? [].slice.call(d.types) : []; return !inside && (t.indexOf("Files") >= 0 || t.indexOf("text/uri-list") >= 0 || t.indexOf("text/plain") >= 0); };
    W.addEventListener("dragover", function (e) { if (e.defaultPrevented || !takes(e.dataTransfer) || editable(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    W.addEventListener("drop", function (e) { if (e.defaultPrevented || !takes(e.dataTransfer) || editable(e)) return; e.preventDefault(); bring(e.dataTransfer); });
    W.addEventListener("paste", function (e) { if (e.defaultPrevented || editable(e) || D.querySelector("dialog[open]")) return; var d = e.clipboardData; if (!d || (!d.files.length && !d.getData("text/plain").trim())) return; e.preventDefault(); bring(d); });
    var bring = function (d) {
      var files = [].slice.call(d.files || []), text = files.length ? "" : (d.getData("text/uri-list").split("\n").filter(function (l) { return /^https?:/.test(l); })[0] || d.getData("text/plain") || "").trim(), pics = files.filter(function (f) { return /^image\//.test(f.type); }).slice(0, 10);
      var doc = files.filter(function (f) { return !/^image\//.test(f.type) && f.size < 200000 && (/^text\//.test(f.type) || /\.(txt|md|csv|tsv|bib|ris|enw|url|json|sh|py|log|out|slurm)$/i.test(f.name)); })[0];
      if (!pics.length && !doc && !text) { notice("SciAscent can take pictures, links and text. Structures can be dropped on the Viewer."); return; }
      Promise.all(pics.map(function (f) { return f.arrayBuffer().then(function (b) { return { name: f.name, type: f.type, data: new Uint8Array(b) }; }); }).concat(doc ? [doc.text()] : [])).then(function (r) {
        var t = doc ? r.pop() : text, m = /^\[InternetShortcut\][\s\S]*?^URL=(.+)$/mi.exec(t); if (m) t = m[1].trim();
        return desk.share({ text: t, subject: doc && !m ? doc.name : "", files: r });
      }).then(function (id) { if (id) top_().location.assign("control-center.html#import-" + id); else notice("That could not be read"); }).catch(function () { notice("That could not be read"); });
    };
    var top_ = function () { try { if (W.top.document) return W.top; } catch (e) { /* framed elsewhere */ } return W; };

    if (W.top === W) {
      desk.saved(function (x) { W.SuiteKit.notice(x.ok ? "Saved " + x.name : "Could not save " + x.name, null, x.ok ? "ok" : "", x.ok ? { label: "Show", run: function () { desk.show(x.id); } } : null); });
      /* the window is closing: what still has to be written down gets a few seconds */
      var last = [function () { return W.SuiteStore ? W.SuiteStore.settled() : null; }]; W.SuiteDesk = { leaving: function (f) { last.push(f); } };
      desk.leaving(function () { return last.reduce(function (p, f) { return p.then(f).catch(function () { /* the next one still gets its turn */ }); }, Promise.resolve()); });
      var strip = function () {
        if (D.getElementById("deskBar")) return;
        var b = D.createElement("div"); b.id = "deskBar"; b.innerHTML = '<button type="button" data-db="back" aria-label="Back" title="Back (Alt+Left)"><i class="i i-left"></i></button><span class="db-t"></span><button type="button" data-db="sync" class="db-s" hidden></button>';
        D.body.insertBefore(b, D.body.firstChild);
        var name = b.querySelector(".db-t"), say = function () { name.textContent = D.title || "SciAscent"; b.querySelector("[data-db=back]").disabled = !desk.canGoBack(); }; say();
        new MutationObserver(say).observe(D.querySelector("title") || D.head, { childList: true, subtree: true, characterData: true }); W.addEventListener("hashchange", say); W.addEventListener("pageshow", say);
        b.addEventListener("click", function (e) { var x = e.target.closest("[data-db]"); if (!x) return; if (x.dataset.db === "back") desk.back(); else if (/control-center\.html$/.test(location.pathname)) location.hash = "#backup"; else location.assign("control-center.html#backup"); });
        /* are the devices the same? */
        var st = b.querySelector(".db-s"), light = function () {
          var s = W.SuiteGitHub && W.SuiteGitHub.state(); if (!s || !s.sync.on) { st.hidden = true; return; }
          var bad = s.sync.err || s.err, at = +s.sync.at || 0, m = Math.round((Date.now() - at) / 6e4); st.hidden = false; st.className = "db-s" + (bad ? " bad" : "");
          st.textContent = bad ? "Sync needs you" : !at ? "Syncing" : m < 2 ? "In step" : m < 60 ? "In step, " + m + " min ago" : m < 1440 ? "In step, " + Math.round(m / 60) + " h ago" : "Last in step " + Math.round(m / 1440) + " d ago"; st.title = bad ? bad.msg : "Your devices, through GitHub";
        };
        light(); setInterval(light, 5000); W.addEventListener("storage", function (e) { if (e.key === "suite.github") light(); });
      };
      if (D.body) strip(); else D.addEventListener("DOMContentLoaded", strip);
    }
  }

  /* links to other sites never send where they came from */
  D.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href^='http']") : null;
    if (a && !a.getAttribute("rel")) a.setAttribute("rel", "noopener noreferrer");
    else if (a && !/noreferrer/.test(a.getAttribute("rel"))) a.setAttribute("rel", a.getAttribute("rel") + " noreferrer");
  }, true);

  /* ======================================================================== start */
  apply(D);
  /* the browser threw away a text that had moved out of localStorage: say so, and where the backups are. Or it is there and cannot be read now */
  if (W.top === W && W.SuiteStore && W.SuiteStore.broken()) D.addEventListener("DOMContentLoaded", function () { notice("Your data could not be read", null, "warn", { label: "Try again", run: function () { location.reload(); } }); });
  else if (W.top === W && W.SuiteStore && W.SuiteStore.lost.length) D.addEventListener("DOMContentLoaded", function () {
    if (location.hash !== "#backup") notice("Some of your data is missing", null, "warn", { label: "Restore", run: function () { if (/control-center\.html$/.test(location.pathname)) location.hash = "#backup"; else location.assign("control-center.html#backup"); } });
  });
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", function () { placeNeon(D); });
  /* other tabs, frames and Main change the keys: follow along */
  W.addEventListener("storage", function (e) {
    if (e.key === KEY || e.key === null) { var v = read(); apply(D, v); themeL.fire(v); }
    if (e.key === PRKEY) prL.fire(prSettings());
  });
  if (mq) {
    var onSystem = function () { var v = read(); if (v.mode === "system") { apply(D, v); themeL.fire(v); } };
    if (mq.addEventListener) mq.addEventListener("change", onSystem); else if (mq.addListener) mq.addListener(onSystem);
  }
})();
/* SciAscent as a web app, for iPhone and iPad: installed from Safari with "Add to Home Screen". This is what the Java classes are in the
   Android app and main.js in the one for computers. web/stage.py puts it at the end of suite-theme.js, so every page, and every app inside
   one, has it before anything else runs.

   /api/backup/*, /DATE_...   the dated backups. There is no folder that a web app may write to, so they are in a database of the app itself
                              ("suite-backups"). They are for going back to an earlier day; a copy outside the app is the single file that Main
                              saves, or GitHub. Answered here and not in the service worker, so that nothing depends on whether that one runs yet
   files that an app saves    go to the share sheet: Save to Files, AirDrop, Mail. A web app on the Home Screen has no downloads
   links to other sites       open in the browser, also from inside an app
   a new version              is fetched while the old one runs, and used when the person says so or at the next start (sw.js)

   Only the installed app gets as far as this (GATE in stage.py says why).

   window.SuiteHost says {app, web: true, installed, here: "iPhone"}: the pages use those words. */
(function () {
  "use strict";
  const W = window, D = document; if (W.SuiteStore && W.SuiteStore.holding) return;
  let top = W; try { if (W.top.document) top = W.top; } catch (e) { /* framed elsewhere */ }
  const outer = top === W, ua = navigator.userAgent, phone = /iPhone|iPod/.test(ua), pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), ios = phone || pad;
  const installed = outer ? navigator.standalone === true || matchMedia("(display-mode: standalone)").matches : !!(top.SuiteHost && top.SuiteHost.installed);
  const here = phone ? "iPhone" : pad ? "iPad" : /Android|Mobile/.test(ua) ? "device" : "computer";
  W.SuiteHost = { app: true, phone: ios, desk: false, web: true, installed, ios, here, device: ios ? { kind: "phone", name: here } : { kind: "browser", name: (/Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Android/.test(ua) ? "Android" : "Computer") + ", browser" } };
  D.documentElement.setAttribute("data-web", ios ? "ios" : "");

  /* ---------------------------------------------------------------- the dated backups: the same small service as serve.py, Backups.java and backups.js */
  const FILE = /^(\d{4}-\d{2}-\d{2})_([a-z0-9-]+)_([a-z0-9-]+?)(?:_(pre-restore))?\.json$/, NAME = /^[a-z0-9][a-z0-9-]{0,47}$/, KEEP = 30, DB = "suite-backups";
  let db = null;
  const open = () => db || (db = new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => { r.result.createObjectStore("list", { keyPath: "file" }).createIndex("suite", "suite"); r.result.createObjectStore("data", { keyPath: "file" }); };
    r.onerror = () => { db = null; no(new Error("The storage of this app cannot be used")); };
    r.onsuccess = () => { const d = r.result; d.onversionchange = d.onclose = () => { try { d.close(); } catch (e) { /* closed */ } db = null; }; ok(d); };
  }));
  const tx = async (mode, fn) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(["list", "data"], mode); let out; const q = fn(t.objectStore("list"), t.objectStore("data")); if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(new Error(t.error && t.error.name === "QuotaExceededError" ? "The storage is full" : "Could not be stored")); }); };
  const through = (data, S) => { const z = new S("gzip"), w = z.writable.getWriter(); w.write(data).catch(() => {}); w.close().catch(() => {}); return new Response(z.readable).arrayBuffer(); }, small = typeof W.CompressionStream === "function";
  const list = async (suite, app) => (await tx("readonly", l => l.index("suite").getAll(suite))).filter(f => !app || f.app === app).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.mtime - a.mtime);
  async function save(suite, app, tag, text) {
    const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-"), file = day + "_" + suite + "_" + app + (tag ? "_" + tag : "") + ".json"; if (!FILE.test(file)) throw new Error("bad suite or app");
    const raw = new TextEncoder().encode(text), data = small ? await through(raw, W.CompressionStream) : raw.buffer;          /* before the transaction, which would not wait for it */
    await tx("readwrite", (l, b) => { l.put({ file, suite, app, tag, date: day, bytes: raw.length, mtime: d.getTime() }); b.put({ file, z: small, data }); });
    const L = (await list(suite, app)).filter(f => (f.tag || "") === tag).slice(KEEP); if (L.length) await tx("readwrite", (l, b) => { L.forEach(f => { l.delete(f.file); b.delete(f.file); }); });
    return { file, bytes: raw.length };
  }
  const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" } }), no = (status, error) => json({ ok: false, error }, status);
  async function answer(u, init) {
    const p = u.pathname, q = u.searchParams, post = String(init && init.method || "GET").toUpperCase() === "POST";
    if (p === "/api/backup/ping") { await open(); return json({ ok: true, dir: "this app", keep: KEEP, relay: false, app: "web" }); }
    if (p === "/api/backup/list") { const s = q.get("suite") || "", a = q.get("app"); return NAME.test(s) && (a == null || NAME.test(a)) ? json({ ok: true, files: (await list(s, a)).map(f => ({ file: f.file, date: f.date, app: f.app, tag: f.tag, bytes: f.bytes, mtime: f.mtime })) }) : no(400, "bad suite or app"); }
    if (p === "/api/backup/save" && post) {
      let j; try { j = JSON.parse(init.body); } catch (e) { return no(400, "not JSON"); } const { suite, app, tag = "", payload } = j || {};
      if (!NAME.test(suite || "") || !NAME.test(app || "") || !["", "pre-restore"].includes(tag) || !payload || typeof payload !== "object" || Array.isArray(payload)) return no(400, "bad suite, app or payload");
      return json({ ok: true, ...await save(suite, app, tag, JSON.stringify(payload)) });
    }
    if (p === "/api/inbox") return json({ ok: true, id: "" });          /* a web app on an iPhone cannot be in the share menu; Import takes what is pasted or picked */
    return no(404, "not found");
  }
  const past = W.fetch;
  W.fetch = function (input, init) {
    let u = null; try { u = new URL(typeof input === "string" ? input : input.url || String(input), D.baseURI); } catch (e) { /* its own error */ }
    if (u && u.origin === self.origin) {
      if (u.pathname.startsWith("/api/")) return answer(u, init).catch(e => no(500, String(e && e.message || e)));
      let name = ""; try { name = decodeURIComponent(u.pathname.slice(1)); } catch (e) { /* no file of ours */ }
      if (FILE.test(name)) return tx("readonly", (l, b) => b.get(name)).then(async x => x ? new Response(x.z ? await through(x.data, W.DecompressionStream) : x.data, { headers: { "Content-Type": "application/json; charset=utf-8" } }) : no(404, "not found")).catch(e => no(500, String(e && e.message || e)));
    }
    return past.apply(this, arguments);
  };

  const say = (msg, tone, act) => { try { top.SuiteKit.notice(msg, null, tone, act); } catch (e) { /* no page around it */ } };

  /* ---------------------------------------------------------------- saving a file. The sheet must come from a tap; if making the file took too long for that, one more is asked for */
  if (ios && installed && navigator.share) {
    const isFile = a => !!a && a.hasAttribute && a.hasAttribute("download") && /^(blob:|data:)/.test(a.href || "");
    const give = (w, f) => w.navigator.share({ files: [f] }).catch(e => { if (e && e.name === "AbortError") return; throw e; });
    const keep = a => {
      const name = a.getAttribute("download") || "download";
      past.call(W, a.href).then(r => r.blob()).then(b => {
        const f = new File([b], name, { type: (b.type || "application/octet-stream").split(";")[0] }); if (navigator.canShare && !navigator.canShare({ files: [f] })) throw new Error("not this kind");
        return give(W, f).catch(() => say(name + " is ready", "ok", { label: "Save", run: () => { give(top, f).catch(() => say("Could not save " + name)); } }));
      }).catch(() => say("Could not save " + name));
    };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (isFile(this)) { keep(this); return; } return click.apply(this, arguments); };
    D.addEventListener("click", e => { const a = e.target && e.target.closest ? e.target.closest("a[download]") : null; if (isFile(a)) { e.preventDefault(); keep(a); } }, true);
  }

  /* a web link without a target would open the site inside the app, or not at all */
  W.addEventListener("click", e => {
    if (e.defaultPrevented || e.button !== 0) return; const a = e.target && e.target.closest ? e.target.closest("a[href]") : null; if (!a || a.hasAttribute("download")) return;
    const t = (a.getAttribute("target") || "").toLowerCase(); if (t && t !== "_self") return; let u; try { u = new URL(a.href); } catch (x) { return; }
    if (!/^https?:$/.test(u.protocol) || u.origin === self.origin) return; e.preventDefault(); W.open(u.href, "_blank", "noopener,noreferrer");
  });
  if (!outer) return;

  /* ---------------------------------------------------------------- the page around everything */
  const s = D.createElement("style"); s.id = "web-app"; s.textContent = "html{-webkit-text-size-adjust:100%}html[data-web] body{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}"; (D.head || D.documentElement).appendChild(s);
  /* the strip with the clock: white on black for the dark colours, and as the system does it for the light ones. Read once, at the start */
  const bar = D.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (bar && W.SuiteTheme && W.SuiteTheme.resolve(W.SuiteTheme.read()) === "light") bar.setAttribute("content", "default");
  /* a page that Safari kept as it was when it was left shows old data */
  W.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  /* when the keyboard goes, the page sometimes stays where the keyboard had pushed it */
  if (ios && W.visualViewport) W.visualViewport.addEventListener("resize", () => { if (W.scrollY && W.visualViewport.height > W.innerHeight - 60) W.scrollTo(0, 0); });
  if (installed && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const main = /\/control-center\.html$/.test(location.pathname), at = k => { try { return +localStorage.getItem(k) || 0; } catch (e) { return 0; } }, mark = k => { try { localStorage.setItem(k, String(Date.now())); } catch (e) { /* full */ } }, DAY = 864e5;
  if ("serviceWorker" in navigator) {
    const sw = navigator.serviceWorker, had = !!sw.controller; let going = false;
    const ready = w => say("A new version of SciAscent is ready", "ok", { label: "Use it", run: () => { going = true; w.postMessage("go"); } });
    sw.addEventListener("controllerchange", () => { if (going) location.reload(); });
    sw.ready.then(r => {
      r.active.postMessage("check");          /* is every file still there? */
      if (r.waiting && had) ready(r.waiting); r.addEventListener("updatefound", () => { const w = r.installing; if (w) w.addEventListener("statechange", () => { if (w.state === "installed" && sw.controller) ready(w); }); });
      let last = Date.now(); D.addEventListener("visibilitychange", () => { if (!D.hidden && Date.now() - last > DAY / 4) { last = Date.now(); r.update().catch(() => {}); } });          /* the app may stay open for weeks */
    }).catch(() => {});
  }
  if (main && installed) W.addEventListener("load", () => setTimeout(() => {
    if (!at("web.first")) return mark("web.first");
    /* the only copy is on this device: say so now and then, once there is something to lose */
    const alone = !(W.SuiteGitHub && W.SuiteGitHub.state()), text = ["researchlog.v1", "paperlib.v1", "controlcenter.v1", "hpctracker.v1", "protocols.v1", "inventory.v1", "assays.v1"].some(k => (localStorage.getItem(k) || "").length > 600);
    if (alone && text && Date.now() - at("web.first") > 3 * DAY && Date.now() - at("controlcenter.lastBundle") > 30 * DAY && Date.now() - at("web.asked") > 7 * DAY) { mark("web.asked"); say("Your work is only on this " + here + ". Keep a copy outside the app", "warn", { label: "How", run: () => { location.hash = "#backup"; } }); }
  }, 2500));
})();
