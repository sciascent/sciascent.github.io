"""The quiet interface hides nothing for good. In every app that draws cards, each action of a card is
either in view or in its "more" menu, and choosing it in the menu does what the button did. Also: the
magnifier opens the search box, a link that fills it brings it into view, and nothing overflows.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_tidy.py
"""
import asyncio
import json
import os
import sys
from pathlib import Path
from playwright.async_api import async_playwright
from unfold import unfold

BASE = "http://127.0.0.1:8765/"
SEED = json.load(open(Path(__file__).resolve().parents[1] / "out" / "seed.json"))
SEED["suite.apps"] = '{"off":{},"at":1}'
APPS = {"lab-notebook": ["log", "ideas", "protocols", "pipelines", "deadlines"], "literature-hub": ["papers", "radar", "graph", "citations"],
        "hpc-workbench": ["jobs", "bench", "commands", "calc", "assays", "inventory"], "structure-studio": ["watch"], "paper-kit": ["plots", "journals"]}
bad = 0


def check(ok, what, more=""):
    global bad
    bad += not ok
    print("ok  " if ok else "FAIL", what, "" if ok else more)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx = await b.new_context(viewport={"width": 360, "height": 780})
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));sessionStorage.s=1}}catch(e){}" % json.dumps(SEED))
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))

        async def app(suite, a, q=""):
            await pg.goto("about:blank")
            await pg.goto(f"{BASE}{suite}.html{q}#{a}")
            await pg.wait_for_timeout(700)
            f = await (await pg.query_selector("iframe.on")).content_frame(); await unfold(f); return f

        for suite, apps in APPS.items():
            for a in apps:
                f = await app(suite, a)
                r = await f.evaluate("""async () => {
                  const out = [], wait = ms => new Promise(r => setTimeout(r, ms)), seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' };
                  const cards = [...document.querySelectorAll('article')].filter(seen); let n = 0;
                  for (const c of cards.slice(0, 12)) {
                    const acts = [...c.querySelectorAll('button[data-act]')].filter(b => !b.disabled), more = c.querySelector('.q-more');
                    const hidden = acts.filter(b => !seen(b)); n += acts.length;
                    if (!hidden.length) continue;
                    if (!more || !seen(more)) { out.push('no menu for ' + hidden.map(b => b.dataset.act)); continue; }
                    more.click(); await wait(30);
                    const d = document.querySelector('.lk-menu[open]'); if (!d) { out.push('menu did not open'); continue; }
                    if (d.querySelectorAll('[data-i]').length < hidden.length) out.push('menu is missing an action of ' + c.dataset.id);
                    d.close(); await wait(60);
                  }
                  const w = document.documentElement.clientWidth;
                  return { cards: cards.length, acts: n, out: [...new Set(out)], over: document.scrollingElement.scrollWidth > w + 1, find: !!document.querySelector('.q-find'), box: !!document.querySelector('.wrap .search') };
                }""")
                check(not r["out"] and not r["over"], f"{a}: {r['cards']} cards, {r['acts']} actions, all in view or in the menu", str(r))
                if r["box"]:
                    v = await f.evaluate("""async () => { const s = document.querySelector('.wrap .search'), b = document.querySelector('.q-find'), vis = () => s.getBoundingClientRect().width > 0, a = vis(); b.click(); const c = vis(), foc = document.activeElement === s;
                      s.value = 'zzqq'; s.dispatchEvent(new Event('input', {bubbles: true})); const dot = document.documentElement.hasAttribute('data-filtered'); b.click(); return [a, c, foc, dot, vis(), s.value]; }""")
                    check(v == [False, True, True, True, False, ""], f"{a}: the magnifier opens the search box and closing clears it", str(v))

        # choosing an action in the menu does the same as its button
        f = await app("lab-notebook", "log")
        n0 = json.loads(await pg.evaluate("localStorage.getItem('researchlog.v1')"))
        first = await f.get_attribute("article:has(.i-pin)", "data-id")
        await f.click(f'article[data-id="{first}"] .q-more')
        await f.click('.lk-menu button:has-text("Pin")')
        await pg.wait_for_timeout(200)
        n1 = json.loads(await pg.evaluate("localStorage.getItem('researchlog.v1')"))
        get = lambda d: next(e for e in d["entries"] if e["id"] == first).get("pin")
        check(not get(n0) and get(n1), "pinning from the menu is stored")
        await f.click(f'article[data-id="{first}"] .body')
        check(await f.evaluate("document.querySelector('#dlg').open"), "a tap on an entry opens it")
        f = await app("lab-notebook", "deadlines")
        await f.click("[data-tab=dates]"); await unfold(f); await f.click("article .i-check")
        await pg.wait_for_timeout(200)
        check(any(i.get("done") for i in json.loads(await pg.evaluate("localStorage.getItem('deadlines.v1')"))["items"]), "a deadline is ticked with one tap")

        # a menu opened before the list was drawn again still works
        f = await app("hpc-workbench", "jobs")
        jobs0 = len(json.loads(await pg.evaluate("localStorage.getItem('hpctracker.v1')"))["jobs"])
        await f.click("article .q-more")
        await f.evaluate("document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))")
        await f.click('.lk-menu button:has-text("Edit")')
        await pg.wait_for_timeout(200)
        check(await f.evaluate("!!document.querySelector('dialog[open]:not(.lk-menu)')"), "a menu keeps working after the list is redrawn")
        check(jobs0 > 0 and await f.evaluate("!!document.querySelector('#chips [data-f=check]')"), "calculations that need a check have their filter")

        # the viewer's panels float over the structure
        f = await app("structure-studio", "viewer")
        await f.click('[data-sheet="p-open"]'); await pg.wait_for_timeout(300)
        check(await f.evaluate("(()=>{const e=document.querySelector('.mp.open'),r=e.getBoundingClientRect();return getComputedStyle(e).position==='fixed'&&r.bottom<=innerHeight&&r.top>60&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+20))})()"), "the viewer's panels open above its toolbar")

        # links into an app show what they searched for
        f = await app("literature-hub", "papers", "?find=Michaelis")
        await pg.wait_for_timeout(400)
        check(await f.evaluate("document.querySelector('.search').getBoundingClientRect().width>0&&document.querySelectorAll('article').length===1"), "a link that searches brings the search box into view")
        # drop-down filters leave a mark when folded away
        f = await app("lab-notebook", "log")
        await f.click(".q-find"); await f.select_option("#kindF", index=1); await f.click(".q-find")
        check(await f.evaluate("document.documentElement.hasAttribute('data-filtered')"), "an active filter leaves a dot on the magnifier")

        # Main: sections fold and stay as they were left
        await pg.goto(BASE + "control-center.html#today"); await pg.wait_for_timeout(700)
        await pg.click('[data-sec="calc"] summary'); await pg.wait_for_timeout(100); await pg.reload(); await pg.wait_for_timeout(700)
        check(await pg.evaluate("document.querySelector('[data-sec=calc]').open&&!document.querySelector('[data-sec=lit]').open"), "sections of Today remember if they are open")
        await pg.goto(BASE + "control-center.html#projects"); await pg.wait_for_timeout(500)
        check(await pg.locator('#v-projects .row [data-op="proj-menu"]').count() > 1, "the projects open as a list, each with its menu")
        await pg.click('#v-projects .row .linky'); await pg.wait_for_timeout(300)
        await pg.click('[data-op="proj-more"]')
        names = await pg.locator(".lk-menu [data-i] b").all_inner_texts()
        check(names == ["Show on the map", "Add a log entry", "Add a calculation", "Connect an HPC project", "Write a digest", "Rename", "Merge into another", "Keywords", "Archive", "Delete"], "a project's other actions are in its menu")
        await pg.click('.lk-menu [data-i="0"]'); await pg.wait_for_timeout(500)
        check(await pg.evaluate("MAP.nodes.filter(n=>n.type==='project').length") == 1, "and it can be shown on the map")
        check(not errs, "no JavaScript errors", str(errs[:4]))
        await b.close()
    print("all good" if not bad else f"{bad} failed")
    return bad

sys.exit(1 if asyncio.run(main()) else 0)
