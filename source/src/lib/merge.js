/* merge.js: two people, or two devices, changed the same data. Put into suite-link.js by build.py, so every page and app has it.

     SuiteData.load(key) / save(key, data)    for an app that holds its whole document in memory and writes it back as a whole.
                          If somebody else changed the stored copy in between (Main, another window, a sync),
                          save() puts both sets of changes together instead of writing over theirs
     SuiteData.merge(base, mine, theirs, opt)    three versions into one. base: what both started from; undefined if that is not
                          known, and then nothing counts as deleted. opt: {key, prefer: "mine"|"theirs", log: [], remap: {}}
     SuiteData.same(a, b)
     SuiteData.put(data, path, value)     sets what a path in the log points at

   Items in a list are known by their id, so two devices can add, change and delete different items of one list, and different
   fields of one item. Only when both changed the same field does one have to win: that of the item changed last. What lost is
   written in opt.log, as {path, title, field, kept, lost}. Pure: no storage besides load and save, no network, no clock. */
(function () {
  "use strict";
  var W = window, own = Object.prototype.hasOwnProperty;
  var isObj = function (v) { return !!v && typeof v === "object" && !Array.isArray(v); };
  var S = function (v) { return v == null ? "" : String(v); };
  var plain = function (v) { return S(v).toLowerCase().replace(/[^a-z0-9]/g, ""); };

  /* null and missing say the same; the order of the keys says nothing */
  function same(a, b) {
    if (a === b || (a == null && b == null)) return true;
    if (a == null || b == null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    var i, k;
    if (Array.isArray(a)) { if (a.length !== b.length) return false; for (i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false; return true; }
    for (k in a) if (own.call(a, k) && !same(a[k], b[k])) return false;
    for (k in b) if (own.call(b, k) && !own.call(a, k) && b[k] != null) return false;
    return true;
  }

  /* ---------------------------------------------------------------- what is special */
  var MAX = /^(updated|usedAt|doneAt|lastRun|checked|at|uses|seenAt|v|ended)$/, MIN = /^(added|created|submitted|found)$/;      /* of two moments or counts, the later or the earlier one */
  var WHOLE = /^(fit|region|view|sum|set|from|to|rows|history|got)$/;                            /* makes sense only as one piece */
  var DOCS = /^mech\.(scheme|svg)_/;                                                              /* a drawing: atoms of one version do not fit the bonds of another */
  var DATA = "\u0001";                                                                            /* path step: the item with this id */
  /* the same thing added on both sides under two ids: how to tell */
  var TWIN = {
    "hpctracker.v1/jobs": function (x) { return x.jobid ? plain(x.cluster) + "|" + S(x.jobid) + "|" + S(x.seg) : ""; },
    "hpctracker.v1/allocs": function (x) { return plain(x.name) ? plain(x.cluster) + "|" + plain(x.name) : ""; },
    "paperlib.v1/papers": function (x) { return S(x.doi).trim().toLowerCase(); },
    "paperlib.v1/collections": function (x) { return S(x.name).trim().toLowerCase(); },
    "paperlib.v1/topics": function (x) { return S(x.name).trim().toLowerCase(); },
    "litradar.v1/topics": function (x) { return Array.isArray(x.author) && x.author.length ? "a:" + x.author.join("|") : S(x.q).trim().toLowerCase(); }
  };

  /* what an item of a list is known by: the first of these that all of them have, once each */
  var IDS = ["id", "key", "date", "year"];
  function idOf(lists) {
    for (var n = 0; n < IDS.length; n++) {
      var f = IDS[n], ok = lists.every(function (L) { var seen = Object.create(null); return L.every(function (x) { var v = isObj(x) ? x[f] : null; if ((typeof v !== "string" && typeof v !== "number") || v === "" || seen[v]) return false; seen[v] = 1; return true; }); });
      if (ok) return f;
    }
    return "";
  }
  var byKey = function (L, key) { var m = new Map(); L.forEach(function (x) { m.set(key(x), x); }); return m; };

  /* ---------------------------------------------------------------- three into one */
  function step(c, k) { return Object.assign({}, c, { path: c.path.concat(k) }); }
  function three(b, m, t, c) {
    if (same(m, t)) return m;
    if (b !== undefined) { if (same(b, m)) return t; if (same(b, t)) return m; }
    var name = c.path[c.path.length - 1];
    if (c.whole || (typeof name === "string" && name[0] !== DATA && WHOLE.test(name) && !(name === "rows" && isObj(m)))) return clash(b, m, t, c);
    if (isObj(m) && isObj(t)) return objects(isObj(b) ? b : undefined, m, t, c);
    if (Array.isArray(m) && Array.isArray(t)) return lists(Array.isArray(b) ? b : undefined, m, t, c);
    return clash(b, m, t, c);
  }
  /* which of the two has the last word inside an item */
  function newer(m, t, c) { var a = +m.updated || +m.at || 0, b = +t.updated || +t.at || 0; return a && b && a !== b ? (a > b ? "mine" : "theirs") : c.prefer; }
  function objects(b, m, t, c) {
    var out = {}, k, win = newer(m, t, c), item = typeof m.id === "string" || typeof m.key === "string";
    var d = Object.assign({}, c, { prefer: win, title: item ? S(m.title || m.name || m.text || m.sys || m.q || t.title || t.name || t.text).split("\n")[0].slice(0, 80) || c.title : c.title });
    for (k in m) if (own.call(m, k)) {
      if (own.call(t, k)) out[k] = three(b && own.call(b, k) ? b[k] : undefined, m[k], t[k], step(d, k));
      else if (b && own.call(b, k)) { if (!same(b[k], m[k])) out[k] = m[k]; }                    /* they took it away: it stays only if it was changed here */
      else out[k] = m[k];
    }
    for (k in t) if (own.call(t, k) && !own.call(m, k)) { if (b && own.call(b, k)) { if (!same(b[k], t[k])) out[k] = t[k]; } else out[k] = t[k]; }
    return out;
  }
  function lists(b, m, t, c) {
    var all = (b || []).concat(m, t), key;
    if (all.every(isObj)) { var f = idOf(b ? [b, m, t] : [m, t]); key = f ? function (x) { return S(x[f]); } : function (x) { return JSON.stringify(x); }; }      /* without ids an item is what it says */
    else if (all.every(function (x) { return typeof x === "string"; }) && [b || [], m, t].every(function (L) { return new Set(L).size === L.length; })) key = String;
    else return clash(b, m, t, c);
    var twin = c.path.length === 1 && TWIN[c.key + "/" + c.path[0]];
    if (twin && c.remap) { var tw = twins(b || [], m, t, twin, c.remap); m = tw[0]; t = tw[1]; }
    var B = b ? byKey(b, key) : new Map(), M = byKey(m, key), T = byKey(t, key);
    /* the order of whoever changed it, the other's new items beside the ones they came after */
    var order = function (L, X) { return L.map(key).filter(function (k) { return X.has(k); }).join("\u0000"); }, lead = b && order(m, B) === order(b, M) && order(t, B) !== order(b, T) ? "t" : "m";
    var A = lead === "m" ? m : t, O = lead === "m" ? t : m, a = lead === "m" ? M : T, o = lead === "m" ? T : M, out = [], after = new Map(), prev = null;
    O.forEach(function (x) { var k = key(x); if (!a.has(k)) { if (!after.has(prev)) after.set(prev, []); after.get(prev).push(x); } prev = k; });
    var keep = function (x) { var k = key(x); return !B.has(k) || !same(B.get(k), x); };          /* gone on the other side: it stays only if it is new, or was changed on this one */
    var chain = function (from) { var todo = [from]; while (todo.length) { var L = after.get(todo.pop()); if (!L) continue; for (var i = 0; i < L.length; i++) { if (keep(L[i])) out.push(L[i]); todo.push(key(L[i])); } } };
    chain(null);
    A.forEach(function (x) {
      var k = key(x);
      if (o.has(k)) out.push(isObj(x) ? three(B.get(k), M.get(k), T.get(k), step(c, DATA + k)) : x); else if (keep(x)) out.push(x);
      chain(k);
    });
    return out;
  }
  /* one item, added here and there under two ids: both get the smaller id, and remap says what the other one became */
  function twins(b, m, t, of, remap) {
    var B = new Set(b.map(function (x) { return x.id; })), ids = new Set(t.map(function (x) { return x.id; })), mine = new Set(m.map(function (x) { return x.id; })), T = new Map(), sw = {};
    t.forEach(function (x) { var k = of(x); if (k && !B.has(x.id) && !mine.has(x.id)) T.set(k, x.id); });
    m.forEach(function (x) { var k = of(x); if (!k || B.has(x.id) || ids.has(x.id) || !T.has(k)) return; var y = T.get(k), id = S(x.id) < S(y) ? x.id : y; T.delete(k); sw[id === x.id ? y : x.id] = id; });
    if (!Object.keys(sw).length) return [m, t];
    Object.assign(remap, sw); var go = function (x) { return own.call(sw, x.id) ? Object.assign({}, x, { id: sw[x.id] }) : x; };
    return [m.map(go), t.map(go)];
  }
  /* both changed one text, each in one place: both changes stand if the places are apart */
  function texts(b, m, t) {
    var span = function (x) { var i = 0, j = 0, n = Math.min(b.length, x.length); while (i < n && b[i] === x[i]) i++; while (j < n - i && b[b.length - 1 - j] === x[x.length - 1 - j]) j++; return [i, b.length - j, x.slice(i, x.length - j)]; };
    var p = span(m), q = span(t); if (p[0] > q[0] || (p[0] === q[0] && p[1] > q[1])) { var z = p; p = q; q = z; }
    if (p[0] === b.length && q[0] === b.length) return b + p[2] + (/^\s|^$/.test(q[2]) || /\s$/.test(b) ? "" : "\n") + q[2];          /* both wrote on at the end */
    if (p[1] > q[0] || (p[1] === q[0] && (p[0] === p[1] || q[0] === q[1]) && p[0] === q[0])) return null;
    return b.slice(0, p[0]) + p[2] + b.slice(p[1], q[0]) + q[2] + b.slice(q[1]);
  }
  function clash(b, m, t, c) {
    var k = c.path[c.path.length - 1];
    if (typeof m === "number" && typeof t === "number" && typeof k === "string") { if (MAX.test(k)) return Math.max(m, t); if (MIN.test(k)) return Math.min(m, t); }
    if (k === "seen" && b === undefined) return true;
    if (b === undefined && (m == null || m === "") !== (t == null || t === "")) return m == null || m === "" ? t : m;      /* nothing is known of before, and one says nothing */
    if (typeof b === "string" && typeof m === "string" && typeof t === "string" && b.length > 20) { var x = texts(b, m, t); if (x != null) return x; }
    var kept = c.prefer === "theirs" ? t : m;
    if (c.log && !/^(lastProj|files|etag|f)$/.test(S(k))) c.log.push({ key: c.key, path: c.path, title: c.title || "", field: typeof k === "string" && k[0] !== DATA ? k : "", kept: kept, lost: kept === t ? m : t });
    return kept;
  }
  function merge(b, m, t, o) {
    o = o || {}; var c = { key: o.key || "", path: [], prefer: o.prefer || "mine", log: o.log, remap: o.remap, title: "", whole: DOCS.test(o.key || "") };
    return three(b == null ? undefined : b, m, t, c);
  }
  function put(d, path, v) {
    for (var i = 0; i < path.length; i++) {
      var k = path[i], last = i === path.length - 1, at = k;
      if (k[0] === DATA) { if (!Array.isArray(d)) return false; var id = k.slice(1); at = d.findIndex(function (x) { return isObj(x) && IDS.some(function (f) { return S(x[f]) === id; }); }); if (at < 0) return false; }
      else if (!isObj(d)) return false;
      if (last) { if (v === undefined) delete d[at]; else d[at] = v; return true; }
      d = d[at]; if (d == null) return false;
    }
    return false;
  }

  /* ---------------------------------------------------------------- an app's own document */
  var held = {};                                                                                  /* key: the text that the app's memory was made from, or that it wrote last */
  var parse = function (r) { try { return r ? JSON.parse(r) : null; } catch (e) { return null; } };
  function load(key) { var r = null; try { r = localStorage.getItem(key); } catch (e) { /* blocked */ } held[key] = r; return parse(r); }
  /* throws when storage is full or blocked, like setItem */
  function save(key, data) {
    var mine = JSON.stringify(data), was = held[key], now = own.call(held, key) ? localStorage.getItem(key) : null;
    if (now != null && was != null && now !== was && now !== mine) {
      var theirs = parse(now), base = parse(was);
      if (theirs && base && typeof theirs === "object" && Array.isArray(theirs) === Array.isArray(data)) {
        var both = JSON.stringify(merge(base, JSON.parse(mine), theirs, { key: key }));
        localStorage.setItem(key, both); held[key] = mine;
        if (both !== mine) try { if (W.parent !== W && W.parent.suiteStale) W.parent.suiteStale(document.documentElement.getAttribute("data-app")); } catch (e) { /* framed elsewhere */ }      /* it shows an older state than what is stored: the page around it opens it again when nobody is typing */
        return;
      }
    }
    localStorage.setItem(key, mine); held[key] = mine;
  }
  W.SuiteData = { same: same, merge: merge, put: put, load: load, save: save };
})();
