/* SciAscent: the project map, a network of projects and everything that belongs to them.

   It knows nothing about the apps. Main hands it nodes and links (mapData() there builds
   them from whatever is stored), so any set of projects, and any app added later, is drawn the same way.

     const map = ProjectMap(box, { label, color, icon, panel, state, save });
     map.set({ nodes, edges });      again whenever the data change: known nodes keep their place
     map.stop();                     when the box leaves the page

   node  {id, type: "project" | "item" | "shared", kind, title, sub, t, born, free}     born: when it came to be, in ms (0 if unknown)
   edge  {a, b, k: "in" | "direct" | "shared" | "tie", label, via}        "in" ties an item to a project, "tie" a shared node
         to a project directly; label "what a is|what b is"; via says how it came about, and is handed on to panel()
   opt   label(kind) name in the legend; color(kind) a CSS variable; icon(kind) an <svg> string;
         panel(node, linked, only, back) HTML for the selected node; state() / save(patch) what the person switched off;
         words what the hubs are called, if not projects; count: hubs are discs with the number of what is in them; past false: no walk through time
         drop(node, project, done) a node was let go on a project it is not tied to: ask, then done(true or false)

   Two layers of motion. The layout (x, y) is a small force simulation: springs along links, every pair
   pushing apart; it cools down and stops. On top of it each node has an offset (ox, oy) on a spring of its
   own, and eased values for presence (p), brightness (o), size (g) and name (l). Focusing on a node never
   disturbs the layout: arrange() only gives its neighbours a place on rings around it, the rest make room,
   and letting go sends everyone home. The walk through time (clock) works the same way: what is not born yet
   waits, unseen, inside its project, and the layout stays as it is. Carrying a node to a project (carry) steps out
   of a focus first, so that every project is in reach, and goes back to it if nothing comes of it. When nothing moves nothing is drawn, so a still map costs nothing.
   It is all on one canvas; nothing is loaded from outside. */
(function () {
  "use strict";
  const MAX = 420, TAU = Math.PI * 2, DPI = 600, CM = 17;
  /* the ascent line on a project's mountain, in units of its radius (src/lib/logo.json, put in by build.py) */
  const ROUTE = new Path2D(/*__HUB_ROUTE__*/"");
  const still = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clip = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trim() + "…" : t; };
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

  /* PNG with its resolution written in, so page-layout and Office programs place it at the right size */
  function withDPI(buf, dpi) {
    const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; };
    const src = new Uint8Array(buf), ch = new Uint8Array(21), v = new DataView(ch.buffer), ppm = Math.round(dpi / .0254);
    v.setUint32(0, 9); ch.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); ch[16] = 1; v.setUint32(17, crc(ch.subarray(4, 17)));
    const out = new Uint8Array(src.length + 21); out.set(src.subarray(0, 33)); out.set(ch, 33); out.set(src.subarray(33), 54); return out;
  }

  /* the smoothest way from one view to another: out, across and in again (van Wijk and Nuij, 2003).
     A view is [centre x, centre y, width], all in map units; returns the path, with its length in .S */
  function flight(a, b) {
    const R = 1.25, dx = b[0] - a[0], dy = b[1] - a[1], d2 = dx * dx + dy * dy; let f;
    if (d2 < 1e-4) { const S = Math.log(b[2] / a[2]) / R; f = t => [a[0] + dx * t, a[1] + dy * t, a[2] * Math.exp(R * t * S)]; f.S = Math.abs(S); return f; }
    const d = Math.sqrt(d2), q = R * R, b0 = (b[2] * b[2] - a[2] * a[2] + q * q * d2) / (2 * a[2] * q * d), b1 = (b[2] * b[2] - a[2] * a[2] - q * q * d2) / (2 * b[2] * q * d),
      r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (r1 - r0) / R, c = Math.cosh(r0), s = Math.sinh(r0);
    f = t => { const u = a[2] / (q * d) * (c * Math.tanh(R * t * S + r0) - s); return [a[0] + u * dx, a[1] + u * dy, a[2] * c / Math.cosh(R * t * S + r0)]; };
    f.S = Math.abs(S); return f;
  }

  window.ProjectMap = function (box, opt) {
    const say1 = Object.assign({ one: "project", many: "projects", All: "All projects", none: "No project", drop: "Drop it on a project" }, opt.words);
    box.innerHTML = '<div class="pm-stage"><canvas tabindex="0" role="application"></canvas>'
      + '<div class="pm-only" hidden></div><div class="pm-say" role="status" hidden></div>'
      + '<div class="pm-tools">' + (opt.past === false ? "" : '<button type="button" class="ibtn" data-pm="time" aria-label="Through time" title="Through time"><i class="i i-clock"></i></button>') + '<button type="button" class="ibtn" data-pm="fit" aria-label="Show the whole map" title="Show the whole map"><i class="i i-target"></i></button>'
      + '<button type="button" class="ibtn" data-pm="menu" aria-label="Map options" title="Map options" aria-haspopup="dialog"><i class="i i-more"></i></button></div>'
      + '<div class="pm-panel" role="status" hidden></div>'
      + '<div class="pm-time" role="group" aria-label="Through time" hidden><div class="pm-when"><b></b><small></small></div><div class="pm-run"><button type="button" class="ibtn" data-pm="play" aria-label="Play"><i class="i i-play"></i></button>'
      + '<div class="pm-track"><svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path/></svg><svg class="lit" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path/></svg><input type="range" min="0" max="1000" step="1" aria-label="Date"></div><button type="button" class="ibtn" data-pm="now" aria-label="Back to today" title="Back to today"><i class="i i-x"></i></button></div></div>'
      + '<dialog class="pm-back" data-plain aria-hidden="true"></dialog></div><div class="pm-leg" role="group" aria-label="What the map shows"></div>';
    const $ = s => box.querySelector(s), stage = $(".pm-stage"), cv = $("canvas"), cx = cv.getContext("2d"), panel = $(".pm-panel"), leg = $(".pm-leg"), onlyBox = $(".pm-only"), say = $(".pm-say"), backer = $(".pm-back"), bar = $(".pm-time"), slide = $(".pm-track input");
    let DATA = { nodes: [], edges: [] }, N = [], L = [], byId = new Map(), near = new Map(), cut = 0;
    let gone = new Map(), lost = [];                  // nodes and links on their way out
    const place = new Map(), links = new Map();       // where each node was, so nothing is reshuffled; every link by its ends
    let w = 0, h = 0, dpr = 1, alpha = 0, raf = 0, sel = null, hov = null, only = "", follow = true, live = false;
    let focus = null, trail = [], home = null, trip = null, aim = null, fling = null, rings = [], clock = null, carry = null, pend = null;
    const cam = { x: 0, y: 0, k: 1 };
    let col = {}, font = "sans-serif", ico = new Map(); const glow = new Map();
    const other = (e, n) => e.a === n ? e.b : e.a;

    /* ---------------------------------------------------------------- colours and icons from the theme */
    function theme() {
      const cs = getComputedStyle(box), v = (n, fb) => cs.getPropertyValue(n).trim() || fb;
      col = { ink: v("--t-ink", v("--ink", "#fff")), muted: v("--t-muted", v("--muted", "#999")), neon: document.documentElement.getAttribute("data-look") === "neon", bg: v("--t-bg", "#000"), raised: v("--t-raised", "#16181f"), accent: v("--t-accent", "#5bf"), a2: v("--t-violet", "#a5f"), get: k => v(opt.color(k) || "--muted", v("--muted", "#999")) };
      font = cs.fontFamily || "sans-serif"; ico = new Map();
    }
    const colour = new Map();
    const kc = k => { if (!colour.has(k)) colour.set(k, col.get(k)); return colour.get(k); };
    function iconOf(kind) {
      if (ico.has(kind)) return ico.get(kind);
      const im = new Image(), svg = opt.icon(kind); ico.set(kind, im);
      if (svg) {
        im.onload = () => {                             /* worked out once, in a few sizes, instead of for every node and frame */
          im.flat = [16, 22, 30, 42, 58, 80].map(q => { const c = document.createElement("canvas"); c.width = c.height = q; c.getContext("2d").drawImage(im, 0, 0, q, q); return c; }); run();
        };
        im.src = "data:image/svg+xml," + encodeURIComponent(svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" fill="none" stroke="' + col.bg + '" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"'));
      }
      return im;
    }

    /* ---------------------------------------------------------------- what is shown */
    function build() {
      const st = opt.state(), off = new Set(st.off || []), all = new Map(DATA.nodes.map(n => [n.id, n]));
      const E = DATA.edges.filter(e => all.has(e.a) && all.has(e.b)), of = new Map(DATA.nodes.map(n => [n.id, []]));
      E.forEach(e => { of.get(e.a).push(e); of.get(e.b).push(e); });
      const far = (e, id) => e.a === id ? e.b : e.a;
      const inProj = id => of.get(id).filter(e => e.k === "in").map(e => far(e, id));
      if (only && !all.has(only)) only = "";
      let items = DATA.nodes.filter(n => n.type === "item"), projs = DATA.nodes.filter(n => n.type === "project");
      const own = new Set(items.filter(n => only ? inProj(n.id).includes(only) : inProj(n.id).length).map(n => n.id));
      const tied = new Set(items.filter(n => !own.has(n.id) && of.get(n.id).some(e => e.k === "direct" && own.has(far(e, n.id)))).map(n => n.id));
      const loose = items.filter(n => !n.free && !inProj(n.id).length && !tied.has(n.id)).length;      /* free: shown whether it has a project or not */
      items = items.filter(n => own.has(n.id) || tied.has(n.id) || (!only && (st.loose || n.free)));
      const count = new Map(); items.forEach(n => count.set(n.kind, (count.get(n.kind) || 0) + 1));
      items = items.filter(n => !off.has(n.kind)).sort((a, b) => (b.t || 0) - (a.t || 0));
      cut = Math.max(0, items.length - MAX); items = items.slice(0, MAX);
      if (only) projs = projs.filter(n => n.id === only);
      const on = new Set([...projs, ...items].map(n => n.id));
      /* people, clusters and tags earn a place when they tie projects together (or, in one project, two things) */
      const joins = DATA.nodes.filter(n => {
        if (n.type !== "shared") return false;
        const m = of.get(n.id).map(e => far(e, n.id)).filter(i => on.has(i)), T = m.filter(i => all.get(i).type === "project"), I = m.filter(i => all.get(i).type !== "project");
        if (n.kind === "own") return T.length > 0;      /* made by hand: there as long as one project has it */
        return only ? I.length > 1 || T.length > 0 : new Set(T.concat(I.flatMap(i => inProj(i)))).size > 1;
      });
      if (!off.has("shared")) joins.forEach(n => on.add(n.id));
      const old = byId, tie = near; byId = new Map(); near = new Map();
      N = DATA.nodes.filter(n => on.has(n.id)).map(n => {
        const m = old.get(n.id) || gone.get(n.id) || Object.assign({ vx: 0, vy: 0, ox: 0, oy: 0, ux: 0, uy: 0, p: 0, o: 1, g: 1, l: 0, wait: 0, isNew: true }, place.get(n.id));
        gone.delete(n.id); m.gone = false; Object.assign(m, n); byId.set(n.id, m); near.set(n.id, []); return m;
      });
      old.forEach((m, id) => {                        /* what leaves shrinks back into the project it belonged to */
        if (byId.has(id)) return;
        const e = (tie.get(id) || []).find(z => z.k === "in"); m.gone = true; m.into = m.type === "project" || !e ? null : other(e, m); gone.set(id, m); place.set(id, { x: m.x, y: m.y });
      });
      const was = new Set(L);
      L = E.filter(e => on.has(e.a) && on.has(e.b)).map(e => {
        const k = e.a + "\n" + e.b, l = links.get(k) || { p: 0, o: 0, t: 0, from: null, bow: (hash(k) - .5) * .34 }; links.set(k, l);
        return Object.assign(l, { a: byId.get(e.a), b: byId.get(e.b), k: e.k, label: e.label || "", via: e.via || "", gone: false });
      });
      let fresh = 0; L.forEach(e => { near.get(e.a.id).push(e); near.get(e.b.id).push(e); if (!was.delete(e)) fresh++; });
      fresh += was.size; was.forEach(e => { e.gone = true; lost.push(e); }); lost = lost.filter(e => e.gone);
      let P = 0; const known = N.filter(n => n.x != null), edge = known.length ? bounds(known) : null;
      N.forEach(n => {
        n.deg = near.get(n.id).length;
        n.r = n.type === "project" ? clamp(20 + 2.4 * Math.sqrt(n.deg), 23, 40) : n.type === "shared" ? (n.kind === "own" || near.get(n.id).some(e => e.k === "tie") ? 7 : 5) : clamp(10 + 1.2 * Math.sqrt(near.get(n.id).filter(e => e.k === "direct").length * 3), 10, 15);
        n.q = n.type === "project" ? 5 : 1;
        n.name = n.type === "project" ? Math.min(26, n.title.length) * 3.7 + 6 : 0;      /* half the width of a project's name on screen, kept clear of other nodes */
        if (n.type === "project" && n.x == null) {      /* the first ones on a spiral; a later one at the edge of the map there is */
          const a = P * 2.39996, d = 150 * Math.sqrt(P); fresh++;
          if (edge) { n.x = edge.x + edge.w / 2 + Math.cos(a) * (edge.w / 2 + 60); n.y = edge.y + edge.h / 2 + Math.sin(a) * (edge.h / 2 + 60); } else { n.x = Math.cos(a) * d; n.y = Math.sin(a) * d; }
        }
        if (n.type === "project") P++;
      });
      N.forEach(n => {                                /* newcomers start beside something they belong to */
        if (n.x != null) return; fresh++;
        const e = near.get(n.id).find(z => (z.a === n ? z.b : z.a).x != null), o = e ? (e.a === n ? e.b : e.a) : { x: 0, y: 0, r: 260 };
        const a = hash(n.id) * TAU, d = o.r + 40 + 50 * hash(n.id + "d"); n.x = o.x + Math.cos(a) * d; n.y = o.y + Math.sin(a) * d;
      });
      arrive();
      trail = trail.filter(id => byId.has(id)); if (hov && !byId.has(hov.id)) hov = null;
      if (sel && !byId.has(sel.id)) select(null);
      legend(count, joins.length, loose, off, st);
      if (clock) datesOf();
      const pn = projs.length;
      cv.setAttribute("aria-label", "Map of " + pn + " " + (pn === 1 ? say1.one : say1.many) + " and " + items.length + " things that belong to them. Arrow keys go from one to the next, Enter opens it, plus and minus zoom. The same content is listed on each project's page.");
      return fresh;
    }
    function legend(count, joins, loose, off, st) {
      const b = (k, name, n, on, dot) => '<button type="button" class="pm-k" data-kind="' + k + '" aria-pressed="' + on + '"><i class="pm-dot' + (dot ? " " + dot : "") + '" style="--c:var(' + (opt.color(k) || "--muted") + ')"></i>' + opt.esc(name) + (n ? "<small>" + n + "</small>" : "") + "</button>";
      leg.innerHTML = [...count.entries()].sort((a, c) => c[1] - a[1]).map(([k, n]) => b(k, opt.label(k), n, !off.has(k))).join("")
        + (joins ? b("shared", "In common", joins, !off.has("shared"), "ring") : "")
        + (loose && !only ? b("loose", say1.none, loose, !!st.loose, "hollow") : "")
        + (cut ? "<span>The " + MAX + " most recent of " + (MAX + cut) + "</span>" : "");
      const o = only && byId.get(only);
      onlyBox.hidden = !o; onlyBox.innerHTML = o ? '<button type="button" data-pm="all"><i class="i i-left"></i>' + say1.All + '</button>' : "";
    }

    /* ---------------------------------------------------------------- through time */
    const DAY = 864e5;
    /* the day each node appears: an item when it was born, a project with its first item, a shared one when it first joins two */
    function datesOf() {
      const now = Date.now(), end = now + DAY / 2, items = N.filter(n => n.type === "item"), known = items.map(n => n.born).filter(t => t > 0 && t <= end);
      const a = known.length ? Math.min(...known) : now - 30 * DAY; let b = Math.max(now, a + DAY);
      items.forEach(n => { const e = near.get(n.id).find(z => z.k === "in"); n.hub = e ? other(e, n) : null; n.at = n.born > 0 ? Math.min(n.born, b) : 0; });
      N.forEach(n => {
        if (n.type === "project") { const T = near.get(n.id).filter(e => e.k === "in").map(e => other(e, n).at).filter(t => t > 0); n.at = T.length ? Math.min(...T) : a; n.hub = null; }
      });
      items.forEach(n => { if (!n.at) n.at = n.hub ? n.hub.at : a; });
      N.forEach(n => { if (n.type === "shared" && n.born > 0) { n.at = Math.min(n.born, b); n.hub = null; } else if (n.type === "shared") { const T = near.get(n.id).map(e => other(e, n).at).sort((x, y) => x - y); n.at = T[1] || T[0] || a; n.hub = null; } });
      /* playing time: a quarter by the calendar, the rest by how much happens, so quiet months pass quickly and busy weeks can be seen */
      const E = N.map(n => n.at).sort((x, y) => x - y), K = [[a, 0]], g = (t, i) => .25 * (t - a) / (b - a) + .75 * i / E.length;
      E.forEach((t, i) => { const v = g(t, i + 1), l = K[K.length - 1]; if (t > l[0]) K.push([t, v]); else l[1] = Math.max(l[1], l[0] === a ? l[1] : v); }); K.push([b, 1]);
      const keep = clock.t; Object.assign(clock, { a, b, K, n: E.length, dur: clamp(5000 + E.length * 60, 7000, 18000) }); clock.t = keep == null ? b : clamp(keep, a, b);
      /* the ridge under the slider: how much was added when */
      const B = new Array(50).fill(0); items.forEach(n => { B[clamp(Math.floor((n.at - a) / (b - a) * 50), 0, 49)]++; });
      const S = B.map((v, i) => .5 * v + .25 * (B[i - 1] || 0) + .25 * (B[i + 1] || 0)), top = Math.max(...S, 1), d = "M0 24L0 " + (22 - 20 * Math.sqrt(S[0] / top)).toFixed(1) + S.map((v, i) => "L" + (i * 2 + 1) + " " + (22 - 20 * Math.sqrt(v / top)).toFixed(1)).join("") + "L100 " + (22 - 20 * Math.sqrt(S[49] / top)).toFixed(1) + "L100 24Z";
      bar.querySelectorAll("path").forEach(p => p.setAttribute("d", d)); tellTime(true);
    }
    const place01 = (K, v, i, o) => { let l = 0, h = K.length - 1; while (h - l > 1) { const m = (l + h) >> 1; if (K[m][i] <= v) l = m; else h = m; } const p = K[l], q = K[h], w = q[i] - p[i]; return w > 0 ? p[o] + (q[o] - p[o]) * clamp((v - p[i]) / w, 0, 1) : q[o]; };
    function tellTime(force) {
      const c = clock, long = c.b - c.a > 420 * DAY, s = new Date(c.t).toLocaleDateString("en-GB", long ? { month: "long", year: "numeric" } : { day: "numeric", month: "short", year: "numeric" });
      let n = 0, p = 0; N.forEach(m => { if (m.at <= c.t) { if (m.type === "item") n++; else if (m.type === "project") p++; } }); const k = s + n + "." + p + c.playing;
      const v = Math.round((c.t - c.a) / (c.b - c.a) * 1000); if (+slide.value !== v) slide.value = v; bar.style.setProperty("--u", v / 10 + "%");
      if (k === c.said && !force) return; c.said = k; bar.querySelector("b").textContent = s; bar.querySelector("small").textContent = n + (n === 1 ? " thing" : " things") + (p ? " in " + p + " " + (p === 1 ? say1.one : say1.many) : ""); slide.setAttribute("aria-valuetext", s);
      const b = bar.querySelector('[data-pm="play"]'), end = c.t >= c.b; b.setAttribute("aria-label", c.playing ? "Pause" : end ? "Play from the start" : "Play"); b.firstChild.className = "i i-" + (c.playing ? "pause" : end ? "refresh" : "play");
    }
    /* on: walk from the first day to today; off: everything again */
    function time(on) {
      if (!!clock === !!on) return; if (sel) select(null); home = null;
      if (on) { clock = { t: null, u: 1, playing: false, wait: 0 }; datesOf(); bar.hidden = false; bar.classList.remove("out"); if (!still()) play(true); }
      else { clock = null; bar.classList.add("out"); setTimeout(() => { if (!clock) bar.hidden = true; }, 200); }
      mark(); fly(); run();
    }
    function play(on) {
      const c = clock; if (!c) return; if (on && sel) select(null); c.playing = on;
      if (on) { c.u = c.t >= c.b ? 0 : place01(c.K, c.t, 0, 1); if (!c.u) { c.t = c.a - 1; c.wait = 650; if (still()) { c.t = c.b; c.playing = false; } } } tellTime(true); run();
    }
    function moveTime(dt) {
      const c = clock;
      if (c && c.playing) {
        live = true;
        if (c.wait > 0) c.wait -= dt; else { c.u = Math.min(1, c.u + dt / c.dur); c.t = Math.max(c.a - 1, place01(c.K, c.u, 1, 0)); if (c.u >= 1) { c.t = c.b; c.playing = false; } }
        tellTime();
      }
      for (const n of N) { const h = !!c && n.at > c.t; if (n.hid && !h && c && c.playing && (n.type === "project" || N.length < 160)) rings.push({ n, t: -60 }); n.hid = h; }
    }
    /* the back button has something to undo */
    const mark = () => { backer.open = !!(sel || only || clock); };

    /* newcomers grow out of the project they belong to: mountains first, then what surrounds them, one after another */
    function arrive() {
      const A = N.filter(n => n.isNew); if (!A.length) return;
      const all = A.length === N.length, hubs = A.filter(n => n.type === "project"), rest = A.filter(n => n.type !== "project"), lag = Math.min(16, 520 / (rest.length || 1));
      hubs.forEach((n, i) => { n.wait = Math.min(i * 70, 560); });
      rest.forEach((n, i) => {
        const e = near.get(n.id).find(z => z.k === "in") || near.get(n.id)[0], o = e && other(e, n);
        if (o) { n.ox = o.x + o.ox - n.x; n.oy = o.y + o.oy - n.y; }
        n.wait = (o && o.isNew ? o.wait + 160 : 0) + i * lag;
      });
      A.forEach(n => { n.isNew = false; if (!all) rings.push({ n, t: -n.wait - 120 }); });
    }

    /* ---------------------------------------------------------------- layout */
    function tick() {
      alpha *= .977; const z = 1 / clamp(cam.k, .5, 1.3);              /* names keep their size on screen, so on a small map they take more room */
      const n = N.length, ar = clamp(h / w, .4, 2.5), ax = Math.max(1, ar * ar), ay = Math.max(1, 1 / (ar * ar));
      for (let i = 0; i < n; i++) {
        const a = N[i];
        for (let j = i + 1; j < n; j++) {
          const b = N[j]; let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
          if (d2 > 360000 || (carry && ((a.held && b.q > 1) || (b.held && a.q > 1)))) continue;      /* what is being carried does not push the projects away */
          if (d2 < 1) { dx = hash(a.id) - .5; dy = hash(b.id) - .5; d2 = 1; }
          const f = 170 * alpha / Math.max(d2, 60);
          a.vx -= dx * f * b.q; a.vy -= dy * f * b.q; b.vx += dx * f * a.q; b.vy += dy * f * a.q;
          const gap = a.r + b.r + (a.q > 1 && b.q > 1 ? 60 : a.q > 1 || b.q > 1 ? 14 : 6);
          const u = a.name ? a : b.name ? b : null;
          if (u) {
            const o = u === a ? b : a, s = o.x < u.x ? -1 : 1, over = u.name * z + o.r - Math.abs(o.x - u.x), top = u.y + u.r - 2, low = u.y + u.r + 23 * z + o.r;
            if (over > 0 && o.y + o.r > top && o.y < low && !(a.name && b.name)) { if (low - o.y < over + 8) { o.vy += (low - o.y) * .3; } else o.vx += s * over * .3; }
          }
          if (d2 < gap * gap) { const d = Math.sqrt(d2), p = (gap - d) / d * .22; a.vx -= dx * p; a.vy -= dy * p; b.vx += dx * p; b.vy += dy * p; }
        }
      }
      for (const e of L) {
        const a = e.a, b = e.b, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        const hub = a.type === "project" ? a : b.type === "project" ? b : null;
        const len = e.k === "in" ? hub.r + 38 + 7 * Math.sqrt(hub.deg) : e.k === "direct" ? 50 : e.k === "tie" ? hub.r + 70 : 100, s = e.k === "in" ? .32 : e.k === "direct" ? .12 : e.k === "tie" ? .16 : .035;
        const f = (d - len) / d * s * alpha, wa = b.deg / (a.deg + b.deg);
        a.vx += dx * f * 2 * wa; a.vy += dy * f * 2 * wa; b.vx -= dx * f * 2 * (1 - wa); b.vy -= dy * f * 2 * (1 - wa);
      }
      for (const a of N) {
        a.vx -= a.x * .032 * ax * alpha; a.vy -= a.y * .032 * ay * alpha;
        a.vx *= .62; a.vy *= .62;
        if (a.held === 1 || (carry && carry.to.length && a.type === "project")) { a.vx = a.vy = 0; continue; }      /* and the projects stand still while one of them is being aimed at */
        a.x += clamp(a.vx, -40, 40); a.y += clamp(a.vy, -40, 40);
      }
    }
    function settle(ms, to) { const t = performance.now(); while (alpha > to && performance.now() - t < ms) tick(); }

    /* ---------------------------------------------------------------- focus */
    /* the part of the stage the panel leaves free */
    function room() {
      if (!sel) return { x: 0, y: 14, w, h: h - 28 };
      const pw = panel.offsetWidth, ph = panel.offsetHeight;
      return w > pw + 290 ? { x: pw + 16, y: 14, w: w - pw - 28, h: h - 28 } : { x: 0, y: 14, w, h: Math.max(h - ph - 30, h * .4) };
    }
    /* What the selected node is tied to gets a place around it: on one ring if there are few, on several if there are
       many, in groups by app. Worked out in pixels of the free part of the stage, kept in map units (rel). */
    function arrange() {
      N.forEach(n => { n.rel = null; n.turns = 0; }); focus = null; if (!sel) return;
      const F = room(), M = [], seen = new Set([sel]); near.get(sel.id).forEach(e => { const n = other(e, sel); if (!seen.has(n) && !n.hid) { seen.add(n); M.push(n); } });
      const n = M.length, few = n <= 10, big = M.reduce((m, x) => Math.max(m, x.r), 10);
      let rx = Math.max(F.w / 2 - (few ? 62 : 24), 60), ry = Math.max(F.h / 2 - (few ? 44 : 34), 52); rx = Math.min(rx, ry * 1.6, 330); ry = Math.min(ry, rx * 1.3, 260);
      const step = few ? 0 : Math.sqrt(Math.PI * rx * ry / (n * 1.3)), k = clamp(Math.min(few ? 1.3 : step / 27, Math.min(rx, ry) / (sel.r * 1.1 + big + (few ? 24 : 12))), .4, 1.3);
      const gap = few ? 1 : 27 * k + 2, f0 = few ? 1 : Math.min(.8, (sel.r * 1.15 * k + 12 * k + 20) / Math.min(rx, ry)), round = f => Math.PI * (rx + ry) * f;
      let R = [1];
      if (!few) for (let m = 1; m < 12; m++) { R = m === 1 ? [1] : Array.from({ length: m }, (_, i) => f0 + (1 - f0) * i / (m - 1)); if (R.reduce((s, f) => s + Math.floor(round(f) / gap), 0) >= n || (1 - f0) * Math.min(rx, ry) / m < gap * .9) break; }
      const tot = R.reduce((s, f) => s + f, 0), slots = []; let left = n;
      R.forEach((f, i) => { const c = i === R.length - 1 ? left : Math.min(left, Math.round(n * f / tot)); left -= c; for (let j = 0; j < c; j++) slots.push([(j + (i % 2) / 2) / c, f]); });
      slots.sort((a, b) => a[0] - b[0]);
      const kinds = new Map(); M.forEach(x => kinds.set(x.kind, (kinds.get(x.kind) || 0) + 1));
      const rank = x => x.type === "project" ? 0 : x.type === "shared" ? 2 : 1;
      M.sort((a, b) => rank(a) - rank(b) || kinds.get(b.kind) - kinds.get(a.kind) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || (b.t || 0) - (a.t || 0));
      M.forEach((x, i) => { const a = slots[i][0] * TAU - Math.PI / 2, f = slots[i][1]; x.rel = { x: Math.cos(a) * rx * f / k, y: Math.sin(a) * ry * f / k, i }; });
      sel.rel = { x: 0, y: 0, i: 0 };
      focus = { k, rx: rx / k, ry: ry / k, x: F.x + F.w / 2, y: F.y + F.h / 2, n, few };
    }
    /* where a node wants to be, as an offset from its place in the layout */
    function wish(n) {
      if (n.gone) return n.into ? [n.into.x + n.into.ox - n.x, n.into.y + n.into.oy - n.y] : [0, 0];
      if (pend && n === pend.n) {                     /* waiting for an answer beside the project it was let go on */
        const q = pend.p, d = (q.r * scale(q, cam.k, 1) * 1.2 + n.r * scale(n, cam.k, 1) + 14) / cam.k; return [q.x + q.ox + Math.cos(pend.a) * d - n.x, q.y + q.oy + Math.sin(pend.a) * d - n.y];
      }
      if (n.hid) return n.hub ? [n.hub.x + n.hub.ox - n.x, n.hub.y + n.hub.oy - n.y] : [0, 0];
      if (!focus) return [0, 0];
      if (n.rel) return [sel.x + n.rel.x - n.x, sel.y + n.rel.y - n.y];
      /* the others step aside */
      let dx = n.x - sel.x, dy = n.y - sel.y; const qx = focus.rx + 26, qy = focus.ry + 30, e = Math.hypot(dx / qx, dy / qy);
      if (e >= 2) return [0, 0];
      if (e < .02) { const a = hash(n.id) * TAU; return [Math.cos(a) * qx * 1.3, Math.sin(a) * qy * 1.3]; }
      const f = (1.28 + .36 * e) / e - 1; return [dx * f, dy * f];
    }

    /* ---------------------------------------------------------------- camera */
    function bounds(list) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const z = 1 / clamp(cam.k, .5, 1.3);
      (list || N).forEach(n => { const m = Math.max(n.r + 8, n.name * z); x0 = Math.min(x0, n.x - m); x1 = Math.max(x1, n.x + m); y0 = Math.min(y0, n.y - n.r - 6); y1 = Math.max(y1, n.y + n.r + (n.name ? 24 * z : 10)); });
      return x1 < x0 ? { x: -100, y: -100, w: 200, h: 200 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    function goal() {
      if (focus) return { k: focus.k, x: focus.x - sel.x * focus.k, y: focus.y - sel.y * focus.k };
      const b = bounds(), low = clock ? 108 : 0, k = clamp(Math.min((w - 24) / b.w, (h - 50 - low) / b.h), .12, 1.5);
      return { k, x: w / 2 - (b.x + b.w / 2) * k, y: (h - low + 24) / 2 - (b.y + b.h / 2) * k };
    }
    const view = c => [(w / 2 - c.x) / c.k, (h / 2 - c.y) / c.k, w / c.k];
    function look(v) { cam.k = w / v[2]; cam.x = w / 2 - v[0] * cam.k; cam.y = h / 2 - v[1] * cam.k; }
    /* fly to a fixed view, or to wherever goal() is by then */
    function fly(to) {
      aim = fling = null; follow = !to;
      if (still() || !w) { Object.assign(cam, to || goal()); trip = null; run(); return; }
      const a = view(cam); trip = { a, to, t: 0, d: clamp(flight(a, view(to || goal())).S * 460, 420, 950) }; run();
    }
    /* some of the map always stays in view */
    function keep() {
      const b = bounds(), m = 70, x = clamp(cam.x, m - (b.x + b.w) * cam.k, w - m - b.x * cam.k), y = clamp(cam.y, m - (b.y + b.h) * cam.k, h - m - b.y * cam.k);
      if (fling) { if (x !== cam.x) fling.x = 0; if (y !== cam.y) fling.y = 0; } cam.x = x; cam.y = y;
    }
    function hold() { trip = aim = fling = null; follow = false; }
    function moveCamera(dt) {
      if (trip) {
        trip.t += dt; const t = Math.min(1, trip.t / trip.d), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2, s = .35 * (1 - (1 - t) * (1 - t)) + .65 * e;
        look(flight(trip.a, view(trip.to || goal()))(s)); if (t >= 1) trip = null; live = true;
      } else if (aim) {
        const e = 1 - Math.exp(-dt / 55); let d = 0;
        for (const q of ["k", "x", "y"]) { const z = aim[q] - cam[q]; cam[q] += z * e; d = Math.max(d, Math.abs(z) * (q === "k" ? 200 : 1)); }
        if (d < .3) { Object.assign(cam, aim); aim = null; } live = true;
      } else if (fling) {
        const e = Math.exp(-dt / 260); cam.x += fling.x * dt; cam.y += fling.y * dt; fling.x *= e; fling.y *= e; keep(); if (Math.hypot(fling.x, fling.y) < .015) fling = null; live = true;
      } else if (follow) {
        const g = goal(), e = still() ? 1 : 1 - Math.exp(-dt / 90);
        for (const q of ["k", "x", "y"]) { const d = g[q] - cam[q]; cam[q] += d * e; if (Math.abs(d) > (q === "k" ? .002 : .3)) live = true; }
      }
    }

    /* ---------------------------------------------------------------- one frame */
    function to(o, q, v, dt, tau) { const d = v - o[q]; if (Math.abs(d) < .004) { o[q] = v; return; } o[q] += d * (1 - Math.exp(-dt / tau)); live = true; }
    function moveNodes(dt) {
      const snap = still(), all = gone.size ? [...N, ...gone.values()] : N;
      for (const n of all) {
        if (n.wait > 0 && !snap) { n.wait -= dt; live = true; continue; }
        const [tx, ty] = wish(n), T = carry && carry.aim ? carry.n : pend ? pend.n : null, aimed = !!T && n === (pend ? pend.p : carry.over), lit = T ? n === T || n.type === "project" : !focus || n.rel, dim = T ? .3 : .15;
        if (snap) { if (n.held !== 2) { n.ox = tx; n.oy = ty; } n.ux = n.uy = 0; n.p = n.gone || n.hid ? 0 : 1; n.wait = 0; n.o = lit ? 1 : dim; n.g = n === sel || aimed ? 1.2 : 1; continue; }
        if (n.held !== 2) {
          /* a spring with a little life in it; the first places on a ring are taken first */
          if (n.lag > 0) { n.lag -= dt; live = true; }
          else for (let s = dt / 1000; s > 0; s -= .012) {
            const q = Math.min(s, .012), K = n.gone || n.hid ? 260 : 150, C = n.gone || n.hid ? 30 : 19;
            n.ux += ((tx - n.ox) * K - n.ux * C) * q; n.uy += ((ty - n.oy) * K - n.uy * C) * q; n.ox += n.ux * q; n.oy += n.uy * q;
          }
          if (Math.abs(tx - n.ox) + Math.abs(ty - n.oy) + (Math.abs(n.ux) + Math.abs(n.uy)) * .05 < .08) { n.ox = tx; n.oy = ty; n.ux = n.uy = 0; } else live = true;
        }
        to(n, "p", n.gone || n.hid ? 0 : 1, dt, n.gone || n.hid ? 90 : 130);
        to(n, "o", lit ? 1 : dim, dt, 140);
        to(n, "g", aimed ? 1.24 : n === sel ? (n.type === "project" ? 1.12 : 1.4) : n.held ? 1.2 : n === hov ? 1.18 : lit ? 1 : .86, dt, 90);
      }
      gone.forEach((n, id) => { if (n.p < .02) gone.delete(id); });
      for (const e of lost.length ? [...L, ...lost] : L) {
        const hot = !!sel && !e.gone && (e.a === sel || e.b === sel), on = !!hov && (e.a === hov || e.b === hov);
        const off = e.gone || e.a.hid || e.b.hid;
        if (snap) { e.p = off ? 0 : 1; e.t = hot ? 1 : 0; e.from = hot ? sel : e.from; e.o = hot || !focus ? 1 : .2; continue; }
        to(e, "p", off ? 0 : 1, dt, 120);
        to(e, "o", ((carry && carry.aim) || pend ? .3 : hot || !focus || (e.a.rel && e.b.rel) ? 1 : .2) + (on ? .9 : 0), dt, 120);
        /* the light runs along the link, from the focus outwards */
        if (hot && e.from !== sel) { e.from = sel; e.t = 0; e.lag = 90 + Math.min(18, 360 / focus.n) * (other(e, sel).rel || { i: 0 }).i; }
        if (e.lag > 0) { e.lag -= dt; live = true; }
        else if (hot && e.t < 1) { e.t = Math.min(1, e.t + dt / 340); live = true; }
        else if (!hot && e.t > 0) { e.t = Math.max(0, e.t - dt / 160); if (!e.t) e.from = null; live = true; }
      }
      if (lost.length) lost = lost.filter(e => e.gone && e.p > .02);
      rings.forEach(r => { r.t += dt; live = true; }); rings = rings.filter(r => r.t < 720 && !r.n.gone);
    }
    let then = 0, beat = 16, pace = 16, slow = false, frames = 0;
    /* a device that cannot keep up draws a little coarser while things move, and sharp again
       once they rest; its panel is plain instead of frosted, which would be blurred anew for every frame */
    function sharp(q) { const cw = Math.round(w * q), ch = Math.round(h * q); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; } dpr = q; }
    const full = () => Math.min(window.devicePixelRatio || 1, 3);
    function step(now) {
      raf = 0; const dt = clamp(now - then, 4, 160); then = now; beat = dt;      /* by the clock, not by the frame: as quick on a slow phone */
      if (!cv.isConnected) return stop();
      if (!w || !cv.offsetParent) return;
      live = false;
      for (let i = Math.min(3, Math.round(dt / 16)) || 1; i-- && alpha;) if (alpha > .012) tick(); else alpha = 0;
      moveTime(dt); moveNodes(dt); moveCamera(dt); if (carry) hang(dt);
      if (++frames > 3) { pace += (Math.min(dt, 50) - pace) * .1; if (pace > 24 && !slow) { slow = true; box.classList.add("pm-lite"); } }      /* the first frames after a rest say nothing */
      const on = alpha || live; sharp(slow && on ? Math.min(full(), 1.4) : full()); draw();
      if (alpha || live) run(); else { frames = 0; pace = 16; }
    }
    function run() { if (!raf) { if (!live) then = performance.now(); raf = requestAnimationFrame(step); } }
    function heat(a) { alpha = Math.max(alpha, a); if (still()) { settle(500, .012); alpha = 0; } run(); }

    /* ---------------------------------------------------------------- drawing */
    function draw() { if (!w) return; cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, w, h); paint(cx, cam, w, h, 1); }
    /* the light around a node: drawn once for each colour, and then only placed */
    function halo(k) {
      if (!glow.has(k)) {
        const s = document.createElement("canvas"); s.width = s.height = 128; const g = s.getContext("2d"), m = /^#[0-9a-f]{6}$/i.test(k) ? [1, 3, 5].map(i => parseInt(k.substr(i, 2), 16)).join() : "127,127,127", f = g.createRadialGradient(64, 64, 18, 64, 64, 64);
        [[0, .8], [.25, .42], [.55, .14], [1, 0]].forEach(([at, o]) => f.addColorStop(at, "rgba(" + m + "," + o + ")")); g.fillStyle = f; g.fillRect(0, 0, 128, 128); glow.set(k, s);
      }
      return glow.get(k);
    }
    function hub(c, x, y, r, n) {
      if (r < .5) return;
      if (opt.count) {
        const g = c.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, col.accent); g.addColorStop(1, col.a2);
        c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = col.bg; c.fill(); c.globalAlpha *= .22; c.fillStyle = g; c.fill(); c.restore(); c.lineWidth = Math.max(1.4, r * .07); c.strokeStyle = g; c.stroke();
        c.fillStyle = col.ink; c.font = "600 " + r * .82 + "px " + font; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(near.get(n.id) ? near.get(n.id).length : 0), x, y + r * .05); return;
      }
      c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = col.raised; c.fill(); c.clip();
      const g = c.createLinearGradient(x - r, y, x + r, y + r * .5); g.addColorStop(0, col.accent); g.addColorStop(1, col.a2);
      const p = q => { c.beginPath(); q.forEach(([a, b], i) => c[i ? "lineTo" : "moveTo"](x + a * r, y + b * r)); c.closePath(); };
      p([[-1.1, .62], [-.16, -.46], [.24, .06], [.46, -.14], [1.1, .62], [1.1, 1.1], [-1.1, 1.1]]); c.fillStyle = g; c.fill();
      p([[-.16, -.46], [-.45, -.13], [-.3, -.02], [-.2, -.16], [-.08, .02], [.02, -.12], [.13, -.08]]); c.fillStyle = col.ink; c.fill();
      c.translate(x, y); c.scale(r, r); c.fill(ROUTE);
      c.restore();
    }
    /* dots shrink with the map, but projects stay large enough to see and tap */
    const scale = (n, k, z) => clamp(k, (n.type === "project" ? .58 : .34) * z, 1.6 * z);
    const wide = new Map();
    function widthOf(c, t) { const k = c.font + t; let v = wide.get(k); if (v == null) { if (wide.size > 3000) wide.clear(); wide.set(k, v = c.measureText(t).width); } return v; }
    /* a name on one line, or on two while there is room around a focus */
    function lines(t, n, two) {
      if (!two || t.length <= n) return [clip(t, n)];
      const cutAt = t.lastIndexOf(" ", n), i = cutAt > n * .45 ? cutAt : n; return [t.slice(0, i).trim(), clip(t.slice(i), n)];
    }
    /* z is 1 on screen; the picture (image()) is drawn larger and shows the plain layout, without focus or motion */
    function paint(c, v, W, H, z) {
      const flat = z !== 1, k = v.k, X = n => (n.x + (flat ? 0 : n.ox)) * k + v.x, Y = n => (n.y + (flat ? 0 : n.oy)) * k + v.y;
      const R = n => n.r * scale(n, k, z) * (flat ? 1 : n.g * n.p), P = n => flat ? (n.hid ? 0 : 1) : n.p, O = n => flat ? 1 : n.o, F = flat ? null : focus;
      c.lineCap = "round";
      const curve = (e, a, b) => { const x0 = X(a), y0 = Y(a), x1 = X(b), y1 = Y(b), q = e.k === "in" ? 0 : a === e.a ? e.bow : -e.bow; return [x0, y0, (x0 + x1) / 2 - (y1 - y0) * q, (y0 + y1) / 2 + (x1 - x0) * q, x1, y1]; };
      for (const e of flat ? L : lost.length ? [...L, ...lost] : L) {
        const show = flat ? Math.min(P(e.a), P(e.b)) : e.p * Math.min(P(e.a), P(e.b)); if (show < .02) continue;
        const t = flat ? 0 : e.t, far = t && e.from ? other(e, e.from) : null, base = (e.k === "in" ? .2 : e.k === "direct" ? .6 : .26) * (flat ? 1 : e.o);
        const [x0, y0, mx, my, x1, y1] = curve(e, far ? e.from : e.a, far || e.b);
        const it = col.neon && e.k === "in" ? (e.a.type === "item" ? e.a : e.b.type === "item" ? e.b : null) : null;      /* lit: a line has the colour of what it ties */
        c.strokeStyle = e.k === "direct" ? col.accent : it ? kc(it.kind) : col.ink; c.lineWidth = (e.k === "direct" ? 1.5 : it ? 1.2 : 1) * z; c.setLineDash(e.k === "shared" ? [2 * z, 4 * z] : []);
        c.globalAlpha = Math.min(1, base * (it ? 2.1 : 1)) * show * (far ? 1 - t * .7 : 1); c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(mx, my, x1, y1); c.stroke();
        if (far) {                                      /* the lit part, from the focus as far as the light has got */
          const s = 1 - (1 - t) * (1 - t), ax = x0 + (mx - x0) * s, ay = y0 + (my - y0) * s, bx = mx + (x1 - mx) * s, by = my + (y1 - my) * s, tx = ax + (bx - ax) * s, ty = ay + (by - ay) * s;
          c.strokeStyle = e.k === "direct" ? col.accent : far.type === "item" ? kc(far.kind) : e.from.type === "item" ? kc(e.from.kind) : col.ink;
          c.globalAlpha = show * (F && F.n > 24 ? .5 : .9); c.lineWidth = 1.7; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(ax, ay, tx, ty); c.stroke();
          if (t < 1 && !e.gone) { c.setLineDash([]); c.fillStyle = c.strokeStyle; c.globalAlpha = show * (1 - t * .6); c.beginPath(); c.arc(tx, ty, 3.2, 0, TAU); c.fill(); }
        }
      }
      c.setLineDash([]);
      if (!flat) for (const r of rings) {
        if (r.t < 0) continue; const q = r.t / 720, e = 1 - Math.pow(1 - q, 3), n = r.n; c.globalAlpha = (1 - q) * .7; c.strokeStyle = n.type === "item" ? kc(n.kind) : n.type === "project" ? col.accent : col.ink; c.lineWidth = 2.4 * (1 - q) + .4;
        c.beginPath(); c.arc(X(n), Y(n), n.r * scale(n, k, 1) + 4 + 44 * e, 0, TAU); c.stroke();
      }
      /* a node on its way to a project: where it can go, and where it would go now */
      const go = flat ? null : carry && carry.aim ? { n: carry.n, to: carry.to, p: carry.over } : pend ? { n: pend.n, to: [], p: pend.p } : null;
      if (go) {
        c.strokeStyle = col.accent; c.lineWidth = 1.4; for (const p of go.to) if (p !== go.p) { c.globalAlpha = .55 * p.p; c.beginPath(); c.arc(X(p), Y(p), R(p) + 6, 0, TAU); c.stroke(); }
        if (go.p) {
          const x = X(go.p), y = Y(go.p), r = R(go.p); c.fillStyle = col.accent; c.globalAlpha = .2; c.beginPath(); c.arc(x, y, r + 15, 0, TAU); c.fill(); c.globalAlpha = 1; c.lineWidth = 2.6; c.beginPath(); c.arc(x, y, r + 7, 0, TAU); c.stroke();
          c.lineWidth = 2; c.beginPath(); c.moveTo(X(go.n), Y(go.n)); c.lineTo(x, y); c.stroke();
        }
      }
      const all = flat || !gone.size ? N : [...gone.values(), ...N], z0 = n => ((n.held || (pend && n === pend.n)) && !flat ? 8 : n === sel && !flat ? 4 : n.rel && !flat ? 2 : 0) + (n.type === "project" ? 1 : 0);
      const order = all.slice().sort((a, b) => z0(a) - z0(b));
      for (const n of order) {
        const x = X(n), y = Y(n), r = R(n); if (P(n) < .02 || x < -60 || y < -60 || x > W + 60 || y > H + 60) continue;
        c.globalAlpha = O(n) * Math.min(1, P(n) * 1.4);
        if (col.neon && r > 2 * z && !(slow && raf && !flat)) {      /* what shines has a halo; a slow phone goes without while things move */
          const a = c.globalAlpha, q = r * (n.type === "project" ? 1.9 : 2.5);
          c.globalAlpha = a * (n.type === "project" ? .75 : .6); c.drawImage(halo(n.type === "project" ? col.accent : n.type === "shared" ? col.ink : kc(n.kind)), x - q, y - q, q * 2, q * 2); c.globalAlpha = a;
        }
        if (n.type === "project") hub(c, x, y, r, n);
        else if (n.type === "shared") { c.beginPath(); c.arc(x, y, Math.max(r, 3.5 * z * P(n)), 0, TAU); c.fillStyle = col.bg; c.fill(); c.strokeStyle = col.ink; c.lineWidth = 1.6 * z; c.stroke(); }
        else {
          c.beginPath(); c.arc(x, y, Math.max(r, 3 * z * P(n)), 0, TAU); c.fillStyle = kc(n.kind); c.fill();
          if (r > 5.6 * z) { const im = iconOf(n.kind); if (im.flat) { const q = r * 1.28; c.drawImage((!flat && im.flat.find(i => i.width >= q * dpr)) || im, x - q / 2, y - q / 2, q, q); } }
        }
        if (n === sel && !flat) { c.globalAlpha = P(n); c.beginPath(); c.arc(x, y, r + 4, 0, TAU); c.strokeStyle = col.ink; c.lineWidth = 2; c.stroke(); }
      }
      /* Names: projects always, the rest as far as they fit without covering one another. Each fades in and out, and one
         already on screen has the first claim to its place, so names do not flicker while things move. */
      const lit = n => !F || !!n.rel, boxes = order.filter(n => lit(n) && !n.gone && !n.hid).map(n => ({ n, x0: X(n) - R(n), x1: X(n) + R(n), y0: Y(n) - R(n), y1: Y(n) + R(n) })), used = boxes.filter(b => b.n.type === "project").concat(flat ? [] : { x0: W - 136, x1: W, y0: 0, y1: 48 });      /* and clear of the buttons */
      const rank = n => go && n === go.n ? 1 : F && !n.rel ? 6 : n.type === "project" ? 0 : go ? 6 : n === sel ? 1 : n === hov ? 1.5 : F ? 2 : n.type === "shared" || n.free ? 3 : 4, keen = n => rank(n) - (!flat && n.l > .4 ? .4 : 0);
      c.textAlign = "center"; c.textBaseline = "top"; c.lineJoin = "round"; const said = new Set(), names = [], veil = F ? { x: panel.offsetWidth + 8, y: H - panel.offsetHeight - 8 } : null;      /* veil: what the panel covers */
      const put = (n, T, x, y, px, a, q) => {
        c.globalAlpha = a; c.strokeStyle = col.bg; c.lineWidth = 4 * z; T.forEach((s, i) => c.strokeText(s, x, y + i * px * 1.18));
        c.fillStyle = q <= 1.5 ? col.ink : col.muted; T.forEach((s, i) => c.fillText(s, x, y + i * px * 1.18));
      };
      for (const n of N.slice().sort((a, b) => keen(a) - keen(b) || b.deg - a.deg || (b.t || 0) - (a.t || 0))) {
        const q = rank(n), px = (n.type === "project" ? 13.5 : 11.5) * z, two = !!(F && F.few && n.rel) || n === hov;
        const away = n.hid || (go && go.p && n === go.n) || X(n) < -R(n) || X(n) > W + R(n) || Y(n) > H + R(n) || Y(n) < -R(n) - 40 * z || (q === 6 && n.type !== "project") || (q === 4 && k < .95 * z);
        if (away && (flat || n.l < .02)) continue;
        c.font = (n.type === "project" ? "600 " : "500 ") + px + "px " + font;
        const T = lines(n.short || n.title, n.type === "project" ? 26 : two ? 21 : 24, two && n.type !== "project"), tw = Math.max(...T.map(s => widthOf(c, s))), x = clamp(X(n) + (F && n.rel && n !== sel ? n.rel.x / F.rx * tw * .3 : 0), Math.min(W / 2, tw / 2 + 6 * z), Math.max(W / 2, W - tw / 2 - 6 * z)), tall = px * (1.18 * T.length + .02);
        const below = Y(n) + R(n) + (n === sel ? 8 : 4) * z, above = Y(n) - R(n) - 3 * z - tall, hidden = away || (q === 6 && (X(n) < tw / 2 + 4 || X(n) > W - tw / 2 - 4 || (X(n) - tw / 2 < veil.x && below + tall > veil.y)));
        const free = y => { const b = { x0: x - tw / 2 - 2 * z, x1: x + tw / 2 + 2 * z, y0: y - z, y1: y + tall }, hits = u => u.x0 < b.x1 && u.x1 > b.x0 && u.y0 < b.y1 && u.y1 > b.y0; return (F && y < 2) || (q ? used : names).some(hits) || (q &&  boxes.some(u => u.n !== n && hits(u))) ? null : b; };
        /* around a focus a name sits on the outer side, clear of its link; it changes sides only while it cannot be seen */
        const out0 = F && n.rel && n !== sel && n.type !== "project", want = out0 && n.rel.y < -4, side = out0 || q === 3; if (!flat && (!side || n.l < .05)) { n.up = !!want; n.off = false; }
        let up = !flat && !!n.up, b = hidden ? null : free(up ? above : below);
        if (!b && !hidden && side && (flat || n.l < .05)) { b = free(up ? below : above); if (b) { up = !up; if (!flat) n.up = up; } }
        if (out0 && n.off) b = null; else if (b && out0 && up !== want && n.turns < 2 && free(want ? above : below)) { b = null; n.off = true; n.turns++; }      /* its own side is free again: fade out here, come back there. Once begun it is finished, and twice at most, or two names could trade places all day */
        if (!b && !hidden && (q === 1 || q === 1.5)) b = { x0: x - tw / 2 - 2 * z, x1: x + tw / 2 + 2 * z, y0: below - z, y1: below + tall };
        const y = up ? above : below, out = !b;
        if (!out) { used.push(b); names.push(b); said.add(n); }
        const a = flat ? (out ? 0 : 1) : n.l * P(n) * (q === 6 ? .35 : 1); if (a > .02) put(n, T, x, y, px, a, q);
      }
      if (!flat) for (const n of N) { const v = said.has(n) && n.wait <= 0 ? 1 : 0; if (n.l !== v) { if (still()) n.l = v; else { n.l += (v - n.l) * (1 - Math.exp(-beat / 80)); if (Math.abs(v - n.l) < .03) n.l = v; } live = true; } }
      c.globalAlpha = 1;
    }

    /* ---------------------------------------------------------------- selection and the panel */
    let closing = 0, html = "";
    function fill() {
      const n = sel, seen = new Set(), list = near.get(n.id).map(e => ({ n: other(e, n), k: e.k, via: e.via, label: e.label.split("|")[e.a === n ? 1 : 0] || "" })).filter(x => !seen.has(x.n.id) && seen.add(x.n.id))
        .sort((a, b) => (b.k === "direct") - (a.k === "direct") || (b.n.type === "project") - (a.n.type === "project") || (b.n.t || 0) - (a.n.t || 0));
      const s = opt.panel(n, list, only, trail.length > 0); if (s !== html) { panel.innerHTML = html = s; if (opt.shown) opt.shown(panel); }
    }
    /* quiet: the data changed under a focus that stays; keep: this is a step back, not a new step */
    function select(n, quiet, keep) {
      const was = sel; n = n || null;
      if (!quiet) {
        if (n && !was) home = follow || trip ? null : { ...cam };
        if (!n) trail = []; else if (was && was !== n && !keep) { trail = trail.filter(id => id !== n.id); trail.push(was.id); if (trail.length > 12) trail.shift(); }
      }
      sel = n; clearTimeout(closing);
      if (n) { fill(); panel.hidden = false; panel.classList.remove("out"); }
      else if (was) { html = ""; panel.classList.add("out"); closing = setTimeout(() => { panel.hidden = true; panel.innerHTML = ""; }, still() ? 0 : 200); }
      if (clock) { if (n) play(false); bar.classList.toggle("out", !!n); }
      arrange(); mark();
      if (quiet) { run(); return; }
      if (focus && !still()) { N.forEach(m => { m.lag = m.rel ? m.rel.i * Math.min(14, 260 / (focus.n || 1)) : 0; }); if (n !== was) rings.push({ n, t: 0 }); }
      if (n) fly(); else if (was) { fly(home); home = null; }
      run();
    }
    function back() { const id = trail.pop(); if (id && byId.has(id)) select(byId.get(id), false, true); else if (sel) select(null); else if (clock) time(false); else if (only) show(""); }
    const X0 = n => (n.x + n.ox) * cam.k + cam.x, Y0 = n => (n.y + n.oy) * cam.k + cam.y;
    function hit(px, py, touch) {
      let best = null, bd = 1e9;
      for (const n of N) { if (n.hid) continue; const d = Math.hypot(X0(n) - px, Y0(n) - py) - n.r * n.g * scale(n, cam.k, 1); if (d < (focus && !n.rel ? 2 : touch ? 14 : 5) && d < bd) { bd = d; best = n; } }
      return best;
    }
    function zoom(f, px, py, soft) {
      const c = soft ? { ...(aim || cam) } : cam, k = clamp(c.k * f, .12, 5), r = k / c.k; hold();
      c.x = px - (px - c.x) * r; c.y = py - (py - c.y) * r; c.k = k; if (soft && !still()) aim = c; else if (soft) Object.assign(cam, c); run();
    }
    function show(id) { only = id || ""; if (sel) select(null); home = null; const a = build(); mark(); heat(a ? .5 : .35); fly(); }

    /* ---------------------------------------------------------------- fingers, mouse, keys */
    const ptr = new Map(); let grab = null, moved = 0, last = { t: 0, x: 0, y: 0, n: null }, pinch = 0, speed = [];
    const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    /* Carrying. A node follows the finger: without a focus it takes its place in the layout along, and what is tied to it is
       pulled after it (held 1); in a focus only its offset moves (held 2). If there is a project it is not tied to yet, it can be
       let go there: opt.drop() asks. A focus is left for that after a short way, and taken up again if nothing comes of it. */
    const drop = () => { const c = carry; if (grab) { grab.held = 0; grab.ux = grab.uy = 0; } grab = carry = null; if (c) { tell(""); cv.style.cursor = ""; } return c; };
    const goes = n => !opt.drop || n.fixed ? [] : N.filter(p => p.type === "project" && p !== n && !p.hid && !near.get(n.id).some(e => (e.k === "in" || e.k === "tie") && other(e, n) === p));
    function tell(t) { if (say.textContent !== t) say.textContent = t; say.hidden = !t; box.classList.toggle("pm-carry", !!t); }
    function lift(n, p) {
      carry = { n, p, from: p, far: 0, x: n.x, y: n.y, to: goes(n), aim: false, over: null, back: null };
      if (focus) n.held = 2; else { n.held = 1; hold(); } cv.style.cursor = "grabbing"; if (clock && clock.playing) play(false);
    }
    function hang(dt) {
      const c = carry, n = c.n, [px, py] = c.p; if (!byId.has(n.id)) { drop(); return; }
      if (!c.aim && c.to.length && c.far > 24) {
        c.aim = true; if (sel) { c.back = { id: sel.id, trail: trail.slice() }; home = null; select(null); }
      }
      if (c.aim && !trip) {                             /* a project beyond the edge: the map moves along */
        const q = c.to.map(p => [X0(p), Y0(p)]), s = (v, m, i, S) => v < 34 && q.some(a => a[i] < 20) ? (34 - v) / 34 : v > S - 34 && q.some(a => a[i] > S - 20) ? (S - 34 - v) / 34 : 0, mx = clamp(s(px, 0, 0, w), -1, 1), my = clamp(s(py, 0, 1, h), -1, 1);
        if (mx || my) { hold(); cam.x += mx * .5 * dt; cam.y += my * .5 * dt; live = true; }
      }
      const gx = (px - cam.x) / cam.k, gy = (py - cam.y) / cam.k;
      if (n.held === 1) { n.x = gx; n.y = gy; n.ox = n.oy = 0; } else { n.ox = gx - n.x; n.oy = gy - n.y; } n.ux = n.uy = 0;
      let best = null, bd = 16 + (n.type === "project" ? n.r * scale(n, cam.k, 1) * .6 : 0);
      if (c.aim) for (const p of c.to) { const d = Math.hypot(X0(p) - px, Y0(p) - py) - p.r * scale(p, cam.k, 1); if (d < bd) { bd = d; best = p; } }
      if (best !== c.over) { c.over = best; if (best && !still()) rings.push({ n: best, t: 0 }); live = true; }
      if (c.aim) tell(best ? "Connect to " + clip(best.title, 30) : say1.drop);
    }
    /* let go somewhere else: home, and back to the focus it was taken from */
    function letGo(c) { if (c && c.back && byId.has(c.back.id)) { trail = c.back.trail.filter(id => byId.has(id)); select(byId.get(c.back.id), false, true); } run(); }
    function ask(c) {
      const n = c.n, p = c.over, me = pend = { n, p, a: Math.atan2(n.y + n.oy - p.y - p.oy, n.x + n.ox - p.x - p.ox) || 0 };
      n.ox += n.x - c.x; n.oy += n.y - c.y; n.x = c.x; n.y = c.y; heat(.2);
      opt.drop(n, p, yes => {
        if (pend !== me) return; pend = null;
        if (!yes) return letGo(c);
        if (n.type !== "project") { n.x += n.ox; n.y += n.oy; n.ox = n.oy = n.ux = n.uy = 0; }      /* it stays there, and the layout finds it a place between its projects */
        rings.push({ n: p, t: 0 }); heat(.45); if (!follow) fly();
      });
    }
    /* a finger held on a bubble, or a right-click: what can be done with it */
    let rest = 0;
    function offer(x, y, held) { if (moved >= 7 || carry || ptr.size > 1) return; const n = grab; if (opt.hold(n, x, y, held)) { moved = 99; grab = null; } }
    cv.addEventListener("contextmenu", e => { e.preventDefault(); if (!opt.hold || pend || e.pointerType === "touch") return; clearTimeout(rest); const p = at(e); opt.hold(hit(p[0], p[1], false), e.clientX, e.clientY, false); });
    cv.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse" && e.button) return;                       /* the right button asks what can be done; it selects nothing */
      const p = at(e); ptr.set(e.pointerId, p); fling = null; speed = []; try { cv.setPointerCapture(e.pointerId); } catch (_) { /* gone already */ }
      if (ptr.size === 1) { moved = 0; grab = pend ? null : hit(p[0], p[1], e.pointerType !== "mouse"); clearTimeout(rest); if (opt.hold && !pend && e.pointerType !== "mouse") rest = setTimeout(() => offer(e.clientX, e.clientY, true), 430); }
      else { letGo(drop()); hold(); moved = 99; const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    });
    cv.addEventListener("pointermove", e => {
      if (!ptr.has(e.pointerId)) { if (e.pointerType === "mouse") { const n = hit(...at(e)); cv.style.cursor = n ? "pointer" : "grab"; if (n !== hov) { hov = n; run(); } } return; }
      const o = ptr.get(e.pointerId), p = at(e), dx = p[0] - o[0], dy = p[1] - o[1];
      if (ptr.size === 1) {
        moved += Math.hypot(dx, dy); if (moved < 7) return; clearTimeout(rest); if (moved >= 99 && !grab && !carry && !speed.length) return; ptr.set(e.pointerId, p);
        if (grab) {                                     /* a node follows the finger; what is tied to it is pulled along */
          if (!carry) lift(grab, o); carry.p = p; carry.far = Math.max(carry.far, Math.hypot(p[0] - carry.from[0], p[1] - carry.from[1])); hang(0); if (grab && grab.held === 1) heat(.25); else run();
        } else { hold(); cam.x += dx; cam.y += dy; keep(); const now = performance.now(); speed.push([now, dx, dy]); speed = speed.filter(s => now - s[0] < 90); run(); }
        return;
      }
      ptr.set(e.pointerId, p); const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      cam.x += dx / 2; cam.y += dy / 2; if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d;
    });
    const up = e => {
      clearTimeout(rest); if (!ptr.delete(e.pointerId)) return; pinch = 0; const was = grab, now = performance.now(), c = drop();
      if (c && c.over && e.type === "pointerup") { ask(c); return; }
      if (c) letGo(c);
      if (e.type !== "pointerup" || ptr.size) return;
      if (moved >= 7) {                                 /* let go while moving: the map glides on */
        speed = speed.filter(s => now - s[0] < 90); const s = speed.reduce((q, v) => [q[0] + v[1], q[1] + v[2]], [0, 0]), T = Math.max(30, now - (speed[0] || [now])[0]);
        if (!was && speed.length > 1 && Math.hypot(...s) / T > .25 && !still()) fling = { x: s[0] / T, y: s[1] / T };
        run(); return;
      }
      const p = at(e), twice = now - last.t < 380 && Math.hypot(p[0] - last.x, p[1] - last.y) < 28;      /* the map may have moved under the second tap: go by the first */
      if (twice && last.n && last.n.type === "project" && byId.has(last.n.id)) { show(only === last.n.id ? "" : last.n.id); last.t = 0; return; }
      if (twice && !last.n && !was) { zoom(1.9, p[0], p[1], true); last.t = 0; return; }
      select(was === sel ? null : was); last = { t: now, x: p[0], y: p[1], n: was };
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", () => { if (hov) { hov = null; run(); } });
    cv.addEventListener("wheel", e => { e.preventDefault(); const p = at(e); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018)), p[0], p[1], !e.ctrlKey); }, { passive: false });
    cv.addEventListener("keydown", e => {
      const seq = N.filter(n => n.type === "project").flatMap(p => [p, ...near.get(p.id).map(x => other(x, p))]).concat(N).filter((n, i, a) => !n.hid && a.indexOf(n) === i), i = seq.indexOf(sel);
      if (/^Arrow/.test(e.key) && seq.length) { const n = seq[(i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + seq.length) % seq.length]; select(n, false, true); }
      else if (e.key === "Enter" && sel) { const b = panel.querySelector("[data-open]"); if (b) b.click(); }
      else if (e.key === "Escape" && (sel || only || clock)) { if (sel) select(null); else if (clock) time(false); else show(""); }
      else if (e.key === "Backspace" && (sel || only || clock)) back();
      else if (e.key === " " && clock) play(!clock.playing);
      else if (e.key === "+" || e.key === "=") zoom(1.4, w / 2, h / 2, true); else if (e.key === "-") zoom(1 / 1.4, w / 2, h / 2, true); else if (e.key === "0") { home = null; select(null); fly(); }
      else return;
      e.preventDefault();
    });
    /* the phone's back button asks an open dialog to cancel: here it takes one step back */
    backer.addEventListener("cancel", e => {
      e.preventDefault(); const top = document.querySelector("dialog[open]:not(.pm-back)");      /* a sheet over the map goes first */
      if (top) { if (top.dispatchEvent(new Event("cancel", { cancelable: true }))) top.close(); } else back();
    });
    box.addEventListener("click", e => {
      const b = e.target.closest("[data-pm],[data-kind],[data-node]"); if (!b) return;
      if (b.dataset.node) { const n = byId.get(b.dataset.node); if (n) { select(n); cv.focus({ preventScroll: true }); } return; }
      if (b.dataset.kind) {
        const k = b.dataset.kind, st = opt.state();
        if (k === "loose") opt.save({ loose: !st.loose }); else { const off = new Set(st.off || []); off.has(k) ? off.delete(k) : off.add(k); opt.save({ off: [...off] }); }
        build(); if (sel) select(sel, true); heat(.4); if (!sel) fly();
        const again = leg.querySelector('[data-kind="' + k + '"]'); if (again) again.focus({ preventScroll: true }); return;
      }
      const a = b.dataset.pm;
      if (a === "fit") { home = null; if (sel) select(null); else fly(); } else if (a === "all") show(""); else if (a === "only") show(b.dataset.id); else if (a === "close") select(null); else if (a === "back") back(); else if (a === "menu") opt.menu(api);
      else if (a === "time") time(!clock); else if (a === "now") time(false); else if (a === "play" && clock) play(!clock.playing);
    });
    slide.addEventListener("input", () => { const c = clock; if (!c) return; if (sel) select(null); c.playing = false; c.wait = 0; c.t = +slide.value >= 1000 ? c.b : c.a + (c.b - c.a) * slide.value / 1000; tellTime(true); run(); });

    /* ---------------------------------------------------------------- picture for a talk or a report */
    async function image() {
      const b = bounds(), ar = clamp(b.w / b.h, .5, 2.2), pw = Math.round(CM / 2.54 * DPI), ph = Math.round(pw / ar), z = pw / 640;
      const c = document.createElement("canvas"); c.width = pw; c.height = ph; const g = c.getContext("2d");
      g.fillStyle = col.bg; g.fillRect(0, 0, pw, ph);
      const m = 14 * z, k = Math.min((pw - 2 * m) / b.w, (ph - 2 * m) / b.h);
      paint(g, { k, x: pw / 2 - (b.x + b.w / 2) * k, y: ph / 2 - (b.y + b.h / 2) * k }, pw, ph, z);
      if (clock && clock.t < clock.b) { g.globalAlpha = 1; g.textAlign = "left"; g.textBaseline = "bottom"; g.font = "600 " + 15 * z + "px " + font; g.fillStyle = col.ink; g.fillText(bar.querySelector("b").textContent, m, ph - m); }
      const blob = await new Promise(r => c.toBlob(r, "image/png")); if (!blob) return null;
      return new Blob([withDPI(await blob.arrayBuffer(), DPI)], { type: "image/png" });
    }

    /* ---------------------------------------------------------------- life */
    function size() {
      const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return;
      const first = !w; w = r.width; h = r.height; sharp(full());
      if (first && N.length) { settle(60, .2); const g = goal(), v = view(g); look([v[0], v[1], v[2] * (still() ? 1 : 1.18)]); }
      arrange(); draw(); run();
    }
    const ro = new ResizeObserver(size), mo = new MutationObserver(() => { theme(); colour.clear(); run(); });
    ro.observe(stage); mo.observe(document.documentElement, { attributes: true });
    function stop() { cancelAnimationFrame(raf); raf = 0; clearTimeout(closing); ro.disconnect(); mo.disconnect(); }
    theme();
    const api = {
      set(d) { const was0 = N.length; DATA = d; const fresh = build(); if (sel) select(sel, true); if (!w) { alpha = 1; size(); } else if (fresh) heat(was0 ? .22 : .5); else run(); },
      /* the other projects something is tied to as well as this one: [{n: project, by: [nodes]}] */
      joins: id => { const m = new Map(); (near.get(id) || []).forEach(e => { const x = other(e, byId.get(id)); (near.get(x.id) || []).forEach(z => { const q = other(z, x); if (q.type === "project" && q.id !== id) m.set(q, [...(m.get(q) || []), x]); }); }); return [...m].map(([n, by]) => ({ n, by })).sort((a, b) => b.by.length - a.by.length); },
      pulse: id => { const n = byId.get(id); if (n && !still()) { rings.push({ n, t: 0 }); run(); } },
      image, show, stop, back, time, play, get clock() { return clock; }, focus: id => { const n = byId.get(id); if (n) select(n); },
      get only() { return byId.get(only) || null; }, get selected() { return sel; }, get nodes() { return N; }, get links() { return L; }, get busy() { return alpha > 0; }, get moving() { return !!raf; },
      screen: id => { const n = byId.get(id); return n ? [X0(n), Y0(n)] : null; }
    };
    return api;
  };
})();
