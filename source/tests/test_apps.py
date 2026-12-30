"""Choosing the apps (Settings, first start, older data), the pop-up that leads from one app to the others, and the topic map.

  python tools/serve.py --root dist/site --port 8765 &
  python tools/seed.py --out out/seed.json
  python tests/test_apps.py
"""
import asyncio
import json
import os
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
BASE, FAIL = os.environ.get("BASE", "http://127.0.0.1:8765"), []
SEED = json.loads((HERE / "out/seed.json").read_text())
LIB = "JSON.parse(localStorage.getItem('paperlib.v1'))"


def ok(what, good, more=""):
    print("ok  " if good else "FAIL", what, "" if good else str(more)[:600]); good or FAIL.append(what)


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)

        async def page(seed, wide=False):
            c = await b.new_context(viewport={"width": 1280, "height": 800} if wide else {"width": 412, "height": 915}, reduced_motion="reduce", has_touch=not wide, is_mobile=not wide)
            await c.route("**/*", lambda r: r.continue_() if r.request.url.startswith(("http://127", "data:", "blob:")) else r.abort())
            p = await c.new_page(); p.errs = []; p.on("pageerror", lambda e: p.errs.append(str(e)[:300]))
            p.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            await p.goto(BASE + "/index.html"); await p.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,s[k])}", seed); return p

        async def open_(p, where, wait=1300):
            await p.goto("about:blank"); await p.goto(f"{BASE}/{where}"); await p.wait_for_timeout(wait)
            f = await p.query_selector("iframe.on"); return await f.content_frame() if f else None

        nav = "[...document.querySelectorAll('#nav [data-id]')].map(b=>b.dataset.id)"
        for wide in (False, True):
            side = "computer" if wide else "phone"
            # ---------------- Settings
            p = await page(SEED, wide); await open_(p, "control-center.html")
            await p.click("#setBtn"); await p.click("#stApps"); await p.wait_for_timeout(300)
            box = await p.evaluate("""[...document.querySelectorAll('.lk-apps input')].map(x=>[x.value,x.checked,x.disabled])""")
            ok(f"{side}: one checkbox for each app, the planner is not among them", len(box) == 22 and "plans" not in [x[0] for x in box] and "graph" in [x[0] for x in box], box)
            ok(f"{side}: four are always on", sorted(x[0] for x in box if x[2]) == ["deadlines", "ideas", "log", "papers"] and all(x[1] for x in box), box)
            ok(f"{side}: the buttons are in view", await p.evaluate("(()=>{const r=document.querySelector('.lk-apps [data-ok]').getBoundingClientRect();return r.top>0&&r.bottom<=innerHeight})()"))
            for x in ("jobs", "bench", "citations", "schemes", "plots", "journals"): await p.locator(f".lk-apps label:has([value={x}])").click()
            ok(f"{side}: counted while choosing", "16 of 22" in await p.locator(".lk-apps [data-n]").inner_text()); await p.click(".lk-apps [data-ok]"); await p.wait_for_timeout(400)
            ok(f"{side}: Settings says how many", "16 of 22" in await p.locator("#stApps").inner_text())
            ok(f"{side}: nothing was erased", await p.evaluate("!!localStorage.getItem('hpctracker.v1')&&!!localStorage.getItem('benchlog.v1')"))
            await open_(p, "hpc-workbench.html"); ok(f"{side}: the suite has only what is on", await p.evaluate(nav) == ["scripts", "commands", "calc"] or not {"jobs", "bench"} & set(await p.evaluate(nav)), await p.evaluate(nav))
            await p.click("#nav .hub"); await p.wait_for_timeout(300)
            seen = await p.evaluate("[...document.querySelectorAll('.lk-hub [data-suite]')].map(b=>b.dataset.suite)"); ok(f"{side}: and so has the pop-up, without the empty suite", "paper-kit" not in seen and "hpc-workbench" in seen, seen)
            await p.click(".lk-hub [data-lx]"); await open_(p, "control-center.html"); await p.click("#setBtn"); await p.click("#stApps"); await p.locator(".lk-apps label:has([value=jobs])").click(); await p.keyboard.press("Escape"); await p.wait_for_timeout(200)
            ok(f"{side}: leaving without saving changes nothing", await p.evaluate("!SuiteApps.has('jobs')")); ok(f"{side}: no errors", not p.errs, p.errs); await p.context.close()

            # ---------------- the pop-up
            p = await page(SEED, wide); await open_(p, "literature-hub.html#papers"); await open_(p, "lab-notebook.html#log"); await p.click("#nav .hub"); await p.wait_for_timeout(300)
            fits = await p.evaluate("(()=>{const d=document.querySelector('.lk-hub'),s=d.querySelector('.lk-in')||d;return [d.scrollHeight<=d.clientHeight+1,s.scrollHeight<=s.clientHeight+1]})()"); ok(f"{side}: all of it without scrolling", all(fits), fits)
            small = await p.evaluate("[...document.querySelectorAll('.lk-hub button')].filter(b=>b.offsetParent&&(b.getBoundingClientRect().height<%d)).map(b=>[b.textContent.trim(),b.getBoundingClientRect().height])" % (28 if wide else 40)); ok(f"{side}: everything in it is easy to hit", not small, small)
            what = await p.evaluate("[...document.querySelectorAll('.lk-hub button:not([data-lx])')].map(b=>b.textContent.trim())"); ok(f"{side}: a search, Main and the suites, and nothing else", what == ["Main", "Notebook", "Literature", "Workbench", "Structures", "Paper kit"] and await p.locator(".lk-hub :is(select,input)").count() == 1, what)
            ok(f"{side}: the suite you are in is marked", await p.evaluate("[...document.querySelectorAll('.lk-hub [aria-current]')].map(b=>b.dataset.suite).join()") == "lab-notebook")
            await p.click(".lk-hub [data-suite=lab-notebook]"); await p.wait_for_timeout(200); ok(f"{side}: tapping it goes back to where you were", not await p.locator(".lk-hub").count() and p.url.endswith("#log"), p.url); await p.click("#nav .hub"); await p.wait_for_timeout(200)
            await p.click(".lk-hub [data-suite=literature-hub]"); await p.wait_for_timeout(1300); ok(f"{side}: a suite opens with the app that was open last", p.url.endswith("literature-hub.html#papers"), p.url); await p.click("#nav .hub"); await p.wait_for_timeout(200); await p.click(".lk-hub [data-suite=paper-kit]")
            await p.wait_for_timeout(1500); ok(f"{side}: into another suite with it", p.url.endswith("paper-kit.html#schemes") and (await p.evaluate(nav))[:2] == ["schemes", "plots"], p.url)
            await p.click("#nav .hub"); await p.click(".lk-hub [data-go=today]"); await p.wait_for_timeout(1200); ok(f"{side}: and to Main", "control-center.html" in p.url, p.url); ok(f"{side}: no errors", not p.errs, p.errs); await p.context.close()

        # ---------------- first start, and what an older version left
        p = await page({}); await open_(p, "control-center.html"); ok("first start: asks once which apps", await p.locator(".lk-apps").count() == 1)
        await p.locator(".lk-apps label:has([value=inventory])").click(); await p.click(".lk-apps [data-ok]"); await p.wait_for_timeout(300); await open_(p, "control-center.html"); ok("and keeps the answer", not await p.locator(".lk-apps").count() and await p.evaluate("!SuiteApps.has('inventory')&&SuiteApps.shown()===21")); await p.context.close()
        old = {k: v for k, v in SEED.items() if k != "suite.apps"}
        for kind, gone in (("comp", ["assays", "inventory"]), ("exp", ["jobs", "scripts", "bench", "commands", "qmmm"]), ("hybrid", [])):
            p = await page({**old, "suite.profile": json.dumps({"kind": kind, "at": 1}), "scriptplans.v1": '{"plans":[{"id":"q","name":"old.py"}]}', "suite.lab-notebook.tab": "plans"}); await open_(p, "control-center.html")
            ok(f"an older '{kind}' choice carries on", not await p.locator(".lk-apps").count() and sorted(await p.evaluate("Object.keys(SuiteApps.key()?Object.fromEntries(SuiteApps.key().split(',').map(k=>[k,1])):{})")) == sorted(gone))
            await open_(p, "lab-notebook.html"); ok("  the notebook opens where the planner was, and its data is left alone", await p.locator("iframe.on").count() == 1 and "plans" not in await p.evaluate(nav) and await p.evaluate("localStorage.getItem('scriptplans.v1').includes('old.py')") and not p.errs, p.errs); await p.context.close()

        # ---------------- the topic map
        p = await page(SEED); f = await open_(p, "literature-hub.html#graph", 2500)
        n = await f.evaluate("[__map.nodes.filter(n=>n.type==='project').length,__map.nodes.filter(n=>n.type==='item').length,__map.links.length]"); ties = await p.evaluate(LIB + ".papers.reduce((s,x)=>s+(x.tags||[]).length,0)")
        ok("seven topics, twelve papers, a line for each topic of a paper", n == [7, 12, ties], [n, ties])
        # by hand: a paper dragged onto a topic
        g = await f.evaluate("(()=>{const r=document.querySelector('#pmap canvas').getBoundingClientRect();return [r.x,r.y]})()"); at = lambda q: f.evaluate("id=>__map.screen(id)", q)
        await f.evaluate("document.querySelector('[data-kind=loose]').getAttribute('aria-pressed')"); a1, t1 = await at("p|p12"), await at("t|enzyme kinetics")
        if a1:
            await p.mouse.move(g[0] + a1[0], g[1] + a1[1]); await p.mouse.down(); await p.mouse.move(g[0] + (a1[0] + t1[0]) / 2, g[1] + (a1[1] + t1[1]) / 2, steps=8); await p.wait_for_timeout(150); t1 = await at("t|enzyme kinetics"); await p.mouse.move(g[0] + t1[0], g[1] + t1[1], steps=8); await p.wait_for_timeout(200); await p.mouse.up(); await p.wait_for_timeout(500)
        ok("a paper dropped on a topic is connected to it", await p.evaluate(LIB + ".papers.find(x=>x.id==='p12').tags.join()") == "Enzyme kinetics", [a1, t1])
        await f.evaluate("__map.focus('p|p12')"); await p.wait_for_timeout(200); await f.click(".pm-panel [data-off]"); await p.wait_for_timeout(300); ok("and disconnected with the cross", await p.evaluate(LIB + ".papers.find(x=>x.id==='p12').tags.length") == 0)
        # a topic: new, renamed, deleted
        await f.click("#addBtn"); await f.fill("#tName", "PET"); await p.wait_for_timeout(150); await f.click("#tMatch"); count = await f.locator("#tCount").inner_text(); await f.click("#tForm [type=submit]"); await p.wait_for_timeout(400)
        have = await p.evaluate(LIB + ".papers.filter(x=>(x.tags||[]).includes('PET')).map(x=>x.id).sort()"); ok("a new topic takes the papers that match its name", have == ["p6", "p9"] and count == "2 papers", [have, count])
        await f.evaluate("__graph.openTopic('pet')"); await f.fill("#tName", "PET, films"); await f.click("#tForm [type=submit]"); await p.wait_for_timeout(400); lib = await p.evaluate(LIB)
        ok("renamed: in every paper, once, without the comma", sum("PET / films" in x.get("tags", []) for x in lib["papers"]) == 2 and not any("PET" in x.get("tags", []) for x in lib["papers"]) and sum(t["name"].startswith("PET / ") for t in lib["topics"]) == 1, lib["topics"])
        await f.evaluate("__graph.openTopic('pet / films')"); await f.fill("#tName", "Lipases"); await f.click("#tForm [type=submit]"); ok("no two topics with one name", "with that name" in await f.locator("#tHint").inner_text()); await f.click("#tDel"); await p.wait_for_timeout(400)
        ok("deleted: the papers stay", await p.evaluate(LIB + ".papers.length") == 12 and not await p.evaluate(LIB + ".papers.some(x=>(x.tags||[]).includes('PET / films'))")); await p.click(".sx-note button:has-text('Undo'), .sx-toast button:has-text('Undo'), button:has-text('Undo')") if await p.locator("button:has-text('Undo')").count() else await f.click("button:has-text('Undo')"); await p.wait_for_timeout(300)
        ok("and undone", await p.evaluate(LIB + ".papers.filter(x=>(x.tags||[]).includes('PET / films')).length") == 2)
        # the library beside it
        await p.click("#nav [data-id=papers]"); await p.wait_for_timeout(1000); L = await (await p.query_selector("iframe.on")).content_frame(); await L.evaluate("(()=>{const s=document.querySelector('#search');s.value='protein engineering';s.dispatchEvent(new Event('input',{bubbles:true}))})()"); await p.wait_for_timeout(300)
        ok("the library finds papers by topic", await L.locator("article.paper").count() == 2); await L.locator("article.paper [data-topic='Protein engineering']").first.click(); await p.wait_for_timeout(900)
        ok("a topic on a card opens the map there", p.url.endswith("#graph") and await f.evaluate("__map.selected&&__map.selected.title") == "Protein engineering", p.url)
        await p.click("#nav [data-id=papers]"); await p.wait_for_timeout(300); await L.evaluate("()=>{document.querySelector('article.paper [data-act=edit]').click()}"); was = await L.input_value("#fTopics"); await L.click("#tps [data-t='QM/MM']"); await L.fill("#fTopics", await L.input_value("#fTopics") + ", New one"); await L.click("#form [type=submit]"); await p.wait_for_timeout(300)
        await p.click("#nav [data-id=graph]"); await p.wait_for_timeout(500); ok("topics written in the library are on the map", await f.evaluate("__map.nodes.some(n=>n.title==='New one')&&__graph.topics().find(t=>t.key==='qm/mm').n===4"), was)
        await p.click("#nav .hub"); await p.fill(".lk-hub .lk-q", "polymer mod"); await p.wait_for_timeout(300); await p.locator(".lk-hub [data-hit]").first.click(); await p.wait_for_timeout(900); ok("search finds a topic and goes to it", await f.evaluate("__map.selected&&__map.selected.title") == "Polymer models", await f.evaluate("__map.selected&&__map.selected.title"))
        ok("no errors", not p.errs, p.errs); await p.context.close()
        # with a mouse: the right button opens what can be done, selects nothing, and Escape closes it
        p = await page(SEED, True); f = await open_(p, "literature-hub.html#graph", 3000); fb = await (await p.query_selector("iframe.on")).bounding_box(); g = await f.evaluate("(()=>{const r=document.querySelector('#pmap canvas').getBoundingClientRect();return [r.x,r.y]})()"); a1 = await f.evaluate("__map.screen('t|qm/mm')")
        await p.mouse.click(fb["x"] + g[0] + a1[0], fb["y"] + g[1] + a1[1], button="right"); await p.wait_for_timeout(300); had = await f.locator(".lk-pop button").count(), await f.evaluate("!!__map.selected"); await p.keyboard.press("Escape"); await p.wait_for_timeout(200)
        ok("right button: its options, nothing selected, Escape closes them", had == (3, False) and not await f.locator(".lk-pop[open]").count(), had); await p.context.close()
        # nothing yet
        p = await page({**SEED, "paperlib.v1": json.dumps({"collections": [{"id": "c1", "name": "PET hydrolases"}], "papers": [{"id": "a", "title": "One", "coll": "c1"}, {"id": "b", "title": "Two", "coll": ""}, None, {"id": "c"}]})}); f = await open_(p, "literature-hub.html#graph")
        await f.click("[data-start=colls]"); await p.wait_for_timeout(700); ok("a start from the collections", await f.evaluate("__graph.topics().map(t=>t.name+t.n).join()") == "PET hydrolases1" and not p.errs, p.errs); await p.context.close()
        p = await page({**SEED, "paperlib.v1": '{"papers":[],"collections":[]}'}); f = await open_(p, "literature-hub.html#graph"); ok("without papers it says where to begin", await f.locator("[data-start=papers]").count() == 1 and not p.errs, p.errs); await p.context.close()
        await b.close()
    print("all good" if not FAIL else f"{len(FAIL)} failed: " + "; ".join(FAIL)); raise SystemExit(1 if FAIL else 0)


asyncio.run(main())
