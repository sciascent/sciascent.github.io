#!/usr/bin/env python3
"""Build the live demo of the website (https://sciascent.github.io/demo/).

It is the app itself, the pages of build.py, with the invented data of tools/seed.py put in when
someone opens it. What differs from the pages in the installed apps:

  - demo.js fills the browser's storage with the demo data, dated from today, and refills it after
    12 hours or when the visitor asks. It never overwrites suite data that it did not put there itself
    (see `mine` in demo.js).
  - a page inside a frame of the website stays in that frame.
  - no connection to GitHub: a demo is no place to paste a key. The other lookups work.
  - no problem reports: they are for people who use the app, and the demo has a link to the issues of the repository.
  - no service worker and no web manifest, so nothing old is kept after an update.
  - PDB entry 1HVR comes along, kept in the structure viewer.
  - frame.js keeps focus and scrolling inside the frame, so that the page around the demo stays still. It also notes that somebody
    used the demo by hand, because then the tour of the website does not start it afresh.

lib/ gets the parts of the app that the figures of the home page use (steps, benchmarks, QM region) and
the invented benchmarks they work on.

Usage (from the source folder, in the repository of the website):
  python tools/web_demo.py --out ../demo
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
import build  # noqa: E402
import seed   # noqa: E402

LIBS = ["steps.js", "bench.js", "qmcore.js"]                # parts of the app that the figures of the website use as they are
PAGES = ["control-center", "lab-notebook", "literature-hub", "hpc-workbench", "structure-studio", "paper-kit"]
PDB = ROOT / "tools" / "data" / "1HVR.pdb"

DEMO_JS = r"""/* The live demo of sciascent.github.io: fills the app with invented data. Written by source/tools/web_demo.py. */
(function () {
  "use strict";
  var W = window, MARK = "demo.filled", HAND = "demo.touched", LIFE = 12 * 36e5, DAY = 864e5, VERSION = __VERSION__, T0 = __T0__, D0 = "__D0__", SEED = __SEED__, PDB = __PDB__;
  var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var stay = /^(suite\.theme$|demo\.|site\.)/;                    // the look, and what the website itself keeps

  /* the demo data were written on one day; here every date and time near it moves to today */
  function today(v, ms, days) {
    if (Array.isArray(v)) return v.map(function (x) { return today(x, ms, days); });
    if (v && typeof v === "object") { var o = {}; Object.keys(v).forEach(function (k) { o[k] = today(v[k], ms, days); }); return o; }
    if (typeof v === "number") return Math.abs(v - T0) < 420 * DAY ? v + ms : v;
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      var t = Date.parse(v + "T12:00Z"), t0 = Date.parse(D0 + "T12:00Z");
      return Math.abs(t - t0) < 420 * DAY ? new Date(t + days * DAY).toISOString().slice(0, 10) : v;
    }
    return v;
  }
  /* what is off for computational work and for the bench; the app itself has a checkbox for each */
  var OFF = { comp: ["protocols", "assays", "inventory"], exp: ["pipelines", "jobs", "scripts", "bench", "commands", "qmmm"], all: [] };
  function show(kind) { if (shown() === kind && get("suite.apps")) return; var off = {}; (OFF[kind] || []).forEach(function (id) { off[id] = 1; }); localStorage.setItem("suite.apps", JSON.stringify({ off: off, at: Date.now() })); }
  function shown() {
    var o = {}; try { o = JSON.parse(localStorage.getItem("suite.apps")).off || {}; } catch (e) { /* nothing chosen */ }
    var key = function (L) { return L.slice().sort().join(); }, now = key(Object.keys(o).filter(function (k) { return o[k]; })); return Object.keys(OFF).filter(function (k) { return key(OFF[k]) === now; })[0] || "";
  }
  /* the same moment as last time if that was just now: then only what was changed is written, and a page that is open has little to draw again */
  function fill(kind) {
    var now = Date.now(), m = null; try { m = JSON.parse(get(MARK)); } catch (e) { /* damaged */ } if (m && m.v === VERSION && now - m.at >= 0 && now - m.at < 8 * 6e4) now = m.at;
    var d = new Date(now), day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12), days = Math.round((day - Date.parse(D0 + "T12:00Z")) / DAY), k, i, old = [];
    for (i = 0; i < localStorage.length; i++) { k = localStorage.key(i); if (!stay.test(k) && !(k in SEED) && k !== "suite.apps") old.push(k); }
    old.forEach(function (x) { localStorage.removeItem(x); });
    for (k in SEED) { i = typeof SEED[k] === "string" ? SEED[k] : JSON.stringify(today(SEED[k], now - T0, days)); if (get(k) !== i) localStorage.setItem(k, i); }
    show(kind || "all"); localStorage.removeItem(HAND);
    localStorage.setItem(MARK, JSON.stringify({ at: now, v: VERSION }));
  }
  /* only an empty browser, or one that this demo filled, is filled */
  function mine() {
    if (get(MARK)) return true;
    try { for (var i = 0; i < localStorage.length; i++) if (!stay.test(localStorage.key(i))) return false; } catch (e) { return false; }
    return true;
  }
  function check() {
    var m = null; try { m = JSON.parse(get(MARK) || "null"); } catch (e) { /* damaged */ }
    if (!mine()) return;
    if (!m || m.v !== VERSION || Date.now() - m.at > LIFE) fill();
    /* the tour begins with fresh data and with everything in sight. What somebody changed by hand stays (frame.js notes that) */
    else if (/[?&]fresh=1/.test(location.search)) { if (get(HAND)) show("all"); else fill(); }
  }
  try { check(); } catch (e) { /* storage is blocked: the app opens empty */ }

  /* the coordinates of 1HVR, from this site */
  var structure = null;
  function ready() {
    if (!structure) structure = new Promise(function (ok) {
      (function wait(n) { if (W.SuiteStructures) ok(W.SuiteStructures); else if (n) setTimeout(wait, 50, n - 1); else ok(null); })(200);
    }).then(function (S) {
      if (!S) return ""; return S.has(PDB).then(function (y) { return y ? PDB : fetch("data/1HVR.pdb").then(function (r) { return r.text(); }).then(S.store); });
    }).catch(function () { return ""; });
    return structure;
  }
  if (/structure-studio\.html$/.test(location.pathname)) {
    ready();
    /* a private window of Safari keeps nothing, so there the coordinates come from the site each time they are asked for */
    document.addEventListener("load", function (e) {
      var S = null; try { S = e.target.tagName === "IFRAME" && e.target.contentWindow.SuiteStructures; } catch (x) { /* not one of ours */ }
      if (!S || S.demo) return; var kept = S.text; S.demo = true;
      S.text = function (id) { return Promise.resolve(kept(id)).catch(function () { return ""; }).then(function (t) { return t || (id === PDB ? fetch("data/1HVR.pdb").then(function (r) { return r.ok ? r.text() : ""; }).catch(function () { return ""; }) : ""); }); };
    }, true);
  }
  W.SciAscentDemo = { reset: function (kind) { if (mine()) { fill(kind); return true; } return false; }, show: show, shown: shown, ready: ready, structure: PDB };

  var css = document.createElement("style"); css.textContent = "#ghCard,[data-op=gh-connect],[data-report-box]{display:none!important}"; (document.head || document.documentElement).appendChild(css);
})();
"""


FRAME_JS = r"""/* Inside a page of the website, the app must not move that page. Written by source/tools/web_demo.py. */
(function () {
  "use strict";
  var top = null; try { top = window.top !== window && !window.top.SuiteLink && window.top.document ? window.top : null; } catch (e) { /* framed elsewhere */ }
  /* a real finger, mouse or key, and not the tour */
  function hand(e) { if (e.isTrusted && !(top && top.demoTouring)) try { if (!localStorage.getItem("demo.touched")) localStorage.setItem("demo.touched", "1"); } catch (x) { /* storage is blocked */ } }
  window.addEventListener("pointerdown", hand, true); window.addEventListener("keydown", hand, true);
  if (!top) return;
  var focus = HTMLElement.prototype.focus, into = Element.prototype.scrollIntoView;
  HTMLElement.prototype.focus = function (o) { if (top.demoTouring) return; focus.call(this, Object.assign({ preventScroll: true }, o)); };
  Element.prototype.scrollIntoView = function (o) {
    o = o && typeof o === "object" ? o : { block: o === false ? "end" : "start" };
    var y = top.scrollY, x = top.scrollX, el = this, b = this.parentElement;
    for (; b; b = b.parentElement) if (b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY)) break;
    if (!b) { b = document.scrollingElement; if (!b || b.scrollHeight <= b.clientHeight + 1) return; }
    var r = el.getBoundingClientRect(), q = b === document.scrollingElement ? { top: 0, height: innerHeight } : b.getBoundingClientRect(), m = parseFloat(getComputedStyle(el).scrollMarginTop) || 0, d;
    if (o.block === "center") d = r.top - q.top - (q.height - r.height) / 2; else if (o.block === "end") d = r.bottom - q.top - q.height;
    else if (o.block === "nearest") d = r.top < q.top ? r.top - q.top : r.bottom > q.top + q.height ? r.bottom - q.top - q.height : 0; else d = r.top - q.top - m;
    b.scrollBy({ top: d, behavior: o.behavior || "auto" }); top.scrollTo(x, y); void into;
  };
})();
"""


def benchmarks():
    """The invented benchmarks of the tests (two clusters, many sizes), with what the figure needs."""
    sys.path.insert(0, str(ROOT / "tests"))
    from big_data import machines
    return json.loads(machines()["benchlog.v1"])["runs"]


def swap(text, old, new, what, count=1):
    if old not in text:
        raise SystemExit(f"web_demo.py: could not find {what}; the source has changed, so look at this step again")
    return text.replace(old, new) if count == 0 else text.replace(old, new, count)


def demo_js():
    t0, d0 = seed.NOW, date.today().isoformat()
    data = seed.build()
    pdb = PDB.read_bytes().decode("utf-8")
    sid = "s" + hashlib.sha256(pdb.encode("utf-8")).digest()[:12].hex()
    item = {"id": sid, "name": "HIV-1 protease with an inhibitor (1HVR)", "fmt": "pdb", "size": len(pdb), "proj": "HIV protease", "notes": "", "atoms": 1890, "residues": 199, "chains": 2, "ligs": ["XK2"],
            "added": t0 - 5 * seed.DAY, "updated": t0 - 5 * seed.DAY}
    data["structlib.v1"] = {"items": [item], "preps": []}
    data["benchlog.v1"]["runs"] += benchmarks()
    data["structviewer.prefs"] = dict(data.get("structviewer.prefs") or {}, tip=1)          # no tip about the mouse, or about two fingers, on a screen that may be either
    js = DEMO_JS
    for k, v in {"__VERSION__": json.dumps(build.VERSION + "-2"), "__T0__": str(t0), "__D0__": d0, "__SEED__": json.dumps(data, ensure_ascii=False), "__PDB__": json.dumps(sid)}.items():
        js = js.replace(k, v, 1)
    return js


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=ROOT.parent / "demo", help="folder of the demo (default ../demo)")
    a = ap.parse_args()
    build.LINK_TAG += '<script src="frame.js"></script>'          # in every app, next to the script that ties them together
    build.CSP_META = build.CSP_META.replace(" https://api.github.com", "").replace(" " + build.REPORTS, "")
    with tempfile.TemporaryDirectory() as tmp:
        site = build.build(Path(tmp) / "site")
        for f in ["index.html", "structure-watcher.html", "suite-sw.js"] + [p.name for p in site.glob("*.webmanifest")]:
            (site / f).unlink()
        for f in site.glob("icons/*"):
            if not f.name.endswith("-192.png"):
                f.unlink()
        (site / "THIRD_PARTY_NOTICES.md").rename(site / "THIRD_PARTY_NOTICES.txt")          # GitHub Pages would turn .md into a page
        (site / "data").mkdir()
        shutil.copy2(PDB, site / "data" / PDB.name)
        (site / "demo.js").write_text(demo_js(), encoding="utf-8")
        (site / "frame.js").write_text(FRAME_JS, encoding="utf-8")
        (site / "lib").mkdir()
        for f in LIBS:
            shutil.copy2(build.SRC / "lib" / f, site / "lib" / f)
        few = [{k: r[k] for k in ("atoms", "dt", "soft", "ver", "cluster", "part", "nodes", "cores", "gpus", "ranks", "omp", "perf", "flags") if r.get(k)} for r in benchmarks()]
        (site / "lib" / "benchmarks.json").write_text(json.dumps(few, separators=(",", ":")), encoding="utf-8")
        link = (site / "suite-link.js").read_text(encoding="utf-8")
        link = swap(link, "try { if (W.top.document) return W.top; } catch (e) { /* framed elsewhere */ } return W; }",
                    "var w = W; try { while (w.parent !== w && w.parent.SuiteLink) w = w.parent; } catch (e) { /* framed elsewhere */ } return w; }", "topPage() in suite-link.js")
        (site / "suite-link.js").write_text(link, encoding="utf-8")
        for p in PAGES:
            f = site / f"{p}.html"
            t = f.read_text(encoding="utf-8")
            t = swap(t, '<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">\n<script src="demo.js"></script>\n<script src="frame.js"></script>', f"the head of {p}.html")
            t = re.sub(r'<link rel="manifest"[^>]*>\n?', "", t)
            t = swap(t, 'if("serviceWorker" in navigator&&', 'if(false&&', f"the service worker in {p}.html")
            t = t.replace("window.top.location.href=url", "window.parent.location.href=url")          # the watcher, inside its suite
            if p != "control-center":
                t = swap(t, '''.concat({icon:"info",label:"Report a problem",run:()=>window.SuiteLink.report({app:current?current.id:""})})''', "", f"the report in the menu of the Apps button of {p}.html")
            if p == "control-center":                    # the tour of the website walks on the project map, and the Backup tab says where it is
                t = swap(t, '"Hosted copy: back up by downloading"', '"Demo: nothing is backed up here"', "the title of the Backup tab")
                t = swap(t, 'This is a hosted copy without the backup server. Use <b>Download as one file</b> regularly; it restores here or on any other device. To get automatic dated backups, run the suites from a folder with <code class="mono" style="font-size:.82rem">serve_apps.py</code>.',
                         'This is the demo, so nothing is backed up. On your own device the app saves a dated copy to Documents/SciAscent by itself. <b>Download as one file</b> works here too, and SciAscent can restore that file.', "the text of the Backup tab")
                t = swap(t, 'let MAP=null, MAPGEN="";', 'let MAP=null, MAPGEN=""; window.demoMap=()=>MAP;', "the project map in control-center.html")
            if "api.github.com" in re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', t).group(1):
                raise SystemExit(f"{p}.html may still reach GitHub")
            if build.REPORTS in re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', t).group(1):
                raise SystemExit(f"{p}.html may still send reports")
            f.write_text(t, encoding="utf-8")
        keep = a.out / "index.html"                      # the page around the demo belongs to the website
        old = keep.read_bytes() if keep.exists() else None
        if a.out.exists():
            shutil.rmtree(a.out)
        shutil.copytree(site, a.out)
        if old:
            keep.write_bytes(old)
    print(f"built the demo of SciAscent {build.VERSION} into {a.out}")


if __name__ == "__main__":
    main()
