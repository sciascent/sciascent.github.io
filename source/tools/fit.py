"""Fit the built pages to one kind of device, for desktop/stage.py --mac and web/stage.py.

build.py makes one set of pages (dist/site), and those are what the Android app and the Windows app show, unchanged. A Mac and an iPhone
need a few of them a little different: a script of their own at the end of suite-theme.js, which every page and every app in it loads
first, and some sentences that name Android or Windows. Each change names the exact text it replaces and how often that is there. If the
pages have moved on, this stops and says which change to look at again, so nothing is ever left half fitted.
"""
from pathlib import Path


def fit(site, edits, layer=None):
    """edits: (file, old, new) or (file, old, new, how often old is in the file). layer: a script that suite-theme.js ends with"""
    for e in edits:
        name, old, new = e[:3]; want = e[3] if len(e) > 3 else 1
        f = Path(site) / name; text = f.read_text(encoding="utf-8"); n = text.count(old)
        if n != want:
            raise SystemExit(f"{name}: this should be there {want} time(s) and is there {n}. Change it in the list of edits as well:\n  {old[:200]}")
        f.write_text(text.replace(old, new), encoding="utf-8")
    if layer:
        f = Path(site) / "suite-theme.js"; f.write_text(f.read_text(encoding="utf-8").rstrip() + "\n" + Path(layer).read_text(encoding="utf-8"), encoding="utf-8")
