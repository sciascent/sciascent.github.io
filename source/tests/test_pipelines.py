"""Pipelines: what a pasted script becomes, what a run follows, and what reaches the tracker and the log.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_pipelines.py
"""
import asyncio
import json
import os
import sys
from pathlib import Path
from playwright.async_api import async_playwright
from unfold import unfold

BASE = os.environ.get("BASE", "http://127.0.0.1:8765")
SEED = json.load(open(Path(__file__).resolve().parents[1] / "out" / "seed.json"))
SEED["suite.apps"] = '{"off":{},"at":1}'
FAIL = []


def ok(what, good, more=""):
    print("ok  " if good else "FAIL", what, "" if good else str(more)[:500])
    good or FAIL.append(what)


SCRIPT = """#!/bin/bash
#SBATCH --time=24:00:00
set -e
module load gromacs/2024

# 1. Topology and box
gmx pdb2gmx -f {system}.pdb -o conf.gro \\
  -water tip3p
gmx editconf -f conf.gro -o box.gro

# Minimise
gmx grompp -f em.mdp -c box.gro -o em.tpr
srun gmx_mpi mdrun -deffnm em

# Production, 24 h
gmx mdrun -deffnm md_{system}
"""


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True)
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));sessionStorage.s=1}}catch(e){}" % json.dumps(SEED))
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:300]))

        async def app(where="#pipelines", wait=1400):
            await pg.goto("about:blank"); await pg.goto(f"{BASE}/lab-notebook.html{where}"); await pg.wait_for_timeout(wait)
            return await (await pg.query_selector("iframe.on")).content_frame()

        f = await app()

        # ---------------- the helper: times, stages from text, variables, what is written out
        r = await f.evaluate("""script => {const P=window.__pipes, s=P.fromText(script,()=>Math.random().toString(36).slice(2));
          const list=P.fromText("Build the system, AmberTools, 1 h\\n2) Minimise and heat, GROMACS\\n- Production, 3 x 500 ns, GROMACS, 48 h\\nAnalysis: RMSD and contacts; MDAnalysis").stages;
          const p=P.pipe({title:"T",kind:"md",stages:s.stages,env:s.env});
          return {h:["24 h","1-12:00:00","36:30","30 min","2 days","1.5h","x"].map(P.hours), lab:[0.5,24,36.5,120].map(P.label),
            script:s.stages.map(x=>[x.text,x.prog,x.time,x.cmd.split("\\n").length]), env:s.env,
            list:list.map(x=>[x.text,x.prog,x.time]), vars:P.vars(p), asks:P.asks(p),
            fill:P.fill("gmx mdrun -deffnm md_{system} in {dir} keeps ${HOME}",{name:"lysozyme",dir:"/scratch",vars:{}}),
            md:P.md(p).split("\\n").filter(l=>/^\\d+\\./.test(l)), sh:P.sh(p).split("\\n")[0]}}""", SCRIPT)
        ok("times are read as hours", r["h"] == [24, 36, 36.5, 0.5, 48, 1.5, 0], r["h"])
        ok("and written back the short way", r["lab"] == ["30 min", "24 h", "36 h 30 min", "5 d"], r["lab"])
        ok("a submission script becomes three stages, named by its comments", [x[0] for x in r["script"]] == ["Topology and box", "Minimise", "Production, 24 h"], r["script"])
        ok("  each with its program, and its commands kept together", [x[1] for x in r["script"]] == ["GROMACS"] * 3 and [x[3] for x in r["script"]] == [3, 2, 1], r["script"])
        ok("  a time in the comment becomes the stage's time", [x[2] for x in r["script"]] == [0, 0, 24], r["script"])
        ok("  module lines go to the environment, not into a stage", r["env"] == "module load gromacs/2024", r["env"])
        ok("a plain list becomes stages, with program and time picked out",
           r["list"] == [["Build the system", "AmberTools", 1], ["Minimise and heat", "GROMACS", 0], ["Production, 3 x 500 ns", "GROMACS", 48], ["Analysis: RMSD and contacts", "MDAnalysis", 0]], r["list"])
        ok("{system} is a variable, and the run fills it in", r["vars"] == ["system"] and r["asks"] == [] and "md_lysozyme" in r["fill"] and "/scratch" in r["fill"], [r["vars"], r["fill"]])
        ok("  the shell's own ${HOME} is left alone", "${HOME}" in r["fill"], r["fill"])
        ok("it writes out as Markdown and as a script", len(r["md"]) == 3 and r["sh"] == "#!/bin/bash", [r["md"], r["sh"]])

        # ---------------- the seeded pipelines, and what the cards say
        txt = await f.inner_text("#list")
        ok("the seeded pipelines are listed", "Enzyme-substrate MD" in txt and "QM/MM free energy" in txt, txt[:200])
        ok("a card says its kind, how many stages and how long", "Classical MD" in txt and "4 stages" in txt and "57 h" in txt, txt[:300])

        # ---------------- a new pipeline from a pasted script
        await f.click("#fab"); await pg.wait_for_timeout(200)
        await f.fill("#eTitle", "Docking and rescoring")
        await f.select_option("#eKind", "dock")
        await f.fill("#eProj", "PET models")
        await f.click("#pasteStages"); await pg.wait_for_timeout(150)
        await f.fill("#pasteText", SCRIPT)
        await f.click("#pasteGo"); await pg.wait_for_timeout(250)
        n = await f.locator("#eStages .srow").count()
        env = await f.input_value("#eEnv")
        ok("pasting a script into the editor fills the stages and the environment", n == 3 and env == "module load gromacs/2024", [n, env])
        ok("the first stage has no 'move up', the last no 'move down'",
           await f.locator('#eStages .srow:first-child [data-up]').count() == 0 and await f.locator('#eStages .srow:last-child [data-down]').count() == 0)
        await f.click("#edForm [type=submit]"); await pg.wait_for_timeout(300)
        saved = await pg.evaluate("JSON.parse(localStorage.getItem('pipelines.v1')).pipelines.find(p=>p.title==='Docking and rescoring')")
        ok("it is saved with its kind, project and stages", saved and saved["kind"] == "dock" and saved["proj"] == "PET models" and len(saved["stages"]) == 3, saved and saved["kind"])

        # ---------------- a run of it: the variable is asked for, and the command comes out filled in
        await f.click('#list article:has-text("Docking and rescoring") [data-act="run"]'); await pg.wait_for_timeout(250)
        ok("the run asks for the name of the system", await f.locator("#newDlg[open] #nName").count() == 1)
        await f.fill("#nName", "PET 10-mer"); await f.fill("#nDir", "/scratch/pet")
        await f.click("#newForm [type=submit]"); await pg.wait_for_timeout(400)
        shown = await f.inner_text("#runBody")
        ok("the run opens with its stages and the folder", "PET 10-mer" in shown and "/scratch/pet" in shown and await f.locator(".pstage").count() == 3, shown[:160])
        ok("the commands show the name of this system", "md_PET 10-mer" in shown, [l for l in shown.split("\n") if "md_" in l])

        # a stage goes to the HPC tracker and then follows that calculation
        await f.click('.pstage:nth-child(3) [data-track]'); await pg.wait_for_timeout(400)
        job = await pg.evaluate("JSON.parse(localStorage.getItem('hpctracker.v1')).jobs.find(j=>/PET 10-mer/.test(j.name))")
        ok("the stage becomes a queued calculation in the tracker", job and job["status"] == "queued" and job["proj"] == "PET models" and job["soft"] == "GROMACS" and job["wall"] == 24, job and [job["status"], job["soft"], job["wall"]])
        ok("  and the stage says so", "In the tracker" in await f.inner_text(".pstage:nth-child(3)"))
        await pg.evaluate("""id=>{const d=JSON.parse(localStorage.getItem("hpctracker.v1"));const j=d.jobs.find(x=>x.id===id);j.status="running";j.updated=Date.now()+1000;localStorage.setItem("hpctracker.v1",JSON.stringify(d))}""", job["id"])
        await f.evaluate("document.querySelector('#runDlg').close()"); await pg.wait_for_timeout(200)
        await f.click('#liveBox button:has-text("PET 10-mer")'); await pg.wait_for_timeout(400)
        ok("when the calculation starts, the stage is running too", "Running" in await f.inner_text(".pstage:nth-child(3)"), await f.inner_text(".pstage:nth-child(3)"))

        # marking the stages by hand, and finishing
        for i in (1, 2):
            await f.click(f'.pstage:nth-child({i}) [data-state]'); await pg.wait_for_timeout(200)
            await f.evaluate("""()=>{const L=[...document.querySelectorAll('.lk-menu [data-i]')];L.find(b=>/^Done/.test(b.textContent)).click()}""")
            await pg.wait_for_timeout(250)
        bar = await f.evaluate("document.querySelector('.prog>div').style.width")
        ok("two stages done move the bar", bar.startswith("66"), bar)
        await f.click('[data-x="finish"]'); await pg.wait_for_timeout(200)
        await f.click("#finForm [type=submit]"); await pg.wait_for_timeout(400)
        log = await pg.evaluate("JSON.parse(localStorage.getItem('researchlog.v1')).entries.map(e=>e.text).filter(t=>/PET 10-mer/.test(t))")
        ok("finishing writes a line in the research log", len(log) == 1 and "2 of 3 stages" in log[0], log)

        # ---------------- what the seeded runs show: one following a failed calculation, one done
        f = await app()
        live = await f.inner_text("#liveBox")
        ok("a run whose calculation failed says so", "Failed" in live or "Stopped" in live, live.replace("\n", " | ")[:200])
        await f.click('#tabs [data-tab="runs"]'); await pg.wait_for_timeout(300); await unfold(f)
        runs = await f.inner_text("#runs")
        ok("the finished run keeps its outcome", "Laccase apo" in runs and "Worked" in runs, runs.replace("\n", " | ")[:200])

        ok("errors", not errs, errs)
        await b.close()
    print("\n%d checks failed" % len(FAIL) if FAIL else "\nall good")
    sys.exit(1 if FAIL else 0)

asyncio.run(main())
