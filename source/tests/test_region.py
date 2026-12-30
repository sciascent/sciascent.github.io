"""Saving some of a structure, closing it, and choosing what goes into the QM region, on a phone screen.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_region.py

Checks, against atom lists made here from the names in the PDB file: what is picked, a selection in words and every frame of a
trajectory saved as PDB; closing one structure and two laid over each other, and Undo; each way to take in a residue (side chain,
backbone, N-H, C=O, whole, single parts), in a middle residue, before a proline, in a glycine and at both ends of the chain; that cutting
between carbons leaves nothing but C-C cuts and that what it brought in leaves with it; words that name atoms; hydrogen bonds; the list
of the region at the top of its sheet; that a region with parts survives being kept, undone and read by the version before.
"""
import asyncio, json, os, re, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/"); ROOT = Path(__file__).resolve().parents[1]
PDB = (ROOT / "tools" / "data" / "1HVR.pdb").read_text(); ATOMS = [l for l in PDB.splitlines() if l.startswith(("ATOM", "HETATM"))]
name = [l[12:16].strip() for l in ATOMS]; key = [(l[21], int(l[22:26])) for l in ATOMS]; pos = [tuple(float(l[k:k + 8]) for k in (30, 38, 46)) for l in ATOMS]; bad = 0
NH, CA, CO = {"N", "H", "H1", "H2", "H3"}, {"CA", "HA", "HA2", "HA3"}, {"C", "O", "OXT"}
of = lambda c, n, S=None, no=(): {i for i, k in enumerate(key) if k == (c, n) and (S is None or name[i] in S) and name[i] not in no}
side = lambda c, n: of(c, n, None, NH | CA | CO)


def check(ok, what, more=""):
    global bad
    bad += not ok
    print("ok  " if ok else "FAIL", what, "" if ok else more, flush=True)


def moving(n):
    out = []
    for k in range(n): out += [f"MODEL     {k+1:4d}"] + [f"{l[:30]}{float(l[30:38])+.3*k:8.3f}{l[38:]}" for l in ATOMS] + ["ENDMDL"]
    return "\n".join(out) + "\n"


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True, accept_downloads=True, service_workers="block"); p = await ctx.new_page(); errs = []
        p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.on("console", lambda m: errs.append(m.text[:300]) if m.type == "error" and "Failed to load resource" not in m.text else None); p.on("dialog", lambda d: asyncio.ensure_future(d.accept(d.default_value or "")))
        await p.goto(BASE + "index.html"); await p.evaluate("localStorage.clear(); localStorage.setItem('suite.apps','{\"off\":{},\"at\":1}')")

        async def app(a, title):
            await p.goto("about:blank"); await p.goto(BASE + "structure-studio.html#" + a)
            for _ in range(80):
                for f in p.frames:
                    if await f.title() == title and await f.evaluate("!!(window.__viewer||window.__qm)"): return f
                await p.wait_for_timeout(100)

        # ---------------------------------------------------------------- the viewer: some of it as a file
        f = await app("viewer", "Structure viewer"); q = f.evaluate; await q("t=>__viewer.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(700)

        async def saved(label):
            async with p.expect_download() as d: await f.click(f'.lk-menu .lk-l >> text="{label}"')
            d = await d.value; return d.suggested_filename, Path(await d.path()).read_text()

        lines = lambda s: [l for l in s.splitlines() if l.startswith(("ATOM", "HETATM"))]; same = lambda s, I: [l[12:27] + l[30:54] for l in lines(s)] == [ATOMS[i][12:27] + ATOMS[i][30:54] for i in sorted(I)]
        await q("__viewer.pick('A:25 or ligand')"); await p.wait_for_timeout(300); r = await f.evaluate("(()=>{const b=document.querySelector('#bar [data-a=save]').getBoundingClientRect();return [b.left,b.right,innerWidth]})()"); check(r[0] >= 0 and r[1] <= r[2], "Save as PDB is in sight as soon as something is picked", r)
        await f.click('#bar [data-a="save"]'); n, s = await saved("Only what is picked"); I = of("A", 25) | {i for i, l in enumerate(ATOMS) if l[17:20] == "XK2"}  # the HETATM of residues 67 and 95 are modified cysteines, not ligands
        check(same(s, I) and n == "1HVR_selection.pdb" and s.rstrip().endswith("END"), "what is picked, atom for atom", (n, len(lines(s)), len(I)))
        await f.click('#bar [data-a="save"]'); n, s = await saved("With the residues within 5 Å"); near = {key[j] for j in range(len(ATOMS)) for i in I if sum((a - c) ** 2 for a, c in zip(pos[i], pos[j])) <= 25}; check(same(s, {i for i, k in enumerate(key) if k in near} | I), "and with the whole residues around it", len(lines(s)))
        await q("__viewer.pick('A:25')"); await f.click('#bar [data-a="save"]'); n, _ = await saved("Only what is picked"); check(n == "1HVR_ASP25A.pdb", "one residue gives the file its name", n)
        await f.click('.mt[data-sheet="p-select"]'); check(await f.inner_text("#selSave") == "Save what is picked as PDB", "the Select sheet offers what is picked"); await f.fill("#selIn", "chain B and backbone"); await f.click("#selSave"); n, s = await saved("Only that"); check(same(s, {i for i, k in enumerate(key) if k[0] == "B" and ATOMS[i][17:20] != "XK2" and name[i] in NH | CA | CO}) and n == "1HVR_chain_B_and_backbone.pdb", "and what is written in words, without picking it first", (n, len(lines(s))))
        await f.fill("#selIn", "chain Q"); check(await f.is_disabled("#selSave"), "nothing to save where nothing is meant"); await f.fill("#selIn", ""); await f.click("#p-select [data-shut]")
        await q("t=>__viewer.load(t,'run.pdb','pdb')", moving(4)); await p.wait_for_timeout(500); await q("__viewer.pick('A:25')"); await f.click('#bar [data-a="save"]'); n, s = await saved("What is picked, in every frame"); X = [float(l[30:38]) for l in lines(s) if l[12:16].strip() == "CG"]; x0 = pos[next(i for i in of("A", 25) if name[i] == "CG")][0]
        check(s.count("MODEL ") == s.count("ENDMDL") == 4 and len(lines(s)) == 4 * len(of("A", 25)) and all(abs(x - x0 - .3 * k) < .002 for k, x in enumerate(X)), "every frame of it, as models", (n, X))

        # ---------------------------------------------------------------- closing
        STATE = "[!__viewer.M,!document.querySelector('#welcome').hidden,document.querySelector('#bar').hidden,document.querySelector('#frames').hidden,[...document.querySelectorAll('.mt:not([data-sheet=p-open]),#moreBtn,#keepBtn,#undoBtn')].every(b=>b.disabled),__stage.viewer.getInternalState?.().models?.length||0]"
        await f.click("#moreBtn"); await f.click('.lk-menu >> text="Close it"'); await p.wait_for_timeout(300); s = await q(STATE); check(s[:5] == [True] * 5 and s[5] == 0 and await f.inner_text("#fname") == "Structure viewer", "closed: the first page, and nothing left on the stage", s)
        await q("t=>__viewer.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(500); await q("__viewer.change(()=>{__viewer.V.labels.push('A:ASP25');__viewer.V.layers.pop()})"); was = await q("[__viewer.V.layers.length,__viewer.V.labels.join()]"); await f.click('.mt[data-sheet="p-open"]'); await f.click("#shutBtn"); await p.wait_for_timeout(300)
        undo = p.locator('text="Undo"').last; await (undo.click() if await undo.count() else f.click('text="Undo"')); await p.wait_for_timeout(700); check(await q("__viewer.M.n") == 1890 and await q("[__viewer.V.layers.length,__viewer.V.labels.join()]") == was, "Undo opens it again as it was", await q("[__viewer.V.layers.length,__viewer.V.labels.join()]"))
        await q("t=>__viewer.load(t,'other.pdb','pdb',{beside:true})", PDB); await p.wait_for_timeout(500); await f.click("#moreBtn"); await f.click('.lk-menu >> text="Close all 2"'); await p.wait_for_timeout(300); check((await q(STATE))[:2] == [True, True], "two at once"); undo = p.locator('text="Undo"').last; await (undo.click() if await undo.count() else f.click('text="Undo"')); await p.wait_for_timeout(800); check(await q("[__viewer.M.n,__stage.models.length]") == [3780, 2], "and both come back", await q("[__viewer.M&&__viewer.M.n,__stage.models.length]"))
        await f.click("#moreBtn"); await f.click('.lk-menu >> text="Close only other.pdb"'); await p.wait_for_timeout(300); check(await q("[__viewer.M.n,__stage.models.length]") == [1890, 1], "or only the last one")

        # ---------------------------------------------------------------- the QM region, by parts
        f = await app("qmmm", "QM/MM"); q = f.evaluate; await q("t=>__qm.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(700)
        qm = lambda: q("[...__qm.S.qm].sort((a,b)=>a-b)"); cuts = lambda: q("__qm.S.links.map(l=>__qm.S.atoms[l.q].el+__qm.S.atoms[l.m].el+' '+l.sev)"); rid = lambda c, n: q("([c,n])=>__qm.S.residues.find(r=>r.chain===c&&r.resi===n).id", [c, n]); clear = lambda: q("__qm.change(()=>__qm.S.setRegion([]))"); way = lambda r, k: q("([r,k])=>__qm.setWay(r,k)", [r, k])
        r = await rid("A", 50); BB = NH | CA | CO
        for k, t, want in (("sc", "its side chain", side("A", 50)), ("sc+ca", "with Cα", side("A", 50) | of("A", 50, CA)), ("ca+nh+co", "its backbone", of("A", 50, BB)), ("sc+ca+nh+co", "all of it", of("A", 50)),
                           ("ca+nh", "its N-H, with the C=O before", of("A", 50, NH | CA) | of("A", 49, CO)), ("co", "its C=O, with the N-H after", of("A", 50, CO) | of("A", 51, NH | CA))):
            await clear(); await way(r, k); check(set(await qm()) == want, f"Ile 50: {t}", (sorted(set(await qm()) ^ want), k))
        for c, n, k, want, t in (("A", 50, "ca+nh+co", of("A", 50, BB) | of("A", 49, CO) | of("A", 51, NH | CA), "backbone"), ("A", 50, "sc+ca+nh+co", of("A", 50) | of("A", 49, CO) | of("A", 51, NH | CA), "whole"), ("A", 78, "co", of("A", 78, CO) | of("A", 79, None, CO), "before a proline: its ring comes too"),
                                 ("A", 49, "sc+ca+nh+co", of("A", 49) | of("A", 48, CO) | of("A", 50, NH | CA), "a glycine"), ("A", 1, "ca+nh+co", of("A", 1) | of("A", 2, NH | CA), "the first residue, a proline"), ("A", 99, "ca+nh+co", of("A", 99, BB) | of("A", 98, CO), "the last residue")):
            await clear(); x = await rid(c, n); await way(x, k); await q("r=>__qm.act('tidy',r)", x); got = set(await qm()); C = await cuts(); check(got == want and C and all(z == "CC ok" for z in C), f"cut between carbons, {t}", (sorted(got ^ want), C)); await q("r=>__qm.act('out',r)", x); check(not await qm(), "  and what came with it leaves with it", await q("__qm.S.region().map(r=>r.id)"))
        # the drawing of its parts
        await clear(); await q("r=>__qm.act('in',r)", r); check(set(await qm()) == side("A", 50), "a new one comes in as its side chain, as before"); await f.click('#bar [data-a="parts"]'); on = lambda: f.evaluate("Object.fromEntries([...document.querySelectorAll('#bar .pt')].map(b=>[b.dataset.part,b.getAttribute('aria-pressed')]))"); check(await on() == {"sc": "true", "prev": "false", "nh": "false", "ca": "false", "co": "false", "next": "false"}, "the drawing shows what is in", await on())
        for k in ("nh", "ca", "co", "sc"): await f.click(f'#bar [data-part="{k}"]')
        check(set(await qm()) == of("A", 50, BB) and "2 of 3 cuts" in await f.inner_text("#bar .picm") and await f.get_attribute('#bar [data-a="back"]', "aria-pressed") == "true", "four taps from side chain to backbone, and it says which cuts are left", await f.inner_text("#bar .picm")); d = await f.evaluate("(()=>{const b=document.querySelector('#bar').getBoundingClientRect(); return [...document.querySelectorAll('#bar .pt')].every(e=>{const r=e.getBoundingClientRect(); return r.left>=b.left&&r.right<=b.right&&r.height>=40&&e.scrollWidth<=e.clientWidth+1})})()"); check(d, "every part fits its button")
        await f.click('#bar .picm [data-a="tidy"]'); check(all(z == "CC ok" for z in await cuts()) and await on() == {"sc": "false", "prev": "true", "nh": "true", "ca": "true", "co": "true", "next": "true"}, "one tap puts the cuts between carbons", await on()); await f.click('#bar [data-part="next"]'); check(not set(await qm()) & of("A", 51), "a neighbour's part can be left out again"); await f.click("#undoBtn"); check(bool(set(await qm()) & of("A", 51)), "and undone")
        # the sheet
        lig = await q("__qm.S.residues.find(r=>r.kind==='ligand').id"); await way(lig, ""); await way(await rid("A", 25), "sc"); await way(await rid("B", 25), "sc"); await f.click('.mt[data-sheet="p-region"]'); y = await f.evaluate("['#selList','#addText','#defMode','#nearList'].map(s=>document.querySelector(s).getBoundingClientRect().top)"); check(y == sorted(y) and y[0] < 480 and await f.evaluate("document.querySelector('#p-region').scrollTop") == 0, "the region is at the top of its sheet", y)
        L = await f.evaluate("[...document.querySelectorAll('#selList [data-rid]')].map(r=>r.querySelector('b').textContent+': '+(r.querySelector('[data-cut]')?.textContent||'')+' '+r.querySelector('small').textContent)"); check(any(x.startswith("GLY 49 A: C=O") and "for Ile 50" in x for x in L) and any(x.startswith("ILE 50 A: Backbone") for x in L) and len(L) == 6, "it says what of each is in, and what a neighbour is there for", L)
        await f.click('#selList [data-rid] [data-cut] >> nth=0'); T = await f.evaluate("[...document.querySelectorAll('.lk-menu .lk-l b')].map(b=>b.textContent)"); check(T[:6] == ["Side chain", "Side chain and Cα", "Backbone", "Its N-H", "Its C=O", "Whole residue"], "a tap on it offers the ways", T); await f.click('.lk-menu >> text="Backbone"'); check(of("A", 25, BB) <= set(await qm()) and not side("A", 25) & set(await qm()), "and takes the one that is chosen"); await f.click("#undoBtn")
        await f.click('#nearKinds [data-k="hbond"]'); H = await f.evaluate("[...document.querySelectorAll('#nearList [data-near]')].map(r=>r.querySelector('b').textContent+' '+r.querySelector('small').textContent)"); polar = lambda i: name[i][0] in "NO"; Q = set(await qm()); want = set()
        for j in range(len(ATOMS)):
            if polar(j) and j not in Q and any(polar(i) and abs(i - j) > 8 and sum((a - c) ** 2 for a, c in zip(pos[i], pos[j])) <= 3.5 ** 2 and any(name[h][0] == "H" and min(sum((a - c) ** 2 for a, c in zip(pos[h], pos[m])) for m in (i, j)) < 1.2 ** 2 and max(sum((a - c) ** 2 for a, c in zip(pos[h], pos[m])) for m in (i, j)) <= 2.6 ** 2 for h in of(*key[i]) | of(*key[j])) for i in Q): want.add(key[j])
        have = {(x.split()[2], int(x.split()[1])) for x in H}; check(have == want and all("its" in x for x in H), "hydrogen-bonded residues, and through which part", (H, sorted(want)))
        await f.click('#defMode [data-w="near"]'); await f.click('#nearList [data-near] [data-in] >> nth=0'); w = H[0].split(); got = set(await qm()) & of(w[2], int(w[1])); P = {"N-H": NH | CA, "C=O": CO}.get(H[0].split("its ")[1]); check(P and got == of(w[2], int(w[1]), P) and all(z == "CC ok" for z in await cuts()), "the part that is near is what comes in, cut between carbons", (H[0], [name[i] for i in got])); await f.click("#undoBtn"); await f.click('#defMode [data-w="sc"]')
        had = set(await qm()); await f.fill("#addText", "backbone and A:27-28"); check("atoms of 2 residues" in await f.inner_text("#addMsg"), "words that name atoms", await f.inner_text("#addMsg")); await f.click("#addBtn"); check(set(await qm()) - had == of("A", 27, BB) | of("A", 28, BB), "take in those atoms, with their hydrogens"); had = set(await qm()); await f.fill("#addText", "same residue as (name CZ and A:8)"); await f.click("#addBtn"); check(set(await qm()) - had == side("A", 8), "and words that name residues take residues, the usual way")
        # the version before reads it, and nothing changes when it is kept
        reg = await q("__qm.S.region()"); now = await qm(); git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True).stdout; old = git("show", (git("log", "--format=%H", "--grep=SciAscent 5.4.0: guide pictures", "-1").strip() or "none") + ":src/lib/qmcore.js")
        if old: check(await p.evaluate("([s,t,r])=>{const Q=new Function(s+';return QMCore')(), S=Q(t); S.setRegion(r); S.update(); return [...S.qm].sort((a,b)=>a-b)}", [old, PDB, reg]) == now, "version 5.4 finds the same atoms in it")
        await q("r=>__qm.change(()=>__qm.S.setRegion(r))", json.loads(json.dumps(reg))); check(await qm() == now and await q("__qm.S.region()") == reg, "a region that is kept opens the same"); await f.click("#p-region [data-shut]"); await p.wait_for_timeout(500)
        # closing
        await f.click('.mt[data-sheet="p-open"]'); await f.click("#shutBtn"); await p.wait_for_timeout(400); check(await f.evaluate("!__qm.S&&!document.querySelector('#welcome').hidden&&document.querySelector('#bar').hidden&&[...document.querySelectorAll('.mt:not([data-sheet=p-open]),#moreBtn,#keepBtn')].every(b=>b.disabled)"), "QM/MM closes too"); check(await f.locator("#welList [data-draft]").count() == 1, "and its region is there under Not kept"); await f.click("#welList [data-draft] .tx"); await p.wait_for_timeout(900); check(await qm() == now, "a tap opens it again", len(await qm()))
        await f.click("#moreBtn"); await f.click('.lk-menu >> text="Close it"'); await p.wait_for_timeout(300); undo = p.locator('text="Undo"').last; await (undo.click() if await undo.count() else f.click('text="Undo"')); await p.wait_for_timeout(900); check(await qm() == now, "so does Undo"); check(not errs, "no errors on the page", errs[:4]); await b.close()
    print("\nall good" if not bad else f"\n{bad} to look at"); sys.exit(bool(bad))


asyncio.run(main())
