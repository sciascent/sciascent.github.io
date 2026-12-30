"""Best settings: speeds are compared only within one partition, one program and one size, and for a system of any size the app
says how many nodes, ranks and threads to use. With benchmarks whose answers are known (machines() in big_data.py).

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_settings.py
"""
import asyncio
import json
import os
import re
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE / "tests"))
from big_data import machines, speed  # noqa: E402
from unfold import unfold  # noqa: E402

BASE, FAIL = os.environ.get("BASE", "http://127.0.0.1:8765"), []
SEED = json.loads((HERE / "out/seed.json").read_text())


def check(ok, what, more=""):
    print("ok  " if ok else "FAIL", what, "" if ok else str(more)[:700]); ok or FAIL.append(what)


async def main():
    data = machines(); runs = json.loads(data["benchlog.v1"])["runs"]
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)

        async def phone(seed):
            c = await b.new_context(viewport={"width": 412, "height": 915}, reduced_motion="reduce", has_touch=True, is_mobile=True, permissions=["clipboard-read", "clipboard-write"])
            await c.add_init_script("try{if(window.top===window&&!localStorage.t0){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.t0=1}}catch(e){}" % json.dumps(seed))
            await c.route("**/*", lambda r: r.continue_() if r.request.url.startswith(("http://127", "data:", "blob:")) else r.abort())
            p = await c.new_page(); p.errs = []; p.on("pageerror", lambda e: p.errs.append(str(e)[:300])); return p

        async def app(p, where="hpc-workbench.html#bench"):
            await p.goto("about:blank"); await p.goto(f"{BASE}/{where}"); await p.wait_for_timeout(1200); return next(x for x in p.frames[::-1] if x != p.main_frame)

        async def scripts(p):
            for x in p.frames:
                if x != p.main_frame and await x.evaluate("!!document.querySelector('#js-out')"): return x

        async def heads(f):
            return await f.evaluate("[...document.querySelectorAll('.ghd')].filter(x=>x.offsetParent).map(h=>h.innerText.trim().split('\\n'))")

        async def tap(f, name):
            await f.evaluate("n=>[...document.querySelectorAll('.ghd')].find(x=>x.offsetParent&&x.innerText.startsWith(n)).click()", name); await f.page.wait_for_timeout(80)

        async def ask(f, **k):
            await f.evaluate("""k=>{const d=document.querySelector('#plan');if(!d.open)document.querySelector('#planGo').click();for(const [i,v] of Object.entries(k)){const e=document.querySelector('#p'+i);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}}""", k); await f.page.wait_for_timeout(60)
            return await f.inner_text("#pOut")

        # ---------------------------------------------------------------- the list
        p = await phone(data); f = await app(p); H = await heads(f)
        check([h[0] for h in H] == ["Cluster A, dev", "Cluster A, normal", "Cluster B, gpu"] and [int(h[-1]) for h in H] == [6, len(runs) - 15, 9], "a line for each partition of each cluster", H)
        check("AMBER 24, GROMACS 2024.3" in H[1][1] and "best" not in H[1][1] and "best 37.4 ns/day at 2 fs" in H[0][1] and "12 × 4 each" in H[0][1], "a best speed only where the runs can be compared", H)
        await tap(f, "Cluster A, normal"); await tap(f, "GROMACS"); await tap(f, "95,000 atoms"); H = await heads(f); i = [h[0] for h in H].index("95,000 atoms"); L = H[i + 1:i + 6]
        want = {n: speed(95000, n, 4e6) for n in (1, 2, 4, 8, 16)}
        check([h[0] for h in L] == ["1 node", "2 nodes", "4 nodes", "8 nodes", "16 nodes"] and all(abs(float(re.search(r"([\d.]+) ns/day", h[1]).group(1)) / want[n] - 1) < .01 for n, h in zip(want, L)), "partition, program and size open into a line for each number of nodes, with its best speed", [L, want])
        check("Fastest" in L[2][1] and "Cheapest" in L[0][1] and "48 × 1" in L[2][1] and "best 1" in H[i][1] and "4 nodes, 48 × 1 each" in H[i][1], "which say what is fastest and cheapest", [H[i], L])
        bad = await f.evaluate("""()=>{const R=JSON.parse(localStorage['benchlog.v1']).runs,key=r=>[r.cluster,r.part,r.soft,r.atoms].join('|'),out=[],by={};R.forEach(r=>(by[key(r)]=by[key(r)]||[]).push(r));
          const v=r=>r.perf/r.dt; return Object.keys(by).length}""")
        for way in ("where", "soft", "atoms", "system", "names", "proj", "none"):
            await f.evaluate("w=>Groups.get('benchlog.groups').pick(w)", way); await unfold(f)
            for _ in range(60):
                if not await f.evaluate("(()=>{const b=[...document.querySelectorAll('[data-gmore]')].find(x=>x.offsetParent);b&&b.click();return !!b})()"): break
            got = await f.evaluate("[...document.querySelectorAll('article')].filter(a=>a.offsetParent).map(a=>[a.dataset.id,(a.querySelector('.badge')||{}).innerText||'',a.closest('.fdb')?1:0])")
            cell = {}; [cell.setdefault((r["cluster"], r["part"], r["soft"], r["atoms"]), []).append(r) for r in runs]
            fast = {max(L, key=lambda r: r["perf"] / r["dt"])["id"] for L in cell.values() if len(L) > 1}
            tagged = {i for i, t, _ in got if t == "Fastest"}; same = tagged - fast
            tie = {r["id"] for L in cell.values() for r in L if abs(r["perf"] / r["dt"] - max(x["perf"] / x["dt"] for x in L)) < 1e-9}
            check({g[0] for g in got} == {r["id"] for r in runs} and len(got) == len(runs) and same <= tie and len(tagged) == len(fast), f"grouped by {way}: all of them, and the fastest is always that of its partition, program and size", [len(got), len(tagged), len(fast), list(same)[:4]])
        await f.evaluate("Groups.get('benchlog.groups').pick('atoms')"); await f.evaluate("Groups.get('benchlog.groups').all(false)"); await tap(f, "50,000 to 100,000 atoms"); await f.evaluate("()=>{for(let i=0;i<99;i++){const h=document.querySelector('.fdb .ghd[aria-expanded=true]');if(!h)break;h.click()}}"); await tap(f, "95,000 atoms"); H = await heads(f); i = [h[0] for h in H].index("95,000 atoms")
        check(bad == 33 and [h[0] for h in H[i + 1:] if h[0].startswith("Cluster")] == ["Cluster A, dev", "Cluster A, normal", "Cluster B, gpu"] and "best" not in H[i][1], "one size opens into the partitions it ran on", [bad, H[i:i + 4]])

        # ---------------------------------------------------------------- best settings, against the answers
        f = await app(p); t = await ask(f, Atoms="", Ns=""); check("20k to 2.29M atoms" in t, "without a size it says which it knows", t)
        t = await ask(f, Atoms="95000"); check([x for x in ("Cluster B, gpu, GROMACS", "Cluster A, normal, GROMACS", "Cluster A, dev, GROMACS", "Cluster A, normal, AMBER") if x in t] and t.index("Cluster B") < t.index("Cluster A, normal, GROMACS") < t.index("Cluster A, dev") < t.index("Cluster A, normal, AMBER"), "everywhere: a line for each partition and program", t)
        await f.evaluate("[...document.querySelectorAll('[data-ctx]')].find(b=>/normal, GROMACS/.test(b.innerText)).click()"); await p.wait_for_timeout(60); t = await f.inner_text("#pOut"); check(await f.input_value("#pWhere") == "cluster a, normal" and "Measured with 95,000 atoms" in t and "4 nodes" in t.split("Job script")[0] and "48 ranks × 1 thread per node, 192 ranks in all" in t and "~" not in t.split("Job script")[0], "a tap on one: its settings", t)
        worst, wrong = 0, []
        for a in (21000, 33000, 52000, 77777, 150000, 333000, 900000, 2000000):
            t = await ask(f, Atoms=str(a)); rows = await f.evaluate("[...document.querySelectorAll('.opts [data-pick]')].map(b=>[b.dataset.pick,b.innerText.split('\\n').map(x=>x.trim()).filter(Boolean)])"); real = {n: speed(a, n, 4e6) for n in (1, 2, 4, 8, 16)}
            for k, x in rows: worst = max(worst, abs(float(next(y for y in x if re.fullmatch(r"~?[\d.,]+", y)).lstrip("~").replace(",", "")) / real[int(k[2:])] - 1))
            pick = {}
            for k in ("fastest", "balance", "cheapest"):
                await f.evaluate("k=>{const b=document.querySelector(`.segs [data-pick=${k}]`);b&&b.click()}", k); pick[k] = int((await f.inner_text(".ans .h b")).split()[0])
            eff = {n: real[n] / n / max(real[m] / m for m in real) for n in real}; best = max(real, key=real.get); bal = max((n for n in real if eff[n] >= .7), key=real.get)
            if real[pick["fastest"]] < .97 * real[best] or pick["cheapest"] != 1 or eff[pick["balance"]] < .67 or real[pick["balance"]] < .95 * real[bal]: wrong.append([a, pick, best, bal])
        check(worst < .05 and not wrong, f"eight sizes in between: speeds within {worst * 100:.1f} % of the true ones, and the right number of nodes", wrong)
        t = await ask(f, Atoms="4000000"); check("Rough" in t, "far from every run it says so", t); t = await ask(f, Atoms="9000000"); check("No benchmark here of a system between" in t, "and farther it says nothing", t); t = await ask(f, Atoms="3"); check("No benchmark" in t, "nor for three atoms", t)
        t = await ask(f, Atoms="95000", Where="cluster a, dev", Ns="100"); D = await f.evaluate("[...document.querySelectorAll('#pDt option')].map(o=>o.value)"); v2 = float((await f.inner_text(".ans .h b >> nth=1")).split()[0]); vers = await f.evaluate("[...document.querySelectorAll('#pSoft option')].map(o=>o.innerText)")
        t4 = await ask(f, Dt="4"); v4 = float((await f.inner_text(".ans .h b >> nth=1")).split()[0]); check(D == ["2", "4"] and abs(v4 / v2 - 2) < .02 and "12 ranks × 4 threads" in t and "100 ns in" in t and vers == ["GROMACS", "GROMACS 2024.3", "GROMACS 2023.1"], "the timestep is taken into account, and the version can be chosen", [D, v2, v4, vers, t])
        t = await ask(f, Soft="gromacs\t2023.1"); check("2 nodes" in t and abs(float((await f.inner_text(".ans .h b >> nth=1")).split()[0]) - speed(95000, 2, 2e6) * 1.8) < .1, "of one version only its runs count", t)
        # copied, and into a job script
        t = await ask(f, Where="cluster b, gpu", Atoms="95000", Ns="1000"); await f.evaluate("document.querySelector('[data-do=copy]').click()"); await p.wait_for_timeout(150); clip = await p.evaluate("navigator.clipboard.readText()"); check("4 GPUs" in t and all(x in clip for x in ("--partition=gpu", "--nodes=1", "--ntasks-per-node=4", "--cpus-per-task=8", "--gres=gpu:4", "-npme 1")), "copied as Slurm lines", clip)
        await f.evaluate("document.querySelector('[data-do=script]').click()"); await p.wait_for_timeout(1500); s = await scripts(p); t = await s.inner_text("#js-out")
        check(all(x in t for x in ("--partition=gpu", "--nodes=1", "--ntasks-per-node=4", "--cpus-per-task=8", "--gres=gpu:4", "module load gromacs", "-update gpu", "-pme gpu")) and t.count("-npme ") == 1 and t.count("-pme gpu") == 1 and t.count("-nb gpu") == 1, "and as a job script, with no option twice", t)
        await p.evaluate("localStorage.setItem('bench.jobPresets',JSON.stringify({Mine:{sched:'slurm',sw:'gromacs',name:'run',part:'normal',acct:'acct1',time:'2-00:00:00',nodes:1,ntasks:1,cpus:1,gpus:0,mem:180,mail:'',mods:'ml GROMACS/2024.3',scratch:false,scratchdir:'/tmp',swv:{deffnm:'prod',extra:''}}}))")
        f = await app(p); await ask(f, Where="cluster a, normal", Soft="gromacs", Atoms="400000", Ns="40"); await f.evaluate("document.querySelector('[data-pick=balance]').click()"); n = await f.inner_text(".ans .h b"); await f.evaluate("document.querySelector('[data-do=script]').click()"); await p.wait_for_timeout(1500)
        s = await scripts(p); t = await s.inner_text("#js-out"); check(all(x in t for x in ("--account=acct1", f"--nodes={n.split()[0]}\n", "--ntasks-per-node=48", "--mem=180G", "ml GROMACS/2024.3", 'deffnm "prod"')) and "--time=2-00" not in t, "in the preset of that partition, with the time the run needs", t)
        f = await app(p); await ask(f); check(await f.input_value("#pWhere") == "cluster a, normal" and await f.input_value("#pAtoms") == "400000", "what was asked last is still there"); await f.evaluate("document.querySelector('#plan').close()"); await unfold(f)
        check("for 40 ns" in await f.inner_text("#list"), "the length is on the benchmarks too"); check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- Main, with the demo data
        S = dict(SEED); S["benchlog.v1"] = json.dumps({"targets": {}, "runs": [dict(r, proj="Lipase MD") for r in runs]}); p = await phone(S); await p.goto(f"{BASE}/control-center.html#projects"); await p.wait_for_timeout(1500); await p.evaluate("()=>{UI.set('proj','lipase md');render()}"); await p.wait_for_timeout(300)
        t = await p.evaluate("Groups.get('cc.p/lipase md/bench')?.groups.map(g=>g.title)||[...document.querySelectorAll('#v-projects .ghd')].map(h=>h.innerText.split('\\n')[0])"); check(all(x in t for x in ("Cluster A, dev, GROMACS", "Cluster A, normal, GROMACS", "Cluster A, normal, AMBER", "Cluster B, gpu, GROMACS")), "a project lists them the same way", t)
        await p.evaluate("openCapture('job')"); await p.wait_for_timeout(400); o = await p.evaluate("[...document.querySelectorAll('#jFrom optgroup')].map(g=>[g.label,g.children.length])"); await p.evaluate("()=>{const s=document.querySelector('#jFrom'),x=[...s.options].find(o=>/95,000 atoms: 11\\d ns.day, 4 nodes/.test(o.innerText));s.value=x.value;s.dispatchEvent(new Event('change',{bubbles:true}))}"); v = [await p.input_value("#jNodes"), await p.input_value("#jCores"), await p.input_value("#jCluster")]
        check(len(o) == 5 and sum(x[1] for x in o[:-1]) < 110 and v == ["4", "192", "Cluster A"], "a calculation starts from the best settings, not from hundreds of runs", [o, v]); check(not p.errs, "no errors", p.errs[:4]); await p.context.close()

        # ---------------------------------------------------------------- odd data
        now = int(time.time() * 1000); odd = [{"id": f"o{i}", "added": now - 9e6, "sys": "S", "perf": 5, **x} for i, x in enumerate([{}, {"atoms": 1000}, {"atoms": 1000, "nodes": 2, "cluster": "C"}, {"atoms": 1000, "nodes": 0, "cores": 0, "cluster": "C"}, {"atoms": "many", "part": 7}, {"atoms": 1000, "gpus": 1, "cluster": "C"}, {"atoms": 900, "qm": 60, "unit": "steps"}, {"perf": None, "atoms": 1000}, {"perf": 0, "soft": None}, {"sys": None, "atoms": 1000, "dt": "x"}])] + [None, 5, "x"]
        p = await phone({"benchlog.v1": json.dumps({"runs": odd, "plan": 3, "targets": {"S": 250}}), "suite.apps": '{"off":{"assays":1,"inventory":1},"at":1}'}); f = await app(p); await unfold(f); n = await f.locator("article:visible").count(); t = await ask(f, Atoms="1000"); check(n == 10 and await f.input_value("#pNs") == "250" and "ns/day" in t, "damaged and incomplete ones do no harm, and an old planned length is kept", [n, t]); check(not p.errs, "no errors", p.errs[:4]); await b.close()
    print("\nall good" if not FAIL else f"\n{len(FAIL)} to look at"); sys.exit(bool(FAIL))


asyncio.run(main())
