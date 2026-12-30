"""The live examples of the plot guide: every plot has one, every control works from end to end, marks answer to a finger, points can be
dragged, and the fits and tests in them agree with scipy.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_plots.py
"""
import asyncio, json, math, os, sys
import numpy as np
from scipy import stats
from scipy.optimize import curve_fit
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
bad = 0


def ok(what, good, more=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", what, "" if good else more, flush=True)


CHECK = r"""()=>{const s=document.querySelector("#plBox svg"), h=s.innerHTML, n=document.querySelector(".pl-note").textContent; const W=s.viewBox.baseVal.width, H=s.viewBox.baseVal.height, out=[];
  for(const t of s.querySelectorAll("text")){const b=t.getBBox(); if(!t.hasAttribute("transform")&&(b.x<-3||b.x+b.width>W+3||b.y<-3||b.y+b.height>H+4)) out.push(t.textContent+" "+Math.round(b.x)+","+Math.round(b.y))}
  return {bad:/NaN|undefined|Infinity/.test(h+n+document.querySelector(".pl-say").textContent),marks:s.querySelectorAll("*").length,note:n,out,wide:document.querySelector("#paneTry").scrollWidth-document.querySelector("#paneTry").clientWidth}}"""


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); errs = []
        for size, touch in (((360, 740), True), ((1280, 860), False)):
            who = "phone" if touch else "computer"; c = await b.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=touch, is_mobile=touch); p = await c.new_page(); p.on("pageerror", lambda e: errs.append(str(e)))
            await p.goto(BASE + "index.html"); await p.evaluate("""localStorage.setItem("suite.apps",'{"off":{},"at":1}')"""); await p.goto(BASE + "paper-kit.html#plots"); await p.wait_for_timeout(1000); f = await (await p.query_selector("iframe.on")).content_frame()
            ids = await f.evaluate("[...document.querySelectorAll('.card')].map(c=>c.dataset.id)"); odd, still, dull, slow, runs = [], [], [], [], 0
            for i in ids:
                await f.locator(f".card[data-id={i}]").click(); await p.wait_for_timeout(120); q = await f.evaluate(CHECK)
                if q["bad"] or q["marks"] < 10 or not q["note"] or q["out"] or q["wide"] > 1: odd.append((i, "as it opens", q))
                before = await f.evaluate("document.querySelector('#plBox svg').innerHTML"); 
                if await f.is_visible("#plAgain"):
                    await f.click("#plAgain")
                    if before == await f.evaluate("document.querySelector('#plBox svg').innerHTML"): still.append(i)
                # every control, to both ends and in the middle
                for k in await f.evaluate("[...document.querySelectorAll('#plBox [data-k][type=range]')].map(e=>[e.dataset.k,+e.min,+e.max])"):
                    for v in (k[1], k[2], (k[1] + k[2]) / 2):
                        t = await f.evaluate("([k,v])=>{const e=document.querySelector(`#plBox [data-k='${k}']`); e.value=v; const t=performance.now(); e.dispatchEvent(new Event('input',{bubbles:true})); return performance.now()-t}", [k[0], v]); q = await f.evaluate(CHECK); runs += 1
                        if q["bad"] or q["out"] or not q["marks"]: odd.append((i, k[0], v, q))
                        if t > 90: slow.append((i, k[0], v, round(t)))
                for k in await f.evaluate("[...document.querySelectorAll('#plBox [data-k][type=checkbox]')].map(e=>e.dataset.k)"):
                    for _ in (0, 1):
                        await f.evaluate("k=>document.querySelector(`#plBox [data-k='${k}']`).click()", k); q = await f.evaluate(CHECK); runs += 1
                        if q["bad"] or q["out"]: odd.append((i, k, q))
                for n in range(await f.locator("#plBox [data-c]").count()):
                    await f.locator("#plBox [data-c]").nth(n).click(); q = await f.evaluate(CHECK); runs += 1
                    if q["bad"] or q["out"]: odd.append((i, "choice", n, q))
                for n in range(await f.locator("#plBox [data-off]").count()):
                    await f.locator("#plBox [data-off]").nth(n).click(); q = await f.evaluate(CHECK); runs += 1
                    if q["bad"] or q["marks"] < 5: odd.append((i, "name", n, q))
                # something answers when touched, in the middle of a mark or along the curve
                await f.evaluate("()=>{document.querySelector('#paneTry').scrollTop=0; const s=document.querySelector('#plBox [data-k=spin]'); if(s&&s.checked) s.click()}"); told = False
                spots = await f.evaluate("()=>{const L=[...document.querySelectorAll('#plBox svg [data-t]')], s=document.querySelector('#plBox svg').getBoundingClientRect(), o=[]; for(let i=0;i<L.length&&o.length<8;i+=Math.max(1,Math.floor(L.length/8))){const r=L[i].getBoundingClientRect(); o.push([r.x+r.width/2,r.y+r.height/2])} o.push([s.x+s.width*.55,s.y+s.height*.5]); return o.filter(q=>q[1]>0&&q[1]<innerHeight)}")
                fr = await (await f.frame_element()).bounding_box()
                for x, y in spots:
                    if touch: await p.touchscreen.tap(fr["x"] + x, fr["y"] + y)
                    else: await p.mouse.move(fr["x"] + x, fr["y"] + y)
                    told = await f.evaluate("()=>{const t=document.querySelector('.pl-tip'); return !t.hidden&&t.textContent.length>3&&!/NaN|undefined/.test(t.textContent)}")
                    if told: break
                if not told: dull.append(i)
                await f.click("#codeClose"); await p.wait_for_timeout(30)
            ok(f"{who}: {len(ids)} plots open, and nothing leaves the frame in {runs} settings", len(ids) == 37 and not odd, odd[:4]); ok(f"{who}: New data gives other data", not still, still); ok(f"{who}: every plot answers when touched", not dull, dull); ok(f"{who}: every change is drawn at once", not slow, slow)
            # dragging a point moves the fit; the code is still there
            await f.locator(".card[data-id=mm_fit]").click(); await p.wait_for_timeout(150); a = await f.inner_text(".pl-note"); r = await f.evaluate("(()=>{const r=document.querySelectorAll('#plBox [data-d]')[6].getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()"); fr = await (await f.frame_element()).bounding_box()
            if touch:
                cdp = await c.new_cdp_session(p); X, Y = fr["x"] + r[0], fr["y"] + r[1]
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": X, "y": Y}]})
                for k in range(1, 9): await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": X, "y": Y + 6 * k}]})
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            else: await p.mouse.move(fr["x"] + r[0], fr["y"] + r[1]); await p.mouse.down(); await p.mouse.move(fr["x"] + r[0], fr["y"] + r[1] + 50, steps=8); await p.mouse.up()
            ok(f"{who}: a dragged point changes the fit", await f.inner_text(".pl-note") != a, a); ok(f"{who}: and does not scroll the page", await f.evaluate("document.querySelector('#paneTry').scrollTop") == 0)
            await f.click("#tabCode"); ok(f"{who}: the Python code is one tap away", "curve_fit" in await f.inner_text("#codeText") and not await f.is_visible("#plBox")); await f.click("#codeClose")
            await f.locator(".card[data-id=scatter3d]").click(); await p.wait_for_timeout(200); x = await f.evaluate("document.querySelector('#plBox svg').innerHTML.length"); await f.click("#codeClose"); await p.wait_for_timeout(100); ok(f"{who}: closed means stopped", x > 100 and await f.evaluate("document.querySelector('#plBox').innerHTML") == "")
            await c.close()
        # the numbers, against scipy
        p = await b.new_page(); await p.goto(BASE + "index.html"); await p.evaluate("""localStorage.setItem("suite.apps",'{"off":{},"at":1}')"""); await p.goto(BASE + "paper-kit.html#plots"); await p.wait_for_timeout(900); f = await (await p.query_selector("iframe.on")).content_frame(); rng = np.random.default_rng(3)
        x = np.repeat([.025, .05, .1, .2, .4, .8, 1.6, 3.2], 3); y = 88 * x / (.19 + x) + rng.normal(0, 2, x.size); po, cv = curve_fit(lambda s, v, k: v * s / (k + s), x, y, p0=[80, .3]); q = await f.evaluate("([x,y])=>PlotLive.fit((s,p)=>p[0]*s/(p[1]+s),[80,.8],x,y)", [x.tolist(), y.tolist()])
        ok("Michaelis-Menten fit as in scipy", np.allclose(q["p"], po, rtol=1e-4) and np.allclose(q["se"], np.sqrt(np.diag(cv)), rtol=1e-3), (q, po))
        x = np.repeat([.01, .03, .1, .3, 1, 3, 10, 30, 100], 3); g = lambda v, a, b_, l, h: a + (b_ - a) / (1 + 10 ** ((np.log10(v) - l) * h)); y = g(x, 2, 100, .1, 1.2) + rng.normal(0, 3, x.size); po, cv = curve_fit(g, x, y, p0=[0, 100, 0, 1]); q = await f.evaluate("([x,y])=>PlotLive.fit((v,p)=>p[0]+(p[1]-p[0])/(1+10**((Math.log10(v)-p[2])*p[3])),[0,100,.5,1],x,y)", [x.tolist(), y.tolist()])
        ok("four-parameter logistic as in scipy", np.allclose(q["p"], po, rtol=2e-3, atol=2e-3) and np.allclose(q["se"], np.sqrt(np.diag(cv)), rtol=1e-2), (q, po))
        w = []
        for _ in range(40):
            a, d = rng.normal(0, 1, rng.integers(3, 12)), rng.normal(rng.uniform(0, 3), 2, rng.integers(3, 12)); w.append(abs(await f.evaluate("([a,b])=>PlotLive.welch(a,b)", [a.tolist(), d.tolist()]) - stats.ttest_ind(a, d, equal_var=False).pvalue))
        ok("Welch's test as in scipy", max(w) < 1e-6, max(w)); ok("Student's t as in scipy", all([abs(await f.evaluate("n=>PlotLive.tq(n)", n) - stats.t.ppf(.975, n)) < 1e-4 for n in (1, 2, 4, 10, 60)]))
        a = rng.normal(0, 1, 80); ok("density as in scipy", np.allclose(await f.evaluate("([d,h,x])=>x.map(PlotLive.kde(d,h))", [a.tolist(), .4, [-1, 0, .7]]), [np.mean(stats.norm.pdf(v, a, .4)) for v in (-1, 0, .7)], rtol=1e-4))
        ok("no errors", not errs, errs[:3]); await b.close()
    print("all right" if not bad else f"{bad} wrong"); sys.exit(bool(bad))

asyncio.run(main())
