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
/*@include store.js*/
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
  var NEON = /*__GLASS__*/"";

  /* the landscape at the foot of every page: ridges that fade into mist, each one hiding what is behind it.
     Drawn once per palette as an SVG, so it costs nothing to scroll over. */
  var RIDGES = [
    "M0 214L70 168L118 190L196 112L262 168L318 138L402 206L470 158L540 196L610 128L690 190L748 160L836 214L900 176L960 204V420H0Z",
    "M0 262L84 220L150 250L236 186L300 236L352 206L436 262L520 172L604 246L660 216L742 268L820 210L890 252L960 226V420H0Z",
    "M0 318L96 276L170 306L270 250L352 304L430 272L524 322L622 262L700 310L786 280L870 322L960 288V420H0Z",
    "M0 372L120 338L216 362L330 322L446 368L560 332L668 370L780 336L872 366L960 346V420H0Z"];
  /* the ascent line, on the highest summit of the second ridge; the ridges in front hide its foot (src/lib/logo.json) */
  var LAND_ROUTE = /*__LAND_ROUTE__*/"";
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
  var MARK = /*__MARK__*/"none";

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

/*@include motion.js*/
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
    reports: { name: "Problem reports", hosts: ["__REPORT_HOST__"], gets: "what you write in a report to the maker of SciAscent, only when you press Send", used: "Report a problem" },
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
/*@include desk.js*/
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
