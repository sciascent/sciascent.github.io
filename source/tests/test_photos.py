#!/usr/bin/env python3
"""Photos in the research log (src/suite-photos.js), in a real browser.

Checks that a photo is made smaller and loses its camera and place, that leaving a form keeps nothing, that deleting an
entry removes its pictures (unless another shows them), that each photo is backed up once (encrypted if a passphrase is
set) and found again when the log is restored, that the one-file download brings them to a new phone, and that files that
are not pictures, and damaged data, do no harm.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_photos.py [--url http://127.0.0.1:8765] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
from unfold import unfold

BAD = [0]


def ok(name, cond, info=""):
    print(("ok   " if cond else "FAIL ") + name + (f"  {info}" if info != "" and not cond else ""))
    BAD[0] += not cond


def picture(path, w, h, colour):
    im = Image.new("RGB", (w, h), colour)
    d = ImageDraw.Draw(im)
    for i in range(0, w, 97):
        d.line((i, 0, w - i, h), fill=(255 - colour[0], 90, 140), width=7)
    ex = im.getexif()
    ex[0x010F] = "SecretCam"
    ex[0x8825] = {1: "N", 2: (41.0, 9.0, 0.0), 3: "W", 4: (8.0, 38.0, 0.0)}
    im.save(path, quality=93, exif=ex)


async def main(a):
    seed = json.load(open(a.seed))
    tmp = Path(tempfile.mkdtemp())
    picture(tmp / "a.jpg", 3000, 4000, (20, 20, 26))
    picture(tmp / "b.jpg", 1200, 700, (240, 240, 235))
    (tmp / "no.jpg").write_bytes(b"not a picture")
    (tmp / "no.txt").write_text("text")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        errs, outside = [], []

        async def fresh(data, **more):
            s = {**data, "suite.apps": '{"off":{},"at":1}', **more}
            c = await b.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True)
            await c.add_init_script("try{if(!localStorage.__s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}}catch(_){}" % json.dumps(s))
            pg = await c.new_page()
            pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            pg.on("request", lambda r: None if r.url.startswith((a.url, "data:", "blob:", "about:")) else outside.append(r.url))
            return c, pg

        async def log(pg):
            await pg.goto(a.url + "/lab-notebook.html#log")
            for _ in range(60):
                for f in pg.frames:
                    if f != pg.main_frame and await f.evaluate("!!document.querySelector('#fPhotos')&&!!window.SuitePhotos"):
                        return f
                await pg.wait_for_timeout(100)
            raise SystemExit("the log did not open")

        entries = "JSON.parse(localStorage['researchlog.v1']).entries"
        kept = "(async()=>(await SuitePhotos.stats()).n)()"
        on = {"suite.lab-notebook.backup": '{"on":true,"apps":{}}'}

        async def new_entry(pg, f, text, files):
            await f.click("#fab"); await f.click("#pickEntry"); await pg.wait_for_timeout(150)
            await f.set_input_files("#fPhotos input[multiple]", [str(tmp / x) for x in files])
            for _ in range(80):
                if not await f.evaluate("!!document.querySelector('#fPhotos .wait')"): break
                await pg.wait_for_timeout(100)
            if text: await f.fill("#fText", text)

        c, pg = await fresh(seed, **on)
        f = await log(pg)
        await new_entry(pg, f, "Gel of the fractions", ["a.jpg", "b.jpg", "no.jpg"])
        ok("a file that is not a picture is refused, the others stay", "not a picture" in await f.inner_text("#fPhotos .ph-msg") and await f.evaluate("document.querySelectorAll('#fPhotos .ph-t').length") == 2)
        await f.click("#form .btn.primary"); await pg.wait_for_timeout(400)
        e = await f.evaluate(entries + ".at(-1)")
        ok("the entry holds the photos' ids only", len(e.get("photos", [])) == 2 and all(isinstance(x, str) and len(x) < 30 for x in e["photos"]), e)
        x = await f.evaluate("(async()=>{const x=await SuitePhotos.get(%s.at(-1).photos[0]),t=await x.blob.text();return [x.w,x.h,x.bytes,/SecretCam|Exif/.test(t),x.blob.type]})()" % entries)
        ok("made smaller, without camera or place", max(x[:2]) == 2000 and x[2] < 2.5e6 and not x[3] and x[4] == "image/jpeg", x)
        ok("shown on the card", await f.evaluate("document.querySelectorAll('.entry .ph-strip .ph-t').length") == 2)
        await f.click(".ph-strip .ph-t"); await pg.wait_for_timeout(300)
        ok("opens full screen, not the entry", await f.evaluate("document.querySelector('.ph-view').open&&!document.querySelector('#dlg').open"))
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(200)
        ok("and goes to the next", "2 of 2" in await f.inner_text(".ph-bar span"))
        await pg.keyboard.press("Escape")

        await new_entry(pg, f, "Never saved", ["b.jpg"])
        n1 = await f.evaluate(kept); await f.click("#form [data-close]"); await pg.wait_for_timeout(300)
        ok("leaving the form keeps nothing", n1 == 3 and await f.evaluate(kept) == 2, n1)
        await new_entry(pg, f, "", ["b.jpg"]); await f.click("#form .btn.primary"); await pg.wait_for_timeout(300)
        ok("a photo alone is an entry", await f.evaluate(entries + ".at(-1).text") == "Photo")

        # deleting: a picture another entry shows stays
        await f.evaluate("(()=>{const d=JSON.parse(localStorage['researchlog.v1']);d.entries.push({id:'twin',added:1,updated:1,date:'2026-01-01',kind:'note',proj:'',text:'Same picture',photos:[d.entries.at(-2).photos[0]]});localStorage['researchlog.v1']=JSON.stringify(d)})()")
        f = await log(pg); pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await pg.reload(); f = await log(pg)
        await unfold(f)
        await f.evaluate("[...document.querySelectorAll('.entry')].find(e=>e.innerText.includes('Gel of the fractions')).querySelector('[data-act=edit]').click()"); await pg.wait_for_timeout(200)
        await f.click("#delBtn"); await pg.wait_for_timeout(400)
        ok("deleting an entry removes its pictures, not one that is shown elsewhere", await f.evaluate(kept) == 2, await f.evaluate(kept))

        # one backup file each, written once; and found again
        listed = "(async()=>(await (await fetch('/api/backup/list?suite=photos')).json()).files)()"
        ids = await f.evaluate(entries + ".flatMap(e=>e.photos||[])")
        for _ in range(60):
            if await f.evaluate("(async()=>{const s=await SuitePhotos.stats();return s.n===s.saved})()"): break
            await pg.wait_for_timeout(100)
        L = await f.evaluate(listed)
        ok("each photo has one backup file", all(sum(z["app"] == i for z in L) == 1 for i in ids), [z["file"] for z in L][:5])
        await f.evaluate("ids=>SuitePhotos.remove(ids)", ids); await pg.reload(); f = await log(pg); await pg.wait_for_timeout(1200)
        ok("a photo that is missing comes back from its backup", await f.evaluate("document.querySelectorAll('.ph-strip .ph-t.on').length") >= 1 and await f.evaluate(kept) == 2)

        # the one-file download, to a new phone
        cc = await c.new_page(); cc.on("pageerror", lambda e: errs.append(str(e)[:200]))
        await cc.goto(a.url + "/control-center.html#backup"); await cc.wait_for_timeout(1500)
        ok("the backup page counts them", "2 photos" in await cc.inner_text("#v-backup"))
        await cc.click('[data-op="bundle"]'); await cc.wait_for_timeout(300)
        async with cc.expect_download() as d: await cc.click('#dlgBody button[type="submit"]')
        file = tmp / "all.json"; await (await d.value).save_as(file); doc = json.load(open(file))
        ok("the one-file download holds them", len(doc.get("photos", [])) == 2 and doc["photos"][0]["data"][:4] == "/9j/")
        c2, p2 = await fresh({}); p2.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await p2.route("**/api/**", lambda r: r.abort())
        await p2.goto(a.url + "/control-center.html#backup"); await p2.wait_for_timeout(1500)
        await p2.evaluate("openRestore()"); await p2.click('[data-rs="file"]'); await p2.click("#rsPick"); await p2.set_input_files("#fileIn", str(file)); await p2.wait_for_timeout(500)
        ok("restore offers them", "2 photos" in await p2.inner_text("#rsBody")); await p2.click("#rsGo"); await p2.wait_for_timeout(1500)
        ok("and brings them to a new phone", await p2.evaluate(kept) == 2 and await p2.evaluate(entries + ".some(e=>e.id==='twin'&&e.photos.length===1)")); await c2.close()

        # with a passphrase the backup file is unreadable without it, and still comes back here
        await cc.evaluate("SuiteLock.enable('a long passphrase')"); f = await log(pg); await new_entry(pg, f, "Secret", ["b.jpg"]); await f.click("#form .btn.primary"); await pg.wait_for_timeout(1500)
        i = await f.evaluate(entries + ".at(-1).photos[0]")
        s = await f.evaluate("async i=>{const l=await (await fetch('/api/backup/list?suite=photos&app='+i)).json();return (await (await fetch('/'+l.files[0].file)).json())}", i)
        ok("encrypted like the other backups", s["format"] == "suite-backup-sealed" and "photo" not in json.dumps(s.get("json")))
        await f.evaluate("i=>SuitePhotos.remove([i])", i); await pg.reload(); f = await log(pg); await pg.wait_for_timeout(900)
        ok("and comes back without asking on this device", await f.evaluate("async i=>!!(await SuitePhotos.get(i))", i))

        # in Main: the form, the project page, erasing
        await cc.reload(); await cc.wait_for_timeout(1200); await cc.click("#fab"); await cc.click('[data-cap="log"]'); await cc.set_input_files("#cPhotos input[multiple]", str(tmp / "b.jpg")); await cc.wait_for_timeout(700)
        await cc.fill("#cText", "From Main"); await cc.fill("#cProj", "Lipase MD"); await cc.click("#capGo"); await cc.wait_for_timeout(600)
        ok("photos from Main's form", await cc.evaluate(entries + ".at(-1).photos.length") == 1)
        await cc.evaluate("showProject('lipase md')"); await cc.wait_for_timeout(400); ok("a project page shows its photos", await cc.evaluate("!!document.querySelector('#v-projects .ph-strip .ph-t')"))
        ids = await cc.evaluate(entries + ".flatMap(e=>e.photos||[])"); await cc.evaluate("openWipe()"); await cc.fill("#wpTxt", "ERASE"); await pg.close(); await cc.click('#dlgBody button[type="submit"]'); await cc.wait_for_timeout(150)
        await cc.evaluate("L=>Promise.all(L.map(i=>SuitePhotos.get(i))).then(()=>0,()=>0)", ids); await cc.wait_for_timeout(1800)      # still on screen: the page asks for them once more
        ok("erase everything removes them", await cc.evaluate("(async()=>!(await indexedDB.databases()).some(d=>d.name==='suite-photos')||(await SuitePhotos.stats()).n===0)()")); await c.close()

        # damaged lists
        junk = json.loads(json.dumps(seed)); L = json.loads(junk["researchlog.v1"]) if isinstance(junk["researchlog.v1"], str) else junk["researchlog.v1"]
        for k, v in enumerate([None, 5, "x", {}, [None, 3, "../../x", "p<script>", "pnotthere1"], [["p"]]]):
            if k < len(L["entries"]): L["entries"][k]["photos"] = v
        junk["researchlog.v1"] = json.dumps(L); c, pg = await fresh(junk); f = await log(pg); await unfold(f); await pg.wait_for_timeout(500)
        ok("damaged photo lists do no harm", await f.evaluate("document.querySelectorAll('.entry').length") > 3 and await f.evaluate("document.querySelectorAll('.ph-strip .ph-t').length") <= 1)
        await pg.goto(a.url + "/control-center.html#map"); await pg.wait_for_timeout(900); await c.close()
        await b.close()
    ok("no script errors", not errs, errs[:3]); ok("nothing asked from outside", not outside, outside[:3])
    print("all good" if not BAD[0] else f"{BAD[0]} failed")
    sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://127.0.0.1:8765", help="address of the test server (default %(default)s)")
    ap.add_argument("--seed", default="out/seed.json", help="data to start from (default %(default)s)")
    asyncio.run(main(ap.parse_args()))
