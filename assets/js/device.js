/* The demo on the home page: the pages of the app in a frame, and a tour that plays by itself until somebody taps the screen.
   Each stop of the tour opens a page of the app and presses its real buttons; the finger only shows where. */
(function () {
  "use strict";
  var D = document, body = D.getElementById("demo-body"); if (!body) return;
  var frame = D.getElementById("app"), screen = D.getElementById("screen"), device = D.getElementById("device"), finger = D.getElementById("finger"), take = D.getElementById("take"), list = D.getElementById("tour");
  var BASE = frame.dataset.src, SIZE = { phone: [400, 836], computer: [1200, 750] }, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var kind = "phone", scale = 1, seen = false, inView = false, mine = false, now = 0, turn = 0, count = 0;
  window.demoTouring = false;

  /* ------------------------------------------------------------ the frame */
  function fit() {
    var s = SIZE[kind], room = body.querySelector(".stage").clientWidth, w;
    if (kind === "phone") { var tall = Math.max(520, Math.min(innerHeight - 130, 790)); w = Math.min(room - 22, tall * s[0] / s[1], 400); }
    else w = room;
    scale = w / s[0]; device.style.width = (kind === "phone" ? w + 22 : w) + "px";
    screen.style.width = w + "px"; screen.style.height = s[1] * scale + "px";
    frame.style.width = s[0] + "px"; frame.style.height = s[1] + "px"; frame.style.transform = "scale(" + scale + ")";
  }
  var win = function () { return frame.contentWindow; }, doc = function () { try { return frame.contentDocument; } catch (e) { return null; } };
  function open(page, hash) {
    var u = BASE + page + ".html?d=" + (++count) + "#" + hash;
    if (!seen) { seen = true; frame.removeAttribute("loading"); frame.src = u; } else win().location.replace(u);
  }

  /* ------------------------------------------------------- what a stop can do */
  function Stop() { this.id = ++turn; }
  Stop.prototype = {
    ok: function () { if (this.id !== turn) throw "stopped"; },
    wait: function (ms) {          /* the clock stands still while the demo is out of sight */
      var me = this, left = still ? Math.min(ms, 60) : ms;
      return new Promise(function (go, no) { (function tick(t) { if (me.id !== turn) return no("stopped"); if (left <= 0) return go(); setTimeout(function () { var n = performance.now(); if (inView && !D.hidden) left -= Math.min(120, n - t); tick(n); }, 50); })(performance.now()); });
    },
    until: function (fn, ms) {
      var me = this, end = Date.now() + (ms || 9000);
      return new Promise(function (go, no) { (function look() { if (me.id !== turn) return no("stopped"); var r = null; try { r = fn(); } catch (e) { /* not there yet */ } if (r) return go(r); if (Date.now() > end) return no("not found"); setTimeout(look, 80); })(); });
    },
    /* the page that was asked for, and not the one before it */
    page: function () { var q = "?d=" + count + "#"; return this.until(function () { var d = doc(); return d && d.readyState === "complete" && d.URL.indexOf(q) > 0 && win().SuiteLink; }, 20000); },
    /* the app called `title` inside the suite on screen, once it is there */
    app: function (title, sel) { return this.until(function () { var f = Array.prototype.find.call(doc().querySelectorAll("#stage iframe"), function (x) { return x.contentDocument && x.contentDocument.title === title && x.contentDocument.readyState === "complete"; }); return f && (!sel || f.contentDocument.querySelector(sel)) ? f.contentWindow : null; }); },
    /* where something is on the page of the frame, in its own pixels */
    place: function (el) { var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, w = el.ownerDocument.defaultView; while (w !== win() && w.frameElement) { var q = w.frameElement.getBoundingClientRect(); x += q.left; y += q.top; w = w.parent; } return [x, y]; },
    move: function (x, y) {
      var me = this, a = finger.at || [SIZE[kind][0] * .62, SIZE[kind][1] * .8], d = Math.hypot(x - a[0], y - a[1]), T = still ? 1 : 260 + Math.min(620, d * 1.3), t0 = performance.now(); finger.classList.add("on");
      return new Promise(function (go, no) { (function step(n) { if (me.id !== turn) return no("stopped"); var t = Math.min(1, (n - t0) / T), k = 1 - Math.pow(1 - t, 3), p = [a[0] + (x - a[0]) * k, a[1] + (y - a[1]) * k]; finger.at = p; finger.style.transform = "translate(" + p[0] * scale + "px," + p[1] * scale + "px)"; if (t < 1) requestAnimationFrame(step); else go(); })(t0); });
    },
    press: function () { finger.classList.add("down"); setTimeout(function () { finger.classList.remove("down"); }, still ? 0 : 260); return this.wait(150); },
    tap: function (el, act) { var me = this, p = me.place(el); return me.move(p[0], p[1]).then(function () { return me.press(); }).then(function () { me.ok(); if (act) act(); else el.click(); return me.wait(250); }); },
    type: function (el, text) {
      var me = this, i = 0; el.value = "";
      return (function next() { if (i >= text.length) return me.wait(200); el.value += text[i++]; el.dispatchEvent(new (el.ownerDocument.defaultView.Event)("input", { bubbles: true })); return me.wait(95).then(next); })();
    },
    drag: async function (el, pts, on) {          /* pts: where to on the page of el, in its pixels; on: what listens to the pointer */
      var me = this, w = el.ownerDocument.defaultView, off = me.place(el), q = el.getBoundingClientRect(), dx = off[0] - q.left - q.width / 2, dy = off[1] - q.top - q.height / 2, i, k, p = pts[0];
      var ev = function (t, x, y) { on.dispatchEvent(new w.PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, buttons: t === "pointerup" ? 0 : 1 })); };
      await me.move(p[0] + dx, p[1] + dy); finger.classList.add("down"); await me.wait(200); ev("pointerdown", p[0], p[1]);
      try {
        for (i = 1; i < pts.length; i++) for (k = 1; k <= 26; k++) {
          var t = k / 26, e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; p = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * e, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * e];
          finger.at = [p[0] + dx, p[1] + dy]; finger.style.transform = "translate(" + finger.at[0] * scale + "px," + finger.at[1] * scale + "px)"; ev("pointermove", p[0], p[1]); await me.wait(34);
        }
      } finally { ev("pointerup", p[0], p[1]); finger.classList.remove("down"); }
    },
    scroll: function (el, to) {
      var me = this, a = el.scrollTop, t0 = performance.now(), T = still ? 1 : 900;
      return new Promise(function (go, no) { (function step(n) { if (me.id !== turn) return no("stopped"); var t = Math.min(1, (n - t0) / T), k = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; el.scrollTop = a + (to - a) * k; if (t < 1) requestAnimationFrame(step); else go(); })(t0); });
    },
    hide: function () { finger.classList.remove("on"); }
  };

  /* ------------------------------------------------------------ the stops */
  var TOUR = [
    { title: "See what needs you today", text: "Failed jobs, late actions and expiring reagents, on one screen.", time: 10.5, page: "control-center", hash: "today", run: async function (s) {
      var row = await s.until(function () { return doc().querySelector('[data-fk="cc.attention"][data-g^="Calculations"]'); }); await s.wait(1300); await s.tap(row); await s.wait(1500);
      var days = Array.prototype.filter.call(doc().querySelectorAll('[data-op="goto-day"].on'), function (b) { return b.offsetParent; }); if (days[2]) await s.tap(days[2]); await s.wait(2600);
    } },
    { title: "Walk the project map", text: "Every project, with the notes, runs, papers and hours that belong to it.", time: 17, page: "control-center", hash: "map", run: async function (s) {
      var map = await s.until(function () { var m = win().demoMap && win().demoMap(); return m && m.nodes.length && !m.moving ? m : null; }, 14000);
      var spot = function (id) { var r = doc().querySelector(".pm-stage").getBoundingClientRect(), q = map.screen(id); return [r.x + q[0], r.y + q[1]]; }, go = async function (n) { var p = spot(n.id); await s.move(p[0], p[1]); await s.press(); s.ok(); map.focus(n.id); await s.wait(2300); };
      var P = map.nodes.find(function (n) { return n.type === "project" && /esterase/i.test(n.title); }); await go(P);
      var pr = map.nodes.find(function (n) { return n.kind === "protocols" && /plate reader/.test(n.title); }); if (pr) await go(pr);
      map.back(); if (map.selected) map.back(); await s.wait(1200);
      await s.tap(doc().querySelector('[data-pm="time"]')); var play = doc().querySelector('[data-pm="play"]'), track = doc().querySelector(".pm-track input"); track.value = 0; track.dispatchEvent(new (win().Event)("input", { bubbles: true })); await s.wait(500); if (play) await s.tap(play); s.hide(); await s.wait(4600);
    } },
    { title: "Run a protocol", text: "Tick the steps and let the timers count, with the screen kept on.", time: 11, page: "lab-notebook", hash: "protocols", run: async function (s) {
      var w = await s.app("Protocols", ".live"), d = w.document; await s.wait(900); await s.tap(d.querySelector(".live")); await s.wait(1100);
      await s.tap(d.querySelector("[data-plus]")); await s.wait(900); await s.tap(d.querySelector('[data-ck="s7"]')); await s.wait(1000); var c = d.querySelector('[data-ck="s8"]'); if (c) await s.tap(c); await s.wait(1900);
    } },
    { title: "Follow a pipeline", text: "The stages of a simulation, with every command filled in for the system at hand.", time: 12, page: "lab-notebook", hash: "pipelines", run: async function (s) {
      var w = await s.app("Pipelines", "#liveBox .live"), d = w.document; await s.wait(900); await s.tap(d.querySelector("#liveBox .live")); await s.wait(1400);
      var b = await s.until(function () { return d.querySelector('[data-state="t3"]'); }), box = b; while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(w.getComputedStyle(box).overflowY))) box = box.parentElement;
      if (box) await s.scroll(box, box.scrollTop + b.getBoundingClientRect().top - w.innerHeight * .6); await s.wait(1500); await s.tap(b); await s.wait(1100);
      var done = Array.prototype.find.call(d.querySelectorAll("button"), function (x) { return x.offsetParent && /^Done$/.test(x.textContent.trim()) && !x.dataset.state; }); if (done) await s.tap(done); await s.wait(1900);
    } },
    { title: "Sort papers by topic", text: "A paper can be about two things. The map shows which ones join your topics.", time: 11, page: "literature-hub", hash: "graph", run: async function (s) {
      var w = await s.app("Topic map", ".pm-stage"), d = w.document, map = await s.until(function () { var m = w.__map; return m && m.nodes.length && !m.moving ? m : null; }, 14000), el = d.querySelector(".pm-stage"); await s.wait(600);
      var go = async function (n) { var r = el.getBoundingClientRect(), p = s.place(el), q = map.screen(n.id); await s.move(p[0] - r.width / 2 + q[0], p[1] - r.height / 2 + q[1]); await s.press(); s.ok(); map.focus(n.id); await s.wait(2300); };
      var t = map.nodes.find(function (n) { return n.key === "pet hydrolases"; }), p = map.nodes.find(function (n) { return n.kind === "star" && /70/.test(n.title); }); if (t) await go(t); if (p) await go(p); s.hide(); await s.wait(1500);
    } },
    { title: "Fit an assay", text: "Kinetics with standard errors, kcat, and a figure ready to export.", time: 12, page: "hpc-workbench", hash: "assays", run: async function (s) {
      var w = await s.app("Assays", ".acard"), d = w.document; await s.wait(800); await s.tap(d.querySelector(".acard")); await s.wait(1300); s.hide();
      var g = d.querySelector('[data-t="logx"]'), box = g; while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(w.getComputedStyle(box).overflowY))) box = box.parentElement;
      if (box) await s.scroll(box, box.scrollTop + g.getBoundingClientRect().top - w.innerHeight * .74); await s.wait(1000); await s.tap(d.querySelector('[data-t="logx"]')); await s.wait(1700); await s.tap(d.querySelector('[data-t="resid"]')); await s.wait(1900);
    } },
    { title: "Look into a binding site", text: "HIV-1 protease and its inhibitor, in 3D.", time: 15, page: "structure-studio", hash: "viewer", run: async function (s) {
      var w = await s.app("Structure viewer"), d = w.document, demo = win().SciAscentDemo, kept = await Promise.race([demo.ready(), s.wait(9000)]); s.ok();
      if (kept) win().SuiteLink.go("viewer", { load: "kept:" + kept });
      else { var r = await fetch(BASE + "data/1HVR.pdb"), text = await r.text(); await s.until(function () { return w.__viewer; }); w.__viewer.load(text, "HIV-1 protease with an inhibitor (1HVR)", "pdb"); }          /* a private window may not store it */
      await s.until(function () { return w.__viewer && w.__viewer.M && w.__viewer.M.n; }, 14000); await s.wait(1500);
      await s.tap(d.querySelector('[data-sheet="p-look"]')); await s.wait(700); await s.tap(d.querySelector('[data-p="pocket"]')); await s.wait(700); d.querySelector("#p-look [data-shut]").click(); await s.wait(900);
      w.__viewer.pick("A:25 B:25"); await s.wait(300); w.__viewer.act("label"); w.__viewer.act("clear"); w.__viewer.pick("ligand"); s.hide();
      var v = w.__stage.viewer; for (var a = performance.now(), b = a, n; b - a < 4200; b = n) { await s.wait(30); n = performance.now(); v.rotate(Math.min(120, n - b) * .026, "y"); v.render(); }
    } },
    { title: "Try a plot, take the code", text: "37 chart types that you can touch, each with its Python script.", time: 12.5, page: "paper-kit", hash: "plots", run: async function (s) {
      var w = await s.app("Python plot guide", '[data-id="mm_fit"]'), d = w.document; await s.wait(800); await s.tap(d.querySelector('[data-id="mm_fit"]')); var svg = await s.until(function () { return d.querySelector("#plBox svg"); }); await s.wait(1200);
      var dot = d.querySelector('#plBox [data-d="5"]') || d.querySelector("#plBox [data-d]"); if (dot) { var r = dot.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; await s.drag(svg, [[x, y], [x, y + 58], [x, y - 14]], svg); }
      await s.wait(1100); await s.tap(d.querySelector("#tabCode")); s.hide(); await s.wait(2300);
    } }
  ];

  /* no 3D stop where the browser has no 3D */
  try { var gl = D.createElement("canvas"); if (!(gl.getContext("webgl2") || gl.getContext("webgl"))) TOUR = TOUR.filter(function (t) { return t.hash !== "viewer"; }); } catch (e) { /* leave it */ }

  /* ------------------------------------------------------------- the tour */
  list.innerHTML = TOUR.map(function (t, i) { return '<li><button type="button" data-i="' + i + '"><b>' + t.title + "</b><span>" + t.text + "</span></button></li>"; }).join("");
  var buttons = Array.prototype.slice.call(list.querySelectorAll("button"));
  function mark(i, on) { buttons.forEach(function (b, k) { b.setAttribute("aria-current", String(k === i)); b.classList.toggle("play", !!on && k === i); b.style.setProperty("--p", 0); }); }
  async function play(i) {
    now = i; var s = new Stop(), t = TOUR[i], b = buttons[i], start = performance.now(), gone = 0; mark(i, true); finger.at = null; s.hide(); window.demoTouring = !mine;
    if (list.scrollWidth > list.clientWidth) list.scrollTo({ left: b.parentNode.offsetLeft - (list.clientWidth - b.offsetWidth) / 2, behavior: still ? "auto" : "smooth" });
    var meter = setInterval(function () { if (s.id !== turn) { clearInterval(meter); return; } var n = performance.now(); if (inView && !D.hidden) gone += n - start; start = n; b.style.setProperty("--p", Math.min(1, gone / 1000 / t.time)); }, 300);
    open(t.page, t.hash);
    try { await s.page(); await t.run(s); } catch (e) { if (e === "stopped" || s.id !== turn) { clearInterval(meter); return; } if (e !== "not found") console.warn("tour:", e); try { await s.wait(1500); } catch (x) { clearInterval(meter); return; } }
    clearInterval(meter); s.hide(); if (s.id !== turn) return;
    if (mine) { b.classList.remove("play"); window.demoTouring = false; turn++; return; }
    play((i + 1) % TOUR.length);
  }
  var hint = D.getElementById("take-say"), CALL = matchMedia("(pointer: fine)").matches ? "Click the screen to use it yourself" : "Tap the screen to use it yourself";
  function say(t) { hint.textContent = t; }
  function grab() { mine = true; turn++; finger.classList.remove("on"); take.hidden = true; say("The app is yours. Pick a line on the list to see the tour again"); window.demoTouring = false; mark(now, false); }
  take.addEventListener("click", function () { grab(); try { win().focus(); } catch (e) { /* not loaded yet */ } });
  list.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; take.hidden = false; mine = false; say(CALL); play(+b.dataset.i); if (matchMedia("(max-width: 999px)").matches) device.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" }); });

  /* ------------------------------------------------------------ the controls */
  function press(box, v) { Array.prototype.forEach.call(box.querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === v)); }); }
  var screens = D.querySelector("[data-screens]"), profiles = D.querySelector("[data-profiles]");
  screens.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b || b.dataset.v === kind) return; kind = b.dataset.v; body.dataset.screen = kind; press(screens, kind); fit(); if (!mine) play(now); device.scrollIntoView({ block: "nearest" }); });
  profiles.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return; var S = win() && win().SciAscentDemo; if (!S) return; press(profiles, b.dataset.v);
    /* the tour needs both sides, so choosing one hands the screen over, on the suite that shows the difference */
    grab(); S.show(b.dataset.v); open("hpc-workbench", b.dataset.v === "exp" ? "assays" : "jobs");
  });
  D.getElementById("again").addEventListener("click", function () { var w = win(); if (!w || !w.SciAscentDemo) return; w.SciAscentDemo.reset("all"); press(profiles, "all"); mine = false; take.hidden = false; say(CALL); play(0); });

  say(CALL);
  fit(); window.addEventListener("resize", fit); mark(0, false);
  new IntersectionObserver(function (es) { es.forEach(function (e) { inView = e.isIntersecting; if (inView && !seen) { if (still) { open("control-center", "today"); grab(); } else play(0); } }); }, { threshold: .35 }).observe(device);
})();
