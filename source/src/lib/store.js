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
