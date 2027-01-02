"""The links between apps: the Connect sheet in every app, projects, log entries that point back to
their source, the Apps sheet (search, focus project, quick add), and the hand-offs between suites.

  python tests/test_links.py [--base http://127.0.0.1:8765] [--seed out/seed.json]
"""
import argparse, asyncio, json, os
from playwright.async_api import async_playwright

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--base", default="http://127.0.0.1:8765")
ap.add_argument("--seed", default="out/seed.json")
a = ap.parse_args()
bad = []
# app: (suite, storage key, path to the list, can hold a project)
APPS = {"log": ("lab-notebook", "researchlog.v1", "entries", 1), "ideas": ("lab-notebook", "ideaboard.v1", "", 1),
        "protocols": ("lab-notebook", "protocols.v1", "protocols", 1), "pipelines": ("lab-notebook", "pipelines.v1", "pipelines", 1), "deadlines": ("lab-notebook", "deadlines.v1", "items", 1), "papers": ("literature-hub", "paperlib.v1", "papers", 1),
        "radar": ("literature-hub", "litradar.v1", "works", 0), "jobs": ("hpc-workbench", "hpctracker.v1", "jobs", 1), "bench": ("hpc-workbench", "benchlog.v1", "runs", 1),
        "commands": ("hpc-workbench", "cmdvault.v1", "cmds", 1), "assays": ("hpc-workbench", "assays.v1", "assays", 1), "inventory": ("hpc-workbench", "inventory.v1", "items", 1),
        "watch": ("structure-studio", "structwatch.v1", "hits", 0)}


def check(name, ok, extra=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({extra})" if extra else ""))
    if not ok:
        bad.append(name)


async def connect(f, card=None):
    """Connect, on a card: in view when it is the card's only icon, otherwise in its "more" menu."""
    for _ in range(6):                                              # a list starts folded, some in several levels
        if await f.locator("article:visible").count() or not await f.locator(".ghd[aria-expanded=false]:visible").count(): break
        await f.locator(".ghd[aria-expanded=false]:visible").first.click()
    c = card or f.locator("article:has([data-act=link])").first
    if await c.locator(".q-more").count():
        await c.locator(".q-more").click(); await f.locator(".lk-menu button", has_text="Connect").click()
    else:
        await c.locator("[data-act=link]").click()


async def main():
    seed = json.load(open(a.seed)); seed["suite.apps"] = '{"off":{},"at":1}'
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, has_touch=True)
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));sessionStorage.s=1}}catch(e){}" % json.dumps(seed))
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        f = pg.frame_locator("iframe.on")
        store = lambda k: pg.evaluate("k=>JSON.parse(localStorage.getItem(k)||'null')", k)

        for app, (suite, key, path, proj) in APPS.items():
            await pg.goto(f"{a.base}/{suite}.html#{app}"); await pg.wait_for_timeout(700)
            if app == "deadlines": await f.locator("[data-tab=dates]").click()
            await connect(f); await pg.wait_for_timeout(250)
            title = await f.locator(".lk-connect .lk-h b").inner_text()
            msg = title[:40]
            if proj:
                await f.locator(".lk-connect [data-proj]").select_option("Lipase MD"); await pg.wait_for_timeout(250)
                d = await store(key); L = d[path] if path else d
                n = sum(1 for x in L if x.get("proj") == "Lipase MD")
                rel = await f.locator(".lk-connect [data-hit]").count()
                check(f"{app}: put in a project", n >= 1 and rel >= 1, f"{msg}; {rel} related")
            if app != "log":
                n0 = len((await store("researchlog.v1"))["entries"])
                await f.locator(".lk-connect [data-a=log]").click(); await pg.wait_for_timeout(200)
                await f.locator(".lk-connect textarea").fill(f"Linked note from {app}")
                await f.locator(".lk-connect form [type=submit]").click(); await pg.wait_for_timeout(250)
                e = (await store("researchlog.v1"))["entries"]
                check(f"{app}: log entry with a link back", len(e) == n0 + 1 and e[-1].get("ref", {}).get("app") == app, str(e[-1].get("ref"))[:90])
            await f.locator(".lk-connect [data-lx]").first.click()

        # an app that was open while another one wrote must keep both changes
        await pg.goto(f"{a.base}/lab-notebook.html#log"); await pg.wait_for_timeout(900)
        chips = await f.locator(".refchip").count()
        check("the log shows the links", chips >= 10, f"{chips} chips")
        await pg.evaluate("suiteShow('ideas')"); await pg.wait_for_timeout(600)
        await connect(f); await f.locator(".lk-connect [data-a=log]").click(); await pg.wait_for_timeout(150)
        await f.locator(".lk-connect textarea").fill("Written while the log was open"); await f.locator(".lk-connect form [type=submit]").click(); await pg.wait_for_timeout(300)
        await f.locator(".lk-connect [data-lx]").first.click(); await pg.evaluate("suiteShow('log')"); await pg.wait_for_timeout(1500)
        check("an open log picks up entries from other apps", "Written while the log was open" in await f.locator("#list").inner_text())
        await f.locator(".refchip", has_text="Cutinase").first.click(); await pg.wait_for_timeout(1200)
        check("a link in the log opens its source in another suite", "hpc-workbench" in pg.url and "#" in pg.url, pg.url.split("/")[-1])

        # the Apps sheet
        await pg.goto(f"{a.base}/paper-kit.html#plots"); await pg.wait_for_timeout(700)
        await pg.click("nav .hub"); await pg.wait_for_timeout(300)
        await pg.fill(".lk-hub .lk-q", "imidazole"); await pg.wait_for_timeout(350)
        hits = await pg.locator(".lk-hub [data-hits] [data-hit]").count()
        await pg.locator(".lk-hub [data-hits] [data-hit]").first.click(); await pg.wait_for_timeout(1300)
        got = await f.locator("#search").input_value()
        check("search from any suite opens the item", hits >= 1 and "inventory" in pg.url and "midazole" in got, f"{hits} hits, {pg.url.split('/')[-1]}")
        await pg.evaluate("SuiteLink.setFocus('Esterase kinetics')")
        await pg.evaluate("suiteShow('jobs')"); await pg.wait_for_timeout(600); await f.locator("#fab").click(); await pg.wait_for_timeout(200)
        check("new items start in the project in focus", await f.locator("#jProj").input_value() == "Esterase kinetics")
        await f.locator("#jdlg [data-close]").first.click()

        # job script to tracker
        await pg.evaluate("suiteShow('scripts')"); await pg.wait_for_timeout(600)
        await f.locator("#js-name").fill("lipase_eq"); await f.locator("#js-time").fill("1-12:00:00"); await f.locator("#js-track").click(); await pg.wait_for_timeout(1500)
        j = (await store("hpctracker.v1"))["jobs"][-1]
        check("a job script goes to the tracker", j["name"] == "lipase_eq" and j["wall"] == 36 and j["cores"] == 16 and j["proj"] == "Esterase kinetics" and pg.url.endswith("#jobs"), f"wall {j['wall']} h, {j['cores']} cores")
        check("and shows there", "lipase_eq" in await f.locator("#jobs").inner_text())

        # reagents against the inventory
        await pg.goto(f"{a.base}/lab-notebook.html#protocols"); await pg.wait_for_timeout(700)
        await connect(f, f.locator(".prot", has_text="Esterase activity")); await f.locator(".lk-connect", has_text="Check stock").locator("[data-e='0']").click(); await pg.wait_for_timeout(250)
        t = await f.locator(".stkl").inner_text()
        check("protocol reagents are matched with the inventory", "Low" in t and "Not in the inventory" in t, t.replace("\n", " ")[:110])

        # a sheet left open in one app must not keep the dock hidden in the next
        await pg.goto(f"{a.base}/hpc-workbench.html#jobs"); await pg.wait_for_timeout(800); await f.locator("#fab").click(); await pg.wait_for_timeout(250)
        h1 = await pg.evaluate("document.documentElement.hasAttribute('data-sheet')"); await pg.evaluate("location.hash='bench'"); await pg.wait_for_timeout(700)
        h2 = await pg.evaluate("document.documentElement.hasAttribute('data-sheet')")
        check("the dock hides for a sheet and comes back in the next app", h1 and not h2)

        # project page
        await pg.goto(f"{a.base}/control-center.html#projects"); await pg.wait_for_timeout(1200)
        await pg.evaluate("showProject('lipase md')"); await pg.wait_for_timeout(300)
        t = await pg.locator("#v-projects").inner_text()
        for w in ("Bench", "Literature", "Calculations", "Research log", "Ideas and tools", "Deadlines"):
            check(f"project page gathers: {w}", w in t)
        check("no JavaScript errors", not errs, "; ".join(errs[:3]))
        await b.close()
    print("all good" if not bad else f"{len(bad)} failed: " + ", ".join(bad))
    raise SystemExit(1 if bad else 0)

asyncio.run(main())
