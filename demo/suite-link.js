/* suite-link.js: what makes the apps one toolkit. Loaded by every page after suite-theme.js.

   SuiteLink.APPS / app(id)      the registry (written in by build.py)
   SuiteLink.go(id, opt)         open an app, filtered with {find, pick} or loading {load}; inside the
                                 same suite it switches tab, otherwise it opens the other suite
   SuiteLink.index() / search()  everything stored by every app, as one list of {app, title, sub, proj}
   SuiteLink.projects()          every project name in use, most recent first
   SuiteLink.hpcKeys()           the HPC projects: names that are hours on a cluster, not projects of yours
   SuiteLink.focus() / setFocus  the project you are working on; new items start with it
   SuiteApps                     which apps are shown, chosen in a popup of checkboxes; localStorage "suite.apps"
                                 = {off: {id: 1}, at}. Some are always there (registry: must), the others write into them.
                                 has(id), must(id), set(off), ask(opt), side() "comp" | "exp" | "hybrid", onChange(fn), check()
   SuiteLink.connect(item)       the Connect sheet: put an item in a project, turn it into a log entry,
                                 a to-do, an idea or a deadline, and see what else belongs with it
   SuiteLink.hub(opt)            the way around, behind the first button of the dock: a search over everything,
                                 Main and the suites; a suite opens with the app that was open last
   SuiteLink.report({app})       the form that tells the maker about a problem (lib/report.js)
   SuiteLink.menu(title, items)  a short list of actions in a sheet
   SuiteLink.press(css, fn)      what holding a finger on something (or a right-click) offers: fn(element, target, [x, y]) gives the actions
   SuiteLink.pop(x, y, title, items)  the same list in a small window at a point, for what is drawn on a canvas
   tidy (at the end)             keeps the screens quiet: an item's icon buttons go into one menu, and
                                 search, sorting and filters open from the magnifier in the title bar
   Everything here reads and writes this device's storage only. Nothing goes online but a report, when somebody presses Send. */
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

(function () {
  "use strict";
  var W = window, D = document;
  var REG = [{"id": "lab-notebook", "title": "Lab notebook", "short": "Notebook", "groups": {}, "apps": [{"id": "log", "label": "Log", "name": "Research log", "color": "--t-blue", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z\"/><path d=\"M5 17a3 3 0 0 1 3-3h11\"/><path d=\"M9 8h6\"/></svg>", "about": "Notes, results, decisions and meetings", "must": "Every app can add an entry here", "group": ""}, {"id": "ideas", "label": "Ideas", "name": "Idea board", "color": "--t-violet", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M9 18h6\"/><path d=\"M10 21h4\"/><path d=\"M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z\"/></svg>", "about": "What you could do next", "must": "Every app can add an idea here", "group": ""}, {"id": "protocols", "label": "Protocols", "name": "Protocols", "color": "--t-green", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M9 3h6v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z\"/><path d=\"M15 4h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"/><path d=\"M8.5 11l1.5 1.5L13 9.5\"/><path d=\"M8.5 16.5h7\"/></svg>", "about": "Step by step, with a checklist and timers for each run", "must": "", "group": ""}, {"id": "pipelines", "label": "Pipelines", "name": "Pipelines", "color": "--t-teal", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"5.5\" cy=\"5.5\" r=\"2\"/><circle cx=\"5.5\" cy=\"18.5\" r=\"2\"/><circle cx=\"18.5\" cy=\"12\" r=\"2\"/><path d=\"M7.5 5.5h5a2 2 0 0 1 2 2v2.5\"/><path d=\"M7.5 18.5h5a2 2 0 0 0 2-2V14\"/><path d=\"M12.6 10.6l1.9 1.4-1.9 1.4\"/></svg>", "about": "Computational pipelines, stage by stage, with a run for each system", "must": "", "group": ""}, {"id": "deadlines", "label": "To do", "name": "To do", "color": "--t-gold", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/><path d=\"M8.6 15.3l2.4 2.4 4.6-4.6\"/></svg>", "about": "To-dos from meetings, emails and conversations, and deadlines", "must": "Every app can add a to-do or a deadline here", "group": ""}]}, {"id": "literature-hub", "title": "Literature hub", "short": "Literature", "groups": {}, "apps": [{"id": "papers", "label": "Papers", "name": "Paper library", "color": "--t-sky", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M8 3h8l4 4v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z\"/><path d=\"M16 3v4h4\"/><path d=\"M9 12h7M9 16h5\"/><path d=\"M3 7v12a3 3 0 0 0 3 3\"/></svg>", "about": "References by DOI or title", "must": "Shared papers, the radar and the topic map save here", "group": ""}, {"id": "radar", "label": "Radar", "name": "Literature radar", "color": "--t-teal", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><path d=\"M12 12l6-6\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/></svg>", "about": "New papers on your topics and by authors you follow", "must": "", "group": ""}, {"id": "graph", "label": "Topics", "name": "Topic map", "color": "--t-pink", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3.2\"/><circle cx=\"5\" cy=\"5.5\" r=\"2\"/><circle cx=\"19.5\" cy=\"7\" r=\"2\"/><circle cx=\"6.5\" cy=\"19\" r=\"2\"/><path d=\"M9.7 9.7L6.5 7M14.9 10.6l2.9-2.6M10 14.6l-2.3 2.8\"/></svg>", "about": "Papers and topics as a network", "must": "", "group": ""}, {"id": "citations", "label": "Citations", "name": "Citation tracker", "color": "--t-violet", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M7 7h4v4c0 3-1.5 5-4 6\"/><path d=\"M14 7h4v4c0 3-1.5 5-4 6\"/></svg>", "about": "Your citations and h-index", "must": "", "group": ""}]}, {"id": "hpc-workbench", "title": "Workbench", "short": "Workbench", "groups": {"compute": {"label": "HPC"}, "bench": {"label": "Lab"}}, "apps": [{"id": "jobs", "label": "Tracker", "name": "HPC tracker", "color": "--t-green", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"6\" rx=\"2\"/><rect x=\"3\" y=\"14\" width=\"18\" height=\"6\" rx=\"2\"/><path d=\"M7 7h.01M7 17h.01\"/></svg>", "about": "Calculations and hours on your clusters", "must": "", "group": "compute"}, {"id": "scripts", "label": "Job scripts", "name": "Job script generator", "color": "--t-sky", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z\"/><path d=\"M14 3v5h5\"/><path d=\"M9 13l2 2-2 2M13 17h2\"/></svg>", "about": "Job scripts for your clusters", "must": "", "group": "compute"}, {"id": "bench", "label": "Benchmarks", "name": "Benchmark log", "color": "--t-teal", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 17a8 8 0 1 1 16 0\"/><path d=\"M12 17l4-5\"/><path d=\"M4 21h16\"/></svg>", "about": "Speed of each system and machine", "must": "", "group": "compute"}, {"id": "commands", "label": "Commands", "name": "Command vault", "color": "--t-gold", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 9l3 3-3 3M12 15h5\"/></svg>", "about": "Commands worth keeping", "must": "", "group": "compute"}, {"id": "calc", "label": "Calculators", "name": "Calculators", "color": "--t-sky", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M9 3v6.5L4.6 17.4A2.4 2.4 0 0 0 6.7 21h10.6a2.4 2.4 0 0 0 2.1-3.6L15 9.5V3\"/><path d=\"M8 3h8\"/><path d=\"M7 15h10\"/></svg>", "about": "Solutions, kinetics, energies", "must": "", "group": "bench"}, {"id": "assays", "label": "Assays", "name": "Assay fitting", "color": "--t-pink", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 20V4\"/><path d=\"M4 20h16\"/><path d=\"M6 17c3-1 4-8 7-9.5S18 7 20 6.5\"/><circle cx=\"8\" cy=\"14.5\" r=\".9\"/><circle cx=\"12\" cy=\"9\" r=\".9\"/><circle cx=\"16.5\" cy=\"7.6\" r=\".9\"/></svg>", "about": "Standard curves and kinetics from your data", "must": "", "group": "bench"}, {"id": "inventory", "label": "Inventory", "name": "Inventory", "color": "--t-gold", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M3 9h18M3 15h18M9 3v18M15 3v18\"/></svg>", "about": "Stock, boxes and expiry dates", "must": "", "group": "bench"}]}, {"id": "structure-studio", "title": "Structure studio", "short": "Structures", "groups": {}, "apps": [{"id": "viewer", "label": "Viewer", "name": "Structure viewer", "color": "--t-sky", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"6\" cy=\"17\" r=\"2.5\"/><circle cx=\"18\" cy=\"17\" r=\"2.5\"/><circle cx=\"12\" cy=\"6\" r=\"2.5\"/><path d=\"M8 15.5l2.8-7.3M16 15.5l-2.8-7.3M8.5 17h7\"/></svg>", "about": "Proteins and molecules in 3D", "must": "", "group": ""}, {"id": "qmmm", "label": "QM/MM", "name": "QM/MM region builder", "color": "--t-violet", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><circle cx=\"12\" cy=\"12\" r=\"8\" stroke-dasharray=\"3 3\"/><path d=\"M12 9V4M14.6 13.5l4.2 2.5M9.4 13.5l-4.2 2.5\"/></svg>", "about": "QM regions and their input files", "must": "", "group": ""}, {"id": "watch", "label": "Watcher", "name": "Structure watcher", "color": "--t-teal", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>", "about": "New entries in the PDB and UniProt", "must": "", "group": ""}]}, {"id": "paper-kit", "title": "Paper kit", "short": "Paper kit", "groups": {}, "apps": [{"id": "schemes", "label": "Schemes", "name": "Mechanism scheme editor", "color": "--t-pink", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M5 17c0-6 4-10 11-10\"/><path d=\"M13 4l3 3-3 3\"/><circle cx=\"5\" cy=\"19\" r=\"1.5\"/></svg>", "about": "Reaction mechanisms, drawn", "must": "", "group": ""}, {"id": "plots", "label": "Plot guide", "name": "Python plot guide", "color": "--t-sky", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 20V4\"/><path d=\"M4 20h16\"/><path d=\"M8 16v-4M12 16V8M16 16v-6\"/></svg>", "about": "Pick a plot, get its Python code", "must": "", "group": ""}, {"id": "journals", "label": "Journals", "name": "Journal selector", "color": "--t-gold", "icon": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z\"/><path d=\"M12 6v14\"/></svg>", "about": "Where to submit", "must": "", "group": ""}]}];
  var APPS = {}, ORDER = [];
  REG.forEach(function (s) { s.apps.forEach(function (a) { a.suite = s.id; a.suiteTitle = s.title; APPS[a.id] = a; ORDER.push(a); }); });

  /* ---------------------------------------------------------------- basics */
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  var arr = function (v) { return Array.isArray(v) ? v : []; };
  var obj = function (v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
  var S = function (v) { return v == null ? "" : typeof v === "string" ? v : String(v); };
  var read = function (k, fb) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? fb : v; } catch (e) { return fb; } };
  var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  var day = function (ms) { var d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  var today = function () { return day(Date.now()); };
  var dm = function (d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(S(d))) return ""; return new Date(d + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric" }); };
  var first = function (t, n) { return S(t).split("\n")[0].trim().slice(0, n || 80); };
  var clip = function (t, n) { t = S(t).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
  var norm = function (p) { return S(p).trim().toLowerCase(); };
  var ico = function (n, c) { return '<i class="i i-' + n + (c ? " " + c : "") + '" aria-hidden="true"></i>'; };
  var shell = function () { try { return W.parent !== W && W.parent.suiteOpen ? W.parent : W.suiteOpen ? W : null; } catch (e) { return null; } };

  /* ---------------------------------------------------------------- which apps are shown */
  /* before version 5 there were three sets to pick from: what each of them left out */
  var AKEY = "suite.apps", WAS = { comp: ["assays", "inventory"], exp: ["jobs", "scripts", "bench", "commands", "qmmm"], hybrid: [] };
  var raw = function (k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  var offs = { raw: null, m: {} }, appL = [];
  function off() {
    var r = raw(AKEY), p = r ? "" : raw("suite.profile"); if (offs.raw === r + "|" + p) return offs.m;
    var m = {}, v = obj(read(AKEY)), k; if (r) { v = obj(v.off); for (k in v) if (v[k]) m[k] = 1; } else arr(WAS[obj(read("suite.profile")).kind]).forEach(function (id) { m[id] = 1; });
    offs = { raw: r + "|" + p, m: m }; return m;
  }
  var tell = function () { appL.forEach(function (fn) { try { fn(); } catch (e) { if (W.console) console.warn(e); } }); };
  var has = function (id) { var a = APPS[id]; return !a || !!a.must || !off()[id]; };
  var mine = function (a) { return has(a.id); };
  var SA = W.SuiteApps = {
    KEY: AKEY, SUITES: REG, has: has, must: function (id) { return (APPS[id] || {}).must || ""; },
    isSet: function () { return !!(obj(read(AKEY)).off || obj(read("suite.profile")).kind); },
    key: function () { return Object.keys(off()).sort().join(); },
    shown: function () { return ORDER.filter(mine).length; }, all: ORDER.length,
    set: function (m) { var o = {}; ORDER.forEach(function (a) { if (!a.must && m[a.id]) o[a.id] = 1; }); try { localStorage.setItem(AKEY, JSON.stringify({ off: o, at: Date.now() })); } catch (e) { say("Couldn't save"); return; } SA.check(); },
    /* what a person does, by the apps that are on: some calculators and templates go by it */
    side: function () { var c = ["jobs", "scripts", "bench", "commands", "qmmm"].some(has), e = ["assays", "inventory"].some(has); return c && !e ? "comp" : e && !c ? "exp" : "hybrid"; },
    onChange: function (fn) { appL.push(fn); }, check: function () { var k = SA.key(); if (k !== lastApps) { lastApps = k; tell(); } }, ask: chooseApps
  };
  var lastApps = SA.key();
  W.addEventListener("storage", function (e) { if (e.key === AKEY || e.key === null) SA.check(); });
  function chooseApps(opt) {
    opt = opt || {};
    return new Promise(function (done) {
      var o = off(), ok = false;
      var d = dialog("lk-apps", (opt.first ? suiteMark("main") : "") + '<div class="lk-h"><div><b>' + esc(opt.title || "Your apps") + "</b><small>" + esc(opt.text || "Tick what you want to see. Whatever an app holds is kept when you switch it off.") + "</small></div>" + (opt.first ? "" : '<button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button>") + "</div>" +
        '<div class="lk-suites">' + REG.map(function (s) {
          return '<fieldset><legend class="lk-m">' + suiteMark(s.id) + esc(s.title) + "</legend>" + s.apps.map(function (a) {
            return '<label class="lk-tick"' + (a.must ? ' title="' + esc(a.must) + '"' : "") + ' style="--c:var(' + a.color + ')"><input type="checkbox" value="' + a.id + '"' + (a.must || !o[a.id] ? " checked" : "") + (a.must ? " disabled" : "") + ">" + a.icon + "<span><b>" + esc(a.name) + "</b><small>" + esc(a.about) + "</small></span>" + (a.must ? "<em>Always on</em>" : "") + "</label>";
          }).join("") + "</fieldset>";
        }).join("") + '</div><div class="lk-r lk-end"><span data-n></span>' + (opt.first ? "" : '<button type="button" class="btn ghost" data-lx style="padding:11px 16px">Cancel</button>') + '<button type="button" class="btn primary" data-ok style="padding:11px 22px;min-height:46px">' + esc(opt.ok || "Save") + "</button></div>");
      var ticks = [].slice.call(d.querySelectorAll("input[type=checkbox]")), count = function () { d.querySelector("[data-n]").textContent = ticks.filter(function (x) { return x.checked; }).length + " of " + ticks.length; };
      count(); d.addEventListener("change", count); d.querySelector("[data-ok]").focus({ preventScroll: true }); d.scrollTop = 0;
      d.querySelector("[data-ok]").addEventListener("click", function () { var m = {}; ticks.forEach(function (x) { if (!x.checked) m[x.value] = 1; }); ok = true; SA.set(m); d.close(); done(true); });
      if (opt.first) d.addEventListener("cancel", function (e) { e.preventDefault(); });
      d.addEventListener("close", function () { if (!ok) done(false); });
    });
  }

  function say(t) { if (W.SuiteKit) W.SuiteKit.notice(t, null, "ok"); }
  /* says that something was done, with a way back */
  function undo(t, back) { if (W.SuiteKit) W.SuiteKit.notice(t, null, "ok", { label: "Undo", run: function () { back(); say("Undone"); } }); }

  /* ---------------------------------------------------------------- opening apps */
  function url(id, o) {
    var a = APPS[id]; if (!a) return "control-center.html" + (id && id !== "home" ? "#" + id : "");
    var q = new URLSearchParams(); o = o || {};
    if (o.load) q.set("load", o.load); else { if (o.find) q.set("find", o.find); if (o.pick) q.set("pick", o.pick); if (o.at) q.set("at", o.at); }
    q = q.toString();
    return a.suite + ".html" + (q ? "?" + q : "") + "#" + id;
  }
  /* the suite page around this app (reading its document throws if it is not ours) */
  function topPage() { var w = W; try { while (w.parent !== w && w.parent.SuiteLink) w = w.parent; } catch (e) { /* framed elsewhere */ } return w; }
  function go(id, o) {
    var a = APPS[id], sh = shell();
    if (a && sh && sh.SUITE_ID === a.suite) { sh.suiteOpen(id, o || {}); return; }
    topPage().location.href = url(id, o);
  }

  /* ---------------------------------------------------------------- everything, as one list */
  function index() {
    var out = [];
    function add(app, title, sub, more, opt, proj, t, id) {
      title = S(title); if (!title.trim()) return;
      out.push({ app: app, title: title, sub: sub || "", hay: (title + " " + arr(more).map(S).join(" ") + " " + S(proj)).toLowerCase(), opt: opt || { find: title.slice(0, 40) }, proj: S(proj).trim(), t: +t || 0, id: id });
    }
    var ok = function (x) { return x && typeof x === "object"; };
    arr(obj(read("researchlog.v1")).entries).filter(ok).forEach(function (e) {
      if (e.kind === "meeting") {
        add("log", e.title, "Meeting, " + dm(e.date), [e.text, e.decisions, arr(e.people).join(" ")], { find: S(e.title).slice(0, 40), pick: "meetings" }, e.proj, e.updated || e.added, e.id);
        arr(e.actions).filter(ok).forEach(function (a) { if (!a.done) add("deadlines", a.text, "To-do" + (a.due ? ", due " + dm(a.due) : ""), [a.owner, e.title], { find: S(a.text).slice(0, 40), pick: "todos" }, e.proj, e.updated || e.added, a.id); });
      } else {
        add("log", first(e.text, 140), (S(e.kind) || "note").replace(/^./, function (c) { return c.toUpperCase(); }) + ", " + dm(e.date), [e.text], { find: first(e.text, 40) }, e.proj, e.updated || e.added, e.id);
        if (e.ref && out.length) out[out.length - 1].ref = e.ref;
      }
    });
    arr(read("ideaboard.v1")).filter(ok).forEach(function (i) { add("ideas", i.title, "Idea", [i.notes, arr(i.tags).join(" ")], { find: S(i.title).slice(0, 40), pick: i.stage }, i.proj, i.updated || i.created, i.id); });
    var pr = obj(read("protocols.v1"));
    arr(pr.protocols).filter(ok).forEach(function (p) { add("protocols", p.title, "Protocol, " + arr(p.steps).length + " steps", [p.desc, arr(p.tags).join(" "), arr(p.reagents).map(function (r) { return r && r.name; }).join(" ")], null, p.proj, p.updated || p.created, p.id); });
    arr(pr.runs).filter(ok).forEach(function (r) { add("protocols", r.title, r.ended ? "Run, " + dm(day(+r.ended || 0)) : "Run in progress", [r.notes], { pick: "runs", at: r.id }, r.proj, r.ended || r.started, r.id); });
    var pl = obj(read("pipelines.v1"));
    arr(pl.pipelines).filter(ok).forEach(function (p) { add("pipelines", p.title, "Pipeline, " + arr(p.stages).length + " stages", [p.desc, p.env, p.inputs, arr(p.tags).join(" "), arr(p.stages).map(function (s) { return s && [s.text, s.prog, s.cmd].join(" "); }).join(" ")], null, p.proj, p.updated || p.created, p.id); });
    arr(pl.runs).filter(ok).forEach(function (r) { add("pipelines", r.name, r.ended ? "Pipeline run, " + dm(day(+r.ended || 0)) : "Pipeline run in progress", [r.title, r.notes, r.dir], { pick: "runs", at: r.id }, r.proj, r.ended || r.started, r.id); });
    arr(obj(read("deadlines.v1")).items).filter(ok).forEach(function (i) { add("deadlines", i.title, (i.done ? "Done, " : "Deadline, ") + dm(i.date), [i.notes, i.url], { find: S(i.title).slice(0, 40), pick: "dates" }, i.proj, i.updated || i.added, i.id); });
    arr(obj(read("deadlines.v1")).todos).filter(ok).forEach(function (x) { add("deadlines", x.text, "To-do" + (x.done ? ", done" : x.due ? ", due " + dm(x.due) : ""), [x.owner, x.from, x.notes, x.url], { find: S(x.text).slice(0, 40), pick: "todos" }, x.proj, x.updated || x.added, x.id); });
    var hp = obj(read("hpctracker.v1"));
    arr(hp.jobs).filter(ok).forEach(function (j) { add("jobs", j.name, "Calculation, " + (S(j.status) === "done" ? "completed" : S(j.status)), [j.cluster, j.soft, j.type, j.jobid, j.path, j.notes], { find: S(j.name).slice(0, 40), pick: "all" }, j.proj, j.updated || j.added, j.id); });
    arr(hp.allocs).filter(ok).forEach(function (a) { add("jobs", a.name, "HPC project, " + (+a.used || 0).toLocaleString("en-GB") + " of " + (+a.total || 0).toLocaleString("en-GB") + " " + S(a.unit), [a.cluster, a.notes], { pick: "allocs", at: a.id }, a.proj, a.usedAt || a.added, a.id); });
    arr(obj(read("benchlog.v1")).runs).filter(ok).forEach(function (r) { add("bench", r.sys, "Benchmark, " + (r.perf ? +(+r.perf).toPrecision(3) + (r.unit === "steps" ? " steps/day" : " ns/day") : "") + (r.atoms ? ", " + Number(r.atoms).toLocaleString("en-GB") + " atoms" : ""), [r.cluster, r.soft, r.flags, r.notes], { find: S(r.sys).slice(0, 40), at: r.id }, r.proj, r.updated || r.added, r.id); });
    arr(obj(read("jobscripts.v1")).items).filter(ok).forEach(function (x) { add("scripts", x.name, "Job script", [x.notes, obj(x.set).sw, obj(x.set).part, x.text], { load: "kept:" + x.id }, x.proj, x.updated || x.added, x.id); });
    var sl = obj(read("structlib.v1"));
    arr(sl.items).filter(ok).forEach(function (x) { add("viewer", x.name, "Structure" + (x.atoms ? ", " + Number(x.atoms).toLocaleString("en-GB") + " atoms" : ""), [x.notes, arr(x.ligs).join(" ")], { load: "kept:" + x.id }, x.proj, x.updated || x.added, x.id); });
    arr(sl.preps).filter(ok).forEach(function (x) { var s = obj(x.sum); add("qmmm", x.name, "QM/MM region" + (s.qm ? ", " + s.qm + " QM atoms" : ""), [x.notes, x.file, arr(x.region).map(function (r) { return r && r.id; }).join(" ")], { load: "kept:" + x.id }, x.proj, x.updated || x.added, x.id); });
    arr(obj(read("cmdvault.v1")).cmds).filter(ok).forEach(function (c) { add("commands", c.title, c.tool ? "Command, " + c.tool : "Command", [c.cmd, c.notes], null, c.proj, c.updated || c.added, c.id); });
    arr(obj(read("assays.v1")).assays).filter(ok).forEach(function (x) { add("assays", x.title || "Untitled assay", "Assay", [x.notes, x.model], null, x.proj, x.updated || x.created, x.id); });
    arr(obj(read("inventory.v1")).items).filter(ok).forEach(function (x) { if (!x.archived) add("inventory", x.name, "Inventory" + (x.loc ? ", " + x.loc : ""), [x.cas, x.formula, x.sup, x.cat, x.lot, x.owner, x.notes, x.feat], null, x.proj, x.updated || x.added, x.id); });
    arr(obj(read("paperlib.v1")).papers).filter(ok).forEach(function (p) { add("papers", p.title, [first(S(p.authors).split(";")[0], 30), p.year].filter(Boolean).join(", ") || "Paper", [p.authors, p.venue, p.doi].concat(arr(p.tags)), null, p.proj, p.updated || p.added, p.id); });
    if (has("graph")) { var tp = {}, tn = function (s) { return S(s).trim().toLowerCase(); }; arr(obj(read("paperlib.v1")).topics).filter(ok).forEach(function (t) { if (tn(t.name)) tp["t:" + tn(t.name)] = [S(t.name).trim(), 0, t.added]; }); arr(obj(read("paperlib.v1")).papers).filter(ok).forEach(function (p) { arr(p.tags).forEach(function (t) { if (!tn(t)) return; var x = tp["t:" + tn(t)] = tp["t:" + tn(t)] || [S(t).trim(), 0, p.added]; x[1]++; }); });
      Object.keys(tp).forEach(function (k) { add("graph", tp[k][0], "Topic, " + tp[k][1] + (tp[k][1] === 1 ? " paper" : " papers"), [], { load: "kept:topic:" + k.slice(2) }, "", tp[k][2], k); }); }
    var rd = obj(read("litradar.v1"));
    arr(rd.works).filter(ok).forEach(function (w) { add("radar", w.title, "Radar" + (w.seen ? "" : ", new"), [w.authors, w.venue, w.doi, w.abs], {}, "", w.found, w.id); });
    var sw = obj(read("structwatch.v1"));
    arr(sw.hits).filter(ok).forEach(function (h) { if (!h.hidden) add("watch", h.title, (h.db === "pdb" ? "PDB " : "UniProt ") + h.id, [h.mol, h.org, h.gene, arr(h.ec).join(" ")], h.db === "pdb" ? { load: "pdb:" + h.id } : arr(h.pdb)[0] ? { load: "pdb:" + h.pdb[0].id } : { load: "af:" + h.id }, "", h.found, h.key); });
    var mi = obj(read("mech.index"));
    Object.keys(mi).forEach(function (id) { var v = obj(mi[id]); add("schemes", v.name, "Mechanism scheme", [], { scheme: id }, "", v.updated, id); });
    var H = out.hpc = hpcKeys(hp.allocs, out.filter(function (r) { return r.app !== "jobs"; }));
    out.forEach(function (r) { if (H[norm(r.proj)]) { r.hpc = r.proj; r.proj = ""; } });
    return out;
  }
  /* An HPC project (an allocation of hours on a cluster) is a resource: it can belong to a project, it is not one. Clusters report the
     calculations under its name all the same, so a name an allocation has is taken for an HPC project, {key: name}, unless something
     else says that it is a project of yours too: it was made in Main (own, or keywords), or things of other
     apps are in it. A log entry made from a calculation says nothing, it only took the name over. hpc: said by hand */
  function hpcKeys(allocs, others, extra) {
    var m = Object.create(null), now = {}; extra = obj(extra || obj(read("controlcenter.v1")).projects);
    if (!allocs) { var ix = index(); return ix.hpc; }
    Object.keys(extra).forEach(function (k) { arr(obj(extra[k]).was).forEach(function (w) { now[w] = k; }); });
    arr(allocs).forEach(function (a) { var k = norm(a && a.name); if (k && (!now[k] || extra[k])) m[k] = S(a.name).trim(); });
    if (!Object.keys(m).length) return m;
    Object.keys(m).forEach(function (k) { var x = obj(extra[k]); if (!x.hpc && (x.own || arr(x.kw).length)) delete m[k]; });
    arr(others).forEach(function (r) { var k = norm(r && r.proj); if (k && m[k] && !obj(extra[k]).hpc && obj(r.ref).app !== "jobs") delete m[k]; });
    return m;
  }
  function search(q, list) {
    var toks = S(q).trim().toLowerCase().split(/\s+/).filter(Boolean); if (!toks.length) return [];
    q = toks.join(" ");
    return (list || index()).filter(function (r) { return toks.every(function (t) { return r.hay.indexOf(t) >= 0; }); })
      .map(function (r) { var t = r.title.toLowerCase(); return { r: r, s: (t.indexOf(q) >= 0 ? 4 : 0) + toks.filter(function (x) { return t.indexOf(x) >= 0; }).length + (r.t ? r.t / 1e14 : 0) }; })
      .sort(function (a, b) { return b.s - a.s; }).map(function (x) { return x.r; });
  }
  function openHit(r) {
    var o = r.opt || {};
    if (o.scheme) { try { localStorage.setItem("mech.last", o.scheme); } catch (e) { /* blocked */ } var sh = shell(); if (sh && sh.SUITE_ID === "paper-kit" && sh.suiteReload) sh.suiteReload("schemes"); go("schemes"); return; }
    go(o.load && !/^kept:/.test(o.load) ? "viewer" : r.app, o);
  }

  /* ---------------------------------------------------------------- projects */
  /* extra: the projects kept in Main: {key: {name, kw, was: [keys it had before], off: archived}} */
  function projects(list) {
    var m = {}, extra = obj(obj(read("controlcenter.v1")).projects), now = {}; list = list || index(); var H = list.hpc || {};
    Object.keys(extra).forEach(function (k) { arr(obj(extra[k]).was).forEach(function (w) { if (!extra[w]) now[w] = k; }); });
    list.forEach(function (r) { if (!r.proj) return; var k = norm(r.proj); if (now[k]) { k = now[k]; r = { proj: S(extra[k].name) || k, t: r.t }; } var o = m[k] || (m[k] = { name: r.proj, key: k, n: 0, last: 0 }); o.n++; if (r.t > o.last) o.last = r.t; });
    Object.keys(extra).forEach(function (k) { if (!m[k] && !H[k]) m[k] = { name: S(obj(extra[k]).name) || k, key: k, n: 0, last: 0 }; });
    return Object.keys(m).filter(function (k) { return !obj(extra[k]).off; }).map(function (k) { return m[k]; }).sort(function (a, b) { return b.last - a.last || a.name.localeCompare(b.name); });
  }
  function focus() { try { return localStorage.getItem("suite.focus") || ""; } catch (e) { return ""; } }
  function setFocus(p) { try { if (p) localStorage.setItem("suite.focus", p); else localStorage.removeItem("suite.focus"); } catch (e) { /* blocked */ } }
  function projOptions(cur, none) {
    var ps = projects(), k = norm(cur), has = !k || ps.some(function (p) { return p.key === k; });
    return '<option value="">' + esc(none || "No project") + "</option>" + (has ? "" : '<option selected value="' + esc(cur) + '">' + esc(cur) + "</option>") +
      ps.map(function (p) { return '<option value="' + esc(p.name) + '"' + (p.key === k ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") + '<option value="\u0001new">New project…</option>';
  }
  /* a project picker: the last option asks for a name */
  function wireProj(sel, done) {
    var was = sel.value;
    sel.addEventListener("change", function () {
      if (sel.value === "\u0001new") {
        var n = S(W.prompt("Name of the new project")).trim().slice(0, 60);
        if (!n) { sel.value = was; return; }
        var o = sel.ownerDocument.createElement("option"); o.value = n; o.textContent = n; sel.insertBefore(o, sel.lastElementChild); sel.value = n;
      }
      was = sel.value; if (done) done(sel.value);
    });
  }

  /* ---------------------------------------------------------------- writing into other apps
     The same shapes the apps write; read, change and write back in one step. */
  function put(key, def, fn) {
    try {
      var raw = localStorage.getItem(key), d = raw ? JSON.parse(raw) : def;
      if (!d || typeof d !== "object" || Array.isArray(d) !== Array.isArray(def)) throw new Error("That app's data has an unexpected shape; open it instead");
      fn(d); localStorage.setItem(key, JSON.stringify(d)); return true;
    } catch (e) { say(e && /quota/i.test(e.name) ? "Storage is full" : (e && e.message) || "Couldn't save"); return false; }
  }
  function addLog(x) {
    return put("researchlog.v1", { entries: [] }, function (d) {
      if (!Array.isArray(d.entries)) d.entries = []; var now = Date.now(), e = { id: uid(), added: now, text: S(x.text).trim(), kind: x.kind || "note", proj: S(x.proj).trim(), date: x.date || today(), pin: false, updated: now };
      if (x.ref) e.ref = x.ref; d.entries.push(e); if (e.proj) d.lastProj = e.proj;
    });
  }
  function addIdea(x) { return put("ideaboard.v1", [], function (d) { var now = Date.now(); d.push({ id: uid(), title: S(x.title).trim(), notes: S(x.notes).trim(), cat: "research", stage: "spark", tags: [], star: false, proj: S(x.proj).trim(), created: now, updated: now }); }); }
  function addDeadline(x) { return put("deadlines.v1", { items: [] }, function (d) { if (!Array.isArray(d.items)) d.items = []; var now = Date.now(); d.items.push({ id: uid(), done: false, added: now, title: S(x.title).trim(), kind: x.kind || "other", date: x.date, time: "", yearly: false, url: S(x.url), notes: S(x.notes).trim(), proj: S(x.proj).trim(), updated: now }); }); }
  function addTodo(x) { return put("deadlines.v1", { items: [], todos: [] }, function (d) { if (!Array.isArray(d.todos)) d.todos = []; var now = Date.now(), t = { id: uid(), done: false, doneAt: null, added: now, updated: now, text: S(x.text).trim(), due: S(x.due), owner: S(x.owner).trim(), proj: S(x.proj).trim(), from: S(x.from).trim(), url: S(x.url), notes: S(x.notes).trim() }; if (x.ref) t.ref = x.ref; d.todos.push(t); }); }
  function addJob(x) {
    var made = "";
    var ok = put("hpctracker.v1", { jobs: [], allocs: [] }, function (d) {
      if (!Array.isArray(d.jobs)) d.jobs = []; if (!Array.isArray(d.allocs)) d.allocs = []; var now = Date.now();
      made = uid();
      d.jobs.push({ id: made, added: now, submitted: now, name: S(x.name).trim(), status: "queued", proj: S(x.proj).trim(), cluster: S(x.cluster), soft: S(x.soft), type: S(x.type), jobid: S(x.jobid), seg: null, nodes: x.nodes == null ? null : x.nodes, cores: x.cores == null ? null : x.cores, gpus: x.gpus || null, start: null, wall: x.wall == null ? null : x.wall, done: null, target: null, unit: "", rate: null, path: "", notes: S(x.notes), updated: now, doneAt: now, end: null });
    });
    return ok && made;
  }

  /* ---------------------------------------------------------------- sheets */
  var CSS = ".lk-in{padding:26px 16px calc(18px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:14px;font-size:.95rem;line-height:1.4}" +
    ".lk-dlg{color:var(--t-ink);font-family:var(--t-font);width:100%;max-width:600px;margin:auto auto 0;border:0;padding:0;max-height:92vh;max-height:92dvh;overflow:auto;overscroll-behavior:contain}" +
    "@media (min-width:640px){.lk-dlg{margin:auto}}" +
    ".lk-dlg *{box-sizing:border-box}.lk-dlg [hidden]{display:none!important}.lk-dlg button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}.lk-dlg a{color:inherit;text-decoration:none}" +
    ".lk-h{display:flex;align-items:flex-start;gap:12px}.lk-h div{flex:1;min-width:0}.lk-h b{display:block;font-weight:600;font-size:1.08rem;line-height:1.3;overflow-wrap:anywhere}.lk-h small{color:var(--t-muted);font-size:.82rem}" +
    ".lk-x{width:40px;height:40px;margin:-8px -8px 0 0!important;border-radius:50%!important;display:grid;place-items:center;flex:0 0 auto;color:var(--t-muted)!important}" +
    ".lk-s{font-size:.8rem;font-weight:500;color:var(--t-muted);margin:0 0 -6px 4px;display:flex;justify-content:space-between;align-items:center}.lk-s button{color:var(--t-accent)!important;min-height:32px}" +
    ".lk-m{justify-content:flex-start;gap:9px;color:var(--t-text)}.lk-m .smark{width:27px;height:auto;flex:none}" +
    ".lk-g{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}" +
    ".lk-g > *{display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:68px;padding:8px 2px!important;border-radius:16px!important;text-align:center;font-size:.76rem!important;font-weight:400;line-height:1.2}" +
    ".lk-g > * > :last-child{max-width:100%;overflow:hidden;text-overflow:ellipsis}" +
    ".lk-g .i,.lk-g svg{color:var(--c,var(--t-accent));width:24px;height:24px}.lk-dlg svg{stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}" +
    ".lk-g > *:active{transform:scale(.96)}.lk-g > [aria-current],.lk-g > [aria-pressed=true]{background:color-mix(in srgb,var(--c,var(--t-accent)) 16%,transparent)!important}" +
    ".lk-l{display:flex;flex-direction:column;border-radius:18px;overflow:hidden;background:var(--g-clear)}" +
    ".lk-l > button{display:flex!important;gap:12px;align-items:center;text-align:left;width:100%;padding:11px 14px!important;min-height:54px}.lk-l > button + button{border-top:1px solid var(--g-hair)!important}.lk-l > button:active{background:var(--g-clear)!important}" +
    ".lk-l svg{width:20px;height:20px;flex:0 0 auto;color:var(--c)}.lk-menu .lk-l{background:none}.lk-menu .lk-l > button{padding:12px 4px!important;gap:16px;min-height:52px}.lk-menu .lk-l .i{color:var(--t-muted)}.lk-menu .lk-l b{font-weight:400;font-size:1rem}.lk-menu .dang,.lk-menu .dang .i{color:var(--t-red)!important}.lk-l span{min-width:0;flex:1}.lk-l b{display:block;font-weight:500;font-size:.93rem;overflow-wrap:anywhere}.lk-l small{color:var(--t-muted);font-size:.79rem}" +
    ".lk-f{display:flex;flex-direction:column;gap:10px}.lk-f label{display:flex;flex-direction:column;gap:5px;font-size:.82rem;color:var(--t-muted)}.lk-f :is(input,textarea,select),.lk-p select,.lk-q{width:100%;padding:11px 14px;min-height:46px;font-size:1rem;color:var(--t-ink)}.lk-f textarea{min-height:104px;resize:vertical;line-height:1.4}" +
    ".lk-p{display:flex;align-items:center;gap:10px}.lk-p > .i{color:var(--t-accent)}.lk-p select{flex:1;min-width:0}" +
    ".lk-k{display:flex;gap:6px;flex-wrap:wrap}.lk-k button{padding:8px 14px!important;min-height:38px;border-radius:999px!important;font-size:.88rem!important;color:var(--c)!important;box-shadow:inset 0 0 0 1px var(--g-line)}" +
    ".lk-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.lk-2 > *{min-width:0}.lk-r{display:flex;justify-content:flex-end;gap:8px}.lk-e{color:var(--t-muted);font-size:.88rem;margin:0;padding:2px 4px}" +
    /* the hub */
    ".lk-hub .lk-in{gap:14px;padding-top:22px}.lk-top{display:flex;align-items:center;gap:6px}.lk-top .lk-q{flex:1;min-width:0}.lk-top .lk-x{margin:0 -6px 0 0!important;width:46px;height:46px}" +
    ".lk-six{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.lk-six button{position:relative;display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:9px;min-height:96px;padding:12px 4px 10px!important;border-radius:20px!important;font-size:.88rem!important;font-weight:500;color:var(--t-ink)!important;background:var(--g-clear)!important;box-shadow:inset 0 0 0 1px var(--g-line);transition:transform .12s}" +
    ".lk-six button:active{transform:scale(.97)}.lk-six .smark{width:44px;height:auto;color:var(--t-ink)}.lk-six [aria-current]{background:color-mix(in srgb,var(--t-accent) 14%,transparent)!important;box-shadow:var(--n-on),var(--n-out)}.lk-six em{position:absolute;top:12px;right:14px;width:8px;height:8px;border-radius:50%}" +
    ".lk-in > .smark{display:block;width:84px;height:auto;color:var(--t-ink)}" +
    ".lk-found{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-bottom:10px}" +
    ".lk-app{display:flex!important;align-items:center;gap:11px;min-height:50px;padding:7px 12px!important;border-radius:15px!important;text-align:left;font-size:.93rem!important;background:var(--g-clear)!important}.lk-app span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lk-app svg{width:23px;height:23px;flex:none;color:var(--c)}.lk-app:active,.lk-app[aria-current]{background:color-mix(in srgb,var(--c) 15%,transparent)!important}.lk-dlg :is(.lk-app,.lk-six button):focus-visible{outline:2px solid var(--t-accent);outline-offset:1px}" +
    "@media (hover:hover){.lk-app:hover,.lk-six button:not([aria-current]):hover{background:color-mix(in srgb,var(--c,var(--t-accent)) 11%,transparent)!important}}" +
    /* on a computer: next to the bar */
    "@media (min-width:900px){.lk-hub{position:fixed;inset:0 auto 0 116px;margin:auto 0;height:max-content;width:min(720px,calc(100vw - 140px));max-width:none}.lk-hub .lk-in{padding:20px 22px;gap:16px}.lk-six{grid-template-columns:repeat(auto-fit,minmax(104px,1fr))}.lk-six button{min-height:104px}}" +
    /* the report */
    ".lk-report .lk-f{gap:12px}.lk-report .lk-tick{flex-direction:row;color:var(--t-ink);min-height:44px;padding:0 4px}.lk-report .lk-tick input{width:22px;min-height:0;height:22px;padding:0}.lk-pre{margin:-6px 0 0;padding:11px 14px;border-radius:14px;background:var(--g-clear);color:var(--t-muted);font:.78rem/1.5 var(--t-mono,monospace);white-space:pre-wrap;overflow-wrap:anywhere;max-height:150px;overflow:auto}.lk-pre[hidden],.lk-bad[hidden],.lk-r [hidden]{display:none!important}.lk-bad{color:var(--t-red)!important}" +
    /* choosing the apps */
    ".lk-suites{display:flex;flex-direction:column;gap:16px}.lk-suites fieldset{border:0;margin:0;padding:0;min-width:0}.lk-suites legend{display:flex;align-items:center;gap:9px;padding:0 4px 4px;font-size:.84rem;color:var(--t-muted)}.lk-suites legend .smark{width:27px;height:auto;color:var(--t-ink)}" +
    ".lk-tick{display:flex;align-items:center;gap:12px;min-height:50px;padding:5px 4px;cursor:pointer;border-radius:14px}.lk-tick + .lk-tick{border-top:1px solid var(--g-hair);border-radius:0}.lk-tick svg{width:22px;height:22px;flex:none;color:var(--c)}.lk-tick span{flex:1;min-width:0}.lk-tick b{display:block;font-weight:500;font-size:.94rem}.lk-tick small{display:block;color:var(--t-muted);font-size:.79rem;line-height:1.3}.lk-tick em{font-style:normal;font-size:.74rem;color:var(--t-muted);white-space:nowrap}.lk-tick input{width:22px;height:22px;flex:none;margin:0;accent-color:var(--t-accent)}.lk-tick:has(:disabled){cursor:default}.lk-tick:has(:disabled) input{opacity:.55}.lk-tick:not(:has(:checked)) :is(svg,span){opacity:.55}" +
    ".lk-end{position:sticky;bottom:0;align-items:center;margin:0 -16px calc(-18px - env(safe-area-inset-bottom,0px));padding:12px 16px calc(14px + env(safe-area-inset-bottom,0px));background:color-mix(in srgb,var(--t-raised) 88%,transparent);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);border-top:1px solid var(--g-hair)}.lk-end [data-n]{margin-right:auto;font-size:.84rem;color:var(--t-muted)}" +
    "@media (min-width:820px){.lk-apps{max-width:860px}.lk-suites{display:block;columns:2;column-gap:30px}.lk-suites fieldset{break-inside:avoid;margin-bottom:18px}}@media (min-width:1120px){.lk-apps{max-width:1080px}.lk-suites{columns:3}}" +
    ".lk-pop{position:fixed;margin:0;width:max-content;min-width:200px;max-width:min(300px,calc(100vw - 20px));max-height:min(76vh,560px);border-radius:20px!important;overflow:auto;padding:0;animation:lk-pop .16s cubic-bezier(.2,.9,.3,1.15)}@keyframes lk-pop{from{opacity:0;transform:scale(.86)}}.lk-pop::backdrop{background:rgba(0,0,0,.28)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}@media (prefers-reduced-motion:reduce){.lk-pop{animation:none}}" +
    ".lk-pop .lk-in{padding:6px;gap:0}.lk-pop .lk-pt{margin:0;padding:8px 12px 6px;font-size:.82rem;color:var(--t-muted);overflow-wrap:anywhere}.lk-pop button{display:flex!important;align-items:center;gap:13px;width:100%;min-height:46px;padding:8px 12px!important;border-radius:14px!important;text-align:left;font-size:.96rem!important}.lk-pop button:active,html:not([data-touch]) .lk-pop button:focus-visible{background:var(--g-clear)!important}@media (hover:hover){.lk-pop button:hover{background:var(--g-clear)!important}}" +
    ".lk-pop button > span{flex:1;min-width:0;overflow-wrap:anywhere}.lk-pop small{display:block;color:var(--t-muted);font-size:.77rem}.lk-pop .i{width:20px;height:20px;color:var(--t-muted);flex:none}.lk-pop .i:not([class*='i-']){visibility:hidden}.lk-pop button > .i:last-child:not(:first-child){color:var(--t-accent)}.lk-pop .dang,.lk-pop .dang .i{color:var(--t-red)!important}.lk-pop hr{border:0;height:1px;margin:4px 12px;background:var(--g-hair)}";
  function dialog(cls, html) {
    if (!D.getElementById("suite-link-css")) { var s = D.createElement("style"); s.id = "suite-link-css"; s.textContent = CSS; D.head.appendChild(s); }
    var d = D.createElement("dialog"); d.className = "lk-dlg " + cls; d.innerHTML = '<div class="lk-in">' + html + "</div>";
    D.body.appendChild(d);
    d.addEventListener("close", function () { setTimeout(function () { d.remove(); }, 40); });
    d.addEventListener("click", function (e) { e.stopPropagation(); if ((e.target === d && d.querySelector("[data-lx]")) || e.target.closest("[data-lx]")) d.close(); });
    d.showModal();
    return d;
  }
  var rows = function (list) {
    return '<div class="lk-l">' + list.map(function (r, i) { var a = APPS[r.app] || {}; return '<button type="button" data-hit="' + i + '" style="--c:var(' + a.color + ')">' + (a.icon || "") + "<span><b>" + esc(clip(r.title, 110)) + "</b><small>" + esc([a.label, r.sub, r.proj].filter(Boolean).join(" · ")) + "</small></span></button>"; }).join("") + "</div>";
  };
  function wireRows(box, list, d) { box.addEventListener("click", function (e) { var b = e.target.closest("[data-hit]"); if (!b) return; d.close(); openHit(list[+b.dataset.hit]); }); }

  /* small entry forms, used by the Connect sheet and by the hub */
  var KINDS = [["note", "Note", "--t-ink"], ["result", "Result", "--t-green"], ["problem", "Problem", "--t-red"], ["fix", "Fix", "--t-teal"], ["decision", "Decision", "--t-gold"]];
  function form(box, kind, pre, done) {
    var proj = '<label>Project<select data-f="proj">' + projOptions(pre.proj) + "</select></label>";
    var act = function (t) { return '<div class="lk-r"><button type="button" class="btn ghost" data-no style="padding:11px 16px">Cancel</button><button type="submit" class="btn primary" style="padding:11px 20px;min-height:46px">' + t + "</button></div>"; };
    var k = pre.kind || "note";
    box.innerHTML = '<form class="lk-f" novalidate>' + (kind === "log" ?
      '<div class="lk-k" role="radiogroup" aria-label="Kind">' + KINDS.map(function (x) { return '<button type="button" data-k="' + x[0] + '" aria-pressed="' + (x[0] === k) + '" style="--c:var(' + x[2] + ')">' + x[1] + "</button>"; }).join("") + '</div><label>Entry<textarea data-f="text" maxlength="6000" placeholder="What happened, what you found, what you decided">' + esc(pre.text || "") + "</textarea></label>" + proj + act("Add to log")
      : kind === "idea" ? '<label>Idea<input data-f="title" maxlength="200" value="' + esc(pre.title || "") + '"></label><label>Notes<textarea data-f="notes" maxlength="4000" placeholder="Why it matters, first step">' + esc(pre.notes || "") + "</textarea></label>" + proj + act("Add idea")
        : kind === "todo" ? '<label>What needs doing<input data-f="title" maxlength="400" value="' + esc(pre.title || "") + '"></label><div class="lk-2"><label>When (optional)<input data-f="date" type="date"></label><label>Who<input data-f="who" maxlength="80" placeholder="Me"></label></div>' + proj + act("Add to-do")
        : '<label>What<input data-f="title" maxlength="140" value="' + esc(pre.title || "") + '"></label><label>Date<input data-f="date" type="date" value="' + esc(pre.date || "") + '"></label>' + proj + act("Add deadline")) + "</form>";
    var f = box.firstChild, g = function (n) { var e = f.querySelector('[data-f="' + n + '"]'); return e ? e.value : ""; };
    wireProj(f.querySelector('[data-f="proj"]'));
    f.addEventListener("click", function (e) {
      var b = e.target.closest("[data-k]"); if (b) { k = b.dataset.k; [].forEach.call(f.querySelectorAll("[data-k]"), function (x) { x.setAttribute("aria-pressed", x === b); }); }
      if (e.target.closest("[data-no]")) { box.innerHTML = ""; if (done) done(false); }
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault(); var ok = false, need = kind === "log" ? "text" : "title";
      if (!g(need).trim()) { say(kind === "log" ? "Write something first" : "Give it a name first"); return; }
      if (kind === "log") ok = addLog({ text: g("text"), kind: k, proj: g("proj"), ref: pre.ref });
      else if (kind === "idea") ok = addIdea({ title: g("title"), notes: g("notes"), proj: g("proj") });
      else if (kind === "todo") ok = addTodo({ text: g("title"), due: g("date"), owner: g("who"), proj: g("proj"), ref: pre.ref, url: pre.url });
      else { if (!g("date")) { say("Pick a date first"); return; } ok = addDeadline({ title: g("title"), date: g("date"), proj: g("proj"), url: pre.url, notes: pre.notes }); }
      if (!ok) return;
      say(kind === "log" ? "Added to the research log" : kind === "idea" ? "Added to your ideas" : kind === "todo" ? "To-do added" : "Deadline added");
      box.innerHTML = ""; if (done) done(true);
    });
    var t = f.querySelector("textarea,input"); if (t) setTimeout(function () { t.focus({ preventScroll: true }); if (t.setSelectionRange && t.type !== "date") try { t.setSelectionRange(t.value.length, t.value.length); } catch (e) { /* not text */ } f.scrollIntoView({ block: "nearest" }); }, 60);
  }

  /* ---------------------------------------------------------------- the Connect sheet
     item: {app, title, sub, text, notes, url, proj, find, pick, id, setProj(p), extra:[{icon,label,run}]}; no: "todo" or "dl", what it is already */
  /* Items tied to more than one project on Main's map: controlcenter.v1 has ties [{n: "jobs|ID", p: project key}] */
  var KIND = { entries: "log", ideas: "ideas", protocols: "protocols", pruns: "protocols", pipelines: "pipelines", pipeRuns: "pipelines", deadlines: "deadlines", jobs: "jobs", allocs: "jobs", runs: "bench", cmds: "commands", assays: "assays", items: "inventory", papers: "papers" };
  function ties() {
    return arr(obj(read("controlcenter.v1")).ties).filter(function (t) { return t && typeof t.n === "string" && typeof t.p === "string"; })
      .map(function (t) { var i = t.n.indexOf("|"); return { app: KIND[t.n.slice(0, i)] || "", id: t.n.slice(i + 1), key: t.p }; });
  }
  function alsoIn(item) {
    var ps = projects(), k = norm(item.proj); return ties().filter(function (t) { return t.app === item.app && t.id === S(item.id) && t.key !== k; })
      .map(function (t) { return (ps.filter(function (p) { return p.key === t.key; })[0] || {}).name; }).filter(Boolean);
  }
  function related(item, proj) {
    var k = norm(proj), t = S(item.title).toLowerCase();
    var L = index().filter(function (r) { return !(r.app === item.app && (r.id === item.id || r.title.toLowerCase() === t)); });
    var refs = L.filter(function (r) { return r.ref && r.ref.app === item.app && S(r.ref.title).toLowerCase() === t; });
    var tied = {}; if (k) ties().forEach(function (t) { if (t.key === k) tied[t.app + "|" + t.id] = 1; });
    var same = k ? L.filter(function (r) { return (norm(r.proj) === k || tied[r.app + "|" + r.id]) && refs.indexOf(r) < 0; }).sort(function (a, b) { return b.t - a.t; }) : [];
    /* a few from each app rather than the last ten of one: take turns between the apps */
    var by = {}, mix = [], left = true, n = 0;
    same.forEach(function (r) { (by[r.app] = by[r.app] || []).push(r); });
    while (left) { left = false; for (var a in by) if (by[a][n]) { mix.push(by[a][n]); left = true; } n++; }
    return { refs: refs, same: mix };
  }
  function connect(item) {
    var a = APPS[item.app] || {}, proj = S(item.proj).trim();
    var ref = { app: item.app, title: clip(item.title, 120), find: S(item.find || item.title).slice(0, 40) }; if (item.pick) ref.pick = item.pick;
    var acts = []; if (item.app !== "log") acts.push(["log", "log", "Log entry", "--t-blue"]); if (item.no !== "todo") acts.push(["todo", "check", "To-do", "--t-accent"]); if (item.app !== "ideas") acts.push(["idea", "bulb", "Idea", "--t-violet"]); if (item.no !== "dl") acts.push(["dl", "calendar", "Deadline", "--t-gold"]);
    var extra = arr(item.extra).filter(Boolean), also = alsoIn(item);
    var d = dialog("lk-connect", '<div class="lk-h" style="--c:var(' + a.color + ')"><div><b>' + esc(clip(item.title, 140)) + "</b><small>" + esc([a.name, item.sub].filter(Boolean).join(" · ")) + '</small></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" +
      (item.setProj ? '<div class="lk-p">' + ico("folder") + '<select aria-label="Project" data-proj>' + projOptions(proj) + "</select></div>" : "") + (also.length ? '<p class="lk-e">Also in ' + esc(also.join(", ")) + ", by the map</p>" : "") +
      '<p class="lk-s">Turn it into</p><div class="lk-g" style="grid-template-columns:repeat(' + (function (n) { return n < 6 ? n || 1 : Math.ceil(n / 2); })(acts.length + extra.length) + ',minmax(0,1fr))">' +
      acts.map(function (x) { return '<button type="button" data-a="' + x[0] + '" style="--c:var(' + x[3] + ')">' + ico(x[1]) + "<span>" + x[2] + "</span></button>"; }).join("") +
      extra.map(function (x, i) { return '<button type="button" data-e="' + i + '" style="--c:var(' + (x.color || "--t-accent") + ')">' + ico(x.icon) + "<span>" + esc(x.label) + "</span></button>"; }).join("") +
      '</div><div data-form></div><div data-rel style="display:flex;flex-direction:column;gap:12px"></div>');
    var box = d.querySelector("[data-form]"), rel = d.querySelector("[data-rel]"), shown = [];
    function paint() {
      var R = related(item, proj); shown = R.refs.concat(R.same).slice(0, 7); var more = R.refs.length + R.same.length - shown.length;
      rel.innerHTML = '<p class="lk-s"><span>' + (proj ? "Also in " + esc(proj) : "Connected") + "</span>" + (proj ? '<button type="button" data-page>Project page' + (more > 0 ? " (" + more + " more)" : "") + "</button>" : "") + "</p>" +
        (shown.length ? rows(shown) : '<p class="lk-e">' + (proj ? "Nothing else in this project yet." : item.setProj ? "Pick a project above to gather everything related, from every app." : "Nothing linked to it yet.") + "</p>");
    }
    paint();
    rel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-hit]");
      if (b) { d.close(); openHit(shown[+b.dataset.hit]); } else if (e.target.closest("[data-page]")) { d.close(); openProject(proj); }
    });
    var sel = d.querySelector("[data-proj]");
    if (sel) wireProj(sel, function (v) { proj = v; try { item.setProj(v); say(v ? "In " + v : "Removed from the project"); } catch (e) { say("Couldn't save"); } paint(); });
    d.querySelector(".lk-g").addEventListener("click", function (e) {
      var x = e.target.closest("[data-e]"); if (x) { d.close(); extra[+x.dataset.e].run(); return; }
      var b = e.target.closest("[data-a]"); if (!b) return;
      [].forEach.call(d.querySelectorAll("[data-a]"), function (q) { q.setAttribute("aria-pressed", q === b); });
      var end = function () { [].forEach.call(d.querySelectorAll("[data-a]"), function (q) { q.setAttribute("aria-pressed", "false"); }); paint(); };
      var p = proj || (item.setProj ? "" : focus());
      if (b.dataset.a === "log") form(box, "log", { text: item.text || item.title + ": ", kind: item.kind, proj: p, ref: ref }, end);
      else if (b.dataset.a === "todo") form(box, "todo", { title: item.idea || (item.app === "log" ? "" : item.title), url: item.url, proj: p, ref: ref }, end);
      else if (b.dataset.a === "idea") form(box, "idea", { title: item.idea || "", notes: "From " + S(a.label).toLowerCase() + ": " + item.title + (item.url ? "\n" + item.url : ""), proj: p }, end);
      else form(box, "dl", { title: item.title, url: item.url, notes: "", proj: p }, end);
    });
    return d;
  }
  function openProject(p) {
    try { var u = obj(read("controlcenter.ui")); u.proj = norm(p); u.view = "projects"; localStorage.setItem("controlcenter.ui", JSON.stringify(u)); } catch (e) { /* blocked */ }
    if (W.top === W && W.showProject) { W.showProject(norm(p)); return; }
    topPage().location.href = "control-center.html#projects";
  }

  /* a suite's mark, the drawing on its launcher icon, in the text colour over its own range (src/lib/suite-marks.json). "main" is SciAscent's own, in the colours of the palette */
  var MARKS = {"box": "12.6 12.7 96.9 69.1", "stroke": 1.6, "range": "M27.32 57.8L39.6 66L44.8 58.4L50 66.2L55.2 58.4L60.4 66L72.68 57.8L77.36 65.6L87.3 50.34Q88.5 48.5 89.59 50.26L105.55 76Q108.65 81 102.65 81H19.4Q13.4 81 16.4 76Z", "route": "M55.91 81.8L59.61 80.58L61.26 79.92L62.71 79.21L63.36 78.82L63.96 78.38L64.51 77.89L65 77.3L65.39 76.6L65.62 75.79L65.64 74.92L65.44 74.09L65.04 73.3L64.47 72.63L63.84 72.14L63.16 71.74L62.45 71.42L60.89 70.93L59.19 70.56L57.37 70.28L49.92 69.5L48.31 69.29L46.37 68.9L45.9 68.76L45.37 68.53L45.59 68.28L45.9 68.02L48.01 66.59L48.95 65.78L49.54 65.09L49.82 64.7L50.3 63.82L50.5 63.33L50.82 62.24L50.93 61.64L51.05 60.32L51.05 59.63L48.95 59.57L48.86 60.76L48.67 61.72L48.4 62.5L47.89 63.4L47.5 63.87L46.83 64.46L46.08 64.96L44.7 65.76L43.86 66.37L43.33 66.92L42.9 67.61L42.71 68.11L42.64 68.83L42.83 69.61L43.24 70.24L43.75 70.7L44.31 71.04L44.91 71.32L46.26 71.77L48.64 72.28L55.97 73.41L58.5 73.91L60.55 74.5L61.47 74.92L61.84 75.18L61.3 75.55L60.36 76.01L59.07 76.5L57.48 76.99L54.66 77.73L45.45 79.88L41.69 80.83L39.2 81.53L39.29 81.8ZM61.96 75.3L61.95 75.33L61.93 75.27Z", "suites": {"main": {"cap": "M43.6 13.5H56.4a2.6 2.6 0 0 1 0 5.2H56V30L69.2 52L60.4 60.2L55.2 52.6L50 60.4L44.8 52.6L39.6 60.2L30.8 52L44 30V18.7H43.6a2.6 2.6 0 0 1 0-5.2Z", "c": ["var(--t-grad1)", "var(--t-grad2)", "var(--t-grad3)"]}, "lab-notebook": {"cap": "M28.43 20.22L28.02 20.31L27.53 20.55L27.12 20.92L26.88 21.25L26.67 21.76L26.6 22.3L26.67 22.84L26.82 23.23L27.03 23.58L27.42 23.97L27.77 24.18L28.29 24.36L28.7 24.4L33 24.4L33 30.2L28.7 30.2L28.29 30.24L27.9 30.36L27.32 30.72L26.88 31.25L26.71 31.62L26.62 32.03L26.64 32.71L26.82 33.23L27.22 33.78L27.65 34.12L28.16 34.33L28.7 34.4L33 34.4L33 40.2L28.7 40.2L28.29 40.24L27.9 40.36L27.32 40.72L27.03 41.02L26.82 41.37L26.67 41.76L26.6 42.16L26.67 42.84L26.88 43.35L27.22 43.78L27.65 44.12L28.16 44.33L28.7 44.4L33 44.4L33 54.05L39.6 60.2L44.8 52.6L50 60.4L55.2 52.6L60.4 60.2L69.2 52L69.19 17.71L69.05 16.84L68.74 16.01L68.27 15.26L67.88 14.82L67.44 14.43L66.95 14.1L66.15 13.74L65.58 13.59L64.7 13.5L37.5 13.5L36.91 13.54L36.05 13.74L35.51 13.96L35 14.26L34.53 14.62L34.12 15.03L33.6 15.75L33.24 16.55L33.04 17.41L33 18L33 20.2ZM47.5 26.8L46.76 26.68L46.35 26.49L45.98 26.23L45.51 25.65L45.32 25.24L45.22 24.8L45.24 24.05L45.38 23.62L45.59 23.22L45.87 22.87L46.22 22.59L46.62 22.38L47.05 22.24L47.5 22.2L60.8 22.22L61.52 22.44L62.13 22.87L62.49 23.35L62.76 24.05L62.8 24.5L62.76 24.95L62.62 25.38L62.41 25.78L62.13 26.13L61.78 26.41L61.38 26.62L60.95 26.76L60.5 26.8ZM47.5 36.3L47.05 36.26L46.62 36.12L45.98 35.73L45.51 35.15L45.32 34.74L45.22 34.3L45.24 33.55L45.38 33.12L45.59 32.72L46.1 32.18L46.48 31.94L46.9 31.78L47.5 31.7L56.3 31.72L57.02 31.94L57.52 32.27L57.99 32.85L58.22 33.4L58.3 33.85L58.28 34.3L58.18 34.74L57.99 35.15L57.73 35.52L57.4 35.82L57.02 36.06L56.6 36.22L56 36.3Z", "c": ["#7CCBFF", "#3F86FF", "#4A55FF"]}, "literature-hub": {"cap": "M28.82 16.45L28.32 16.62L27.91 16.95L27.63 17.4L27.5 17.91L27.5 48.92L39.6 60.2L44.8 52.6L50 60.4L55.2 52.6L60.4 60.2L72.5 48.93L72.5 18.02L72.47 17.7L72.33 17.3L72.16 17.03L71.85 16.74L71.48 16.53L70.96 16.42L67.86 16.58L65.95 16.77L64.11 17.03L62.86 17.25L61.11 17.65L59.92 17.97L58.27 18.5L56.12 19.38L54.09 20.42L52.2 21.66L52.2 45.64L52.13 46.07L51.97 46.47L51.75 46.84L51.45 47.15L51.1 47.41L50.71 47.58L50 47.7L49.29 47.58L48.9 47.41L48.55 47.15L48.25 46.84L48.03 46.47L47.87 46.07L47.8 45.64L47.8 21.66L45.94 20.44L43.91 19.39L41.76 18.51L39.5 17.8L37.14 17.25L34.66 16.84L31.49 16.53L29.5 16.43Z", "c": ["#C9FF3D", "#3DF58B", "#1FD6C1"]}, "hpc-workbench": {"cap": "M39.04 13.51L38.74 13.59L38.41 13.8L38.16 14.1L38.04 14.39L38 14.7L38 17.6L36.76 17.62L36.26 17.74L35.8 17.95L35.39 18.25L34.94 18.76L34.7 19.21L34.55 19.69L34.5 20.2L34.5 31.8L34.59 32.47L34.7 32.79L34.94 33.24L35.15 33.51L35.52 33.86L35.8 34.05L36.26 34.26L36.93 34.39L38.4 34.4L38.41 37.78L38.59 38.3L38.81 38.59L39.02 38.76L39.35 38.93L39.71 39L43.2 39L43.65 38.93L43.98 38.76L44.25 38.52L44.46 38.22L44.57 37.87L44.6 34.4L46.07 34.39L46.41 34.35L46.89 34.2L47.34 33.96L47.74 33.64L48.06 33.24L48.3 32.79L48.45 32.31L48.49 31.97L48.5 27.42L49.25 27.6L50.63 28.08L51.96 28.69L53.21 29.45L54.37 30.34L54.91 30.82L55.91 31.89L56.37 32.46L57.18 33.67L57.54 34.3L58.15 35.63L58.61 37.02L58.79 37.72L59.02 39.17L59.1 40.62L59.08 41.35L59.02 42.08L58.78 43.52L58.39 44.93L57.84 46.28L57.16 47.57L56.76 48.19L56 49.2L32.19 49.21L31.89 49.28L31.51 49.47L31.2 49.75L30.97 50.09L30.85 50.39L30.8 50.7L30.8 52L39.6 60.2L44.8 52.6L50 60.4L55.2 52.6L60.4 60.2L69.2 52L69.2 50.7L69.12 50.29L68.87 49.83L68.65 49.6L68.4 49.41L68.11 49.28L67.7 49.2L64.21 49.2L64.99 47.26L65.59 45.13L65.96 42.94L66.1 40.73L65.99 38.52L65.65 36.33L65.07 34.19L64.26 32.12L63.78 31.12L63.14 29.99L61.89 28.16L61.2 27.3L59.8 25.82L58.98 25.07L57.98 24.26L56.14 23.02L55.17 22.47L53.33 21.62L52.12 21.16L51.06 20.84L49.98 20.57L48.5 20.31L48.45 19.69L48.23 19.05L47.96 18.62L47.48 18.14L47.05 17.87L46.41 17.65L46.07 17.61L45 17.6L44.99 14.54L44.84 14.1L44.53 13.75L44.26 13.59L43.88 13.5ZM33.29 42.03L32.99 42.12L32.71 42.27L32.4 42.55L32.21 42.8L32.08 43.09L32.01 43.39L32 44.4L32.08 44.91L32.21 45.2L32.4 45.45L32.63 45.67L32.89 45.83L33.39 45.99L49 46L49.31 45.95L49.61 45.83L50.03 45.53L50.33 45.11L50.49 44.61L50.5 43.5L50.45 43.19L50.33 42.89L50.1 42.55L49.79 42.27L49.41 42.08L49.11 42.01L33.6 42Z", "c": ["#FFE45C", "#FFB02E", "#FF7A3D"]}, "structure-studio": {"cap": "M39.46 16.4L39.22 15.85L39.12 15.4L39.01 14.53L38.75 13.87L38.56 13.58L38.2 13.19L37.92 12.97L37.46 12.72L36.95 12.56L36.43 12.5L35.9 12.55L35.39 12.7L34.92 12.94L34.51 13.27L34.17 13.68L33.92 14.14L33.76 14.65L33.7 15.17L33.74 16L33.88 16.79L34.09 17.55L34.43 18.4L34.78 19.09L35.19 19.76L36.15 21.01L36.69 21.61L37.82 22.69L39.9 24.36L41.98 25.79L47.22 22.7L45.18 21.43L42.95 19.9L57.05 19.9L55.55 20.96L53.29 22.4L44.75 27.38L41.43 29.47L39.9 30.54L38.48 31.65L37.19 32.79L36.05 34.01L35.19 35.14L34.78 35.81L34.33 36.72L34.05 37.48L33.88 38.11L33.77 38.75L33.7 39.55L33.74 40.5L33.88 41.29L34.09 42.05L34.43 42.9L35.08 44.09L35.65 44.89L36.6 46.01L37.27 46.69L38.48 47.75L39.42 48.5L35.5 48.5L30.8 52L39.6 60.2L44.8 52.6L50 60.4L55.2 52.6L60.4 60.2L69.2 52L64.5 48.5L60.58 48.5L61.52 47.75L62.73 46.69L63.4 46.01L64.35 44.89L64.92 44.09L65.57 42.9L65.91 42.05L66.15 41.15L66.26 40.5L66.3 39.85L66.27 39.05L66.12 38.11L65.91 37.35L65.57 36.5L64.92 35.31L64.35 34.51L63.4 33.39L62.18 32.21L60.83 31.09L59.35 30L58.02 29.11L52.78 32.2L55.55 33.94L57.49 35.33L59.03 36.65L59.8 37.45L60.29 38.1L39.71 38.1L40.56 37.06L41.44 36.22L42.51 35.33L43.77 34.41L45.18 33.47L47.52 32.02L54.4 28.02L57.74 25.98L60.1 24.36L62.18 22.69L63.4 21.51L64.35 20.39L65.22 19.09L65.67 18.18L66.09 16.92L66.27 15.85L66.27 14.82L66.15 14.31L66.01 13.98L65.73 13.54L65.36 13.15L64.93 12.85L64.44 12.64L63.93 12.52L63.4 12.51L62.88 12.6L62.38 12.79L62.08 12.97L61.67 13.31L61.25 13.87L60.99 14.53L60.88 15.4L60.78 15.85L60.54 16.4L60.22 16.9L39.78 16.9ZM49.42 48.5L45.18 45.93L43.77 44.99L42.51 44.07L41.44 43.18L40.56 42.34L39.9 41.57L39.58 41.1L60.42 41.1L59.8 41.95L59.03 42.75L58.05 43.62L56.88 44.52L55.55 45.46L54.07 46.41L50.58 48.5Z", "c": ["#FF6AE0", "#C653FF", "#7A5CFF"]}, "paper-kit": {"cap": "M49.03 15.78L48.64 16.61L47.77 18.25L46.27 20.64L44.61 23L40.35 28.67L38.5 31.28L36.72 34.05L35.06 37.03L34.05 39.16L33.58 40.27L32.73 42.6L32.35 43.82L31.68 46.37L31.4 47.71L30.96 50.52L30.8 52L39.6 60.2L44.8 52.6L50 60.4L55.2 52.6L60.4 60.2L69.2 52L68.84 49.1L68.6 47.71L68.01 45.07L67.27 42.6L66.42 40.27L65.45 38.08L64.94 37.03L63.85 35.01L62.7 33.1L60.89 30.39L59.03 27.84L55.39 23L54.27 21.43L53.21 19.85L52.23 18.25L51.36 16.61L50.61 14.94L50 13.2L49.71 14.08ZM51.91 34.88L52.78 35.34L53.54 35.96L54.16 36.72L54.62 37.59L54.9 38.52L55 39.5L54.9 40.48L54.62 41.41L54.16 42.28L53.54 43.04L52.78 43.66L51.91 44.12L50.98 44.4L50 44.5L49.02 44.4L48.09 44.12L47.43 43.79L46.83 43.37L46.3 42.86L45.84 42.28L45.38 41.41L45.15 40.71L45.02 39.99L45.01 39.25L45.1 38.52L45.29 37.82L45.59 37.14L45.98 36.52L46.46 35.96L47.02 35.48L47.64 35.09L48.1 34.88L48.12 22.75L48.3 22.16L48.66 21.66L49.16 21.3L49.75 21.12L50.12 21.1L50.49 21.16L50.84 21.3L51.16 21.49L51.43 21.75L51.65 22.05L51.8 22.39L51.88 22.75Z", "c": ["#FFA36B", "#FF5F7E", "#E33FA0"]}}}, markN = 0;
  function suiteMark(id) {
    var m = MARKS.suites && MARKS.suites[id]; if (!m) return "";
    var g = "smk" + (++markN);
    return '<svg class="smark" viewBox="' + MARKS.box + '" aria-hidden="true"><defs><linearGradient id="' + g + '" gradientUnits="userSpaceOnUse" x1="13" y1="58" x2="106" y2="76">' +
      m.c.map(function (c, i) { return '<stop offset="' + [0, 0.48, 1][i] + '" stop-color="' + c + '"/>'; }).join("") + "</linearGradient></defs>" +
      '<g stroke-width="' + MARKS.stroke + '" stroke-linejoin="round" fill-rule="evenodd"><path d="' + m.cap + '" fill="currentColor" stroke="currentColor"/><path d="' + MARKS.range + '" fill="url(#' + g + ')" stroke="url(#' + g + ')"/></g><path d="' + MARKS.route + '" fill="currentColor"/></svg>';
  }

  /* ---------------------------------------------------------------- the hub */
  var appBtn = function (a, cls, cur) { return '<button type="button" class="' + cls + '" data-app="' + a.id + '" style="--c:var(' + a.color + ')"' + (a.id === cur ? ' aria-current="page"' : "") + ">" + a.icon + "<span>" + esc(a.label) + "</span></button>"; };
  /* the app of a suite that was open last, or its first */
  function lastIn(s) { var id = ""; try { id = localStorage.getItem("suite." + s.id + ".tab") || ""; } catch (e) { /* blocked */ } var L = s.apps.filter(mine); return (L.filter(function (a) { return a.id === id; })[0] || L[0] || {}).id; }
  /* a search over everything, Main, and the suites; the apps of a suite are in its bar */
  function hub(opt) {
    opt = opt || {};
    var list = null, hits = [], fine = W.matchMedia && W.matchMedia("(hover:hover) and (pointer:fine)").matches, here = (APPS[opt.current] || {}).suite;
    var d = dialog("lk-hub", '<div class="lk-top"><input class="search lk-q" type="search" placeholder="Search every app" aria-label="Search every app" autocomplete="off" enterkeyhint="search"><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" +
      '<div class="lk-six" data-main><button type="button" data-go="today">' + suiteMark("main") + '<span>Main</span>' + (opt.dot ? '<em style="background:' + opt.dot + '"></em>' : "") + "</button>" +
      REG.filter(function (s) { return s.apps.some(mine); }).map(function (s) { return '<button type="button" data-suite="' + s.id + '"' + (s.id === here ? ' aria-current="page"' : "") + ">" + suiteMark(s.id) + "<span>" + esc(s.short) + "</span></button>"; }).join("") + "</div><div data-hits hidden></div>");
    var el = function (s) { return d.querySelector(s); }, q = el(".lk-q"), main = el("[data-main]"), out = el("[data-hits]"), t = null;
    if (fine) q.focus({ preventScroll: true }); else { q.blur(); el("[data-lx]").focus({ preventScroll: true }); } d.scrollTop = 0;
    function find() {
      var v = q.value.trim(); main.hidden = !!v; out.hidden = !v; if (!v) return;
      if (!list) list = index().filter(function (r) { return has(r.app); });
      var ap = ORDER.filter(function (a) { return mine(a) && (a.label + " " + a.name).toLowerCase().indexOf(v.toLowerCase()) >= 0; }).slice(0, 4);
      hits = search(v, list).slice(0, 40);
      out.innerHTML = (ap.length ? '<div class="lk-found">' + ap.map(function (a) { return appBtn(a, "lk-app", opt.current); }).join("") + "</div>" : "") + (hits.length ? rows(hits) : ap.length ? "" : '<p class="lk-e">Nothing matches in any app.</p>');
    }
    q.addEventListener("input", function () { clearTimeout(t); t = setTimeout(find, 90); });
    d.addEventListener("keydown", function (e) {
      var a = D.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      if (a === q && e.key === "Enter" && q.value.trim()) { e.preventDefault(); clearTimeout(t); find(); var b = out.querySelector("button"); if (b) b.click(); return; }
      if (!typing && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) { q.focus(); return; }
      var v = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key]; if (!v || (typing && (a !== q || v[0]))) return;
      /* the nearest button that way */
      var r = a.getBoundingClientRect(), x = a === q ? r.left + 30 : r.left + r.width / 2, y = r.top + r.height / 2, best = null, n = 1e9;
      [].forEach.call(d.querySelectorAll("button"), function (b) { var z = b.getBoundingClientRect(); if (b === a || !z.width || getComputedStyle(b).visibility === "hidden") return; var dx = z.left + z.width / 2 - x, dy = z.top + z.height / 2 - y, on = dx * v[0] + dy * v[1], by = Math.abs(dx * v[1]) + Math.abs(dy * v[0]); if (on > 6 && on + by * 2.2 < n) { n = on + by * 2.2; best = b; } });
      if (best) { e.preventDefault(); best.focus(); } else if (v[1] < 0) { e.preventDefault(); q.focus(); }
    });
    d.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.app) { d.close(); go(b.dataset.app); }
      else if (b.dataset.hit) { d.close(); openHit(hits[+b.dataset.hit]); }
      else if (b.dataset.go) { d.close(); go(b.dataset.go); }
      else if (b.dataset.suite) { d.close(); if (b.dataset.suite !== here) go(lastIn(REG.filter(function (s) { return s.id === b.dataset.suite; })[0])); }
    });
    return d;
  }

  /* "About" buttons: <button data-about="id"> shows the <template id="id"> in a sheet */
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-about]"); if (!b) return;
    var t = D.getElementById(b.getAttribute("data-about")); if (!t) return;
    var d = dialog("lk-about", '<div class="lk-h"><div><b>' + esc(b.getAttribute("data-title") || D.title) + '</b></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + '</button></div><div style="color:var(--t-muted);display:flex;flex-direction:column;gap:10px"></div>');
    d.querySelector(".lk-in").lastChild.appendChild(t.content.cloneNode(true));
  });

  /* ---------------------------------------------------------------- an item's actions, in a sheet */
  /* items: [{icon, label, sub, danger, run}] */
  function menu(title, items) {
    /* where some have a sign, the others leave its room free, so that the names stand in one line */
    var gap = items.some(function (x) { return x.icon; }) ? '<i class="i i-none"></i>' : "", d = dialog("lk-menu", (title ? '<div class="lk-h"><div><b>' + esc(clip(title, 90)) + '</b></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" : "") +
      '<div class="lk-l">' + items.map(function (x, i) { return '<button type="button" data-i="' + i + '"' + (x.danger ? ' class="dang"' : "") + ">" + (x.icon ? ico(x.icon) : gap) + "<span><b>" + esc(x.label) + "</b>" + (x.sub ? "<small>" + esc(x.sub) + "</small>" : "") + "</span></button>"; }).join("") + "</div>");
    d.querySelector(".lk-l").addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (!b) return; d.close(); items[+b.dataset.i].run(); });
    return d;
  }

  /* ---------------------------------------------------------------- hold */
  /* Holding a finger on something, or a right-click, opens its actions in a small window beside it. press(css, fn) says what a
     kind of element offers; the innermost one under the finger counts, and all that is said about it is put together, with what
     deletes at the end. Items: {icon, label, sub, danger, run}, {sep: true}, or null */
  var PRESS = [], HOLD = 420, popped = null, let_go = 0, eat = 0;
  function press(css, fn) { PRESS.push([css, fn]); }
  function holdable(t, at) {
    if (!t || !t.closest || t.closest("input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable],[data-nohold],.lk-pop")) return null;
    var best = null;
    PRESS.forEach(function (p) {
      var el = t.closest(p[0]); if (!el) return;
      if (!best || (best.el !== el && best.el.contains(el))) best = { el: el, fns: [p[1]] }; else if (best.el === el) best.fns.push(p[1]);
    });
    if (!best) return null;
    var title = "", items = [];
    best.fns.forEach(function (fn) { var x = null; try { x = fn(best.el, t, at || [0, 0]); } catch (e) { if (W.console) console.warn(e); } if (!x) return; if (!Array.isArray(x)) { title = x.title || title; x = x.items; } items = items.concat(arr(x)); });
    items = items.filter(Boolean); items = items.filter(function (x) { return !x.danger && !x.late; }).concat(items.filter(function (x) { return x.late && !x.danger; }), items.filter(function (x) { return x.danger; }));
    return items.some(function (x) { return x.run; }) ? { el: best.el, title: title, items: items } : null;
  }
  /* held: a finger is still down on what it opened from, as on the project map */
  function pop(x, y, title, items, el, held) {
    if (held) eat = 1;
    items = arr(items).filter(Boolean); items = items.filter(function (z) { return !z.danger; }).concat(items.filter(function (z) { return z.danger; }));
    if (popped) popped.close();
    var d = dialog("lk-pop", (title ? '<p class="lk-pt">' + esc(clip(title, 70)) + "</p>" : "") + items.map(function (it, i) {
      return it.sep ? '<hr>' : '<button type="button" data-i="' + i + '"' + (it.danger ? ' class="dang"' : "") + (it.on != null ? ' aria-pressed="' + !!it.on + '"' : "") + ">" + (it.icon ? ico(it.icon) : '<i class="i"></i>') + "<span>" + esc(it.label) + (it.sub ? "<small>" + esc(it.sub) + "</small>" : "") + "</span>" + (it.on ? ico("check") : "") + "</button>"; }).join(""));
    popped = d; var w = d.offsetWidth, h = d.offsetHeight, m = 10, VW = W.innerWidth, VH = W.innerHeight - (parseFloat(getComputedStyle(D.documentElement).getPropertyValue("--dock")) || 0), up = y + 14 + h > VH - m && y - 14 - h > m;
    var X = Math.max(m, Math.min(VW - w - m, x - w / 2)), Y = up ? y - 14 - h : Math.max(m, Math.min(VH - h - m, y + 14));
    d.style.left = X + "px"; d.style.top = Y + "px"; d.style.transformOrigin = (x - X) + "px " + (y - Y) + "px";
    if (el) el.classList.add("q-held");
    d.addEventListener("close", function () { if (el) el.classList.remove("q-held"); if (popped === d) popped = null; });
    d.addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (!b) return; if (Date.now() - let_go < 250 && let_go > d._at) return; d.close(); items[+b.dataset.i].run(); });
    d._at = Date.now(); return d;
  }
  function openHeld(h, x, y) { pop(x, y, h.title, h.items, h.el); if (navigator.userActivation && navigator.userActivation.hasBeenActive && navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* no motor */ } }
  (function () {
    var t = null, at = null;
    var stop = function () { clearTimeout(t); t = null; };
    D.addEventListener("pointerdown", function (e) {
      stop(); if (e.pointerType === "mouse" || !e.isPrimary) return; var el = e.target; at = [e.clientX, e.clientY];
      t = setTimeout(function () { t = null; var h = holdable(el, at); if (!h || popped) return; eat = 1; openHeld(h, at[0], at[1]); }, HOLD);
    }, true);
    D.addEventListener("pointermove", function (e) { if (t && at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 9) stop(); }, true);
    D.addEventListener("scroll", stop, true); D.addEventListener("pointercancel", function () { stop(); if (eat) { eat = 0; let_go = Date.now(); } }, true);
    D.addEventListener("pointerup", function () { stop(); if (eat) { eat = 0; let_go = Date.now(); } }, true);
    /* lifting the finger is not a tap, neither on what was held nor beside the window */
    D.addEventListener("click", function (e) { if (Date.now() - let_go < 350 && !(e.detail === 0)) { e.preventDefault(); e.stopImmediatePropagation(); let_go = 0; } }, true);
    D.addEventListener("contextmenu", function (e) {
      if (popped || eat) { e.preventDefault(); return; } var h = holdable(e.target, [e.clientX, e.clientY]); if (!h) return; e.preventDefault(); stop();
      var r = h.el.getBoundingClientRect(), x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + Math.min(40, r.height / 2); if (e.pointerType === "touch") eat = 1; openHeld(h, x, y);
    });
    D.addEventListener("dragstart", function (e) { if (popped || eat) e.preventDefault(); }, true);
  })();
  /* the text of a card, as it reads */
  function plainText(el) {
    var c = el.cloneNode(true); [].forEach.call(c.querySelectorAll("button:not(.linky),.acts,.i,svg,select,input,.q-more"), function (x) { x.remove(); });
    [].forEach.call(c.querySelectorAll("p,div,h2,h3,h4,li,summary,br,section"), function (x) { x.appendChild(D.createTextNode("\n")); }); [].forEach.call(c.querySelectorAll("span,a,b"), function (x) { x.appendChild(D.createTextNode(" ")); });
    return c.textContent.split("\n").map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean).join("\n");
  }
  function copy(t, msg) {
    var no = function () { var a = D.createElement("textarea"); a.value = t; a.style.cssText = "position:fixed;opacity:0"; D.body.appendChild(a); a.select(); try { D.execCommand("copy"); say(msg || "Copied"); } catch (e) { say("Copy not available"); } a.remove(); };
    try { navigator.clipboard.writeText(t).then(function () { say(msg || "Copied"); }, no); } catch (e) { no(); }
  }
  var titleOf = function (c) { var h = c.querySelector("h3,.mtitle,.body,.t"); return h ? clip(h.textContent, 60) : ""; };
  /* a card offers what its buttons do, opening it, and its text */
  press("article", function (c) {
    var row = c.querySelector(".q-row"), items = row ? rowItems(row, true) : [], tap = c.closest('[data-tap="edit"]'), ed = row && row.querySelector('[data-act="edit"]');
    if (tap && ed) { var i = items.filter(function (x) { return x.act === "edit"; })[0]; if (i) { items.splice(items.indexOf(i), 1); items.unshift(i); } }
    return { title: titleOf(c), items: items.concat([{ late: true, icon: "copy", label: "Copy the text", run: function () { copy(plainText(c)); } }]) };
  });

  /* ---------------------------------------------------------------- tidy */
  /* The apps draw their cards with a row of icon buttons (.acts and its cousins). On screen that row
     becomes one "more" button in the corner; the buttons stay in the page, hidden, and the menu presses
     them, so every action keeps working exactly as before. Left in view: text buttons, a star or pin that
     is on, and buttons marked data-keep (the one-tap ones, such as "done"). */
  var ROWS = ".acts,.cardbar,.pbtns,.wacts,.q-acts";
  var cardOf = function (el) { return el.closest("article,.q-item"); };
  function label(b) {
    var t = S(b.getAttribute("aria-label") || b.textContent).trim(), i = t.indexOf(":"), s = i > 0 ? t.slice(i + 1).trim() : "";
    return { label: i > 0 ? t.slice(0, i) : t, sub: s ? s.charAt(0).toUpperCase() + s.slice(1) : "" };
  }
  function tidyRow(row) {
    row.classList.add("q-row");
    var card = cardOf(row); if (!card) { row.classList.remove("q-row"); row.classList.add("q-skip"); return; }
    var kids = [].slice.call(row.querySelectorAll("button")), hide = [], keep = [];
    kids.forEach(function (b) {
      if (b.classList.contains("txt") || !b.classList.contains("ibtn")) return;
      if (b.hasAttribute("data-keep") ? !b.disabled : /^(unstar|unpin|remove favourite)/i.test(b.getAttribute("aria-label") || "")) keep.push(b); else hide.push(b);
    });
    var on = [];
    if (hide.length === 1) on.push(hide[0]);
    else if (hide.length) {
      var m = D.createElement("button"); m.type = "button"; m.className = "ibtn q-more"; m.setAttribute("aria-label", "More actions"); m.setAttribute("aria-haspopup", "dialog"); m.innerHTML = '<i class="i i-more" aria-hidden="true"></i>';
      row.appendChild(m); on.push(m);
    }
    on = on.concat(keep.reverse());
    on.forEach(function (b, i) { b.classList.add("q-k"); b.style.setProperty("--k", i); });
    if (on.length) { card.classList.add("q-card"); card.style.setProperty("--n", on.length); }
  }
  function rowItems(row, all) {
    var card = cardOf(row), ids = ["data-id", "data-key", "data-run"].filter(function (a) { return card.hasAttribute(a); });
    var at = ids[0], val = at && card.getAttribute(at);
    var bs = [].slice.call(row.querySelectorAll(all ? "button.ibtn:not(.q-more)" : "button.ibtn:not(.q-more):not(.txt)")).filter(function (b) { return !b.disabled; });
    return bs.map(function (b) {
      var l = label(b), i = b.querySelector(".i"), c = i && [].filter.call(i.classList, function (x) { return /^i-/.test(x); })[0];
      return { act: b.dataset.act, icon: c ? c.slice(2) : b.dataset.icon || "right", label: l.label, sub: l.sub, danger: /^(delete|remove$)/i.test(l.label), run: function () {
        /* the list may have been drawn again while the menu was open */
        if (!b.isConnected && at) { var c2 = [].filter.call(D.querySelectorAll("[" + at + "]"), function (x) { return x.getAttribute(at) === val; })[0]; b = c2 && c2.querySelector('[data-act="' + b.dataset.act + '"]') || b; }
        b.click();
      } };
    });
  }
  /* the menu of the button in the corner has the same actions as holding the card */
  function openRow(m) {
    var card = cardOf(m.closest(".q-row")), h = holdable(card); if (h) menu(h.title, h.items.filter(function (x) { return x.run; }));
  }
  function tidy() {
    [].forEach.call(D.querySelectorAll(ROWS), function (r) { if (!r.classList.contains("q-row") && !r.classList.contains("q-skip")) tidyRow(r); });
    /* a list of cards is one pane */
    [].forEach.call(D.querySelectorAll(".list,.cards,main > .grid,#list > .grid"), function (l) { var f = l.firstElementChild; l.classList.toggle("q-pane", !!f && f.matches("article,button.cc")); });
    /* filters that would find nothing, and a filter row with nothing to choose, step aside */
    [].forEach.call(D.querySelectorAll(".chips"), function (c) {
      var n = 0;
      [].forEach.call(c.children, function (b) {
        var k = b.querySelector && b.querySelector(".c"), z = !!k && k.textContent.trim() === "0" && b.getAttribute("aria-pressed") !== "true" && !b.querySelector(".x");
        if (b.hidden !== z) b.hidden = z; if (!z) n++;
      });
      var f = c.firstElementChild, all = !!f && /^\s*All(?![a-z])/.test(f.textContent); if (f && f.classList.contains("q-all") !== all) f.classList.toggle("q-all", all);
      var one = n < 2 && !!c.querySelector(".chip[aria-pressed=true]"); if (c.classList.contains("q-one") !== one) c.classList.toggle("q-one", one);
    });
    /* "saved" is the normal state; only trouble is worth a line */
    [].forEach.call(D.querySelectorAll(".sync"), function (s) { var ok = /^Saved on this device\b/.test(s.textContent.trim()); if (s.classList.contains("q-ok") !== ok) s.classList.toggle("q-ok", ok); });
    findable();
  }
  /* search box, sorting and drop-down filters: behind the magnifier */
  var box = null;
  function filters() { return [].slice.call(D.querySelectorAll(".bar select,.filters2 select")); }
  function mark() {
    var on = !!(box && box.value.trim()) || filters().some(function (s) { return s.options.length && s.options[0].value === "" && s.value !== ""; }) || [].some.call(D.querySelectorAll(".fold > summary span"), function (s) { return !!s.textContent.trim(); });
    D.documentElement.toggleAttribute("data-filtered", on);
  }
  function openFind(on, focusIt) {
    D.documentElement.toggleAttribute("data-find", on);
    var b = D.querySelector(".q-find"); if (b) b.setAttribute("aria-expanded", String(on));
    if (on && focusIt) box.focus({ preventScroll: true });
    if (!on && box.value) { box.value = ""; box.dispatchEvent(new Event("input", { bubbles: true })); }
    mark();
  }
  function findable() {
    [].forEach.call(D.querySelectorAll(".bar"), function (b) { var l = b.querySelector(".linkbtn"), k = !!l && !l.classList.contains("hidden") && !!l.textContent.trim(); if (b.classList.contains("q-bar") !== k) b.classList.toggle("q-bar", k); });
    if (box) { mark(); return; }
    if (D.body.classList.contains("hq") || D.body.classList.contains("suite-shell")) return;
    var s = D.querySelector(".wrap .search"), h = D.querySelector(".wrap header .hbtns"); if (!s || !h) return;
    box = s;
    var b = D.createElement("button"); b.type = "button"; b.className = "ibtn q-find"; b.setAttribute("aria-label", filters().length ? "Search, sort and filter" : "Search"); b.setAttribute("aria-expanded", "false"); b.innerHTML = '<i class="i i-search" aria-hidden="true"></i>';
    h.insertBefore(b, h.firstChild);
    D.documentElement.setAttribute("data-findable", "");
    b.addEventListener("click", function () { openFind(!D.documentElement.hasAttribute("data-find"), true); });
    /* another page can fill the box (a search result, a link): then it has to be in view */
    s.addEventListener("input", function () { if (s.value && !D.documentElement.hasAttribute("data-find")) openFind(true); mark(); });
    s.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); openFind(false); b.focus(); } });
    D.addEventListener("change", function (e) { if (e.target.closest(".bar,.filters2")) mark(); });
    if (s.value) openFind(true); else mark();
  }
  D.addEventListener("click", function (e) {
    var m = e.target.closest && e.target.closest(".q-more"); if (!m) return;
    e.preventDefault(); e.stopPropagation(); openRow(m);
  }, true);
  /* a tap on a card opens it, in the lists marked data-tap="edit" */
  D.addEventListener("click", function (e) {
    var c = e.target.closest && e.target.closest('[data-tap="edit"] article'); if (!c || e.defaultPrevented) return;
    if (e.target.closest("button,a,input,select,textarea,label,summary,[data-open]")) return;
    if (S(W.getSelection && W.getSelection())) return;
    var b = c.querySelector('[data-act="edit"]'); if (b) b.click();
  });
  if (W.MutationObserver) {
    var start = function () { tidy(); new MutationObserver(tidy).observe(D.body, { childList: true, subtree: true, characterData: true }); };
    if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
  }

  /* ---------------------------------------------------------------- lists in groups */
  /* ======================================================================== report.js: telling the maker about a problem
     SuiteLink.report({app})  the form: Settings in Main opens it, and holding the Apps button of a suite. What is written goes to the relay
                              (relay/worker.js), which opens an issue in a private repository, so nobody needs an account and the app
                              holds no key. It is sent when somebody presses Send and never by itself, and the form shows all of it.

     Part of suite-link.js, so every page and every app inside one also notes the errors of its scripts, for the details of a report. They
     stay on this device ("privacy.faults", the last three of a day), without what is in quotation marks, because that can be something
     a person wrote. What was typed and not sent yet is in "privacy.report". Neither is ever in a backup. build.py writes in the version
     and the address of the relay. It has a scope of its own, because suite-link.js has names of its own. */
  var report = (function () {
  var RELAY = "https://report.sciascent.workers.dev/", VERSION = "5.10.1", FAULTS = "privacy.faults", DRAFT = "privacy.report";
  var put = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full or blocked: it goes without */ } };

  /* ---------------------------------------------------------------- errors of the scripts */
  var hush = function (t) { return S(t).replace(/"[^"]*"|`[^`]*`|“[^”]*”/g, "\"…\"").replace(/'([^']*)'/g, function (m, x) { return /^[\w$.-]{1,30}$/.test(x) ? m : "'…'"; }).replace(/\b[a-z]+:\/\/([^\s/]+)\S*/gi, "$1").replace(/\s+/g, " ").trim().slice(0, 200); };
  var steps = function (t) { return S(t).split("\n").map(function (l) { var m = /([\w-]+\.(?:html|js)|srcdoc)[^:\s)]*:(\d+):(\d+)/.exec(l), f = /^\s*(?:at\s+)?([\w$.]+)[ @]/.exec(l); return m ? (f && f[1] !== "at" ? f[1] + " " : "") + m[1] + ":" + m[2] + ":" + m[3] : ""; }).filter(Boolean).slice(0, 3); };
  function fault(e, msg, at) {
    try {
      if (e && (e.blocked || e.name === "AbortError") || /ResizeObserver loop/.test(msg)) return;          /* an offline switch, a search that was replaced, and one that means nothing */
      var t = hush((e && e.name && msg.indexOf(e.name) < 0 ? e.name + ": " : "") + msg), way = steps(e && e.stack); if (!way.length && at) way = [at]; if (!t) return;
      var L = arr(read(FAULTS)).filter(function (x) { return x && x.m !== t && Date.now() - x.t < 864e5; }); L.push({ t: Date.now(), m: t, s: way, p: clip(D.title, 40) }); put(FAULTS, L.slice(-3));
    } catch (x) { /* an error about an error helps nobody */ }
  }
  W.addEventListener("error", function (e) { if (e.message) fault(e.error, S(e.message).replace(/^Uncaught /, ""), /[\w-]+\.(html|js)/.test(e.filename) ? /[\w-]+\.(html|js)/.exec(e.filename)[0] + ":" + e.lineno + ":" + e.colno : ""); });
  W.addEventListener("unhandledrejection", function (e) { var r = e.reason; fault(r, S(r && r.message || r)); });

  /* ---------------------------------------------------------------- the details */
  function system() {
    var u = navigator.userAgent, h = W.SuiteHost || {}, k = null, m; try { k = W.SuitesDesktop || W.top.SuitesDesktop || null; } catch (e) { /* framed elsewhere */ }
    var v = (m = /Chrom(?:e|ium)\/(\d+)/.exec(u)) ? ", Chromium " + m[1] : (m = /Version\/([\d.]+)/.exec(u)) ? ", Safari " + m[1] : "";
    if (k) return k.platform === "darwin" ? { id: "mac", name: "Mac" + v } : k.platform === "win32" ? { id: "windows", name: "Windows" + v } : { id: "", name: "Computer" + v };
    if (h.web && h.ios) return { id: "ios", name: h.here + ((m = /OS (\d+)_(\d+)/.exec(u)) ? ", iOS " + m[1] + "." + m[2] : "") };
    if ((m = /Android ([\d.]+)/.exec(u))) return { id: h.phone ? "android" : "", name: "Android " + m[1] + v };
    return { id: "", name: "Browser" + v };
  }
  function details() {
    var T = W.SuiteTheme, look = ""; try { var c = T.read(); look = ", " + T.resolve(c) + " colours"; } catch (e) { /* its own colours */ }
    return ["SciAscent " + VERSION, system().name, "Window " + W.innerWidth + " x " + W.innerHeight + look].concat(arr(read(FAULTS)).filter(function (x) { return x && Date.now() - x.t < 864e5; }).map(function (x) {
      return "Error at " + new Date(x.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + (x.p ? " in " + x.p : "") + ": " + x.m + arr(x.s).map(function (l) { return "\n  " + l; }).join(""); })).join("\n");
  }

  /* ---------------------------------------------------------------- the form */
  var ASK = { problem: ["What happened?", "What you did, what you expected, and what you saw instead"], idea: ["What would help you?", "What you would like to do, and where"] };
  var WHY = { often: "Those were several reports in a few minutes. Wait a little and send it again.", full: "Too many reports arrived today. Send it again tomorrow.", down: "Reports cannot be taken just now. Send it again later.", long: "That is too long. Shorten it a little.", bad: "Something in it was not accepted. Look at the text and the address again." };
  function report(opt) {
    var was = obj(read(DRAFT)), app = (opt && opt.app) || was.app || "", kind = ASK[was.kind] ? was.kind : "problem", info = details(), busy = false;
    var places = [["", "Main"]].concat(ORDER.filter(function (a) { return mine(a) || a.id === app; }).map(function (a) { return [a.id, a.name]; }), [["other", "Somewhere else"]]);
    var d = dialog("lk-report", '<div class="lk-h"><div><b>Report a problem</b><small>It goes to a private list of the maker of SciAscent</small></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" +
      '<form class="lk-f" novalidate><div class="lk-k" role="group" aria-label="Kind"><button type="button" data-k="problem" style="--c:var(--t-red)">Problem</button><button type="button" data-k="idea" style="--c:var(--t-violet)">Idea</button></div>' +
      '<label><span data-q></span><textarea data-f="text" maxlength="4000">' + esc(was.text || "") + "</textarea></label>" +
      '<label>Where<select data-f="app">' + places.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === app ? " selected" : "") + ">" + esc(p[1]) + "</option>"; }).join("") + "</select></label>" +
      '<label>Your email, if you would like an answer<input data-f="email" type="email" maxlength="120" value="' + esc(was.email || "") + '" placeholder="optional" autocomplete="email" autocapitalize="off" spellcheck="false"></label>' +
      '<label class="lk-tick"><span><b>Add these details</b></span><input type="checkbox" data-f="more" checked></label><pre class="lk-pre" data-pre tabindex="0" aria-label="Details"></pre>' +
      '<p class="lk-e">Nothing else is sent. Leave out results that are not published yet.</p><p class="lk-e lk-bad" role="alert" data-e hidden></p>' +
      '<div class="lk-r"><button type="button" class="btn ghost" data-copy hidden style="padding:11px 16px;margin-right:auto">Copy the text</button><button type="button" class="btn ghost" data-lx style="padding:11px 16px">Cancel</button><button type="submit" class="btn primary" style="padding:11px 20px;min-height:46px">Send</button></div></form>');
    var el = function (s) { return d.querySelector(s); }, f = function (n) { return el('[data-f="' + n + '"]'); }, bad = el("[data-e]"), go = el("[type=submit]");
    var name = function () { var s = f("app"); return s.value === "other" ? "" : s.options[s.selectedIndex].text; };
    var whole = function () { return ["SciAscent, " + (kind === "idea" ? "an idea" : "a problem") + (name() ? ": " + name() : ""), f("text").value.trim(), f("more").checked ? info : ""].filter(Boolean).join("\n\n"); };
    function paint() {
      [].forEach.call(d.querySelectorAll("[data-k]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.k === kind)); });
      el("[data-q]").textContent = ASK[kind][0]; f("text").placeholder = ASK[kind][1]; el("[data-pre]").textContent = info; el("[data-pre]").hidden = !f("more").checked;
    }
    function keep() { put(DRAFT, f("text").value.trim() ? { kind: kind, app: f("app").value, text: f("text").value, email: f("email").value.trim() } : null); }
    function stop(t, copyToo) { bad.textContent = t; bad.hidden = !t; el("[data-copy]").hidden = !copyToo; if (t) bad.scrollIntoView({ block: "nearest" }); }
    paint();
    d.addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (b) { kind = b.dataset.k; paint(); keep(); } else if (e.target.closest("[data-copy]")) copy(whole(), "Copied"); });
    d.addEventListener("input", function () { paint(); keep(); });
    el("form").addEventListener("submit", function (e) {
      e.preventDefault(); if (busy) return; var t = f("text").value.trim(), m = f("email"), sys = system();
      if (t.length < 10) { stop("Write a few words first."); f("text").focus(); return; }
      if (m.value.trim() && !m.checkValidity()) { stop("The email address does not look right."); m.focus(); return; }
      stop(""); busy = true; go.disabled = true; go.textContent = "Sending"; keep();
      var C = W.AbortController ? new AbortController() : null, late = setTimeout(function () { if (C) C.abort(); }, 25000), done = function () { clearTimeout(late); busy = false; go.disabled = false; go.textContent = "Send"; };
      fetch(RELAY, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer", signal: C ? C.signal : undefined,
        body: JSON.stringify({ kind: kind, app: name(), text: t, email: m.value.trim(), details: f("more").checked ? info : "", platform: f("more").checked ? sys.id : "" }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          done(); if (!j || !j.ok) { stop((WHY[j && j.error] || WHY.down) + " What you wrote stays here.", true); return; }
          put(DRAFT, null); put(FAULTS, null); d.close(); say("Sent" + (j.number ? ", as number " + j.number : "") + ". Thank you");
        }, function (x) { done(); stop((x && x.blocked ? S(x.message).replace(/no lookups leave/, "nothing leaves") : "No connection.") + " What you wrote stays here.", true); });
    });
    if (W.matchMedia && W.matchMedia("(hover:hover) and (pointer:fine)").matches) f("text").focus({ preventScroll: true }); else el("[data-lx]").focus({ preventScroll: true });
    return d;
  }
  return report;
  })();

  /* ---------------------------------------------------------------- reminders (remind.js, part of suite-link.js)
     What is due is worked out here, and the device reminds: the phone by itself, also when the app is closed (android/…/Remind.java), a
     computer while SciAscent is open (desktop/app/main.js). A web page cannot, so the iPhone and the demo have none: can() is false.
       SuiteRemind.can()     is there anything here that could remind
       SuiteRemind.read()    {on: to-dos and deadlines, time: "09:00", timers: protocol timers}, kept on this device only
       SuiteRemind.ask()     the sheet where that is chosen
       SuiteRemind.offer()   asks once, after somebody gave something a date
       SuiteRemind.rings()   will the device itself ring for a timer? then the page need not
       SuiteRemind.timer()   a timer was started: the phone has to be allowed to ring
       SuiteRemind.list(now) what there is to remind of: [{id, at, kind: "day" | "timer", title, text, open}]
     One reminder a morning, for everything of that day. The list is made anew whenever something changes and handed over as a whole. */
  W.SuiteRemind = (function () {
    var KEY = "suite.remind", DAY = 864e5, top; try { top = W.top.document ? W.top : W; } catch (e) { top = W; }
    var phone = W.SuitesPhone || top.SuitesPhone, desk = top.SuitesDesktop && top.SuitesDesktop.remind ? top.SuitesDesktop : null;
    var can = function () { return !!(phone || desk); };
    function read() { var v = obj(S2(KEY)); return { on: !!v.on, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time) ? v.time : "09:00", timers: v.timers !== false, asked: v.asked || 0 }; }
    function S2(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    function save(p) { var v = read(); for (var k in p) v[k] = p[k]; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { say("Couldn't save"); } plan(); return v; }
    var info = function () { try { return phone ? JSON.parse(phone.info()) : { notify: true }; } catch (e) { return { notify: false }; } };
    var names = function () { return raw("suite.me").split(/[,;]/).map(norm).filter(Boolean); };
    function list(now) {
      now = now || Date.now(); var set = read(), out = [], me = names(), mineIs = function (o) { o = norm(o); return !o || /^(me|myself|eu|yo)$/.test(o) || me.indexOf(o) >= 0; };
      if (set.on) {
        var by = {}, put = function (d, rank, text, open) { (by[d] = by[d] || []).push({ r: rank, t: text, o: open }); }, shift = function (d, n) { var x = new Date(d + "T12:00"); x.setDate(x.getDate() - n); return day(x.getTime()); };
        var dd = obj(S2("deadlines.v1")), good = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(S(d)) && !isNaN(new Date(d + "T12:00")); };
        arr(dd.items).forEach(function (i) {
          if (!i || i.done || !good(i.date)) return; var t = clip(i.title, 90), o = "lab-notebook.html?" + new URLSearchParams({ pick: "dates", find: S(i.title).slice(0, 40) }) + "#deadlines";
          put(i.date, 0, "Deadline today" + (i.time ? ", " + i.time : "") + ": " + t, o); put(shift(i.date, 1), 1, "Deadline tomorrow: " + t, o); put(shift(i.date, 7), 3, "Deadline in a week: " + t, o);
        });
        var todo = function (a) { if (a && !a.done && good(a.due) && mineIs(a.owner)) put(a.due, 2, "To do: " + clip(a.text, 90), "lab-notebook.html?" + new URLSearchParams({ pick: "todos", find: S(a.text).slice(0, 40) }) + "#deadlines"); };
        arr(dd.todos).forEach(todo); arr(obj(S2("researchlog.v1")).entries).forEach(function (m) { if (m && m.kind === "meeting") arr(m.actions).forEach(todo); });
        Object.keys(by).sort().forEach(function (d) {
          var at = new Date(d + "T" + set.time).getTime(), L = by[d].sort(function (a, b) { return a.r - b.r; }); if (!(at > now) || at > now + 90 * DAY || out.length >= 60) return;
          out.push({ id: "day-" + d, at: at, kind: "day", title: L.length === 1 ? L[0].t : L.length + " things for today", text: L.length === 1 ? "" : L.slice(0, 7).map(function (x) { return x.t; }).join("\n") + (L.length > 7 ? "\nand " + (L.length - 7) + " more" : ""), open: L.length === 1 ? L[0].o : "control-center.html#today" });
        });
      }
      if (set.timers) arr(obj(S2("protocols.v1")).runs).forEach(function (r) {
        if (r && !r.ended) arr(r.timers).forEach(function (t) { if (t && t.state === "run" && t.end > now && t.end < now + 30 * DAY) out.push({ id: "timer-" + t.id, at: Math.round(t.end), kind: "timer", title: "Timer done: " + clip(t.label, 60), text: clip(r.title, 80), open: "lab-notebook.html?" + new URLSearchParams({ pick: "runs", at: S(r.id) }) + "#protocols" }); });
      });
      return out.sort(function (a, b) { return a.at - b.at; });
    }
    /* ---------------- handing it over: by the page around everything, which sees what its apps and other windows write ---------------- */
    var last = null, t = null, may = null;
    function plan() {
      if (W !== top) { if (top.SuiteRemind && top.SuiteRemind.plan) top.SuiteRemind.plan(); return; }
      if (!can()) return; clearTimeout(t); t = null;
      var now = info().notify; if (now !== may) { may = now; last = null; }          /* the phone sets nothing while it may not show it */
      try { var j = JSON.stringify(list()); if (j === last) return; last = j; if (phone) phone.remind(j); else desk.remind(JSON.parse(j)); } catch (e) { if (W.console) console.warn(e); }
    }
    var soon = function () { clearTimeout(t); t = setTimeout(plan, 900); };
    if (W === top && can()) {
      W.addEventListener("storage", function (e) { if (e.key === null || /^(deadlines\.v1|researchlog\.v1|protocols\.v1|suite\.me|suite\.remind)$/.test(e.key)) soon(); });
      D.addEventListener("visibilitychange", function () { if (D.hidden) plan(); else soon(); }); W.addEventListener("focus", soon); W.addEventListener("pagehide", plan);
      if (D.readyState === "complete") setTimeout(plan, 1500); else W.addEventListener("load", function () { setTimeout(plan, 1500); });
    }
    /* ---------------- choosing ---------------- */
    var allow = function () { if (phone && !info().notify) try { phone.askNotify(); } catch (e) { /* an older app around newer pages */ } };
    function ask() {
      if (!can()) return; var v = read();
      var d = dialog("lk-remind", '<style>.lk-remind .lk-tick span{opacity:1!important}.lk-remind .lk-tick + .lk-tick{border-top:0}</style><div class="lk-h"><div><b>Reminders</b><small>' + (phone ? "From the phone itself, also when SciAscent is closed" : "While SciAscent is open on this computer") + '</small></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" +
        '<label class="lk-tick"><span><b>To-dos and deadlines</b><small>One in the morning, when something is due: your to-dos of the day, and deadlines a week before, the day before and on the day</small></span><input type="checkbox" role="switch" data-r="on"' + (v.on ? " checked" : "") + "></label>" +
        '<div class="lk-f" data-time><label>At<input type="time" data-r="time" value="' + v.time + '" style="max-width:170px"></label></div>' +
        '<label class="lk-tick"><span><b>Protocol timers</b><small>' + (phone ? "Ring when a step is over, also with the phone locked" : "Ring when a step is over") + '</small></span><input type="checkbox" role="switch" data-r="timers"' + (v.timers ? " checked" : "") + "></label>" +
        '<p class="lk-e" data-no hidden>Android does not let SciAscent show notifications. <button type="button" data-set style="color:var(--t-accent)!important;min-height:36px">Change that</button></p>' +
        '<div class="lk-r"><button type="button" class="btn primary" data-lx style="padding:11px 22px;min-height:46px">Done</button></div>');
      var q = function (s) { return d.querySelector(s); }, paint = function () { var x = read(); q("[data-time]").hidden = !x.on; q("[data-no]").hidden = !phone || info().notify || !(x.on || (x.timers && x.asked > 1)); };
      d.addEventListener("change", function (e) { var k = e.target.dataset.r; if (!k) return; var p = { asked: 2 }; p[k] = k === "time" ? e.target.value || "09:00" : e.target.checked; save(p); if (e.target.checked) allow(); paint(); setTimeout(paint, 1200); });
      q("[data-set]").addEventListener("click", function () { try { phone.settings(); } catch (e) { /* none */ } });
      var back = function () { if (!D.hidden) paint(); }; D.addEventListener("visibilitychange", back); W.addEventListener("focus", back); d.addEventListener("close", function () { D.removeEventListener("visibilitychange", back); W.removeEventListener("focus", back); });
      paint();
    }
    return { KEY: KEY, can: can, read: read, save: save, list: list, plan: plan, ask: ask, info: info,
      rings: function () { return can() && read().timers && !!info().notify; },
      timer: function () { var v = read(); if (phone && v.timers && v.asked < 2 && !info().notify) { save({ asked: 2 }); allow(); } },
      offer: function () { var v = read(); if (!can() || v.on || v.asked) return; save({ asked: 1 }); setTimeout(function () { if (W.SuiteKit) W.SuiteKit.notice("Want to be reminded of it?", null, "ok", { label: "Reminders", run: ask }); }, 1500); } };
  })();

/* groups.js: things that belong together, under one heading. build.py puts it in suite-link.js, so every app has it as Groups.

   Groups.similar(items, text, level)   sorts items by what their names share. text(item) gives [name, path]
                                        level 0 finds the size of groups by itself, -1 and less smaller ones, +1 larger ones
     -> [{key, title, items}], those that share nothing with another in one group with the key "" at the end
   Groups.by(items, fn)                 sorts them by a value: fn(item) gives [key, title]
   Groups.on(get, none, order), when(get), doneLast(way, done)   ways for a list, by a text or by time
   Groups.fold(key, {...})              a list in groups that open and close; see below
   What a name is made of: words that say which one of a series it is (replica 2, window_12, r3, a number), words that name a
   variant (a mutation such as D52N, or a word with a number in it such as lig4), and the rest. Names are the same series when
   only the first kind differs, relatives when the second kind does too. */
const Groups=(()=>{
  const SERIES=/^(r|rep|reps|replica|replicas|replicate|repeat|run|seg|segment|part|step|steps|try|attempt|copy|no|nr|v|ver|win|window|umbrella|img|image|frame|traj|seed|batch|chunk|lambda|walker|stage|job|array|task|conf|snapshot|cycle|iter|gen|restart|cont|continue|continued|extend|ext)\.?$/i;
  const NUM=/^\d+([.,]\d+)?(st|nd|rd|th)?$/, SERNUM=/^(r|rep|replica|run|seg|segment|part|step|try|copy|v|win|window|w|img|image|frame|traj|seed|batch|chunk|lambda|l|walker|stage|job|n|no|t|c|s|gen|iter|cycle|cont|ext)[-.]?\d+[a-z]?$/i;
  const MUT=/^[ACDEFGHIKLMNPQRSTVWY]\d{1,4}[ACDEFGHIKLMNPQRSTVWYX*]$/i, WT=/^(wt|wild|wildtype|native|apo|holo|mutant|mut)$/i;
  const UNIT=/^\d+([.,]\d+)?(ns|ps|us|µs|fs|k|kcal|kj|bar|atm|m|mm|mM|nm|a|å|x|d|h|gpu|gpus|node|nodes|core|cores)$/i;
  const EMPTY=/^(md|job|run|test|prod|production|equil|eq|equilibration|em|min|minimisation|minimization|npt|nvt|heat|heating|sim|simulation|slurm|script|sbatch|submit|start|gmx|gromacs|amber|cp2k|namd|gaussian|orca|g16|unnamed|calculation|untitled|wrap|bash)$/i;
  const low=s=>String(s??"").toLowerCase();
  /* [{t: text, k: "" | series | variant, from, to}] */
  function words(name){
    const out=[]; let m; const re=/[A-Za-zÀ-ÿα-ωΑ-Ω0-9*+µΔ]+(?:[.,]\d+(?=[^A-Za-z0-9]|$))?/g;
    while((m=re.exec(name))) out.push({t:m[0],k:"",from:m.index,to:m.index+m[0].length});
    out.forEach((w,i)=>{const p=out[i-1];
      if(NUM.test(w.t)||UNIT.test(w.t)||SERNUM.test(w.t)&&!MUT.test(w.t)){w.k="series"; if(p&&NUM.test(w.t)&&SERIES.test(p.t)&&!p.k) p.k="series"}
      else if(p&&NUM.test(p.t)&&/^(k|c|ns|ps|fs|us|µs|bar|atm|nm|kcal|mol|mM|gpus?|nodes?|cores?)$/i.test(w.t)) w.k="series";
      else if(MUT.test(w.t)||WT.test(w.t)) w.k="variant"; else if(/\d/.test(w.t)) w.k="variant"});
    if(out.length>1&&SERIES.test(out[out.length-1].t)&&!out[out.length-1].k) out[out.length-1].k="series";
    return out;
  }
  const stem=t=>MUT.test(t)||WT.test(t)?"":low(t).replace(/[\d.,]+/g,"");
  /* level 1: the same but for the series; 2: mutations aside too; 3: words with numbers count as the word; 4: the first half of what is left */
  const counts=(W,level)=>W.filter(w=>w.k!=="series"&&!(level>=2&&(MUT.test(w.t)||WT.test(w.t))));
  function keyOf(W,level){
    const L=counts(W,level); if(level<=1) return L.map(w=>low(w.t)).join(" ");
    let K=L.map(w=>level>=3?stem(w.t):low(w.t)).filter(Boolean);
    if(level>=4) K=K.slice(0,Math.max(1,Math.ceil(K.length/2))); if(level>=5) K=K.slice(0,1);
    return K.join(" ");
  }
  function similar(items,text,level){
    const n=items.length, raw=items.map(x=>text(x)), same={};
    raw.forEach(([a,p])=>{const k=low(a); (same[k]=same[k]||new Set()).add(low(p))});
    /* a name that says nothing (md, prod, or one that many folders use) leaves it to the folder */
    const P=raw.map(([a,p])=>String(p||"").replace(/\/+$/,"").split("/").filter(Boolean)), all=P.filter(x=>x.length);
    let head=0; if(all.length>1) while(all.every(x=>x.length>head+1&&x[head]===all[0][head])) head++;
    const name=raw.map(([a],i)=>{const W=words(String(a||"")), dull=!W.some(w=>w.k!=="series"&&!EMPTY.test(w.t));
      if((dull||(same[low(a)].size>2))&&P[i].length>head) return P[i].slice(head).slice(-4).join(" / "); return String(a||"")});
    /* a name that is only a number in a series (run_08, 12) goes with the others of that series */
    const W=name.map(words), at=l=>{const m=new Map(); W.forEach((w,i)=>{const k=keyOf(w,l)||"#"+low(name[i]).replace(/\d+/g,""); if(!m.has(k)) m.set(k,[]); m.get(k).push(i)}); return m};
    const L=[1,2,3,4,5].map(at), many=m=>[...m.values()].filter(x=>x.length>1).length, alone=m=>[...m.values()].filter(x=>x.length===1).length;
    /* the finest level that leaves few enough groups to look through */
    let pick=L.findIndex(m=>many(m)+alone(m)/2<=Math.max(4,Math.sqrt(n)*1.3)); if(pick<0) pick=3; pick=Math.max(0,Math.min(4,pick+(+level||0)));
    /* who is left alone looks for relatives one level further */
    const groups=[...L[pick].entries()].filter(([,I])=>I.length>1).map(([k,I])=>({key:k,I})), rest=[...L[pick].values()].filter(I=>I.length===1).map(I=>I[0]), lone=[];
    for(const i of rest){
      let g=null; for(let l=pick+1;l<Math.min(L.length-1,pick+3)&&!g;l++){const k=keyOf(W[i],l); g=k&&groups.find(x=>x.I.some(j=>keyOf(W[j],l)===k))||null}
      if(g) g.I.push(i); else lone.push(i);
    }
    const out=groups.map(g=>({key:g.key,title:named(titleOf(g.I.map(i=>name[i]),g.I.map(i=>W[i])),g.I.map(i=>name[i])),items:g.I.sort((a,b)=>a-b).map(i=>items[i])}));
    if(lone.length) out.push({key:"",title:out.length?"On their own":"",items:lone.sort((a,b)=>a-b).map(i=>items[i])});
    return out;
  }
  /* "run" says nothing about run_08, run_09 and the rest: then the first and the last name do */
  function named(t,names){
    if(!words(t).every(w=>w.k==="series"||EMPTY.test(w.t))) return t;
    const N=[...new Set(names)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})); return N.length>1?`${N[0]} to ${N[N.length-1]}`:t;
  }
  /* what the names share, written the way the first one writes it: "lysozyme E35Q/D52N lig4 open". Where they differ, up to
     three ways of it are named */
  function titleOf(names,W){
    const row=L=>L.every(w=>w.length===L[0].length)?L:null, all=row(W), F=all||row(W.map(w=>counts(w,1)))||row(W.map(w=>counts(w,2)));
    let out="", last=null;
    const put=(w,t)=>{const gap=last?names[0].slice(last.to,w.from):""; out+=(out?(/[A-Za-z0-9]/.test(gap)?" ":gap||" "):"")+t; last=w};
    (F?F[0]:W[0]).forEach((w,i)=>{
      if(!F){if(W.every(x=>x.some(y=>low(y.t)===low(w.t)))&&w.k!=="series") put(w,w.t); return}
      const seen=[]; F.forEach(x=>{if(!seen.some(s=>low(s)===low(x[i].t))) seen.push(x[i].t)});
      const p=i&&NUM.test(F[0][i-1].t)&&new Set(F.map(x=>low(x[i-1].t))).size>1;      /* the K of 300 K and 310 K goes with the number */
      if(w.k==="series"){if(seen.length===1&&!p&&!(NUM.test(F[0][i+1]?.t||"")&&new Set(F.map(x=>low(x[i+1].t))).size>1)) put(w,w.t); return}
      if(seen.length<=3) put(w,seen.join("/")); else if(stem(w.t)&&F.every(x=>stem(x[i].t)===stem(w.t))) put(w,w.t.replace(/\d+.*$/,"")+"…");
    });
    out=out.replace(/[\s,;:_./()-]+$/,"").replace(/^[\s,;:_./()-]+/,"").replace(/_/g," ").replace(/\(\s*\)/g,"").replace(/\s+/g," ").trim();
    return out||names[0];
  }
  function by(items,fn){
    const m=new Map(); for(const x of items){const [k,t]=fn(x); if(!m.has(k)) m.set(k,{key:k,title:t,items:[]}); m.get(k).items.push(x)}
    return [...m.values()];
  }
  const e=s=>String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));

  /* ways of grouping that many lists use. on: by a text, what has none at the end; order: the texts in the order they come in.
     when: by how long ago (get gives ms), the last days first, then month by month */
  const on=(get,none,order)=>L=>by(L,x=>{const t=String(get(x)??"").trim(); return [low(t),t||none]}).sort((a,b)=>!a.key-!b.key||(order?order.indexOf(a.title)-order.indexOf(b.title):0)||a.title.localeCompare(b.title,undefined,{numeric:true}));
  const when=get=>L=>{const now=new Date(), start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-6).getTime(), year=now.getFullYear();
    return by(L,x=>{const t=+get(x)||0, d=new Date(t); if(!t||isNaN(d)) return ["","No date"]; if(t>=start) return ["9999","Last 7 days"]; const y=d.getFullYear(), m=d.getMonth();
      return y<year-1?[String(y),String(y)]:[`${y}-${String(m+1).padStart(2,"0")}`,d.toLocaleDateString("en-GB",{month:"long",year:"numeric"})]}).sort((a,b)=>b.key.localeCompare(a.key))};

  /* what is done goes in a group of its own at the end, however the rest is grouped */
  const doneLast=(way,done)=>(L,level)=>{const D=L.filter(done); return [...way(L.filter(x=>!done(x)),level),...(D.length?[{key:"done",title:"Done",items:D}]:[])]};

  /* ---------------- a list in groups that open and close ----------------
     const F=Groups.fold(key,{
       ways:{id:[word, explanation, list=>groups, "seen"?]},   the first that makes more than one group is used until one is picked;
                                                      "seen": the groups follow the order of the list instead of their own
       many:3,      so many things or fewer are simply shown. More are folded: a line for each group, also if it is the only one
       each:true,   every group keeps its line, also when there are many with one thing in them
       min:1,       a group with fewer things than this gets no line: its things stay as they are, or share one ("Others")
       cap:30,      so many of an open group are drawn, the rest after a tap
       noun,        "papers", for the menu that asks how to group them
       sub(g), name(x), parts(g), right(g), icon(g)    what a heading says: a line of its own, names of what is in it while it is folded, a bar, a number
       raw:true, fixed:true   for the rows of a card: no pane of its own, and one way only (or the first that is given)
       body(items,card,g)     what is in an open group, if not a list of cards
       menu(g)      what a heading offers when it is held; save: with it, the things of a group can be put in a project
       render       draws the page again });
     F.html(items,card,{all,query})   the groups are made of all, and show those of items
     F.bar(more)                      "Grouped by ...", and open all; to be asked for after html()
     Everything starts folded. How things are grouped is remembered; what was opened only until the app is closed, or for a few
     hours, so that it is tidy again the next time. Two things open by themselves: what was just added, and what a search finds
     if it is little. */
  const ALL=new Map(), NONE=["nothing","One list",L=>[{key:"*",title:"",items:L}]];
  const stored=(st,k)=>{try{const v=JSON.parse(st.getItem(k)||"null"); return v&&typeof v==="object"&&!Array.isArray(v)?v:{}}catch(_){return {}}}, keep=(st,k,v)=>{try{st.setItem(k,JSON.stringify(v))}catch(_){/* only a convenience */}};
  const HOURS=3*36e5, clear=x=>{for(const k in x) delete x[k]};
  function fold(key,o){
    let F=ALL.get(key); if(F){F.o={...F.o,...o}; return F}
    const v=stored(localStorage,key), was=stored(sessionStorage,key+".open"), open=Date.now()-(+was[" t"]||0)<HOURS?was:{}, more=new Set(); let asked="", now="", groups=[];
    const W=()=>F.o.fixed?F.o.ways:{...F.o.ways,none:NONE}, many=()=>F.o.many??3;
    const pickFor=L=>{const w=W(), ids=Object.keys(w), get=k=>[k,w[k][2](L,F.level)]; if(w[F.by]) return get(F.by); let one=null; for(const k of ids){if(k==="none") continue; const r=get(k); if(r[1].length>1) return r; one=one||r} return one||get("none")};
    const put=()=>{open[" t"]=Date.now(); keep(sessionStorage,key+".open",Object.fromEntries(Object.entries(open).filter(([k])=>k[0]!=="?").slice(-300)))};
    const list=(L,card,g)=>{
      const cap=F.o.cap??30, id=now+"|"+g.key, S=more.has(id)||L.length<=cap+4?L:L.slice(0,cap), tag=`data-fk="${e(key)}" data-g="${e(g.key)}"`;
      const html=F.o.body?F.o.body(S,card,g):F.o.raw?S.map(card).join(""):`<div class="list">${S.map(card).join("")}</div>`;
      if(html.includes('class="ghd"')) return html;       /* groups in the group: they have all of it */
      return html+(S.length<L.length?`<button type="button" class="gmo" data-gmore ${tag}>Show ${L.length-S.length} more</button>`:"")+(g.title&&S.length>5?`<button type="button" class="gmo" data-gend ${tag}>Fold ${e(g.title.length>40?"this group":g.title)}</button>`:"");
    };
    const names=g=>{const n=!g.on&&F.o.name, L=n?[...new Set(g.vis.map(n).filter(Boolean))]:[]; return e(L.slice(0,4).join(", "))};
    const head=g=>{const sub=[F.o.sub?F.o.sub(g):"",names(g)].filter(Boolean).join(", "), P=F.o.parts?F.o.parts(g):null, ic=F.o.icon?F.o.icon(g):"", r=F.o.right?F.o.right(g):null;
      return `<button type="button" class="ghd" data-fk="${e(key)}" data-g="${e(g.key)}" aria-expanded="${g.on}">${ic}<span class="gt"><b>${e(g.title)}</b>${sub?`<small>${sub}</small>`:""}${P&&P.length?`<span class="gbr" aria-hidden="true">${P.map(([c,n])=>`<i style="--c:${c};flex:${n}"></i>`).join("")}</span>`:""}</span><em>${r??(g.vis.length<g.items.length?`${g.vis.length} of ${g.items.length}`:g.vis.length>1||!F.o.raw?g.vis.length:"")}</em><i class="i i-chev"></i></button>`};
    F={key,o,by:typeof v.by==="string"?v.by:"",level:Math.max(-3,Math.min(4,+v.level||0)),just:"",
      get groups(){return groups}, get way(){return now},
      save(){keep(localStorage,key,{by:F.by,level:F.level})},
      html(L,card,x){
        x=x||{}; const all=x.all||L, q=String(x.query||""), few=L.length<=many(); if(q!==asked){asked=q; for(const k in open) if(k[0]==="?") delete open[k]}
        if(open[" t"]&&Date.now()-open[" t"]>HOURS) clear(open);
        groups=[]; if(!L.length) return "";
        let gs; [now,gs]=few?["none",[]]:pickFor(all); const w=W()[now], at=new Map(L.map((y,i)=>[y,i]));
        if(now==="none") return list(L,card,{key:"*",title:"",vis:L,items:L,on:true});
        gs=gs.map(g=>({...g,vis:g.items.filter(y=>at.has(y)).sort((a,b)=>at.get(a)-at.get(b))})).filter(g=>g.vis.length);
        if(w[3]==="seen") gs.sort((a,b)=>at.get(a.vis[0])-at.get(b.vis[0])); gs.sort((a,b)=>!a.key-!b.key);
        /* what is alone stays as it is if that is little; more of it shares a line */
        const min=F.o.min??1, noun=F.o.noun||"things", solo=g=>g.vis.length<min||gs.length>12&&g.vis.length===1&&!F.o.each, S=gs.filter(solo), n=S.reduce((k,g)=>k+g.vis.length,0);
        if(n>many()) gs=[...gs.filter(g=>!solo(g)),{key:"~rest",title:S.length===gs.length?noun.replace(/^./,c=>c.toUpperCase()):"Others",vis:S.flatMap(g=>g.vis).sort((a,b)=>at.get(a)-at.get(b)),items:S.flatMap(g=>g.items)}];
        gs.forEach(g=>{if(!g.title) g.title=gs.length>1?"Others":noun.replace(/^./,c=>c.toUpperCase())});
        groups=gs.filter(g=>g.vis.length>=min);
        const T=Date.now(), fresh=L.filter(y=>y&&T-(+y.added||+y.created||0)<15e3);      /* what was just added is not hidden */
        gs.forEach(g=>{g.id=(q?"?":"")+now+"|"+g.key; if(fresh.length===1&&open[g.id]==null&&g.vis.includes(fresh[0])) open[g.id]=1; g.on=open[g.id]!=null?!!open[g.id]:!!q&&L.length<=12});
        const out=gs.map(g=>g.vis.length<min?g.vis.map(card).join(""):`<section class="fd${g.on?" on":""}${F.just===g.key?" in":""}" data-gs="${e(g.key)}">${head(g)}${g.on?`<div class="fdb${F.o.raw?" rows":""}">${list(g.vis,card,g)}</div>`:""}</section>`).join("");
        return F.o.raw?out:`<div class="fds">${out}</div>`;
      },
      bar(add){
        const g=groups, some=g.length>1, k=` data-fk="${e(key)}"`; if(!g.length&&now!=="none"&&!add||!g.length&&!F.by&&!add) return "";
        return `<div class="gby">${F.o.fixed?"<span></span>":`<button type="button" data-gby${k} aria-haspopup="dialog"><span>Grouped by</span> <b>${e(W()[now||"none"][0])}</b><i class="i i-chev"></i></button>`}<span>${add||""}${some?`<button type="button" data-gall${k}>${g.some(x=>x.on)?"Fold all":"Open all"}</button>`:""}</span></div>`;
      },
      find:k=>groups.find(g=>g.key===k),
      toggle(k,to){const g=F.find(k); if(!g) return; open[g.id]=(to??!g.on)?1:0; put()},
      all(to){const on=to??!groups.some(g=>g.on); groups.forEach(g=>{open[g.id]=on?1:0}); put(); F.o.render()},
      /* opens the group a thing is in, so that it can be shown */
      show(x){const g=groups.find(y=>y.vis.includes(x)); if(!g) return; const far=g.vis.indexOf(x)>=(F.o.cap??30), id=now+"|"+g.key; if(g.on&&(!far||more.has(id))) return; if(far) more.add(id); F.toggle(g.key,true); F.o.render()},
      more(k){more.add(now+"|"+k); F.o.render()},
      ways(){return Object.entries(W()).map(([k,w])=>({id:k,on:k===now,word:w[0],sub:w[1]}))},
      pick(k,level){F.by=k; if(level!=null) F.level=Math.max(-3,Math.min(4,level)); F.save(); F.o.render()}};
    ALL.set(key,F); return F;
  }
  const holder=el=>{for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p).overflowY; if((s==="auto"||s==="scroll")&&p.scrollHeight>p.clientHeight) return p} return document.scrollingElement||document.documentElement};
  /* folds or unfolds, with the heading staying where it is on the screen, or coming into view if it was above it */
  function turn(F,k,to,from){
    const sel=`.ghd[data-fk="${window.CSS.escape(F.key)}"][data-g="${window.CSS.escape(k)}"]`, seen=()=>[...document.querySelectorAll(sel)].find(h=>h.getClientRects().length), was=seen(), top=was?was.getBoundingClientRect().top:0;
    F.toggle(k,to); F.just=k; F.o.render(); F.just="";
    Promise.resolve().then(()=>{const h=seen(); if(!h||!was) return; const y=h.getBoundingClientRect().top, s=holder(h), d=top<70?y-110:y-top; if(Math.abs(d)>1) s.scrollTop+=d; if(from) h.focus({preventScroll:true})});
  }
  if(typeof document!=="undefined") document.addEventListener("click",ev=>{
    const b=ev.target.closest&&ev.target.closest("[data-fk]"), F=b&&ALL.get(b.dataset.fk); if(!F||ev.defaultPrevented) return; const k=b.dataset.g;
    if(b.classList.contains("ghd")) turn(F,k,undefined,true); else if("gend" in b.dataset) turn(F,k,false,true); else if("gmore" in b.dataset) F.more(k); else if("gall" in b.dataset) F.all(); else if("gby" in b.dataset&&api.ask) api.ask(F);
  });
  /* shows the thing with this id: opens the groups it is in, and brings it into view */
  function reveal(id){
    for(const F of ALL.values()){const x=F.groups.flatMap(g=>g.vis).find(y=>y&&y.id===id); if(x) F.show(x)}
    const k=window.CSS.escape(id), el=[...document.querySelectorAll(`[data-id="${k}"],[data-run="${k}"]`)].find(x=>x.getClientRects().length); if(el) el.scrollIntoView({block:"center"}); return !!el;
  }
  const api={similar,by,on,when,doneLast,fold,words,turn,reveal,get:k=>ALL.get(k)}; return api;
})();

  W.Groups = Groups;
  /* how to group a list, and what the heading of a group offers when it is held */
  Groups.ask = function (F) {
    var w = F.ways().map(function (x) { return { icon: x.on ? "check" : "", label: x.word.charAt(0).toUpperCase() + x.word.slice(1), sub: x.sub, run: function () { F.pick(x.id); } }; }), near = F.o.ways[F.way] && F.o.ways[F.way][4];
    if (near) w.push({ icon: "minus", label: "Smaller groups", sub: "Only what is nearly the same", run: function () { F.pick(F.way, F.level - 1); } }, { icon: "plus", label: "Larger groups", sub: "More distant relatives too", run: function () { F.pick(F.way, F.level + 1); } });
    menu("Group " + (F.o.noun || "them") + " by", w);
  };
  function putIn(F, g) {
    var L = g.vis.slice(), set = function (name) {
      var was = L.map(function (x) { return [x, x.proj, x.updated]; }), now = Date.now(); L.forEach(function (x) { x.proj = name; x.updated = now; }); F.o.save();
      undo(name ? "In " + name : "Out of the project", function () { was.forEach(function (w) { w[0].proj = w[1]; w[0].updated = w[2]; }); F.o.save(); });
    };
    menu("Put " + (L.length === 1 ? "it" : "all " + L.length) + " in", projects().map(function (p) { return { icon: "folder", label: p.name, run: function () { set(p.name); } }; }).concat([{ icon: "plus", label: "New project", run: function () { var n = (prompt("Name of the new project") || "").trim(); if (n) set(n); } }],
      L.some(function (x) { return x.proj; }) ? [{ icon: "x", label: "No project", run: function () { set(""); } }] : []));
  }
  press(".ghd[data-fk]", function (h) {
    var F = Groups.get(h.dataset.fk), g = F && F.find(h.dataset.g); if (!g) return null; var many = F.groups.length > 1, some = F.groups.some(function (x) { return x.on; });
    return { title: g.title, items: [{ icon: "chev", label: g.on ? "Fold" : "Open", run: function () { Groups.turn(F, g.key); } },
      many ? { icon: "swap", label: some ? "Fold all" : "Open all", run: function () { F.all(); } } : null,
      F.o.fixed ? null : { icon: "layers", label: "Group by something else", late: true, run: function () { Groups.ask(F); } },
      F.o.save ? { icon: "folder", label: g.vis.length > 1 ? "Put all " + g.vis.length + " in a project" : "Put it in a project", run: function () { putIn(F, g); } } : null].concat(F.o.menu ? arr(F.o.menu(g)) : []) };
  });

  W.SuiteLink = { menu: menu, press: press, pop: pop, held: function () { return !!popped; }, copy: copy, plainText: plainText, undo: undo, mark: suiteMark, SUITES: REG, APPS: APPS, app: function (id) { return APPS[id]; }, url: url, go: go, index: index, search: search, projects: projects, hpcKeys: hpcKeys, projOptions: projOptions, wireProj: wireProj,
    dialog: dialog, focus: focus, setFocus: setFocus, addLog: addLog, addIdea: addIdea, addDeadline: addDeadline, addTodo: addTodo, addJob: addJob, connect: connect, hub: hub, report: report, openProject: openProject, openHit: openHit,
    refChip: function (r) { r = obj(r); var a = APPS[r.app]; return a && r.title ? '<button type="button" class="refchip" data-ref="' + esc(JSON.stringify({ app: r.app, find: S(r.find), pick: S(r.pick) })) + '" style="--c:var(' + a.color + ')">' + a.icon + "<span>" + esc(clip(r.title, 60)) + "</span></button>" : ""; } };
  /* what you are working on is a project of yours; one chosen before it was known to be hours on a cluster is let go */
  if (focus()) try { if (index().hpc[norm(focus())]) setFocus(""); } catch (e) { /* unreadable data */ }
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-ref]"); if (!b) return; e.preventDefault(); e.stopPropagation();
    try { var r = JSON.parse(b.dataset.ref); go(r.app, { find: r.find, pick: r.pick }); } catch (x) { /* damaged link */ }
  }, true);
})();
