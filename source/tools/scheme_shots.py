#!/usr/bin/env python3
"""Phone screenshots of one page in every colour scheme (each palette, dark and light), cropped to
the header, plus a contact sheet of all of them. Uses the demo data from tools/seed.py.

  python tools/scheme_shots.py --out out/schemes --base http://127.0.0.1:8765
  python tools/scheme_shots.py --page "hpc-workbench.html#calc" --crop 700 --sheet out/schemes-calc.png
"""
import argparse
import asyncio
import json
import os
from pathlib import Path

from playwright.async_api import async_playwright

PALETTES = ["cherenkov", "rhodamine", "fluorescein", "cy5", "dapi", "aurora", "orchid", "ocean", "forest", "ember", "graphite"]


async def main(a):
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    seed = json.loads(Path(a.seed).read_text())
    files = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for pal in a.palettes:
            for mode in ("dark", "light"):
                s = dict(seed)
                s["suite.theme"] = json.dumps({"mode": mode, "palette": pal, "v": 2})
                c = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=a.scale, reduced_motion="reduce")
                await c.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;"
                                        "for(const k in s)localStorage.setItem(k,s[k]);sessionStorage.s=1}}catch(e){}" % json.dumps(s))
                pg = await c.new_page()
                await pg.goto(f"{a.base}/{a.page}")
                await pg.wait_for_timeout(a.wait)
                f = out / f"{pal}-{mode}.png"
                await pg.screenshot(path=str(f), clip={"x": 0, "y": 0, "width": 412, "height": a.crop})
                files.append((pal, mode, f))
                print("saved", f.name)
                await c.close()
        await b.close()
    if a.sheet:
        from PIL import Image
        ims = [Image.open(f) for _, _, f in files]
        w, h = ims[0].size
        cols = 4
        rows = (len(ims) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * w + (cols + 1) * 12, rows * h + (rows + 1) * 12), "#7A7A80")
        for i, im in enumerate(ims):
            r, c = divmod(i, cols)
            sheet.paste(im, (12 + c * (w + 12), 12 + r * (h + 12)))
        Path(a.sheet).parent.mkdir(parents=True, exist_ok=True)
        sheet.save(a.sheet)
        print("sheet saved to", a.sheet)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="out/schemes", help="folder for the single screenshots (default out/schemes)")
    ap.add_argument("--base", default="http://127.0.0.1:8765", help="where tools/serve.py serves dist/site")
    ap.add_argument("--seed", default="out/seed.json", help="demo data from tools/seed.py")
    ap.add_argument("--page", default="control-center.html#today", help="page to shoot (default Main's Today)")
    ap.add_argument("--crop", type=int, default=560, help="height of the header crop in px (default 560)")
    ap.add_argument("--scale", type=float, default=2, help="device pixels per px (default 2)")
    ap.add_argument("--wait", type=int, default=1400, help="ms to wait after loading (default 1400)")
    ap.add_argument("--palettes", nargs="+", default=PALETTES, help="palettes to shoot (default all ten)")
    ap.add_argument("--sheet", help="also write a contact sheet of all screenshots here")
    asyncio.run(main(ap.parse_args()))
