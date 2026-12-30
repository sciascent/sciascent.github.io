#!/usr/bin/env python3
"""Several devices kept the same through GitHub: two of them with their own storage and backup folders, against a stand-in for
GitHub on a real git repository (tests/github_stub.py), so nothing real is touched and no key is needed.

  python tools/seed.py --out out/seed.json
  python tests/test_sync.py [--root dist/site] [--seed out/seed.json] [--only first,both,photos,race,open,hpc,lock,seed,random]
"""
import argparse
import asyncio
import json
import os
import random
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent))
from github_stub import KEYS, Hub  # noqa: E402
from test_github import BAD, FULL, Phone, connect, ok, put, until  # noqa: E402

ALL = list(KEYS)[0]
SYNCED = ["researchlog.v1", "ideaboard.v1", "protocols.v1", "pipelines.v1", "deadlines.v1", "paperlib.v1", "litradar.v1", "citedash.v1", "hpctracker.v1", "hpctracker.sync", "jobscripts.v1", "bench.jobPresets", "benchlog.v1",
          "cmdvault.v1", "benchcalc.v1", "assays.v1", "inventory.v1", "structlib.v1", "structwatch.v1", "bench.journals", "mech.index", "mech.scheme_sc1", "controlcenter.v1", "suite.me"]
GET = "k=>JSON.parse(localStorage.getItem(k)||'null')"
SYNC = "GH.sync(true).then(x=>({ok:1,...x}),e=>({err:e.code,msg:e.message}))"
JPEG = """async(n)=>{const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');for(let i=0;i<60;i++){g.fillStyle=`hsl(${(i*37+n*90)%360} 70% 50%)`;g.fillRect(i*15,(i*n*7)%500,40,90)}
  const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.9)); return SuitePhotos.add(new File([b],'gel.jpg',{type:'image/jpeg'}))}"""


async def edit(pg, key, js):
    """change one document the way another app does: read, change, write"""
    await pg.evaluate("([k,f])=>{const d=JSON.parse(localStorage.getItem(k));(new Function('d','now',f))(d,Date.now());localStorage.setItem(k,JSON.stringify(d))}", [key, js])


async def same(one, two, keys=SYNCED):
    f = "K=>K.map(k=>localStorage.getItem(k))"
    A, B = await one.evaluate(f, keys), await two.evaluate(f, keys)
    n = lambda k, x: {q: v for q, v in x.items() if q != "auto"} if k == "controlcenter.v1" and x else x
    J = lambda x: json.loads(x) if x and x[0] in "[{" else x
    return [k for k, x, y in zip(keys, A, B) if n(k, J(x)) != n(k, J(y))]


async def main(a):
    seed = json.load(open(a.seed)); want = lambda k: not a.only or k in a.only.split(",")
    tmp = tempfile.mkdtemp(prefix="sciascent-sync-"); devices = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        try:
            def world(name):
                hub = Hub(f"{tmp}/{name}")
                def device(n): x = Phone(b, tmp, hub, name + n, a.root); devices.append(x); return x
                return hub, device
            commits = lambda h: len(h.git(FULL, "rev-list", "main").split())
            csp = dict(bypass_csp=True)          # the test itself uses new Function

            hub, device = world("a"); one, two = device("one"), device("two"); pg = await one.open(seed, **csp); pid = await pg.evaluate(JPEG, 1)
            await edit(pg, "researchlog.v1", f"d.entries[0].photos=['{pid}']")
            sid = await pg.evaluate("SuiteStructures.keep({name:'Tiny',text:'ATOM      1  N   ALA A   1      11.104   6.134  -6.504  1.00  0.00           N\\n'.repeat(400)})")
            await connect(pg, ALL); await until(pg, "GH.state()&&GH.state().sync.at>0&&!GHB", 30000); await pg.wait_for_timeout(3000)
            files = hub.files(FULL)
            if want("first"):
                ok("connecting the first device keeps its data on GitHub", len([f for f in files if f.startswith("Sync/") and f.count("/") == 2]) >= 17 and await pg.evaluate("GH.state().sync.on"), [f for f in files if f.startswith("Sync")])
                ok("the key and the privacy switches are not in it", not any(s in hub.text(FULL, f) for f in files if f.startswith("Sync/") for s in ("ghp_", "suite.github", "suite.privacy")))
                n = commits(hub); hub.log.clear(); r = await pg.evaluate(SYNC); ok("nothing new: one question and no commit", commits(hub) == n and r["ok"] and len(hub.log) == 1, hub.log)
            pg2 = await two.open({}, **csp); await connect(pg2, ALL); await pg2.wait_for_timeout(300)
            if want("first"):
                ok("the second device sees that there is data, and waits", "already there" in await pg2.inner_text("#dlgBody") and await pg2.evaluate("GH.state().hold===true&&!localStorage.getItem('researchlog.v1')"))
            await pg2.click('#dlgBody button[type="submit"]'); await until(pg2, "GH.state().sync.at>0&&!GHB", 40000)
            if want("first"):
                d = await same(pg, pg2); ok("and then has everything", not d, d)
                ok("photos and structures too", await until(pg2, f"SuitePhotos.has('{pid}').then(x=>x&&SuiteStructures.has('{sid}'))", 15000) and (await pg2.evaluate(f"SuiteStructures.text('{sid}')")).count("ATOM") == 400)
                n = commits(hub); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); ok("then both are quiet", commits(hub) == n)
                ok("the Backup tab shows both devices", await until(pg2, "document.querySelector('#ghCard').innerText.includes('last sent something')", 8000), await pg2.inner_text("#ghCard"))

            if want("both"):
                await edit(pg, "researchlog.v1", "d.entries.push({id:'fromone',added:now,updated:now,date:'2026-12-01',kind:'note',proj:'',text:'Written on the phone',pin:false}); d.entries[1].text+=' (phone)'; d.entries[1].updated=now")
                await edit(pg2, "researchlog.v1", "d.entries.push({id:'fromtwo',added:now,updated:now,date:'2026-12-02',kind:'note',proj:'',text:'Written on the computer',pin:false}); d.entries[1].pin=true; d.entries[1].updated=now; d.entries.splice(3,1)")
                await edit(pg, "hpctracker.v1", "d.jobs[0].status='done'; d.jobs[0].updated=now"); await edit(pg2, "hpctracker.v1", "d.jobs[0].notes='seen on the computer'; d.jobs[0].updated=now+5; d.jobs.splice(1,1)")
                gone = await pg.evaluate("JSON.parse(localStorage.getItem('researchlog.v1')).entries[3].id")
                await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); d = await same(pg, pg2); ok("both changed the log and the tracker: the same on both", not d, d)
                E = {e["id"]: e for e in (await pg.evaluate(GET, "researchlog.v1"))["entries"]}; J = (await pg.evaluate(GET, "hpctracker.v1"))["jobs"]; keys = list(E)
                ok("with what each of them did", "fromone" in E and "fromtwo" in E and gone not in E and any("(phone)" in e.get("text", "") and e.get("pin") for e in E.values()) and J[0]["status"] == "done" and J[0]["notes"] == "seen on the computer" and len(J) == 3, [keys, J[0]])
                await edit(pg, "ideaboard.v1", "d[0].notes='The phone says this'; d[0].updated=now-5000"); await edit(pg2, "ideaboard.v1", "d[0].notes='The computer says that'; d[0].updated=now")
                await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); L = await pg2.evaluate("GH.both()"); ok("the same field on both: the later one stays and the other is listed", (await pg.evaluate(GET, "ideaboard.v1"))[0]["notes"] == "The computer says that" and L and L[0]["lost"] == "The phone says this", L)
                await pg2.evaluate("show('backup')"); await pg2.wait_for_timeout(300); await pg2.evaluate("document.querySelector('[data-both]').open=true"); await pg2.click('[data-op="gh-swap"]'); await pg2.wait_for_timeout(300); await pg2.evaluate(SYNC); await pg.evaluate(SYNC)
                ok("one tap takes the other after all, everywhere", (await pg.evaluate(GET, "ideaboard.v1"))[0]["notes"] == "The phone says this" and not await pg2.evaluate("GH.both().length"))
                await edit(pg, "controlcenter.v1", "d.auto=!d.auto") if await pg.evaluate("!!localStorage.getItem('controlcenter.v1')") else None
                await pg.evaluate("saveSettings({projects:{x1:{name:'X1',own:1}},auto:true})"); await pg2.evaluate("saveSettings({projects:{y1:{name:'Y1',own:1}},auto:false})"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC)
                x, y = await pg.evaluate("settings()"), await pg2.evaluate("settings()"); ok("projects of both, and each keeps its own switch for backups", set(x["projects"]) == set(y["projects"]) == {"x1", "y1"} and x["auto"] is True and y["auto"] is False, [x, y])
                await pg.evaluate("SuiteApps.set({bench:1})"); await pg2.evaluate("SuiteApps.set({watch:1,log:1})"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); x, y = await pg.evaluate("SuiteApps.key()"), await pg2.evaluate("SuiteApps.key()")
                ok("the same apps on both, what is always on stays on", x == y == "bench,watch", [x, y]); await pg2.evaluate("SuiteApps.set({watch:1})"); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); ok("one that comes back comes back everywhere", await pg.evaluate("SuiteApps.key()") == "watch" and await pg.evaluate("on('bench')")); await pg.evaluate("SuiteApps.set({})"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC)
                await edit(pg, "paperlib.v1", "d.topics.push({id:'zz1',name:'Same topic',added:now,updated:now}); d.papers[0].tags=[...(d.papers[0].tags||[]),'Same topic']; d.papers[0].updated=now"); await edit(pg2, "paperlib.v1", "d.topics.push({id:'aa1',name:'same topic',added:now,updated:now}); d.papers[1].tags=[...(d.papers[1].tags||[]),'Same topic']; d.papers[1].updated=now")
                await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); d = await same(pg, pg2, ["paperlib.v1"]); lib = await pg.evaluate(GET, "paperlib.v1"); ok("a topic added on both is one, with the papers of both", not d and [x["id"] for x in lib["topics"] if x["name"].lower() == "same topic"] == ["aa1"] and sum("Same topic" in x.get("tags", []) for x in lib["papers"]) == 2, [d, lib["topics"]])
                # a drawing that is deleted goes, one that is missing comes back
                await pg.evaluate("()=>{localStorage.removeItem('mech.scheme_sc1');localStorage.setItem('mech.index','{}')}"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); ok("a deleted drawing goes everywhere", await pg2.evaluate("localStorage.getItem('mech.scheme_sc1')===null"))
                await pg.evaluate("localStorage.removeItem('cmdvault.v1')"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); ok("a whole app that is missing on one device is fetched, not deleted on the other", await pg.evaluate("!!localStorage.getItem('cmdvault.v1')") and await pg2.evaluate("!!localStorage.getItem('cmdvault.v1')"))
                await pg.evaluate("localStorage.setItem('inventory.v1','{damaged')"); await pg.evaluate(SYNC); ok("a damaged one too", (await pg.evaluate(GET, "inventory.v1") or {}).get("items"))
                m0 = len(list(two.backups.glob("*pre-restore*"))); await edit(pg, "researchlog.v1", "d.entries.splice(0,7)"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg2.wait_for_timeout(500)
                ok("when much goes at once, the other device keeps a copy first", len(list(two.backups.glob("*research-log*pre-restore*"))) and not await same(pg, pg2, ["researchlog.v1"]), m0)

            if want("photos"):
                q = await pg2.evaluate(JPEG, 3); await edit(pg2, "researchlog.v1", f"d.entries.push({{id:'withpic',added:now,updated:now,date:'2026-12-03',kind:'result',proj:'',text:'A gel',photos:['{q}']}})"); await pg2.evaluate(SYNC); await pg.evaluate(SYNC)
                ok("a new photo goes along", await pg.evaluate(f"SuitePhotos.has('{q}')") and sum(q in f for f in hub.files(FULL)) == 1); n = commits(hub); await pg2.evaluate("GH.send(true)"); await pg2.evaluate(SYNC); ok("once, also with the copies of the backups", sum(q in f for f in hub.files(FULL)) == 1)

            if want("race"):
                await edit(pg, "deadlines.v1", "d.items.push({id:'r1',title:'From one',date:'2027-01-01',updated:now,added:now})"); await edit(pg2, "deadlines.v1", "d.items.push({id:'r2',title:'From two',date:'2027-01-02',updated:now,added:now})")
                await asyncio.gather(pg.evaluate(SYNC), pg2.evaluate(SYNC)); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); T = [i["id"] for i in (await pg.evaluate(GET, "deadlines.v1"))["items"]]; ok("both at the same moment: nothing is lost", "r1" in T and "r2" in T and not await same(pg, pg2), T)
                await edit(pg, "deadlines.v1", "d.items.push({id:'r3',title:'x',date:'2027-01-03',updated:now,added:now})"); hub.before_ref = lambda: put(hub, "HPC/own.txt", "a cluster was faster\n"); r = await pg.evaluate(SYNC)
                ok("a cluster pushes in between: it goes on top", r.get("ok") and "HPC/own.txt" in hub.files(FULL) and "r3" in hub.text(FULL, "Sync/lab-notebook/deadline-tracker.json"), r)
                put(hub, "Sync/lab-notebook/idea-board.json", "{ not json"); r = await pg.evaluate(SYNC); await edit(pg, "ideaboard.v1", "d[0].title='Still here'"); await pg.evaluate(SYNC)
                ok("a file broken by hand is left alone and said", await pg.evaluate("GH.state().sync.broken") == ["Sync/lab-notebook/idea-board.json"] and hub.text(FULL, "Sync/lab-notebook/idea-board.json") == "{ not json", r)
                put(hub, "Sync/lab-notebook/idea-board.json", None); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); ok("deleted there, it is written again", "Still here" in hub.text(FULL, "Sync/lab-notebook/idea-board.json") and not await same(pg, pg2))
                hub.public.add(FULL); await edit(pg, "deadlines.v1", "d.items[0].title+='!'"); n = commits(hub); r = await pg.evaluate(SYNC); hub.public.clear(); ok("nothing goes to a repository that became public", r.get("err") == "public" and commits(hub) == n, r)
                r = await pg.evaluate(SYNC); hub.fail.append(("PATCH ", 502, {}, "Bad gateway")); await edit(pg, "deadlines.v1", "d.items[0].title+='?'"); r1 = await pg.evaluate(SYNC); r2 = await pg.evaluate(SYNC); await pg2.evaluate(SYNC); ok("GitHub fails halfway: the next round finishes it", r1.get("err") and r2.get("ok") and not await same(pg, pg2), [r1, r2])

            if want("open"):
                # an app that is open with a form while a sync brings something
                nb = await one.page("/lab-notebook.html#log"); await nb.wait_for_timeout(800); fr = next(f for f in nb.frames if f.parent_frame)
                await fr.click("#fab"); await fr.click("#pickEntry"); await nb.wait_for_timeout(300); await fr.fill("#fText", "Typed while the sync ran")
                await edit(pg2, "researchlog.v1", "d.entries.push({id:'meanwhile',added:now,updated:now,date:'2026-12-04',kind:'note',proj:'',text:'Meanwhile on the computer'})"); await pg2.evaluate(SYNC); r = await nb.evaluate("SuiteGitHub.sync(true)")
                ok("what is being typed stays", await fr.input_value("#fText") == "Typed while the sync ran", r); await fr.click("#dlg [type=submit]"); await nb.wait_for_timeout(500)
                E = [e.get("text") for e in (await nb.evaluate(GET, "researchlog.v1"))["entries"]]; ok("and saving it does not undo what came in", "Typed while the sync ran" in E and "Meanwhile on the computer" in E, E[-3:])
                ok("then the app shows it", await until(nb, "[...document.querySelectorAll('iframe')].some(f=>f.contentDocument.body.innerText.includes('Meanwhile on the computer'))||[...document.querySelectorAll('iframe')].some(f=>{f.contentDocument.querySelectorAll('.ghd[aria-expanded=false]').forEach(x=>x.click());return false})", 9000))
                await edit(pg2, "researchlog.v1", "d.entries.push({id:'later',added:now,updated:now,date:'2026-12-04',kind:'note',proj:'',text:'By itself'})"); await pg2.evaluate("GH.setSync(true)"); await pg2.bring_to_front()
                n = commits(hub); ok("a change goes out by itself when it has been quiet", await until(pg2, "GH.waitingHere().then(w=>!w)", 130000) and commits(hub) > n); await nb.close()

            if want("hpc"):
                put(hub, "HPC/boreal.csv", "job_id,name,status,nodes\n901,row one,running,2\n902,row two,queued,1\n"); await asyncio.gather(pg.evaluate("GH.pull(true)"), pg2.evaluate("GH.pull(true)")); await pg.evaluate(SYNC); await pg2.evaluate(SYNC); await pg.evaluate(SYNC)
                J = [j for j in (await pg.evaluate(GET, "hpctracker.v1"))["jobs"] if j.get("jobid") in ("901", "902")]; ok("a table both read gives each calculation once", len(J) == 2 and not await same(pg, pg2), J)
                put(hub, "HPC/boreal.csv", "job_id,name,status,nodes\n901,row one,done,2\n902,row two,running,1\n"); await pg.evaluate("GH.pull(true)"); await pg.evaluate(SYNC); await pg2.evaluate("GH.pull(true)"); await pg2.evaluate(SYNC); await pg.evaluate("GH.pull(true)"); await pg.evaluate(SYNC); await pg2.evaluate(SYNC)
                J = sorted((j["jobid"], j["status"]) for j in (await pg2.evaluate(GET, "hpctracker.v1"))["jobs"] if j.get("jobid") in ("901", "902")); ok("and its next version updates them on both", J == [("901", "done"), ("902", "running")] and not await same(pg, pg2), [J, await same(pg, pg2)])
                await pg.evaluate("GH.setWork({on:true})"); await pg2.evaluate("GH.setWork({on:true})"); r1 = await pg.evaluate("GH.work(true)"); r2 = await pg2.evaluate("GH.work(true)"); ok("the folders by project are written once and taken as they are by the other", r1["files"] > 3 and r2["files"] == 0 and r2["left"] == 0, [r1, r2])
                await edit(pg2, "researchlog.v1", "d.entries[0].text+=' and more'; d.entries[0].updated=now"); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); r2 = await pg2.evaluate("GH.work(true)"); r1 = await pg.evaluate("GH.work(true)"); ok("either of them writes the next change", r2["files"] >= 1 and r2["left"] == 0 and r1["files"] == 0 and r1["left"] == 0, [r1, r2])

            if want("lock"):
                await pg.evaluate("SuiteLock.enable('correct horse battery')"); r = await pg.evaluate(SYNC); T = [hub.text(FULL, f) for f in hub.files(FULL) if f.startswith("Sync/") and f.count("/") == 2 and f.endswith(".json")]
                ok("a passphrase set on one device encrypts what is on GitHub", all('"suite-backup-sealed"' in t and "Written on" not in t for t in T), r); r = await pg2.evaluate(SYNC); ok("the other one asks for it", r.get("err") == "locked", r)
                await pg2.evaluate("show('backup')"); await pg2.wait_for_timeout(300); await pg2.click('[data-op="gh-unlock"]'); await pg2.fill("#ulPass", "wrong one"); await pg2.click("#ulGo"); await until(pg2, "document.querySelector('#sheetHint')&&document.querySelector('#sheetHint').textContent.length>5", 9000); wrong = await pg2.inner_text("#sheetHint")
                await pg2.fill("#ulPass", "correct horse battery"); await pg2.click("#ulGo"); await until(pg2, "!GH.state().sync.err&&!GHB&&!document.querySelector('#ulGo')", 20000); ok("a wrong one is refused, the right one goes on", "not the passphrase" in wrong and not await same(pg, pg2) and await pg2.evaluate("SuiteLock.enabled()"), wrong)
                await edit(pg2, "deadlines.v1", "d.items.push({id:'sealed',title:'Sealed',date:'2027-02-02',updated:now,added:now})"); await pg2.evaluate(SYNC); await pg.evaluate(SYNC); ok("and both go on, encrypted", not await same(pg, pg2) and "Sealed" not in hub.text(FULL, "Sync/lab-notebook/deadline-tracker.json"))

            if want("random"):
                hub3, device3 = world("r"); L = [device3("1"), device3("2"), device3("3")]; P = [await x.open(seed if i == 0 else {}, **csp) for i, x in enumerate(L)]
                for i, x in enumerate(P):
                    await connect(x, ALL); await x.wait_for_timeout(200)
                    if i: await x.click('#dlgBody button[type="submit"]')
                    await until(x, "GH.state().sync.at>0&&!GHB", 40000)
                rnd = random.Random(11); alive, dead = set(), set(); wrong = 0
                for r in range(40):
                    i = rnd.randrange(3); x = P[i]; w = rnd.random()
                    if w < .5: n = f"n{r}"; alive.add(n); await edit(x, "ideaboard.v1", f"d.push({{id:'{n}',title:'{n}',stage:'spark',cat:'research',tags:[],notes:'',proj:'',created:now,updated:now}})")
                    elif w < .7:
                        ids = [q["id"] for q in await x.evaluate(GET, "ideaboard.v1") if q["id"] in alive]
                        if ids: n = rnd.choice(ids); alive.discard(n); dead.add(n); await edit(x, "ideaboard.v1", f"d.splice(d.findIndex(i=>i.id==='{n}'),1)")
                    else: await x.evaluate(SYNC)
                for _ in range(2):
                    for x in P: await x.evaluate(SYNC)
                for x in P: await x.evaluate(SYNC)
                S = [{q["id"] for q in await x.evaluate(GET, "ideaboard.v1")} for x in P]; ok("three devices, forty random steps: the same list, nothing lost, nothing back", S[0] == S[1] == S[2] and alive <= S[0] and not dead & S[0], [alive - S[0], dead & S[0]]); ok("and everything else the same", not await same(P[0], P[2]), await same(P[0], P[2]))

            if want("seed"):
                hub2, device2 = world("s"); old, new = device2("old"), device2("new"); po = await old.open(seed, **csp); await connect(po, ALL); await until(po, "GH.state().sync.at>0&&!GHB", 30000); await po.evaluate("GH.setSync(false)"); await po.evaluate("sweep(true)"); await po.wait_for_timeout(1500); await po.evaluate("GH.send(true)")
                head = hub2.git(FULL, "rev-parse", "main").decode().strip(); t = hub2.tree(FULL, head, [dict(path=f, sha=None) for f in hub2.files(FULL) if f.startswith("Sync/")]); hub2.git(FULL, "update-ref", "refs/heads/main", hub2.commit(FULL, "as an older version left it", t, [head]))
                pn = await new.open({}, **csp); await connect(pn, ALL); await pn.wait_for_timeout(300); await pn.click('#dlgBody button[type="submit"]'); await until(pn, "GH.state().sync.at>0&&!GHB", 40000)
                d = await same(po, pn, [k for k in SYNCED if k not in ("suite.me", "hpctracker.sync", "controlcenter.v1")]); ok("a phone that only copied backups so far: a new device starts from the newest", not d and "Sync/lab-notebook/research-log.json" in hub2.files(FULL), d)
                await po.evaluate("localStorage.setItem('suite.github',JSON.stringify({...JSON.parse(localStorage.getItem('suite.github')),sync:{on:false}}))"); await po.evaluate("indexedDB.deleteDatabase('suite-sync')"); await po.reload(); await po.wait_for_timeout(800)
                await edit(po, "deadlines.v1", "d.items[0].title='Changed before the update'; d.items[0].updated=now; d.items.push({id:'uu',title:'New before the update',date:'2027-01-01',updated:now,added:now})"); await po.evaluate("GH.setSync(true)"); await po.evaluate(SYNC); await pn.evaluate(SYNC); T = [i["title"] for i in (await pn.evaluate(GET, "deadlines.v1"))["items"]]
                ok("and when the phone joins, its later changes count", "Changed before the update" in T and "New before the update" in T and not await same(po, pn), T)
            errs = [e for x in devices for e in x.errs]; ok("no script errors", not errs, errs[:4])
        finally:
            for x in devices: x.stop()
            await b.close(); shutil.rmtree(tmp, ignore_errors=True)
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", default="dist/site", help="the built pages (default %(default)s)")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py (default %(default)s)")
    ap.add_argument("--only", default="", help="comma-separated parts: first, both, photos, race, open, hpc, lock, random, seed (default all)")
    asyncio.run(main(ap.parse_args()))
