/* The demo on the home page: the pages of the app in a frame, and a tour that plays by itself until somebody taps the screen.
   The finger does everything that happens in the tour: it presses the real buttons of the app, closes what it opened, drags to
   scroll and to turn, and walks to the next stop through the app's own bar and its Apps button. There are two frames, so that the
   next page is loaded behind the one on screen and is there when the finger asks for it. */
(function () {
  "use strict";
  var D = document, body = D.getElementById("demo-body"); if (!body) return;
  var screen = D.getElementById("screen"), device = D.getElementById("device"), finger = D.getElementById("finger"), take = D.getElementById("take"), list = D.getElementById("tour");
  var frames = Array.prototype.slice.call(screen.querySelectorAll("iframe")), front = null, back = frames[0];
  var BASE = screen.dataset.src, SIZE = { phone: [400, 836], computer: [1200, 750] }, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var kind = "phone", scale = 1, inView = false, mine = false, now = 0, turn = 0, count = 0;
  window.demoTouring = false;
  var screens = D.querySelector("[data-screens]"), profiles = D.querySelector("[data-profiles]");
  function press(box, v) { Array.prototype.forEach.call(box.querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === v)); }); }

  /* ----------------------------------------------------------- the frames */
  function fit() {
    var s = SIZE[kind], room = body.querySelector(".stage").clientWidth, w;
    if (kind === "phone") { var tall = Math.max(520, Math.min(innerHeight - 130, 790)); w = Math.min(room - 22, tall * s[0] / s[1], 400); }
    else w = room;
    scale = w / s[0]; device.style.width = (kind === "phone" ? w + 22 : w) + "px";
    screen.style.width = w + "px"; screen.style.height = s[1] * scale + "px";
    frames.forEach(function (f) { f.style.width = s[0] + "px"; f.style.height = s[1] + "px"; f.style.transform = "scale(" + scale + ")"; });
    if (finger.at) point(finger.at[0], finger.at[1]);
  }
  var win = function () { return front && front.contentWindow; }, doc = function () { try { return front.contentDocument; } catch (e) { return null; } };
  /* fresh: with the data as they were at first, unless the visitor changed something (demo.js) */
  function load(page, hash, fresh) {
    var f = back, u = BASE + page + ".html?d=" + (f.n = ++count) + (fresh ? "&fresh=1" : "") + "#" + hash; f.key = page + "#" + hash;
    if (!f.begun) { f.begun = true; f.src = u; } else f.contentWindow.location.replace(u);
  }
  /* the page that was asked for, and not the one before it, with its first app drawn */
  function loaded(f) {
    try {
      var d = f.contentDocument, w = f.contentWindow; if (!d || d.readyState !== "complete" || (/[?&]d=(\d+)/.exec(d.URL) || [])[1] !== String(f.n) || !w.SuiteLink) return false;
      var stage = d.getElementById("stage"), app = stage && stage.querySelector("iframe.on"); return !stage || !!(app && app.dataset.ready === "1" && app.contentDocument.body);
    } catch (e) { return false; }
  }
  /* the page at the back comes to the front, over the one that was there */
  function swap() {
    var old = front; front = back; back = frames[0] === front ? frames[1] : frames[0]; frames.forEach(function (f) { f.classList.remove("under"); });
    if (old) { old.classList.add("under"); old.classList.remove("front"); old.tabIndex = -1; }
    front.classList.add("front"); front.tabIndex = 0; front.key = "";
    var M = win().SuiteMotion; if (M && !M.tour) { M.tour = true; var show = M.show; M.show = function (el) { return window.demoTouring ? null : show(el); }; }          /* a new screen of the app starts a little darker. In the tour screens fade, so that would be a blink */
    setTimeout(function () { if (old && old !== front) old.classList.remove("under"); }, still ? 0 : 520);
  }

  /* A window that opens in the app must not take the keyboard from the page, nor show the ring of the keyboard for a moment. had: what had it */
  function calm(had) {
    try { var d = doc(), a; while ((a = d.activeElement) && a.tagName === "IFRAME") d = a.contentDocument; if (a && a !== d.body) a.blur(); } catch (e) { /* not there */ }
    if (D.activeElement !== had && D.activeElement.tagName === "IFRAME") { if (had && had !== D.body) had.focus({ preventScroll: true }); else D.activeElement.blur(); }
  }

  /* ------------------------------------------------------- what the finger can do */
  function point(x, y) { finger.at = [x, y]; finger.style.transform = "translate(" + x * scale + "px," + y * scale + "px)"; }
  var soft = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  function Stop() { this.id = ++turn; }
  Stop.prototype = {
    ok: function () { if (this.id !== turn) throw "stopped"; },
    wait: function (ms) {          /* the clock stands still while the demo is out of sight */
      var me = this, left = ms;
      return new Promise(function (go, no) { (function tick(t) { if (me.id !== turn) return no("stopped"); if (left <= 0) return go(); setTimeout(function () { var n = performance.now(); if (inView && !D.hidden) left -= Math.min(120, n - t); tick(n); }, 50); })(performance.now()); });
    },
    until: function (fn, ms) {
      var me = this, end = Date.now() + (ms || 9000);
      return new Promise(function (go, no) { (function look() { if (me.id !== turn) return no("stopped"); var r = null; try { r = fn(); } catch (e) { /* not there yet */ } if (r) return go(r); if (Date.now() > end) return no("not found"); setTimeout(look, 60); })(); });
    },
    /* fn(0 to 1) on every frame for ms. After a frame that came late it goes on from where it was, so nothing ever skips a stretch */
    glide: function (ms, fn) { var me = this, gone = 0, t0 = performance.now(), was = t0; return new Promise(function (go, no) { (function step(n) { if (me.id !== turn) return no("stopped"); gone += clamp(n - was, 0, n - t0 > ms * 2 ? 120 : 34); was = n; var t = clamp(gone / ms, 0, 1); fn(t); if (t < 1) requestAnimationFrame(step); else go(); })(was); }); },
    /* the app called `title` inside the suite on screen, once it is there */
    app: function (title, sel) { return this.until(function () { var f = Array.prototype.find.call(doc().querySelectorAll("#stage iframe"), function (x) { return x.contentDocument && x.contentDocument.title === title && x.contentDocument.readyState === "complete"; }); return f && (!sel || f.contentDocument.querySelector(sel)) ? f.contentWindow : null; }); },
    /* where something is on the page of the frame, in its own pixels: left, top, width, height */
    box: function (el) {
      var w = el.ownerDocument.defaultView, r = el === el.ownerDocument.scrollingElement ? { left: 0, top: 0, width: w.innerWidth, height: w.innerHeight } : el.getBoundingClientRect(), x = r.left, y = r.top;
      while (w !== win() && w.frameElement) { var q = w.frameElement.getBoundingClientRect(); x += q.left; y += q.top; w = w.parent; } return [x, y, r.width, r.height];
    },
    move: function (x, y) {
      if (!finger.at) point(SIZE[kind][0] * .6, SIZE[kind][1] * .62);
      var a = finger.at, d = Math.hypot(x - a[0], y - a[1]), bend = Math.min(26, d * .09) * (x > a[0] ? -1 : 1), nx = d ? -(y - a[1]) / d : 0, ny = d ? (x - a[0]) / d : 0; finger.classList.add("on"); if (d < 3) return Promise.resolve();
      return this.glide(380 + Math.min(760, d * 1.5), function (t) { var k = soft(t), b = Math.sin(k * Math.PI) * bend; point(a[0] + (x - a[0]) * k + nx * b, a[1] + (y - a[1]) * k + ny * b); });
    },
    press: async function () { await this.wait(140); finger.classList.remove("down"); void finger.offsetWidth; finger.classList.add("down"); setTimeout(function () { finger.classList.remove("down"); }, 300); await this.wait(170); this.ok(); },
    /* nothing lies over the middle of el, such as a bar that stays put */
    seen: function (el) { var r = el.getBoundingClientRect(), h = el.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (el.contains(h) || h.contains(el)); },
    /* what el scrolls in, or null */
    scroller: function (el) {
      var d = el.ownerDocument, w = d.defaultView; for (var b = el.parentElement; b; b = b.parentElement) if (b !== d.body && b !== d.documentElement && b.scrollHeight > b.clientHeight + 4 && /auto|scroll/.test(w.getComputedStyle(b).overflowY)) return b;
      b = d.scrollingElement; return b && b.scrollHeight > w.innerHeight + 4 ? b : null;
    },
    /* scrolls like a hand would: on a phone the finger drags the page, on a computer the wheel turns */
    scroll: async function (b, to) {
      to = clamp(to, 0, b.scrollHeight - b.clientHeight); var was = b.style.scrollBehavior; b.style.scrollBehavior = "auto";
      try {
        var q = this.box(b), H = SIZE[kind][1], top = Math.max(q[1], 0), end = Math.min(q[1] + q[3], H), cx = clamp(finger.at ? finger.at[0] : q[0] + q[2] * .6, q[0] + q[2] * .3, q[0] + q[2] * .78);
        if (kind === "computer") {
          if (!finger.at || finger.at[0] < q[0] || finger.at[0] > q[0] + q[2] || finger.at[1] < top || finger.at[1] > end) await this.move(cx, (top + end) / 2);
          await this.wait(150); var a = b.scrollTop; await this.glide(500 + Math.min(900, Math.abs(to - a) * 1.6), function (t) { b.scrollTop = a + (to - a) * soft(t); });
        } else while (Math.abs(to - b.scrollTop) > 2) {
          var from = b.scrollTop, room = (end - top) * .46, d = clamp(to - from, -room, room), y0 = top + (end - top) * (d > 0 ? .74 : .26);
          await this.move(cx, y0); finger.classList.add("hold"); await this.wait(110);
          await this.glide(420 + Math.abs(d) * 1.5, function (t) { var k = soft(t); point(cx, y0 - d * k); b.scrollTop = from + d * k; });
          finger.classList.remove("hold"); await this.wait(120); if (b.scrollTop === from) break;
        }
      } finally { b.style.scrollBehavior = was; finger.classList.remove("hold"); }
    },
    /* scrolls until el is well in sight. at: how far down the screen it should come to rest */
    reach: async function (el, at) {
      var q = this.box(el), H = SIZE[kind][1], y = q[1] + Math.min(q[3], 120) / 2, low = kind === "phone" ? H - 150 : H - 70, b = this.scroller(el);
      if (!b || (at == null && y < low && this.seen(el))) return; await this.scroll(b, b.scrollTop + y - H * (at || .5)); await this.wait(250);
    },
    tap: async function (el, act) {
      if (!el || !el.isConnected) throw "not found"; await this.reach(el); var q = this.box(el); await this.move(q[0] + q[2] / 2, q[1] + q[3] / 2); await this.press();
      var had = D.activeElement; if (act) await act(el); else el.click(); calm(had); await this.wait(260); calm(had);
    },
    /* the same on a button that changes the whole screen of the app: one screen fades into the other, as between two pages */
    turn: function (el) {
      return this.tap(el, function () {
        var d = el.ownerDocument; if (!d.startViewTransition) { el.click(); return; }
        return new Promise(function (go) { var t = d.startViewTransition(function () { el.click(); }); t.ready.catch(function () { /* skipped: the new screen is there all the same */ }); t.finished.then(go, go); });
      });
    },
    /* the finger goes down on el at the first of pts and follows the others (in the pixels of its page); `on` listens to the pointer */
    drag: async function (el, pts, on, pace) {
      var w = el.ownerDocument.defaultView, off = this.box(el), r = el.getBoundingClientRect(), dx = off[0] - r.left, dy = off[1] - r.top, i, P = w.Element.prototype, keep = [P.setPointerCapture, P.hasPointerCapture, P.releasePointerCapture], last = pts[0];
      var ev = function (t, p) { last = p; on.dispatchEvent(new w.PointerEvent(t, { bubbles: true, cancelable: true, clientX: p[0], clientY: p[1], pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, buttons: t === "pointerup" ? 0 : 1 })); };
      await this.move(pts[0][0] + dx, pts[0][1] + dy); await this.wait(160); finger.classList.add("hold"); P.setPointerCapture = P.releasePointerCapture = function () {}; P.hasPointerCapture = function () { return true; };
      try {
        ev("pointerdown", pts[0]);          /* it sets off at once: a finger that rests on an atom opens its menu */
        for (i = 1; i < pts.length; i++) { var a = pts[i - 1], b = pts[i]; await this.glide((pace || 9) * Math.hypot(b[0] - a[0], b[1] - a[1]) + 300, function (t) { var k = i === 1 ? 1 - Math.pow(1 - t, 2.2) : soft(t), p = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; point(p[0] + dx, p[1] + dy); ev("pointermove", p); }); await this.wait(140); }
      } finally { ev("pointerup", last); P.setPointerCapture = keep[0]; P.hasPointerCapture = keep[1]; P.releasePointerCapture = keep[2]; finger.classList.remove("hold"); }
    },
    /* a node of one of the two maps */
    node: async function (map, stage, n) { var q = this.box(stage), p = map.screen(n.id); await this.move(q[0] + p[0], q[1] + p[1]); await this.press(); map.focus(n.id); await this.wait(300); },
    hide: function () { finger.classList.remove("on", "down", "hold"); }
  };

  /* ------------------------------------------------------------ the stops */
  /* in: the way here from the stop before, when that is another screen of the same page. Otherwise the way is a button in the bar, or Apps and
     the suite. Each looks at what is there before it presses, because the visitor may have been here before.
     time: seconds, for the line under the title */
  var pick = function (d, sel, re) { return Array.prototype.find.call(d.querySelectorAll(sel), function (x) { return x.getClientRects().length && re.test(x.textContent.trim()); }); };
  var TOUR = [
    { title: "See what needs you today", text: "Failed jobs, late to-dos and expiring reagents, on one screen.", time: 13.5, page: "control-center", hash: "today", suite: "today", run: async function (s) {
      var row = function () { return doc().querySelector('[data-fk="cc.attention"][data-g^="Calculations"]'); };          /* asked for each time, because the list is drawn anew */
      await s.until(row); await s.wait(700); await s.tap(row()); await s.wait(2300); await s.tap(row()); await s.wait(500);
      var days = Array.prototype.filter.call(doc().querySelectorAll('[data-op="goto-day"]:not([disabled])'), function (b) { return b.offsetParent; }); if (days[2]) await s.tap(days[2]); await s.wait(2300);
    } },
    { title: "Get the to-dos out of an email", text: "Share or paste it. The app finds what you are asked to do, and until when.", time: 17, page: "control-center", hash: "today", suite: "today", in: async function (s) {
      var add = doc().getElementById("fab"); if (!add) throw "not found"; await s.tap(add); await s.wait(900);
    }, run: async function (s) {
      var w = win(), d = doc(), q = function (x) { return d.querySelector(x); }, MAIL = "Hi Sam,\n\nthanks for the draft. Could you please send me the revised Figure 3 by Friday? We also need to upload the trajectories to Zenodo, and ask Tom\u00e1s for the plate data by Tuesday.\n\nBest,\nElena";
      if (!q('dialog[open] [data-from="paste"]')) { w.openCapture(); await s.wait(900); }          /* chosen from the list: the way here was not walked */
      await s.tap(q('dialog[open] [data-from="paste"]'), function () { w.openImport({ text: "", typed: true }); }); await s.wait(700);          /* without reading the clipboard of the visitor */
      var box = await s.until(function () { return q("#imText"); }); box.value = MAIL; box.dispatchEvent(new w.Event("input", { bubbles: true })); await s.wait(2600);
      var kind = await s.until(function () { return q('#imKinds [data-as="todo"]'); }, 4000); await s.reach(kind, .6); await s.wait(2100); await s.tap(kind); await s.wait(2300);
      var go = await s.until(function () { return q("#capGo"); }); await s.tap(go); await s.wait(2100);
    } },
    { title: "Walk the project map", text: "Every project, with the notes, runs, papers and hours that belong to it.", time: 29, page: "control-center", hash: "map", suite: "today", in: async function (s) {
      await s.turn(doc().querySelector('nav [data-v="projects"]')); await s.wait(1100); var m = doc().querySelector('[data-op="proj"][data-key="*map"]'); if (m && m.getAttribute("aria-pressed") !== "true") await s.turn(m);
    }, run: async function (s) {
      var map = await s.until(function () { var m = win().demoMap && win().demoMap(); return m && m.nodes.length && !m.moving ? m : null; }, 14000), stage = doc().querySelector(".pm-stage"); await s.wait(700);
      var P = map.nodes.find(function (n) { return n.type === "project" && /esterase/i.test(n.title); }); await s.node(map, stage, P); await s.wait(2500);
      var pr = map.nodes.find(function (n) { return n.kind === "protocols" && /plate reader/.test(n.title); }); if (pr) { await s.node(map, stage, pr); await s.wait(2300); }
      await s.tap(doc().querySelector('[data-pm="close"]')); await s.wait(900);
      await s.tap(doc().querySelector('[data-pm="time"]')); await s.wait(5600); await s.tap(doc().querySelector('[data-pm="now"]')); await s.wait(1100);
    } },
    { title: "Run a protocol", text: "Tick the steps and let the timers count, with the screen kept on.", time: 15, page: "lab-notebook", hash: "protocols", suite: "lab-notebook", run: async function (s) {
      var w = await s.app("Protocols", ".live"), d = w.document, tick = async function (id, ms) { var b = d.querySelector('[data-ck="' + id + '"]'); if (b && /^Mark done/.test(b.getAttribute("aria-label"))) { await s.tap(b); await s.wait(ms); } }; await s.wait(600); await s.tap(d.querySelector(".live")); await s.wait(1500);
      var plus = d.querySelector("[data-plus]"); if (plus) { await s.tap(plus); await s.wait(1200); } await tick("s7", 1100); await tick("s8", 2100);
      await s.tap(d.querySelector('dialog[open] [data-x="close"]')); await s.wait(700);
    } },
    { title: "Follow a pipeline", text: "The stages of a simulation, with every command filled in for the system at hand.", time: 23, page: "lab-notebook", hash: "pipelines", suite: "lab-notebook", run: async function (s) {
      var w = await s.app("Pipelines", "#liveBox .live"), d = w.document; await s.wait(600); await s.tap(d.querySelector("#liveBox .live")); await s.wait(1600);
      var b = await s.until(function () { return d.querySelector('[data-state="t3"]'); }); await s.reach(b, .58); await s.wait(1500); await s.tap(b); await s.wait(1300);
      var done = await s.until(function () { return pick(d, "dialog[open] button:not([data-state])", /^Done$/); }, 3000); await s.tap(done); await s.wait(2300);
      await s.tap(d.querySelector('dialog[open] [data-x="close"]')); await s.wait(700);
    } },
    { title: "Sort papers by topic", text: "A paper can be about two things. The map shows which ones join your topics.", time: 15, page: "literature-hub", hash: "graph", suite: "literature-hub", run: async function (s) {
      var w = await s.app("Topic map", ".pm-stage"), map = await s.until(function () { var m = w.__map; return m && m.nodes.length && !m.moving ? m : null; }, 14000), d = w.document, el = d.querySelector(".pm-stage"); await s.wait(600);
      var t = map.nodes.find(function (n) { return n.key === "pet hydrolases"; }), p = map.nodes.find(function (n) { return n.kind === "star" && /70/.test(n.title); }); if (t) { await s.node(map, el, t); await s.wait(2600); } if (p) { await s.node(map, el, p); await s.wait(2600); }
      await s.tap(d.querySelector('[data-pm="close"]')); await s.wait(1000);
    } },
    { title: "Fit an assay", text: "Kinetics with standard errors, kcat, and a figure ready to export.", time: 23, page: "hpc-workbench", hash: "assays", suite: "hpc-workbench", run: async function (s) {
      var w = await s.app("Assays", ".acard"), d = w.document; await s.wait(600); await s.tap(d.querySelector(".acard")); await s.wait(2100);
      var g = await s.until(function () { return d.querySelector('[data-t="logx"]'); }); await s.reach(g, .78); await s.wait(1200); await s.tap(g); await s.wait(2100); await s.tap(d.querySelector('[data-t="resid"]')); await s.wait(2300);
      await s.tap(d.querySelector('dialog[open] [data-x="close"]')); await s.wait(700);
    } },
    { title: "Look into a binding site", text: "HIV-1 protease and its inhibitor, in 3D.", time: 28, page: "structure-studio", hash: "viewer", suite: "structure-studio", run: async function (s) {
      var w = await s.app("Structure viewer"), d = w.document, demo = win().SciAscentDemo; await Promise.race([demo.ready(), s.wait(7000)]); s.ok(); await s.wait(600);
      var kept = await s.until(function () { return pick(d, "[data-go]", /HIV-1/); }, 2500).catch(function (e) { if (e === "stopped") throw e; });
      if (kept) await s.tap(kept);
      else { var r = await fetch(BASE + "data/1HVR.pdb"), text = await r.text(); await s.until(function () { return w.__viewer; }); w.__viewer.load(text, "HIV-1 protease with an inhibitor (1HVR)", "pdb"); }          /* a private window may not store it */
      await s.until(function () { return w.__viewer && w.__viewer.M && w.__viewer.M.n; }, 14000); await s.wait(2300);
      await s.tap(d.querySelector('[data-sheet="p-look"]')); await s.wait(1100); await s.tap(d.querySelector('[data-p="pocket"]')); await s.wait(1300); await s.tap(d.querySelector("#p-look [data-shut]")); await s.wait(900);
      var st = d.getElementById("stage"), q = st.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height * .52, m = Math.min(q.width * .34, 210); await s.drag(st, [[x + m, y], [x - m, y + 14], [x + m * .7, y - 26]], st, 7); await s.wait(1500);
    } },
    { title: "Try a plot, take the code", text: "37 chart types that you can touch, each with its Python script.", time: 20, page: "paper-kit", hash: "plots", suite: "paper-kit", run: async function (s) {
      var w = await s.app("Python plot guide", '[data-id="mm_fit"]'), d = w.document; await s.wait(600); await s.tap(d.querySelector('[data-id="mm_fit"]')); var svg = await s.until(function () { return d.querySelector("#plBox svg"); }); await s.wait(1700);
      var dot = d.querySelector('#plBox [data-d="5"]') || d.querySelector("#plBox [data-d]"); if (dot) { var r = dot.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; await s.drag(svg, [[x, y], [x, y + 58], [x, y - 14]], svg, 13); }
      await s.wait(1500); await s.tap(d.querySelector("#tabCode")); await s.wait(2600); await s.tap(d.querySelector("#codeClose")); await s.wait(600);
    } }
  ];

  /* no 3D stop where the browser has no 3D */
  try { var gl = D.createElement("canvas"); if (!(gl.getContext("webgl2") || gl.getContext("webgl"))) TOUR = TOUR.filter(function (t) { return t.hash !== "viewer"; }); } catch (e) { /* leave it */ }

  /* ------------------------------------------------------------- the tour */
  list.innerHTML = TOUR.map(function (t, i) { return '<li><button type="button" data-i="' + i + '"><b>' + t.title + "</b><span>" + t.text + "</span></button></li>"; }).join("");
  var buttons = Array.prototype.slice.call(list.querySelectorAll("button")), meter = 0;
  function mark(i, on) {
    now = i; clearInterval(meter); buttons.forEach(function (b, k) { b.setAttribute("aria-current", String(k === i)); b.classList.toggle("play", !!on && k === i); b.style.setProperty("--p", 0); });
    if (!on) return; var b = buttons[i], gone = 0, start = performance.now();
    if (list.scrollWidth > list.clientWidth) list.scrollTo({ left: b.parentNode.offsetLeft - (list.clientWidth - b.offsetWidth) / 2, behavior: still ? "auto" : "smooth" });
    meter = setInterval(function () { var n = performance.now(); if (inView && !D.hidden) gone += n - start; start = n; b.style.setProperty("--p", Math.min(1, gone / 1000 / TOUR[i].time)); }, 300);
  }
  var same = function (a, b) { return a.page === b.page; }, keyOf = function (t) { return t.page + "#" + t.hash; };
  /* the page of stop i, behind the one on screen. again: also if it is there already, and with fresh data */
  function prepare(i, again) { var t = TOUR[i]; if (!again && back.key === keyOf(t)) return; load(t.page, t.hash, again); }
  async function bring(s, i) { prepare(i); await s.until(function () { return loaded(back); }, 25000); if (!front) await s.wait(250); swap(); mark(i, !still); }
  /* The next page is loaded while the finger rests at the start of a stop: that is work for the same processor that moves it, and it must not
     stutter. A slow connection is not waited for. The first stop gets the page of the fourth, because the two between are on its own page */
  async function ahead(s, i) {
    var k = (i + 1) % TOUR.length; while (k !== i && TOUR[k].in && same(TOUR[i], TOUR[k])) k = (k + 1) % TOUR.length; await s.wait(560);
    if (k === 0 || back.key !== keyOf(TOUR[k])) { prepare(k, k === 0); await s.until(function () { return loaded(back); }, 3000).catch(function (e) { if (e === "stopped") throw e; }); await s.wait(200); }
  }

  /* from stop a to stop b, the way a person would go: the bar of the app, or Apps and then the suite */
  async function walk(s, a, b) {
    var A = TOUR[a], B = TOUR[b], tile;
    if (same(A, B) && B.in) { mark(b, true); await B.in(s); return; }
    prepare(b);
    if (same(A, B)) tile = doc().querySelector('nav [data-id="' + B.hash + '"]');
    else if (A.page === "control-center") { await s.turn(doc().querySelector('nav [data-v="apps"]')); await s.wait(800); tile = doc().querySelector('.appbtn[href="' + B.page + ".html#" + B.hash + '"]'); }
    else {
      await s.tap(doc().querySelector("nav .hub")); tile = await s.until(function () { return doc().querySelector(B.suite === "today" ? 'dialog[open] [data-go="today"]' : 'dialog[open] [data-suite="' + B.suite + '"]'); }, 4000); await s.wait(700);
    }
    await s.tap(tile, function () { return bring(s, b); });
  }
  async function play(i) {
    var s = new Stop(), n = TOUR.length, there = false, next; mine = false; window.demoTouring = true; clearInterval(meter); s.hide(); press(profiles, "all"); buttons.forEach(function (b, k) { b.setAttribute("aria-current", String(k === i)); });
    if (still) { try { prepare(i, true); await bring(s, i); } catch (e) { return; } grab(i); return; }
    while (s.id === turn) {
      next = (i + 1) % n;
      try {
        if (!there) { finger.at = null; prepare(i, true); await bring(s, i); }
        await ahead(s, i); await TOUR[i].run(s); await walk(s, i, next); there = true;
      } catch (e) {
        if (e === "stopped" || s.id !== turn) return; if (e !== "not found") console.warn("tour:", e); there = false; s.hide();
        try { await s.wait(1200); } catch (x) { return; }
      }
      i = next;
    }
  }
  var hint = D.getElementById("take-say"), CALL = matchMedia("(pointer: fine)").matches ? "Click the screen to use it yourself" : "Tap the screen to use it yourself";
  function say(t) { hint.textContent = t; }
  function grab(i) { mine = true; turn++; finger.classList.remove("on", "down", "hold"); take.hidden = true; say("The app is yours. Pick a line on the list to see the tour again"); window.demoTouring = false; mark(typeof i === "number" ? i : now, false); if (back.begun) { back.key = ""; back.contentWindow.location.replace("about:blank"); } }
  /* a page for somebody who has the screen */
  async function show(page, hash) { load(page, hash); var s = new Stop(); try { await s.until(function () { return loaded(back); }, 25000); swap(); } catch (e) { /* another one was asked for */ } }
  take.addEventListener("click", function () { if (!front) return; grab(); try { win().focus(); } catch (e) { /* not loaded yet */ } });
  list.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; take.hidden = false; say(CALL); play(+b.dataset.i); if (matchMedia("(max-width: 999px)").matches) device.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" }); });

  /* ------------------------------------------------------------ the controls */
  screens.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b || b.dataset.v === kind) return; kind = b.dataset.v; body.dataset.screen = kind; press(screens, kind); finger.at = null; fit(); if (!mine) play(now); device.scrollIntoView({ block: "nearest" }); });
  profiles.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return; var S = win() && win().SciAscentDemo; if (!S) return; press(profiles, b.dataset.v);
    /* the tour needs both sides, so choosing one hands the screen over, on the suite that shows the difference */
    grab(); S.show(b.dataset.v); show("hpc-workbench", b.dataset.v === "exp" ? "assays" : "jobs");
  });
  D.getElementById("again").addEventListener("click", function () { var w = win(); if (!w || !w.SciAscentDemo) return; turn++; w.SciAscentDemo.reset("all"); take.hidden = false; say(CALL); back.key = ""; play(0); });

  say(CALL);
  fit(); window.addEventListener("resize", fit); mark(0, false);
  new IntersectionObserver(function (es) { es.forEach(function (e) { inView = e.isIntersecting; if (inView && !count) play(0); }); }, { threshold: .35 }).observe(device);
})();
