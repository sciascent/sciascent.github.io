"""The look, measured instead of eyed: in every palette windows and pop-ups are plain glass (no coloured edge, no coloured light),
bars and the main buttons keep theirs in the neon palettes, the light of a title is not cut off by anything around it, and
frosted glass is never blurred wider than a third of its height, which leaves a sharp ghost of what is behind it.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_look.py
"""
import asyncio, json, os, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
SEED = json.loads((Path(__file__).resolve().parents[1] / "out/seed.json").read_text())
bad = 0

JS = r"""()=>{
  const cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const rgba=c=>{cv.clearRect(0,0,1,1);cv.fillStyle='#000';cv.fillStyle=c;cv.fillRect(0,0,1,1);return [...cv.getImageData(0,0,1,1).data]};
  const tinted=c=>{const [r,g,b,a]=rgba(c);return a>8&&Math.max(r,g,b)-Math.min(r,g,b)>70};
  const COL=/(?:rgba?|color|hsla?|oklab|oklch|color-mix)\((?:[^()]|\([^()]*\))*\)/g;
  const coloured=e=>{const s=getComputedStyle(e);return [...(s.boxShadow.match(COL)||[]),...(parseFloat(s.borderTopWidth)?[s.borderTopColor]:[])].some(tinted)};
  const seen=e=>{const r=e.getBoundingClientRect();return r.width>40&&r.height>20&&getComputedStyle(e).visibility!=='hidden'};
  const name=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.className&&e.className.baseVal===undefined?'.'+String(e.className).trim().split(/\s+/).join('.'):'');
  const all=[...document.querySelectorAll('body *')].filter(seen), out={windows:0,lit:[],bars:[],title:null,cut:[],ghost:[]};
  for(const e of all) if(e.matches('dialog[open],.q-pane,.fds,.menu,.panelsheet,.pm-panel,.mwel > *,.mp.open,.summary,.stats')){out.windows++;if(coloured(e))out.lit.push(name(e))}
  for(const e of all) if(e.matches('nav#nav,.fab')) out.bars.push(coloured(e));
  for(const e of all) for(const pse of [null,'::before']){const s=getComputedStyle(e,pse),m=/blur\((\d+(?:\.\d+)?)px\)/.exec(s.backdropFilter||'');if(m&&(!pse||s.content!=='none')&&s.display!=='none'){const h=e.getBoundingClientRect().height;if(+m[1]*3>h+1)out.ghost.push(name(e)+(pse||'')+' '+m[1]+'px on '+Math.round(h))}}
  const t=document.querySelector('.wrap > header h1');
  if(t&&seen(t)){const s=getComputedStyle(t);out.title=s.filter;if(s.textShadow!=='none')out.cut.push('text-shadow inside the clipped title');
    for(let e=t.parentElement;e&&e!==document.body;e=e.parentElement){const o=getComputedStyle(e),r=e.getBoundingClientRect(),q=t.getBoundingClientRect();if((o.overflowX!=='visible'||o.overflowY!=='visible'||o.clipPath!=='none'||/paint|strict|content/.test(o.contain))&&(r.left>q.left-12||r.top>q.top-10||r.bottom<q.bottom+10))out.cut.push(name(e))}}
  return out}"""


def check(ok, what, more=""):
    global bad
    bad += not ok
    print("ok  " if ok else "FAIL", what, "" if ok else more, flush=True)


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=["--use-gl=swiftshader"]); p0 = await b.new_page(); await p0.goto(BASE + "index.html")
        pals = await p0.evaluate("Object.entries(SuiteTheme.PALETTES).map(([k,v])=>[k,v.look])")
        for mode in ("dark", "light"):
            for size, touch in (((412, 915), True), ((1280, 800), False)):
                c = await b.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=touch, is_mobile=touch); p = await c.new_page()
                for pal, look in pals:
                    if size[0] > 500 and pal not in ("cherenkov", "aurora", "graphite"): continue
                    if pal not in ("cherenkov", "aurora", "graphite", "rhodamine") and mode == "light" and look != "neon": continue
                    await p.goto(BASE + "index.html"); await p.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,s[k])}", {**SEED, "suite.theme": json.dumps({"mode": mode, "palette": pal, "v": 2})})
                    W, lit, bars, titles, cut, ghost = 0, [], [], [], [], []

                    async def look_at(where, act=None, inside=True):
                        nonlocal W
                        await p.goto("about:blank"); await p.goto(BASE + where); await p.wait_for_timeout(700)
                        f = await p.query_selector("iframe.on"); f = await f.content_frame() if f else p
                        if act: await act(f); await p.wait_for_timeout(400)
                        for x in {p, f} if f is not p else {p}:
                            r = await x.evaluate(JS); W += r["windows"]; lit.extend(f"{where} {i}" for i in r["lit"]); bars.extend(r["bars"]); cut.extend(f"{where} {i}" for i in r["cut"]); ghost.extend(f"{where} {i}" for i in r["ghost"])
                            if r["title"]: titles.append(r["title"])

                    async def scrolled(f): await f.evaluate("()=>{const s=document.querySelector('.scroller')||document.scrollingElement;s.scrollTop=260}")
                    await look_at("control-center.html#today", scrolled)
                    await look_at("control-center.html#today", lambda f: p.click("#setBtn"))
                    await look_at("lab-notebook.html#log", lambda f: p.click("#nav .hub"))
                    if pal in ("cherenkov", "graphite"):
                        for a in ("control-center.html#map", "lab-notebook.html#ideas", "literature-hub.html#radar", "literature-hub.html#graph", "hpc-workbench.html#jobs", "hpc-workbench.html#calc", "structure-studio.html#viewer", "paper-kit.html#journals"): await look_at(a)
                        await look_at("lab-notebook.html#log", lambda f: f.click(".fab"))
                    n = f"{pal} {mode} {'phone' if touch else 'computer'}:"
                    check(W >= 3 and not lit, f"{n} {W} windows and pop-ups are plain glass", lit[:4] or W)
                    if look == "neon": check(bars and all(bars) and titles and all("drop-shadow" in t for t in titles), f"{n} bars, + and titles keep their light", (bars, titles[:3]))
                    check(not cut, f"{n} nothing cuts a title's light off", cut[:4]); check(not ghost, f"{n} no glass blurred wider than it can be", sorted(set(ghost))[:6])
                await c.close()
        await b.close()
    print("all right" if not bad else f"{bad} wrong"); sys.exit(bool(bad))

asyncio.run(main())
