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
/*@include merge.js*/
(function () {
  "use strict";
  var W = window, D = document;
  var REG = /*__REGISTRY__*/[];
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
  function topPage() { try { if (W.top.document) return W.top; } catch (e) { /* framed elsewhere */ } return W; }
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
  var MARKS = /*__MARKS__*/{}, markN = 0;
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
/*@include report.js*/
/*@include remind.js*/
/*@include groups.js*/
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
