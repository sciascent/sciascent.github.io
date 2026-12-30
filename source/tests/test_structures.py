"""The structure viewer and the QM/MM builder, on a phone screen with a real finger.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_structures.py

Checks: selections; tapping, holding, layers, contacts, labels, undo; distances against numpy; a second structure laid over the first;
frames; keeping a structure and finding it again with its look; the way to QM/MM with what was picked; the region, its cuts and what
puts them right; charges; the input files (that each program would find the right atoms in them); preparations and the draft.
"""
import asyncio, json, math, os, re, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
PDB = (Path(__file__).resolve().parents[1] / "tools" / "data" / "1HVR.pdb").read_text()
ATOMS = [l for l in PDB.splitlines() if l.startswith(("ATOM", "HETATM"))]
at = lambda c, n, a: next(i for i, l in enumerate(ATOMS) if l[21] == c and int(l[22:26]) == n and l[12:16].strip() == a)
xyz = lambda i: tuple(float(ATOMS[i][k:k + 8]) for k in (30, 38, 46))
bad = 0


def check(ok, what, more=""):
    global bad
    bad += not ok
    print("ok  " if ok else "FAIL", what, "" if ok else more, flush=True)


def turned():
    c, s, out = math.cos(.9), math.sin(.9), []
    for l in ATOMS:
        x, y, z = (float(l[k:k + 8]) for k in (30, 38, 46))
        out.append(f"{l[:30]}{c*x-s*y+12:8.3f}{s*x+c*y-5:8.3f}{z+3:8.3f}{l[54:]}")
    return "\n".join(out)


def moving(n):
    out = []
    for k in range(n):
        out += [f"MODEL     {k+1:4d}"] + [f"{l[:30]}{float(l[30:38])+(.3*k if l[21]=='B' else 0):8.3f}{l[38:]}" for l in ATOMS] + ["ENDMDL"]
    return "\n".join(out) + "\n"


def cif():
    head = "data_x\nloop_\n" + "\n".join("_atom_site." + k for k in "group_PDB id type_symbol label_atom_id label_alt_id label_comp_id label_asym_id label_seq_id Cartn_x Cartn_y Cartn_z occupancy B_iso_or_equiv auth_seq_id auth_asym_id pdbx_PDB_model_num".split())
    return head + "\n" + "\n".join(f"{l[:6].strip()} {i+1} {l[76:78].strip()} {l[12:16].strip()} . {l[17:20].strip()} {l[21]} {int(l[22:26])} {l[30:38]} {l[38:46]} {l[46:54]} 1.00 {l[60:66]} {int(l[22:26])} {l[21]} 1" for i, l in enumerate(ATOMS)) + "\n#\n"


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True, accept_downloads=True, service_workers="block")
        p = await ctx.new_page(); cd = await ctx.new_cdp_session(p); errs = []; answer = {"text": None}
        p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.on("console", lambda m: errs.append(m.text[:300]) if m.type == "error" and "Failed to load resource" not in m.text else None)
        p.on("dialog", lambda d: asyncio.ensure_future(d.accept(answer["text"] if answer["text"] is not None else d.default_value or "")))
        await p.goto(BASE + "index.html"); await p.evaluate("localStorage.clear(); localStorage.setItem('suite.apps','{\"off\":{},\"at\":1}'); new Promise(r=>{const q=indexedDB.deleteDatabase('suite-structures');q.onsuccess=q.onerror=q.onblocked=r})")

        async def app(a, title):
            await p.goto("about:blank"); await p.goto(BASE + "structure-studio.html#" + a)
            for _ in range(80):
                for f in p.frames:
                    try:
                        if await f.title() == title and await f.evaluate("!!window.__stage"): return f
                    except Exception: pass
                await p.wait_for_timeout(100)
            raise SystemExit("did not open: " + title)

        async def finger(x, y, ms=60):
            await cd.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); await p.wait_for_timeout(ms)
            await cd.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); await p.wait_for_timeout(260)

        where = lambda f, i: f.evaluate("i=>{const s=__stage,q=s.viewer.modelToScreen([s.M.atoms[i]])[0];return [q.x-scrollX,q.y-scrollY]}", i)

        # ---------------------------------------------------------------- the viewer
        f = await app("viewer", "Structure viewer"); q = f.evaluate
        toast = lambda: f.evaluate("document.querySelector('#toast').textContent")
        await q("t=>__viewer.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(900)
        check(await q("document.querySelector('#fmeta').textContent") == "1,890 atoms, 199 residues, 2 chains", "says what is in the file")
        ask = lambda t: f.evaluate("t=>{try{return MolKit.select(__viewer.M,t,null).reduce((a,b)=>a+b,0)}catch(e){return e.message}}", t)
        want = {"A:25": 9, "chain B and name CA": 99, "ligand": 46, "resid 25 to 27 and chain A and backbone": None, "within 5 of ligand": None}
        got = {t: await ask(t) for t in want}
        check(all(got[t] == n for t, n in want.items() if n) and all(isinstance(v, int) and v > 0 for v in got.values()), "selections find the right number of atoms", got)
        near = sum(1 for i in range(len(ATOMS)) if any(math.dist(xyz(i), xyz(j)) <= 5 for j in range(len(ATOMS)) if ATOMS[j][17:20] == "XK2")); check(got["within 5 of ligand"] == near, "within 5 of the ligand is what numpy finds", (got["within 5 of ligand"], near))
        check(isinstance(await ask("resnamee HIS"), str), "a selection that makes no sense says so")
        # the binding site, then a finger on Asp 25
        await f.click('[data-sheet="p-look"]'); await f.click('[data-p="pocket"]'); await f.click("#p-look [data-shut]"); await p.wait_for_timeout(700)
        i = at("A", 25, "OD1"); x, y = await where(f, i); check(60 < y < 830 and 0 < x < 412, "the binding site is in the free part of the screen", (x, y))
        await finger(x, y); check(await q("document.querySelector('#bar b').textContent") == "ASP 25 A", "a tap picks the residue under the finger", await q("document.querySelector('#bar').innerText"))
        await finger(x, y, 600); items = await q("[...document.querySelectorAll('.lk-pop [role=menuitem],.lk-pop button')].map(b=>b.textContent.trim())"); check(len(items) >= 9, "holding it opens its options", items); await p.keyboard.press("Escape"); await p.wait_for_timeout(150)
        n0 = await q("__viewer.V.layers.length"); await f.click('#bar [data-a="label"]'); await f.click('#bar [data-a="contacts"]'); check(await q("[__viewer.V.labels.length,__viewer.V._n>0]") == [1, True], "labels it and finds its polar contacts")
        await f.click('#bar [data-a="show"]'); await f.click('dialog[open] >> text="Spheres"'); await p.wait_for_timeout(200); check(await q("__viewer.V.layers.length") == n0 + 1, "shows it another way, as a layer of its own")
        for _ in range(3): await f.click("#undoBtn")
        check(await q("[__viewer.V.layers.length,__viewer.V.labels.length]") == [n0, 0], "takes all of that back, one by one")
        await f.click('#bar [data-a="clear"]')
        # a distance with the finger
        a, c = at("A", 25, "CG"), at("B", 25, "CG"); await q("t=>__viewer.load(t,'1HVR.pdb','pdb')", PDB); await q("__viewer.pick('A:25 B:25')"); await p.wait_for_timeout(700); await f.click("#measBtn")
        for k in (a, c): await finger(*await where(f, k))
        d = math.dist(xyz(a), xyz(c)); check(f"{d:.2f} Å" in await toast(), "measures between the two atoms that were tapped", (await toast(), d)); await f.click("[data-done]"); await f.click("#p-meas [data-shut]")
        # keep it, come back to it
        await f.click("#keepBtn"); await p.wait_for_timeout(700); lib = json.loads(await p.evaluate("localStorage.getItem('structlib.v1')")); check(len(lib["items"]) == 1 and lib["items"][0]["atoms"] == 1890, "keeps the structure", lib)
        layers = await q("__viewer.V.layers.length"); f = await app("viewer", "Structure viewer"); q = f.evaluate; await p.wait_for_timeout(400); await f.click("#welList [data-kept] [data-go]"); await p.wait_for_timeout(1300)
        check(await q("[__viewer.M.n,__viewer.V.layers.length,__viewer.V.meas.length]") == [1890, layers, 1], "opens it again the way it was shown", await q("[__viewer.V.layers.length,__viewer.V.meas.length]"))
        await q("t=>__viewer.load(t,'turned.pdb','pdb',{beside:true})", turned()); await p.wait_for_timeout(500); t = await toast(); check("RMSD 0.00" in t, "lays the same protein, turned, over it", t)
        away = await q("(()=>{const M=__viewer.M,n=M.n/2;let d=0;for(let i=0;i<n;i++) d=Math.max(d,Math.hypot(M.atoms[i].x-M.atoms[i+n].x,M.atoms[i].y-M.atoms[i+n].y,M.atoms[i].z-M.atoms[i+n].z));return d})()"); check(away < .01, "every atom falls on its twin", away)
        # frames
        await q("t=>__viewer.load(t,'t.pdb','pdb')", moving(5)); await p.wait_for_timeout(500); await q("([a,b])=>__viewer.change(()=>__viewer.V.meas.push([a,b]))", [a, c]); await f.click("#measBtn")
        async with p.expect_download() as dl: await f.click("#measCsv")
        rows = Path(await (await dl.value).path()).read_text().split()[-5:]; X, Y = xyz(a), xyz(c); ok = all(abs(float(r.split(",")[1]) - math.dist(X, (Y[0] + .3 * k, Y[1], Y[2]))) < .002 for k, r in enumerate(rows)); check(ok, "a distance over the frames is right in each", rows)
        await f.click("#p-meas [data-shut]")
        await q("t=>__viewer.load(t,'x.cif','cif')", cif()); await p.wait_for_timeout(500); check(await q("[__viewer.M.n,__viewer.M.residues.length,__viewer.M.ligands.length]") == [1890, 199, 1], "reads mmCIF the same", await q("[__viewer.M.n,__viewer.M.residues.length,__viewer.M.ligands.length]"))

        # ---------------------------------------------------------------- on to QM/MM with what is picked
        await q("__viewer.pick('ligand or A:25 or B:25')"); await p.wait_for_timeout(300); await f.click('#bar [data-a="qmmm"]'); await p.wait_for_timeout(2500)
        g = None
        for x in p.frames:
            if await x.title() == "QM/MM": g = x
        f = g; q = f.evaluate; region = lambda: f.evaluate("__qm.S.region().map(r=>r.id+' '+r.mode)")
        check(await region() == ["ASP 25 A side", "ASP 25 B side", "XK2 263 A full"], "the region starts with what was picked", await region())
        check(await q("[__qm.S.qm.size,__qm.S.links.length,__qm.S.q(__qm.O)]") == [54, 2, -2], "atoms, cuts and charge", await q("[__qm.S.qm.size,__qm.S.links.length,__qm.S.q(__qm.O)]"))
        # a finger on Ile 50 takes it in, the bar changes the cut, and the check puts it right
        await p.wait_for_timeout(400); await finger(*await where(f, at("A", 50, "CG1"))); check("ILE 50 A side" in await region(), "a tap takes a residue in", await region())
        await f.click('#bar [data-a="full"]'); n = await q("__qm.iss.filter(i=>/peptide/.test(i.text)).length"); check(n == 2, "a whole residue cuts two peptide bonds, and it says so", n)
        await f.click('[data-sheet="p-check"]'); await f.click('#issues >> text="Take in the C=O of GLY 49 A"'); await f.click('#issues >> text="Leave this C=O in MM"'); check(await q("__qm.S.links.every(l=>l.sev==='ok')"), "two taps later every cut is between carbons", await q("__qm.S.links.map(l=>l.msg)"))
        answer["text"] = "-1"; await f.click('#issues >> text="Set its charge"'); await p.wait_for_timeout(100); check(await q("__qm.S.q(__qm.O)") == -3, "the charge of the ligand can be given", await q("__qm.S.q(__qm.O)")); answer["text"] = None
        await f.click("#p-check [data-shut]")
        # single atoms
        await f.evaluate("__qm.act('atoms',__qm.S.residues.find(r=>r.chain==='A'&&r.resi===50).id)"); await p.wait_for_timeout(600); k = at("A", 50, "CD1"); await finger(*await where(f, k)); check(not await q("i=>__qm.S.qm.has(i)", k), "atom by atom: a tap leaves one out"); await finger(*await where(f, k)); check(await q("i=>__qm.S.qm.has(i)", k), "and another takes it back in"); await f.click("#atomDone")
        await finger(200, 300, 600); check(await f.query_selector(".lk-pop") is not None, "holding opens options here too"); await p.keyboard.press("Escape")

        # ---------------------------------------------------------------- the files say the same atoms
        S = await q("({qm:[...__qm.S.qm].sort((a,b)=>a-b),links:__qm.S.links.map(l=>[l.q,l.m])})"); files = await q("Object.fromEntries(__qm.S.kinds.map(k=>[k,__qm.S.files(k,{...__qm.O,name:'1HVR.pdb'}).map(f=>f.text).join('\\n')]))")
        rng = lambda s, d, o=0: [i + o for part in s.replace(",", " ").split() for a, _, z in [part.partition(d)] for i in range(int(a), int(z or a) + 1)]
        cp = sorted(int(n) - 1 for l in re.findall(r"^    MM_INDEX ([\d ]+)$", files["cp2k"].split("&LINK")[0], re.M) for n in l.split()); check(cp == S["qm"], "CP2K", cp[:9])
        lk = sorted((int(a) - 1, int(b) - 1) for a, b in re.findall(r"QM_INDEX (\d+)\n\s+MM_INDEX (\d+)", files["cp2k"])); check(lk == sorted(map(tuple, S["links"])), "CP2K links", lk)
        nd = [int(n) - 1 for n in files["gromacs"].split("[ QMatoms ]")[1].split(";")[0].split()]; check(nd == S["qm"] and "qmmm-cp2k-qmcharge        = -3" in files["gromacs"], "GROMACS index and charge")
        check(rng(re.search(r"QMAtoms \{ (.+?) \} end", files["orca"], re.S).group(1), ":") == S["qm"] and "*pdbfile -3 " in files["orca"], "ORCA, counted from 0")
        check([i - 1 for i in rng(re.search(r"qmmask='@(.+?)'", files["amber"]).group(1), "-")] == S["qm"], "Amber, by number")
        resi = {}; [resi.setdefault((l[21], l[22:26], l[17:20]), []).append(i) for i, l in enumerate(ATOMS)]; R = list(resi.values()); mask = re.search(r"qmmask=':(.+?)'", files["amber"]).group(1); mine = []
        for part in (":" + mask).split("|"):
            r, _, names = part[1:].partition("@"); mine += [i for k in rng(r, "-") for i in R[k - 1] if not names or ATOMS[i][12:16].strip() in names.split(",")]
        check(sorted(mine) == S["qm"], "Amber, by residue", mask)
        gj = [l.split() for l in files["oniom"].split("\n\n")[2].splitlines()[1:]]; check([i for i, l in enumerate(gj) if l[5] == "H"] == S["qm"] and len(gj) == 1890, "Gaussian ONIOM layers"); check(int(files["xyz"].split()[0]) == len(S["qm"]) + len(S["links"]) == len(files["xyz"].strip().splitlines()) - 2, "XYZ with its link hydrogens")

        # ---------------------------------------------------------------- nothing is lost
        await p.wait_for_timeout(500); before = await region(); f = await app("qmmm", "QM/MM"); q = f.evaluate; region = lambda: f.evaluate("__qm.S.region().map(r=>r.id+' '+r.mode)"); await p.wait_for_timeout(400); await f.click("#welList [data-draft] button"); await p.wait_for_timeout(1200); check(await region() == before, "closed without keeping it, and it is still there", await region())
        await f.click("#keepBtn"); await p.wait_for_timeout(500); lib = json.loads(await p.evaluate("localStorage.getItem('structlib.v1')")); check(len(lib["preps"]) == 1 and lib["preps"][0]["sum"]["q"] == -3, "keeps the preparation", lib["preps"])
        f = await app("qmmm", "QM/MM"); q = f.evaluate; await p.wait_for_timeout(400); await f.click("#welList [data-prep] [data-go]"); await p.wait_for_timeout(1200); check(await f.evaluate("__qm.S.region().map(r=>r.id+' '+r.mode)") == before and await q("__qm.S.q(__qm.O)") == -3, "and opens it again, charge and all")
        await q("t=>__qm.load(t,'x.cif','cif')", cif()); await p.wait_for_timeout(700); check(await q("[__qm.S.atoms.length,__qm.S.residues.length,__qm.S.total({})]") == [1890, 199, 4], "takes mmCIF too", await q("[__qm.S.atoms.length,__qm.S.residues.length,__qm.S.total({})]"))
        check(not errs, "no errors on the page", errs[:4]); await b.close()
    print("\nall good" if not bad else f"\n{bad} to look at"); sys.exit(bool(bad))


asyncio.run(main())
