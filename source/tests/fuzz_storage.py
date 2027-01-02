"""Load every app (and Main) with malformed stored data and report crashes.

Each case writes one localStorage key, opens the app, waits and records page errors.
"""
import os
import asyncio, json, sys
from playwright.async_api import async_playwright

APPS = {
    ("lab-notebook", "log"): ("researchlog.v1", ["entries"]),
    ("lab-notebook", "ideas"): ("ideaboard.v1", None),
    ("lab-notebook", "protocols"): ("protocols.v1", ["protocols", "runs"]),
    ("lab-notebook", "pipelines"): ("pipelines.v1", ["pipelines", "runs"]),
    ("lab-notebook", "deadlines"): ("deadlines.v1", ["items", "todos"]),
    ("literature-hub", "papers"): ("paperlib.v1", ["papers", "collections"]),
    ("literature-hub", "graph"): ("paperlib.v1", ["papers", "collections", "topics"]),
    ("literature-hub", "radar"): ("litradar.v1", ["topics", "works", "gone"]),
    ("literature-hub", "citations"): ("citedash.v1", ["works", "snaps"]),
    ("hpc-workbench", "jobs"): ("hpctracker.v1", ["jobs", "allocs"]),
    ("hpc-workbench", "bench"): ("benchlog.v1", ["runs"]),
    ("hpc-workbench", "commands"): ("cmdvault.v1", ["cmds"]),
    ("hpc-workbench", "calc"): ("benchcalc.v1", ["compounds", "fav", "recent"]),
    ("hpc-workbench", "assays"): ("assays.v1", ["assays"]),
    ("hpc-workbench", "inventory"): ("inventory.v1", ["items", "boxes"]),
    ("hpc-workbench", "scripts"): ("jobscripts.v1", ["items"]),
    ("structure-studio", "viewer"): ("structlib.v1", ["items", "preps"]),
    ("structure-studio", "qmmm"): ("structlib.v1", ["preps", "items"]),
    ("structure-studio", "watch"): ("structwatch.v1", ["searches", "hits"]),
    ("paper-kit", "journals"): ("bench.journals", ["added", "deleted"]),
}


def variants(lists):
    out = [("not-json", "{oops"), ("empty-object", "{}"), ("array", "[]"), ("null", "null"), ("number", "42")]
    if lists is None:
        out += [("list-of-empty", "[{}]"), ("list-of-junk", '[null, 3, "x", {"id": 1}]')]
    else:
        out += [("lists-of-empty", json.dumps({k: [{}] for k in lists})),
                ("lists-of-junk", json.dumps({k: [None, 3, "x", {"id": 7, "title": None, "name": 5}] for k in lists})),
                ("lists-not-arrays", json.dumps({k: {"a": 1} for k in lists}))]
    return out


async def main(only):
    fails = []
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for (suite, app), (key, lists) in APPS.items():
            if only and app not in only:
                continue
            for name, val in variants(lists):
                ctx = await b.new_context()
                await ctx.add_init_script("""try{if(window.top===window&&!sessionStorage.s){localStorage.clear();localStorage.setItem('suite.apps','{"off":{},"at":1}');localStorage.setItem(%s,%s);sessionStorage.s=1}}catch(e){}""" % (json.dumps(key), json.dumps(val)))
                pg = await ctx.new_page()
                errs = []
                pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
                for url in (f"http://127.0.0.1:8765/{suite}.html#{app}", "http://127.0.0.1:8765/control-center.html"):
                    await pg.goto(url)
                    await pg.wait_for_timeout(900)
                    if "control-center" in url:
                        for v in ("search", "apps", "backup", "projects", "today"):
                            await pg.evaluate(f"location.hash='{v}'")
                            await pg.wait_for_timeout(250)
                        await pg.evaluate("document.querySelector('#q')&&(document.querySelector('#q').value='a',document.querySelector('#q').dispatchEvent(new Event('input')))")
                        await pg.wait_for_timeout(300)
                    where = "cc" if "control" in url else app
                    for e in errs:
                        fails.append(f"{app:10s} {name:16s} [{where}] {e}")
                    errs.clear()
                await ctx.close()
        await b.close()
    seen = set()
    for f in fails:
        if f not in seen:
            print(f)
            seen.add(f)
    print(f"{len(seen)} distinct failures")

asyncio.run(main(sys.argv[1:]))
