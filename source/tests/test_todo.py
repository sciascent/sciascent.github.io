#!/usr/bin/env python3
"""To do, and what came with it in 5.10: to-dos from everywhere and deadlines in one app, what an email asks for (three languages),
references from BibTeX and RIS, reminders, and the notice of a newer version. The phone is made up (window.SuitesPhone).

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_todo.py [--base http://127.0.0.1:8765] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os

from playwright.async_api import async_playwright

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--base", default="http://127.0.0.1:8765"); ap.add_argument("--seed", default="out/seed.json"); a = ap.parse_args()
bad = []


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {str(info)[:700]}" if not cond else "")); cond or bad.append(name)


# what is asked for in a text, read on Saturday 2 January 2027: [what, when]
ASKS = [
    ("Hi Sam,\n\nThanks for the draft. Could you please send me the revised Figure 3 by Friday? We also need to upload the trajectories to Zenodo, and ask Lea for the nanoDSF data before 15 January.\n\nBest,\nElena",
     [("Send Elena the revised Figure 3", "2027-01-08"), ("Upload the trajectories to Zenodo", ""), ("Ask Lea for the nanoDSF data", "2027-01-15")]),
    ("Podes enviar-me os resultados até sexta-feira? Precisamos de rever a introdução e submeter o resumo até 20 de janeiro.\nObrigada,\nAna", [(None, "2027-01-08"), (None, None), (None, "2027-01-20")]),
    ("Hola Alex, ¿puedes enviarme el borrador mañana? Hay que pedir las horas de cálculo antes del 31 de enero.\nSaludos,\nMarta", [(None, "2027-01-03"), (None, "2027-01-31")]),
    ("Next steps:\n- Rerun windows 12-15\n- plot the PMF with error bars\n\nSee you", [("Rerun windows 12-15", ""), ("Plot the PMF with error bars", "")]),
    # nothing is asked here
    ("We develop enzymes that degrade PET. We should be able to reach 60 C. This could be used to test results.", []),
    ("1. Add 5 mL of buffer\n2. Incubate at 37 C for 30 min\n3. Centrifuge and discard the supernatant", []),
    ("Meeting moved to 3 pm. See you there.", []),
    ("Please let me know if you have any questions. Please do not hesitate to contact us.", [])]
BIB = """@article{rivera2025, title={{QM/MM} of a cutinase: 17.8\\,kcal/mol}, author={Rivera, S{\\'o}nia and {The PET Consortium}}, journal="Example J. Catal.", year=2025, doi={https://doi.org/10.1000/RIV.1}, keywords={cutinase, QM/MM}}
@string{x = {y}}
@comment{none}
@inproceedings{k2, title = {A talk}, booktitle = {Proc. of Something}, date = {2024-05-01}, author = {Lind, Maja}}
@misc{broken, title = {never closed
@book{k3, title={After a broken one}, author={Okafor, T.}, publisher={P}, year={1999}}
"""
RIS = "TY  - JOUR\nAU  - Costa, L.\nAU  - Sato, K.\nTI  - Lids of lipases\nT2  - Example Lett.\nPY  - 2026/03/01\nDO  - 10.1000/c.2\nER  - \n\nTY  - JOUR\nTI  - Without an author\nER  - \n"
PHONE = """window.SuitesAndroid={setBars(){},toast(){},saveFile(){return ''},copy(){return true},version(){return '5.10.0'}};window.__got=[];window.__say={state:'loading',part:.4,why:''};
  window.SuitesPhone={info(){return JSON.stringify({sdk:34,notify:localStorage.getItem('__may')!=='no'})},askNotify(){window.__asked=(window.__asked||0)+1},settings(){},remind(j){__got.push(JSON.parse(j))},update(...x){window.__up=x},updating(){return JSON.stringify(__say)}}"""
DESK = "window.SuitesDesktop={platform:'%s',arch:'%s',host:'x',version:'%s',bars(){},ask(){return null},saved(){},leaving(){},canGoBack(){return false},back(){},folder(){},show(){},share(){},remind(l){(window.__got=window.__got||[]).push(l)}}"


async def main():
    seed = {k: v if isinstance(v, str) else json.dumps(v) for k, v in json.load(open(a.seed)).items()}; seed["suite.apps"] = '{"off":{},"at":1}'
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None); errs = []

        async def open_(path, bridge="", version=None, more=None, **kw):
            c = await b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, service_workers="block", **kw)
            await c.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,s[k]);sessionStorage.s=1}}catch(e){}" % json.dumps({**seed, **(more or {})}))
            await c.add_init_script("Object.defineProperty(Navigator.prototype,'onLine',{get:()=>true})")          # also on a computer without a network
            if bridge: await c.add_init_script("if(window.top===window){" + bridge + "}")
            hits = []

            async def route(r):
                u = r.request.url
                if u.startswith((a.base, "data:", "blob:")): return await r.continue_()
                hits.append(u)
                if u == "https://sciascent.github.io/version.json" and version is not None: return await r.fulfill(status=200, body=version, headers={"access-control-allow-origin": "*", "content-type": "application/json"})
                await r.abort()
            await c.route("**/*", route); p = await c.new_page(); p.hits = hits; p.on("pageerror", lambda e: errs.append(f"{path}: {e}"[:300])); await p.goto(f"{a.base}/{path}"); await p.wait_for_timeout(1300); return p
        app = lambda p: next(f for f in p.frames[::-1] if f != p.main_frame)
        store = lambda p, k: p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'null')", k)
        todos = lambda p: p.evaluate("JSON.parse(localStorage.getItem('deadlines.v1')).todos")

        # ---------------------------------------------------------------- the app
        p = await open_("lab-notebook.html#deadlines"); f = app(p)
        t = await f.inner_text("#list"); ok("to-dos of my own and those agreed in meetings are in one list, others' are not", all(x in t for x in ("Send the protonation states to Lea", "Rerun umbrella windows", "Share the QM region")) and "Order 4-nitrophenyl" not in t and "travel form" not in t, t)
        ok("with where they come from", all(x in t for x in ("Email from Lea", "Weekly group meeting", "Constant-pH simulations")), t)
        await f.click("[data-o=wait]"); t = await f.inner_text("#list"); ok("what one waits for from others is a tap away", "Order 4-nitrophenyl" in t and "travel form" in t and "Send the protonation" not in t, t); await f.click("[data-o=me]")
        await f.click("#fab"); await f.fill("#tText", "Ask about the <b>booth</b>"); await f.fill("#tFrom", "Phone call"); await f.click("#tQuick button >> nth=1"); await f.click("#tform [type=submit]"); await p.wait_for_timeout(250)
        L = await todos(p); ok("a new one, with a day and where it comes from", L[-1]["text"] == "Ask about the <b>booth</b>" and L[-1]["from"] == "Phone call" and L[-1]["due"] and "Ask about the <b>booth</b>" in await f.inner_text("#list"), L[-1])
        await f.click("article.act:has-text('Share the QM region') [data-tick]"); await p.wait_for_timeout(600); m = await p.evaluate("JSON.parse(localStorage.getItem('researchlog.v1')).entries.flatMap(e=>e.actions||[]).find(x=>x.id==='a3').done"); ok("one from a meeting is ticked in the meeting", m is True, m)
        await f.click("article.act:has-text('Share the QM region') .tt") if await f.locator("article.act:has-text('Share the QM region') .tt").count() else None; await p.wait_for_timeout(150); await f.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        await f.click("article.act:has-text('Ask about the') .tt"); await f.click("#tDel"); await p.wait_for_timeout(300); n = len(await todos(p)); await f.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Undo'&&b.offsetParent).click()"); await p.wait_for_timeout(300); ok("deleted, and back with Undo", n == len(L) - 1 and len(await todos(p)) == len(L), [n, len(L)])
        await f.click("[data-tab=dates]"); t = await f.inner_text("main, body"); ok("the other tab has the deadlines", "Progress report" in t and "Send the protonation" not in await f.inner_text("#list")); await f.click("#fab"); await p.wait_for_timeout(150); t = await f.inner_text("#kinds, .kinds"); ok("with the type Manuscript", "Manuscript" in t, t); await f.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        await f.evaluate("location.reload()"); await p.wait_for_timeout(900); f = app(p); ok("it opens where it was left", await f.get_attribute("[data-tab=dates]", "aria-selected") == "true")
        for find, tab in (("travel form", "todos"), ("Progress report", "dates"), ("Order 4-nitro", "todos")):
            await p.goto("about:blank"); await p.goto(f"{a.base}/lab-notebook.html?find={find.replace(' ', '%20')}#deadlines"); await p.wait_for_timeout(1100); f = app(p); ok(f"a link to “{find}” finds it, in the right tab and whoever it is for", find in await f.inner_text("#list") and await f.get_attribute(f"[data-tab={tab}]", "aria-selected") == "true", await f.inner_text("#list"))
        # the other apps
        await p.goto(f"{a.base}/lab-notebook.html#log"); await p.wait_for_timeout(900); f = app(p); t = await f.inner_text("body"); ok("the log has no list of actions any more", not await f.locator("[data-tab=actions]").count()); await f.click("#fab"); await p.wait_for_timeout(200)
        await f.evaluate("document.querySelector('#pickEntry')?.click()"); await p.wait_for_timeout(200); t = await f.evaluate("[...document.querySelectorAll('#kinds button,.kinds button')].map(b=>b.textContent.trim())"); ok("and no type Idea", t and not any("Idea" in x for x in t) and "Result" in t, t)
        await p.goto(f"{a.base}/lab-notebook.html#ideas"); await p.wait_for_timeout(900); f = app(p); t = await f.evaluate("document.body.textContent"); ok("the idea board has no Outdoors, Minerals or Home", not any(x in t for x in ("Outdoors", "Minerals")) and await f.evaluate("![...document.querySelectorAll('button,option')].some(x=>x.textContent.trim()==='Home')")); await p.context.close()
        old = json.loads(seed["ideaboard.v1"]) + [{"id": "z1", "title": "A walk", "cat": "outdoors", "stage": "spark", "tags": [], "created": 1, "updated": 1}, {"id": "z2", "title": "A stone", "cat": "minerals", "stage": "spark", "tags": [], "created": 1, "updated": 1}]
        log = json.loads(seed["researchlog.v1"]); log["entries"].append({"id": "z3", "kind": "idea", "text": "An old idea in the log", "date": "2026-01-01", "added": 1, "updated": 1})
        p = await open_("lab-notebook.html#ideas", more={"ideaboard.v1": json.dumps(old), "researchlog.v1": json.dumps(log)}); f = app(p); t = await f.evaluate("document.body.textContent"); ok("ideas that were filed there are still here", "A walk" in t and "A stone" in t)
        await p.evaluate("suiteShow('log')"); await p.wait_for_timeout(900); f = app(p); ok("and so is an old log entry of the type Idea", "An old idea in the log" in await f.evaluate("Groups.get('researchlog.view').groups.length?JSON.stringify(Groups.get('researchlog.view').groups.flatMap(g=>g.vis.map(x=>x.text))):document.body.textContent")); await p.context.close()
        # Connect: a to-do from a paper
        p = await open_("literature-hub.html#papers"); f = app(p); await f.evaluate("SuiteLink.connect({app:'papers',id:'p2',title:'A practical guide',sub:'',text:'',proj:'',setProj(){}})"); await p.wait_for_timeout(200); await f.click(".lk-connect [data-a=todo]"); await p.wait_for_timeout(200)
        await f.fill(".lk-connect form input >> nth=0", "Try their replicate model"); await f.click(".lk-connect form [type=submit]"); await p.wait_for_timeout(300); x = (await todos(p))[-1]; ok("Connect makes a to-do that leads back to the paper", x["text"] == "Try their replicate model" and x.get("ref", {}).get("app") == "papers", x); await p.context.close()

        # ---------------------------------------------------------------- Main
        p = await open_("control-center.html#today"); t = await p.inner_text("#v-today"); ok("Today lists what is due, from both", "Rerun umbrella windows" in t and "to-dos due 1" in t and "Ask the plate reader service" in t, t[:900])
        ok("search finds to-dos", await p.evaluate("index().some(r=>r.hay.includes('travel form'))"))
        r = await p.evaluate("[digestMD(7),SuiteWork.build?1:0]"); ok("the digest has what was done and what is to do", "## To do" in r[0] and "Send the protonation states" in r[0] and "## Done" in r[0] and "Book the seminar room" in r[0], r[0][:1500])
        got = await p.evaluate("L=>L.map(([t])=>Asks.find(t,{today:'2027-01-02',dates:ImportKit.dates}).list.map(x=>[x.text,x.due]))" if await p.evaluate("!!window.ImportKit&&!!ImportKit.dates") else "L=>L.map(([t])=>(ImportKit.look({text:t,today:'2027-01-02'}).todos||[]).map(x=>[x.text,x.due]))", [list(x) for x in ASKS])
        for (text, want), have in zip(ASKS, got):
            ok(f"asked for in “{text[:46].strip()}…”: {len(want)}", len(have) == len(want) and all((w[0] is None or w[0] == h[0]) and (w[1] is None or w[1] == h[1]) for w, h in zip(want, have)), have)
        # Import: what was found is shown, one is unticked, the rest is saved with the sender
        await p.evaluate("t=>openImport({text:t,typed:true})", ASKS[0][0]); await p.wait_for_timeout(700); n = await p.locator("#imAsks input[type=checkbox]").count(); ok("Import shows each with a tick", n == 3, n)
        await p.locator("#imAsks label").nth(1).click(); await p.click('[data-as="todo"]'); await p.wait_for_timeout(300); await p.click("#capGo"); await p.wait_for_timeout(500); L = (await todos(p))[-2:]
        ok("what stays ticked becomes to-dos that say who asked", sorted(x["text"] for x in L) == ["Ask Lea for the nanoDSF data", "Send Elena the revised Figure 3"] and all("Elena" in x["from"] for x in L), L); await p.context.close()

        # ---------------------------------------------------------------- references
        p = await open_("literature-hub.html#papers"); f = app(p); r = await f.evaluate("t=>{const r=Refs.parse(t);return r.list||r.papers||r}", BIB); ok("BibTeX: groups, accents, strings, a DOI as an address, and an entry after a broken one", [x["title"] for x in r][:2] == ["QM/MM of a cutinase: 17.8 kcal/mol", "A talk"] and r[0]["doi"].lower() == "10.1000/riv.1" and r[0]["authors"] == "Rivera, S.; The PET Consortium" and str(r[1]["year"]) == "2024" and r[-1]["title"] == "After a broken one", r)
        r = await f.evaluate("t=>{const r=Refs.parse(t);return r.list||r.papers||r}", RIS); ok("RIS: authors, year, DOI", len(r) == 2 and r[0]["title"] == "Lids of lipases" and str(r[0]["year"]) == "2026" and r[0]["doi"] == "10.1000/c.2" and "Costa" in r[0]["authors"], r)
        n0 = len((await store(p, "paperlib.v1"))["papers"])
        for k in range(2):
            await f.evaluate("t=>{const i=document.querySelector('#refFile');const d=new DataTransfer();d.items.add(new File([t],'library.bib'));i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))}", BIB); await p.wait_for_timeout(500)
            g = f.locator("#rdlg [type=submit], #rdlg .btn.primary").first
            if await f.evaluate("document.querySelector('#rdlg').open") and await g.is_visible() and await g.is_enabled(): await g.click()
            await p.wait_for_timeout(400); await f.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); n = len((await store(p, "paperlib.v1"))["papers"]); ok("a .bib file goes into the library" if not k else "the same file again adds nothing", n == n0 + 3, [n0, n])
        await p.context.close()

        # ---------------------------------------------------------------- reminders
        p = await open_("control-center.html#today", PHONE); await p.evaluate("()=>{const d=JSON.parse(localStorage.getItem('protocols.v1'));d.runs.forEach(r=>(r.timers||[]).forEach(x=>{if(x.state==='run')x.end=Date.now()+9e5}));localStorage.setItem('protocols.v1',JSON.stringify(d))}"); ok("a phone: nothing but the timer that runs, until it is wanted", await p.evaluate("SuiteRemind.list().map(x=>x.kind+x.title.includes('Bind'))+''") == "timertrue" and await p.evaluate("SuiteRemind.can()"), await p.evaluate("SuiteRemind.list()"))
        r = await p.evaluate("""()=>{SuiteRemind.save({on:true,time:'08:30'});const d=new Date();d.setHours(8,0,0,0);return SuiteRemind.list(d.getTime()).filter(x=>x.kind==='day').map(x=>({...x,day:new Date(x.at).toISOString(),hm:new Date(x.at).getHours()+':'+new Date(x.at).getMinutes()}))}"""); mine = json.dumps(r)
        ok("one a morning, at the chosen time, with what is due and mine", r and all(x["hm"] == "8:30" and x["kind"] == "day" for x in r) and len({x["day"][:10] for x in r}) == len(r) and "Send the protonation states" in mine and "travel form" not in mine and "Order 4-nitro" not in mine, r)
        ok("a deadline a week before, the day before and on the day", all(f"Deadline {w}" in mine for w in ("today", "tomorrow", "in a week")), mine); await p.wait_for_timeout(1200); got = await p.evaluate("__got"); ok("the phone gets the whole list", got and len([x for x in got[-1] if x["kind"] == "day"]) == len([x for x in r if x["at"] > await p.evaluate("Date.now()")]), got[-1:])
        await p.evaluate("()=>{const d=JSON.parse(localStorage.getItem('protocols.v1'));(d.runs=d.runs||[]).push({id:'rr',pid:d.protocols[0].id,title:'His-tag',started:Date.now(),steps:[],done:{},timers:[{id:'tt',label:'Wash',state:'run',end:Date.now()+600000}]});localStorage.setItem('protocols.v1',JSON.stringify(d));SuiteRemind.plan()}"); got = await p.evaluate("__got"); T = [x for x in got[-1] if x["id"] == "timer-tt"]
        ok("a running timer is in it", len(T) == 1 and "Wash" in T[0]["title"] and T[0]["open"].startswith("lab-notebook.html"), T); n = len(got); await p.evaluate("SuiteRemind.plan()"); ok("and nothing is sent twice", len(await p.evaluate("__got")) == n)
        x = next(x for x in r if x["open"].startswith("lab-notebook")); await p.evaluate("u=>{location.hash='open='+encodeURIComponent(u)}", x["open"]); await p.wait_for_timeout(1500); ok("a tap on one leads to it", "lab-notebook.html" in p.url and "deadlines" in p.url, p.url)
        await p.goto(f"{a.base}/control-center.html#open=" + "https%3A%2F%2Fevil.example%2F"); await p.wait_for_timeout(900); ok("and nowhere else than into the app", p.url.startswith(a.base + "/control-center.html"), p.url); await p.context.close()
        p = await open_("control-center.html#today", PHONE, more={"__may": "no"}); await p.evaluate("SuiteRemind.ask()"); await p.click(".lk-remind [data-r=on]"); await p.wait_for_timeout(1400); ok("the phone is asked for leave when reminders are switched on, and it says so when it is not given", await p.evaluate("__asked") == 1 and await p.locator(".lk-remind [data-no]").is_visible()); await p.context.close()
        p = await open_("control-center.html#settings"); ok("a browser cannot remind, and does not offer it", not await p.evaluate("SuiteRemind.can()") and not await p.locator("#stRem:visible").count() and not await p.locator("#stUp:visible").count()); await p.context.close()

        # ---------------------------------------------------------------- a newer version
        V = lambda **v: json.dumps({"files": {k: {"version": x, "sha256": "ab" * 32, "bytes": 9000000} for k, x in {"SciAscent.apk": "5.10.0", "SciAscent-Setup.exe": "5.10.0", "SciAscent.dmg": "5.10.0", "SciAscent-Intel.dmg": "5.10.0", **{{"apk": "SciAscent.apk", "exe": "SciAscent-Setup.exe", "dmg": "SciAscent.dmg", "intel": "SciAscent-Intel.dmg"}[n]: y for n, y in v.items()}}.items()}})
        ver = lambda p: p.evaluate("Update.MINE"); SEE = "[data-update]"

        async def wait(p):          # until it has asked (it does so a few seconds after the start), or as long as that can take
            for _ in range(60):
                if any("version.json" in u for u in p.hits): break
                await p.wait_for_timeout(200)
            await p.wait_for_timeout(600)
        p = await open_("control-center.html#today", PHONE, V(apk="99.1.0")); await wait(p); t = await p.inner_text(SEE) if await p.locator(SEE).count() else ""; ok("a phone is told of a newer app", "99.1.0" in t and "Update" in t and "Later" in t and "Skip" in t, t); ok("after one question, without anything about the person", [u for u in p.hits if "version.json" in u] == ["https://sciascent.github.io/version.json"], p.hits)
        await p.click("[data-op=up-go]"); await p.wait_for_timeout(700); up = await p.evaluate("window.__up"); ok("Update hands the version and its fingerprint to the phone", up == ["99.1.0", "ab" * 32, "9000000"], up); w = await p.evaluate("parseFloat(document.querySelector('#upBar').style.width)"); ok("with a bar that moves", 30 < w < 50, w)
        await p.evaluate("__say={state:'failed',part:0,why:'The file did not arrive whole. Try again.'}"); await p.wait_for_timeout(700); t = await p.inner_text("dialog[open]"); ok("a failure is said in words, with the browser as the other way", "did not arrive whole" in t and await p.locator("#upOut").is_visible(), t); await p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        await p.click("[data-op=up-later]"); await p.wait_for_timeout(200); ok("Later: it is gone for now", not await p.locator(SEE).count()); await p.evaluate("()=>{const k='suite.update',s=JSON.parse(localStorage.getItem(k));s.later=1;localStorage.setItem(k,JSON.stringify(s));refresh(false)}"); await p.reload(); await p.wait_for_timeout(1500); ok("and comes back", await p.locator(SEE).count() == 1)
        n = len([u for u in p.hits if "version.json" in u]); ok("opened again the same day it does not ask again", n == 1, n); await p.click("[data-op=up-skip]"); await p.wait_for_timeout(200); await p.reload(); await p.wait_for_timeout(1500); ok("Skip: this one is not mentioned again", not await p.locator(SEE).count()); await p.context.close()
        for name, version, more in (("the same version", V(), {}), ("an older one", V(apk="1.0.0"), {}), ("a page of nonsense", "<html>", {}), ("no network", None, {}), ("switched off", V(apk="99.1.0"), {"suite.privacy": '{"off":{"updates":true}}'}), ("offline mode", V(apk="99.1.0"), {"suite.privacy": '{"offline":true}'})):
            p = await open_("control-center.html#today", PHONE, version, more); await wait(p); asked = sum("version.json" in u for u in p.hits)
            ok(f"{name}: nothing is said" + (", and nothing asked" if more else ""), not await p.locator(SEE).count() and bool(asked) != bool(more), [asked, p.hits]); await p.context.close()
        for plat, arch, key, file in (("win32", "x64", "exe", "SciAscent-Setup.exe"), ("darwin", "arm64", "dmg", "SciAscent.dmg"), ("darwin", "x64", "intel", "SciAscent-Intel.dmg")):
            p = await open_("control-center.html#today", DESK % (plat, arch, "5.10.0"), V(**{key: "99.2.0"})); await wait(p); ok(f"{file}: told of a newer one", await p.locator(SEE).count() == 1)
            async with p.context.expect_page() as q: await p.click("[data-op=up-go]")
            u = (await q.value).url; await p.wait_for_timeout(300); ok(f"{file}: the browser gets the right download", any(h.endswith("/releases/latest/download/" + file) for h in p.hits), [u, p.hits]); ok(f"{file}: and it says what to do then", "open the file" in await p.inner_text(SEE), ""); await p.context.close()
        p = await open_("control-center.html#today", DESK % ("win32", "x64", "5.10.0"), V(apk="99.1.0")); await wait(p); ok("a version that only the phone has is not offered to a computer", not await p.locator(SEE).count()); await p.context.close()
        p = await open_("control-center.html#today", "", V(apk="99.1.0")); await wait(p); ok("the demo and the web app do not ask", not [u for u in p.hits if "version.json" in u], p.hits); await p.context.close()
        ok("no JavaScript errors", not errs, errs[:4]); await b.close()
    print("all good" if not bad else f"{len(bad)} failed: " + "; ".join(bad)); raise SystemExit(bool(bad))

asyncio.run(main())
