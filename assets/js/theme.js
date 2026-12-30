/* The colours of the page. They are the palettes of the app, and the choice is kept where the app keeps its own
   (localStorage "suite.theme"), so the page and the demo on it always wear the same one. Loaded in <head>, before
   anything is drawn. The table comes from source/src/suite-theme.js. */
(function () {
  "use strict";
  var KEY = "suite.theme", DEF = { mode: "dark", palette: "cherenkov" }, root = document.documentElement, calls = [];
  var P = {"cherenkov":{"name":"Cherenkov","note":"reactor blue","dark":{"bg":"#000000","surface":"#0B0B0D","raised":"#0A0A0C","field":"#070708","line":"#26262B","edge":"#3C3C44","ink":"#F7F8FC","muted":"#B7B9C4","dim":"#94969F","accent":"#4FE8FF","accent2":"#A98BFF","grad1":"#2EF2FF","grad2":"#5B7CFF","grad3":"#B44DFF","glow":"46,242,255","on-grad":"#000000","green":"#3DFFA8","gold":"#FFD23D","red":"#FF6B81"},
    "light":{"bg":"#F3F5FB","surface":"#FFFFFF","raised":"#FFFFFF","field":"#EEF1F9","line":"#DCE1F0","edge":"#C3CAE0","ink":"#0D1124","muted":"#48506F","dim":"#5F6786","accent":"#0070B8","accent2":"#5B2DD6","grad1":"#00A9D6","grad2":"#3D5BFF","grad3":"#9B2DF0","glow":"0,169,214","on-grad":"#FFFFFF","green":"#08704B","gold":"#8A6400","red":"#B01538"}},
    "rhodamine":{"name":"Rhodamine","note":"magenta to orange","dark":{"bg":"#000000","surface":"#0B0B0D","raised":"#0A0A0C","field":"#070708","line":"#26262B","edge":"#3C3C44","ink":"#F7F8FC","muted":"#B7B9C4","dim":"#94969F","accent":"#FF7AD9","accent2":"#FFB36B","grad1":"#FF4FD8","grad2":"#FF5C8A","grad3":"#FFA24D","glow":"255,79,216","on-grad":"#000000","green":"#3DFFA8","gold":"#FFD23D","red":"#FF6B81"},
    "light":{"bg":"#F3F5FB","surface":"#FFFFFF","raised":"#FFFFFF","field":"#EEF1F9","line":"#DCE1F0","edge":"#C3CAE0","ink":"#0D1124","muted":"#48506F","dim":"#5F6786","accent":"#B0137C","accent2":"#B24E00","grad1":"#E0249E","grad2":"#F0365F","grad3":"#F07A14","glow":"224,36,158","on-grad":"#FFFFFF","green":"#08704B","gold":"#8A6400","red":"#B01538"}},
    "fluorescein":{"name":"Fluorescein","note":"green under UV","dark":{"bg":"#000000","surface":"#0B0B0D","raised":"#0A0A0C","field":"#070708","line":"#26262B","edge":"#3C3C44","ink":"#F7F8FC","muted":"#B7B9C4","dim":"#94969F","accent":"#6CFFA8","accent2":"#D4FF5C","grad1":"#D4FF3D","grad2":"#4DFFA0","grad3":"#2EE6D6","glow":"77,255,160","on-grad":"#000000","green":"#3DFFA8","gold":"#FFD23D","red":"#FF6B81"},
    "light":{"bg":"#F3F5FB","surface":"#FFFFFF","raised":"#FFFFFF","field":"#EEF1F9","line":"#DCE1F0","edge":"#C3CAE0","ink":"#0D1124","muted":"#48506F","dim":"#5F6786","accent":"#007A47","accent2":"#557A00","grad1":"#7DB800","grad2":"#00A862","grad3":"#00968A","glow":"0,168,98","on-grad":"#FFFFFF","green":"#08704B","gold":"#8A6400","red":"#B01538"}},
    "cy5":{"name":"Cy5","note":"far red","dark":{"bg":"#000000","surface":"#0B0B0D","raised":"#0A0A0C","field":"#070708","line":"#26262B","edge":"#3C3C44","ink":"#F7F8FC","muted":"#B7B9C4","dim":"#94969F","accent":"#FF6B93","accent2":"#C98BFF","grad1":"#FF3D6E","grad2":"#E04DFF","grad3":"#7A5CFF","glow":"255,61,110","on-grad":"#000000","green":"#3DFFA8","gold":"#FFD23D","red":"#FF6B81"},
    "light":{"bg":"#F3F5FB","surface":"#FFFFFF","raised":"#FFFFFF","field":"#EEF1F9","line":"#DCE1F0","edge":"#C3CAE0","ink":"#0D1124","muted":"#48506F","dim":"#5F6786","accent":"#B80D3E","accent2":"#7A1FC2","grad1":"#E0154A","grad2":"#B91FD6","grad3":"#5B36E8","glow":"224,21,74","on-grad":"#FFFFFF","green":"#08704B","gold":"#8A6400","red":"#B01538"}},
    "dapi":{"name":"DAPI","note":"violet blue","dark":{"bg":"#000000","surface":"#0B0B0D","raised":"#0A0A0C","field":"#070708","line":"#26262B","edge":"#3C3C44","ink":"#F7F8FC","muted":"#B7B9C4","dim":"#94969F","accent":"#9DA8FF","accent2":"#5CE1FF","grad1":"#8F6BFF","grad2":"#4D8BFF","grad3":"#3DD6FF","glow":"120,110,255","on-grad":"#000000","green":"#3DFFA8","gold":"#FFD23D","red":"#FF6B81"},
    "light":{"bg":"#F3F5FB","surface":"#FFFFFF","raised":"#FFFFFF","field":"#EEF1F9","line":"#DCE1F0","edge":"#C3CAE0","ink":"#0D1124","muted":"#48506F","dim":"#5F6786","accent":"#4A2FC9","accent2":"#00739A","grad1":"#6A3DF0","grad2":"#2E68F0","grad3":"#0097C4","glow":"106,61,240","on-grad":"#FFFFFF","green":"#08704B","gold":"#8A6400","red":"#B01538"}},
    "aurora":{"name":"Aurora","note":"green and red of the polar lights","dark":{"bg":"#000000","surface":"#0B0B0D","raised":"#0A0A0C","field":"#070708","line":"#26262B","edge":"#3C3C44","ink":"#F7F8FC","muted":"#B7B9C4","dim":"#94969F","accent":"#5CFFB0","accent2":"#FF7584","grad1":"#3DFFA0","grad2":"#F2D25A","grad3":"#FF3D5E","glow":"61,255,160","on-grad":"#000000","green":"#3DFFA8","gold":"#FFD23D","red":"#FF6B81"},
    "light":{"bg":"#F3F5FB","surface":"#FFFFFF","raised":"#FFFFFF","field":"#EEF1F9","line":"#DCE1F0","edge":"#C3CAE0","ink":"#0D1124","muted":"#48506F","dim":"#5F6786","accent":"#00784A","accent2":"#B51C38","grad1":"#00B86E","grad2":"#D99A12","grad3":"#E0244A","glow":"0,184,110","on-grad":"#FFFFFF","green":"#08704B","gold":"#8A6400","red":"#B01538"}},
    "orchid":{"name":"Orchid","note":"","dark":{"bg":"#000000","surface":"#131316","raised":"#1D1D22","field":"#0F0F12","line":"#2E2E35","edge":"#3B3B43","ink":"#F4F4F6","muted":"#B0B0B9","dim":"#92929B","accent":"#EBA8E4","accent2":"#A7CBF4","grad1":"#F0A8DC","grad2":"#C9B6EF","grad3":"#A6CCF5","glow":"235,168,228","on-grad":"#17161C","green":"#7DCB9C","gold":"#E6C170","red":"#F28B82"},
    "light":{"bg":"#F4F3F7","surface":"#FFFFFF","raised":"#FFFFFF","field":"#F0EEF4","line":"#DCD8E3","edge":"#C5C0CE","ink":"#1D1B22","muted":"#5D5967","dim":"#706C7A","accent":"#A23A98","accent2":"#2F6CAE","grad1":"#EE9AD5","grad2":"#BEA5EE","grad3":"#94BFF2","glow":"162,58,152","on-grad":"#1D1B22","green":"#1E7A47","gold":"#8A6300","red":"#B42318"}},
    "ocean":{"name":"Ocean","note":"","dark":{"bg":"#000000","surface":"#131316","raised":"#1D1D22","field":"#0F0F12","line":"#2E2E35","edge":"#3B3B43","ink":"#F4F4F6","muted":"#B0B0B9","dim":"#92929B","accent":"#8CCBF2","accent2":"#8EE3D8","grad1":"#8EE3D8","grad2":"#8FC9F4","grad3":"#A7B5F7","glow":"140,203,242","on-grad":"#17161C","green":"#7DCB9C","gold":"#E6C170","red":"#F28B82"},
    "light":{"bg":"#F4F3F7","surface":"#FFFFFF","raised":"#FFFFFF","field":"#F0EEF4","line":"#DCD8E3","edge":"#C5C0CE","ink":"#1D1B22","muted":"#5D5967","dim":"#706C7A","accent":"#1D6FA6","accent2":"#0E726D","grad1":"#7FDCCF","grad2":"#86C1F0","grad3":"#9FAEF5","glow":"29,111,166","on-grad":"#1D1B22","green":"#1E7A47","gold":"#8A6300","red":"#B42318"}},
    "forest":{"name":"Forest","note":"","dark":{"bg":"#000000","surface":"#131316","raised":"#1D1D22","field":"#0F0F12","line":"#2E2E35","edge":"#3B3B43","ink":"#F4F4F6","muted":"#B0B0B9","dim":"#92929B","accent":"#9FDBB0","accent2":"#C4E59A","grad1":"#C4E59A","grad2":"#92D7AE","grad3":"#7FC8C8","glow":"159,219,176","on-grad":"#17161C","green":"#7DCB9C","gold":"#E6C170","red":"#F28B82"},
    "light":{"bg":"#F4F3F7","surface":"#FFFFFF","raised":"#FFFFFF","field":"#F0EEF4","line":"#DCD8E3","edge":"#C5C0CE","ink":"#1D1B22","muted":"#5D5967","dim":"#706C7A","accent":"#2C7A4D","accent2":"#4D6E12","grad1":"#B7DE86","grad2":"#83D0A2","grad3":"#6FC0C0","glow":"44,122,77","on-grad":"#1D1B22","green":"#1E7A47","gold":"#8A6300","red":"#B42318"}},
    "ember":{"name":"Ember","note":"","dark":{"bg":"#000000","surface":"#131316","raised":"#1D1D22","field":"#0F0F12","line":"#2E2E35","edge":"#3B3B43","ink":"#F4F4F6","muted":"#B0B0B9","dim":"#92929B","accent":"#F6B48C","accent2":"#FAD08A","grad1":"#FAD08A","grad2":"#F6A88C","grad3":"#EE91AE","glow":"246,180,140","on-grad":"#17161C","green":"#7DCB9C","gold":"#E6C170","red":"#F28B82"},
    "light":{"bg":"#F4F3F7","surface":"#FFFFFF","raised":"#FFFFFF","field":"#F0EEF4","line":"#DCD8E3","edge":"#C5C0CE","ink":"#1D1B22","muted":"#5D5967","dim":"#706C7A","accent":"#AF4E1C","accent2":"#8F5D00","grad1":"#F9C576","grad2":"#F59A7E","grad3":"#EC84A3","glow":"175,78,28","on-grad":"#1D1B22","green":"#1E7A47","gold":"#8A6300","red":"#B42318"}},
    "graphite":{"name":"Graphite","note":"","dark":{"bg":"#000000","surface":"#131316","raised":"#1D1D22","field":"#0F0F12","line":"#2E2E35","edge":"#3B3B43","ink":"#F4F4F6","muted":"#B0B0B9","dim":"#92929B","accent":"#C5CAD6","accent2":"#A9BCD8","grad1":"#E6E7EC","grad2":"#C9CCD5","grad3":"#AEB4C1","glow":"197,202,214","on-grad":"#17161C","green":"#7DCB9C","gold":"#E6C170","red":"#F28B82"},
    "light":{"bg":"#F4F3F7","surface":"#FFFFFF","raised":"#FFFFFF","field":"#F0EEF4","line":"#DCD8E3","edge":"#C5C0CE","ink":"#1D1B22","muted":"#5D5967","dim":"#706C7A","accent":"#3F4655","accent2":"#3B5A88","grad1":"#DDDFE5","grad2":"#C3C7D0","grad3":"#A9AFBC","glow":"63,70,85","on-grad":"#1D1B22","green":"#1E7A47","gold":"#8A6300","red":"#B42318"}}};
  /* the first visit gets the colours of the logo, and so does the demo: the app itself starts with others */
  try { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify({ mode: DEF.mode, palette: DEF.palette, v: 2 })); } catch (e) { /* blocked */ }
  function read() {
    var t = null; try { t = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { /* blocked or damaged */ }
    t = t && typeof t === "object" ? t : {}; var own = t.own && Array.isArray(t.own.c) && t.own.c.length === 3 && t.own.c.every(function (c) { return /^#[0-9a-f]{6}$/i.test(c); }) ? t.own : null;
    var r = { mode: /^(dark|light|system)$/.test(t.mode) ? t.mode : DEF.mode, palette: P[t.palette] || (t.palette === "own" && own) ? t.palette : DEF.palette }; if (own) r.own = own; return r;
  }
  /* a gradient that somebody made in the demo: its three colours, on the ground of the app's own palettes. Buttons and links are
     made lighter or darker until they can be read */
  function colours(t, m) {
    if (t.palette !== "own") return P[t.palette][m];
    var base = P[t.own.look === "neon" ? "cherenkov" : "orchid"][m], c = {}, k; for (k in base) c[k] = base[k];
    var rgb = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }, lum = function (v) { v = v.map(function (x) { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
    var clear = function (h) { var v = rgb(h), to = m === "dark" ? 255 : 0, b = lum(rgb(base.bg)), i, l; for (i = 0; i < 20; i++) { l = lum(v); if ((Math.max(l, b) + .05) / (Math.min(l, b) + .05) >= 5) break; v = v.map(function (x) { return x + (to - x) * .1; }); } return "#" + v.map(function (x) { return ("0" + Math.round(x).toString(16)).slice(-2); }).join(""); };
    c.grad1 = t.own.c[0]; c.grad2 = t.own.c[1]; c.grad3 = t.own.c[2]; c.accent = clear(c.grad1); c.accent2 = clear(c.grad3); c.glow = rgb(c.grad1).join(", "); return c;
  }
  function shade(t) { return t.mode === "system" ? (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : t.mode; }
  function paint() {
    var t = read(), m = shade(t), c = colours(t, m), k;
    for (k in c) root.style.setProperty("--" + k, c[k]);
    root.setAttribute("data-mode", m); root.setAttribute("data-palette", t.palette);
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute("content", c.bg);
    calls.forEach(function (fn) { fn(t, m); });
  }
  function set(v) {
    var t = read(); if (v.mode) t.mode = v.mode; if (P[v.palette]) t.palette = v.palette; t.v = 2;
    try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) { DEF = t; }
    paint();
  }
  window.SiteTheme = { all: P, now: function () { var t = read(); return colours(t, shade(t)); }, read: read, shade: function () { return shade(read()); }, set: set, on: function (fn) { calls.push(fn); fn(read(), shade(read())); } };
  paint();
  window.addEventListener("storage", function (e) { if (e.key === KEY || e.key === null) paint(); });
  if (window.matchMedia) { var q = matchMedia("(prefers-color-scheme: light)"); if (q.addEventListener) q.addEventListener("change", paint); }
})();
