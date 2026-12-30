"""The colours: Orchid for whoever has not chosen, classic palettes first, and a gradient of one's own that can always be read.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_theme.py
"""
import asyncio, json, os, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
SEED = json.loads((Path(__file__).resolve().parents[1] / "out/seed.json").read_text()); SEED.pop("suite.theme", None)
bad = 0


def ok(what, good, more=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", what, "" if good else more, flush=True)


LOOK = "()=>{const r=document.documentElement; return [r.dataset.palette,r.dataset.look,r.dataset.mode,getComputedStyle(r).getPropertyValue('--t-grad1').trim().toUpperCase()]}"


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); errs = []

        async def page(theme=None, wide=False):
            c = await b.new_context(viewport={"width": 1280, "height": 800} if wide else {"width": 360, "height": 740}, has_touch=not wide, is_mobile=not wide); p = await c.new_page(); p.on("pageerror", lambda e: errs.append(str(e)))
            await p.goto(BASE + "index.html"); await p.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,s[k])}", {**SEED, **({"suite.theme": theme if isinstance(theme, str) else json.dumps(theme)} if theme is not None else {})}); await p.goto(BASE + "control-center.html#today"); await p.wait_for_timeout(700); return p

        p = await page(); ok("nobody has chosen: Orchid, dark", (await p.evaluate(LOOK))[:3] == ["orchid", "classic", "dark"], await p.evaluate(LOOK)); await p.context.close()
        for name, theme, want in (("a choice is kept", {"mode": "light", "palette": "cherenkov", "v": 2}, ["cherenkov", "neon", "light"]), ("a palette of version 1 stays what it was", {"mode": "dark", "palette": "ocean"}, ["ocean", "classic", "dark"]),
                                  ("a damaged gradient falls back", {"mode": "dark", "palette": "own", "v": 2, "own": {"look": "neon", "c": ["red", "url(x)", 3]}}, ["orchid", "classic", "dark"]), ("so does nonsense", "{{{", ["orchid", "classic", "dark"]), ("and an unknown palette", {"mode": "x", "palette": "constructor", "v": 2}, ["orchid", "classic", "dark"])):
            p = await page(theme); got = (await p.evaluate(LOOK))[:3]; ok(name, got == want, got); await p.context.close()
        for wide in (False, True):
            who = "computer" if wide else "phone"; p = await page(None, wide); q = await p.context.new_page(); await q.goto(BASE + "lab-notebook.html#log"); await q.wait_for_timeout(800); await p.click("#setBtn"); await p.wait_for_timeout(300)
            ids = await p.evaluate("[...document.querySelectorAll('#dlg [data-pal]')].map(b=>b.dataset.pal)"); ok(f"{who}: classic palettes first, Orchid at the top", ids[:5] == ["orchid", "ocean", "forest", "ember", "graphite"] and len(ids) == 11, ids)
            await p.click("#thOwn .ow-use"); await p.wait_for_timeout(200); d = ".ow-dlg"; ok(f"{who}: the editor starts from the palette in use", (await p.input_value(f"{d} [data-hex]")).upper() == "#F0A8DC")
            ok(f"{who}: it fits", await p.evaluate("(()=>{const d=document.querySelector('.ow-dlg');return d.scrollWidth<=d.clientWidth+1})()"))
            await p.click(f"{d} [data-at='2']"); await p.fill(f"{d} [data-hex]", "#00c2a8"); await p.click(f"{d} [data-look=neon]"); await p.wait_for_timeout(100)
            now = await p.evaluate(LOOK); ok(f"{who}: the app stays as it is while the colours are chosen", now[:2] == ["orchid", "classic"], now); ok(f"{who}: and the two small pages show them", "#00C2A8" in (await p.evaluate("document.querySelector('.ow-dlg').outerHTML")).upper()); ok(f"{who}: but nothing is kept yet", await p.evaluate("localStorage['suite.theme']||''") == "")
            await p.click(f"{d} .lk-r [data-lx]"); await p.wait_for_timeout(250); ok(f"{who}: Cancel puts everything back", (await p.evaluate(LOOK))[:2] == ["orchid", "classic"] and not await p.evaluate("localStorage['suite.theme']||''"))
            await p.click("#thOwn .ow-use"); await p.wait_for_timeout(200)
            await p.evaluate("()=>{const set=(k,v)=>{const e=document.querySelector(`.ow-dlg [data-k='${k}']`); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}))}; set(0,200); set(1,80); set(2,60)}"); first = await p.input_value(f"{d} [data-hex]"); ok(f"{who}: the sliders write the code", first == "#47B4EB", first)
            await p.focus(f"{d} [data-at='0']"); await p.keyboard.press("ArrowRight"); await p.fill(f"{d} [data-hex]", "#zz"); await p.fill(f"{d} [data-hex]", "FF8A00"); await p.click(f"{d} [data-flip]"); await p.click(f"{d} [data-ok]"); await p.wait_for_timeout(300)
            kept = json.loads(await p.evaluate("localStorage['suite.theme']")); ok(f"{who}: Use it keeps the three colours, turned round", kept["palette"] == "own" and kept["own"] == {"look": "classic", "c": ["#A6CCF5", "#FF8A00", "#47B4EB"]}, kept)
            a, c = await p.evaluate(LOOK), await q.evaluate(LOOK); fr = await (await q.query_selector("iframe.on")).content_frame(); e = await fr.evaluate(LOOK); ok(f"{who}: every open page and app has it", a == c == e and a[0] == "own", (a, c, e))
            await p.click("#thPalC [data-pal=graphite]"); await p.wait_for_timeout(150); ok(f"{who}: another palette does not lose it", (await p.evaluate(LOOK))[0] == "graphite" and "own" in json.loads(await p.evaluate("localStorage['suite.theme']")))
            await p.click("#thOwn .ow-use"); await p.wait_for_timeout(200); ok(f"{who}: one tap brings it back", (await p.evaluate(LOOK))[0] == "own" and not await p.locator(d).count()); await p.click("#thOwn .ow-ed"); await p.wait_for_timeout(200); ok(f"{who}: and the pencil changes it", await p.locator(d).count() == 1)
            await p.click(f"{d} [data-any]"); any_ = await p.input_value(f"{d} [data-hex]"); ok(f"{who}: Surprise me gives other colours", any_ not in ("#A6CCF5", "#47B4EB")); await p.keyboard.press("Escape"); await p.wait_for_timeout(200); ok(f"{who}: Escape changes nothing", json.loads(await p.evaluate("localStorage['suite.theme']"))["own"]["c"][0] == "#A6CCF5" and (await p.evaluate(LOOK))[0] == "own"); await p.context.close()
        p = await page(); w = await p.evaluate(r"""()=>{const T=SuiteTheme, C=T.contrast; let seed=11; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647}, hx=()=>"#"+[0,0,0].map(()=>Math.floor(rnd()*256).toString(16).padStart(2,"0")).join(""), W={}; const lo=(k,v)=>{W[k]=Math.min(W[k]??99,v)};
          const S=[["#000000","#000000","#000000"],["#FFFFFF","#FFFFFF","#FFFFFF"],["#0000FF","#00FF00","#FF0000"]]; for(let i=0;i<400;i++) S.push([hx(),hx(),hx()]);
          for(const look of ["neon","classic"]) for(const c of S){const P=T.own({look,c}); for(const m of ["dark","light"]){const n=T.NEUTRALS[look][m], q=P[m]; for(const k of ["accent","accent2"]){for(const g of ["bg","surface","raised"]) lo("links",C(q[k],n[g])); lo("buttons",C(n["on-accent"],q[k]))} if(m==="dark"||look==="classic") for(const k of ["grad1","grad2","grad3"]) lo("on the gradient",C(n["on-grad"],q[k]))}} return W}""")
        ok("400 gradients drawn by lot, black and white too: links and buttons can be read", w["links"] >= 4.5 and w["buttons"] >= 4.5 and w["on the gradient"] >= 4.5, w)
        ok("no errors", not errs, errs[:3]); await b.close()
    print("all right" if not bad else f"{bad} wrong"); sys.exit(bool(bad))

asyncio.run(main())
