#!/usr/bin/env python3
"""GitHub: connecting, the private repository, backups there and back, and the HPC folder that updates the tracker.

Runs the pages against a stand-in for GitHub's API on top of a real git repository (tests/github_stub.py), with its own
server and folders, so nothing real is touched and no key is needed. Also runs the separate script for clusters
(hpc/sciascent_hpc.py) with a made-up sacct, which pushes to that repository.

  python tools/seed.py --out out/seed.json
  python tests/test_github.py [--root dist/site] [--seed out/seed.json] [--only connect,send,restore,hpc,script,parse,work,damage]
"""
import argparse
import asyncio
import datetime as dt
import importlib.util
import json
import os
import random
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent))
from git_http import A as KA, server as git_http  # noqa: E402
from github_stub import ALLOW, KEYS, Hub  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
BAD = [0]
ALL, NONE, ONE, READ = KEYS
FULL = "sam/SciAscent_Data"
SAFE = {"accept", "accept-language", "content-language", "content-type", "user-agent", "referer", "origin", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform",
        "cache-control", "pragma", "accept-encoding", "content-length", "connection", "host", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest", "priority", "cookie"}


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {info}" if info != "" and not cond else ""))
    BAD[0] += not cond


def free():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Phone:
    """a device: its own server with its own backup folder, and its own browser storage"""
    def __init__(self, b, tmp, hub, name, root):
        self.b, self.hub, self.errs, self.odd = b, hub, [], []
        self.backups = Path(tmp) / name / "backups"; self.backups.mkdir(parents=True)
        self.port = free(); self.url = f"http://127.0.0.1:{self.port}"
        self.p = subprocess.Popen([sys.executable, str(HERE / "tools/serve.py"), "--root", str(root), "--backups", str(self.backups), "--inbox", str(Path(tmp) / name / "inbox"), "--port", str(self.port)])

    async def open(self, data, page="/control-center.html#backup", **kw):
        for _ in range(60):
            try:
                urllib.request.urlopen(self.url + "/api/backup/ping", timeout=1); break
            except OSError:
                await asyncio.sleep(.1)
        s = {**data, "suite.apps": '{"off":{},"at":1}'}
        self.c = await self.b.new_context(viewport={"width": 412, "height": 892}, **kw)
        await self.c.add_init_script("try{if(!localStorage.__s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}}catch(_){}" % json.dumps(s))

        async def gh(route):
            q = route.request; h = await q.all_headers()
            self.odd += [k for k in h if k.lower() not in SAFE and not k.startswith(":") and k.lower() not in ALLOW.lower().split(", ")]
            if "github" in (h.get("referer") or "") or self.port and str(self.port) in (h.get("referer") or "") and "#" in h["referer"]:
                self.odd.append("referer")
            code, head, body = await asyncio.get_event_loop().run_in_executor(None, self.hub.answer, q.method, q.url, h, q.post_data_buffer)
            await route.fulfill(status=code, headers=head, body=body)
        await self.c.route("https://api.github.com/**", gh)
        return await self.page(page)

    async def page(self, page="/control-center.html#backup"):
        pg = await self.c.new_page()
        pg.on("pageerror", lambda e: self.errs.append(str(e)[:300]))
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(self.url + page); await pg.wait_for_timeout(900)
        return pg

    def stop(self):
        self.p.terminate()


async def until(pg, js, ms=15000):
    for _ in range(ms // 100):
        if await pg.evaluate(js): return True
        await pg.wait_for_timeout(100)
    return False


SYNC = True                   # keeping devices the same starts with connecting; tests/test_sync.py is about that, and here it would only add commits


async def connect(pg, key, way=None):
    if not SYNC: await pg.evaluate("GH.setSync=()=>null")
    await pg.evaluate("openGitHub()"); await pg.wait_for_timeout(150)
    if way: await pg.click(f'[data-w="{way}"]')
    await pg.fill("#ghKey", key); await pg.click("#ghGo"); await pg.wait_for_timeout(200)
    await until(pg, "!document.querySelector('#ghGo')||!document.querySelector('#ghGo').disabled")


JOBS = "JSON.parse(localStorage.getItem('hpctracker.v1')).jobs"


def put(hub, path, text, msg="from the cluster"):
    """a push by someone else"""
    head = hub.git(FULL, "rev-parse", "refs/heads/main").decode().strip()
    t = hub.tree(FULL, head, [dict(path=path, mode="100644", content=text)] if text is not None else [dict(path=path, sha=None)])
    hub.git(FULL, "update-ref", "refs/heads/main", hub.commit(FULL, msg, t, [head]))


async def main(a):
    seed = json.load(open(a.seed)); want = lambda k: not a.only or k in a.only.split(",")
    tmp = tempfile.mkdtemp(prefix="sciascent-gh-"); phones = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        try:
            hub = Hub(tmp + "/hub")
            def phone(name): x = Phone(b, tmp, hub, name, a.root); phones.append(x); return x
            one = phone("one"); pg = await one.open(seed)

            if want("connect"):
                ok("nothing is asked of GitHub before connecting", not hub.log, hub.log)
                ok("the Backup tab offers it", "Connect to GitHub" in await pg.inner_text("#ghCard"))
                await pg.click('[data-op="gh-connect"]'); await pg.wait_for_timeout(200)
                href = await pg.get_attribute("#ghSteps a", "href")
                ok("the page for the key opens filled in", href.startswith("https://github.com/settings/tokens/new?") and "scopes=repo" in href, href)
                await pg.click('[data-w="one"]'); L = await pg.evaluate("[...document.querySelectorAll('#ghSteps a')].map(a=>a.href)")
                ok("and for a smaller key: the repository, private, then a key for its contents", "name=SciAscent_Data" in L[0] and "visibility=private" in L[0] and "contents=write" in L[1] and "administration" not in L[1], L)
                await pg.fill("#ghKey", "hello"); await pg.click("#ghGo"); await pg.wait_for_timeout(300)
                ok("something that is no key is not sent anywhere", "does not look like" in await pg.inner_text("#sheetHint") and not hub.log)
                await pg.click("[data-close]")
                await connect(pg, "ghp_" + "b" * 36); ok("a wrong key is refused", "does not accept" in await pg.inner_text("#sheetHint"), await pg.inner_text("#sheetHint"))
                await pg.click("[data-close]"); await connect(pg, NONE)
                ok("a key that cannot make the repository says so and shows the other way", "cannot make" in await pg.inner_text("#sheetHint") and await pg.get_attribute('[data-w="one"]', "aria-pressed") == "true", [await pg.inner_text("#sheetHint"), hub.log[-4:]])
                ok("after all that nothing is connected", await pg.evaluate("GH.state()") is None and not await pg.evaluate("localStorage.getItem('suite.github.key')"))
                await pg.click("[data-close]")
                # a repository of that name that is public
                hub.make(FULL); hub.public.add(FULL); await connect(pg, ALL)
                ok("a public repository is refused", "is public" in await pg.inner_text("#sheetHint") and await pg.evaluate("GH.state()") is None)
                shutil.rmtree(hub.path(FULL)); hub.public.clear(); await pg.click("[data-close]")
            before = sum(f.is_file() for f in one.backups.iterdir())
            await pg.evaluate("sweep(true,true)"); await until(pg, "!AUTO.busy"); n_local = len([f for f in one.backups.glob("*.json")])
            hub.log.clear(); await connect(pg, ALL)
            ok("connecting makes a private repository", hub.path(FULL).exists() and FULL not in hub.public, before)
            F = hub.files(FULL)
            ok("with the folders and what explains them", all(x in F for x in ("README.md", "Backups/README.md", "HPC/README.md", "HPC/examples/jobs.csv")) and not any(x.endswith(".py") for x in F), list(F))
            ok("the key is not in the browser's storage", ALL not in await pg.evaluate("JSON.stringify(localStorage)") and await pg.evaluate("fetch('/api/keep?name=github').then(r=>r.json()).then(j=>j.value)") == ALL)
            ok("the backups follow by themselves", await until(pg, "GH.state().last&&GH.state().last.files>0"))
            up = [f for f in hub.files(FULL) if f.startswith("Backups/") and f.endswith(".json")]
            ok("every app's newest file, in a folder for its suite", len(up) == n_local and all(re.match(r"^Backups/([a-z-]+)/\d{4}-\d\d-\d\d_\1_[a-z0-9-]+\.json$", f) for f in up), [len(up), n_local, up[:3]])
            same = all(hub.text(FULL, f) == (one.backups / f.split("/")[-1]).read_text() for f in up)
            ok("the files are the same", same)
            ok("in one commit", int(hub.git(FULL, "rev-list", "--count", "main")) == 3, hub.git(FULL, "log", "--format=%s", "main").decode())
            await pg.wait_for_timeout(500); card = await pg.inner_text("#ghCard")
            ok("the card says where and when", FULL in card and "Last copy" in card and "waiting" not in card, card)
            ok("only headers GitHub lets a page send", not one.odd, one.odd)

            if want("send"):
                n = len(hub.log); await pg.evaluate("GH.send(true)")
                ok("nothing new: nothing sent", all(m == "GET" for m, _, _ in hub.log[n:]) and len(hub.log) - n <= 1, hub.log[n:])
                await pg.evaluate("sweep(false,true)"); await until(pg, "!AUTO.busy"); await pg.evaluate("GH.send(true)")      # reading the HPC folder left a note with the tracker
                # a change, while a cluster pushes at the same moment
                await pg.evaluate("()=>{const L=JSON.parse(localStorage.getItem('researchlog.v1'));L.entries.push({id:'gh1',added:Date.now(),updated:Date.now(),date:'2026-12-28',kind:'note',proj:'',text:'Café Å β-sheet — ✓ 😀'});localStorage.setItem('researchlog.v1',JSON.stringify(L))}")
                await pg.wait_for_timeout(30); await pg.evaluate("refresh(false)"); await pg.evaluate("sweep(false,true)"); await until(pg, "!AUTO.busy")
                hub.before_ref = lambda: put(hub, "HPC/other.md", "pushed in between")
                r = await pg.evaluate("GH.send(true)")
                txt = [hub.text(FULL, f) for f in hub.files(FULL) if "research-log" in f]
                ok("only what changed is sent, on top of what a cluster pushed meanwhile", r["files"] == 1 and "HPC/other.md" in hub.files(FULL) and any("β-sheet — ✓ 😀" in t for t in txt), r)
                # old files: the last 60 days stay
                old = [(dt.date(2026, 1, 1) + dt.timedelta(days=i)).isoformat() for i in range(70)]
                head = hub.git(FULL, "rev-parse", "refs/heads/main").decode().strip()
                t = hub.tree(FULL, head, [dict(path=f"Backups/lab-notebook/{d}_lab-notebook_idea-board.json", mode="100644", content="{}") for d in old] + [dict(path=f"Backups/lab-notebook/{old[0]}_lab-notebook_mine.txt", mode="100644", content="x")])
                hub.git(FULL, "update-ref", "refs/heads/main", hub.commit(FULL, "old", t, [head]))
                await pg.evaluate("GH.set({pruned:'2026-01-01'})")
                await pg.evaluate("()=>{const L=JSON.parse(localStorage.getItem('researchlog.v1'));L.entries[0].text+=' again';localStorage.setItem('researchlog.v1',JSON.stringify(L))}"); await pg.wait_for_timeout(1100)
                await pg.evaluate("sweep(false,true)"); await until(pg, "!AUTO.busy"); await pg.evaluate("GH.send(true)")
                left = [f for f in hub.files(FULL) if "idea-board" in f]
                ok("the last 60 of an app stay, the rest is in the history", len(left) == 60 and f"Backups/lab-notebook/{old[-1]}_lab-notebook_idea-board.json" in left and f"Backups/lab-notebook/{old[0]}_lab-notebook_mine.txt" in hub.files(FULL), len(left))
                # trouble
                hub.public.add(FULL); (one.backups / f"{dt.date.today()}_lab-notebook_research-log.json").touch()
                r = await pg.evaluate("GH.send(true).then(()=>'sent',e=>e.code)"); n = len(hub.log)
                await pg.wait_for_timeout(300)
                ok("made public later: nothing is sent, and it says so", r == "public" and "public now" in await pg.inner_text("#ghCard"), r); hub.public.clear()
                await pg.evaluate("GH.send(true)"); await pg.wait_for_timeout(200); await pg.evaluate("renderBackup()")
                ok("private again: it goes on, and the message is gone", "public now" not in await pg.inner_text("#ghCard"))
                (one.backups / f"{dt.date.today()}_lab-notebook_research-log.json").touch(); os.utime(one.backups / f"{dt.date.today()}_lab-notebook_research-log.json", (time.time() + 5, time.time() + 5))
                hub.fail.append((r"git/trees", 403, {"Retry-After": "120"}, "You have exceeded a secondary rate limit"))
                r = await pg.evaluate("GH.send(true).then(()=>'sent',e=>e.code)"); until_ = await pg.evaluate("GH.state().err.until-Date.now()")
                ok("asked to wait, it waits", r == "wait" and 100e3 < until_ < 130e3, [r, until_])
                r = await pg.evaluate("GH.send(false)"); ok("and does not try by itself meanwhile", r is None)
                ok("what was not sent still waits", await pg.evaluate("GH.waiting()") == 1)
                hub.fail.append((r"git/commits", 502, {}, "")); r = await pg.evaluate("GH.send(true).then(()=>'sent',e=>e.code)"); ok("an error of GitHub's own is a later try", r == "busy", r)
                await pg.evaluate("GH.send(true)"); hub.dead.add(ALL)
                r = await pg.evaluate("GH.pull(true).then(()=>'read',e=>e.code)"); await pg.wait_for_timeout(200); await pg.evaluate("show('today')"); await pg.wait_for_timeout(200)
                ok("a key that expired is told on every tab", r == "key" and "not reaching GitHub" in await pg.inner_text("#banner"), r)
                hub.dead.clear(); await pg.click('[data-op="gh-show"]'); await pg.click('#ghCard [data-op="gh-connect"]'); await pg.wait_for_timeout(200)
                s0 = await pg.evaluate("JSON.stringify(GH.state().sent)"); await pg.fill("#ghKey", ONE); await pg.click("#ghGo"); await until(pg, "!document.querySelector('#ghGo')")
                ok("a new, smaller key takes over without starting again", await pg.evaluate("!GH.state().broad&&!GH.state().hold&&!GH.state().err") and await pg.evaluate("JSON.stringify(GH.state().sent)") == s0)
                await pg.evaluate("openGitHub()"); await pg.fill("#ghKey", READ); await pg.click("#ghGo"); await pg.wait_for_timeout(600)
                same_key = await pg.evaluate("fetch('/api/keep?name=github').then(r=>r.json()).then(j=>j.value)")
                ok("a key that only reads is noticed or the old one stays", same_key in (ONE, READ)); 
                if same_key == ONE: await pg.click("[data-close]")
                await connect(pg, ONE)
                # privacy switches; what connecting had started is let finish first
                await pg.wait_for_timeout(1500)
                await pg.evaluate("SuitePrivacy.save({...SuitePrivacy.read(),off:{github:true}})"); n = len(hub.log)
                r = await pg.evaluate("GH.pull(true).then(()=>'read',e=>e.code)"); ok("switched off in Privacy, nothing goes out", r == "off" and len(hub.log) == n, [r, hub.log[n:]])
                await pg.evaluate("SuitePrivacy.save({...SuitePrivacy.read(),off:{}})")
                log = await pg.evaluate("JSON.stringify(SuitePrivacy.log())"); ok("the lookup log has no key in it", "api.github.com" in log and ONE not in log and ALL not in log)
                # neither in the one-file download nor in any backup file
                ok("no backup file has the key", not any(k in f.read_text() for f in one.backups.glob("*.json") for k in (ALL, ONE)))

            if want("restore"):
                # photos, encryption, and a second phone
                await pg.evaluate("""async()=>{const c=document.createElement('canvas');c.width=300;c.height=200;c.getContext('2d').fillRect(0,0,90,90);const b=await new Promise(r=>c.toBlob(r,'image/jpeg'));window.pid=await SuitePhotos.add(new File([b],'a.jpg',{type:'image/jpeg'}));
                  const L=JSON.parse(localStorage.getItem('researchlog.v1'));L.entries.push({id:'ph1',added:Date.now(),updated:Date.now(),date:'2026-12-28',kind:'note',proj:'',text:'With a photo',photos:[window.pid]});localStorage.setItem('researchlog.v1',JSON.stringify(L));
                  saveSettings({auto:true});await SuiteLock.enable('a good long passphrase');await refresh(false);await SuitePhotos.sync()}""")
                await pg.evaluate("sweep(true,true)"); await until(pg, "!AUTO.busy"); r = await pg.evaluate("GH.send(true)")
                ph = [f for f in hub.files(FULL) if f.startswith("Backups/photos/")]; L = [f for f in hub.files(FULL) if "research-log" in f]
                ok("photos go along, one file each", len(ph) == 1, r); ok("with a passphrase set, what is sent is encrypted", "suite-backup-sealed" in hub.text(FULL, sorted(L)[-1]) and "With a photo" not in hub.text(FULL, sorted(L)[-1]))
                two = phone("two"); q = await two.open({}, "/control-center.html#backup"); await q.evaluate("localStorage.setItem('ideaboard.v1',JSON.stringify([{id:'n',title:'On the new phone',stage:'spark',created:1}]))"); await q.evaluate("refresh(false)")
                await connect(q, ONE); c0 = hub.git(FULL, "rev-parse", "main"); await q.wait_for_timeout(300)
                ok("a new phone finds the backups and asks first", "already has data" in await q.inner_text("#ghCard")); await q.evaluate("sweep(true,true)"); await until(q, "!AUTO.busy"); await q.evaluate("GH.send(true)")
                ok("nothing of it is sent before the choice", hub.git(FULL, "rev-parse", "main") == c0)
                await until(q, "!!document.querySelector('#jnRestore')"); await q.click('#jnRestore'); await until(q, "!!document.querySelector('#rsDate')"); await q.wait_for_timeout(100)
                ok("restore shows what is on GitHub, photos too", "Research log" in await q.inner_text("#rsBody") and "1 photo" in await q.inner_text("#rsBody"), await q.inner_text("#rsBody"))
                await q.click("#rsGo"); await q.wait_for_timeout(700); d = q.locator("dialog[open] input[type=password]").last; await d.fill("a good long passphrase"); await d.press("Enter")
                ok("the passphrase is asked once, and the log is back", await until(q, "JSON.parse(localStorage.getItem('researchlog.v1')||'{}').entries&&JSON.parse(localStorage.getItem('researchlog.v1')).entries.some(e=>e.id==='ph1')", 20000))
                ok("with its photo", await until(q, "SuitePhotos.stats().then(s=>s.n===1)")); await q.wait_for_timeout(500)
                ok("the restored phone may send from now on", not await q.evaluate("GH.state().hold"))
                await q.evaluate("GH.disconnect()"); ok("disconnected: the key and the connection are gone", await q.evaluate("GH.state()") is None and await q.evaluate("fetch('/api/keep?name=github').then(r=>r.json()).then(j=>j.value)") == "")
                await pg.evaluate("SuiteLock.disable()")

            if want("hpc"):
                n0 = await pg.evaluate(JOBS + ".length"); await pg.evaluate("()=>{const h=JSON.parse(localStorage.getItem('hpctracker.v1'));h.jobs.push({id:'mine',name:'Written by hand',status:'queued',proj:'Mine',cluster:'Boreal',jobid:'',notes:'my note',added:1,updated:1});localStorage.setItem('hpctracker.v1',JSON.stringify(h))}")
                put(hub, "HPC/boreal.csv", "job_id,name,status,cores,gpus,walltime_h,started,done,target,unit,notes\n900,Written by hand,RUNNING,128,4,48,2026-12-27T09:00:00Z,100,1000,ns,from the file\n901,Brand new,PENDING,64,,24,,,,,\n21873402,,COMPLETED,,,,,,,,\n")
                r = await pg.evaluate("GH.pull(true)"); J = {j["id"]: j for j in await pg.evaluate(JOBS)}; m = J["mine"]
                ok("a job list updates the tracker", r == {"added": 1, "changed": 2, "marks": {"added": 0, "changed": 0}}, r)
                ok("what was written by hand gets its number, status and progress", m["jobid"] == "900" and m["status"] == "running" and m["done"] == 100 and m["gpus"] == 4 and m["proj"] == "Mine", m)
                ok("a job is found by its number, with nothing else in the row", J["j1"]["status"] == "done" and J["j1"]["name"].startswith("Cutinase") and J["j1"]["end"], J["j1"])
                new = [j for j in J.values() if j["name"] == "Brand new"][0]; ok("a job it does not know is added, on the cluster the file is named after", new["cluster"] == "Boreal" and new["status"] == "queued" and new["cores"] == 64, new)
                n = len(hub.log); r = await pg.evaluate("GH.pull(false)"); ok("nothing new costs one small question", r == {"added": 0, "changed": 0} and len(hub.log) - n == 1, hub.log[n:])
                # what is edited in the app stays, unless that cell changes in the file
                await pg.evaluate("()=>{const h=JSON.parse(localStorage.getItem('hpctracker.v1')),j=h.jobs.find(j=>j.id==='mine');j.notes='edited here';j.cores=256;h.jobs.find(j=>j.id==='j1').status='analysed';h.jobs=h.jobs.filter(j=>j.name!=='Brand new');localStorage.setItem('hpctracker.v1',JSON.stringify(h))}")
                put(hub, "HPC/boreal.csv", "job_id,name,status,cores,gpus,walltime_h,started,done,target,unit,notes\n900,Written by hand,COMPLETED,128,4,48,2026-12-27T09:00:00Z,1000,1000,ns,from the file\n901,Brand new,RUNNING,64,,24,,,,,\n21873402,,FAILED,,,,,,,,\n")
                await pg.evaluate("GH.pull(true)"); J = {j["id"]: j for j in await pg.evaluate(JOBS)}; m = J["mine"]
                ok("edits made in the app stay", m["status"] == "done" and m["done"] == 1000 and m["notes"] == "edited here" and m["cores"] == 256, m)
                ok("analysed stays analysed", J["j1"]["status"] == "analysed"); ok("deleted stays deleted", not any(j["name"] == "Brand new" for j in J.values()))
                put(hub, "HPC/boreal.csv", None); await pg.evaluate("GH.pull(true)"); ok("a file taken away deletes nothing", len(await pg.evaluate(JOBS)) == len(J))
                put(hub, "HPC/allocations.csv", "name;cluster;unit;total;used\nF-Science;Boreal;GPU-h;20000;7450,5\nNo total;;;;\n"); put(hub, "HPC/_draft.csv", "name\nNot this one\n"); put(hub, "HPC/bad.json", "{oops"); put(hub, "HPC/examples/more.csv", "name\nNor this\n")
                await pg.evaluate("GH.pull(true)"); A = await pg.evaluate("JSON.parse(localStorage.getItem('hpctracker.v1')).allocs"); names = [j["name"] for j in await pg.evaluate(JOBS)]
                ok("allocations too, with semicolons and decimal commas", any(x["name"] == "F-Science" and x["used"] == 7450.5 and x["total"] == 20000 for x in A), A)
                ok("drafts, examples and other files are left alone", "Not this one" not in names and "Nor this" not in names and "Lysozyme mutant 3" not in names, names)
                await pg.evaluate("show('backup')"); await pg.wait_for_timeout(300); await pg.click("#ghCard .more-d summary"); card = await pg.inner_text("#ghCard")
                ok("rows it cannot use are listed with their line", "Line 3: A new HPC project needs a total" in card and "not valid JSON" in card, card)
                # the workbench by itself, while its tracker is open
                w = await one.page("/hpc-workbench.html#jobs"); await w.wait_for_timeout(1200)
                put(hub, "HPC/mn5.txt", "JobID|JobName|State|Submit|Start|End|AllocNodes|AllocCPUS|AllocTRES|Timelimit|WorkDir\n77|umbrella_w3|RUNNING|2026-12-27T08:00:00|2026-12-27T09:00:00|Unknown|2|224|billing=224,cpu=224,gres/gpu=8,mem=500G,node=2|2-00:00:00|/gpfs/x\n77.batch|batch|RUNNING|2026-12-27T08:00:00|2026-12-27T09:00:00|Unknown|1|112|cpu=112|| \n78|long|CANCELLED by 1000|2026-12-27T08:00:00|None|2026-12-27T09:00:00|0|0|||/gpfs/y\n79|slow|TIMEOUT|2026-12-20T08:00:00|2026-12-20T09:00:00|2026-12-22T09:00:00|1|112||2-00:00:00|/gpfs/z\n")
                await w.evaluate("SuiteGitHub.pull(true)"); await w.wait_for_timeout(1500)
                f = w.frame_locator("iframe.on"); ok("the open tracker shows it at once", "umbrella_w3" in await f.locator("body").inner_text(), (await f.locator("body").inner_text())[:300])
                J = {j["name"]: j for j in await pg.evaluate(JOBS)}; u = J["umbrella_w3"]
                ok("plain sacct output is read: steps left out, GPUs from TRES", u["gpus"] == 8 and u["nodes"] == 2 and u["cores"] == 224 and u["wall"] == 48 and u["cluster"] == "mn5" and "batch" not in J, u)
                ok("cancelled and timed out", J["long"]["status"] == "cancelled" and J["slow"]["status"] == "failed" and J["slow"]["notes"] == "TIMEOUT")
                ok("the tracker says what it follows", "in the HPC folder" in await f.locator("#sync").inner_text(), await f.locator("#sync").inner_text()); await w.close()
                # the ledger travels with the tracker's backup
                await pg.evaluate("sweep(true,true)"); await until(pg, "!AUTO.busy"); t = (one.backups / f"{dt.date.today()}_hpc-workbench_hpc-tracker.json").read_text(); ok("what was read is backed up with the tracker", "hpctracker.sync" in t)
                put(hub, "HPC/README.md", "my own words"); put(hub, "HPC/examples/jobs.csv", None); await pg.evaluate("GH.furnish()"); ok("a file someone changed is left alone, a missing one comes back", hub.text(FULL, "HPC/README.md") == "my own words" and "HPC/examples/jobs.csv" in hub.files(FULL))
                old = "print('the script of an earlier version')\n"; put(hub, "HPC/sciascent_hpc.py", old); sha = hub.files(FULL)["HPC/sciascent_hpc.py"]["sha"] if isinstance(hub.files(FULL), dict) and "sha" in hub.files(FULL)["HPC/sciascent_hpc.py"] else await pg.evaluate("async t=>{const a=new TextEncoder().encode(t),h=new TextEncoder().encode('blob '+a.length+'\\0'),b=new Uint8Array(h.length+a.length);b.set(h);b.set(a,h.length);return [...new Uint8Array(await crypto.subtle.digest('SHA-1',b))].map(x=>x.toString(16).padStart(2,'0')).join('')}", old)
                await pg.evaluate("GH.furnish()"); kept = "HPC/sciascent_hpc.py" in hub.files(FULL)
                await pg.evaluate("sha=>{const s=JSON.parse(localStorage.getItem('suite.github'));s.wrote['HPC/sciascent_hpc.py']=sha;localStorage.setItem('suite.github',JSON.stringify(s))}", sha); await pg.evaluate("GH.furnish()")
                ok("the script an earlier version put there goes, one of somebody else stays", kept and "HPC/sciascent_hpc.py" not in hub.files(FULL))

            if want("script"):
                d = Path(tmp) / "cluster"; d.mkdir(); here = Path(__file__).resolve().parent; script = here.parent / "hpc/sciascent_hpc.py"; home = d / "home"; home.mkdir()
                run = d / "run1"; run.mkdir(); t0 = time.time() - 7200; iso = lambda t: dt.datetime.fromtimestamp(t).astimezone().strftime("%Y-%m-%dT%H:%M:%S%z")
                (run / "md.log").write_text("            :-) GROMACS - gmx mdrun, 2024.3 (-:\n\nInput Parameters:\n   integrator                     = md\n   nsteps                         = 250000000\n   dt                             = 0.004\n\n" + "           Step           Time\n              0        0.00000\n\n" * 3 + "           Step           Time\n       62500000   250000.00000\n\n   Energies (kJ/mol)\n")
                L = lambda *v: "|".join(str(x) for x in v); one_a, two_a = (f"600{k}_" for k in (1, 2))
                window = [L(5001, "lyso|odd RUN", "RUNNING", iso(t0 - 600), iso(t0), "Unknown", 1, 1, 128, 128, "billing=128,cpu=128,gres/gpu:a100=4,node=1", "", "2-00:00:00", "normal", "acct1", run),
                          L(5002, "mem_box", "PENDING", iso(t0), iso(t0 + 9e4), "Unknown", 0, 2, 0, 256, "", "cpu=256,node=2", "1-00:00:00", "normal", "acct1", "/nowhere"),
                          L(5003, "old", "OUT_OF_MEMORY", iso(t0 - 9e4), iso(t0 - 8e4), iso(t0 - 7e4), 1, 1, 64, 64, "cpu=64,node=1", "", "12:00:00", "normal", "acct1", "/nowhere"),
                          L(5004, "bash", "RUNNING", iso(t0), iso(t0), "Unknown", 1, 1, 1, 1, "", "", "1:00:00", "normal", "acct1", "/nowhere"), L(one_a + "[2-3]", "seed", "PENDING", iso(t0), "Unknown", "Unknown", 0, 1, 0, 8, "", "", "1:00:00", "normal", "acct1", "/nowhere"), L(two_a + "40", "many", "RUNNING", iso(t0), iso(t0), "Unknown", 1, 1, 4, 4, "", "", "1:00:00", "normal", "acct1", "/nowhere")]
                arrays = [L(one_a + "0", "seed", "COMPLETED", iso(t0), iso(t0), iso(t0 + 60), 1, 1, 8, 8, "", "", "1:00:00", "normal", "acct1", "/nowhere"), window[4], *(L(two_a + str(i), "many", "COMPLETED", iso(t0), iso(t0), iso(t0 + 60), 1, 1, 4, 4, "", "", "1:00:00", "normal", "acct1", "/nowhere") for i in range(1, 40)), window[5], L(two_a + "[41-60%5]", "many", "PENDING", iso(t0), "Unknown", "Unknown", 0, 1, 0, 4, "", "", "1:00:00", "normal", "acct1", "/nowhere")]
                (d / "window").write_text("\n".join(window) + "\n"); (d / "arrays").write_text("\n".join(arrays) + "\n")
                sac = d / "sacct"; sac.write_text(f"#!/bin/sh\n[ \"$SLURM_TIME_FORMAT\" ] || exit 1\ncase \"$*\" in *' -j 6001,6002'*) cat {d}/arrays;; *) cat {d}/window;; esac\n"); sac.chmod(0o755)
                env = {**os.environ, "HOME": str(home)}; env = {k: v for k, v in env.items() if k not in ("SCIASCENT_DIR", "SLURM_JOB_ID")}; hpc = lambda *a, **k: subprocess.run([sys.executable, str(script), *a], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, env={**env, **k})
                r = hpc("update"); ok("before the setup it says what to do", r.returncode and "Run setup first" in r.stdout, r.stdout)
                put(hub, "Backups/x.txt", "the app writes meanwhile")
                r = hpc("setup", "--yes", "--with", "login", "--no-login", "--url", str(hub.path(FULL)), "--cluster", "Boreal", "--sacct", str(sac), "--billing", "off", "--map", "lyso=Lysozyme folding", "--map", "^mem_=Membranes"); csv = hub.text(FULL, "HPC/boreal.csv") if "HPC/boreal.csv" in hub.files(FULL) else ""
                ok("the setup sends the first list, on top of the app's commits", r.returncode == 0 and "7 jobs, 2 running, 3 queued, sent" in r.stdout and "Backups/x.txt" in hub.files(FULL), r.stdout)
                ok("only its own file, and nothing in the home folder but its own", hub.git(FULL, "show", "--name-only", "--format=", "main").decode().split() == ["HPC/boreal.csv"] and [x.name for x in home.iterdir()] == [".sciascent"], [x.name for x in home.iterdir()]); print("     " + csv.replace("\n", "\n     ").rstrip())
                r = hpc("update", "--force"); ok("again: nothing new, no commit", "nothing new" in r.stdout and r.returncode == 0, r.stdout)
                hub.before_ref = None; ok("small arrays are listed, large ones counted, sessions left out", "\nseed [0],6001_0,done," in csv and "\nseed [3],6001_3,queued," in csv and ",39,60,tasks," in csv and ",5004," not in csv, csv)
                # another machine, through ssh, where the login says hello first
                (d / "bin").mkdir(); (d / "bin/ssh").write_text("#!/bin/sh\necho Welcome to the cluster; echo noise >&2\nshift 5\nexec sh -c \"$1\"\n"); (d / "bin/ssh").chmod(0o755)
                r = hpc("--dry-run", "--ssh", "mn5", PATH=str(d / "bin") + ":" + os.environ["PATH"]); ok("the same table through ssh, whatever the login prints", r.stdout == csv, r.stdout[:400])
                r = hpc("setup", "--yes", SLURM_JOB_ID="7"); n = len((home / ".sciascent/log.txt").read_text().splitlines()); q = hpc("update", "--from", "cron", "--force", SLURM_JOB_ID="7")
                ok("it does not work inside a job", r.returncode and "login node" in r.stdout and q.stdout == "" and len((home / ".sciascent/log.txt").read_text().splitlines()) == n, r.stdout + q.stdout)
                r = hpc("remove"); ok("and it goes away again", r.returncode == 0 and not list(home.iterdir()), r.stdout)
                # with a token, over http
                log = []; port = free(); web = git_http(hub.root, port, log, {"sam/Open"}); threading.Thread(target=web.serve_forever, daemon=True).start(); url = f"http://127.0.0.1:{port}/{FULL}.git"
                def key(name, text, mode=0o600): f = d / name; f.write_text(text); f.chmod(mode); return str(f)
                go = lambda k: hpc("setup", "--yes", "--with", "login", "--no-login", "--url", url, "--cluster", "Web", "--sacct", str(sac), "--billing", "off", "--key", k)
                said = {k: go(v).stdout for k, v in {"wrong": key("t1", "ghp_wrong" + KA), "read": key("t2", "github_pat_read" + KA), "other": key("t3", "github_pat_other" + KA), "open": key("t4", "github_pat_write" + KA, 0o644), "text": key("t5", "not a key"), "public": key("t6", "ssh-ed25519 AAAAC3Nz x"), "typed": "ghp_" + KA}.items()}
                ok("each key that does not work says why", all(a in said[k] for k, a in {"wrong": "does not accept", "read": "not write to it", "other": "no such repository", "open": "chmod 600", "text": "no GitHub key", "public": "public half", "typed": "in the command"}.items()) and "HPC/web.csv" not in hub.files(FULL), said)
                r = go(key("t7", "github_pat_write" + KA + "\r\n")); ok("a token that may write works", r.returncode == 0 and "HPC/web.csv" in hub.files(FULL), r.stdout)
                ok("and is written nowhere", KA not in "".join(f.read_text() for f in (home / ".sciascent").iterdir() if f.is_file()) and all(KA not in x[1] for x in log)); hpc("remove")
                spec = importlib.util.spec_from_file_location("hpc", script); H = importlib.util.module_from_spec(spec); sys.dont_write_bytecode = True; spec.loader.exec_module(H); H.GITHUB = f"http://127.0.0.1:{port}/"
                ok("it knows a public repository from a private one", H.is_public("sam/Open") and not H.is_public(FULL) and not H.is_public("sam/none")); web.shutdown()
                # a cluster without a record of finished jobs
                (d / "none").write_text("#!/bin/sh\necho Slurm accounting storage is disabled >&2; exit 1\n"); (d / "none").chmod(0o755); sq = d / "bin/squeue"
                def shows(*rows): sq.write_text("#!/bin/sh\ncat <<'X'\n" + "".join(x + "\n" for x in rows) + "X\n"); sq.chmod(0o755)
                live = L(9001, "long", "RUNNING", iso(t0), iso(t0), iso(t0 + 9e4), 2, 64, "gres/gpu:a100:4", "2-00:00:00", "normal", "x", "/nowhere"); PATH = str(d / "bin") + ":" + os.environ["PATH"]
                shows(live, L(9002, "gone", "RUNNING", iso(t0), iso(t0), iso(t0 + 60), 1, 8, "N/A", "1:00:00", "normal", "x", "/nowhere"), L("9003_[1-2]", "arr", "PENDING", iso(t0), "N/A", "N/A", 1, 8, "N/A", "1:00:00", "normal", "x", "/nowhere"))
                r = hpc("setup", "--yes", "--with", "login", "--no-login", "--url", str(hub.path(FULL)), "--cluster", "Bare", "--billing", "off", "--sacct", str(d / "none"), PATH=PATH); a1 = hub.text(FULL, "HPC/bare.csv"); shows(live); hpc("update", PATH=PATH); a2 = hub.text(FULL, "HPC/bare.csv")
                ok("without sacct it goes by the queue", "keeps no record" in r.stdout and ",2,64,8," in a1 and "\narr [2],9003_2,queued," in a1 and "\ngone,9002,running," in a1, r.stdout + a1)
                ok("and remembers what was there", "\ngone,9002,done," in a2 and "keeps no record of how" in a2 and "\nlong,9001,running," in a2, a2); hpc("remove")
                # the allocations: a table such as billing prints on some clusters, into a tracker that has one of them already, typed in by hand
                pay = d / "bin/pay"; line = "\u2502 {} \u2502 {:>8} \u2502 {:>9} \u2502 {:>8.2f} \u2502\n"; use = {"p100001a": [1925, 20000], "p100002a": [35240, 200000], "p100002x": [9350, 100000]}
                def pays(): pay.write_text("#!/bin/sh\ncat <<'X'\n\u250f" + "\u2501" * 53 + "\u2513\n\u2503 Account           \u2503 Used (h) \u2503 Limit (h) \u2503 Used (%) \u2503\n" + "".join(line.format(k, *v, 100 * v[0] / v[1]) for k, v in use.items()) + "\u2514" + "\u2500" * 53 + "\u2518\nX\n", encoding="utf-8"); pay.chmod(0o755)
                pays(); ALLOCS = "JSON.parse(localStorage.getItem('hpctracker.v1')).allocs"
                await pg.evaluate("()=>{const d=JSON.parse(localStorage.getItem('hpctracker.v1'));d.allocs.push({id:'byhand',name:'Call One',cluster:'Bank',unit:'CPU-h',total:20000,used:100,start:'2026-03-01',end:'2027-02-28',notes:'mine'});localStorage.setItem('hpctracker.v1',JSON.stringify(d))}")
                r = hpc("setup", "--yes", "--with", "login", "--no-login", "--url", str(hub.path(FULL)), "--cluster", "bank", "--sacct", str(sac), "--billing", "pay", "--map", "p100001a=Project One", "--map", "p10000.=Project Two", "--alloc", "p100001a=Call One", "--alloc", "p100002.=Call Two", PATH=PATH)
                ok("the allocations go along, in the same commit", r.returncode == 0 and "2 allocations, sent" in r.stdout and set(hub.git(FULL, "show", "--name-only", "--format=", "main").decode().split()) == {"HPC/bank.csv", "HPC/bank-allocations.csv"}, r.stdout)
                await pg.evaluate("GH.pull(true)"); L = await pg.evaluate(ALLOCS); one = [x for x in L if x["name"] == "Call One"]; A2 = {x["name"]: x for x in L if x["name"].startswith("Call Two")}
                ok("the one typed in by hand gets the usage and keeps its dates", len(one) == 1 and one[0]["id"] == "byhand" and one[0]["used"] == 1925 and one[0]["end"] == "2027-02-28" and one[0]["notes"] == "mine", one)
                ok("accounts with one name are one allocation, added together", sorted(A2) == ["Call Two"] and (A2["Call Two"]["used"], A2["Call Two"]["total"]) == (44590, 300000), L)
                ok("each belongs to its project", [one[0].get("proj"), A2["Call Two"].get("proj")] == ["Project One", "Project Two"], L)
                await pg.evaluate("()=>{const d=JSON.parse(localStorage.getItem('hpctracker.v1'));const a=d.allocs.find(x=>x.name==='Call Two');a.name='Both parts';a.unit='node-h';localStorage.setItem('hpctracker.v1',JSON.stringify(d))}")
                use["p100002x"][0] = 9500; pays(); r = hpc("update", PATH=PATH); await pg.evaluate("GH.pull(true)"); L = await pg.evaluate(ALLOCS); x = [x for x in L if x["name"] == "Both parts"]
                ok("renamed in the app, it stays the same allocation", len(x) == 1 and x[0]["used"] == 44740 and x[0]["unit"] == "node-h" and not any(y["name"] == "Call Two" for y in L), L)
                # whose hours a calculation uses
                def ran(money, alloc, *jobs, names=None):
                    cfg, names = {"cluster": "c", "map": [], "alloc": alloc}, names if names is not None else {}
                    m = H.christen(cfg, names, [dict(account=a, unit=u, total=9, used=1, start="", end="", notes="") for a, u in money])
                    return [(r["hpc_project"], r["project"]) for r in H.resources(cfg, names, [dict(hpc_project=a, project=q, gpus=g) for a, q, g in jobs], m)]
                T = [(ran([("p1", "CPU-h")], [], ("p1", "Mine", ""), ("p2", "", ""), ("", "", "")), [("p1", "Mine"), ("p2", ""), ("", "")]),
                     (ran([("p1a", "CPU-h"), ("p1x", "CPU-h")], ["p1.=Call"], ("p1a", "Call", ""), ("p1x", "Mine", "4")), [("Call", ""), ("Call", "Mine")]),
                     (ran([("p1c", "CPU-h"), ("p1g", "GPU-h")], ["p1.=Call"], ("p1c", "", ""), ("p1g", "", "2")), [("Call CPU-h", ""), ("Call GPU-h", "")]),
                     (ran([("p1", "CPU-h"), ("p1", "GPU-h")], [], ("p1", "", "0"), ("p1", "", "10")), [("p1 CPU-h", ""), ("p1 GPU-h", "")]),
                     (ran([("p1", "CPU-h"), ("p2", "CPU-h")], ["p2="], ("p2", "", "")), [("", "")]),
                     (ran([], [], ("p1", "", ""), ("p2", "", ""), names={"p1": "Call", "p2": "Two", "|split": ["Two"]}), [("Call", ""), ("", "")])]
                ok("a calculation says whose hours it uses", all(x == y for x, y in T), [x for x in T if x[0] != x[1]])
                r = hpc("setup", "--yes", "--with", "login", "--no-login", "--alloc", "p100001a=", "--alloc", "p100002a=First", "--alloc", "p100002x=Second", PATH=PATH); text = hub.text(FULL, "HPC/bank-allocations.csv")
                ok("an empty name leaves an account out, other names keep them apart", [x.split(",")[:2] for x in text.split("\n")[1:] if x] == [["First", "Project Two"], ["Second", "Project Two"]], r.stdout + text)
                pay.write_text("#!/bin/sh\necho not today >&2; exit 1\n"); r = hpc("update", "--force", PATH=PATH); q = hpc("status", PATH=PATH); ok("if the command fails, the jobs still go and it says so", r.returncode == 0 and "jobs" in r.stdout and "not today" in q.stdout and "Second" in hub.text(FULL, "HPC/bank-allocations.csv"), r.stdout + q.stdout); hpc("remove")
                T = [[(a["account"], a["used"], a["total"]) for a in H.budget_table(t)] for t in ("account  start     end       total   localCluster  totConsumed  totConsumed\n                            (local h) Consumed(local h)  (local h)  %\nProj_B   20250101  20260630  100000  27000  27086  27.1\n", "Project | Allocated | Remaining\n---|---|---\nchem01 | 50,000 | 12,500\nTotal | 1 | 1\n", "JOBID PARTITION NAME USER\n12 normal x sam\n", "Account | Used | Limit\nx | 5 | unlimited\n")]
                ok("other tables are read too, and what is none is not", T == [[("Proj_B", 27086, 100000)], [("chem01", 37500, 50000)], [], []], T)
                (d / "bin/scontrol").write_text("#!/bin/sh\ncat <<'X'\n" + "ClusterName=c Account=p1 UserName= Partition= ID=3\n    GrpTRESMins=cpu=600000(1200),mem=N(0),gres/gpu=N(0)\nClusterName=c Account=p1 UserName=me(7) Partition= ID=4\n    GrpTRESMins=cpu=N(1200),mem=N(0)\nQOS=other(3)\n    GrpTRESMins=cpu=60(0)\n    User Limits\nQOS=mine(4)\n    GrpTRESMins=cpu=N(5),gres/gpu=6000(60)\n    User Limits\n      me(7)\n        MaxJobsPU=N(1)\nX\n"); (d / "bin/scontrol").chmod(0o755)
                r = hpc("--dry-run", "--user", "me", "--sacct", str(sac), "--cluster", "c", PATH=str(d / "bin") + ":/usr/bin:/bin"); ok("without such a command, the limits in Slurm", r.stdout.split("\n\n")[-1].split() == ["name,project,cluster,unit,total,used,start,end,notes", "p1,,c,CPU-h,10000,20,,,", "mine,,c,GPU-h,100,1,,,"], r.stdout)
                (d / "bin/scontrol").unlink()
                # whose file is it?
                def J(i, name, start=0, end=None, index=None): return dict(job_id=i, name=name, started=H.stamp(t0 + start), ended=H.stamp(t0 + end) if end else "", _index=index)
                def who(jobs, rel, began=5): w = H.owner(jobs, t0 + 3600, None if began is None else t0 + began, rel)[0]; return w and w["job_id"]
                S = [J(f"4412_{i}", f"seed [{i}]", index=i) for i in range(12)]; pair = [J("5001", "lyso_300K_rep1"), J("5002", "lyso_310K_rep1")]
                T = [(who(S, "s3/md.log"), "4412_3"), (who(S, "rep_0/md.log"), "4412_0"), (who(S, "rep_07/md.log"), "4412_7"), (who(S, "x/md.log"), None), (who(S, "slurm-4412_4.out", None), "4412_4"), (who(pair, "310K/rep1/md.log"), "5002"), (who(pair, "md.log"), None),
                     (who([J("64", "sim_rep1"), J("67_1", "arr [1]", index=1)], "s1/md.log"), None), (who([J("5001", "prod"), J("5002", "analysis", 3000)], "md.log"), "5001"), (who([J("5001", "run", 0, 3000), J("5002", "run", 3001)], "md.log", 3010), "5002")]
                ok("a file goes to the job that wrote it, or to none", all(a == b for a, b in T), [x for x in T if x[0] != x[1]])
                await pg.evaluate("GH.pull(true)"); J = {j["jobid"]: j for j in await pg.evaluate(JOBS) if j["cluster"] == "Boreal"}; x = J["5001"]
                ok("and the tracker has it: progress in ns, project, time in the right zone", x["name"] == "lyso|odd RUN" and x["done"] == 250 and x["target"] == 1000 and x["proj"] == "Lysozyme folding" and x["soft"] == "GROMACS" and x["gpus"] == 4 and abs(x["start"] / 1000 - t0) < 2, x)
                ok("a waiting job has no start, and what it asked for", J["5002"]["start"] is None and J["5002"]["cores"] == 256 and J["5002"]["nodes"] == 2 and J["5002"]["proj"] == "Membranes" and J["5003"]["notes"] == "OUT_OF_MEMORY", [J["5002"], J["5003"]])
                # what it wrote on a real Slurm 23.11 with real GROMACS 2023, CP2K 2026 and AMBER 26 runs
                T = await pg.evaluate("t=>SuiteGitHub.parse('boreal.csv',t,['Boreal'])", (here / "data/slurm-example.csv").read_text(encoding="utf-8")); X = {j["jobid"]: j for j in T["jobs"]}
                ok("a table from a real cluster is read without a complaint", len(T["jobs"]) == 23 and not T["problems"] and X["10"]["unit"] == "ps" and X["10"]["target"] == 200 and X["13"]["done"] == 29 and X["13"]["unit"] == "tasks" and X["14"]["name"] == "odd|name é" and X["18"]["status"] == "failed", [T["problems"], len(T["jobs"])])

            if want("parse"):
                T = await pg.evaluate('''()=>{const P=(f,t,k)=>SuiteGitHub.parse(f,t,k||[]),o={};
                  o.quoted=P('a.csv','name,notes\\n"A, B","line one\\nline ""two"""\\n').jobs;
                  o.tabs=P('a.tsv','\\uFEFFName\\tStatus\\r\\nX\\tdone\\r\\n').jobs;
                  o.comment=P('jobs.csv','# made by hand\\nname,status\\n# not this\\nX,weird\\n');
                  o.json=P('list.json','{"cluster":"boreal","jobs":[{"name":"J","job_id":5,"cores":"64","started":1798362000}]}',['Boreal']).jobs;
                  o.own=P('hpc-2026-12-27.json',JSON.stringify({version:1,jobs:[{id:'a',name:'N',proj:'P',soft:'AMBER',jobid:'9',wall:12,start:1798362000000,status:'running'}],allocs:[{id:'b',name:'Al',total:5,used:1}]}));
                  o.none=P('a.csv','foo,bar\\n1,2\\n'); o.empty=P('a.csv',''); o.extra=P('a.csv','name,cores\\nX,1,2\\n');
                  o.times=['2026-12-27T10:00:00Z','2026-12-27T10:00:00+0100','2026-12-27 10:00','2026-12-27','1798362000','Unknown','yesterday'].map(t=>P('a.csv','name,started\\nX,'+t+'\\n')).map(r=>[r.jobs[0].start||null,r.problems.length]);
                  o.walls=['48','2-00:00:00','30:00','12:30:00','1-12','36h','UNLIMITED','soon'].map(t=>P('a.csv','name,walltime\\nX,'+t+'\\n')).map(r=>[r.jobs[0].wall??null,r.problems.length]);
                  o.csv=(()=>{const cols='name,status,project,cluster,software,type,job_id,segment,nodes,cores,gpus,started,ended,walltime_h,done,target,unit,rate_per_day,core_h,gpu_h,path,notes';return P('hpc-jobs-2026-12-27.csv',cols+'\\n"A","running","P","C","GROMACS","MD","12","2","1","128","4","2026-12-27T09:00:00.000Z","","48","10","100","ns","12.5","1.0","2.0","/x","n"')})();
                  return o}''')
                ok("quotes, separators and line breaks in a cell", T["quoted"][0]["name"] == "A, B" and T["quoted"][0]["notes"] == 'line one\nline "two"', T["quoted"])
                ok("tabs, a byte order mark, Windows lines", T["tabs"][0]["name"] == "X" and T["tabs"][0]["status"] == "done", T["tabs"])
                ok("comments are skipped, an unknown status is reported and the row kept", len(T["comment"]["jobs"]) == 1 and T["comment"]["problems"][0]["line"] == 4, T["comment"])
                ok("JSON, with the cluster written as in the tracker", T["json"][0] == {"name": "J", "jobid": "5", "cores": 64, "start": 1798362000000, "cluster": "Boreal", "line": 1}, T["json"])
                ok("the tracker's own export", T["own"]["jobs"][0]["wall"] == 12 and T["own"]["jobs"][0]["soft"] == "AMBER" and T["own"]["allocs"][0]["total"] == 5 and not T["own"]["problems"], T["own"])
                ok("and its CSV, every column", not T["csv"]["problems"] and T["csv"]["jobs"][0]["rate"] == 12.5 and T["csv"]["jobs"][0]["seg"] == 2 and T["csv"]["jobs"][0]["cluster"] == "C", T["csv"])
                ok("a table without a name column is reported", T["none"]["problems"] and not T["none"]["jobs"] and not T["empty"]["problems"]); ok("a row with too many cells is reported", T["extra"]["problems"][0]["line"] == 2 and not T["extra"]["jobs"], T["extra"])
                ok("times", T["times"][0][0] == 1798365600000 and T["times"][1][0] == 1798362000000 and T["times"][2][0] and T["times"][3][0] and T["times"][4][0] == 1798362000000 and T["times"][5] == [None, 0] and T["times"][6] == [None, 1], T["times"])
                ok("walltimes", [x[0] for x in T["walls"]] == [48, 48, .5, 12.5, 36, 36, None, None] and T["walls"][7][1] == 1, T["walls"])
            if want("work"):
                two = phone("work"); pg = await two.open(seed); pdb = (HERE / "tools" / "data" / "1HVR.pdb").read_text()
                await pg.evaluate("""async t=>{const id=await SuiteStructures.keep({name:'1HVR.pdb',fmt:'pdb',text:t,atoms:1890,proj:'Lipase MD'}); SuiteStructures.change(d=>{d.preps.push({id:'q1',name:'Asp25 & XK2',sid:id,file:'1HVR',proj:'Lipase MD',notes:'',region:[{i:24,mode:'side'},{i:123,mode:'side'},{i:198,mode:'full',q:-1}],opts:{},sum:{qm:54,cuts:2,q:-3,m:1},added:1,updated:1})});
                    localStorage.setItem('jobscripts.v1',JSON.stringify({items:[{id:'js1',name:'run it',proj:'Lipase MD',set:{sched:'slurm',sw:'gromacs'},text:'#!/bin/bash\\necho hi\\n',added:1,updated:1}]}));
                    const px=await new Promise(r=>{const c=document.createElement('canvas');c.width=c.height=40;c.getContext('2d').fillRect(0,0,9,9);c.toBlob(r,'image/png')}); const ph=await SuitePhotos.add(new File([px],'a.png',{type:'image/png'})); const l=JSON.parse(localStorage.getItem('researchlog.v1')); l.entries.push({id:'px',added:Date.now(),date:'2026-12-01',kind:'result',proj:'Lipase MD',text:'With a picture',photos:[ph],updated:1}); localStorage.setItem('researchlog.v1',JSON.stringify(l)); await refresh(false)}""", pdb)
                await connect(pg, ALL); await until(pg, "GH.state()&&!GH.state().hold||!!document.querySelector('[data-op=gh-go]')"); await pg.evaluate("dlg.open&&dlg.close(); GH.set({hold:false}); refresh(false)"); await pg.wait_for_timeout(1500)
                F = lambda: set(hub.files(FULL)); mine = lambda: {f for f in F() if f.startswith(("Projects/", "General/"))}
                ok("no work folders until they are switched on", not mine(), mine()); show = lambda path: hub.git(FULL, "show", "main:" + path).decode()
                await pg.evaluate("show('backup')"); await pg.wait_for_timeout(300); await pg.click('[data-op="gh-work"]'); await until(pg, "GHB===''&&GH.state().work.at>0", 40000); W = mine()
                need = ["Projects/README.md", "Projects/Lipase-MD/README.md", "Projects/Lipase-MD/scripts/run-it.slurm.sh", "Projects/Lipase-MD/structures/1HVR.pdb", "Projects/Lipase-MD/qmmm/Asp25-XK2/cp2k_qmmm.inc", "Projects/Lipase-MD/qmmm/Asp25-XK2/orca_qmmm.inp", "Projects/Cutinase-QM-MM/papers/papers.bib", "Projects/Cutinase-QM-MM/notebook/2026-12.md", "Projects/Esterase-kinetics/protocols/runs", "Projects/Lipase-MD/pipelines/Enzyme-substrate-MD-three-replicas.md", "General/inventory.csv", "General/calculations/benchmarks.csv"]
                ok("one tap writes the folders", all(any(w.startswith(x) for w in W) for x in need), [x for x in need if not any(w.startswith(x) for w in W)]); ok("the structure is as it was", show("Projects/Lipase-MD/structures/1HVR.pdb") == pdb)
                ok("a script is a script", show("Projects/Lipase-MD/scripts/run-it.slurm.sh") == "#!/bin/bash\necho hi\n"); pic = next(iter(w for w in W if w.endswith(".jpg")), ""); ok("photos are pictures", pic and hub.git(FULL, "show", "main:" + pic)[:2] == b"\xff\xd8", pic)
                links = [(p, m) for p in W if p.endswith(".md") for m in re.findall(r"\]\(([^)#]+)\)", show(p)) if not m.startswith("http")]; from urllib.parse import unquote as uq
                dead = [(p, m) for p, m in links if os.path.normpath(os.path.join(os.path.dirname(p), uq(m))) not in F()]; ok("every link between the files leads somewhere", links and not dead, dead[:4])
                n = len(hub.git(FULL, "rev-list", "main").split()); hub.log.clear(); r = await pg.evaluate("GH.work(true)"); ok("nothing new, nothing written", r["files"] == 0 and len(hub.git(FULL, "rev-list", "main").split()) == n, r)
                hub.log.clear(); await pg.evaluate("GH.setWork({at:1})"); r = await pg.evaluate("GH.work(false)"); ok("and by itself it does not even ask", r["files"] == 0 and not hub.log, hub.log[:3])
                # what changes in the app changes there, and nothing else
                await pg.evaluate("()=>{const l=JSON.parse(localStorage.getItem('jobscripts.v1'));l.items[0].text+='date\\n';localStorage.setItem('jobscripts.v1',JSON.stringify(l))}"); r = await pg.evaluate("GH.work(true)"); L = hub.git(FULL, "show", "--name-only", "--format=%s", "main").decode().split("\n")
                ok("one changed script is one file", r["files"] == 1 and L[0] == "Work: Lipase-MD" and L[2:3] == ["Projects/Lipase-MD/scripts/run-it.slurm.sh"], L)
                # somebody writes there too
                put(hub, "Projects/Lipase-MD/scripts/run-it.slurm.sh", "# mine now\n"); put(hub, "Projects/Lipase-MD/own-notes.md", "my own\n"); put(hub, "Projects/Lipase-MD/structures/1HVR.pdb", None)
                await pg.evaluate("()=>{const l=JSON.parse(localStorage.getItem('jobscripts.v1'));l.items[0].text+='uptime\\n';localStorage.setItem('jobscripts.v1',JSON.stringify(l))}"); r = await pg.evaluate("GH.work(true)"); left = await pg.evaluate("GH.left()")
                ok("a file changed on GitHub is left alone, and one deleted there stays deleted", show("Projects/Lipase-MD/scripts/run-it.slurm.sh") == "# mine now\n" and "Projects/Lipase-MD/structures/1HVR.pdb" not in F() and set(left.values()) == {"changed", "deleted"}, left)
                await pg.evaluate("renderBackup()"); await pg.click('[data-op="gh-left"]'); await pg.wait_for_timeout(200); ok("and the app says which", "run-it.slurm.sh" in await pg.inner_text("#dlgBody"))
                await pg.click('#dlgBody button[type="submit"]'); await pg.wait_for_timeout(300); await until(pg, "GHB===''", 30000); ok("asked to, it writes over them", "uptime" in show("Projects/Lipase-MD/scripts/run-it.slurm.sh") and "Projects/Lipase-MD/structures/1HVR.pdb" in F() and not await pg.evaluate("Object.keys(GH.left()).length"))
                # things go, are renamed, are switched off
                await pg.evaluate("()=>{localStorage.setItem('jobscripts.v1',JSON.stringify({items:[]}));SuiteStructures.change(d=>{d.preps[0].proj='PET models'})}"); await pg.evaluate("GH.work(true)"); W = mine()
                ok("what is deleted or moved in the app goes and moves there, and what is not the app's stays", not any("run-it" in w for w in W) and "Projects/PET-models/qmmm/Asp25-XK2/README.md" in W and not any(w.startswith("Projects/Lipase-MD/qmmm") for w in W) and "Projects/Lipase-MD/own-notes.md" in W, [w for w in W if "qmmm" in w][:4])
                await pg.evaluate("GH.setWork({kinds:{papers:false}})"); await pg.evaluate("GH.work(true)"); ok("a kind that is switched off is taken away", not any("/papers/" in w for w in mine()))
                ok("the backups are not touched by any of it", any(f.startswith("Backups/structures/") for f in F()) or any(f.startswith("Backups/") for f in F())); hub.public.add(FULL); e = await pg.evaluate("GH.setWork({day:''}),GH.work(true).catch(e=>e.code)"); ok("to a public repository nothing goes", e == "public", e); hub.public.clear()
                ok("no errors on the page", not two.errs, two.errs[:3])
            if want("damage"):
                X = await pg.evaluate("""async()=>{const keep={...localStorage},bad=[],J=[null,0,'x',[],{},true,1e20,-1,{a:1}],K={'researchlog.v1':'entries','ideaboard.v1':'','deadlines.v1':'items','protocols.v1':'protocols','pipelines.v1':'pipelines','paperlib.v1':'papers','jobscripts.v1':'items','scriptplans.v1':'plans','cmdvault.v1':'cmds','structlib.v1':'preps','hpctracker.v1':'jobs','benchlog.v1':'runs','assays.v1':'assays','inventory.v1':'items'};
                  const F='id title name text date kind people actions decisions photos tags notes stage steps reagents runs started ended done authors year doi coll set sid region opts sum io flow checks sys perf atoms rows off fit reps submitted haz ref proj'.split(' ');let q=7;const r=n=>(q=(q*16807)%2147483647)%n;
                  for(const k in K) for(let i=0;i<14;i++){const L=[...Array(3)].map(()=>Object.fromEntries(F.filter(()=>r(3)).map(f=>[f,J[r(J.length)]])));if(i>6)L.push(null,3);localStorage.setItem(k,i?JSON.stringify(K[k]?{[K[k]]:L,runs:L,collections:L,boxes:L,allocs:L}:L):'{oops');try{const W=await SuiteWork.build(null,{x:null});for(const f of W)if(f.make)await f.make().catch(()=>0)}catch(e){bad.push(k+': '+e.message)} if(keep[k]==null)localStorage.removeItem(k);else localStorage.setItem(k,keep[k])} return [...new Set(bad)]}""")
                ok("damaged data stops no work folder", not X, X[:6])
                rnd = random.Random(5); junk = [None, 0, "x", [], {}, [None], {"a": None}, True, -1, {"file": 3}]
                good = {"v": 1, "login": "sam", "full": FULL, "url": "javascript:alert(1)", "branch": "main", "sent": {}, "last": {"at": 1, "files": 2}, "err": {"code": "busy", "msg": "<img src=x onerror=window.__x=1>", "at": 1}, "on": True}
                led = {"repo": FULL, "etag": "x", "at": 5, "files": {"<b>.csv": {"sha": "0", "jobs": 1, "problems": [{"line": 1, "msg": "<img src=x onerror=window.__x=1>"}]}}, "rows": {"j||1": {"file": "a.csv", "id": "j1", "f": {}}}}
                spoil = lambda d: {k: (rnd.choice(junk) if rnd.random() < .4 else spoil(v) if isinstance(v, dict) else v) for k, v in d.items()}
                for i in range(25):
                    await pg.evaluate("([a,b])=>{localStorage.setItem('suite.github',a);localStorage.setItem('hpctracker.sync',b)}", [json.dumps({**spoil(good), "full": FULL} if i % 5 else rnd.choice(junk)), json.dumps({**spoil(led), "repo": FULL} if i % 4 else rnd.choice(junk))])
                    await pg.evaluate("()=>{renderBackup();renderChrome();show('backup')}"); await pg.evaluate("GH.pull(true).catch(()=>{})")
                ok("damaged notes about GitHub break nothing, and text is never run", not await pg.evaluate("window.__x") and not await pg.evaluate("[...document.querySelectorAll('#ghCard a')].some(a=>!a.href.startsWith('https://github.com/'))"))
            errs = [e for x in phones for e in x.errs]; ok("no script errors", not errs, errs[:4])
        finally:
            for x in phones: x.stop()
            await b.close(); shutil.rmtree(tmp, ignore_errors=True)
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    SYNC = False
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", default="dist/site", help="the built pages (default %(default)s)")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py (default %(default)s)")
    ap.add_argument("--only", default="", help="comma-separated parts: connect, send, restore, hpc, script, parse, work, damage (default all)")
    asyncio.run(main(ap.parse_args()))
