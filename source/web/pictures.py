#!/usr/bin/env python3
"""Pictures of the web app for the guide: the page that installs it, Today and Backup, as on an iPhone, with the demo data of tools/seed.py.

  python web/stage.py && python web/pictures.py --out ../screenshots
"""
import argparse
import asyncio
import json
import os
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "tests"), str(ROOT / "desktop")]
from shots import small  # noqa: E402  fewer colours for a smaller file
from test_github import free  # noqa: E402


async def main(a):
    seed = {**json.load(open(a.seed)), "suite.apps": '{"off":{},"at":1}', "controlcenter.ui": '{"syncNews":1}', "suite.theme": '{"mode":"dark","palette":"orchid","v":2}'}; port = free()
    class H(SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    s = ThreadingHTTPServer(("127.0.0.1", port), partial(H, directory=str(a.app.parent))); threading.Thread(target=s.serve_forever, daemon=True).start(); url = f"http://localhost:{port}/{a.app.name}/"
    async with async_playwright() as p:
        # Chromium, because WebKit without a screen does not draw the frosted glass that Safari does
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None); d = {k: v for k, v in p.devices["iPhone 15"].items() if k not in ("default_browser_type", "viewport", "screen", "device_scale_factor")}
        for name, page, home in (("ios-install", "", False), ("ios-today", "control-center.html#today", True), ("ios-backup", "control-center.html#backup", True)):
            c = await b.new_context(**d, viewport={"width": 412, "height": 915}, device_scale_factor=2, service_workers="block")
            if home: await c.add_init_script("Object.defineProperty(Navigator.prototype,'standalone',{get:()=>true});if(top===window&&location.origin!=='null'){const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]))}" % json.dumps(seed))
            pg = await c.new_page(); await pg.goto(url + page); await pg.wait_for_timeout(1500)
            if name == "ios-backup": await pg.click('[data-op="backup-all"]'); await pg.wait_for_timeout(2500); await pg.evaluate("document.querySelector('.more-d summary').click()"); await pg.wait_for_timeout(4000)
            f = a.out / f"{name}.png"; await pg.screenshot(path=str(f)); small(f); print("saved", f); await c.close()
        await b.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("--app", type=Path, default=ROOT / "dist/app"); ap.add_argument("--out", type=Path, required=True); ap.add_argument("--seed", default=str(ROOT / "out/seed.json")); asyncio.run(main(ap.parse_args()))
