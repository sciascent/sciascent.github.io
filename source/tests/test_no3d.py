#!/usr/bin/env python3
"""The structure viewer and QM/MM in a browser without 3D graphics (WebGL): nothing is drawn, everything else works, and the page says so.

  python tools/serve.py --root dist/site ... --port 8765 &   python tests/test_no3d.py [chromium|webkit]"""
import asyncio
import os
import re
import sys
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright

R = Path(__file__).resolve().parent.parent
BASE = os.environ.get("BASE", "http://127.0.0.1:8765")
PDB = R / "tools/data/1HVR.pdb"
OFF = """(()=>{for(const P of [HTMLCanvasElement.prototype,window.OffscreenCanvas&&OffscreenCanvas.prototype]) if(P){const g=P.getContext; P.getContext=function(k,...a){if(!/webgl/.test(k)) return g.call(this,k,...a); this.dispatchEvent(Object.assign(new Event('webglcontextcreationerror'),{statusMessage:'switched off for the test'})); return null}}})()"""
BAD = 0


def ok(what, good, more=""):
    global BAD
    BAD += not good
    print(("ok   " if good else "FAIL ") + what + ("" if good else f"   {str(more)[:400]}"), flush=True)


async def main():
    kind = sys.argv[1] if len(sys.argv) > 1 else "chromium"
    async with async_playwright() as p:
        for off in (True, False):
            print("--- without 3D" if off else "--- with 3D")
            c = await getattr(p, kind).launch_persistent_context(tempfile.mkdtemp(), viewport={"width": 1200, "height": 860}, args=["--enable-unsafe-swiftshader"] if kind == "chromium" else [])
            await c.add_init_script("if(top===window&&location.protocol.startsWith('http'))localStorage.setItem('suite.apps','{\"off\":{},\"at\":1}')")
            if off: await c.add_init_script(OFF)
            pg = await c.new_page(); errs = []; pg.on("pageerror", lambda e: "access control" in str(e) or errs.append(str(e)[:200]))
            async def go(app):
                await pg.goto("about:blank"); await pg.goto(f"{BASE}/structure-studio.html#{app}"); await pg.wait_for_timeout(2500); return next(f for f in pg.frames if f.parent_frame)
            errs.clear(); f = await go("viewer")
            await f.locator("button:visible", has_text="Find online or paste").first.click(); await pg.wait_for_timeout(500); ok("Find online opens its panel", await f.locator("input[placeholder*='1LYZ']").is_visible())
            asked = []; pg.on("request", lambda r: asked.append(r.url)); await f.locator("input[placeholder*='1LYZ']").fill("1HVR"); await f.locator("button:visible", has_text="Find").last.click(); await pg.wait_for_timeout(1500); ok("and asks for the structure", any("1hvr" in u.lower() for u in asked), asked[:4])
            await pg.keyboard.press("Escape"); f = await go("viewer")
            async with pg.expect_file_chooser(timeout=5000) as fc: await f.locator("button:visible", has_text="Open a file").first.click()
            await (await fc.value).set_files(str(PDB)); await pg.wait_for_timeout(5000); t = await f.evaluate("document.body.innerText"); ok("a file opens", "1,890 atoms, 199 residues, 2 chains" in t, t[:200])
            note = await f.evaluate("(()=>{const n=document.querySelector('.noglass');return n&&n.offsetHeight?n.innerText.replace(/\\s+/g,' '):''})()"); ok("the page says why there is no picture, and the reason" if off else "and nothing is said about 3D", ("No 3D graphics here" in note and "switched off for the test" in note) if off else not note, note)
            if kind == "chromium" or off: await pg.screenshot(path=f"/tmp/no3d-{kind}-{'off' if off else 'on'}.png")
            await f.locator("button:visible", has_text="Sequence").last.click(); await pg.wait_for_timeout(700); q = await f.evaluate("document.body.innerText.replace(/\\s+/g,'')"); ok("the sequence is there", "PQVTLWQRPLVTIKIGG" in q, q[-300:])
            f = await go("qmmm")
            async with pg.expect_file_chooser(timeout=5000) as fc: await f.locator("button:visible", has_text=re.compile("Open a |Choose a file")).first.click()
            await (await fc.value).set_files(str(PDB)); await pg.wait_for_timeout(5000); t = await f.evaluate("document.body.innerText"); ok("QM/MM opens a file too", "atoms" in t and "1HVR" in t, t[:200])
            ok("no script errors", not errs, errs[:3]); await c.close()
    print("all good" if not BAD else f"{BAD} failed"); return BAD


raise SystemExit(asyncio.run(main()))
