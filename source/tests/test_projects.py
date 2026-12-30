#!/usr/bin/env python3
"""Organising projects: the list of all of them, rename, merge, archive, delete, and putting loose things into one.

Checks that every item follows in every app, that a change is taken back whole, that a table from a cluster that still uses an
old name lands in the project as it is called now, that HPC projects are resources that can belong to projects and never
projects themselves, that calculations are not on the map but on the page of the project they are for, and that damaged
settings and full storage do no harm.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_projects.py [--url http://127.0.0.1:8765] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os
import sys

from playwright.async_api import async_playwright
from unfold import unfold

BAD = [0]
KEYS = ["controlcenter.v1", "hpctracker.v1", "researchlog.v1", "ideaboard.v1", "deadlines.v1", "protocols.v1", "pipelines.v1", "assays.v1", "inventory.v1", "paperlib.v1", "benchlog.v1", "cmdvault.v1", "suite.focus"]
ALLK = "JSON.stringify(%s.map(k=>localStorage.getItem(k)))" % json.dumps(KEYS)
CC, LYS = "cutinase qm/mm", "Lysozyme folding"


def parsed(text):
    return [json.loads(x) if x and x[0] in "[{" else x or "" for x in json.loads(text)]


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {str(info)[:600]}" if info != "" and not cond else ""))
    BAD[0] += not cond


async def main(a):
    seed = json.load(open(a.seed))
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        errs = []

        async def fresh(over=None, view="projects"):
            s = {**seed, "suite.apps": '{"off":{},"at":1}', **(over or {})}
            c = await b.new_context(viewport={"width": 390, "height": 844})
            await c.add_init_script("try{if(!localStorage.__s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}}catch(_){}" % json.dumps(s))
            pg = await c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
            await pg.goto(a.url + "/control-center.html#" + view); await pg.wait_for_selector("#v-projects .chips"); await pg.wait_for_timeout(500)
            return c, pg

        async def undo(pg):
            await pg.click(".toast button"); await pg.wait_for_timeout(500)

        async def menu(pg, key, item):
            await pg.evaluate("()=>{UI.set('proj',ALLKEY);renderProjects()}"); await pg.click(f'#v-projects .row [data-op="proj-menu"][data-key="{key}"]'); await pg.wait_for_timeout(250)
            await pg.click(f'.lk-menu button:has(b:text-is("{item}"))'); await pg.wait_for_timeout(300)

        names = "projectList(true).map(p=>p.key)"
        c, pg = await fresh()
        await pg.click('#v-projects .chip:has-text("All")'); await pg.wait_for_timeout(300)
        rows = await pg.evaluate("[...document.querySelectorAll('#v-projects .row .linky')].map(x=>x.textContent)")
        ok("one list has every project", sorted(rows) == sorted(await pg.evaluate("projectList(true).map(p=>p.name)")) and len(rows) == 5, rows)
        base = await pg.evaluate(ALLK); n0 = await pg.evaluate(f"projectList().find(p=>p.key==='{CC}').n")

        # rename: from the list, everywhere, and back
        await pg.evaluate("SuiteLink.setFocus('Cutinase QM/MM')"); await pg.evaluate("saveSettings({projects:{'cutinase qm/mm':{name:'Cutinase QM/MM',kw:['acylation']}},ties:[{n:'jobs|j2',p:'cutinase qm/mm'}]})"); await pg.evaluate("refresh(false)"); base = await pg.evaluate(ALLK); n0 = await pg.evaluate(f"projectList().find(p=>p.key==='{CC}').n")
        await menu(pg, CC, "Rename"); await pg.fill("#rnName", "Serine hydrolases"); await pg.click("dialog[open] button[type=submit]"); await pg.wait_for_timeout(600)
        st = await pg.evaluate("[projectList(true).map(p=>p.key),settings(),SuiteLink.focus(),SuiteLink.projects().map(p=>p.name),['researchlog.v1','hpctracker.v1','ideaboard.v1','deadlines.v1'].map(k=>/Cutinase QM\\/MM\"/.test(localStorage.getItem(k)))]")
        ok("rename: the old name is gone from the lists, the new one has everything", CC not in st[0] and "serine hydrolases" in st[0] and await pg.evaluate("projectList().find(p=>p.key==='serine hydrolases').n") == n0, st[0])
        ok("rename: in every app, with its ties, keywords and the focus", not any(st[4]) and st[1]["ties"] == [{"n": "jobs|j2", "p": "serine hydrolases"}] and st[1]["projects"]["serine hydrolases"]["kw"] == ["acylation"] and st[2] == "Serine hydrolases" and "Serine hydrolases" in st[3] and "Cutinase QM/MM" not in st[3], st)
        # a cluster that still says the old name
        table = "job_id,name,status,project\\n777001,New window,RUNNING,Cutinase QM/MM\\n"
        await pg.evaluate("t=>{const d=JSON.parse(localStorage.getItem('hpctracker.v1')),got=SuiteGitHub.parse('Boreal.csv',t,['Boreal']);SuiteGitHub.merge(d,{rows:{}},'Boreal.csv',got,Date.now());localStorage.setItem('hpctracker.v1',JSON.stringify(d))}", table.replace("\\n", "\n")); await pg.evaluate("refresh(false)")
        ok("rename: what a cluster reports under the old name comes in under the new one", await pg.evaluate("D.jobs.find(j=>j.jobid==='777001').proj") == "Serine hydrolases" and CC not in await pg.evaluate(names))
        await pg.evaluate("()=>{const d=JSON.parse(localStorage.getItem('ideaboard.v1'));d.push({id:'late',title:'Written elsewhere',stage:'spark',cat:'research',proj:'cutinase qm/mm',tags:[]});localStorage.setItem('ideaboard.v1',JSON.stringify(d))}"); await pg.evaluate("refresh(false)")
        ok("rename: so does anything else that still carries it", CC not in await pg.evaluate(names) and CC not in await pg.evaluate("SuiteLink.projects().map(p=>p.key)") and await pg.evaluate("projectData('Serine hydrolases').ideas.some(i=>i.id==='late')"))
        await c.close(); c, pg = await fresh(); base = await pg.evaluate(ALLK)
        await menu(pg, CC, "Rename"); await pg.fill("#rnName", "Something else"); await pg.click("dialog[open] button[type=submit]"); await pg.wait_for_timeout(500); await undo(pg)
        now, then = parsed(await pg.evaluate(ALLK)), parsed(base)
        ok("rename: undo puts every app back as it was", now[1:] == then[1:] and (now[0] or {}).get("projects", {}) == (then[0] or {}).get("projects", {}), [k for k, x, y in zip(KEYS, now, then) if x != y])
        await menu(pg, CC, "Rename"); await pg.fill("#rnName", "laccase"); await pg.click("dialog[open] button[type=submit]"); await pg.wait_for_timeout(300)
        ok("rename: to a name that exists it asks to merge", "Merge them?" in await pg.inner_text("dialog[open]") and CC in await pg.evaluate(names)); await pg.click("dialog[open] [data-close]"); await pg.wait_for_timeout(200)

        # merge
        na, nb = await pg.evaluate(f"['{CC}','laccase'].map(k=>ownOf(k).length)"); before = await pg.evaluate(ALLK)
        await menu(pg, CC, "Merge into another"); await pg.click('.lk-menu button:has(b:text-is("Laccase"))'); await pg.wait_for_timeout(600)
        ok("merge: one project with the things of both", CC not in await pg.evaluate(names) and await pg.evaluate("ownOf('laccase').length") == na + nb, [na, nb, await pg.evaluate("ownOf('laccase').length")])
        await undo(pg); ok("merge: undone", await pg.evaluate(f"['{CC}','laccase'].map(k=>ownOf(k).length)") == [na, nb] and parsed(await pg.evaluate(ALLK))[1:] == parsed(before)[1:])

        # archive
        await menu(pg, CC, "Archive"); await pg.wait_for_timeout(400)
        ok("archive: out of the chips, the map and the lists to choose from", await pg.evaluate(f"!projectList().some(p=>p.key==='{CC}')&&projectList(true).some(p=>p.key==='{CC}'&&p.off)&&!SuiteLink.projects().some(p=>p.key==='{CC}')&&!network(projectList()).nodes.some(n=>n.title==='Cutinase QM/MM'||n.id==='allocs|al2')") and "Archived" in await pg.inner_text("#v-projects"))
        ok("archive: nothing of it counts as loose", await pg.evaluate("!looseList().some(([k,x])=>k==='jobs'&&x.id==='j1')"))
        await menu(pg, CC, "Bring back"); await pg.wait_for_timeout(400); ok("archive: and back", await pg.evaluate(f"projectList().some(p=>p.key==='{CC}')&&network(projectList()).nodes.some(n=>n.id==='allocs|al2')"))

        # delete
        before = await pg.evaluate(ALLK); await menu(pg, CC, "Delete"); txt = await pg.inner_text("dialog[open]")
        ok("delete: says what is in it and that it stays", "not deleted" in txt and "calculation" in txt, txt)
        await pg.click("dialog[open] [data-close]"); await pg.wait_for_timeout(200); ok("delete: cancel changes nothing", await pg.evaluate(ALLK) == before)
        await menu(pg, CC, "Delete"); await pg.click("dialog[open] button.danger"); await pg.wait_for_timeout(600)
        ok("delete: the project is gone, its things are not", CC not in await pg.evaluate(names) and await pg.evaluate("D.jobs.some(j=>j.id==='j1'&&!j.proj)") and await pg.evaluate("UI.get('proj','')===ALLKEY"))
        ok("delete: a new log entry does not bring it back", await pg.evaluate("!D.lastProj") or "Cutinase" not in await pg.evaluate("D.lastProj"))
        await undo(pg); ok("delete: undone", CC in await pg.evaluate(names) and parsed(await pg.evaluate(ALLK))[1] == parsed(before)[1])
        await menu(pg, CC, "Delete"); await pg.select_option("#dpTo", "lipase md"); await pg.click("dialog[open] button.danger"); await pg.wait_for_timeout(600)
        ok("delete: or its things move to another", CC not in await pg.evaluate(names) and await pg.evaluate("D.jobs.find(j=>j.id==='j1').proj") == "Lipase MD")
        await pg.evaluate("saveSettings({projects:{...settings().projects,bare:{name:'Bare',kw:[]}}})"); await pg.evaluate("refresh(false)"); await menu(pg, "bare", "Delete"); ok("delete: an empty one asks nothing more", await pg.evaluate("!document.querySelector('#dpTo')")); await pg.click("dialog[open] button.danger"); await pg.wait_for_timeout(400); ok("delete: and goes", "bare" not in await pg.evaluate(names))

        # the same tools from the project's page and from the map
        await pg.evaluate("()=>{UI.set('proj','laccase');renderProjects()}"); await pg.click('[data-op="proj-more"]'); await pg.wait_for_timeout(250); t = await pg.inner_text(".lk-menu"); await pg.click(".lk-menu [data-lx]"); await pg.wait_for_timeout(200)
        await pg.evaluate("()=>{UI.set('proj',MAPKEY);renderProjects()}"); await pg.wait_for_timeout(1500); await pg.evaluate("MAP.focus('project|laccase')"); await pg.wait_for_timeout(1500); await pg.click('.pm-panel [data-op="proj-menu"]'); await pg.wait_for_timeout(300); m = await pg.inner_text(".lk-menu")
        ok("the page and the map have the same tools", all(x in t and x in m for x in ("Rename", "Merge into another", "Archive", "Delete")), [t, m]); await pg.click(".lk-menu [data-lx]"); await c.close()

        # loose things
        c, pg = await fresh(); loose = await pg.evaluate("looseList().length"); await pg.evaluate("()=>{UI.set('proj',ALLKEY);renderProjects()}"); await pg.click('[data-op="proj-sort"]'); await pg.wait_for_timeout(300)
        lines = await pg.locator("#lsList .ghd").count(); await pg.evaluate("Groups.get('cc.loose').all(true)"); ok("what has no project is listed, by type", await pg.locator("#lsList .pick").count() == loose and loose > 5 and lines > 1, [loose, lines])
        await pg.select_option("#lsKind", "deadlines"); await pg.click("#lsAll"); n = await pg.evaluate("looseList().filter(x=>x[0]==='deadlines').length"); await pg.click("#lsGo"); ok("it asks which project", "Choose the project" in await pg.inner_text("#sheetHint"))
        await pg.select_option("#lsProj", "PET models"); await pg.click("#lsGo"); await pg.wait_for_timeout(600)
        ok("and puts them there together", await pg.evaluate("looseList().length") == loose - n and await pg.evaluate("D.deadlines.filter(d=>d.proj==='PET models').length") >= n, [loose, n])
        await undo(pg); ok("undone", await pg.evaluate("looseList().length") == loose); await c.close()

        # HPC projects
        A1, JB = "2026.00001.CALL.A1", "JSON.parse(localStorage.getItem('hpctracker.v1'))"
        hp = json.loads(seed["hpctracker.v1"]) if isinstance(seed["hpctracker.v1"], str) else json.loads(json.dumps(seed["hpctracker.v1"]))
        put = "([f,t])=>{const d=JSON.parse(localStorage.getItem('hpctracker.v1')),L=JSON.parse(localStorage.getItem('hpctracker.sync')||'{\"rows\":{}}');SuiteGitHub.merge(d,L,f,SuiteGitHub.parse(f,t,['Boreal']),Date.now());localStorage.setItem('hpctracker.v1',JSON.stringify(d));localStorage.setItem('hpctracker.sync',JSON.stringify(L));return refresh(false)}"
        jobs = lambda proj, hpc=None, n=6, st="running": "name,job_id,status,project,cluster" + (",hpc_project" if hpc is not None else "") + "\n" + "".join(f"win_{i},{880000 + i},{st},{proj},Boreal" + (f",{hpc}" if hpc is not None else "") + "\n" for i in range(n))
        hours = lambda *rows: "name,project,cluster,unit,total,used\n" + "".join(",".join(map(str, r)) + "\n" for r in rows)
        c, pg = await fresh({"hpctracker.v1": hp, "suite.focus": A1})
        n0 = await pg.evaluate("projectList(true).length")
        await pg.evaluate(put, ["d.csv", jobs(A1)]); ok("a name only calculations have is a project, as before", A1.lower() in await pg.evaluate(names))
        await pg.evaluate(put, ["d-allocations.csv", hours((A1, A1, "Boreal", "CPU-h", 1000, 100))])
        ok("one that an allocation has is an HPC project: no project, no tab, not in any list to choose from", await pg.evaluate("projectList(true).length") == n0 and not await pg.evaluate("[...document.querySelectorAll('#v-projects .chip')].some(x=>x.textContent.includes('CALL'))") and not await pg.evaluate("SuiteLink.projects().some(p=>/CALL/.test(p.name))||/CALL/.test(SuiteLink.projOptions(''))"), await pg.evaluate(names))
        N = await pg.evaluate("(()=>{const n=network(projectList());return [n.nodes.filter(x=>x.kind==='jobs'||x.id.startsWith('jobs|')).length,n.nodes.filter(x=>x.kind==='hpc').map(x=>x.title),n.nodes.some(x=>x.type==='project'&&/CALL/.test(x.title))]})()")
        ok("on the map it is a bubble of its own kind, and no calculation is", N[0] == 0 and A1 in N[1] and len(N[1]) == 4 and not N[2], N)
        await pg.evaluate("()=>{UI.set('proj',MAPKEY);renderProjects()}"); await pg.wait_for_timeout(1500)
        ok("it is shown before it has a project, and the legend says what it is", await pg.evaluate("MAP.nodes.some(n=>n.title==='%s')" % A1) and "HPC projects" in await pg.inner_text(".pm-leg") and "Tracker" not in await pg.inner_text(".pm-leg"), await pg.inner_text(".pm-leg"))
        ok("its calculations are not loose, it is", await pg.evaluate("looseList().filter(([k,x])=>k==='jobs').length") == 0 and await pg.evaluate("looseList().filter(([k])=>k==='allocs').length") == 1)
        aid = await pg.evaluate("D.allocs.find(a=>a.name==='%s').id" % A1); before = await pg.evaluate(JB)
        await pg.evaluate("id=>MAP.focus('allocs|'+id)", aid); await pg.wait_for_timeout(1500); t = await pg.inner_text(".pm-panel")
        ok("its panel has the hours and the calculations", "HPC project" in t and "100 of 1,000" in t and "6 calculations" in t and "Connect" in t, t)
        await pg.click('.pm-panel [data-op="tie"]'); await pg.wait_for_timeout(300); await pg.click('.lk-menu button:has(b:text-is("Laccase"))'); await pg.wait_for_timeout(700)
        ok("connected: the calculations count for the project", await pg.evaluate("D.allocs.find(a=>a.name==='%s').proj" % A1) == "Laccase" and await pg.evaluate("projectData('Laccase').jobs.filter(j=>/^win_/.test(j.name)).length") == 6)
        await pg.evaluate("()=>{UI.set('proj','laccase');renderProjects()}"); t = await pg.inner_text("#v-projects")
        ok("and its page shows both", "2 HPC projects" in t and "7 calculations" in t and A1 in t, t[:300])
        await pg.evaluate("()=>askConnect(network(projectList()).nodes.find(n=>n.title==='%s'),NET.nodes.find(n=>n.id==='project|pet models'),null,true)" % A1); await pg.wait_for_timeout(200); await pg.click(".tie-k .best"); await pg.wait_for_timeout(600)
        P = await pg.evaluate("['Laccase','PET models'].map(p=>{const P=projectData(p);return [P.allocs.some(a=>a.name==='%s'),P.jobs.filter(j=>/^win_/.test(j.name)).length]})" % A1)
        ok("for two projects: the hours are in both, the calculations in neither until they are given one", P == [[True, 0], [True, 0]], P)
        await pg.evaluate("()=>{UI.set('proj','pet models');renderProjects()}"); t = await pg.inner_text("#v-projects"); ok("the page still counts them", "6 calculations, 6 running" in t, t[:400])
        ok("the two projects have it in common", await pg.evaluate("commonOf('pet models',projectList()).some(c=>c.key==='laccase'&&c.by.some(n=>n.kind==='hpc'))"))
        await pg.evaluate("reshape('x',d=>{},toProj(D.jobs.filter(j=>j.name==='win_0').map(j=>['jobs',j]),'PET models'))"); await pg.wait_for_timeout(500); j = (await pg.evaluate(JB + ".jobs.find(j=>j.name==='win_0')"))
        ok("a calculation given a project keeps its HPC project", j["proj"] == "PET models" and j.get("hpc") == A1 and await pg.evaluate("projectData('PET models').jobs.some(j=>j.name==='win_0')"), j)
        await pg.evaluate(put, ["d.csv", jobs(A1, n=7)]); j = await pg.evaluate("[D.jobs.find(j=>j.name==='win_0').proj,D.jobs.find(j=>j.name==='win_6').hpc,projectList(true).length]"); ok("and the next table from the cluster changes nothing about it", j == ["PET models", A1, n0], j)
        # what is made from a calculation
        await pg.evaluate("()=>{const L=JSON.parse(localStorage.getItem('researchlog.v1'));L.entries.push({id:'fromjob',kind:'result',text:'It ran',date:'2026-12-27',proj:'%s',added:1,updated:1,ref:{app:'jobs',title:'win_3',find:'win_3'}});L.lastProj='%s';localStorage.setItem('researchlog.v1',JSON.stringify(L));return refresh(false)}" % (A1, A1))
        ok("a log entry made from a calculation makes no project of it, and is tied to the HPC project", await pg.evaluate("projectList(true).length") == n0 and await pg.evaluate("(()=>{const n=network(projectList());return n.edges.some(e=>e.k==='direct'&&[e.a,e.b].includes('entries|fromjob')&&[e.a,e.b].includes('allocs|%s'))})()" % aid) and await pg.evaluate("D.lastProj") == "")
        # a project of the same name
        await pg.evaluate("()=>{const L=JSON.parse(localStorage.getItem('researchlog.v1'));L.entries.push({id:'plain',kind:'note',text:'A note',date:'2026-12-27',proj:'%s',added:1,updated:1});localStorage.setItem('researchlog.v1',JSON.stringify(L));return refresh(false)}" % A1)
        ok("with things of its own the name is a project too", A1.lower() in await pg.evaluate(names) and await pg.evaluate("SuiteLink.projects().some(p=>/CALL/.test(p.name))"))
        await menu(pg, A1.lower(), "It is an HPC project"); await pg.wait_for_timeout(500); ok("which can be put right by hand", A1.lower() not in await pg.evaluate(names) and not await pg.evaluate("SuiteLink.projects().some(p=>/CALL/.test(p.name))"))
        await undo(pg); ok("and undone", A1.lower() in await pg.evaluate(names)); await c.close()
        c, pg = await fresh({"hpctracker.v1": hp, "suite.focus": A1}); await pg.evaluate(put, ["d-allocations.csv", hours((A1, "", "Boreal", "CPU-h", 1000, 100))]); await pg.evaluate(put, ["d.csv", jobs("", A1)])
        ok("the column of the newer script does the same", await pg.evaluate("D.jobs.filter(j=>j.hpc==='%s'&&!j.proj).length" % A1) == 6 and await pg.evaluate("projectList(true).length") == n0)
        await pg.evaluate("openProjectSheet(null)"); await pg.fill("#prName", A1); await pg.click("dialog[open] button[type=submit]"); await pg.wait_for_timeout(500); ok("a project made by hand with that name is one", A1.lower() in await pg.evaluate(names))
        await pg.reload(); await pg.wait_for_timeout(900); await pg.evaluate("()=>{const s=settings().projects;delete s['%s'];saveSettings({projects:s})}" % A1.lower()); await pg.evaluate("SuiteLink.setFocus('%s')" % A1); await pg.reload(); await pg.wait_for_timeout(900); ok("an HPC project is not what you are working on", await pg.evaluate("SuiteLink.focus()") == "")
        # from the project's menu
        await pg.evaluate("()=>{UI.set('proj','lipase md');renderProjects()}"); await pg.click('[data-op="proj-more"]'); await pg.wait_for_timeout(250); await pg.click('.lk-menu button:has(b:text-is("Connect an HPC project"))'); await pg.wait_for_timeout(300); await pg.click('.lk-menu button:has(b:text-is("%s"))' % A1); await pg.wait_for_timeout(700)
        ok("a project can be given one from its menu", await pg.evaluate("projectData('Lipase MD').allocs.map(a=>a.name).includes('%s')" % A1) and await pg.evaluate("projectData('Lipase MD').jobs.length") == 7)
        # the tracker
        await pg.goto(a.url + "/hpc-workbench.html?pick=allocs#jobs"); await pg.wait_for_timeout(1800)
        for x in pg.frames:
            if await x.evaluate("!!document.querySelector('#allocsView')"): f = x
        ok("the link opens the HPC projects", await f.evaluate("!document.querySelector('#allocsView').classList.contains('hidden')"))
        await unfold(f); await f.evaluate("n=>[...document.querySelectorAll('.alloc')].find(x=>x.innerText.includes(n)).querySelector('[data-act=edit]').click()", A1); await pg.wait_for_timeout(300)
        ok("the form knows its project", await f.input_value("#aProj") == "Lipase MD"); await f.fill("#aName", "Call A1"); await f.fill("#aProj", "PET models"); await f.click("#aform button[type=submit]"); await pg.wait_for_timeout(400)
        ok("another name goes to its calculations too", "Project: PET models" in await f.inner_text("#allocs") and await f.evaluate(JB + ".jobs.filter(j=>j.hpc==='Call A1').length") == 6)
        await f.click('[data-view="jobs"]'); await pg.wait_for_timeout(200); o = await f.evaluate("[...document.querySelectorAll('#projFilter option')].map(x=>x.value)"); await f.evaluate("()=>{const s=document.querySelector('#projFilter');s.value='hpc:call a1';s.dispatchEvent(new Event('change',{bubbles:true}))}"); await pg.wait_for_timeout(200); await unfold(f)
        ok("calculations can be listed by HPC project", "hpc:call a1" in o and "Laccase" in o and not any("CALL" in x for x in o) and await f.locator("#jobs .job").count() == 6, o)
        await f.evaluate("()=>document.querySelector('#jobs .job [data-act=edit]').click()"); await pg.wait_for_timeout(200); v = [await f.input_value("#jProj"), await f.input_value("#jHpc")]; await f.click("#jform button[type=submit]"); await pg.wait_for_timeout(200); ok("and the form of one has both", v == ["", "Call A1"], v)
        await pg.goto(a.url + "/control-center.html#projects"); await pg.wait_for_timeout(1200); await pg.evaluate(put, ["d-allocations.csv", hours((A1, "", "Boreal", "CPU-h", 1000, 250))]); await pg.evaluate(put, ["d.csv", jobs("", A1, 8)]); await pg.evaluate(put, ["d2.csv", "name,job_id,status,project,cluster\nolder,870001,running," + A1 + ",Boreal\n"])
        x = await pg.evaluate("[D.allocs.filter(a=>/A1/.test(a.name)).map(a=>[a.name,a.proj,a.used]),D.jobs.filter(j=>j.hpc==='Call A1').length,projectList(true).length]")
        ok("what was set in the app stays when the tables change, and what comes in under the old name follows", x == [[["Call A1", "PET models", 250]], 9, n0], x); await c.close()

        # damage, and no room
        c, pg = await fresh({"controlcenter.v1": {"projects": {"a": None, "b": {"name": 5, "was": "x", "kw": 3}, "c": {"name": "C", "was": ["c", None, 7, "laccase"], "off": "yes"}, "laccase": []}, "ties": "no", "shared": 4}})
        ok("damaged settings: the list is drawn", await pg.evaluate("(UI.set('proj',ALLKEY),renderProjects(),document.querySelectorAll('#v-projects .row').length)") >= 6 and await pg.evaluate("(network(projectList()),true)"))
        s0 = await pg.evaluate(ALLK); await pg.evaluate("()=>{window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='controlcenter.v1')throw new DOMException('full','QuotaExceededError');return __set.call(this,k,v)}}")
        await pg.evaluate("deleteProj(projectList(true).find(p=>p.key==='cutinase qm/mm'))"); await pg.click("dialog[open] button.danger"); await pg.wait_for_timeout(500); await pg.evaluate("()=>{Storage.prototype.setItem=__set}")
        same = parsed(await pg.evaluate(ALLK)) == parsed(s0)
        ok("no room: nothing is half done, and it says so", same and "full" in (await pg.inner_text(".toast")).lower(), await pg.inner_text(".toast")); await c.close()
        ok("no script errors", not errs, errs[:4])
        await b.close()
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://127.0.0.1:8765", help="the local test server (default http://127.0.0.1:8765)")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py")
    asyncio.run(main(ap.parse_args()))
