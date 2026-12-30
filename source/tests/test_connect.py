#!/usr/bin/env python3
"""Connecting by hand on the project map: a bubble dropped on a project, and what two projects share.

Drags with a mouse and with real touches. Checks that nothing is saved before the pop-up is answered, that cancelling puts
everything back, that an item can be moved or kept in both projects (and then shows on both pages, in the digest and in the
app's Connect sheet), that people, clusters, tags and named bubbles join projects, that every change can be undone, and that
damaged ties, full storage and a backup on view do no harm.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_connect.py [--url http://127.0.0.1:8765] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os
import random
import sys

from playwright.async_api import async_playwright

BAD = [0]
REST = "!MAP.busy&&!MAP.moving"
SPOT = "id=>{const r=document.querySelector('#pmap canvas').getBoundingClientRect(),q=MAP.screen(id);return [r.x+q[0],r.y+q[1]]}"
SAVED = "JSON.stringify([localStorage.getItem('controlcenter.v1'),localStorage.getItem('hpctracker.v1')])"
OPEN = "!!document.querySelector('dialog[open]:not(.pm-back)')"
HUBS = "id=>MAP.links.filter(e=>e.a.id===id&&e.b.type==='project').map(e=>e.b.key).sort()"


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {info}" if info != "" and not cond else ""))
    BAD[0] += not cond


async def main(a):
    seed = json.load(open(a.seed))
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        errs = []

        async def fresh(data, **kw):
            s = {**data, "suite.apps": '{"off":{},"at":1}'}
            c = await b.new_context(viewport={"width": 390, "height": 844}, **kw)
            await c.add_init_script("try{if(!localStorage.__s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}}catch(_){}" % json.dumps(s))
            pg = await c.new_page()
            pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            return c, pg

        async def until(pg, js, ms=20000):
            for _ in range(ms // 50):
                if await pg.evaluate(js): return True
                await pg.wait_for_timeout(50)
            return False

        async def open_map(pg):
            await pg.goto(a.url + "/control-center.html#map")
            await pg.wait_for_selector("#pmap .pm-leg button")
            await until(pg, REST)

        async def carry(pg, n, to, drop=True, n_steps=16):
            """n to a node or to a point; the projects stand still while something is carried"""
            x, y = await pg.evaluate(SPOT, n); await pg.mouse.move(x, y); await pg.mouse.down()
            await pg.mouse.move(x + 20, y + 20); await pg.mouse.move(x + 32, y + 26)
            if isinstance(to, str) and await pg.evaluate("!!MAP.selected"): await pg.wait_for_timeout(60)
            await pg.wait_for_timeout(80)
            if isinstance(to, str):                    # a focus is left first, and the camera flies out
                last = None
                for _ in range(40):
                    q = await pg.evaluate(SPOT, to)
                    if last and abs(q[0] - last[0]) + abs(q[1] - last[1]) < .5: break
                    last = q; await pg.wait_for_timeout(60)
                X, Y = q
            else: X, Y = to
            for i in range(1, n_steps + 1): await pg.mouse.move(x + 32 + (X - x - 32) * i / n_steps, y + 26 + (Y - y - 26) * i / n_steps)
            await pg.wait_for_timeout(80)
            if drop: await pg.mouse.up(); await pg.wait_for_timeout(120)

        async def settle(pg): await until(pg, REST)
        async def saved(pg): return json.loads(await pg.evaluate("localStorage.getItem('controlcenter.v1')||'{}'"))
        async def jobproj(pg, i): return await pg.evaluate("i=>JSON.parse(localStorage.getItem('hpctracker.v1')).allocs.find(j=>j.id===i).proj", i)

        c, pg = await fresh(seed); await open_map(pg)
        job, src, dst = "allocs|al2", "cutinase qm/mm", "esterase kinetics"
        ok("the HPC project starts in one project", await pg.evaluate(HUBS, job) == [src])
        s0 = await pg.evaluate(SAVED); place = await pg.evaluate("id=>MAP.nodes.filter(n=>n.id===id).map(n=>[n.x,n.y])[0]", job)

        # aiming
        await carry(pg, job, "project|" + dst, drop=False)
        ok("the map says where it would go", await pg.inner_text(".pm-say") == "Connect to Esterase kinetics", await pg.inner_text(".pm-say"))
        await pg.mouse.up(); await pg.wait_for_timeout(150)
        ok("letting go on a project asks", await pg.evaluate(OPEN) and "Connect to Esterase kinetics?" in await pg.inner_text("#sheet, .sheet"))
        ok("and nothing is saved before the answer", await pg.evaluate(SAVED) == s0)
        await pg.click(".sheet [data-close]"); await settle(pg); await pg.wait_for_timeout(200)
        now = await pg.evaluate("id=>MAP.nodes.filter(n=>n.id===id).map(n=>[n.x,n.y,n.ox,n.oy])[0]", job)
        ok("cancel: nothing saved, and it goes home", await pg.evaluate(SAVED) == s0 and abs(now[0] - place[0]) + abs(now[1] - place[1]) < 90 and abs(now[2]) + abs(now[3]) < 1, [place, now])
        ok("cancel: the hint is gone", not await pg.is_visible(".pm-say"))

        # places where nothing should be asked
        await carry(pg, job, "project|" + src); ok("its own project does not ask", not await pg.evaluate(OPEN)); await settle(pg)
        r = await pg.evaluate("(()=>{const r=document.querySelector('.pm-stage').getBoundingClientRect(),P=MAP.nodes.filter(n=>n.type==='project').map(n=>MAP.screen(n.id));for(let y=60;y<r.height-20;y+=12)for(let x=20;x<r.width-20;x+=12)if(P.every(q=>Math.hypot(q[0]-x,q[1]-y)>95))return [r.x+x,r.y+y]})()")
        if r: await carry(pg, job, r); ok("an empty spot does not ask", not await pg.evaluate(OPEN)); await settle(pg)
        await carry(pg, job, "project|" + dst, drop=False)
        await pg.evaluate("document.querySelector('#pmap canvas').dispatchEvent(new PointerEvent('pointercancel',{pointerId:1,pointerType:'mouse',bubbles:true}))"); await pg.wait_for_timeout(200)
        ok("a gesture taken away by the phone does not ask", not await pg.evaluate(OPEN) and not await pg.is_visible(".pm-say")); await pg.mouse.up(); await settle(pg)
        ok("still nothing saved", await pg.evaluate(SAVED) == s0)

        # both
        await carry(pg, job, "project|" + dst); await pg.click(".tie-k .best"); await pg.wait_for_timeout(500)
        ok("both: tied to the two projects on the map", await until(pg, "(%s)('%s').length===2" % (HUBS, job), 3000))
        ok("both: the app still has its own project", await jobproj(pg, "al2") == "Cutinase QM/MM")
        ok("both: it stands on both pages", await pg.evaluate("['Esterase kinetics','Cutinase QM/MM'].every(p=>projectData(p).allocs.some(j=>j.id==='al2'))"))
        ok("both: the projects have it in common", await pg.evaluate("commonOf('esterase kinetics',projectList()).some(c=>c.key==='cutinase qm/mm'&&c.by.some(n=>n.id==='allocs|al2'))"))
        ok("both: the map comes to rest", await until(pg, REST))
        st = await pg.evaluate("document.querySelector('#toast').innerText"); ok("both: it can be undone", "Undo" in st, st)
        await pg.reload(); await pg.wait_for_selector("#pmap .pm-leg button"); await settle(pg)
        ok("both: it is still so after a restart", len(await pg.evaluate(HUBS, job)) == 2)
        await pg.evaluate("window.showProject('esterase kinetics')"); await pg.wait_for_timeout(300)
        ok("the page says what the projects have in common", "In common" in await pg.inner_text("#v-projects"))
        await pg.click('[data-op="proj-map"]'); await pg.wait_for_timeout(700)
        ok("and shows it on the map", await pg.evaluate("MAP.selected&&MAP.selected.id") == "project|" + dst)
        ok("a project's panel names the projects it shares with", await pg.evaluate("[...document.querySelectorAll('.pm-panel [data-node]')].some(b=>/Cutinase/.test(b.innerText))"), await pg.inner_text(".pm-panel"))
        lk = await pg.evaluate("""()=>{const j=D.allocs.find(j=>j.id==='al2'),o=D.entries.find(e=>/esterase/i.test(e.proj)),text=i=>{const d=SuiteLink.connect({...i,setProj(){}}),t=d.innerText;d.close();return t};
          return [text({app:'jobs',id:'al2',title:j.name,proj:j.proj}),text({app:'log',id:o.id,title:'x',proj:o.proj}),j.name]}""")
        ok("the app's Connect sheet knows", "Also in Esterase kinetics" in lk[0] and lk[2] in lk[1], lk)

        # disconnect: from its own project the other takes over
        await pg.evaluate("id=>MAP.focus(id)", job); await settle(pg)
        ok("the panel can disconnect both", await pg.locator(".pm-panel [data-op=tie-off]").count() == 2)
        s1 = await pg.evaluate(SAVED)
        await pg.click('.pm-panel [data-op=tie-off][data-key="cutinase qm/mm"]'); await pg.wait_for_timeout(500)
        ok("disconnected from its own, it lives in the other", await jobproj(pg, "al2") == "Esterase kinetics" and await pg.evaluate(HUBS, job) == [dst] and not (await saved(pg)).get("ties"), await saved(pg))
        await pg.click("#toast button"); await pg.wait_for_timeout(500)
        same = lambda *S: len({json.dumps([json.loads(x) for x in json.loads(t) if x]) for t in S}) == 1
        ok("undo puts back exactly what was there", same(s1, await pg.evaluate(SAVED)) and len(await pg.evaluate(HUBS, job)) == 2)
        await pg.click('.pm-panel [data-op=tie-off][data-key="esterase kinetics"]'); await pg.wait_for_timeout(500)
        ok("or only the tie goes", await pg.evaluate(HUBS, job) == [src] and await jobproj(pg, "al2") == "Cutinase QM/MM")

        # move, out of a focus; and the project it leaves stays even when that was all it had
        await pg.evaluate("MAP.back()"); await settle(pg)
        await pg.evaluate("()=>{const h=JSON.parse(localStorage.getItem('hpctracker.v1'));h.allocs.push({id:'only',name:'All there is',total:5,used:1,proj:'Lonely',added:Date.now()});localStorage.setItem('hpctracker.v1',JSON.stringify(h))}")
        await pg.evaluate("refresh(false)"); await until(pg, "MAP.nodes.some(n=>n.id==='allocs|only')"); await settle(pg)
        await pg.evaluate("MAP.focus('project|lonely')"); await settle(pg)
        await carry(pg, "allocs|only", "project|" + dst)
        ok("dragging out of a focus reaches the other projects", await pg.evaluate(OPEN) and await pg.evaluate("MAP.selected") is None)
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300); await settle(pg)
        ok("and cancelling goes back to that focus", await pg.evaluate("MAP.selected&&MAP.selected.id") == "project|lonely")
        await carry(pg, "allocs|only", "project|" + dst); await pg.click("#tieMove"); await pg.wait_for_timeout(500)
        ok("move: only in the new one", await pg.evaluate(HUBS, "allocs|only") == [dst] and await jobproj(pg, "only") == "Esterase kinetics")
        ok("move: the project it left is still there", await pg.evaluate("MAP.nodes.some(n=>n.id==='project|lonely')"))
        await pg.click("#toast button"); await pg.wait_for_timeout(500)
        ok("move: undone", await jobproj(pg, "only") == "Lonely" and "lonely" not in (await saved(pg)).get("projects", {}), await saved(pg))

        # what is in no project, and what has no project of its own
        await pg.evaluate("document.querySelector('.pm-leg [data-kind=loose]').click()"); await settle(pg)
        await carry(pg, "ideas|i4", "project|" + dst); t = await pg.inner_text(".sheet"); await pg.click(".sheet .primary"); await pg.wait_for_timeout(500)
        ok("something without a project is put in it", "no project yet" in t and await pg.evaluate("JSON.parse(localStorage.getItem('ideaboard.v1')).find(i=>i.id==='i4').proj") == "Esterase kinetics", t)
        kind = await pg.evaluate("(()=>{const n=MAP.nodes.find(n=>/^(topics|schemes|whits)\\|/.test(n.id));return n&&n.id})()")
        await settle(pg); free = await pg.evaluate("id=>{const h=new Set((%s)(id));return MAP.nodes.find(n=>n.type==='project'&&!h.has(n.key)).key}" % HUBS, kind)
        await carry(pg, kind, "project|" + free); await pg.click(".sheet .primary"); await pg.wait_for_timeout(500)
        ok("a radar topic or structure can be tied too", free in await pg.evaluate(HUBS, kind) and {"n": kind, "p": free} in (await saved(pg))["ties"], [kind, free])

        # a white ring: a cluster, a person or a tag
        await pg.evaluate("document.querySelector('.pm-leg [data-kind=loose]').click()"); await settle(pg)
        ring = await pg.evaluate("MAP.nodes.find(n=>n.type==='shared').id"); far = await pg.evaluate("r=>{const h=hubsOf(NET).get(r);return MAP.nodes.find(n=>n.type==='project'&&!h.has(n.id)).key}", ring)
        await carry(pg, ring, "project|" + far); await pg.click(".sheet .primary"); await pg.wait_for_timeout(500)
        ok("a ring is tied to another project", await pg.evaluate(HUBS, ring) == [far])
        ok("and counts as something in common", await pg.evaluate("([r,k])=>commonOf(k,projectList()).some(c=>c.by.some(n=>n.id===r))", [ring, far]))

        # project to project
        await settle(pg); await carry(pg, "project|pet models", "project|lipase md")
        ok("a project on a project asks what they share", "have in common" in await pg.inner_text(".sheet"))
        await pg.click(".sheet .primary"); ok("a name is needed", "name" in await pg.inner_text("#sheetHint"))
        await pg.fill("#tieName", '<img src=x onerror="window.__x=1"> sampling'); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(600)
        own = await pg.evaluate("(MAP.nodes.find(n=>n.kind==='own')||{}).id")
        ok("a named bubble joins them", own and await pg.evaluate(HUBS, own) == ["lipase md", "pet models"])
        await settle(pg); await pg.evaluate("id=>MAP.focus(id)", own); await settle(pg); await pg.click('[data-op="own-name"]'); await pg.fill("#tieName", "Umbrella sampling"); await pg.click(".sheet .primary"); await pg.wait_for_timeout(500)
        ok("it can be renamed", await pg.evaluate("id=>MAP.nodes.find(n=>n.id===id).title", own) == "Umbrella sampling")
        await pg.evaluate("MAP.back()"); await settle(pg); await carry(pg, own, "project|laccase"); await pg.click(".sheet .primary"); await pg.wait_for_timeout(500)
        ok("and dragged to a third project", len(await pg.evaluate(HUBS, own)) == 3)
        await settle(pg); await pg.evaluate("askConnect(NET.nodes.find(n=>n.id==='project|esterase kinetics'),NET.nodes.find(n=>n.id==='project|laccase'))"); await pg.fill("#tieName", "umbrella  SAMPLING"); await pg.click(".sheet .primary"); await pg.wait_for_timeout(500)
        ok("the same name is the same bubble", len((await saved(pg))["shared"]) == 1 and len(await pg.evaluate(HUBS, own)) == 4)
        await settle(pg); await pg.evaluate("id=>MAP.focus(id)", own); await settle(pg)
        for k in ("laccase", "esterase kinetics", "pet models"):
            await pg.click(f'.pm-panel [data-op=tie-off][data-key="{k}"]'); await pg.wait_for_timeout(350)
        ok("with one project left it is still there", await pg.evaluate(HUBS, own) == ["lipase md"])
        await pg.click('[data-op="own-del"]'); await pg.wait_for_timeout(400)
        ok("removed, nothing of it stays", not (await saved(pg))["shared"] and not any(t["n"] == own for t in (await saved(pg))["ties"]) and await pg.evaluate("MAP.selected") is None)
        await pg.click("#toast button"); await pg.wait_for_timeout(400); ok("and comes back with undo", await pg.evaluate(HUBS, own) == ["lipase md"])
        ok("no name is ever run as HTML", not await pg.evaluate("window.__x"))

        # the panel does the same without dragging
        await settle(pg); await pg.evaluate("id=>MAP.focus(id)", job); await settle(pg); await pg.click(".pm-panel [data-op=tie]"); await pg.wait_for_timeout(300)
        await pg.click('.lk-menu button:has-text("PET models")'); await pg.wait_for_timeout(300); await pg.click(".tie-k .best"); await pg.wait_for_timeout(500)
        ok("Connect in the panel does the same", "pet models" in await pg.evaluate(HUBS, job))

        # a tie to something deleted is left alone; a deleted project takes its ties along
        await pg.evaluate("()=>{const s=settings();saveSettings({projects:{...s.projects,gone:{name:'Gone',kw:[]}},ties:[...s.ties,{n:'allocs|nothere',p:'laccase'},{n:'allocs|al2',p:'gone'},{n:'allocs|al2',p:'never was'}]})}"); await pg.evaluate("refresh(false)"); await pg.wait_for_timeout(400)
        ok("ties to what is gone are ignored", await pg.evaluate("MAP.nodes.some(n=>n.id==='project|gone')&&!MAP.nodes.some(n=>n.id==='allocs|nothere')"))
        await pg.evaluate("deleteProj(projectList(true).find(p=>p.key==='gone'))"); await pg.click("dialog[open] button.danger[type=submit]"); await pg.wait_for_timeout(400)
        ok("a removed project takes its ties along", not any(t["p"] == "gone" for t in (await saved(pg))["ties"]))

        # full storage, and a backup on view
        s2 = await pg.evaluate(SAVED)
        await pg.evaluate("()=>{window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='controlcenter.v1')throw new DOMException('full','QuotaExceededError');return __set.call(this,k,v)}}")
        await pg.evaluate("askConnect(NET.nodes.find(n=>n.id==='allocs|al2'),NET.nodes.find(n=>n.id==='project|esterase kinetics'))"); await pg.wait_for_timeout(200); await pg.click("#tieMove"); await pg.wait_for_timeout(400)
        j2 = await pg.evaluate("[JSON.parse(localStorage.getItem('hpctracker.v1')).allocs.find(j=>j.id==='al2').proj,D.allocs.find(j=>j.id==='al2').proj]")
        ok("full storage: half a change is taken back", j2[0] == j2[1] and "full" in await pg.inner_text("#toast"), [j2, await pg.inner_text("#toast")])
        await pg.evaluate("Storage.prototype.setItem=__set;0")
        await pg.evaluate("window.__cw=SRC.mode;SRC.mode='backup'"); await pg.evaluate("askConnect(NET.nodes.find(n=>n.id==='allocs|al2'),NET.nodes.find(n=>n.id==='project|esterase kinetics'))"); await pg.wait_for_timeout(200)
        ok("a backup on view is not written to", not await pg.evaluate(OPEN) and "backup" in await pg.inner_text("#toast")); await c.close()

        # with fingers
        c, pg = await fresh(seed, has_touch=True, is_mobile=True, device_scale_factor=2); await open_map(pg); cdp = await c.new_cdp_session(pg)
        async def touch(t, *pts): await cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
        async def finger(n, to, second=False):
            x, y = await pg.evaluate(SPOT, n); await touch("touchStart", (x, y)); await touch("touchMove", (x + 20, y + 12)); await pg.wait_for_timeout(120); X, Y = await pg.evaluate(SPOT, to)
            for i in range(1, 11): await touch("touchMove", (x + (X - x) * i / 10, y + (Y - y) * i / 10)); await pg.wait_for_timeout(16)
            if second: await touch("touchStart", (X, Y), (X - 80, Y + 90)); await pg.wait_for_timeout(60)
            await touch("touchEnd"); await pg.wait_for_timeout(250)
        await finger(job, "project|" + dst, second=True); ok("a second finger calls it off", not await pg.evaluate(OPEN)); await settle(pg)
        await pg.click('[data-pm="fit"]'); await settle(pg)
        await finger(job, "project|" + dst); ok("a finger can do it", await pg.evaluate(OPEN)); await pg.click(".tie-k .best"); await pg.wait_for_timeout(500)
        ok("and it is saved", len(await pg.evaluate(HUBS, job)) == 2); await settle(pg)
        # a project out of view comes into it when the finger waits at the edge
        q = await pg.evaluate("(()=>{const h=new Set(MAP.links.filter(e=>e.a.id==='allocs|al1'&&e.b.type==='project').map(e=>e.b.id));return MAP.nodes.filter(n=>n.type==='project'&&!h.has(n.id)).map(n=>n.id)})()")
        for _ in range(4): await pg.evaluate("document.querySelector('#pmap canvas').focus()"); await pg.keyboard.press("+")
        await settle(pg); seen = await pg.evaluate("L=>{const s=document.querySelector('.pm-stage').getBoundingClientRect(),i=id=>{const q=MAP.screen(id);return q[0]>0&&q[1]>0&&q[0]<s.width&&q[1]<s.height};const it=MAP.nodes.find(n=>n.type==='item'&&i(n.id)&&MAP.screen(n.id)[0]>70&&MAP.screen(n.id)[0]<s.width-70&&MAP.screen(n.id)[1]>70&&MAP.screen(n.id)[1]<s.height-70);const h=new Set(MAP.links.filter(e=>e.a.id===it.id).map(e=>e.b.id));const o=MAP.nodes.filter(n=>n.type==='project'&&!h.has(n.id)&&!i(n.id)).map(n=>({id:n.id,q:MAP.screen(n.id)}))[0];return o&&{it:it.id,o,w:s.width,h:s.height,x:s.x,y:s.y}}", q)
        if seen:
            x, y = await pg.evaluate(SPOT, seen["it"]); await touch("touchStart", (x, y)); await touch("touchMove", (x + 30, y)); await pg.wait_for_timeout(80)
            ox, oy = seen["o"]["q"]; ex = seen["x"] + min(max(ox, 6), seen["w"] - 6); ey = seen["y"] + min(max(oy, 6), seen["h"] - 6)
            for i in range(1, 9): await touch("touchMove", (x + 30 + (ex - x - 30) * i / 8, y + (ey - y) * i / 8))
            ok("waiting at the edge brings a project into view", await until(pg, "(()=>{const s=document.querySelector('.pm-stage').getBoundingClientRect(),q=MAP.screen('%s');return q[0]>10&&q[1]>10&&q[0]<s.width-10&&q[1]<s.height-10})()" % seen["o"]["id"], 6000), seen)
            await touch("touchEnd"); await pg.wait_for_timeout(200)
        await c.close()

        # less motion
        c, pg = await fresh(seed, reduced_motion="reduce"); await open_map(pg)
        await pg.evaluate("MAP.focus('project|cutinase qm/mm')"); await settle(pg); await carry(pg, job, "project|" + dst)
        ok("reduced motion: it works the same, out of a focus", await pg.evaluate(OPEN)); await pg.click(".tie-k .best"); await pg.wait_for_timeout(500)
        ok("reduced motion: saved, and still", len(await pg.evaluate(HUBS, job)) == 2 and await until(pg, REST, 3000)); await c.close()

        # damaged ties
        rnd = random.Random(3); junk = [None, 0, "", "zz", [], {}, [None], {"n": None, "p": 3}, {"n": "allocs|al2"}, {"n": "|", "p": "laccase"}, {"n": "shared|own|", "p": "laccase"}, {"n": "project|laccase", "p": "pet models"}, {"n": "allocs|al2", "p": "__proto__"}, {"id": "constructor", "name": "x"}, {"id": 4, "name": {}}, True, 1e99]
        n = len(errs)
        for i in range(a.rounds):
            pick = lambda: rnd.choice(junk) if rnd.random() < .2 else [rnd.choice(junk) for _ in range(6)] + [{"n": "allocs|al2", "p": "laccase"}, {"n": "shared|own|a", "p": "laccase"}, {"id": "a", "name": "A"}]
            c, pg = await fresh({**seed, "controlcenter.v1": json.dumps({"ties": pick(), "shared": pick(), "projects": rnd.choice([None, [], {}, {"laccase": None}, {"x": {"kw": 4}}])})})
            await pg.goto(a.url + "/control-center.html#map"); await pg.wait_for_selector("#pmap .pm-leg button")
            await pg.evaluate("projectList().forEach(p=>{projectData(p.name);commonOf(p.key,projectList());digestMD(30,p.name)});MAP.nodes.slice(0,8).forEach(n=>MAP.focus(n.id));SuiteLink.connect({app:'jobs',id:'j1',title:'x',proj:'',setProj(){}})")
            if len(errs) > n: print("     round", i, errs[-1]); n = len(errs)
            await c.close()
        await b.close()
    ok("no script errors", not errs, errs[:3])
    print("all good" if not BAD[0] else f"{BAD[0]} failed")
    sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://127.0.0.1:8765", help="address of the test server (default %(default)s)")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py (default %(default)s)")
    ap.add_argument("--rounds", type=int, default=15, help="how many times to open the map with randomly damaged ties (default 15)")
    asyncio.run(main(ap.parse_args()))
