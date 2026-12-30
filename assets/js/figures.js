/* The figures of the home page. The protocol, the HPC planner and the QM region run parts of the app as they are (demo/lib: the step
   reader, the benchmark planner and the QM/MM core), so what they answer is what the app would answer. The assay fit, the paper
   search and the mechanism are written for this page. Each one starts when it comes into view. */
(function () {
  "use strict";
  var D = document, $ = function (s) { return D.getElementById(s); }, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ROOT = new URL("../../demo/", D.currentScript.src).href, NS = "http://www.w3.org/2000/svg";
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); }, ease = function (t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  function el(tag, at, parent, text) { var e = D.createElementNS(NS, tag), k; for (k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; }
  function script(name) { return new Promise(function (ok, no) { var s = D.createElement("script"); s.src = ROOT + "lib/" + name; s.onload = ok; s.onerror = no; D.head.appendChild(s); }); }
  /* start(fn) once, the first time the box is near; seen(true or false) every time it comes and goes */
  function watch(box, start, seen) {
    var begun = false;
    new IntersectionObserver(function (E) { E.forEach(function (e) { if (e.isIntersecting && !begun) { begun = true; start(); } if (seen) seen(e.isIntersecting); }); }, { threshold: .25 }).observe(box);
  }
  function press(box, v) { box.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === v)); }); }

  /* the marks of the suites are climbed when somebody reaches them */
  D.querySelectorAll(".range .mark").forEach(function (m, i) {
    if (still) return; var c = m.querySelector(".climb"); c.style.setProperty("--left", 1);
    watch(m, function () { c.style.transition = "stroke-dashoffset 1.5s cubic-bezier(.45,.05,.3,1) " + i * .22 + "s"; requestAnimationFrame(function () { c.style.setProperty("--left", 0); }); });
  });

  /* ------------------------------------------------------- lab notebook: pasted steps, run with timers */
  (function () {
    var box = $("fig-protocol"), src = $("steps"), list = $("run-list"), go = $("run-go"), S = [], at = 0, left = 0, run = false, vis = false, last = 0, raf = 0;
    if (!box) return;
    window.uid = window.uid || (function () { var n = 0; return function () { return "s" + (++n); }; })();
    var clock = function (s) { s = Math.max(0, Math.round(s)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60, p = function (n) { return (n < 10 ? "0" : "") + n; }; return h ? h + ":" + p(m) + ":" + p(x) : m + ":" + p(x); };
    var words = function (s) { return s % 3600 === 0 ? s / 3600 + " h" : s % 60 === 0 ? s / 60 + " min" : s + " s"; };
    var pace = function (s) { return s ? 1.5 + Math.log(1 + s / 30) * .52 : .95; };             /* seconds a step takes here: long ones longer, none for ever */
    function read() {
      S = window.stepsFromText(src.value).slice(0, 14); at = 0; left = S.length ? pace(S[0].dur) : 0;
      list.innerHTML = S.map(function (s) { return '<li><span class="ck"></span><span>' + esc(s.text) + (s.warn ? ' <span class="w">Careful</span>' : "") + "</span>" + (s.dur ? '<span class="t"><svg viewBox="0 0 24 24" aria-hidden="true"><circle class="a" cx="12" cy="12" r="9.5"/><circle class="b" cx="12" cy="12" r="9.5" pathLength="1" stroke-dasharray="1 1"/></svg><span></span></span>' : "<span></span>") + "</li>"; }).join("");
      paint();
    }
    function paint() {
      Array.prototype.forEach.call(list.children, function (li, i) {
        var s = S[i], done = i < at, on = i === at; if (li.className !== (done ? "done" : on ? "now" : "")) li.className = done ? "done" : on ? "now" : "";
        if (s.dur) { var f = done ? 0 : on ? clamp(left / pace(s.dur), 0, 1) : 1; li.querySelector(".b").setAttribute("stroke-dashoffset", 1 - f); li.querySelector(".t span").textContent = done || !on ? words(s.dur) : clock(s.dur * f); }
      });
      var end = at >= S.length; $("run-bar").style.width = (S.length ? at / S.length * 100 : 0) + "%"; $("run-title").textContent = !S.length ? "No steps yet" : end ? "Run finished" : "Run";
      $("run-count").textContent = S.length ? Math.min(at, S.length) + " of " + S.length + " steps" : ""; go.textContent = end ? "Run it again" : run ? "Pause" : "Start the run"; go.hidden = !S.length;
    }
    function tick(n) {
      raf = 0; if (!run || !vis) return; left -= Math.min(.1, (n - last) / 1000); last = n;
      if (left <= 0) { at++; if (at < S.length) left = pace(S[at].dur); else run = false; } paint(); if (run) raf = requestAnimationFrame(tick);
    }
    function start() { last = performance.now(); if (!raf) raf = requestAnimationFrame(tick); }
    go.addEventListener("click", function () { if (at >= S.length) { at = 0; left = pace(S[0].dur); run = true; } else run = !run; paint(); if (run) start(); });
    src.addEventListener("input", function () { if (!window.stepsFromText) return; run = false; read(); });
    watch(box, function () { script("steps.js").then(function () { read(); if (!still) { run = true; paint(); start(); } }); }, function (v) { vis = v; if (v && run) start(); });
  })();

  /* ------------------------------------------------------- literature hub: a live look at Crossref */
  (function () {
    var form = $("find"); if (!form) return;
    var q = $("q"), box = $("papers"), say = $("find-say"), bib = $("bib"), picked = 0, turn = 0;
    /* what is there before the first search: three answers of Crossref to these words */
    var L = [
      { doi: "10.1038/s41586-020-2149-4", title: "An engineered PET depolymerase to break down and recycle plastic bottles", venue: "Nature", year: 2020, more: true, au: [["Tournier", "Vincent"], ["Topham", "Christopher M."], ["Gilles", "Angélique"], ["David", "Baptiste"]] },
      { doi: "10.1038/s41586-022-04599-z", title: "Machine learning-aided engineering of hydrolases for PET depolymerization", venue: "Nature", year: 2022, more: true, au: [["Lu", "Hongyuan"], ["Diaz", "Daniel J."], ["Czarnecki", "Natalie J."], ["Zhu", "Congzhi"]] },
      { doi: "10.1021/acscatal.9b00568", title: "Rational Protein Engineering of Thermo-Stable PETase from Ideonella sakaiensis for Highly Efficient PET Degradation", venue: "ACS Catalysis", year: 2019, more: true, au: [["Son", "Hyeoncheol Francis"], ["Cho", "In Jin"], ["Joo", "Seongjoon"], ["Seo", "Hogyun"]] }];
    var strip = function (t) { return String(t || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(); };
    function entry(p) {
      var first = (p.au[0] || ["paper"])[0], key = first.normalize("NFD").replace(/[^A-Za-z]/g, "").toLowerCase() + (p.year || "") + ((p.title.match(/[A-Za-z]{4,}/) || [""])[0]).toLowerCase();
      var rows = [["author", p.au.map(function (a) { return a[0] + (a[1] ? ", " + a[1] : ""); }).join(" and ") + (p.more ? " and others" : "")], ["title", "{" + p.title + "}"], [p.type === "book-chapter" ? "booktitle" : "journal", p.venue], ["year", p.year], ["volume", p.volume], ["pages", p.page && p.page.replace(/-/g, "--")], ["doi", p.doi]];
      return "@" + (p.type === "book-chapter" ? "incollection" : "article") + "{" + key + ",\n" + rows.filter(function (r) { return r[1]; }).map(function (r) { return "  " + r[0] + " = {" + r[1] + "}"; }).join(",\n") + "\n}";
    }
    function paint() {
      box.innerHTML = L.map(function (p, i) { var a = p.au.slice(0, 3).map(function (x) { return x[0]; }).join(", ") + (p.au.length > 3 || p.more ? " and others" : ""); return '<button type="button" data-i="' + i + '" aria-pressed="' + (i === picked) + '"><span>' + esc(p.title) + "<small>" + esc([a, p.venue, p.year].filter(Boolean).join(", ")) + "</small></span></button>"; }).join("");
      bib.parentNode.hidden = !L.length; if (L.length) bib.textContent = entry(L[picked]);
    }
    box.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { picked = +b.dataset.i; paint(); var n = box.querySelector('[data-i="' + picked + '"]'); if (n) n.focus({ preventScroll: true }); } });
    form.addEventListener("submit", function (e) {
      e.preventDefault(); var t = q.value.trim(), me = ++turn, m = t.match(/10\.\d{4,9}\/[^\s"<>]+/); if (!t) { say.textContent = "Type a DOI or a few words of the title first."; q.focus(); return; }
      say.textContent = "Asking Crossref..."; var stop = new AbortController(), tm = setTimeout(function () { stop.abort(); }, 15000);
      fetch(m ? "https://api.crossref.org/works/" + encodeURIComponent(m[0].replace(/[.,;)]+$/, "")) : "https://api.crossref.org/works?rows=4&select=DOI,title,author,container-title,issued,type,volume,page&query.bibliographic=" + encodeURIComponent(t), { signal: stop.signal })
        .then(function (r) { if (r.status === 404) return { message: { items: [] } }; if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (j) {
          if (me !== turn) return; var W = m && !j.message.items ? [j.message] : j.message.items || [];
          L = W.filter(function (w) { return w.title && w.title[0]; }).map(function (w) { return { doi: w.DOI, title: strip(w.title[0]), venue: strip((w["container-title"] || [])[0]), year: ((w.issued || {})["date-parts"] || [[]])[0][0], type: w.type, volume: w.volume, page: w.page, au: (w.author || []).map(function (a) { return [a.family || a.name || "", a.given || ""]; }) }; });
          picked = 0; paint(); say.textContent = L.length ? "Found by Crossref just now." : "Crossref found nothing for this. Try other words, or the whole DOI.";
        }).catch(function () { if (me === turn) say.textContent = "Crossref did not answer. Check the connection and press Look up again."; }).finally(function () { clearTimeout(tm); });
    });
    $("bib-copy").addEventListener("click", function (e) { window.copyText(bib.textContent, e.currentTarget); });
    paint();
  })();

  /* ------------------------------------------------------- workbench, lab side: a fit that follows the points */
  (function () {
    var svg = $("mm-svg"); if (!svg) return;
    var X = [.1, .25, .5, .9, 1.5, 2.3, 3.2], Y = [15.2, 33.8, 47.1, 61.9, 68.2, 75.6, 76.9], START = Y.slice(), ENZ = .05, box = { l: 58, r: 702, t: 34, b: 372 }, XM = 3.5, YM = 100, T95 = 2.571;
    var px = function (x) { return box.l + x / XM * (box.r - box.l); }, py = function (y) { return box.b - y / YM * (box.b - box.t); };
    var f = function (x, p) { return p[0] * x / (p[1] + x); };
    /* least squares by Gauss and Newton, with halved steps where a full one would make it worse */
    function fit(p) {
      var rss = function (p) { return X.reduce(function (s, x, i) { var d = Y[i] - f(x, p); return s + d * d; }, 0); }, a, b, c, u, v, i, r = rss(p);
      for (var k = 0; k < 60; k++) {
        a = b = c = u = v = 0; X.forEach(function (x, i) { var g = x / (p[1] + x), h = -p[0] * x / Math.pow(p[1] + x, 2), d = Y[i] - f(x, p); a += g * g; b += g * h; c += h * h; u += g * d; v += h * d; });
        var det = a * c - b * b; if (!(Math.abs(det) > 1e-14)) break; var s0 = (c * u - b * v) / det, s1 = (a * v - b * u) / det, w = 1, q, rq;
        for (i = 0; i < 12; i++) { q = [p[0] + w * s0, p[1] + w * s1]; rq = q[1] > 1e-6 && q[0] > 0 ? rss(q) : Infinity; if (rq <= r) break; w /= 2; }
        if (!(rq <= r)) break; var stop = r - rq < 1e-10; p = q; r = rq; if (stop) break;
      }
      a = b = c = 0; X.forEach(function (x) { var g = x / (p[1] + x), h = -p[0] * x / Math.pow(p[1] + x, 2); a += g * g; b += g * h; c += h * h; });
      var D = a * c - b * b, s2 = r / (X.length - 2), m = Y.reduce(function (s, y) { return s + y; }, 0) / Y.length, tot = Y.reduce(function (s, y) { return s + (y - m) * (y - m); }, 0);
      return { p: p, cov: [c / D * s2, -b / D * s2, a / D * s2], r2: 1 - r / tot };
    }
    var g = el("defs", {}, svg), lg = el("linearGradient", { id: "mm-g" }, g); [["0", "--s1"], [".5", "--s2"], ["1", "--s3"]].forEach(function (s) { el("stop", { offset: s[0], style: "stop-color:var(" + s[1] + ")" }, lg); });
    for (var y = 0; y <= 100; y += 25) { el("line", { class: "grid", x1: box.l, x2: box.r, y1: py(y), y2: py(y) }, svg); el("text", { x: box.l - 12, y: py(y) + 5, "text-anchor": "end" }, svg, y); }
    for (var x = 0; x <= 3; x++) el("text", { x: px(x), y: box.b + 24, "text-anchor": "middle" }, svg, x);
    el("text", { x: (box.l + box.r) / 2, y: box.b + 48, "text-anchor": "middle", class: "xl" }, svg, "4-nitrophenyl butyrate (mM)"); el("text", { x: box.l - 34, y: 13 }, svg, "Rate (µM/min)");
    var band = el("path", { class: "band" }, svg), mid = el("path", { class: "mid", fill: "none" }, svg), line = el("path", { class: "fit" }, svg), shown = [30, 2.4], F = null;
    function curve(p, cov) {
      var d = "", up = "", dn = "", i, x, y, e; for (i = 0; i <= 90; i++) { x = i / 90 * XM; y = f(x, p); d += (i ? "L" : "M") + px(x).toFixed(1) + " " + py(y).toFixed(1); if (cov) { var a = x / (p[1] + x), b = -p[0] * x / Math.pow(p[1] + x, 2); e = T95 * Math.sqrt(Math.max(0, a * a * cov[0] + 2 * a * b * cov[1] + b * b * cov[2])); up += (i ? "L" : "M") + px(x).toFixed(1) + " " + py(Math.min(YM + 4, y + e)).toFixed(1); dn = "L" + px(x).toFixed(1) + " " + py(Math.max(0, y - e)).toFixed(1) + dn; } }
      line.setAttribute("d", d); band.setAttribute("d", cov ? up + dn + "Z" : ""); mid.setAttribute("d", p[1] < XM ? "M" + px(0) + " " + py(p[0] / 2) + "H" + px(p[1]) + "V" + py(0) : "");
    }
    var sig = function (v, n) { return Number(v.toPrecision(n)).toString(); };
    function paint(anim) {
      F = fit(F ? F.p : [80, .4]); var p = F.p, se = [Math.sqrt(F.cov[0]), Math.sqrt(F.cov[2])], kcat = p[0] / ENZ / 60;
      $("mm-nums").innerHTML = [["Vmax", sig(p[0], 3) + " µM/min", "± " + sig(se[0], 2)], ["Km", sig(p[1], 3) + " mM", "± " + sig(se[1], 2)], ["kcat", sig(kcat, 3) + " s⁻¹", "with 0.05 µM enzyme"], ["R²", F.r2.toFixed(4), "7 points, 5 degrees of freedom"]].map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "<small>" + r[2] + "</small></dd></div>"; }).join("");
      if (!anim) { shown = p.slice(); curve(p, F.cov); return; }
      var from = shown.slice(), t0 = performance.now(); (function step(n) { var t = clamp((n - t0) / 1300, 0, 1), k = 1 - Math.pow(1 - t, 4); shown = [from[0] + (p[0] - from[0]) * k, from[1] + (p[1] - from[1]) * k]; curve(shown, t === 1 ? F.cov : null); if (t < 1) requestAnimationFrame(step); })(t0);
    }
    X.forEach(function (x, i) {
      var pt = el("g", { class: "pt", tabindex: 0, role: "slider", "aria-label": "Rate at " + x + " mM", "aria-valuemin": 0, "aria-valuemax": YM }, svg); el("circle", { r: 22 }, pt); el("circle", { r: 8 }, pt);
      var put = function () { pt.setAttribute("transform", "translate(" + px(x) + " " + py(Y[i]) + ")"); pt.setAttribute("aria-valuenow", Y[i].toFixed(1)); }, drag = false; put();
      pt.addEventListener("pointerdown", function (e) { drag = true; pt.setPointerCapture(e.pointerId); pt.classList.add("drag"); e.preventDefault(); pt.focus({ preventScroll: true }); });
      pt.addEventListener("pointermove", function (e) { if (!drag) return; var r = svg.getBoundingClientRect(); Y[i] = clamp((box.b - (e.clientY - r.top) / r.height * 430) / (box.b - box.t) * YM, 0, YM); put(); paint(); });
      ["pointerup", "pointercancel"].forEach(function (t) { pt.addEventListener(t, function () { drag = false; pt.classList.remove("drag"); }); });
      pt.addEventListener("keydown", function (e) { var d = { ArrowUp: 1, ArrowDown: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); Y[i] = clamp(Y[i] + d * (e.shiftKey ? 5 : 1), 0, YM); put(); paint(); } if (e.key === "Home") { e.preventDefault(); Y[i] = START[i]; put(); paint(); } });
    });
    if (still) paint(); else { curve(shown); watch(svg, function () { paint(true); }); }
  })();

  /* ------------------------------------------------------- workbench, HPC side: the planner on invented benchmarks */
  (function () {
    var side = D.querySelector("[data-bench]"); if (!side) return;
    var range = $("atoms"), pick = "balance", ctx = null, picks = D.querySelector("[data-pick]"), LO = Math.log(2e4), HI = Math.log(1e6);
    var whole = function (n) { return n.toLocaleString("en-GB"); };
    function atoms() { var n = Math.exp(LO + (HI - LO) * range.value / 1000), k = Math.pow(10, Math.floor(Math.log10(n)) - 1); return Math.round(n / k) * k; }
    function paint() {
      var n = atoms(); $("atoms-out").textContent = whole(n); range.setAttribute("aria-valuetext", whole(n) + " atoms"); if (!ctx) return;
      var e = Bench.estimate(ctx, n, { ver: "2024.3" }), R = e.rows, w = e[pick], max = Math.max.apply(null, R.map(function (r) { return r.speed; })), out = $("hpc-bars");
      if (out.children.length !== R.length) out.innerHTML = R.map(function () { return '<div class="hpc-row"><span></span><i></i><span></span></div>'; }).join("");
      R.forEach(function (r, i) { var d = out.children[i]; d.className = "hpc-row" + (r === w ? " on" : ""); d.children[0].textContent = r.title; d.children[1].style.transform = "scaleX(" + (r.speed / max).toFixed(3) + ")"; d.children[2].textContent = (r.how === "measured" ? "" : "~") + (r.speed < 10 ? r.speed.toFixed(1) : Math.round(r.speed)) + " ns/day"; });
      if (!w) { $("hpc-say").textContent = ""; return; }
      var t = w.top, per = t.ranks && w.n ? Math.round(t.ranks / t.nodes) : 0, days = 500 / w.speed;
      $("hpc-say").innerHTML = "Ask for <b>" + esc(w.title) + "</b>" + (per ? " with <b>" + per + " ranks and " + (t.omp || 1) + (t.omp > 1 ? " threads" : " thread") + "</b> on each" : "") + ". 500 ns take " + (days < 1 ? Math.round(days * 24) + " hours" : days < 10 ? days.toFixed(1) + " days" : Math.round(days) + " days") + (w.cost ? " and " + whole(Math.round(w.cost * 500)) + " " + w.unit + "-hours" : "") + (w.eff != null ? ", at " + Math.round(w.eff * 100) + " % efficiency." : ".");
    }
    function load() { if (load.on) return; load.on = true; Promise.all([script("bench.js"), fetch(ROOT + "lib/benchmarks.json").then(function (r) { return r.json(); })]).then(function (a) { ctx = Array.from(Bench.contexts(a[1]).values()).find(function (c) { return /cluster a, normal/i.test(c.title) && /gromacs/i.test(c.title); }); paint(); }); }
    side.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; var h = b.dataset.v === "hpc"; press(side, b.dataset.v); $("mm").hidden = $("wb-lab").hidden = h; $("hpc").hidden = $("wb-hpc").hidden = !h; if (h) load(); });
    range.addEventListener("input", paint); picks.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { pick = b.dataset.v; press(picks, pick); paint(); } }); paint();
  })();

  /* ------------------------------------------------------- structure studio: a QM region, picked by hand */
  (function () {
    var cv = $("mol"); if (!cv) return;
    var cx = cv.getContext("2d"), tip = $("mol-tip"), say = $("mol-say"), S = null, lig = null, near = [], O = { numbering: "index", name: "1HVR", pad: 5 };
    var P = [], tube = [], sticks = [], balls = [], show = new Map(), R = [1, 0, 0, 0, 1, 0, 0, 0, 1], W = 0, H = 0, dpr = 1, raf = 0, vis = false, spin = !still, drag = null, hov = -1, col = {};
    var mul = function (A, B) { var o = [], r, c; for (r = 0; r < 3; r++) for (c = 0; c < 3; c++) o.push(A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]); return o; };
    var ry = function (a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }, rx = function (a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
    function colours() { var c = getComputedStyle(cv), v = function (n) { return c.getPropertyValue(n).trim(); }; ramps = {}; col = { s1: v("--s1"), s2: v("--s2"), s3: v("--s3"), ink: v("--ink"), bg: window.SiteTheme.now().bg, dim: v("--dim"), O: v("--red"), N: D.documentElement.dataset.mode === "light" ? "#3046c8" : "#7c9cff", S: v("--gold") }; }
    var ramps = {}; function sink(c, d) {          /* a colour at depth d: 1 near, 0 gone in the background */
      var k = c + (d * 40 | 0); if (ramps[k]) return ramps[k]; var h = function (x) { x = x.replace("#", ""); return [0, 2, 4].map(function (i) { return parseInt(x.substr(i, 2), 16); }); }, a = h(col.bg), b = h(c); return ramps[k] = "rgb(" + a.map(function (v, i) { return Math.round(v + (b[i] - v) * d); }) + ")";
    }
    function size() { dpr = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ask(); }
    var nice = function (r) { return r.resn === "XK2" ? "Inhibitor" : r.resn[0] + r.resn.slice(1).toLowerCase() + " " + (r.resi != null ? r.resi : r.resiStr) + (r.chain ? " " + r.chain : ""); };

    function build(text) {
      S = QMCore(text); lig = S.residues.find(function (r) { return r.resn === "XK2"; }); if (!lig) throw new Error("no ligand");
      var c = [0, 0, 0]; lig.atoms.forEach(function (i) { var a = S.atoms[i]; c[0] += a.x; c[1] += a.y; c[2] += a.z; }); c = c.map(function (v) { return v / lig.atoms.length; });
      near = S.near(4.2, lig.atoms).map(function (x) { return x.rid; }).filter(function (k) { return k !== lig.id && !S.residues[k].isWater; });
      var add = function (x, y, z) { P.push([x - c[0], c[1] - y, z - c[2], 0, 0, 0]); return P.length - 1; }, BB = /^(N|C|O|OXT)$/;
      [lig.id].concat(near).forEach(function (k) { S.residues[k].atoms.forEach(function (i) { var a = S.atoms[i]; if (k !== lig.id && BB.test(a.name)) return; show.set(i, add(a.x, a.y, a.z)); balls.push(i); }); });
      balls.forEach(function (i) { S.adj[i].forEach(function (j) { if (j > i && show.has(j)) sticks.push([i, j]); }); });
      ["A", "B"].forEach(function (ch, w) {
        var C = S.residues.filter(function (r) { return r.chain === ch && r.byName.has("CA") && r.id !== lig.id; }).map(function (r) { return S.atoms[r.byName.get("CA")]; }), n = C.length, prev = -1;
        for (var i = 0; i < n - 1; i++) for (var s = 0; s < 5; s++) {
          var a = C[Math.max(0, i - 1)], b = C[i], d = C[i + 1], e = C[Math.min(n - 1, i + 2)], t = s / 5, q = ["x", "y", "z"].map(function (k) { return .5 * (2 * b[k] + (d[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * t * t + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * t * t * t); });
          var k = add(q[0], q[1], q[2]); if (prev >= 0) tube.push([prev, k, w]); prev = k;
        }
      });
      R = mul(rx(-.35), ry(.9)); only();
    }
    function only() { S.sel.clear(); S.mode(lig.id, "full"); S.update(); words(); ask(); }
    function toggle(k) { if (k === lig.id) return; if (S.sel.has(k)) S.sel.delete(k); else S.mode(k, "side"); S.update(); words(); ask(); }
    function words() { var n = S.qm.size, c = S.links.length, q = S.charge.q; say.textContent = n + " heavy atoms in the QM region, " + (c ? c + (c === 1 ? " bond" : " bonds") + " cut" : "no bond cut") + ", charge " + (q > 0 ? "+" + q : q < 0 ? "−" + -q : "0"); $("mol-near").textContent = S.sel.size > 5 ? "Take in more" : "Take in what is near"; }

    function stroke(a, b, c, d, s, w) { cx.strokeStyle = s; cx.lineWidth = w; cx.beginPath(); cx.moveTo(a, b); cx.lineTo(c, d); cx.stroke(); }
    function draw() {
      raf = 0; if (!S || !vis) return; if (spin && !drag) R = mul(ry(.0042), R);
      var z0 = Math.min(W / 36, H / 26), cxx = W / 2, cy = H / 2, i, p, k; cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H); cx.lineCap = "round";
      for (i = 0; i < P.length; i++) { p = P[i]; var x = R[0] * p[0] + R[1] * p[1] + R[2] * p[2], y = R[3] * p[0] + R[4] * p[1] + R[5] * p[2], z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2]; k = 62 / (62 - z) * z0; p[3] = cxx + x * k; p[4] = cy + y * k; p[5] = z; }
      var prim = []; tube.forEach(function (t) { prim.push([(P[t[0]][5] + P[t[1]][5]) / 2 - 1.5, 0, t]); }); sticks.forEach(function (t) { prim.push([(P[show.get(t[0])][5] + P[show.get(t[1])][5]) / 2, 1, t]); }); balls.forEach(function (b) { prim.push([P[show.get(b)][5] + .1, 2, b]); });
      prim.sort(function (a, b) { return a[0] - b[0]; });
      var deep = function (z) { return clamp((z + 17) / 30, .1, 1); }, tone = function (a, own) { return a.el === "O" ? col.O : a.el === "N" ? col.N : a.el === "S" ? col.S : own; };
      prim.forEach(function (q) {
        var d = deep(q[0]), t = q[2], a, b;
        if (q[1] === 0) {
          a = P[t[0]]; b = P[t[1]]; var c = t[2] ? col.s3 : col.s2, u = clamp(.1 + d * d * .72, 0, 1), lw = z0 * .62 * (.6 + d * .6); if (q[0] > 8) { cx.globalAlpha = clamp(1 - (q[0] - 8) / 6, .1, 1); }
          var n = Math.hypot(b[3] - a[3], b[4] - a[4]) || 1, ex = (b[3] - a[3]) / n * lw * .1, ey = (b[4] - a[4]) / n * lw * .1; cx.lineCap = "butt"; stroke(a[3] - ex, a[4] - ey, b[3] + ex, b[4] + ey, sink(c, u), lw); stroke(a[3] - lw * .16, a[4] - lw * .16, b[3] - lw * .16, b[4] - lw * .16, sink(c, Math.min(1, u * 1.4)), lw * .3); cx.lineCap = "round"; cx.globalAlpha = 1; return;
        }
        if (q[1] === 1) {
          var A = S.atoms[t[0]], B = S.atoms[t[1]], qm = S.qm.has(t[0]) && S.qm.has(t[1]), L = A.res === lig.id; a = P[show.get(t[0])]; b = P[show.get(t[1])]; var mx = (a[3] + b[3]) / 2, my = (a[4] + b[4]) / 2, w = z0 * (qm ? .36 : .2) * (.7 + d * .5), own = qm ? (L ? col.s1 : col.ink) : col.dim, v = qm ? .4 + d * .6 : .16 + d * .6;
          if (qm) { cx.globalAlpha = .16 * d; stroke(a[3], a[4], b[3], b[4], col.s1, w * 3.4); cx.globalAlpha = 1; }
          stroke(a[3], a[4], mx, my, sink(tone(A, own), v), w); stroke(mx, my, b[3], b[4], sink(tone(B, own), v), w); return;
        }
        var at = S.atoms[t], on = S.qm.has(t), hot = hov >= 0 && at.res === hov; if (!on && !hot) return; p = P[show.get(t)]; cx.fillStyle = sink(hot && !on ? col.s1 : tone(at, at.res === lig.id ? col.s1 : col.ink), .4 + d * .6); cx.beginPath(); cx.arc(p[3], p[4], z0 * (on ? .36 : .27) * (.7 + d * .5), 0, 7); cx.fill();
      });
      cx.globalAlpha = 1; cx.font = "500 13px 'IBM Plex Sans', sans-serif"; cx.textAlign = "center"; cx.lineJoin = "round"; cx.lineWidth = 4; cx.strokeStyle = col.bg; cx.fillStyle = col.ink;
      S.sel.forEach(function (v, k) { if (k === lig.id) return; var r = S.residues[k], i = r.byName.get("CB"); if (i == null || !show.has(i)) return; p = P[show.get(i)]; if (p[5] < -4) return; cx.strokeText(nice(r), p[3], p[4] - 13); cx.fillText(nice(r), p[3], p[4] - 13); });
      if (spin) ask();
    }
    function ask() { if (!raf) raf = requestAnimationFrame(draw); }
    function at(x, y, reach) { var best = -1, bd = reach; balls.forEach(function (i) { var p = P[show.get(i)], d = Math.hypot(p[3] - x, p[4] - y) - p[5] * .25; if (Math.hypot(p[3] - x, p[4] - y) < reach && d < bd) { bd = d; best = S.atoms[i].res; } }); return best; }
    var pos = function (e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener("pointerdown", function (e) { var p = pos(e); drag = { x: p[0], y: p[1], far: 0 }; spin = false; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", function (e) {
      if (!S) return; var p = pos(e);
      if (drag) { var dx = p[0] - drag.x, dy = p[1] - drag.y; drag.far += Math.hypot(dx, dy); drag.x = p[0]; drag.y = p[1]; if (drag.far > 4) { R = mul(mul(rx(e.pointerType === "touch" ? 0 : -dy * .008), ry(dx * .008)), R); tip.hidden = true; } ask(); return; }
      var k = at(p[0], p[1], 20); if (k !== hov) { hov = k; if (k < 0) tip.hidden = true; cv.style.cursor = k >= 0 && k !== lig.id ? "pointer" : ""; ask(); }
      if (k >= 0) { tip.hidden = false; tip.textContent = nice(S.residues[k]) + (k === lig.id ? "" : S.sel.has(k) ? ", take it out" : ", put it in QM"); tip.style.transform = "translate(" + Math.min(W - tip.offsetWidth - 8, p[0] + 16) + "px," + Math.max(8, p[1] - 40) + "px)"; }
    });
    cv.addEventListener("pointerup", function (e) { if (drag && drag.far < 6 && S) { var p = pos(e), k = at(p[0], p[1], e.pointerType === "touch" ? 30 : 20); if (k >= 0) toggle(k); } drag = null; });
    cv.addEventListener("pointercancel", function () { drag = null; }); cv.addEventListener("pointerleave", function () { hov = -1; tip.hidden = true; ask(); });
    cv.addEventListener("keydown", function (e) { var d = { ArrowLeft: ry(-.12), ArrowRight: ry(.12), ArrowUp: rx(.12), ArrowDown: rx(-.12) }[e.key]; if (d) { e.preventDefault(); spin = false; R = mul(d, R); ask(); } });
    $("mol-near").addEventListener("click", function () { if (!S) return; var n = 0; near.forEach(function (k) { if (n < 2 && !S.sel.has(k) && S.residues[k].resn !== "GLY") { S.mode(k, "side"); n++; } }); S.update(); words(); ask(); });
    $("mol-reset").addEventListener("click", function () { if (S) only(); });
    $("mol-cp2k").addEventListener("click", function () {
      if (!S) return; var d = D.createElement("dialog"), t = S.files("cp2k", O)[0].text; d.className = "lightbox"; d.setAttribute("aria-label", "CP2K input"); d.innerHTML = "<p>The QM/MM part of a CP2K input for this region, as the app writes it. Atoms are numbered in the order of 1HVR.pdb.</p><pre></pre><p></p>";
      d.querySelector("pre").textContent = t; d.querySelector("pre").style.maxHeight = "56vh"; var c = D.createElement("button"), x = D.createElement("button"); c.type = x.type = "button"; c.className = x.className = "btn btn-sm"; c.style.width = x.style.width = "auto"; c.textContent = "Copy"; x.textContent = "Close"; x.style.marginLeft = "8px"; c.onclick = function () { window.copyText(t, c); }; x.onclick = function () { d.close(); };
      d.lastElementChild.append(c, x); d.addEventListener("close", function () { d.remove(); }); d.addEventListener("click", function (e) { if (e.target === d) d.close(); }); D.body.appendChild(d); d.showModal();
    });
    window.SiteTheme.on(function () { setTimeout(function () { colours(); ask(); }, 60); setTimeout(function () { colours(); ask(); }, 800); });
    if (window.ResizeObserver) new ResizeObserver(size).observe(cv);
    watch($("fig-mol"), function () { colours(); size(); say.textContent = "Loading the structure..."; Promise.all([script("qmcore.js"), fetch(ROOT + "data/1HVR.pdb").then(function (r) { if (!r.ok) throw 0; return r.text(); })]).then(function (a) { build(a[1]); ask(); }).catch(function () { say.textContent = "The structure could not be loaded. Reload the page to try again."; }); }, function (v) { vis = v; if (v) ask(); });
  })();

  /* ------------------------------------------------------- paper kit: the electrons of an acylation */
  (function () {
    var svg = $("mech"); if (!svg) return;
    var t = 0, raf = 0, K = 1.85, X = function (x) { return (x - 124) * K + 320; }, Y = function (y) { return (y - 254) * K + 200; }, RED = "#C62828";
    /* [start, end] of every atom, in the units of the scheme editor */
    var A = { a1: [[40, 230]], a2: [[75, 210]], o1: [[110, 230]], h1: [[110, 268], [110, 286]], n1: [[110, 322]], c1: [[178, 210], [147, 210]], o2: [[178, 166], [147, 166]], r1: [[215, 190], [184, 190]], n2: [[215, 232], [184, 232]] };
    var at = function (k, m) { var a = A[k], b = a[1] || a[0]; return [X(a[0][0] + (b[0] - a[0][0]) * m), Y(a[0][1] + (b[1] - a[0][1]) * m)]; };
    el("rect", { width: 640, height: 380, fill: "#fff" }, svg); var g = el("g", { fill: "none", stroke: "#10142a", "stroke-width": 2.2, "stroke-linecap": "round" }, svg), dots = el("g", { fill: "#10142a" }, svg), ar = el("g", { fill: "none", stroke: RED, "stroke-width": 2.4, "stroke-linecap": "round" }, svg), tx = el("g", { fill: "#10142a", "font-family": "IBM Plex Sans, Arial, sans-serif", "font-size": 22, "text-anchor": "middle" }, svg);
    var B = [["a1", "a2"], ["a2", "o1"], ["o1", "h1", "out"], ["h1", "n1", "in"], ["o1", "c1", "in"], ["c1", "o2", "two"], ["c1", "r1"], ["c1", "n2"]].map(function (b) { return { b: b, l: el("line", {}, g), l2: b[2] === "two" ? el("line", {}, g) : null }; });
    var gap = { a1: 0, a2: 0, c1: 0, o1: 15, h1: 14, n1: 15, o2: 15, r1: 14, n2: 16 };
    var L = [["o1", "O"], ["h1", "H"], ["n1", "N"], ["o2", "O"], ["r1", "R", 4], ["n2", "NHR′", 24]].map(function (l) { return { k: l[0], dx: l[2] || 0, e: el("text", {}, tx, l[1]) }; });
    var note = function (x, y, s, a) { return el("text", Object.assign({ x: x, y: y, "font-size": 17, fill: "#5b6280" }, a || {}), tx, s); }; note(X(62), Y(262), "Ser195"); note(X(110) + 40, Y(326), "His57");
    var end = note(X(166), Y(286), "Tetrahedral intermediate", { "text-anchor": "start" }), minus = el("text", { "font-size": 22 }, tx, "−"), plus = el("text", { "font-size": 20 }, tx, "+");
    /* lone pairs: atom, direction in degrees, when it is there */
    var LP = [["o1", -8, "out"], ["o1", -100, ""], ["n1", -90, "out"], ["o2", 180, ""], ["o2", -90, ""], ["o2", 0, "in"]].map(function (p) { return { p: p, a: el("circle", { r: 2.3 }, dots), b: el("circle", { r: 2.3 }, dots) }; });
    /* curved arrows: from, control, to, in the order the electrons go */
    var E = [["n1", 0, -24, -30, -44, "h1", -13, 6], ["o1", 0, 34, 30, 26, "o1", 15, 9], ["o1", 24, -5, 58, -34, "c1", -8, 6], ["c1", 6, -34, 40, -48, "o2", 15, 3]].map(function (e) { return { e: e, p: el("path", {}, ar), h: el("path", { fill: RED, stroke: "none" }, ar) }; });
    var set = function (n, a) { for (var k in a) n.setAttribute(k, typeof a[k] === "number" ? +a[k].toFixed(2) : a[k]); };
    function draw() {
      var m = ease(clamp((t - .54) / .34, 0, 1)), off = 1 - clamp((t - .56) / .2, 0, 1), on = clamp((t - .7) / .18, 0, 1), fin = clamp((t - .88) / .1, 0, 1);
      B.forEach(function (o) {
        var a = at(o.b[0], m), b = at(o.b[1], m), d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d], ga = gap[o.b[0]], gb = gap[o.b[1]], s = o.b[2] === "out" ? off : o.b[2] === "in" ? on : 1;
        var pa = [a[0] + u[0] * ga, a[1] + u[1] * ga], pb = [b[0] - u[0] * gb, b[1] - u[1] * gb], n = o.l2 ? [-u[1] * 3.4 * off, u[0] * 3.4 * off] : [0, 0];
        set(o.l, { x1: pa[0] + n[0], y1: pa[1] + n[1], x2: pb[0] + n[0], y2: pb[1] + n[1], opacity: s, "stroke-dasharray": s > 0 && s < 1 ? "5 5" : "none" }); if (o.l2) set(o.l2, { x1: pa[0] - n[0], y1: pa[1] - n[1], x2: pb[0] - n[0], y2: pb[1] - n[1], opacity: off });
      });
      L.forEach(function (l) { var p = at(l.k, m); set(l.e, { x: p[0] + l.dx, y: p[1] + 7.5 }); });
      LP.forEach(function (l) { var p = at(l.p[0], m), r = l.p[1] * Math.PI / 180, x = p[0] + Math.cos(r) * 19, y = p[1] + Math.sin(r) * 19, n = [-Math.sin(r) * 4.4, Math.cos(r) * 4.4], o = l.p[2] === "out" ? off : l.p[2] === "in" ? on : 1; set(l.a, { cx: x + n[0], cy: y + n[1], opacity: o }); set(l.b, { cx: x - n[0], cy: y - n[1], opacity: o }); });
      E.forEach(function (o, i) {
        var k = clamp((t - .03 - i * .125) / .11, 0, 1), e = o.e, a = at(e[0], 0), b = at(e[5], 0), P0 = [a[0] + e[1], a[1] + e[2]], P1 = [a[0] + e[3], a[1] + e[4]], P2 = [b[0] + e[6], b[1] + e[7]];
        if (i === 1) { P0 = [a[0] + 3, a[1] + 34]; P1 = [a[0] + 34, a[1] + 34]; } var Q = [P0[0] + (P1[0] - P0[0]) * k, P0[1] + (P1[1] - P0[1]) * k], q = function (z) { return [(1 - z) * (1 - z) * P0[0] + 2 * z * (1 - z) * P1[0] + z * z * P2[0], (1 - z) * (1 - z) * P0[1] + 2 * z * (1 - z) * P1[1] + z * z * P2[1]]; }, T = q(k), op = k > 0 ? 1 - clamp((t - .54) / .1, 0, 1) : 0;
        var dx = T[0] - Q[0], dy = T[1] - Q[1], n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n; set(o.p, { d: "M" + P0[0].toFixed(1) + " " + P0[1].toFixed(1) + "Q" + Q[0].toFixed(1) + " " + Q[1].toFixed(1) + " " + (T[0] - dx * 6).toFixed(1) + " " + (T[1] - dy * 6).toFixed(1), opacity: op });
        set(o.h, { d: "M" + T[0].toFixed(1) + " " + T[1].toFixed(1) + "l" + (-dx * 11 - dy * 4.6).toFixed(1) + " " + (-dy * 11 + dx * 4.6).toFixed(1) + "l" + (dx * 2.6 + dy * 4.6).toFixed(1) + " " + (dy * 2.6 - dx * 4.6).toFixed(1) + "l" + (-dx * 2.6 + dy * 4.6).toFixed(1) + " " + (-dy * 2.6 - dx * 4.6).toFixed(1) + "Z", opacity: k > .35 ? op : 0 });
      });
      var o = at("o2", m), n = at("n1", m); set(minus, { x: o[0] + 23, y: o[1] - 10, opacity: on }); set(plus, { x: n[0] + 19, y: n[1] - 8, opacity: on }); set(end, { opacity: fin });
      $("mech-t").value = Math.round(t * 1000); $("mech-t").setAttribute("aria-valuetext", t < .04 ? "Reactants" : t < .54 ? "Electrons moving" : t < .9 ? "Bonds changing" : "Tetrahedral intermediate");
    }
    function stop() { cancelAnimationFrame(raf); raf = 0; $("mech-play").textContent = "Play"; }
    function play() { if (t >= 1) t = 0; var last = performance.now(); $("mech-play").textContent = "Pause"; (function step(n) { t = Math.min(1, t + Math.min(60, n - last) / 7000); last = n; draw(); if (t < 1) raf = requestAnimationFrame(step); else stop(); })(last); }
    $("mech-play").addEventListener("click", function () { if (raf) stop(); else play(); });
    $("mech-t").addEventListener("input", function (e) { stop(); t = e.target.value / 1000; draw(); });
    $("mech-save").addEventListener("click", function () { var c = svg.cloneNode(true); c.setAttribute("xmlns", NS); c.setAttribute("width", 640); c.setAttribute("height", 380); var a = D.createElement("a"); a.href = URL.createObjectURL(new Blob([c.outerHTML], { type: "image/svg+xml" })); a.download = "serine-attack.svg"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); });
    if (still) t = .5; draw(); if (!still) watch(svg, play, function (v) { if (!v && raf) stop(); });
  })();

  /* ------------------------------------------------------- privacy: who is asked what */
  (function () {
    var net = $("net"); if (!net) return; var svg = $("net-svg"), nodes = $("net-nodes"), say = $("net-say"), off = $("offline"), sel = null;
    var N = [["Crossref", 128, 62, "Receives the DOI or the title words that you type, and answers with the reference."], ["OpenAlex", 92, 206, "Receives the topics you follow, your author name for the citations page, and your own free key. It answers with papers, citation counts and journal figures."], ["PubChem", 128, 350, "Receives a compound's name or CAS number, and answers with its formula, molar mass and structure."],
      ["RCSB PDB", 772, 62, "Receives an entry code, search words or a sequence, and answers with structures."], ["UniProt", 808, 206, "Receives an accession or search words, and answers with protein sequences."], ["AlphaFold DB", 772, 350, "Receives a UniProt accession, and answers with the predicted model."], ["Your private GitHub repository", 450, 392, "Receives your backups, and your work as files if you ask for that, but only once you connect it. The repository is yours, and SciAscent stops sending if it is ever made public."]];
    var you = D.createElement("div"); you.className = "you"; you.appendChild(D.querySelector(".brand .mark").cloneNode(true)); you.querySelector(".climb").style.setProperty("--left", 0); nodes.appendChild(you); you.style.left = "50%"; you.style.top = "44%";
    N.forEach(function (n) {
      var gh = n[1] === 450, x0 = 450, y0 = 190, d = gh ? "M450 262V368" : "M" + x0 + " " + y0 + "C" + (x0 + (n[1] - x0) * .5) + " " + y0 + " " + (x0 + (n[1] - x0) * .55) + " " + n[2] + " " + n[1] + " " + n[2];
      n.wire = el("path", { class: "wire" + (gh ? " own" : ""), d: d }, svg); n.b = D.createElement("button"); n.b.type = "button"; n.b.textContent = n[0]; if (gh) n.b.className = "gh"; n.b.style.left = n[1] / 9 + "%"; n.b.style.top = n[2] / 4.2 + "%"; n.b.setAttribute("aria-pressed", "false"); nodes.appendChild(n.b); n.b.addEventListener("click", function () { pick(n); });
    });
    var dot = el("circle", { class: "pulse", r: 5, opacity: 0 }, svg), run = 0;
    function pick(n) {
      sel = n; N.forEach(function (k) { k.b.setAttribute("aria-pressed", String(k === n)); k.wire.classList.toggle("on", k === n && !(off.checked && k.b.className !== "gh")); });
      if (!n) { say.textContent = off.checked ? "Offline mode is on: every lookup is stopped, and everything you stored keeps working." : "Right now nothing is being sent, because nothing was looked up."; return; }
      if (off.checked && n.b.className !== "gh") { say.innerHTML = "<b>" + n[0] + "</b> receives nothing. Offline mode stops every lookup, and everything you stored keeps working."; return; }
      say.innerHTML = "<b>" + n[0] + "</b> " + n[3].charAt(0).toLowerCase() + n[3].slice(1); if (still) return;
      var me = ++run, len = n.wire.getTotalLength(), t0 = performance.now(); (function step(q) { if (me !== run) return; var t = (q - t0) / 1500; if (t >= 1) { dot.setAttribute("opacity", 0); return; } var k = t < .5 ? ease(t * 2) : 1 - ease(t * 2 - 1), p = n.wire.getPointAtLength(k * len); dot.setAttribute("cx", p.x); dot.setAttribute("cy", p.y); dot.setAttribute("opacity", 1); requestAnimationFrame(step); })(t0);
    }
    off.addEventListener("change", function () { net.classList.toggle("off", off.checked); run++; dot.setAttribute("opacity", 0); pick(sel); }); pick(null);
  })();
})();
