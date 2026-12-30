import os
#!/usr/bin/env python3
"""Open every suite and app in headless Chrome, collect errors, take phone-sized screenshots.

  python tools/check.py --base http://127.0.0.1:8765 --shots out/shots
  python tools/check.py --only lab-notebook:protocols --mode light --palette rhodamine

Seed data (a JSON object of localStorage keys) can be loaded first with --seed FILE.
"""
import argparse
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

SUITES = {
    "lab-notebook": ["log", "ideas", "protocols", "pipelines", "deadlines"],
    "literature-hub": ["papers", "radar", "graph", "citations"],
    "hpc-workbench": ["jobs", "scripts", "bench", "commands", "calc", "assays", "inventory"],
    "structure-studio": ["viewer", "qmmm", "watch"],
    "paper-kit": ["schemes", "plots", "journals"],
}


async def run(a):
    shots = Path(a.shots) if a.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    seed = json.loads(Path(a.seed).read_text()) if a.seed else {}
    init = {"suite.apps": json.dumps({"off": {x: 1 for x in a.off.split(",") if x}, "at": 1}),
            "suite.theme": json.dumps({"mode": a.mode, "palette": a.palette, "v": 2})}
    init.update({k: (v if isinstance(v, str) else json.dumps(v)) for k, v in seed.items()})
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx = await b.new_context(viewport={"width": a.width, "height": a.height}, device_scale_factor=a.scale,
                                  reduced_motion="reduce" if a.still else "no-preference")
        await ctx.add_init_script("""(()=>{try{if(window.top!==window)return;const s=%s;
          if(!sessionStorage.getItem('__seeded')){for(const k in s)localStorage.setItem(k,s[k]);sessionStorage.setItem('__seeded','1')}}catch(e){}})()""" % json.dumps(init))
        page = await ctx.new_page()
        where = {"v": ""}
        page.on("console", lambda m: m.type in ("error",) and errors.append(f"[{where['v']}] console: {m.text[:400]}"))
        page.on("pageerror", lambda e: errors.append(f"[{where['v']}] pageerror: {str(e)[:400]}"))
        targets = []
        if a.only:
            for t in a.only.split(","):
                s, _, app = t.partition(":")
                targets.append((s, app or None))
        else:
            targets = [("control-center", None)] + [(s, x) for s in SUITES for x in SUITES[s]]
        for s, app in targets:
            where["v"] = f"{s}#{app}" if app else s
            url = f"{a.base}/{s}.html" + (f"#{app}" if app else "")
            await page.goto(url)
            await page.wait_for_timeout(a.wait)
            if app:
                await page.evaluate(f"location.hash='{app}'")
                await page.wait_for_timeout(a.wait)
            if shots:
                await page.screenshot(path=str(shots / f"{s}{'-' + app if app else ''}.png"))
        await b.close()
    for e in errors:
        print(e)
    print(f"{len(errors)} errors")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--off", default="", help="apps that are switched off, separated by commas")
    ap.add_argument("--mode", default="dark", choices=["dark", "light"])
    ap.add_argument("--palette", default="cherenkov")
    ap.add_argument("--only", help="suite[:app],... to check")
    ap.add_argument("--shots", help="folder for screenshots")
    ap.add_argument("--seed", help="JSON file of localStorage keys to load first")
    ap.add_argument("--width", type=int, default=412)
    ap.add_argument("--height", type=int, default=915)
    ap.add_argument("--scale", type=float, default=2)
    ap.add_argument("--wait", type=int, default=900, help="ms to wait after each load")
    ap.add_argument("--still", action="store_true", help="reduced motion")
    asyncio.run(run(ap.parse_args()))


if __name__ == "__main__":
    main()
