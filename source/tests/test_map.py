#!/usr/bin/env python3
"""The project map (src/project-map.js and mapData() in Main), in a real browser.

Checks that the map shows what the project pages show, finds the direct ties (runs, reagents, "made from",
mentions), keeps its layout when data change in another window, honours the legend, plays through time, focuses and steps back (also with Android's back button), comes to rest, draws a picture with
its resolution, copes with damaged data and an empty app, and never treats stored text as HTML.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_map.py [--url http://127.0.0.1:8765] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os
import random
import sys
import time

from playwright.async_api import async_playwright

BAD = [0]


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {info}" if info and not cond else ""))
    BAD[0] += not cond


async def main(a):
    seed = json.load(open(a.seed))
    now = int(time.time() * 1000)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        errs, outside = [], []

        async def fresh(data, off=(), **kw):
            s = {**data, "suite.apps": json.dumps({"off": {x: 1 for x in off}, "at": 1})}
            c = await b.new_context(viewport={"width": 390, "height": 844}, **kw)
            await c.add_init_script("try{if(!localStorage.__s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}}catch(_){}" % json.dumps(s))
            pg = await c.new_page()
            pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            pg.on("request", lambda r: None if r.url.startswith((a.url, "data:", "blob:")) else outside.append(r.url))
            return c, pg

        async def until(pg, js, ms=20000):          # the pages forbid eval, which wait_for_function needs
            for _ in range(ms // 100):
                if await pg.evaluate(js): return True
                await pg.wait_for_timeout(100)
            return False

        async def open_map(pg):
            await pg.goto(a.url + "/control-center.html#map")
            await pg.wait_for_selector("#pmap .pm-leg button, #v-projects .infobox")
            await pg.wait_for_timeout(300)

        c, pg = await fresh(seed)
        await open_map(pg)
        # the map and the project pages agree
        diff = await pg.evaluate("""()=>{const out=[];for(const p of projectList()){const P=projectData(p.name),id='project|'+p.key;
          const page=P.entries.length+P.allocs.length+P.deadlines.length+P.ideas.length+P.protocols.length+P.pruns.length+P.pipelines.length+P.piperuns.length+P.assays.length+P.items.length+P.papers.length+P.topics.length+P.schemes.length+P.cmds.length+P.watch.length+P.scripts.length+P.structures.length+P.preps.length;
          const done=D.deadlines.filter(i=>i.done&&IN.deadlines(P.m,i)).length+D.ideas.filter(i=>i.stage==='done'&&IN.ideas(P.m,i)).length;
          const map=mapData(projectList()).edges.filter(e=>e.k==='in'&&e.b===id).length;if(page+done!==map)out.push([p.name,page+done,map])}return out}""")
        ok("every project has the same things on its page and on the map, but for its calculations and benchmarks", not diff, diff)
        ok("no calculations and no benchmarks on it, on the page of a project they are", await pg.evaluate("!MAP.nodes.some(n=>['jobs','bench','runs','calc'].includes(n.kind)&&!/^alloc/.test(n.id))&&projectList().some(p=>projectData(p.name).runs.length)"), await pg.evaluate("[...new Set(MAP.nodes.map(n=>n.kind+' '+n.id.split('|')[0]))]"))
        run = await pg.evaluate("MAP.links.filter(e=>e.k==='direct').map(e=>e.label).sort()")
        ok("runs are tied to protocols and pipelines, protocols to reagents", "Run|Protocol" in run and "Run|Pipeline" in run and "Used in|Reagent" in run, run)
        ok("what two projects share is drawn", await pg.evaluate("MAP.nodes.some(n=>n.type==='shared')"))

        # live: another window writes, the map follows, and what was there stays put
        await until(pg, "!MAP.busy")
        before = await pg.evaluate("Object.fromEntries(MAP.nodes.map(n=>[n.id,[n.x,n.y]]))")
        other = await c.new_page()
        await other.goto(a.url + "/index.html")
        doi = "10.1021/acscatal.9b00001"
        await other.evaluate("""([now,doi])=>{const L=JSON.parse(localStorage.getItem('paperlib.v1'));L.papers.push({id:'px',title:'A paper to mention',authors:'A',doi,proj:'Lipase MD',added:now});localStorage.setItem('paperlib.v1',JSON.stringify(L));
          const R=JSON.parse(localStorage.getItem('researchlog.v1'));
          R.entries.push({id:'n1',added:now,updated:now,date:'2026-12-27',kind:'note',proj:'Brand new project',text:'Read https://doi.org/'+doi+' today'});
          R.entries.push({id:'n2',added:now,updated:now,date:'2026-12-27',kind:'note',proj:'Lipase MD',text:'Follow-up',ref:{app:'jobs',title:'Laccase apo, 1 µs',find:'Laccase'}});
          R.entries.push({id:'n3',added:now,updated:now,date:'2026-12-27',kind:'note',proj:'',text:'<img src=x onerror="window.__x=1"> loose'});
          localStorage.setItem('researchlog.v1',JSON.stringify(R))}""", [now, doi])
        ok("a new project appears by itself", await until(pg, "MAP.nodes.some(n=>n.id==='project|brand new project')", 5000))
        ok("a DOI in a note ties it to the paper", await pg.evaluate("MAP.links.some(e=>e.a.id==='entries|n1'&&e.b.id==='papers|px'&&e.label.startsWith('Mentioned'))"))
        ok("a log entry made from a calculation is tied to the HPC project it ran in", await pg.evaluate("MAP.links.some(e=>e.a.id==='entries|n2'&&e.b.id==='allocs|al3')"))
        await until(pg, "!MAP.busy")
        shift = await pg.evaluate("b=>{const d=MAP.nodes.filter(n=>b[n.id]).map(n=>Math.hypot(n.x-b[n.id][0],n.y-b[n.id][1])).sort((x,y)=>x-y);return d[d.length>>1]}", before)
        ok("the map keeps its shape when something is added", shift < 90, round(shift))

        # legend: hide an app, show what has no project
        n0 = await pg.evaluate("MAP.nodes.filter(n=>n.kind==='log').length")
        await pg.click('.pm-leg [data-kind="log"]')
        ok("the legend hides an app", n0 > 0 and await pg.evaluate("MAP.nodes.filter(n=>n.kind==='log').length") == 0)
        await pg.reload(); await pg.wait_for_selector(".pm-leg button")
        ok("and remembers it", await pg.evaluate("MAP.nodes.filter(n=>n.kind==='log').length") == 0)
        await pg.click('.pm-leg [data-kind="log"]')
        await pg.evaluate("document.querySelector('.pm-leg [data-kind=loose]').click()")
        ok("things in no project can be shown", await pg.evaluate("MAP.nodes.some(n=>n.id==='entries|n3')"))

        # selecting, by keyboard and by touch of the project
        await pg.focus("#pmap canvas"); await pg.keyboard.press("ArrowRight")
        ok("arrow keys select", await pg.is_visible(".pm-panel"))
        for _ in range(70):
            await pg.keyboard.press("ArrowRight")
        ok("stored text is never run as HTML", not await pg.evaluate("window.__x||document.querySelector('#pmap img')?1:0"))
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(400)
        ok("Escape closes", not await pg.is_visible(".pm-panel"))
        await pg.evaluate("MAP.show('project|esterase kinetics')"); await pg.wait_for_timeout(200)
        ok("one project alone", await pg.evaluate("MAP.nodes.filter(n=>n.type==='project').length") == 1)
        await pg.click('[data-pm="all"]')
        ok("and back to all", await pg.evaluate("MAP.nodes.filter(n=>n.type==='project').length") > 1)
        img = await pg.evaluate("(async()=>{const b=await MAP.image(),v=new DataView(await b.arrayBuffer());return [v.getUint32(16),v.getUint32(37)===0x70485973?Math.round(v.getUint32(41)*.0254):0]})()")
        ok("the picture is 17 cm wide at 600 dpi", img == [4016, 600], img)

        # a flick glides on, but never out of sight
        r0 = await pg.evaluate("(()=>{const r=document.querySelector('#pmap canvas').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()"); await until(pg, "!MAP.busy&&!MAP.moving")
        for _ in range(6):
            y = r0[1] + r0[3] - 6
            await pg.mouse.move(r0[0] + 6, y); await pg.mouse.down()
            for i in range(1, 8): await pg.mouse.move(r0[0] + 6 + 45 * i, y - 4 * i)
            await pg.mouse.up(); await pg.wait_for_timeout(250)
        await until(pg, "!MAP.busy&&!MAP.moving")
        ok("the map cannot be flung out of sight", await pg.evaluate("(()=>{const s=document.querySelector('.pm-stage').getBoundingClientRect();return MAP.nodes.some(n=>{const q=MAP.screen(n.id);return q[0]<s.width&&q[0]>0})})()"))
        await pg.click('[data-pm="fit"]'); await pg.wait_for_timeout(200)

        # focus: a tap flies to a thing and gathers what it is tied to around it; stepping back undoes it
        rest = "!MAP.busy&&!MAP.moving"
        await until(pg, rest)
        spot = "id=>{const r=document.querySelector('#pmap canvas').getBoundingClientRect(),q=MAP.screen(id);return [r.x+q[0],r.y+q[1]]}"
        places = "Object.fromEntries(MAP.nodes.map(n=>[n.id,MAP.screen(n.id)]))"
        home = await pg.evaluate(places); pid = "project|esterase kinetics"
        await pg.mouse.click(*await pg.evaluate(spot, pid)); await pg.wait_for_timeout(150)
        ok("a focus is animated, not a jump", await pg.evaluate("MAP.moving"))
        ok("and comes to rest", await until(pg, rest))
        f = await pg.evaluate("""id=>{const s=document.querySelector('.pm-stage').getBoundingClientRect(),p=document.querySelector('.pm-panel').getBoundingClientRect(),q=MAP.screen(id),low=p.top-s.top;
          const tied=[...new Set(MAP.links.filter(e=>e.a.id===id||e.b.id===id).map(e=>e.a.id===id?e.b.id:e.a.id))].map(i=>MAP.screen(i));let close=1e9;
          tied.forEach((a,i)=>tied.forEach((b,j)=>{if(i<j)close=Math.min(close,Math.hypot(a[0]-b[0],a[1]-b[1]))}));
          return {sel:MAP.selected&&MAP.selected.id,off:Math.abs(q[0]-s.width/2),y:q[1],low,inside:tied.every(t=>t[0]>8&&t[0]<s.width-8&&t[1]>8&&t[1]<low),close}}""", pid)
        ok("what was tapped is in the middle of the free space", f["sel"] == pid and f["off"] < 3 and 60 < f["y"] < f["low"] - 40, f)
        ok("everything tied to it is in view, spread out", f["inside"] and f["close"] > 26, f)
        nb = await pg.evaluate("id=>MAP.links.find(e=>e.k==='in'&&e.b.id===id).a.id", pid)
        await pg.mouse.click(*await pg.evaluate(spot, nb)); await until(pg, rest)
        ok("a tap on a neighbour walks on", await pg.evaluate("MAP.selected.id") == nb and await pg.is_visible('[data-pm="back"]'))
        # what the Android app asks the page when the phone's back button is pressed (WebActivity.onBackPressed)
        phone = """()=>(function(){function vis(e){var s=e.ownerDocument.defaultView.getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'&&!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)}function shut(d){try{var o=d.querySelectorAll('dialog[open]');for(var i=o.length-1;i>=0;i--){if(vis(o[i])){var ev=new Event('cancel',{cancelable:true});if(o[i].dispatchEvent(ev))o[i].close();return true}}var f=d.querySelectorAll('iframe');for(var j=0;j<f.length;j++){if(vis(f[j])&&f[j].contentDocument&&shut(f[j].contentDocument))return true}}catch(e){}return false}return shut(document)})()"""
        ok("a focus does not count as an open sheet", not await pg.evaluate("document.documentElement.hasAttribute('data-sheet')"))
        await pg.click('[data-pm="menu"]'); await pg.wait_for_timeout(300)
        ok("the phone's back button closes a sheet first", await pg.evaluate(phone) and await pg.evaluate("MAP.selected.id") == nb and not await pg.evaluate("!!document.querySelector('dialog[open]:not(.pm-back)')"))
        ok("then takes one step back", await pg.evaluate(phone) and await pg.evaluate("MAP.selected.id") == pid)
        ok("then leaves the focus", await pg.evaluate(phone) and await pg.evaluate("MAP.selected") is None)
        ok("and then it is the app's again", not await pg.evaluate(phone))
        await until(pg, rest); await pg.wait_for_timeout(300); back = await pg.evaluate(places)
        ok("everything is back where it was", max(abs(home[i][0] - back[i][0]) + abs(home[i][1] - back[i][1]) for i in home) < 3)
        ok("the panel is gone", not await pg.is_visible(".pm-panel"))
        slow = []
        for i in await pg.evaluate("MAP.nodes.map(n=>n.id)"):
            await pg.evaluate("i=>MAP.focus(i)", i)
            if not await until(pg, rest, 6000): slow.append(i)
        ok("every focus comes to rest", not slow, slow)
        # the data and the legend change under a focus
        await pg.evaluate("i=>MAP.focus(i)", nb); kind = await pg.evaluate("MAP.selected.kind")
        await other.evaluate("now=>{const R=JSON.parse(localStorage.getItem('researchlog.v1'));R.entries.push({id:'n9',added:now,updated:now,date:'2026-12-27',kind:'note',proj:'Esterase kinetics',text:'While you look'});localStorage.setItem('researchlog.v1',JSON.stringify(R))}", now)
        ok("new data arrive under a focus, which stays", await until(pg, "MAP.nodes.some(n=>n.id==='entries|n9')", 5000) and await pg.evaluate("MAP.selected.id") == nb)
        await pg.evaluate("k=>document.querySelector('.pm-leg [data-kind=\"'+k+'\"]').click()", kind)
        ok("hiding the app of what is in focus lets it go", await pg.evaluate("MAP.selected") is None and await until(pg, rest))
        await pg.evaluate("k=>document.querySelector('.pm-leg [data-kind=\"'+k+'\"]').click()", kind); await until(pg, rest)

        # the project page from the map, and back
        await pg.evaluate("(()=>{const n=MAP.nodes.find(n=>n.key==='lipase md');const r=document.querySelector('#pmap canvas');r.focus()})()")
        await pg.evaluate("window.showProject('lipase md')"); await pg.wait_for_timeout(200)
        ok("the page replaces the map", await pg.is_visible(".projhead") and not await pg.query_selector("#pmap"))
        await pg.click('[data-op="proj"][data-key="*map"]'); await pg.wait_for_selector("#pmap .pm-leg button")
        ok("and the map comes back", True)
        await c.close()

        # through time: empty at the start, everything at the end, and the layout untouched
        c, pg = await fresh(seed); await open_map(pg); await until(pg, "!MAP.busy&&!MAP.moving")
        all0 = await pg.evaluate("MAP.nodes.length"); lay = await pg.evaluate("Object.fromEntries(MAP.nodes.map(n=>[n.id,[n.x,n.y]]))")
        await pg.click('[data-pm="time"]'); await pg.wait_for_timeout(500)
        n0 = await pg.evaluate("MAP.nodes.filter(n=>!n.hid).length"); await pg.wait_for_timeout(4200); n1 = await pg.evaluate("MAP.nodes.filter(n=>!n.hid).length")
        ok("through time: it starts nearly empty and grows", n0 < all0 * .3 and n0 < n1, [n0, n1, all0])
        ok("and plays to today", await until(pg, "!MAP.clock.playing&&!MAP.moving", 20000) and await pg.evaluate("MAP.nodes.every(n=>!n.hid)&&Date.now()-MAP.clock.t<9e6"))
        order = await pg.evaluate("""()=>MAP.links.filter(e=>e.k==='in').every(e=>e.b.at<=e.a.at&&e.a.at<=MAP.clock.b&&e.a.at>=MAP.clock.a)&&MAP.nodes.filter(n=>n.type==='item'&&n.kind==='log').every(n=>{const d=D.entries.find(e=>'entries|'+(e.key||e.id)===n.id);return new Date(n.at).toISOString().slice(0,10)===d.date})""")
        ok("a project appears with its first thing, a log entry on its own date", order)
        await pg.evaluate("(()=>{const s=document.querySelector('.pm-track input');s.value=500;s.dispatchEvent(new Event('input',{bubbles:true}))})()"); await until(pg, "!MAP.moving")
        mid = await pg.evaluate("[MAP.nodes.filter(n=>!n.hid).length,MAP.nodes.filter(n=>n.p>.5).length,document.querySelector('.pm-when b').innerText,Math.abs(MAP.clock.t-(MAP.clock.a+MAP.clock.b)/2)<9e7]")
        ok("the slider shows any date", 0 < mid[0] < all0 and mid[0] == mid[1] and mid[3] and mid[2], mid)
        ok("what is not there yet cannot be tapped", await pg.evaluate("(()=>{const n=MAP.nodes.find(n=>n.hid),r=document.querySelector('#pmap canvas').getBoundingClientRect(),q=MAP.screen(n.id);const o=t=>document.querySelector('#pmap canvas').dispatchEvent(new PointerEvent(t,{clientX:r.x+q[0],clientY:r.y+q[1],pointerId:9,pointerType:'touch',bubbles:true}));o('pointerdown');o('pointerup');return !MAP.selected||!MAP.selected.hid})()"))
        await pg.evaluate("MAP.selected&&MAP.back()")
        ok("the back button leaves it", await pg.evaluate("(()=>{const d=document.querySelector('.pm-back');if(!d.open)return false;d.dispatchEvent(new Event('cancel',{cancelable:true}));return !MAP.clock&&!d.open})()"))
        await until(pg, "!MAP.busy&&!MAP.moving")
        ok("and everything is there again, in its place", await pg.evaluate("l=>MAP.nodes.every(n=>!n.hid&&n.p===1&&Math.hypot(n.x-l[n.id][0],n.y-l[n.id][1])<1)", lay)); await c.close()

        # people who ask their phone for less motion get the same views without the flights
        c, pg = await fresh(seed, reduced_motion="reduce"); await open_map(pg); await until(pg, "!MAP.moving")
        # (count the names really drawn, not the ones meant to be)
        await pg.evaluate("(()=>{const f=CanvasRenderingContext2D.prototype.fillText,c=CanvasRenderingContext2D.prototype.clearRect;window.T=[];CanvasRenderingContext2D.prototype.clearRect=function(...a){T=[];return c.apply(this,a)};CanvasRenderingContext2D.prototype.fillText=function(...a){T.push(a[0]);return f.apply(this,a)}})()")
        await pg.evaluate("MAP.focus('project|esterase kinetics')"); await pg.wait_for_timeout(200)
        ok("reduced motion: the names are drawn too", await pg.evaluate("T.length") > 8, await pg.evaluate("T"))
        ok("reduced motion: focus without animation", await pg.evaluate("(()=>{const s=document.querySelector('.pm-stage').getBoundingClientRect();return !MAP.moving&&Math.abs(MAP.screen('project|esterase kinetics')[0]-s.width/2)<3})()")); await c.close()

        # apps that are off are not on the map
        c, pg = await fresh(seed, ("protocols", "assays", "inventory")); await open_map(pg)
        ok("what is switched off is not drawn", not await pg.evaluate("MAP.nodes.some(n=>['protocols','assays','inventory'].includes(n.kind))")); await c.close()
        # nothing stored, on a server without backups to fall back on
        c, pg = await fresh({}); await pg.route("**/api/**", lambda r: r.abort()); await pg.route("**/__*", lambda r: r.abort())
        await pg.goto(a.url + "/control-center.html#map"); await pg.wait_for_timeout(1200)
        ok("no projects: no error", True); await c.close()
        # damaged data
        rnd = random.Random(7); junk = [None, 0, "zz", [], {}, [None], [0, "a"], {"id": None}, True, -1e99]
        def spoil(v, depth=0):
            if rnd.random() < .12: return rnd.choice(junk)
            if isinstance(v, dict): return {k: spoil(x, depth + 1) for k, x in v.items()}
            if isinstance(v, list): return [spoil(x, depth + 1) for x in v]
            return v
        n = len(errs)
        for i in range(a.rounds):
            bad = {k: json.dumps(spoil(json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v)) for k, v in seed.items() if not k.startswith("suite.")}
            c, pg = await fresh(bad); await pg.goto(a.url + "/control-center.html#map"); await pg.wait_for_timeout(700)
            if len(errs) > n: print("     round", i, errs[-1]); n = len(errs)
            await c.close()
        await b.close()
    ok("no script errors", not errs, errs[:3])
    ok("nothing asked from outside", not outside, outside[:3])
    print("all good" if not BAD[0] else f"{BAD[0]} failed")
    sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://127.0.0.1:8765", help="address of the test server (default %(default)s)")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py (default %(default)s)")
    ap.add_argument("--rounds", type=int, default=25, help="how many times to open the map on randomly damaged data (default 25)")
    asyncio.run(main(ap.parse_args()))
