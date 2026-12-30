"""Holding a finger on something opens what can be done with it, in every app; calculations and benchmarks are grouped by what
they share; and job scripts can be kept.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_hold.py
"""
import asyncio, json, os, random, sys, time
from pathlib import Path
from playwright.async_api import async_playwright
from unfold import unfold

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
HERE = Path(__file__).resolve().parents[1]
SEED = json.loads((HERE / "out/seed.json").read_text())
bad = 0


def check(ok, what, more=""):
    global bad
    bad += not ok
    print("ok  " if ok else "FAIL", what, "" if ok else more, flush=True)


def jobs():
    """three mutants, two substrates, three replicas; windows of a path; and one of its own"""
    now, H, L = int(time.time() * 1000), 3600000, []; random.seed(3)
    add = lambda name, **k: L.append({"id": f"j{len(L)}", "added": now - H * len(L), "submitted": now - 30 * H, "name": name, "status": "done", "proj": "", "hpc": "", "cluster": "mycluster", "soft": "GROMACS", "type": "", "jobid": str(9000 + len(L)), "seg": None, "nodes": 1, "cores": 32, "gpus": 1, "start": now - 9 * H, "end": now - H, "wall": 48, "done": None, "target": None, "unit": "", "rate": None, "path": "", "notes": "", "updated": now - H, **k})
    for m in ("S130A", "D176N", "WT"):
        for s in ("sub4", "sub8"):
            for r in (1, 2, 3): add(f"cut_{m}_{s}_r{r}", status=random.choice(["done", "running", "failed"]))
    for w in range(9, 14): add(f"Acylation, QM/MM MD window {w}", soft="CP2K")
    add("PET tetramer DFT scan", soft="Gaussian"); return {"jobs": L, "allocs": []}


def bench():
    now, L = int(time.time() * 1000), []
    def b(sys_, atoms, perf, **k): L.append({"id": f"b{len(L)}", "added": now - len(L), "updated": now, "sys": sys_, "atoms": atoms, "dt": 2, "soft": "GROMACS", "ver": "2024.3", "cluster": "mycluster", "part": "gpu", "nodes": 1, "cores": 32, "gpus": 1, "ranks": 1, "omp": 32, "perf": perf, "date": "2026-12-20", "flags": "", "notes": "", "proj": "", **k})
    b("Lysozyme in water", 35120, 412); b("Lysozyme in water", 35120, 297, nodes=2, cores=256, gpus=None); b("lyso_big_nodes", 35120, 186, cores=128, gpus=None); b("Lipase in octane", 182400, 96); b("Lipase in octane", None, 44, nodes=4, cores=512, gpus=None); b("Active site", 148, 320, soft="Gaussian", unit="steps", gpus=None, cores=64, dt=None)
    return {"runs": L, "targets": {}}


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])

        async def phone(data):
            c = await b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True, service_workers="block"); p = await c.new_page(); p.errs = []; p.say = [None]
            p.on("pageerror", lambda e: p.errs.append(str(e)[:300])); p.on("dialog", lambda d: asyncio.ensure_future(d.accept(p.say[0] if p.say[0] is not None else d.default_value or "")))
            await p.goto(BASE + "index.html"); await p.evaluate("d=>{localStorage.clear();for(const k in d)localStorage.setItem(k,typeof d[k]==='string'?d[k]:JSON.stringify(d[k]))}", {**data, "suite.apps": '{"off":{},"at":1}'}); p.cd = await c.new_cdp_session(p); return p

        async def finger(p, x, y, ms=560):
            await p.cd.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); await p.wait_for_timeout(ms); await p.cd.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); await p.wait_for_timeout(280)

        async def hold(p, loc):
            await loc.scroll_into_view_if_needed(); await p.wait_for_timeout(350); q = await loc.bounding_box(); await finger(p, q["x"] + min(q["width"] / 2, 120), q["y"] + min(q["height"] / 2, 30))

        async def app(p, url):
            await p.goto("about:blank"); await p.goto(BASE + url.replace("#", ".html#")); await p.wait_for_timeout(1300)
            for f in p.frames:
                if f != p.main_frame and await (await f.frame_element()).evaluate("e=>e.classList.contains('on')"): return f

        OPEN = "[...document.querySelectorAll('.lk-pop button')].map(b=>b.textContent.trim())"
        p = await phone(SEED)
        for url, sel, more in [("lab-notebook#log", "article", 3), ("lab-notebook#ideas", ".card", 3), ("lab-notebook#protocols", "article", 3), ("lab-notebook#deadlines", "article", 3), ("literature-hub#papers", "article", 3), ("literature-hub#radar", "article", 2), ("literature-hub#citations", "article", 1),
                               ("hpc-workbench#jobs", "article", 4), ("hpc-workbench#bench", "article", 3), ("hpc-workbench#commands", "article", 3), ("hpc-workbench#assays", "article", 2), ("hpc-workbench#inventory", "article", 3), ("structure-studio#watch", "article", 2)]:
            f = await app(p, url); await unfold(f); L = f.locator(sel + ":visible")      # a long list starts folded
            if not await L.count(): check(False, url, "nothing to hold"); continue
            await hold(p, L.first); items = await f.evaluate(OPEN); where = await f.evaluate("(()=>{const r=document.querySelector('.lk-pop')?.getBoundingClientRect();return r?[r.left>=0,r.right<=innerWidth,r.top>=0,r.bottom<=innerHeight]:[]})()")
            danger = [i for i, x in enumerate(items) if x.startswith("Delete")]; check(len(items) >= more and all(where) and (not danger or danger[0] >= len(items) - len(danger)), f"{url}: {len(items)} options, on the screen, what deletes at the end", [items, where])
            await p.keyboard.press("Escape"); await p.wait_for_timeout(150); check(not await f.evaluate("SuiteLink.held()"), "   and it closes")
        # a short tap is still a tap, and a finger that moves scrolls
        f = await app(p, "lab-notebook#log"); L = f.locator("article:visible").first; q = await L.bounding_box(); await finger(p, q["x"] + 60, q["y"] + 20, 90); check(not await f.evaluate(OPEN), "a tap opens nothing by itself")
        await p.cd.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 200, "y": 500}]})
        for k in range(8): await p.cd.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 200, "y": 500 - 12 * k}]}); await p.wait_for_timeout(70)
        await p.cd.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); await p.wait_for_timeout(200); check(not await f.evaluate(OPEN), "a finger that scrolls opens nothing")
        await p.goto(BASE + "control-center.html#today"); await p.wait_for_timeout(1500); await unfold(p); await hold(p, p.locator("#v-today .row").first); check(len(await p.evaluate(OPEN)) >= 1, "a row of Today", await p.evaluate(OPEN)); await p.keyboard.press("Escape")
        # deleting can be taken back
        J = "JSON.parse(localStorage.getItem('hpctracker.v1')).jobs.length"; f = await app(p, "hpc-workbench#jobs"); n = await f.evaluate(J); await hold(p, f.locator("article:visible").first); await f.click(".lk-pop button.dang"); await p.wait_for_timeout(400); m = await f.evaluate(J); u = [x for x in p.frames if await x.locator("text=Undo").count()]
        if u: await u[0].locator("text=Undo").first.click(); await p.wait_for_timeout(300)
        check(m == n - 1 and await f.evaluate(J) == n, "deleting from there, and taking it back", [n, m, len(u)])
        check(not p.errs, "no errors", p.errs[:3]); await p.context.close()

        # ---------------------------------------------------------------- groups
        p = await phone({"hpctracker.v1": jobs(), "benchlog.v1": bench()}); f = await app(p, "hpc-workbench#jobs"); await f.click('.chip[data-f="all"]'); await p.wait_for_timeout(300)
        G = await f.evaluate("[...document.querySelectorAll('.ghd')].map(h=>h.innerText.replace(/\\s+/g,' ').trim())"); T = " / ".join(G); check(3 <= len(G) <= 9 and "PET tetramer" not in T.split("/")[0] and any("window" in g.lower() or "Acylation" in g for g in G) and any("cut" in g for g in G), "similar calculations are together", G)
        g = f.locator(".ghd").first; await hold(p, g); items = await f.evaluate(OPEN); check(len(items) >= 3, "a group has options of its own", items); await p.keyboard.press("Escape"); await p.wait_for_timeout(150)
        n0 = await f.locator("article:visible").count(); await f.locator(".ghd").first.click(); await p.wait_for_timeout(250); check(await f.locator("article:visible").count() != n0, "a tap folds it or opens it")
        f = await app(p, "hpc-workbench#bench"); G = await f.evaluate("[...document.querySelectorAll('.ghd')].map(h=>h.innerText.replace(/\\s+/g,' ').trim())"); check(len(G) == 2 and G[0].startswith("Gaussian") and G[1].startswith("GROMACS"), "benchmarks of different programs are apart", G)
        await f.evaluate("Groups.get('benchlog.groups').pick('atoms')"); G = await f.evaluate("[...document.querySelectorAll('.ghd')].map(h=>h.innerText.replace(/\\s+/g,' ').trim())"); check(len(G) == 4 and "35,120" in G[1] and "3" == G[1][-1] and "not known" in G[3], "those of the same number of atoms are together, whatever their names", G)
        await f.evaluate("Groups.get('benchlog.groups').pick('system')"); G = await f.evaluate("[...document.querySelectorAll('.ghd')].map(h=>h.innerText.replace(/\\s+/g,' ').trim())"); check(len(G) == 3 and any("35,120" in g for g in G), "and by system: by name or by atoms", G)
        await f.click("#planGo"); await f.fill("#pAtoms", "60000"); await f.fill("#pNs", "500"); await p.wait_for_timeout(300); t = await f.inner_text("#pOut"); check("60" in t or "days" in t or " d" in t, "a run can be planned from its number of atoms", t[:200])
        check(not p.errs, "no errors", p.errs[:3]); await p.context.close()

        # ---------------------------------------------------------------- job scripts that are kept
        p = await phone({k: v for k, v in SEED.items() if k != "jobscripts.v1"}); f = await app(p, "hpc-workbench#scripts"); KEPT = "JSON.parse(localStorage.getItem('jobscripts.v1')||'{\"items\":[]}').items"
        await f.select_option("#js-sw", "gromacs"); await f.fill("#js-name", "lysozyme"); p.say[0] = "Lysozyme, 300 K"; await f.click("#js-keep"); await p.wait_for_timeout(200); L = await f.evaluate(KEPT); check(len(L) == 1 and L[0]["name"] == "Lysozyme, 300 K" and "mdrun" in L[0]["text"] and L[0]["set"]["sw"] == "gromacs", "Keep puts the script in the list", L)
        await f.fill("#js-nodes", "4"); check("Keep changes" in await f.inner_text("#js-keep"), "it says when the form has changed since"); await f.click("#js-keep"); L = await f.evaluate(KEPT); check(len(L) == 1 and "--nodes=4" in L[0]["text"], "and keeps the change in the same one")
        await f.click("#js-edit"); t = await f.input_value("#js-hand"); await f.fill("#js-hand", t + "# by hand\n"); await f.click("#js-keep"); L = await f.evaluate(KEPT); check(L[0]["hand"] and L[0]["text"].endswith("# by hand\n"), "the text can be changed by hand")
        await f.select_option("#js-preset", "Generic PBS"); await p.wait_for_timeout(150); check("#PBS" in await f.inner_text("#js-out") and await f.is_hidden("#js-hand"), "a preset starts a new one"); await f.click("#kept [data-go]"); await p.wait_for_timeout(200); check((await f.input_value("#js-hand")).endswith("# by hand\n") and await f.input_value("#js-nodes") == "4", "opened again it is as it was")
        await hold(p, f.locator("#kept .kr").first); items = await f.evaluate(OPEN); check(any("Connect" in x for x in items) and items[-1] == "Delete", "holding it: connect, rename, track, delete", items); await p.keyboard.press("Escape")
        i = L[0]["id"]; await p.goto("about:blank"); await p.goto(BASE + "hpc-workbench.html?load=kept:" + i + "#scripts"); await p.wait_for_timeout(1500); f = [x for x in p.frames if x != p.main_frame and await x.query_selector("#js-hand")][0]; check((await f.input_value("#js-hand")).endswith("# by hand\n"), "from search or the map it opens at that script")
        check(not p.errs, "no errors", p.errs[:3]); await b.close()
    print("\nall good" if not bad else f"\n{bad} to look at"); sys.exit(bool(bad))


asyncio.run(main())
