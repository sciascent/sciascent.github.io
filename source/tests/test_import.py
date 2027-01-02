#!/usr/bin/env python3
"""Import: what Android's share menu brings, screenshots and copied text (src/import.js, src/vendor/ocr, and the import
sheets in Main), in a real browser.

The test server stands in for the app's inbox (android/src/.../Inbox.java has the same addresses). Checks that shared
links, text and pictures arrive once, that a picture is read on the device with no request to anywhere, that typical
shares are recognised and fill the right form, that nothing being written is lost to a share, and that a share which
cannot be finished does not come back for ever.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_import.py [--url http://127.0.0.1:8765] [--inbox /tmp/sciascent-inbox] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os
import sys
import tempfile
import time
from pathlib import Path

from playwright.async_api import async_playwright

BAD = [0]
PAPER = {"DOI": "10.1021/acscatal.1c03700", "title": ["Reaction Mechanism of the PET Degrading Enzyme PETase"], "author": [{"family": "Jerves", "given": "Carola"}],
         "container-title": ["ACS Catalysis"], "issued": {"date-parts": [[2021]]}, "type": "journal-article"}

# (shared text, subject, kind it must be taken for, {field: value or a part of it})
CASES = [
    ("https://pubs.acs.org/doi/10.1021/acscatal.1c03700", "Reaction Mechanism of PETase | ACS Catalysis", "paper", {"q": "10.1021/acscatal.1c03700"}),
    ("https://www.nature.com/articles/s41586-020-2149-4?utm_source=x", "An engineered PET depolymerase | Nature", "paper", {"q": "10.1038/s41586-020-2149-4", "alt": "An engineered PET depolymerase"}),
    ("https://www.sciencedirect.com/science/article/pii/S0167779919303130", "", "paper", {"q": "pii:S0167779919303130"}),
    ("https://www.biorxiv.org/content/10.1101/2023.01.02.522517v2.full", "", "paper", {"q": "10.1101/2023.01.02.522517"}),
    ("https://onlinelibrary.wiley.com/doi/full/10.1002/anie.202001234", "", "paper", {"q": "10.1002/anie.202001234"}),
    ("See (doi:10.1016/S0022-2836(05)80360-2).", "", "paper", {"q": "10.1016/s0022-2836(05)80360-2"}),
    ("https://pubmed.ncbi.nlm.nih.gov/32269349/", "An engineered PET depolymerase to break down plastic bottles - PubMed", "paper", {"q": "An engineered PET depolymerase to break down plastic bottles"}),
    ("Applications close on 12 February 2027 at 5 pm (CET).", "MSCA Postdoctoral Fellowships", "deadline", {"date": "2027-02-12", "time": "17:00", "kind": "fellowship"}),
    ("As candidaturas estão abertas até às 17:00 do dia 28 de janeiro de 2027.", "Concurso Estímulo ao Emprego Científico", "deadline", {"date": "2027-01-28", "time": "17:00"}),
    ("Fecha límite: 3 de marzo de 2027 a las 14:00", "Convocatoria", "deadline", {"date": "2027-03-03", "time": "14:00"}),
    ("Published 3 May 2026. Abstract deadline: January 31st", "", "deadline", {"date": "2027-01-31"}),
    ("$ rsync -avz --progress boreal:/scratch/md/ ./md/", "", "cmd", {"cmd": "rsync -avz --progress boreal:/scratch/md/ ./md/"}),
    ("gmx mdrun -deffnm md -nb gpu", "", "cmd", {"tool": "GROMACS"}),
    ("JOBID PARTITION NAME USER ST TIME NODES NODELIST(REASON)\n21873402 normal win12 sam R 1-04:12:33 2 cn[045-046]", "", "job", {"jobid": "21873402", "name": "win12", "status": "running", "nodes": 2}),
    ("Sigma-Aldrich\nImidazole\nCAS: 288-32-4\nLot # BCCD4521\n100 g\nEXP 2028-05", "", "item", {"name": "Imidazole", "cas": "288-32-4", "lot": "BCCD4521", "qty": 100, "unit": "g", "exp": "2028-05-31", "sup": "Sigma-Aldrich"}),
    ("His-tag purification\n1. Equilibrate the resin\n2. Load and incubate for 30 min\n3. Wash with 10 CV\n4. Elute", "", "protocol", {"title": "His-tag purification", "steps": "2. Load and incubate for 30 min"}),
    ("Remember to test the protonated histidine", "", "todo", {}),
    ("The protonated histidine was stable for 200 ns", "", "log", {"text": "The protonated histidine was stable for 200 ns"}),
    ("99/99/2027 10.1/x 12345-67-8", "", "log", {}),
]


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {info}" if info != "" and not cond else ""))
    BAD[0] += not cond


async def main(a):
    seed, tmp, IN = json.load(open(a.seed)), Path(tempfile.mkdtemp()), Path(a.inbox)

    def share(text="", subject="", pics=()):
        for f in IN.iterdir(): f.unlink()
        for i, p in enumerate(pics): (IN / str(i)).write_bytes(Path(p).read_bytes())
        i = str(int(time.time() * 1000))
        (IN / "meta.json").write_text(json.dumps({"ok": True, "id": i, "text": text, "subject": subject, "files": [{"name": "x", "type": "image/png", "bytes": 1} for _ in pics]}))
        return i
    waiting = lambda: (IN / "meta.json").exists()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        errs, outside = [], []

        async def fresh(**more):
            s = {**seed, "suite.apps": '{"off":{},"at":1}', **more}
            c = await b.new_context(viewport={"width": 390, "height": 844})
            await c.add_init_script("try{if(!localStorage.__s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}}catch(_){}" % json.dumps(s))

            async def out(route):
                outside.append(route.request.url)
                if "/works/" in route.request.url and "1c03700" in route.request.url: await route.fulfill(json={"message": PAPER})
                elif "/works/" in route.request.url: await route.fulfill(status=404, body="{}")
                else: await route.fulfill(json={"message": {"items": [PAPER], "total-results": 1}})
            await c.route(lambda u: not u.startswith((a.url, "data:", "blob:", "about:")), out)
            pg = await c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)[:200])); return c, pg

        async def done(pg):
            for _ in range(300):
                if await pg.evaluate("!!IMP&&IMP.state!=='reading'"): return
                await pg.wait_for_timeout(100)
        best = "(document.querySelector('.im-kinds .best')||{dataset:{}}).dataset.as||''"
        stored = lambda k: "JSON.parse(localStorage['%s'])" % k

        # screenshots made here
        shot = await b.new_page(viewport={"width": 412, "height": 880}, device_scale_factor=2.5)
        bar = '<div style="display:flex;justify-content:space-between;padding:6px 18px;font:500 13px sans-serif"><span>21:46</span><span>5G 78%</span></div>'
        for name, dark, html in (
            ("paper", 0, '<h1 style="font:700 24px/1.25 serif">Reaction Mechanism of the PET Degrading Enzyme PETase</h1><p>Carola Jerves and others</p><p>Cite this: ACS Catal. 2021<br>https://doi.org/10.1021/acscatal.1c03700</p>'),
            ("call", 1, '<h1 style="font:700 26px sans-serif">Workshop on Enzymology</h1><p>Vienna, 14 - 18 June 2027</p><p>Abstract submission deadline: 15 February 2027</p>'),
            ("pt", 0, '<h1 style="font:700 24px sans-serif">Concurso Científico</h1><p style="font-size:17px;line-height:1.5">As candidaturas estão abertas até às 17:00 do dia 28 de janeiro de 2027. A avaliação será feita por painéis, de acordo com o regulamento. Não são aceites candidaturas submetidas por outros meios.</p>'),
            ("tiny", 0, '<div style="zoom:.42"><h1 style="font:700 25px sans-serif">Symposium on Enzyme Catalysis</h1><p>Porto, 7 - 9 July 2027</p><p>Abstract submission deadline: 26 March 2027, 23:59</p><p>Notification of acceptance: 30 April 2027</p></div>'),
            ("blank", 1, "")):
            await shot.set_content(f'<body style="margin:0;font:16px sans-serif;background:{"#111" if dark else "#fff"};color:{"#eee" if dark else "#111"}">{bar if html else ""}<div style="padding:18px">{html}</div></body>'); await shot.screenshot(path=str(tmp / (name + ".png")))

        # recognising
        c, pg = await fresh(); await pg.goto(a.url + "/control-center.html"); await pg.wait_for_timeout(900)
        for text, subject, kind, want in CASES:
            r = await pg.evaluate("([t,s])=>{const f=ImportKit.look({text:t,subject:s,today:'2026-12-27'});return {kind:f.sure?f.rank[0]:'log',f:ImportKit.fill(f.sure?f.rank[0]:'log',f)}}", [text, subject])
            hit = all((v in str(r["f"].get(k)) if isinstance(v, str) and k in ("text", "steps") else r["f"].get(k) == v) for k, v in want.items())
            ok(f"{kind}: {(subject or text)[:56]!r}", r["kind"] == kind and hit, r)

        r = await pg.evaluate("""()=>{const t='Symposium 2027\\nPorto, 7-9 July 2027\\nAbstract submission deadline: 26 March 2007, 23:59',f=ImportKit.look({text:t.replace(/\\\\n/g,'\\n'),lines:t.split('\\\\n').map((x,i)=>({text:x,size:i?20:40,x:0,y:i*50,w:300,h:20,par:i+''})),today:'2026-12-27'});return [f.due.date,f.due.time,!!f.due.guess]}""")
        ok("a misread year is put right and pointed out", r == ["2027-03-26", "23:59", True], r)

        # a link, with the app already open
        share("https://pubs.acs.org/doi/10.1021/acscatal.1c03700", "Reaction Mechanism of PETase | ACS Catalysis")
        await pg.evaluate("location.hash='#import-1'"); await pg.wait_for_selector("#imKinds button")
        ok("a shared link opens the import sheet and is taken for a paper", await pg.evaluate(best) == "paper"); ok("nothing is looked up before the user says what it is", not outside, outside)
        await pg.click(".im-kinds .best"); await pg.wait_for_timeout(500)
        ok("the paper's form is filled from Crossref", await pg.input_value("#pTitle") == PAPER["title"][0] and len(outside) == 1)
        await pg.click("#capGo"); await pg.wait_for_timeout(500)
        ok("saved, and the share is gone", await pg.evaluate(stored("paperlib.v1") + ".papers.at(-1).doi") == PAPER["DOI"] and not waiting()); ok("the address goes back to normal", "import" not in pg.url)
        outside.clear(); await c.close()

        # screenshots, from a cold start
        for name, kind, field, value in (("paper", "paper", "#pDoi", PAPER["DOI"]), ("call", "deadline", "#dDate", "2027-02-15"), ("pt", "deadline", "#dDate", "2027-01-28"), ("tiny", "deadline", "#dDate", "2027-03-26")):
            c, pg = await fresh(); share(pics=[tmp / (name + ".png")]); await pg.goto(a.url + "/control-center.html#import-2"); await pg.wait_for_selector("#imKinds button"); await done(pg)
            ok(f"screenshot ({name}): recognised, on the device", await pg.evaluate(best) == kind and not outside, [await pg.evaluate(best), outside, await pg.evaluate("IMP.text")])
            if name == "pt": ok("Portuguese is read with its accents", "avaliação" in await pg.evaluate("IMP.text") and "Científico" in await pg.evaluate("IMP.text"), await pg.evaluate("IMP.text"))
            ok("the phone's status bar is left out", "5G" not in await pg.evaluate("IMP.text"))
            await pg.click(".im-kinds .best"); await pg.wait_for_timeout(500); ok("and the form is filled", await pg.input_value(field) == value, await pg.input_value(field))
            if name == "call":
                await pg.check("#cKeep"); n = await pg.evaluate(stored("researchlog.v1") + ".entries.length"); await pg.click("#capGo"); await pg.wait_for_timeout(1200)
                ok("the picture is kept in the log when asked", await pg.evaluate(stored("researchlog.v1") + ".entries.length") == n + 1 and await pg.evaluate(stored("researchlog.v1") + ".entries.at(-1).photos.length") == 1)
            outside.clear(); await c.close(); [f.unlink() for f in IN.iterdir()]

        # a picture without text; switching the kind; going back; the phone's back button
        c, pg = await fresh(); await pg.goto(a.url + "/control-center.html"); await pg.wait_for_timeout(900); await pg.click("#fab"); await pg.click('[data-from="pic"]'); await pg.set_input_files("#picIn", str(tmp / "blank.png")); await done(pg)
        ok("a picture without text is offered for the log", await pg.evaluate(best) == "log" and not await pg.is_visible("#imText"))
        await pg.click(".im-kinds .best"); await pg.wait_for_timeout(700); ok("with the picture attached", await pg.evaluate("CPH.ids().length") == 1)
        await pg.click("#capBack"); await pg.wait_for_timeout(200); ok("going back keeps the import and drops the copy", await pg.is_visible("#imKinds") and await pg.evaluate("(async()=>(await SuitePhotos.stats()).n)()") == 0)
        await pg.click('[data-as="idea"]'); await pg.click('[data-cap="log"]'); await pg.wait_for_timeout(700); await pg.click("#capGo"); await pg.wait_for_timeout(500)
        ok("the kind can be changed in the form", await pg.evaluate(stored("researchlog.v1") + ".entries.at(-1).photos.length") == 1)

        # copied text; stored text is never run as HTML
        await pg.click("#fab"); await pg.click('[data-from="paste"]'); await pg.wait_for_selector("#imText"); await pg.fill("#imText", '<img src=x onerror="window.__x=1"> CAS 288-32-4 lot ABC123'); await pg.wait_for_timeout(500)
        ok("pasted text is looked at while it is typed", await pg.evaluate(best) == "item"); await pg.click(".im-kinds .best"); await pg.wait_for_timeout(300); ok("and never run as HTML", not await pg.evaluate("window.__x")); await pg.evaluate("dlg.close()")

        # a share while something is being written
        await pg.click("#fab"); await pg.click('[data-cap="log"]'); await pg.fill("#cText", "Half a thought"); asked = []
        pg.once("dialog", lambda d: (asked.append(d.message), asyncio.ensure_future(d.dismiss())))
        share("Something shared"); await pg.evaluate("location.hash='#import-3'"); await pg.wait_for_timeout(600)
        ok("a share does not throw away what is being written", len(asked) == 1 and await pg.input_value("#cText") == "Half a thought" and waiting())
        await pg.click("#dlgBody [data-close]"); await pg.wait_for_selector("#imText"); ok("it waits until that is done", await pg.input_value("#imText") == "Something shared")
        await pg.click("#dlgBody [data-close]"); await pg.wait_for_timeout(300); ok("cancelled: the share is dropped", not waiting())

        # a share that is never finished (the page is closed or fails on it) does not come back for ever
        share("Stubborn"); seen = 0
        for _ in range(6):
            await pg.goto("about:blank"); await pg.goto(a.url + "/control-center.html"); await pg.wait_for_timeout(700); seen += await pg.is_visible("#imKinds")
        ok("an unfinished share is offered again, but not for ever", 1 < seen < 5 and not waiting(), seen); await c.close()

        # apps that are off, offline mode
        c, pg = await fresh(**{"suite.apps": '{"off":{"assays":1,"inventory":1,"protocols":1},"at":1}', "suite.privacy": '{"offline":true,"off":{},"log":true}'}); share("https://pubs.acs.org/doi/10.1021/acscatal.1c03700", "A title for it"); outside.clear()
        await pg.goto(a.url + "/control-center.html#import-9"); await pg.wait_for_selector("#imKinds button")
        ok("only the apps that are on are offered", not await pg.evaluate("!!document.querySelector('[data-as=item],[data-as=protocol]')")); await pg.click(".im-kinds .best"); await pg.wait_for_timeout(600)
        ok("offline: no request, and the paper can be saved by hand", not outside and await pg.input_value("#pTitle") == "A title for it" and await pg.input_value("#pDoi") == PAPER["DOI"], outside); await pg.click("#capGo"); await pg.wait_for_timeout(400)
        ok("and is", await pg.evaluate(stored("paperlib.v1") + ".papers.at(-1).title") == "A title for it"); await c.close(); await b.close()
    ok("no script errors", not errs, errs[:3])
    print("all good" if not BAD[0] else f"{BAD[0]} failed")
    sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://127.0.0.1:8765", help="address of the test server (default %(default)s)")
    ap.add_argument("--inbox", default="/tmp/sciascent-inbox", help="the server's inbox folder (default %(default)s)")
    ap.add_argument("--seed", default="out/seed.json", help="data to start from (default %(default)s)")
    asyncio.run(main(ap.parse_args()))
