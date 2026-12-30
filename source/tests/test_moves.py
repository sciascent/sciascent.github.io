"""A new screen is there at once, and a finger leaves no box behind.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_moves.py

Checks: a tap changes the view of Main, the app of a suite or opens a window in the same frame: the old one is gone, the new one is
strong enough to read from the first picture, and what settles afterwards takes a tenth of a second at most, without a delay and
without moving anything; an app that has to load first keeps the one before in sight, never an empty screen; closing a window is
instant and another page is asked for at once; nothing fades where less motion is asked for; a tap leaves no ring, the keyboard still
rings what it reaches; and the Main button of the four-dots pop-up carries the same mark as the title of Main.
"""
import asyncio, json, os, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/"); SEED = json.loads((Path(__file__).resolve().parents[1] / "out" / "seed.json").read_text()); bad = 0
# right after a click, before anything is drawn: what each element looks like, and what is set to move on it
NOW = """([btn,sel])=>{document.querySelector(btn).click(); const see=e=>{const c=getComputedStyle(e); return {id:e.id||e.className,seen:c.display!=='none'&&c.visibility!=='hidden',o:+c.opacity,moves:e.getAnimations().map(a=>{const t=a.effect.getTiming(),k=a.effect.getKeyframes(); return {ms:t.duration,wait:t.delay,what:[...new Set(k.flatMap(Object.keys))].filter(x=>!['offset','easing','composite','computedOffset'].includes(x)).join()}})}}; return [...document.querySelectorAll(sel)].map(see)}"""
RING = "(()=>{const a=document.activeElement,s=getComputedStyle(a);return {what:a.id||a.className.slice(0,16),ring:s.outlineStyle==='none'||s.outlineWidth==='0px'?'':s.outlineStyle,tap:getComputedStyle(document.documentElement).webkitTapHighlightColor}})()"


def ok(what, good, more=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", what, "" if good else more, flush=True)


def quick(e, calm):
    """to be read from the first picture, and settled in a tenth of a second without moving"""
    return e["seen"] and e["o"] >= .55 and (not e["moves"] if calm else all(m["ms"] <= 100 and not m["wait"] and m["what"] == "opacity" for m in e["moves"]))


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for calm in (False, True):
            way = "less motion" if calm else "a phone"
            ctx = await b.new_context(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True, reduced_motion="reduce" if calm else "no-preference", service_workers="block")
            p = await ctx.new_page(); errs = []; p.on("pageerror", lambda e: errs.append(str(e)[:300]))
            await p.goto(BASE + "index.html"); await p.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,s[k])}", SEED)
            await p.goto(BASE + "control-center.html#today"); await p.wait_for_timeout(1300)
            for v in ("projects", "apps", "search", "backup", "today"):
                L = await p.evaluate(NOW, [f'#nav [data-v="{v}"]', ".view"]); on = [e for e in L if e["seen"]]; ok(f"{way}: {v} is there at once, alone", len(on) == 1 and on[0]["id"] == "v-" + v and quick(on[0], calm), on); await p.wait_for_timeout(250)
            # a suite: the first time an app has to load, and the one before stays until then
            await p.goto(BASE + "lab-notebook.html#log"); await p.wait_for_timeout(1600)
            L = await p.evaluate("""()=>new Promise(r=>{const out=[]; document.querySelector('#nav [data-id=ideas]').click(); const t0=performance.now(); (function f(){const V=[...document.querySelectorAll('.stage iframe')].filter(e=>getComputedStyle(e).visibility!=='hidden'), on=document.querySelector('iframe.on'); out.push([V.some(e=>e.dataset.ready==='1'&&+getComputedStyle(e).opacity>=.55),on.dataset.ready==='1',V.length]); performance.now()-t0<600?requestAnimationFrame(f):r(out)})()})""")
            ok(f"{way}: an app that loads never leaves an empty screen", all(x[0] for x in L), [x for x in L if not x[0]][:3]); ok(f"{way}: and is alone when it is there", L[-1] == [True, True, 1], L[-1])
            for a in ("log", "ideas"):
                L = [e for e in await p.evaluate(NOW, [f'#nav [data-id="{a}"]', ".stage iframe"]) if e["seen"]]; ok(f"{way}: {a}, open before, is there at once, alone", len(L) == 1 and quick(L[0], calm), L); await p.wait_for_timeout(250)
            # quick taps, one after the other
            await p.evaluate("for(const a of ['protocols','log','deadlines','ideas','deadlines']) document.querySelector(`#nav [data-id=${a}]`).click()"); await p.wait_for_timeout(900)
            lit = await p.evaluate("document.querySelector('#nav [aria-current=page]').dataset.id"); seen = await p.evaluate("[...document.querySelectorAll('.stage iframe')].filter(f=>getComputedStyle(f).visibility!=='hidden').map(f=>f.title+' '+f.getAnimations().length)")
            ok(f"{way}: the last of five quick taps wins, and only that app is left in sight", lit == "deadlines" and seen == ["Deadlines 0"], (lit, seen))
            # windows
            L = await p.evaluate(NOW, ["#nav .hub", ".lk-hub"]); ok(f"{way}: a window is there at once", len(L) == 1 and quick(L[0], calm), L); await p.wait_for_timeout(300)
            ok(f"{way}: and closed at once", not (await p.evaluate(NOW, [".lk-hub [data-lx]", ".lk-hub"]))[0]["seen"]); await p.wait_for_timeout(150); ok(f"{way}: with nothing left of it", not await p.evaluate("document.querySelectorAll('.lk-hub').length"))
            # another page is asked for in the same breath, and no page is held back for a transition
            await p.click("#nav .hub"); await p.wait_for_timeout(300); asked = []; p.on("request", lambda r: asked.append(r.url) if r.is_navigation_request() and r.frame == p.main_frame else None)
            ms = await p.evaluate("()=>{const t=performance.now(); document.querySelector('.lk-hub [data-go=today]').click(); return performance.now()-t}"); await p.wait_for_timeout(1200); ok(f"{way}: another page is asked for at once", ms < 60 and any("control-center" in u for u in asked) and "control-center" in p.url, (ms, asked))
            ok(f"{way}: and the browser does not hold it back", not await p.evaluate("[...document.styleSheets].some(s=>{try{return [...s.cssRules].some(r=>/^@view-transition/.test(r.cssText))}catch(_){return false}})"))
            ok(f"{way}: no errors", not errs, errs[:3]); await ctx.close()
        # a finger leaves no box; the keyboard still rings
        ctx = await b.new_context(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True, service_workers="block"); p = await ctx.new_page()
        await p.goto(BASE + "index.html"); await p.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,s[k])}", SEED)
        await p.goto(BASE + "control-center.html#today"); await p.wait_for_timeout(1200)
        async def tap(f, sel):
            x = await (await f.query_selector(sel)).bounding_box(); await p.touchscreen.tap(x["x"] + x["width"] / 2, x["y"] + min(26, x["height"] / 2)); await p.wait_for_timeout(500); return await f.evaluate(RING)
        r = await tap(p, '#nav [data-v="projects"]'); ok("a tap on the bar leaves no ring", not r["ring"] and "rgba(0, 0, 0, 0)" == r["tap"], r)
        await p.goto(BASE + "paper-kit.html#plots"); await p.wait_for_timeout(1500); f = await (await p.query_selector("iframe.on")).content_frame()
        r = await tap(f, ".card[data-id=mm_fit]"); ok("nor one on a plot of the guide", not r["ring"], r); await p.keyboard.press("Escape"); await p.wait_for_timeout(400)
        ok("and none is left when its window closes", not (await f.evaluate(RING))["ring"] and not await f.evaluate("document.querySelector('#codeDlg').open"), await f.evaluate(RING))
        r = await tap(f, ".tags button,.tag,nav.tabs button,[role=tab]"); ok("nor one on a chip", not r["ring"], r)
        await p.keyboard.press("Tab"); await p.wait_for_timeout(300); ok("but the keyboard rings what it reaches", (await f.evaluate(RING))["ring"] in ("solid", "auto"), await f.evaluate(RING))
        # the mark of Main is the same in both places
        await p.goto(BASE + "control-center.html#today"); await p.wait_for_timeout(1200); one = await p.evaluate("(()=>{const s=document.querySelector('.hmark svg');return [s.getAttribute('viewBox'),[...s.querySelectorAll('path')].map(p=>p.getAttribute('d').length).join()]})()")
        await p.goto(BASE + "lab-notebook.html#log"); await p.wait_for_timeout(1500); await p.click("#nav .hub"); await p.wait_for_timeout(500)
        two = await p.evaluate("(()=>{const s=document.querySelector('.lk-six [data-go] svg');return s?[s.getAttribute('viewBox'),[...s.querySelectorAll('path')].map(p=>p.getAttribute('d').length).join()]:null})()")
        ok("the four-dots pop-up draws Main with its own mark", one == two, (one, two))
        white = await p.evaluate("(()=>{const g=document.querySelector('.lk-six [data-go] svg g path');return [getComputedStyle(g).fill,getComputedStyle(document.querySelector('.lk-six [data-go] svg')).color]})()")
        ok("the flask in the colour of the text, as everywhere else", white[0] == white[1] and white[0] != "rgb(0, 0, 0)", white)
        await b.close()
    print("\nall good" if not bad else f"\n{bad} to look at"); sys.exit(bool(bad))


asyncio.run(main())
