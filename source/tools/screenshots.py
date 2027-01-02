#!/usr/bin/env python3
"""Phone screenshots for the guide (README), with the demo data from tools/seed.py.

Every screenshot the guide shows is made here, so a new design never leaves old pictures behind.
The pages run against the local test server (tools/serve.py). Outside addresses are stubbed: Crossref
lookups get a fixed list of real papers and the structure viewer gets 1HVR from a local file
(tools/data/1HVR.pdb, from the PDB); every other outside request is refused.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tools/screenshots.py --out shots
  python tools/screenshots.py --out shots --only cc-today,ss-viewer-pocket   # just some
  python tools/screenshots.py --out shots --card share.png                   # also the link preview image
"""
import argparse
import asyncio
import json
import os
import re
import sys
from pathlib import Path
from playwright.async_api import async_playwright

# Crossref answers for the lookups in the screenshots: real papers (first four authors only), fields as Crossref returns them
PEOPLE = [("Elena Rossi", "Example University of Technology", 64, 2310, ["Enzyme catalysis", "QM/MM methods"]), ("Elena Rossi", "Example School of Medicine", 118, 5072, ["Cardiology", "Clinical trials"]),
          ("Elena B. Rossi", "Example Institute of Materials", 23, 412, ["Polymer chemistry"])]
CROSSREF = [
    ("10.1038/s41586-020-2149-4", "An engineered PET depolymerase to break down and recycle plastic bottles", "Nature", 2020,
     [("Vincent", "Tournier"), ("Christopher M.", "Topham"), ("Angélique", "Gilles"), ("Baptiste", "David")]),
    ("10.1038/s41586-022-04599-z", "Machine learning-aided engineering of hydrolases for PET depolymerization", "Nature", 2022,
     [("Hongyuan", "Lu"), ("Daniel J.", "Diaz"), ("Natalie J.", "Czarnecki"), ("Congzhi", "Zhu")]),
    ("10.1073/pnas.1718804115", "Characterization and engineering of a plastic-degrading aromatic polyesterase", "Proceedings of the National Academy of Sciences", 2018,
     [("Harry P.", "Austin"), ("Mark D.", "Allen"), ("Bryon S.", "Donohoe"), ("Nicholas A.", "Rorrer")]),
    ("10.1021/acscatal.9b00568", "Rational Protein Engineering of Thermo-Stable PETase from Ideonella sakaiensis for Highly Efficient PET Degradation", "ACS Catalysis", 2019,
     [("Hyeoncheol Francis", "Son"), ("In Jin", "Cho"), ("Seongjoon", "Joo"), ("Hogyun", "Seo")]),
    ("10.1126/science.aad6359", "A bacterium that degrades and assimilates poly(ethylene terephthalate)", "Science", 2016,
     [("Shosuke", "Yoshida"), ("Kazumi", "Hiraga"), ("Toshihiko", "Takehana"), ("Ikuo", "Taniguchi")]),
]

ALL = ["cc-today", "cc-bench", "cc-settings", "cc-apps", "cc-privacy", "cc-capture", "cc-capture-paper", "cc-welcome", "cc-projects", "cc-projects-all", "cc-map", "cc-map-focus", "cc-map-item", "cc-map-time", "cc-map-drag", "cc-map-connect", "cc-github", "cc-github-work", "cc-github-connect", "cc-github-restore", "cc-sync", "cc-import", "ui-apps", "ui-connect",
       "ln-protocol-run", "ln-protocols", "ln-pipelines", "ln-pipeline-run", "ln-photos", "ln-meetings", "ln-ideas", "ln-todo",
       "lh-papers-search", "lh-topics", "lh-topics-paper", "lh-radar", "lh-radar-author", "lh-citations",
       "wb-calculators", "wb-buffer", "wb-eyring", "wb-assay", "wb-inventory", "wb-box", "hpc-tracker", "hpc-tracker-open", "cc-today-groups", "hpc-allocations", "hpc-bench-github", "hpc-scripts", "hpc-bench", "hpc-bench-plan", "ui-hold",
       "ss-viewer-pocket", "ss-viewer-look", "ss-viewer-hold", "ss-qmmm", "ss-qmmm-region", "ss-qmmm-check", "ss-qmmm-files", "ss-watcher",
       "pk-plots-lab", "pk-plots-live", "pk-plots-net", "pk-plots-3d", "pk-plots-code", "pk-schemes", "cc-own", "theme-light-today"]


def crossref_items():
    return [{"DOI": doi, "title": [t], "container-title": [v], "issued": {"date-parts": [[y]]}, "type": "journal-article",
             "author": [{"given": g, "family": f, "sequence": "first" if i == 0 else "additional"} for i, (g, f) in enumerate(au)]}
            for doi, t, v, y, au in CROSSREF]


async def install_routes(ctx, pdb):
    """Answer Crossref searches and the 1HVR download from local data; refuse every other outside address,
    so screenshots never depend on (or leak to) the network."""
    pdb_text = Path(pdb).read_text() if pdb and Path(pdb).exists() else None

    async def handle(route):
        url = route.request.url
        if url.startswith(("http://127.0.0.1", "http://localhost", "data:", "blob:")):
            return await route.continue_()
        if "api.openalex.org/authors?" in url:                # invented people
            return await route.fulfill(status=200, headers={"access-control-allow-origin": "*"}, content_type="application/json", body=json.dumps({"meta": {"count": len(PEOPLE)}, "results": [
                {"id": f"https://openalex.org/A900000001{i}", "display_name": n, "last_known_institutions": [{"display_name": inst}], "works_count": w, "cited_by_count": c, "topics": [{"display_name": x} for x in s]} for i, (n, inst, w, c, s) in enumerate(PEOPLE)]}))
        if "api.crossref.org/works?" in url:
            return await route.fulfill(status=200, content_type="application/json",
                                       body=json.dumps({"status": "ok", "message": {"total-results": 1243, "items": crossref_items()}}))
        if pdb_text and url.lower().startswith("https://files.rcsb.org/download/1hvr.pdb"):
            return await route.fulfill(status=200, content_type="text/plain", body=pdb_text)
        return await route.abort()
    await ctx.route("**/*", handle)


async def frame(page, title):
    for f in page.frames:
        try:
            if await f.evaluate("document.title") == title:
                return f
        except Exception:
            pass
    return None


async def open_1hvr(pg, base):
    await pg.goto(f"{base}/structure-studio.html#viewer"); await pg.wait_for_timeout(1500)
    f = await frame(pg, "Structure viewer")
    await f.click('.mtools [data-sheet="p-open"]'); await pg.wait_for_timeout(300)
    await f.fill("#idIn", "1HVR"); await f.click("#fetchBtn"); await pg.wait_for_timeout(3000)
    return f


def bench_pictures():
    """Two drawn pictures for the photo screenshot: a Coomassie-stained gel and a yellow assay plate."""
    import io
    import random
    from PIL import Image, ImageDraw, ImageFilter
    rnd = random.Random(4)
    gel = Image.new("RGB", (900, 1100), (214, 222, 236)); d = ImageDraw.Draw(gel)
    ladder = [120, 210, 300, 400, 520, 640, 780, 930]
    for y in ladder: d.rounded_rectangle((60, y, 130, y + 14), 6, fill=(70, 86, 160))
    for lane in range(1, 9):
        x = 60 + lane * 95
        for _ in range({1: 16, 2: 14, 3: 6, 4: 3}.get(lane, 1)):
            y = rnd.randint(110, 960); d.rounded_rectangle((x, y, x + 70, y + rnd.randint(8, 16)), 6, fill=(110, 124, 190))
        d.rounded_rectangle((x, 640, x + 70, 640 + (14 if lane < 4 else 34 if lane < 8 else 18)), 8, fill=(48, 62, 146))
    gel = gel.filter(ImageFilter.GaussianBlur(3))
    plate = Image.new("RGB", (1200, 900), (52, 56, 66)); d = ImageDraw.Draw(plate); d.rounded_rectangle((40, 40, 1160, 860), 40, fill=(226, 229, 234))
    for i in range(12):
        for j in range(8):
            v = min(1, i / 9) * (1 if j < 6 else .06); x, y = 92 + i * 86, 92 + j * 92
            d.ellipse((x, y, x + 72, y + 72), fill=(int(246 - 8 * v), int(244 - 30 * v), int(232 - 190 * v)), outline=(178, 183, 192), width=4)
    out = []
    for im in (gel, plate.filter(ImageFilter.GaussianBlur(1.2))):
        b = io.BytesIO(); im.save(b, "JPEG", quality=92); out.append(b.getvalue())
    return out


# a busy month on a cluster, on top of the demo data: replicas, a mutant and the windows of a profile, and some things to do
BUSY = """()=>{const d=JSON.parse(localStorage.getItem('hpctracker.v1')), now=Date.now(), H=36e5; let n=0;
  const add=(name,status,o)=>{n++; const run=status==='running', end=status==='done'||status==='failed'; d.jobs.push({id:'x'+n,added:now-40*H,submitted:now-(30+n)*H,name,status,proj:'Lysozyme folding',hpc:'',cluster:'MyCluster',soft:'GROMACS',type:'Classical MD',jobid:String(4821100+n),seg:null,nodes:1,cores:32,gpus:4,start:status==='queued'?null:now-9*H,wall:48,done:run?180+n*4:status==='failed'?130:end?500:null,target:500,unit:'ns',rate:run?400:null,doneAt:now-H,end:end?now-(2+n)*H:null,path:'',notes:'',updated:now-n*H,...o})};
  for(const m of ['WT','D52N','E35Q']) for(const t of [300,350]) for(const r of [1,2,3]) add('lyso_'+m+'_'+t+'K_r'+r,m==='WT'?(t===350&&r===2?'failed':'done'):m==='D52N'?(r===3?'failed':'running'):r===1?'running':'queued');
  for(let w=0;w<16;w++) add('Deacylation, QM/MM MD window '+w,w<9?'done':w<13?'running':'queued',{proj:'Cutinase QM/MM',soft:'CP2K',type:'QM/MM MD',nodes:2,cores:256,gpus:null,target:25,unit:'ps',done:w<9?25:w<13?8+w:null,rate:w>=9&&w<13?30:null});
  for(const r of [1,2,3,4]) add('lipase_octane_r'+r,r===4?'failed':'running',{proj:'Lipase MD',done:120+40*r,rate:120});
  localStorage.setItem('hpctracker.v1',JSON.stringify(d));
  const L=JSON.parse(localStorage.getItem('researchlog.v1')), day=k=>new Date(now+k*864e5).toISOString().slice(0,10); L.entries.push({id:'mb',kind:'meeting',mtype:'supervision',title:'Lysozyme mutants',people:['Lea'],date:day(-9),proj:'Lysozyme folding',text:'',decisions:'',added:now-9*864e5,updated:now-9*864e5,actions:['Send the RMSD plots to Lea','Check the salt bridge in D52N','Ask for more GPU hours','Write the methods section'].map((text,i)=>({id:'mb'+i,text,owner:'',due:day(-4+i),done:false}))});
  localStorage.setItem('researchlog.v1',JSON.stringify(L))}"""


async def main(a):
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    want = set(a.only.split(",")) if a.only else set(ALL)
    unknown = want - set(ALL)
    if unknown:
        raise SystemExit(f"unknown screenshot(s): {', '.join(sorted(unknown))}; choose from {', '.join(ALL)}")
    seed = json.loads(Path(a.seed).read_text())
    seed["suite.theme"] = json.dumps({"mode": "dark", "palette": a.palette, "v": 2})
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=a.chrome)

        async def ctx_for(extra=None, chosen=True):
            s = dict(seed)
            if extra:
                s.update(extra)
            if not chosen:
                s.pop("suite.apps", None)
            c = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=a.scale, reduced_motion="reduce")
            await install_routes(c, a.pdb)
            await c.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,s[k]);sessionStorage.s=1}}catch(e){}" % json.dumps(s))
            return c, await c.new_page()

        async def shot(pg, name):
            if name not in want:
                return
            await pg.wait_for_timeout(500)
            await pg.evaluate("document.activeElement&&document.activeElement.matches('.fab')&&document.activeElement.blur()")
            await pg.screenshot(path=str(out / f"{name}.png"))
            print("saved", f"{name}.png")

        async def opened(f, key, pg):                        # the first group of a list, open
            await f.evaluate("k=>{const F=Groups.get(k);if(F.groups[0]){F.toggle(F.groups[0].key,true);F.o.render()}}", key); await pg.wait_for_timeout(200)

        def need(*names):
            return any(n in want for n in names)

        # Main
        if need("cc-today", "cc-bench", "cc-settings", "cc-own", "cc-apps", "cc-privacy", "cc-capture", "cc-capture-paper", "cc-projects", "cc-projects-all", "cc-map", "cc-map-focus", "cc-map-item", "cc-map-time", "cc-map-drag", "cc-map-connect", "cc-github", "cc-github-work", "cc-github-connect", "cc-github-restore", "cc-sync", "cc-import", "ui-apps", "ui-connect", "hpc-allocations", "hpc-bench-github"):
            c, pg = await ctx_for()
            await pg.goto(f"{a.base}/hpc-workbench.html#assays")          # the assay app stores its fit
            await pg.wait_for_timeout(1200)
            await pg.goto(f"{a.base}/control-center.html#today"); await pg.wait_for_timeout(1400)
            await shot(pg, "cc-today")
            await pg.click("[data-sec=bench] summary")
            await pg.evaluate("document.querySelector('[data-sec=bench]').scrollIntoView({block:'start'});document.querySelector('#scroller').scrollTop-=70")
            await shot(pg, "cc-bench")
            await pg.click("#setBtn"); await pg.wait_for_timeout(400)
            await pg.click("#stApps"); await pg.wait_for_timeout(500); await shot(pg, "cc-apps"); await pg.click(".lk-apps [data-lx]"); await pg.wait_for_timeout(300)
            await pg.evaluate("document.querySelector('#thPalC').scrollIntoView({block:'start'});document.querySelector('#dlg').scrollTop-=150")
            await shot(pg, "cc-settings")
            await pg.click("#thOwn .ow-use"); await pg.wait_for_timeout(300); await pg.click(".ow-dlg [data-at='1']"); await pg.fill(".ow-dlg [data-hex]", "#FF9F6B"); await pg.click(".ow-dlg [data-at='2']"); await pg.fill(".ow-dlg [data-hex]", "#7C6BFF"); await pg.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(300)
            await shot(pg, "cc-own"); await pg.click(".ow-dlg .lk-r [data-lx]"); await pg.wait_for_timeout(300)
            await pg.evaluate("document.querySelector('#pvOff').closest('label').scrollIntoView({block:'start'})")
            await pg.evaluate("document.querySelector('#dlg').scrollTop-=60")
            await shot(pg, "cc-privacy")
            await pg.evaluate("document.querySelector('#dlg').close()")
            await pg.click("#fab"); await pg.wait_for_timeout(300)
            await pg.click('[data-cap="item"]'); await pg.fill("#vName", "Tris base"); await pg.fill("#vQty", "500"); await pg.fill("#vMin", "100"); await pg.fill("#vLoc", "Cabinet 4")
            await shot(pg, "cc-capture")
            await pg.click('[data-cap="paper"]'); await pg.wait_for_timeout(200)
            await pg.fill("#pQ", "PET hydrolase engineering"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(900)
            await shot(pg, "cc-capture-paper")
            await pg.evaluate("document.querySelector('#dlg').close()")
            await pg.goto(f"{a.base}/control-center.html#projects"); await pg.wait_for_timeout(1400)
            await shot(pg, "cc-projects-all")
            await pg.click("#v-projects .row .linky"); await pg.wait_for_timeout(500)
            await shot(pg, "cc-projects")
            async def rest():                                # until the map has come to rest
                await pg.wait_for_timeout(300)
                for _ in range(150):
                    if not await pg.evaluate("MAP.moving"): return
                    await pg.wait_for_timeout(100)
            await pg.click('[data-key="*map"]'); await rest()
            await shot(pg, "cc-map")
            await pg.evaluate("""()=>MAP.focus(MAP.nodes.filter(n=>n.type==="project").sort((a,b)=>b.deg-a.deg)[1].id)"""); await rest()
            await shot(pg, "cc-map-focus")
            x, y = await pg.evaluate("""()=>{const n=MAP.nodes.find(n=>n.kind==="protocols"&&/plate reader/.test(n.title)&&MAP.links.some(e=>e.a===n&&e.label.startsWith("Used in")));
              const r=document.querySelector(".pm-stage").getBoundingClientRect(),q=MAP.screen(n.id);return [r.x+q[0],r.y+q[1]]}""")
            await pg.mouse.click(x, y); await rest()
            await shot(pg, "cc-map-item")
            await pg.evaluate("MAP.back()"); await pg.evaluate("MAP.selected&&MAP.back()"); await pg.click('[data-pm="time"]'); await rest()
            await pg.evaluate("(()=>{const s=document.querySelector('.pm-track input');s.value=966;s.dispatchEvent(new Event('input',{bubbles:true}))})()"); await rest()
            await shot(pg, "cc-map-time")
            await pg.click('[data-pm="now"]'); await rest()      # an HPC project on its way to a second project, and the question
            spot = "id=>{const r=document.querySelector('.pm-stage').getBoundingClientRect(),q=MAP.screen(id);return [r.x+q[0],r.y+q[1]]}"
            job, to = await pg.evaluate("(()=>{const e=MAP.links.find(e=>e.k==='in'&&e.a.kind==='hpc'&&/cutinase/i.test(e.b.title));return [e.a.id,MAP.nodes.find(n=>/esterase/i.test(n.title)&&n.type==='project').id]})()")
            (x, y), (u, v) = await pg.evaluate(spot, job), await pg.evaluate(spot, to)
            await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 40, y); await pg.mouse.move(u - 6, v + 8); await pg.wait_for_timeout(400)
            await shot(pg, "cc-map-drag")
            await pg.mouse.up(); await pg.wait_for_timeout(500)
            await shot(pg, "cc-map-connect")
            await pg.click(".sheet [data-close]"); await rest()
            if need("cc-github", "cc-github-work", "cc-github-connect", "cc-github-restore", "cc-sync", "hpc-allocations", "hpc-bench-github"):      # with a stand-in for GitHub, see tests/github_stub.py
                import tempfile
                sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tests"))
                from github_stub import KEYS, Hub
                hub, full = Hub(tempfile.mkdtemp()), "sam/SciAscent_Data"

                async def github(route):
                    q = route.request
                    code, head, body = hub.answer(q.method, q.url, await q.all_headers(), q.post_data_buffer)
                    await route.fulfill(status=code, headers=head, body=body)
                await c.route("https://api.github.com/**", github)
                await c.add_init_script("window.SuitesAndroid={setBars(){},toast(){},saveFile(){return ''},copy(){return true}}")          # the texts of the app on a phone
                await pg.goto(f"{a.base}/control-center.html#today"); await pg.goto(f"{a.base}/control-center.html?x#backup"); await pg.wait_for_timeout(1500)
                await pg.evaluate("sweep(true,true)"); await pg.wait_for_timeout(2500)
                await pg.evaluate("openGitHub()"); await pg.wait_for_timeout(500)
                await shot(pg, "cc-github-connect")
                await pg.fill("#ghKey", list(KEYS)[0]); await pg.click("#ghGo"); await pg.wait_for_timeout(4000)
                head = hub.git(full, "rev-parse", "main").decode().strip()
                put = lambda p, t: dict(path=p, mode="100644", content=t)
                tree = hub.tree(full, head, [put("HPC/mycluster.csv", "job_id,name,status,cores,done,target,unit\n4821133,Lysozyme 310 K replica 1,RUNNING,128,310,500,ns\n4821134,Lysozyme 310 K replica 2,PENDING,128,,500,ns\n"),
                                             put("HPC/mycluster-allocations.csv", "name,project,cluster,unit,total,used\nLysozyme folding,Lysozyme folding,MyCluster,CPU-h,400000,181250\nMembranes CPU-h,Membranes,MyCluster,CPU-h,1000000,93560\nMembranes GPU-h,Membranes,MyCluster,GPU-h,20000,18840\n"),
                                             put("HPC/mycluster-benchmarks.csv", (Path(__file__).resolve().parent.parent / "src/repo/HPC/examples/benchmarks.csv").read_text())])
                hub.git(full, "update-ref", "refs/heads/main", hub.commit(full, "jobs", tree, [head]))
                await pg.evaluate("GH.pull(true).then(()=>refresh(false))"); await pg.wait_for_timeout(1500)
                head = hub.git(full, "rev-parse", "main").decode().strip(); dv = json.loads(hub.text(full, "Sync/devices.json")); me = next(iter(dv)); now = dv[me]["at"]
                tree = hub.tree(full, head, [put("Sync/devices.json", json.dumps({me: {**dv[me], "name": "Pixel 9"}, "pc": {"name": "Windows PC (OFFICE)", "kind": "computer", "at": now - 4 * 60000}, "lab": {"name": "Windows PC (LAB)", "kind": "computer", "at": now - 26 * 3600000}}))])
                hub.git(full, "update-ref", "refs/heads/main", hub.commit(full, "devices", tree, [head])); await pg.evaluate("GH.renameDevice('Pixel 9')"); await pg.evaluate("GH.sync(true).then(()=>refresh(false))"); await pg.wait_for_timeout(1500)
                await pg.evaluate("document.querySelector('.toast').classList.remove('show');document.querySelector('#ghCard').scrollIntoView({block:'start'});document.querySelector('#scroller').scrollTop-=90"); await pg.wait_for_timeout(700)
                await shot(pg, "cc-sync")
                await pg.evaluate("document.querySelector('.toast').classList.remove('show');[...document.querySelectorAll('#ghCard h3')].find(h=>/Backups/.test(h.textContent)).scrollIntoView();document.querySelector('#scroller').scrollTop-=90"); await pg.wait_for_timeout(700)
                await shot(pg, "cc-github")
                if need("cc-github-work"):
                    await pg.evaluate("GH.setWork({on:true}),GH.work(true).then(()=>refresh(false))"); await pg.wait_for_timeout(2500)
                    await pg.evaluate("()=>{const L=[...document.querySelectorAll('#ghCard h3')].find(h=>/folders/.test(h.textContent));L.scrollIntoView();document.querySelector('#scroller').scrollTop-=120;document.querySelector('.toast').classList.remove('show')}"); await pg.wait_for_timeout(600)
                    await shot(pg, "cc-github-work")
                await pg.evaluate("openRestore(null,'github')"); await pg.wait_for_selector("#rsDate"); await pg.wait_for_timeout(500)
                await shot(pg, "cc-github-restore")
                jobs, marks = await pg.evaluate("['hpctracker.v1','benchlog.v1'].map(k=>localStorage.getItem(k))"); q = await c.new_page(); await q.goto(f"{a.base}/hpc-workbench.html#jobs"); await q.wait_for_timeout(1300)      # what the script for clusters brings in
                f = await frame(q, "HPC tracker"); await f.evaluate("d=>{localStorage.setItem('hpctracker.v1',d);location.reload()}", jobs); await q.wait_for_timeout(1200); f = await frame(q, "HPC tracker"); await f.click('[data-view="allocs"]'); await q.wait_for_timeout(500)
                await f.evaluate("Groups.get('hpctracker.projects').all(true)"); await q.wait_for_timeout(300)
                await shot(q, "hpc-allocations")
                await q.goto(f"{a.base}/hpc-workbench.html#bench"); await q.wait_for_timeout(1300); f = await frame(q, "Benchmark log"); await f.evaluate("d=>{localStorage.setItem('benchlog.v1',d);location.reload()}", marks); await q.wait_for_timeout(1200)
                f = await frame(q, "Benchmark log"); await f.evaluate("()=>{const F=Groups.get('benchlog.groups');F.pick('atoms');F.all(false);F.toggle(F.groups.find(g=>g.items.some(r=>r.sys==='Lysozyme in water')).key,true);F.o.render();const d=document.querySelector('.card details');if(d)d.open=true}"); await q.wait_for_timeout(500)
                await shot(q, "hpc-bench-github"); await q.close()
                await pg.click(".sheet [data-close]"); await pg.evaluate("GH.disconnect()")
            if need("cc-import"):                             # a screenshot of the first page of a paper, read by the app itself
                q = await c.new_page(); await q.set_viewport_size({"width": 412, "height": 400})
                await q.set_content('<body style="margin:0;padding:22px;background:#fff;color:#1a2233;font:15px sans-serif"><p style="margin:0 0 10px;color:#567">Nature 580, 216-219 (2020)</p><h1 style="font:700 24px/1.25 serif;margin:0 0 10px">An engineered PET depolymerase to break down and recycle plastic bottles</h1><p style="margin:0 0 14px;color:#567">V. Tournier, C. M. Topham, A. Gilles, B. David and others</p><p>Received: 29 July 2019 &nbsp; Accepted: 28 February 2020</p><p>https://doi.org/10.1038/s41586-020-2149-4</p></body>')
                pic = await q.screenshot(); await q.close()
                await pg.goto(f"{a.base}/control-center.html#today"); await pg.wait_for_timeout(1200); await pg.click("#fab"); await pg.wait_for_timeout(300)
                await pg.set_input_files("#picIn", {"name": "page.png", "mimeType": "image/png", "buffer": pic})
                for _ in range(200):
                    if await pg.evaluate("!!IMP&&IMP.state!=='reading'"): break
                    await pg.wait_for_timeout(100)
                await shot(pg, "cc-import")
            await pg.goto(f"{a.base}/lab-notebook.html#log"); await pg.wait_for_timeout(1000)
            await pg.click("nav .hub"); await pg.wait_for_timeout(400)
            await shot(pg, "ui-apps")
            await pg.goto(f"{a.base}/hpc-workbench.html#assays"); await pg.wait_for_timeout(1000)
            f = await frame(pg, "Assays")
            await f.click('[data-act="link"]'); await pg.wait_for_timeout(400)
            await shot(pg, "ui-connect")
            await c.close()
        # first run
        if need("cc-welcome"):
            c, pg = await ctx_for(chosen=False)
            await pg.goto(f"{a.base}/control-center.html"); await pg.wait_for_timeout(1800)
            await shot(pg, "cc-welcome")
            await c.close()
        # lab notebook
        if need("ln-pipelines", "ln-pipeline-run"):
            c, pg = await ctx_for()
            await pg.goto(f"{a.base}/lab-notebook.html#pipelines"); await pg.wait_for_timeout(1200)
            f = await frame(pg, "Pipelines")
            await shot(pg, "ln-pipelines")
            if need("ln-pipeline-run"):
                await f.click("#liveBox button"); await pg.wait_for_timeout(600)
                await shot(pg, "ln-pipeline-run")
            await c.close()
        if need("ln-protocol-run", "ln-protocols", "ln-photos", "ln-meetings", "ln-ideas", "ln-todo"):
            c, pg = await ctx_for()
            await pg.goto(f"{a.base}/lab-notebook.html#protocols"); await pg.wait_for_timeout(1200)
            f = await frame(pg, "Protocols")
            await f.click(".live"); await pg.wait_for_timeout(500)
            await shot(pg, "ln-protocol-run")
            await f.evaluate("document.querySelector('#runDlg').close()")
            await shot(pg, "ln-protocols")
            await pg.goto(f"{a.base}/lab-notebook.html#log"); await pg.wait_for_timeout(1000)
            f = await frame(pg, "Research log")
            if need("ln-photos"):                             # pictures drawn here: a gel and a plate
                gel, plate = bench_pictures()
                await f.click("#fab"); await f.click("#pickEntry"); await f.click('#kinds [data-k="result"]')
                await f.fill("#fText", "Ni-NTA fractions on a 12 % gel: the 28 kDa band is clean from E2 on. The plate confirms activity in the same wells. #gel"); await f.fill("#fProj", "Esterase kinetics")
                await f.set_input_files("#fPhotos input[multiple]", [{"name": "gel.jpg", "mimeType": "image/jpeg", "buffer": gel}, {"name": "plate.jpg", "mimeType": "image/jpeg", "buffer": plate}]); await pg.wait_for_timeout(1500)
                await f.click("#form .btn.primary"); await pg.wait_for_timeout(3200)
                await shot(pg, "ln-photos")
            if f:
                await f.click('#tabs [data-tab="meetings"]')
            await shot(pg, "ln-meetings")
            await pg.goto(f"{a.base}/lab-notebook.html#ideas"); await pg.wait_for_timeout(1000)
            await shot(pg, "ln-ideas")
            await pg.goto(f"{a.base}/lab-notebook.html#deadlines"); await pg.wait_for_timeout(1000)
            await shot(pg, "ln-todo")
            await c.close()
        # literature hub
        if need("lh-papers-search", "lh-topics", "lh-topics-paper", "lh-radar", "lh-radar-author", "lh-citations"):
            c, pg = await ctx_for()
            await pg.goto(f"{a.base}/literature-hub.html#papers"); await pg.wait_for_timeout(1200)
            f = await frame(pg, "Paper library")
            await f.click("#fab"); await pg.wait_for_timeout(300)
            await f.fill("#fLookup", "PET hydrolase engineering"); await f.click("#lookBtn"); await pg.wait_for_timeout(900)
            await shot(pg, "lh-papers-search")
            await f.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
            await pg.goto(f"{a.base}/literature-hub.html#graph"); await pg.wait_for_timeout(3500)
            f = await frame(pg, "Topic map"); await shot(pg, "lh-topics")
            await f.evaluate("__map.focus('p|p4')"); await pg.wait_for_timeout(1200); await shot(pg, "lh-topics-paper")
            await pg.goto(f"{a.base}/literature-hub.html#radar"); await pg.wait_for_timeout(1400)
            f = await frame(pg, "Literature radar"); await opened(f, "litradar.view", pg)
            await shot(pg, "lh-radar")
            await f.click("#addBtn"); await f.click("[data-newtopic=author]"); await f.fill("#newTopic", "Elena Rossi"); await f.click("#addTopic"); await pg.wait_for_timeout(400)
            await shot(pg, "lh-radar-author")
            await pg.goto(f"{a.base}/literature-hub.html#citations"); await pg.wait_for_timeout(1400)
            await shot(pg, "lh-citations")
            await c.close()
        # workbench
        if need("wb-calculators", "wb-buffer", "wb-eyring", "wb-assay", "wb-inventory", "wb-box", "hpc-tracker", "hpc-tracker-open", "cc-today-groups", "hpc-scripts", "hpc-bench", "hpc-bench-plan", "ui-hold"):
            c, pg = await ctx_for()
            await pg.goto(f"{a.base}/hpc-workbench.html#calc"); await pg.wait_for_timeout(1000)
            await shot(pg, "wb-calculators")
            f = await frame(pg, "Calculators")
            await f.evaluate("window.__calc.open('buffer')"); await pg.wait_for_timeout(300)
            await shot(pg, "wb-buffer")
            await f.evaluate("document.querySelector('#dlg').close();window.__calc.open('eyring')"); await pg.wait_for_timeout(300)
            await shot(pg, "wb-eyring")
            await pg.goto(f"{a.base}/hpc-workbench.html#assays"); await pg.wait_for_timeout(1000)
            f = await frame(pg, "Assays")
            await f.click(".acard"); await pg.wait_for_timeout(500)
            await shot(pg, "wb-assay")
            await pg.goto(f"{a.base}/hpc-workbench.html#inventory"); await pg.wait_for_timeout(1000)
            f = await frame(pg, "Inventory"); await opened(f, "inventory.view", pg)
            await shot(pg, "wb-inventory")
            await f.click('#tabs [data-tab="boxes"]'); await f.click("[data-box]"); await pg.wait_for_timeout(200)
            await f.click('[data-cell="A1"]')
            await shot(pg, "wb-box")
            await f.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
            await pg.goto(f"{a.base}/hpc-workbench.html#jobs"); await pg.wait_for_timeout(1000)
            await pg.evaluate(BUSY); await pg.goto("about:blank"); await pg.goto(f"{a.base}/hpc-workbench.html#jobs"); await pg.wait_for_timeout(1200)
            f = await frame(pg, "HPC tracker"); await f.click('.chip[data-f="all"]'); await pg.wait_for_timeout(400)
            await shot(pg, "hpc-tracker")
            await f.evaluate("()=>{const F=Groups.get('hpctracker.groups');F.toggle(F.groups.find(g=>/lyso/.test(g.key)).key,true);F.o.render()}"); await pg.wait_for_timeout(300)
            await shot(pg, "hpc-tracker-open")
            if need("ui-hold"):
                q = f.locator("article:visible").first; await q.scroll_into_view_if_needed(); box = await q.bounding_box(); await q.click(button="right", position={"x": 160, "y": min(40, box["height"] / 2)}); await pg.wait_for_timeout(500)
                await shot(pg, "ui-hold"); await pg.keyboard.press("Escape")
            if need("cc-today-groups"):
                q = await c.new_page(); await q.goto(f"{a.base}/control-center.html#today"); await q.wait_for_timeout(1200); await q.evaluate(BUSY); await q.evaluate("refresh(false)"); await q.wait_for_timeout(900)
                await shot(q, "cc-today-groups"); await q.close()
            await pg.goto(f"{a.base}/hpc-workbench.html#scripts"); await pg.wait_for_timeout(1000)
            await shot(pg, "hpc-scripts")
            await pg.goto(f"{a.base}/hpc-workbench.html#bench"); await pg.wait_for_timeout(1400)
            f = await frame(pg, "Benchmark log"); sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tests")); from big_data import machines      # many sizes on three partitions
            await f.evaluate("d=>{localStorage.setItem('benchlog.v1',d);location.reload()}", machines()["benchlog.v1"]); await pg.wait_for_timeout(1300); f = await frame(pg, "Benchmark log")
            await f.evaluate("()=>{for(const t of ['Cluster A, normal','GROMACS','24,000']) [...document.querySelectorAll('.ghd')].find(h=>h.offsetParent&&h.innerText.startsWith(t)&&h.getAttribute('aria-expanded')==='false').click()}"); await pg.wait_for_timeout(400)
            await shot(pg, "hpc-bench")
            await f.click("#planGo"); await f.select_option("#pWhere", label="Cluster A, normal"); await f.select_option("#pSoft", label="GROMACS 2024.3"); await f.fill("#pAtoms", "90000"); await f.fill("#pNs", "500"); await f.click("[data-pick=balance]"); await f.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(500)
            await shot(pg, "hpc-bench-plan")
            await c.close()
        # structure studio
        if need("ss-viewer-pocket", "ss-viewer-look", "ss-viewer-hold", "ss-qmmm", "ss-qmmm-region", "ss-qmmm-check", "ss-qmmm-files", "ss-watcher"):
            c, pg = await ctx_for()
            if need("ss-viewer-pocket", "ss-viewer-hold", "ss-viewer-look"):
                f = await open_1hvr(pg, a.base)
                await f.click('[data-sheet="p-look"]'); await f.click('[data-p="pocket"]'); await pg.wait_for_timeout(500)
                await f.evaluate("()=>{const c=document.querySelector('#toast');c&&c.classList.remove('show')}")
                await shot(pg, "ss-viewer-look")
                await f.click("#p-look [data-shut]"); await pg.wait_for_timeout(900)
                await f.evaluate("()=>{const v=__stage.viewer;v.rotate(28,'y');v.rotate(-14,'x');v.render();__viewer.pick('A:25 B:25')}"); await pg.wait_for_timeout(500)
                await f.evaluate("()=>{__viewer.act('label');__viewer.act('clear');__viewer.pick('ligand')}"); await pg.wait_for_timeout(900)
                await shot(pg, "ss-viewer-pocket")
                await f.evaluate("()=>{const M=__viewer.M,i=M.atoms.findIndex(a=>a.chain==='A'&&a.resi===25&&a.atom==='CG');const p=__stage.viewer.modelToScreen([M.atoms[i]])[0];__viewer.hold(i,p.x,p.y,false)}"); await pg.wait_for_timeout(400)
                await shot(pg, "ss-viewer-hold")
            if need("ss-qmmm", "ss-qmmm-region", "ss-qmmm-check", "ss-qmmm-files"):
                await pg.goto("about:blank"); f = await open_1hvr(pg, a.base)
                await f.evaluate("__viewer.pick('ligand or A:25 or B:25')"); await pg.wait_for_timeout(500); await f.click('#bar [data-a="qmmm"]'); await pg.wait_for_timeout(3000)
                q = await frame(pg, "QM/MM"); await q.evaluate("()=>{const v=__stage.viewer;v.rotate(28,'y');v.rotate(-14,'x');v.render();document.querySelector('#toast').classList.remove('show')}")
                await q.evaluate("()=>{const r=__qm.S.residues.find(r=>r.chain==='A'&&r.resi===50);__qm.act('back',r.id);__qm.act('parts',r.id);__qm.act('tidy',r.id)}"); await pg.wait_for_timeout(700); await q.evaluate("document.querySelector('#toast').classList.remove('show')"); await pg.wait_for_timeout(300)
                await shot(pg, "ss-qmmm")
                await q.click('.mt[data-sheet="p-region"]'); await pg.wait_for_timeout(500); await shot(pg, "ss-qmmm-region")
                await q.evaluate("()=>{const r=__qm.S.residues.find(r=>r.chain==='A'&&r.resi===50);__qm.act('parts',r.id);__qm.act('full',r.id)}"); await q.click('[data-sheet="p-check"]'); await pg.wait_for_timeout(700)
                await shot(pg, "ss-qmmm-check")
                await q.click('[data-sheet="p-export"]'); await pg.wait_for_timeout(500); await q.evaluate("document.querySelector('#p-export').scrollTop=260"); await pg.wait_for_timeout(200)
                await shot(pg, "ss-qmmm-files")
            await pg.goto(f"{a.base}/structure-studio.html#watch"); await pg.wait_for_timeout(1400)
            await shot(pg, "ss-watcher")
            await c.close()
        # paper kit
        if need("pk-plots-lab", "pk-plots-live", "pk-plots-net", "pk-plots-3d", "pk-plots-code", "pk-schemes"):
            c, pg = await ctx_for()
            await pg.goto(f"{a.base}/paper-kit.html#plots"); await pg.wait_for_timeout(1000)
            f = await frame(pg, "Python plot guide")
            if f:
                await f.click('#chips [data-cat="lab"]')
            await shot(pg, "pk-plots-lab")
            await f.click('[data-id="mm_fit"]'); await pg.wait_for_timeout(400); await f.evaluate("document.activeElement.blur()")
            await shot(pg, "pk-plots-live"); await f.click("#tabCode"); await pg.wait_for_timeout(200)
            await shot(pg, "pk-plots-code"); await f.click("#codeClose"); await f.click('#chips [data-cat="all"]')
            for i, n in (("network", "pk-plots-net"), ("scatter3d", "pk-plots-3d")):
                await f.locator(f'[data-id="{i}"]').click(); await pg.wait_for_timeout(900); await f.evaluate("document.activeElement.blur()"); await shot(pg, n); await f.click("#codeClose"); await pg.wait_for_timeout(200)
            await pg.goto(f"{a.base}/paper-kit.html#schemes"); await pg.wait_for_timeout(1400)
            f = await frame(pg, "Mechanism scheme editor")
            await shot(pg, "pk-schemes")
            await c.close()
        # light mode
        if need("theme-light-today"):
            c, pg = await ctx_for({"suite.theme": json.dumps({"mode": "light", "palette": "rhodamine", "v": 2})})
            await pg.goto(f"{a.base}/control-center.html#today"); await pg.wait_for_timeout(1400)
            await shot(pg, "theme-light-today")
            await c.close()
        await b.close()
    if a.card:
        await make_card(out, Path(a.card), a.chrome)


async def make_card(shots, path, chrome=None, names=("ss-viewer-pocket", "cc-today", "pk-schemes")):
    """Link preview image (1400 x 960): the logo over three phones, in front of the app's landscape."""
    from base64 import b64encode
    from playwright.async_api import async_playwright
    root = Path(__file__).resolve().parents[1]
    uri = lambda f, mime: f"data:{mime};base64," + b64encode(Path(f).read_bytes()).decode()
    theme = (root / "src" / "suite-theme.js").read_text(encoding="utf-8")
    route = json.loads((root / "src" / "lib" / "logo.json").read_text(encoding="utf-8"))["landRoute"]
    ridges = re.findall(r'"(M0 \d+L[^"]+Z)"', theme)
    tones = [("#241038", "#0A0716"), ("#141C46", "#080B1C"), ("#0B2C3A", "#070D18"), ("#101736", "#070A14")]
    defs = "".join(f'<linearGradient id="r{i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{a}"/><stop offset=".8" stop-color="{b}"/></linearGradient>' for i, (a, b) in enumerate(tones))
    land = f'<svg viewBox="0 0 960 420" preserveAspectRatio="none" style="position:absolute;left:0;bottom:0;width:1400px;height:660px"><defs>{defs}</defs>' + "".join(f'<path d="{d}" fill="url(#r{i})"/>' + (f'<path d="{route}" fill="#33408F"/>' if i == 1 else "") for i, d in enumerate(ridges)) + "</svg>"
    phone = lambda n, x, y, rot, h: (f'<div style="position:absolute;left:{x}px;top:{y}px;transform:translateX(-50%) rotate({rot}deg);padding:12px;border-radius:58px;background:#161822;'
                                     f'border:2px solid #3C4052;box-shadow:0 30px 70px rgba(0,0,0,.75)"><img src="{uri(shots / (n + ".png"), "image/png")}" style="display:block;height:{h}px;border-radius:46px"></div>')
    html = ('<body style="margin:0;background:#000000"><div style="position:relative;width:1400px;height:960px;overflow:hidden">' + land
            + f'<img src="{uri(root / "brand" / "sciascent-logo.svg", "image/svg+xml")}" style="position:absolute;left:50%;top:52px;height:126px;transform:translateX(-50%)">'
            + phone(names[0], 330, 300, -9, 760) + phone(names[2], 1070, 300, 9, 760) + phone(names[1], 700, 232, 0, 840) + "</div></body>")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=chrome or None)
        pg = await b.new_page(viewport={"width": 1400, "height": 960})
        await pg.set_content(html); await pg.wait_for_timeout(400)
        await pg.screenshot(path=str(path))
        await b.close()
    print("saved", path)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="shots", help="folder for the PNG files (default shots)")
    ap.add_argument("--base", default="http://127.0.0.1:8765", help="address of the test server")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py")
    ap.add_argument("--pdb", default=str(Path(__file__).with_name("data") / "1HVR.pdb"), help="local copy of PDB entry 1HVR")
    ap.add_argument("--palette", default="orchid", help="colour scheme of the dark screenshots (default orchid)")
    ap.add_argument("--scale", type=float, default=2, help="device pixels per CSS pixel (default 2)")
    ap.add_argument("--only", help="comma-separated names to make, e.g. cc-today,ss-qmmm (default all)")
    ap.add_argument("--card", help="also write the link preview image here (needs the three phones it shows)")
    ap.add_argument("--chrome", default=os.environ.get("CHROME"), help="Chrome or Chromium to drive (default: the one Playwright installed)")
    asyncio.run(main(ap.parse_args()))
