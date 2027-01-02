"""Long lists in groups that open and close: every app with a lot in it, the ways of grouping, searching, adding, and the control
center (Today, a project, search, things without a project). With the data of big_data.py.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_folds.py
"""
import asyncio
import json
import os
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE / "tests"))
from big_data import big, plain  # noqa: E402

BASE, FAIL = os.environ.get("BASE", "http://127.0.0.1:8765"), []
BIG, SEED = big(), json.loads((HERE / "out/seed.json").read_text())


def check(ok, what, more=""):
    print("ok  " if ok else "FAIL", what, "" if ok else str(more)[:500]); ok or FAIL.append(what)


# page, key of the list, how many things are in it, how to get there, what one thing looks like
LISTS = [("hpc-workbench#jobs", "hpctracker.groups", lambda d: len(d["hpctracker.v1"]["jobs"]), "document.querySelector('.chip[data-f=all]').click()", "article.job"),
         ("hpc-workbench#jobs", "hpctracker.projects", lambda d: len(d["hpctracker.v1"]["allocs"]), "document.querySelector('[data-view=allocs]').click()", "article.alloc"),
         ("hpc-workbench#bench", "benchlog.groups", lambda d: len(d["benchlog.v1"]["runs"]), "", "#list article"),
         ("hpc-workbench#commands", "cmdvault.view", lambda d: len(d["cmdvault.v1"]["cmds"]), "", "#list article"),
         ("hpc-workbench#assays", "assays.view", lambda d: len(d["assays.v1"]["assays"]), "", "#list article"),
         ("hpc-workbench#inventory", "inventory.view", lambda d: len(d["inventory.v1"]["items"]), "", "#list article"),
         ("lab-notebook#log", "researchlog.view", lambda d: len(d["researchlog.v1"]["entries"]), "", "#list article"),
         ("lab-notebook#log", "researchlog.meetings", lambda d: sum(e["kind"] == "meeting" for e in d["researchlog.v1"]["entries"]), "document.querySelector('[data-tab=meetings]').click()", "#list article"),
         ("lab-notebook#deadlines", "todos.view", lambda d: sum(len(e.get("actions", [])) for e in d["researchlog.v1"]["entries"]) + len(d["deadlines.v1"]["todos"]), "document.querySelector('[data-o=\"\"]').click()", "#list article.act"),
         ("lab-notebook#ideas", "ideaboard.view.spark", lambda d: sum(i["stage"] == "spark" for i in d["ideaboard.v1"]), "", ".col.active article"),
         ("lab-notebook#deadlines", "deadlines.view", lambda d: len(d["deadlines.v1"]["items"]), "document.querySelector('[data-tab=dates]').click()", "#list article.dl"),
         ("lab-notebook#protocols", "protocols.view", lambda d: len(d["protocols.v1"]["protocols"]), "", "#list article"),
         ("lab-notebook#protocols", "protocols.runs", lambda d: len(d["protocols.v1"]["runs"]), "document.querySelector('[data-tab=runs]').click()", "#runs article"),
         ("lab-notebook#pipelines", "pipelines.view", lambda d: len(d["pipelines.v1"]["pipelines"]), "", "#list article"),
         ("lab-notebook#pipelines", "pipelines.runs", lambda d: len(d["pipelines.v1"]["runs"]), "document.querySelector('[data-tab=runs]').click()", "#runs article"),
         ("literature-hub#papers", "paperlib.view", lambda d: len(d["paperlib.v1"]["papers"]), "", "#list article"),
         ("literature-hub#radar", "litradar.view", None, "", "#list article")]


async def main():
    data = {k: json.loads(v) for k, v in BIG.items()}
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)

        async def phone(seed):
            c = await b.new_context(viewport={"width": 412, "height": 915}, reduced_motion="reduce", has_touch=True, is_mobile=True)
            await c.add_init_script("try{if(window.top===window&&!localStorage.t0){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,s[k]);localStorage.t0=1}}catch(e){}" % json.dumps(seed))
            await c.route("**/*", lambda r: r.continue_() if r.request.url.startswith(("http://127", "data:", "blob:")) else r.abort())
            p = await c.new_page(); p.errs, p.say = [], []
            p.on("pageerror", lambda e: p.errs.append(str(e)[:300]))
            p.on("dialog", lambda d: asyncio.ensure_future(d.accept(p.say.pop(0) if p.say else None)))
            return p

        async def app(p, where, js=""):
            s, a = where.split("#"); await p.goto("about:blank"); await p.goto(f"{BASE}/{s}.html#{a}"); await p.wait_for_timeout(1100)
            f = next(x for x in p.frames[::-1] if x != p.main_frame)
            if js: await f.evaluate(js); await p.wait_for_timeout(150)
            return f

        # opens every line there is, also those in others: what is drawn, and what waits behind "Show more"
        OPEN = """card=>{for(let i=0;i<400;i++){const b=[...document.querySelectorAll('.ghd[aria-expanded=false]')].find(x=>x.offsetParent);if(!b)break;b.click()}
          return [[...document.querySelectorAll(card)].filter(x=>x.offsetParent).length,[...document.querySelectorAll('[data-gmore]')].filter(x=>x.offsetParent).reduce((n,b)=>n+ +b.textContent.match(/[0-9]+/)[0],0)]}"""
        GR = "k=>Groups.get(k).groups.map(g=>[g.title,g.vis.length,g.on])"

        # ---------------------------------------------------------------- every app with a lot in it
        p = await phone(BIG)
        for where, key, count, js, card in LISTS:
            f = await app(p, where, js); G = await f.evaluate(GR, key); total = count(data) if count else sum(g[1] for g in G); shown = await f.locator(card + ":visible").count(); screens = await f.evaluate("(document.scrollingElement.scrollHeight)/innerHeight")
            check(G and sum(g[1] for g in G) == total and not any(g[2] for g in G) and shown == 0 and screens < 2.6, f"{key}: {total} things in {len(G)} lines, all folded, {screens:.1f} screens", [G, shown])
            bad = []
            for w in await f.evaluate("k=>Groups.get(k).ways().map(w=>w.id)", key):
                await f.evaluate("([k,w])=>Groups.get(k).pick(w)", [key, w]); g = await f.evaluate(GR, key); n = await f.locator(card + ":visible").count()
                if w != "none" and (not g or sum(x[1] for x in g) != total or n or not all(x[0] for x in g)): bad.append([w, g, n])
                n = await f.evaluate(OPEN, card)
                if n[0] + n[1] != total: bad.append([w, "all open", n, total])
                if g: await f.evaluate("k=>Groups.get(k).all(false)", key); m = await f.locator(card + ":visible").count(); m and bad.append([w, "all folded", m])
            check(not bad, "  every way of grouping holds all of them, and they open and fold together", bad)
        check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- with the finger, in the tracker
        p = await phone(BIG); f = await app(p, "hpc-workbench#jobs", "document.querySelector('.chip[data-f=all]').click()")
        h = f.locator(".ghd").nth(3); y0 = (await h.bounding_box())["y"]; t = await h.inner_text(); await h.tap(); await p.wait_for_timeout(200)
        check(abs((await h.bounding_box())["y"] - y0) < 2 and await h.get_attribute("aria-expanded") == "true" and await f.locator("article.job:visible").count() == int(t.split("\n")[-1]), "a tap opens a group where it is", t)
        await f.locator("[data-gend]").tap(); await p.wait_for_timeout(200); y = (await h.bounding_box())["y"]; check(0 < y < 800 and await f.locator("article.job:visible").count() == 0, "the line at its end folds it, and it is in view", y)
        await h.focus(); await p.keyboard.press("Enter"); await p.wait_for_timeout(150); check(await f.evaluate("document.activeElement.matches('.ghd[aria-expanded=true]')"), "the same with the keyboard, which stays there")
        await f.evaluate("location.reload()"); await p.wait_for_timeout(900); f = next(x for x in p.frames[::-1] if x != p.main_frame); check(await f.locator("#jobs .ghd[aria-expanded=true]").count() == 1, "what is open stays open while the app is")
        await f.evaluate("Groups.get('hpctracker.groups').pick('cluster')"); c = p.context; p2 = await c.new_page(); f2 = None; p2.errs = []
        await p2.goto(f"{BASE}/hpc-workbench.html#jobs"); await p2.wait_for_timeout(1200); f2 = next(x for x in p2.frames[::-1] if x != p2.main_frame); s = await f2.evaluate("[Groups.get('hpctracker.groups').way,document.querySelectorAll('#jobs .ghd[aria-expanded=true]').length]")
        check(s == ["cluster", 0], "opened again it starts folded, grouped the way it was", s); await p2.close(); await f.evaluate("Groups.get('hpctracker.groups').pick('similar')")
        q = lambda v: f.evaluate("v=>{const s=document.querySelector('#search');s.value=v;s.dispatchEvent(new Event('input',{bubbles:true}))}", v)
        await f.evaluate("document.querySelector('.chip[data-f=all]').click()"); await q("lyso_WT_300K"); await p.wait_for_timeout(150); a = [await f.locator("article.job:visible").count(), await f.locator(".ghd").count()]; await q("lyso"); await p.wait_for_timeout(150); d = await f.locator("article.job:visible").count(); check(0 < a[0] <= 4 and d == 0, "a search with few results opens them, one with many does not", [a, d])
        await q(""); await p.wait_for_timeout(100); check(await f.locator("#jobs .ghd[aria-expanded=true]").count() == 1, "and what was open before is open again")
        await f.evaluate("document.querySelector('.ghd').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:300}))"); await p.wait_for_timeout(250); t = await f.inner_text("dialog.lk-pop[open]")
        check(all(x in t for x in ("Fold all", "Group by something else", "in a project", "Mark", "Delete")), "holding a heading: what can be done with all of it", t); await p.keyboard.press("Escape"); await p.wait_for_timeout(150)
        await f.click("[data-gby]"); await p.wait_for_timeout(250); t = await f.inner_text("dialog.lk-menu[open]"); check(all(x in t for x in ("Similar names", "Folder", "Project", "Nothing", "Smaller groups")), "how to group them is one tap away", t); await p.keyboard.press("Escape")
        many = [dict(j, id=f"z{i}_{j['id']}", name=f"{j['name']}_{'abcdefghijklmnop'[i]}") for i in range(16) for j in data["hpctracker.v1"]["jobs"]]
        await f.evaluate("j=>{const d=JSON.parse(localStorage.getItem('hpctracker.v1'));d.jobs=j;localStorage.setItem('hpctracker.v1',JSON.stringify(d));location.reload()}", many); await p.wait_for_timeout(2500); f = next(x for x in p.frames[::-1] if x != p.main_frame)
        t = await f.evaluate("()=>{const t=performance.now();document.querySelector('.chip[data-f=all]').click();return performance.now()-t}"); check(t < 1500, f"{len(many)} calculations are drawn in {t:.0f} ms", t); check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- something new, and a whole group into a project
        p = await phone(BIG); f = await app(p, "lab-notebook#ideas"); await f.fill("#qTitle", "Brand new"); await p.keyboard.press("Enter"); await p.wait_for_timeout(300); check(await f.locator("article:visible", has_text="Brand new").count() == 1, "what was just added is not hidden in a folded group")
        f = await app(p, "literature-hub#papers"); g = await f.evaluate("(()=>{const g=Groups.get('paperlib.view').groups[0];return [g.title,g.vis.length]})()"); ids = await f.evaluate("Groups.get('paperlib.view').groups[0].vis.map(p=>[p.id,p.proj])")
        await f.evaluate("document.querySelector('.ghd').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:300}))"); await p.wait_for_timeout(250); await f.click(f"dialog.lk-pop[open] button:has-text('Put all {g[1]} in a project')"); await p.wait_for_timeout(250); await f.click("dialog.lk-menu[open] button:has-text('Membranes')"); await p.wait_for_timeout(300)
        P = "ids=>{const d=JSON.parse(localStorage.getItem('paperlib.v1')).papers;return ids.map(i=>d.find(p=>p.id===i[0]).proj||'')}"; now = await f.evaluate(P, ids); await f.click(".toast button, #kitToast button, [class*=toast] button"); await p.wait_for_timeout(300); back = await f.evaluate(P, ids)
        check(set(now) == {"Membranes"} and back == [i[1] or "" for i in ids], "a whole group goes into a project, and comes back", [now[:4], back[:4]])
        await f.evaluate("Groups.get('litradar.view')"); f = await app(p, "literature-hub#radar"); await f.evaluate("(()=>{const F=Groups.get('litradar.view');F.o.menu(F.groups[0])[0].run()})()"); await p.wait_for_timeout(200); t = await f.inner_text(".ghd >> nth=0"); check("new" not in t.split(",")[0].split("\n")[1], "a topic of the radar is seen in one go", t); check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- Main
        p = await phone(BIG); await p.goto(f"{BASE}/control-center.html#today"); await p.wait_for_timeout(1500); H = lambda: p.evaluate("document.querySelector('#v-today').scrollHeight/innerHeight")
        h = await H(); rows = await p.locator("#s-attn .rows > *:visible").count(); n = await p.evaluate("attentionCount()"); check(h < 2.6 and rows <= 6 and n > 15, f"Today: {n} things to look at in {rows} lines, {h:.1f} screens")
        g = p.locator("#s-attn .ghd", has_text="Calculations that failed").first; t = await g.inner_text(); await g.tap(); await p.wait_for_timeout(250); sub = await p.locator("#s-attn .fdb .ghd").count(); await p.locator("#s-attn .fdb .ghd").first.tap(); await p.wait_for_timeout(250); check("failed" in t and sub >= 2 and await p.locator("#s-attn .fdb .fdb .row").count() >= 2, "failed calculations open into those with similar names, and those into the calculations", [t, sub])
        await p.evaluate("refresh(false)"); await p.wait_for_timeout(400); check(await p.locator("#s-attn .fdb .fdb .row").count() >= 2, "which stay open when the page is drawn again")
        await p.evaluate("document.querySelectorAll('[data-op=goto-day]:not([disabled])')[2].click()"); await p.wait_for_timeout(400); check(await p.locator(".agenda > .fd.on").count() == 1, "a day tapped on the ridge opens")
        await p.evaluate("document.querySelector('[data-sec=calc]').open=true"); await p.wait_for_timeout(150); done = await p.evaluate("D.jobs.filter(j=>j.status==='done').length"); await p.evaluate("(()=>{const F=Groups.get('cc.toanalyse'),g=F.groups[0];window.__n=g.vis.length;F.o.menu(g)[0].run()})()"); await p.wait_for_timeout(500); left = await p.evaluate("[D.jobs.filter(j=>j.status==='done').length,window.__n]")
        await p.click("#toast button"); await p.wait_for_timeout(500); back = await p.evaluate("D.jobs.filter(j=>j.status==='done').length"); check(left[0] == done - left[1] and left[1] > 1 and back == done, "a group is marked analysed at once, and undone", [done, left, back])
        await p.evaluate("()=>{UI.set('proj','cutinase qm/mm');go?.('projects')}" if False else "location.hash='projects'"); await p.wait_for_timeout(500); await p.evaluate("()=>{UI.set('proj','cutinase qm/mm');render()}"); await p.wait_for_timeout(300)
        r = await p.evaluate("(()=>{const v=document.querySelector('#v-projects');return [v.scrollHeight/innerHeight,v.querySelectorAll('.ghd').length,projectData('Cutinase QM/MM').jobs.length]})()"); check(r[0] < 9 and r[1] > 8 and r[2] > 40, f"a project with {r[2]} calculations and the rest takes {r[0]:.1f} screens", r)
        await p.evaluate("()=>{location.hash='search';const q=document.querySelector('#q');q.value='lyso';q.dispatchEvent(new Event('input',{bubbles:true}))}"); await p.wait_for_timeout(500); r = await p.evaluate("[document.querySelectorAll('#qOut .rows:first-of-type > .row').length,document.querySelectorAll('#qOut .ghd').length,Groups.get('cc.search').groups.reduce((n,g)=>n+g.vis.length,0),index().filter(r=>r.hay.includes('lyso')).length]")
        check(r[0] == 5 and r[1] > 2 and r[2] == r[3], "search: the best five, then a line for each app with all it found", r)
        await p.evaluate("()=>{location.hash='projects';openLoose()}"); await p.wait_for_timeout(400); await p.locator("#lsList [data-tick]").nth(1).tap(); await p.wait_for_timeout(150); r = await p.evaluate("[document.querySelectorAll('#lsList [data-tick]')[1].getAttribute('aria-checked'),Groups.get('cc.loose').groups[1].vis.length,document.querySelector('#lsGo').textContent]"); check(r[0] == "true" and str(r[1]) in r[2], "things without a project: a whole type ticked at once", r)
        # a link to one thing opens the group it is in
        L = await p.evaluate("""()=>{const a=D.allocs.find(a=>a.end<localDate(Date.now())),r=D.runs.find(r=>r.sys==='Cutinase dimer'),x=D.pruns[20],o=(id,q)=>[href(q[0],{...q[1],at:id}),id];
          return [o(a.id,[A.jobs,{pick:'allocs'}]),o(r.id,[A.bench,{find:'C'}]),o(x.id,[A.protocols,{pick:'runs'}]),[index().find(i=>i.app===A.jobs&&/^HPC project/.test(i.sub)).link,D.allocs[0].id]]}"""); bad = []
        for u, i in L:
            await p.goto("about:blank"); await p.goto(f"{BASE}/{u}"); await p.wait_for_timeout(1300); f = next(x for x in p.frames[::-1] if x != p.main_frame); r = await f.evaluate("id=>{const e=[...document.querySelectorAll('[data-id=\"'+id+'\"],[data-run=\"'+id+'\"]')].find(x=>x.offsetParent),b=e&&e.getBoundingClientRect();return e?[Math.round(b.top),innerHeight,document.querySelectorAll('.ghd[aria-expanded=true]').length]:null}", i)
            if not r or not 0 < r[0] < r[1]: bad.append([u, i, r])
        check(not bad, "a link to one thing opens the group it is in, and shows it", bad)
        check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- one series of calculations, one system in many sizes, and what older versions left behind
        p = await phone(plain()); f = await app(p, "hpc-workbench#jobs"); g = await f.evaluate(GR, "hpctracker.groups"); n = await f.locator("article.job:visible").count(); check(g == [["run_01 to run_24", 24, False]] and n == 0 and await f.locator("#jobs .ghd:visible").count() == 1, "24 calculations with nothing but numbers in their names are one line, folded", [g, n])
        await f.locator(".ghd").tap(); await p.wait_for_timeout(150); a = await f.locator("article.job:visible").count(); await f.locator("[data-gmore]").tap(); await p.wait_for_timeout(150); b2 = await f.locator("article.job:visible").count(); await f.locator(".ghd").tap(); await p.wait_for_timeout(150); check([a, b2, await f.locator("article.job:visible").count()] == [12, 24, 0], "it opens, shows more and folds", [a, b2])
        f = await app(p, "hpc-workbench#bench"); g = await f.evaluate(GR, "benchlog.groups"); check(await f.evaluate("Groups.get('benchlog.groups').way") == "atoms" and len(g) == 15 and g[0][0] == "15k to 15.1k atoms" and g[1][0] == "30,000 atoms" and not any(x[2] for x in g) and sum(x[1] for x in g) == 316, "316 benchmarks of one system are a line for each number of atoms, folded, whatever 3.12.0 had stored", g)
        t = await f.locator(".ghd").nth(1).inner_text(); await f.locator(".ghd").nth(1).tap(); await p.wait_for_timeout(200); r = await f.evaluate("(()=>{const g=Groups.get('benchlog.groups').groups[1].items,b=Math.max(...g.map(r=>r.perf)),T=[...document.querySelectorAll('.fdb .ghd')].map(h=>h.innerText.split('\\n'));return [new Set(g.map(r=>r.atoms)).size,b,T.filter(x=>/Fastest/.test(x[1])),T.map(x=>x[0])]})()")
        check(r[0] == 1 and len(r[2]) == 1 and f"{r[1]:.0f} ns/day" in r[2][0][1] and f"best {r[1]:.0f} ns/day" in t and r[3] == ["1 node", "2 nodes", "4 nodes", "8 nodes", "16 nodes", "32 nodes"], "a size opens into the numbers of nodes, and its line has the fastest of them", [t, r])
        await f.locator(".fdb .ghd").nth(5).tap(); await p.wait_for_timeout(150); check("for 500 ns" in await f.locator("#list article:visible").first.inner_text() and "Fastest" in await f.locator("#list article:visible").first.inner_text(), "those into the setups tried, with the length planned before 3.13")
        await f.evaluate("Groups.get('benchlog.groups').pick('system')"); await p.wait_for_timeout(100); a = await f.locator(".ghd:visible").count(); await f.locator(".ghd").tap(); await p.wait_for_timeout(150); b2 = await f.locator(".ghd:visible").count(); await f.locator(".ghd").nth(2).tap(); await p.wait_for_timeout(150); c = await f.locator(".ghd:visible").count(); check([a, b2, c] == [1, 16, 22], "by system: one line, its sizes in it, and the numbers of nodes in those", [a, b2, c])
        many = "(()=>{const d=JSON.parse(localStorage.getItem('benchlog.v1'));d.runs.forEach((r,i)=>{r.atoms=2000+i*9000});localStorage.setItem('benchlog.v1',JSON.stringify(d));localStorage.removeItem('benchlog.groups');location.reload()})()"
        await f.evaluate(many); await p.wait_for_timeout(1200); f = next(x for x in p.frames[::-1] if x != p.main_frame); g = await f.evaluate(GR, "benchlog.groups"); await f.locator(".ghd").nth(1).tap(); await p.wait_for_timeout(150); n = await f.locator(".fdb .ghd:visible").count(); check(len(g) == 6 and n > 1 and sum(x[1] for x in g) == 316, "very many sizes go in six ranges, with the sizes in them", [g, n]); check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- little data: three things or fewer, or eight to-dos, stay as they are, more are folded
        p = await phone(SEED); bad = []
        for where, key, count, js, card in LISTS:
            f = await app(p, where, js); r = await f.evaluate("k=>Groups.get(k).groups.map(g=>[g.title,g.on,g.vis.length])", key); n = await f.locator(card + ":visible").count()
            most = 8 if key == "todos.view" else 3                   # to-dos are short: eight of them still fit a screen
            if any(on for _, on, _ in r) or (n > most if not r else n > 0): bad.append([key, r, n])
        check(not bad, "short lists have no lines, all others are folded", bad); check(not p.errs, "no errors", p.errs[:4]); await b.close()
    print("\nall good" if not FAIL else f"\n{len(FAIL)} to look at"); sys.exit(bool(FAIL))


asyncio.run(main())
