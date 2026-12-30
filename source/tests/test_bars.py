"""The bottom bars stand still: on a phone they are icons, each in its place, and only the light moves.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_bars.py

Checks, in Main and in the five suites, at three widths: the order of the buttons; that no name is shown on a phone and every one is
shown at a computer; that no button moves or changes its size whichever is tapped; that they fit, are large enough for a finger and
have a name for a screen reader; and the two buttons over a plot of the plot guide, which neither scroll nor are cropped.
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/"); bad = 0
PAGES = {"control-center.html": ["today", "apps", "search", "projects", "backup"], "lab-notebook.html": ["log", "ideas", "protocols", "pipelines", "deadlines"], "literature-hub.html": ["papers", "radar", "graph", "citations"],
         "hpc-workbench.html": ["jobs", "scripts", "bench", "commands", "calc", "assays", "inventory"], "structure-studio.html": ["viewer", "qmmm", "watch"], "paper-kit.html": ["schemes", "plots", "journals"]}
BAR = """()=>{const n=document.querySelector('#nav'), r=n.getBoundingClientRect(); return {bar:[r.left,r.top,r.right,r.bottom].map(Math.round),wide:n.scrollWidth<=n.clientWidth+1,
  b:[...n.querySelectorAll('button')].map(b=>{const q=b.getBoundingClientRect(), i=b.querySelector('.ic').getBoundingClientRect(), l=b.querySelector('.lb').getBoundingClientRect(); return {id:b.dataset.id||b.dataset.v||'hub',box:[q.left,q.top,q.right,q.bottom].map(x=>Math.round(x*2)/2),icon:[i.left,i.top].map(x=>Math.round(x*2)/2),name:b.getAttribute('aria-label')||'',says:l.width>0,on:b.getAttribute('aria-current')==='page'}})}}"""


def ok(what, good, more=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", what, "" if good else more, flush=True)


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for w, h in ((360, 740), (412, 915), (1280, 860)):
            phone = w < 900; ctx = await b.new_context(viewport={"width": w, "height": h}, has_touch=phone, is_mobile=phone, service_workers="block"); p = await ctx.new_page(); errs = []; p.on("pageerror", lambda e: errs.append(str(e)[:300]))
            await p.goto(BASE + "index.html"); await p.evaluate("localStorage.clear(); localStorage.setItem('suite.apps','{\"off\":{},\"at\":1}')")
            for page, want in PAGES.items():
                await p.goto(BASE + page); await p.wait_for_timeout(700); s = await p.evaluate(BAR); ids = [x["id"] for x in s["b"] if x["id"] != "hub"]; who = f"{w} px, {page[:-5]}"
                ok(f"{who}: the buttons in their order", ids == want, ids); place = [(x["box"], x["icon"]) for x in s["b"]]; still, lit = True, True
                for i in ids + ids[:1]:
                    await p.click(f'#nav [data-{"v" if page.startswith("control") else "id"}={i}]'); await p.wait_for_timeout(260); n = await p.evaluate(BAR); still &= [(x["box"], x["icon"]) for x in n["b"]] == place and n["bar"] == s["bar"]; lit &= [x["id"] for x in n["b"] if x["on"]] == [i]
                ok(f"{who}: nothing moves, whichever is tapped", still); ok(f"{who}: and that one is lit", lit)
                ok(f"{who}: {'icons only' if phone else 'every one with its name'}", all(x["says"] != phone for x in s["b"])); ok(f"{who}: each has a name to be read aloud", all(x["name"] for x in s["b"]), [x["id"] for x in s["b"] if not x["name"]])
                ok(f"{who}: they fit, and a finger too", s["wide"] and all(x["box"][2] - x["box"][0] >= 36 and x["box"][3] - x["box"][1] >= 44 for x in s["b"]), [x["box"] for x in s["b"]])
            await p.goto(BASE + "paper-kit.html#plots"); await p.wait_for_timeout(700); f = await (await p.query_selector("iframe.on")).content_frame(); await f.click(".card[data-id=mm_fit]"); await p.wait_for_timeout(400)
            T = "(()=>{const t=document.querySelector('.cd-tabs'), r=t.getBoundingClientRect(), s=getComputedStyle(t); return {scroll:t.scrollWidth>t.clientWidth||t.scrollHeight>t.clientHeight||/auto|scroll/.test(s.overflowX+s.overflowY),at:[r.left,r.top,r.width,r.height],crop:[...t.children].some(b=>{const q=b.getBoundingClientRect(); return b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1||q.left<r.left||q.right>r.right+.5||q.top<r.top||q.bottom>r.bottom+.5}),tall:Math.min(...[...t.children].map(b=>b.offsetHeight))}})()"
            one = await f.evaluate(T); await f.click("#tabCode"); await p.wait_for_timeout(250); two = await f.evaluate(T); ok(f"{w} px: Try it and Python code are whole and do not scroll", not one["scroll"] and not one["crop"] and not two["scroll"] and not two["crop"] and one["tall"] >= 40, (one, two)); ok(f"{w} px: and stay where they are", one["at"] == two["at"], (one["at"], two["at"]))
            await f.evaluate("document.querySelectorAll('#codeDlg *').forEach(e=>{e.scrollTop=300})"); ok(f"{w} px: also when the code is scrolled", (await f.evaluate(T))["at"] == two["at"]); ok(f"{w} px: no errors", not errs, errs[:3]); await ctx.close()
        await b.close()
    print("\nall good" if not bad else f"\n{bad} to look at"); sys.exit(bool(bad))


asyncio.run(main())
