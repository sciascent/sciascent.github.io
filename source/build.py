#!/usr/bin/env python3
"""Build the SciAscent site (the pages the Android app serves from assets/site/).

Each suite page is one HTML file: a shell (src/shell.html) with a bottom bar, the backup sheet and
live sync, plus every app of the suite embedded as a string and opened in its own frame. Apps are
plain HTML files in src/apps/<suite>/<app>.html, so they can also be opened on their own.

src/glass.css (the design layer) goes into suite-theme.js, and the list of suites and apps below goes into
suite-link.js, which lets the apps find each other, share projects and pass work on.

Which apps a person sees is chosen in Main, under Settings; those in MUST are always there. A suite with apps in two groups gets a
line between them in its bar.

Usage:
  python build.py                 # build into dist/site
  python build.py --out DIR       # somewhere else
  python build.py --check         # build, then report sizes and missing files
"""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "tools"))
import mollight  # noqa: E402  the light on the structures

SRC = ROOT / "src"
VERSION = "5.10.1"

ICONS = json.loads((SRC / "nav-icons.json").read_text(encoding="utf-8"))
ICONS.update({
    "protocols": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/><path d="M15 4h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M8.5 11l1.5 1.5L13 9.5"/><path d="M8.5 16.5h7"/></svg>',
    "pipelines": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="5.5" r="2"/><circle cx="5.5" cy="18.5" r="2"/><circle cx="18.5" cy="12" r="2"/><path d="M7.5 5.5h5a2 2 0 0 1 2 2v2.5"/><path d="M7.5 18.5h5a2 2 0 0 0 2-2V14"/><path d="M12.6 10.6l1.9 1.4-1.9 1.4"/></svg>',
    "calc": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v6.5L4.6 17.4A2.4 2.4 0 0 0 6.7 21h10.6a2.4 2.4 0 0 0 2.1-3.6L15 9.5V3"/><path d="M8 3h8"/><path d="M7 15h10"/></svg>',
    "assays": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V4"/><path d="M4 20h16"/><path d="M6 17c3-1 4-8 7-9.5S18 7 20 6.5"/><circle cx="8" cy="14.5" r=".9"/><circle cx="12" cy="9" r=".9"/><circle cx="16.5" cy="7.6" r=".9"/></svg>',
    "deadlines": '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8.6 15.3l2.4 2.4 4.6-4.6"/></svg>',
    "inventory": '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>',
})

# id, label, backup file name, storage keys, prefixes, reminder id, group, extra. sync: the stored keys to follow when another app changes them
SUITES = [
    {"id": "lab-notebook", "title": "Lab notebook", "short": "Notebook", "apps": [
        dict(id="log", label="Log", file="research-log", keys=["researchlog.v1"], reminder="research-log"),
        dict(id="ideas", label="Ideas", file="idea-board", keys=["ideaboard.v1"], reminder="idea-board"),
        dict(id="protocols", label="Protocols", file="protocols", keys=["protocols.v1"], reminder="protocols"),
        dict(id="pipelines", label="Pipelines", file="pipelines", keys=["pipelines.v1"], reminder="pipelines"),
        dict(id="deadlines", label="To do", file="deadline-tracker", keys=["deadlines.v1"], reminder="deadline-radar", sync=["deadlines.v1", "researchlog.v1"]),
    ]},
    {"id": "literature-hub", "title": "Literature hub", "short": "Literature", "apps": [
        dict(id="papers", label="Papers", file="paper-library", keys=["paperlib.v1", "net.mailto"], reminder="paper-library-live", sync=["paperlib.v1"]),
        dict(id="radar", label="Radar", file="literature-radar", keys=["litradar.v1", "net.mailto"], reminder="lit-radar", sync=["litradar.v1"]),
        dict(id="graph", label="Topics", sync=["paperlib.v1"]),
        dict(id="citations", label="Citations", file="citation-tracker", keys=["citedash.v1", "net.mailto"], reminder="cite-dash", sync=["citedash.v1"]),
    ]},
    {"id": "hpc-workbench", "title": "Workbench", "short": "Workbench", "groups": {"compute": {"label": "HPC"}, "bench": {"label": "Lab"}}, "apps": [
        dict(id="jobs", label="Tracker", file="hpc-tracker", keys=["hpctracker.v1", "hpctracker.sync"], reminder="hpc-tracker", group="compute"),
        dict(id="scripts", label="Job scripts", file="job-script-generator", keys=["bench.jobPresets", "jobscripts.v1"], group="compute", sync=["bench.jobPresets"]),
        dict(id="bench", label="Benchmarks", file="benchmark-log", keys=["benchlog.v1", "benchlog.sync"], reminder="benchmark-log", group="compute"),
        dict(id="commands", label="Commands", file="command-vault", keys=["cmdvault.v1", "cmdvault.sort"], reminder="command-vault", group="compute", sync=["cmdvault.v1"]),
        dict(id="calc", label="Calculators", file="calculators", keys=["benchcalc.v1"], group="bench"),
        dict(id="assays", label="Assays", file="assay-fits", keys=["assays.v1"], reminder="assays", group="bench"),
        dict(id="inventory", label="Inventory", file="inventory", keys=["inventory.v1"], reminder="inventory", group="bench"),
    ]},
    {"id": "structure-studio", "title": "Structure studio", "short": "Structures", "shared": {"3DMOL": "vendor/3dmol-min.js"}, "apps": [
        dict(id="viewer", label="Viewer", file="structure-viewer", keys=["structviewer.prefs", "structlib.v1"], sync=[]),
        dict(id="qmmm", label="QM/MM", file="qmmm", keys=["qmmm.prefs"], sync=[]),
        dict(id="watch", label="Watcher", file="structure-watcher", keys=["structwatch.v1"], reminder="structure-watcher"),
    ]},
    {"id": "paper-kit", "title": "Paper kit", "short": "Paper kit", "apps": [
        dict(id="schemes", label="Schemes", file="mechanism-scheme-editor", keys=[], prefixes=["mech."]),
        dict(id="plots", label="Plot guide"),
        dict(id="journals", label="Journals", file="journal-selector", keys=["bench.journals"], search="jr-q"),
    ]},
]

PICKS = {
    "jobs": {"all": '#chips [data-f="all"]', "allocs": '.tab[data-view="allocs"]'},
    "log": {"meetings": '#tabs [data-tab="meetings"]'},
    "ideas": {"spark": '#tabs [data-stage="spark"]', "explore": '#tabs [data-stage="explore"]', "doing": '#tabs [data-stage="doing"]', "done": '#tabs [data-stage="done"]'},
    "deadlines": {"todos": '#tabs [data-tab="todos"]', "dates": '#tabs [data-tab="dates"]'},
    "inventory": {"expiring": '#chips [data-f="expiring"]', "low": '#chips [data-f="low"]', "boxes": '#tabs [data-tab="boxes"]'},
    "protocols": {"runs": '#tabs [data-tab="runs"]'},
    "pipelines": {"runs": '#tabs [data-tab="runs"]'},
}

# Where a problem report goes (src/lib/report.js): the relay of relay/worker.js, which keeps the key for the private repository.
# NAME.ACCOUNT.workers.dev, as Cloudflare calls the Worker. This is the only place that has the address.
REPORTS = "https://report.sciascent.workers.dev"

# Hosts the apps may contact. The Content-Security-Policy below lets the browser itself refuse
# everything else, whatever the code tries; suite-theme.js adds the switches and the log.
CONNECT = ["https://api.crossref.org", "https://api.openalex.org",
           "https://search.rcsb.org", "https://data.rcsb.org", "https://files.rcsb.org", "https://models.rcsb.org",
           "https://rest.uniprot.org", "https://alphafold.ebi.ac.uk", "https://pubchem.ncbi.nlm.nih.gov",
           "https://api.github.com",          # only after someone connects GitHub (suite-github.js)
           REPORTS,          # only when someone presses Send in a report
           "https://sciascent.github.io"]     # version.json, once a day: is there a newer version (lib/update.js)
CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; "
       "connect-src 'self' " + " ".join(CONNECT) + " data: blob:; worker-src 'self' blob:; "
       "frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'")
CSP_META = f'<meta http-equiv="Content-Security-Policy" content="{CSP}">'


# name and colour of each app, used by the hub and the Connect sheet (Main has the same)
NAMES = {
    "log": ("Research log", "--t-blue"), "ideas": ("Idea board", "--t-violet"),
    "protocols": ("Protocols", "--t-green"), "pipelines": ("Pipelines", "--t-teal"), "deadlines": ("To do", "--t-gold"),
    "papers": ("Paper library", "--t-sky"), "graph": ("Topic map", "--t-pink"), "radar": ("Literature radar", "--t-teal"), "citations": ("Citation tracker", "--t-violet"),
    "jobs": ("HPC tracker", "--t-green"), "scripts": ("Job script generator", "--t-sky"), "bench": ("Benchmark log", "--t-teal"),
    "commands": ("Command vault", "--t-gold"), "calc": ("Calculators", "--t-sky"), "assays": ("Assay fitting", "--t-pink"),
    "inventory": ("Inventory", "--t-gold"), "viewer": ("Structure viewer", "--t-sky"), "qmmm": ("QM/MM region builder", "--t-violet"),
    "watch": ("Structure watcher", "--t-teal"), "plots": ("Python plot guide", "--t-sky"), "schemes": ("Mechanism scheme editor", "--t-pink"),
    "journals": ("Journal selector", "--t-gold"),
}

# what each app is for, in the popup that chooses which apps are shown
ABOUT = {
    "log": "Notes, results, decisions and meetings", "ideas": "What you could do next", "deadlines": "To-dos from meetings, emails and conversations, and deadlines",
    "protocols": "Step by step, with a checklist and timers for each run",
    "pipelines": "Computational pipelines, stage by stage, with a run for each system",
    "papers": "References by DOI or title", "graph": "Papers and topics as a network", "radar": "New papers on your topics and by authors you follow", "citations": "Your citations and h-index",
    "jobs": "Calculations and hours on your clusters", "scripts": "Job scripts for your clusters", "bench": "Speed of each system and machine", "commands": "Commands worth keeping",
    "calc": "Solutions, kinetics, energies", "assays": "Standard curves and kinetics from your data", "inventory": "Stock, boxes and expiry dates",
    "viewer": "Proteins and molecules in 3D", "qmmm": "QM regions and their input files", "watch": "New entries in the PDB and UniProt",
    "schemes": "Reaction mechanisms, drawn", "plots": "Pick a plot, get its Python code", "journals": "Where to submit",
}
# these stay on, because other parts of the toolkit write into them or read from them
MUST = {
    "log": "Every app can add an entry here", "ideas": "Every app can add an idea here", "deadlines": "Every app can add a to-do or a deadline here",
    "papers": "Shared papers, the radar and the topic map save here",
}

# the card classes used across the apps; $CARDS in src/glass.css
CARDS = (".card,.dl,.entry,.acard,.paper,.job,.alloc,.item,.panel,.setup,.block,.rung,.work,.bkapp,.info,.infobox,.bk-row,.cmd,"
         ".prot,.run:not(button),.inv,.fitcard,.calc-card,.appbtn,.suite,.cc:not(span),.model,.step:not(button),.tpl,.res,.arow,.par,.out,.chartbox")


def glass_css():
    """src/glass.css with its shorthands expanded and the icon set (src/lib/icons.json) added."""
    icons = json.loads((SRC / "lib" / "icons.json").read_text(encoding="utf-8"))
    rules = []
    for name, d in icons.items():
        svg = ("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='1.8' "
               f"stroke-linecap='round' stroke-linejoin='round'>{d}</svg>")
        svg = svg.replace("#", "%23").replace("<", "%3C").replace(">", "%3E")
        rules.append(f'.i-{name}{{--i:url("data:image/svg+xml,{svg}")}}')
    folder = next(r for r in rules if r.startswith(".i-folder{"))
    rules.append(":root{" + folder.split("{", 1)[1].replace("--i:", "--i-folder:"))
    css = (SRC / "glass.css").read_text(encoding="utf-8")
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = css.replace("$ICONS", "\n".join(rules)).replace("$CARDS", f":is({CARDS})").replace("\u00a7", "html[data-look]")
    return "\n".join(line for line in css.splitlines() if line.strip())


LOGO = json.loads((SRC / "lib" / "logo.json").read_text(encoding="utf-8"))


def mark_mask():
    """The mark as a CSS url(), one colour, to be used as a mask."""
    x, y, w, h = LOGO["box"]
    svg = (f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='{x} {y} {w} {h}'><g stroke='#000' stroke-width='{LOGO['stroke']}' stroke-linejoin='round'>"
           f"<path d='{LOGO['cap']}'/></g><path d='{LOGO['cut']}'/></svg>")
    return 'url("data:image/svg+xml,' + svg.replace("#", "%23").replace("<", "%3C").replace(">", "%3E") + '")'


def suite_marks():
    """What suite-link.js needs to draw the suites' marks: the shared range, and each suite's object and colours."""
    m = json.loads((SRC / "lib" / "suite-marks.json").read_text(encoding="utf-8"))
    return {"box": " ".join(str(v) for v in LOGO["box"]), "stroke": LOGO["stroke"], "range": LOGO["range"], "route": LOGO["route"],
            "suites": {"main": {"cap": LOGO["cap"], "c": ["var(--t-grad1)", "var(--t-grad2)", "var(--t-grad3)"]}, **{k: {"cap": v["cap"], "c": v["colours"]} for k, v in m.items()}}}


def mark_svg():
    """The mark inline: snow in the text colour, mountains in the palette's gradient."""
    x, y, w, h = LOGO["box"]
    return (f'<svg class="mark" viewBox="{x} {y} {w} {h}" aria-hidden="true"><defs><linearGradient id="mk" gradientUnits="userSpaceOnUse" x1="13" y1="58" x2="106" y2="76">'
            '<stop offset="0" stop-color="var(--t-grad1)"/><stop offset=".48" stop-color="var(--t-grad2)"/><stop offset="1" stop-color="var(--t-grad3)"/></linearGradient></defs>'
            f'<g stroke-width="{LOGO["stroke"]}" stroke-linejoin="round"><path d="{LOGO["cap"]}" fill="currentColor" stroke="currentColor"/><path d="{LOGO["range"]}" fill="url(#mk)" stroke="url(#mk)"/></g><path d="{LOGO["route"]}" fill="currentColor"/></svg>')


def js(obj):
    """JSON safe to put inside a <script> element."""
    return json.dumps(obj, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


THEME_TAG = '<script src="suite-theme.js" data-suite-theme></script>'
LINK_TAG = '<script src="suite-link.js"></script>'
INCLUDE = re.compile(r"/\*@include ([\w.-]+)\*/")


def app_html(suite, app):
    p = SRC / "apps" / suite / f"{app}.html"
    if not p.exists():
        raise SystemExit(f"missing app file: {p}")
    html = p.read_text(encoding="utf-8")
    html = re.sub(r"<html([^>]*)>", rf'<html\1 data-app="{app}">', html, count=1)
    html = html.replace(THEME_TAG, THEME_TAG + "\n" + LINK_TAG, 1)
    if LINK_TAG not in html:
        raise SystemExit(f"{p}: the suite-theme.js script tag is missing")
    # shared code for the version 2 apps: /*@include app-kit.js*/ inside a <style> or <script>
    html = INCLUDE.sub(lambda m: (SRC / "lib" / m.group(1)).read_text(encoding="utf-8"), html)
    return html.replace("/*__PROJECT_MAP__*/", project_map())


def project_map():
    """The network behind Main's map and the topic map."""
    return (SRC / "project-map.js").read_text(encoding="utf-8").replace('/*__HUB_ROUTE__*/""', json.dumps(LOGO["hubRoute"]))


def add_csp(html):
    """Give a page the CSP (once), right after <meta charset>."""
    if 'http-equiv="Content-Security-Policy"' in html:
        return re.sub(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">', CSP_META, html, count=1)
    return re.sub(r'(<meta charset="utf-8">)', r"\1\n" + CSP_META, html, count=1)


def build_suite(s):
    shell = (SRC / "shell.html").read_text(encoding="utf-8")
    apps, backup, sync, search = [], [], {}, {}
    for a in s["apps"]:
        html = app_html(s["id"], a["id"])
        apps.append({"id": a["id"], "label": a["label"], "html": html,
                     "group": a.get("group", ""), "icon": ICONS[a["id"]]})
        if a.get("file"):
            backup.append({"id": a["id"], "file": a["file"], "label": a["label"], "keys": a.get("keys", []),
                           "prefixes": a.get("prefixes", []), "reminder": a.get("reminder", "")})
        if a.get("file") or a.get("sync"):
            sk = a.get("sync", a.get("keys", []))
            if sk or a.get("prefixes"):
                sync[a["id"]] = {"keys": [k for k in sk if k != "cmdvault.sort"], "prefixes": a.get("prefixes", [])}
        if a.get("search"):
            search[a["id"]] = a["search"]
    shared = {k: (SRC / v).read_text(encoding="utf-8") for k, v in s.get("shared", {}).items()}
    if "3DMOL" in shared:
        shared["3DMOL"] = mollight.apply(shared["3DMOL"])
    out = shell
    rep = {
        "{{ID}}": s["id"], "{{TITLE}}": s["title"], "{{CSP}}": CSP_META,
        "{{HUB_GLYPH}}": js('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6.500" cy="6.500" r="2.500"/><circle cx="17.500" cy="6.500" r="2.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="17.500" cy="17.500" r="2.500"/></svg>'),
        "{{SUITE}}": js({"id": s["id"], "title": s["title"]}),
        "{{SHARED}}": js(shared), "{{APPS}}": js(apps),
        "{{BACKUP_APPS}}": js(backup), "{{SYNC}}": js(sync), "{{SEARCH}}": js(search), "{{PICKS}}": js(PICKS),
    }
    # APPS last: app HTML may contain text that looks like a placeholder
    for k in [k for k in rep if k != "{{APPS}}"] + ["{{APPS}}"]:
        if k not in out:
            raise SystemExit(f"placeholder {k} missing from shell.html")
        out = out.replace(k, rep[k])
    return out


def registry():
    """What Main needs to know about each suite and app (written into it)."""
    out = []
    for s in SUITES:
        out.append({"id": s["id"], "title": s["title"], "short": s["short"], "groups": s.get("groups", {}), "apps": [
            {"id": a["id"], "label": a["label"], "name": NAMES[a["id"]][0], "color": NAMES[a["id"]][1], "icon": ICONS[a["id"]],
             "about": ABOUT[a["id"]], "must": MUST.get(a["id"], ""), "group": a.get("group", "")} for a in s["apps"]]})
    return out


# stays on each device when several are kept the same: how a list is sorted, how the viewer looks, what was open last
HERE_ONLY = {"cmdvault.sort", "structviewer.prefs", "qmmm.prefs", "mech.last", "net.mailto"}


def sync_apps():
    """What suite-github.js keeps the same on several devices: the stored keys of each app, by backup file."""
    out = [{"suite": "control-center", "suiteTitle": "Main", "file": "settings", "label": "Projects and settings", "keys": ["controlcenter.v1", "suite.apps", "suite.me", "net.mailto"], "prefixes": [], "not": []}]
    for s in SUITES:
        for a in s["apps"]:
            keys, pre = [k for k in a.get("keys", []) if k not in HERE_ONLY], a.get("prefixes", [])
            if a.get("file") and (keys or pre):
                out.append({"suite": s["id"], "suiteTitle": s["title"], "file": a["file"], "label": NAMES[a["id"]][0], "keys": keys, "prefixes": pre, "not": sorted(HERE_ONLY)})
    return out


def build(out):
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for f in (SRC / "static").iterdir():
        if f.is_dir():
            shutil.copytree(f, out / f.name)
        else:
            shutil.copy2(f, out / f.name)
    theme = INCLUDE.sub(lambda m: (SRC / "lib" / m.group(1)).read_text(encoding="utf-8"), (SRC / "suite-theme.js").read_text(encoding="utf-8"))
    link = INCLUDE.sub(lambda m: (SRC / "lib" / m.group(1)).read_text(encoding="utf-8"), (SRC / "suite-link.js").read_text(encoding="utf-8"))
    if '/*__GLASS__*/""' not in theme or "/*__REGISTRY__*/[]" not in link:
        raise SystemExit("a placeholder is missing from suite-theme.js or suite-link.js")
    for text, mark in ((theme, "__REPORT_HOST__"), (link, "__REPORT_URL__"), (link, "__VERSION__")):
        if mark not in text:
            raise SystemExit(f"the placeholder {mark} is missing from suite-theme.js or lib/report.js")
    theme = theme.replace("__REPORT_HOST__", REPORTS.split("//")[1])
    link = link.replace("__REPORT_URL__", REPORTS + "/").replace("__VERSION__", VERSION)
    (out / "suite-theme.js").write_text(theme.replace('/*__GLASS__*/""', json.dumps(glass_css(), ensure_ascii=False)).replace('/*__MARK__*/"none"', json.dumps(mark_mask())).replace('/*__LAND_ROUTE__*/""', json.dumps(LOGO["landRoute"])), encoding="utf-8")
    (out / "suite-link.js").write_text(link.replace("/*__REGISTRY__*/[]", json.dumps(registry(), ensure_ascii=False)).replace("/*__MARKS__*/{}", json.dumps(suite_marks())), encoding="utf-8")
    shutil.copy2(SRC / "suite-photos.js", out / "suite-photos.js")
    shutil.copy2(SRC / "suite-structures.js", out / "suite-structures.js")
    work = (SRC / "suite-work.js").read_text(encoding="utf-8")          # the QM/MM chemistry comes with it: it writes the input files too
    (out / "suite-work.js").write_text(INCLUDE.sub(lambda m: (SRC / "lib" / m.group(1)).read_text(encoding="utf-8"), work), encoding="utf-8")
    gh = (SRC / "suite-github.js").read_text(encoding="utf-8")          # with the files it places in the repository
    if "/*__REPO_FILES__*/{}" not in gh:
        raise SystemExit("the placeholder for the repository files is missing from suite-github.js")
    repo = {f.relative_to(SRC / "repo").as_posix(): f.read_text(encoding="utf-8") for f in sorted((SRC / "repo").rglob("*")) if f.is_file() and "__pycache__" not in f.parts}
    gh = INCLUDE.sub(lambda m: (SRC / "lib" / m.group(1)).read_text(encoding="utf-8"), gh).replace("/*__SYNC_APPS__*/[]", json.dumps(sync_apps(), ensure_ascii=False))
    (out / "suite-github.js").write_text(gh.replace("/*__REPO_FILES__*/{}", json.dumps(repo, ensure_ascii=False)), encoding="utf-8")
    shutil.copytree(SRC / "vendor" / "ocr", out / "ocr")          # reads the text in a picture, on the device
    if (SRC / "fonts").exists():
        shutil.copytree(SRC / "fonts", out / "fonts")
    for s in SUITES:
        (out / f"{s['id']}.html").write_text(build_suite(s), encoding="utf-8")
    cc = (SRC / "control-center.html").read_text(encoding="utf-8")
    if "/*__PROJECT_MAP__*/" not in cc:
        raise SystemExit("the placeholder for project-map.js is missing from control-center.html")
    if "/*__IMPORT__*/" not in cc:
        raise SystemExit("the placeholder for import.js is missing from control-center.html")
    cc = INCLUDE.sub(lambda m: (SRC / "lib" / m.group(1)).read_text(encoding="utf-8"), cc)
    cc = cc.replace("/*__IMPORT__*/", (SRC / "import.js").read_text(encoding="utf-8"))
    cc = cc.replace("__VERSION__", VERSION).replace("{{MARK}}", mark_svg()).replace("/*__PROJECT_MAP__*/", project_map())
    (out / "control-center.html").write_text(add_csp(cc), encoding="utf-8")
    (out / "index.html").write_text(add_csp((out / "index.html").read_text(encoding="utf-8")).replace("{{MARK}}", mark_svg()), encoding="utf-8")
    # the watcher on its own (older links point here)
    (out / "structure-watcher.html").write_text(add_csp(app_html("structure-studio", "watch")), encoding="utf-8")
    sw = (out / "suite-sw.js").read_text(encoding="utf-8")
    (out / "suite-sw.js").write_text(re.sub(r'const CACHE="[^"]*"', f'const CACHE="suites-{VERSION}"', sw), encoding="utf-8")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=ROOT / "dist" / "site", help="output folder (default dist/site)")
    ap.add_argument("--check", action="store_true", help="report file sizes after building")
    a = ap.parse_args()
    out = build(a.out)
    if a.check:
        for f in sorted(out.glob("*.html")):
            print(f"{f.stat().st_size/1024:9.1f} KB  {f.name}")
    print(f"built SciAscent {VERSION} into {out}")


if __name__ == "__main__":
    sys.exit(main())
