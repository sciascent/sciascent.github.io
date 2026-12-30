#!/usr/bin/env python3
"""Pictures of the computer app for the guide: whole windows, with the demo data of tools/seed.py.

  python desktop/shots.py --electron PATH/electron --out DIR [--user NAME]       takes the same options as tests/test_desktop.py
  python desktop/shots.py --electron PATH/electron --out DIR --mac               the one of the Mac app, from build/desktop/app-mac
"""
import argparse
import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "tests"), str(ROOT / "tools")]
from github_stub import KEYS, Hub  # noqa: E402
from test_desktop import FULL, Desk, connect, until  # noqa: E402

SIZE = (1360, 860)
# the buttons Windows draws in the corner, where this system draws none in a picture of the page
BUTTONS = """()=>{const d=document.createElement('div');d.style.cssText='position:fixed;top:0;right:0;height:38px;z-index:99;display:flex;pointer-events:none';d.innerHTML=['M4 8h9','M4.5 4.5h8v8h-8z','M4.500 4.500l8 8M12.500 4.500l-8 8'].map(p=>`<svg width="46" height="38" viewBox="-14.500 -10.500 46 38" fill="none" stroke="var(--t-muted)" stroke-width="1"><path d="${p}"/></svg>`).join('');document.body.append(d)}"""

MAC_BUTTONS = """()=>{const d=document.createElement('div');d.style.cssText='position:fixed;top:12px;left:14px;z-index:99;display:flex;gap:8px;pointer-events:none';d.innerHTML=['#ff5f57','#febc2e','#28c840'].map(c=>`<i style="width:14px;height:14px;border-radius:50%;background:${c}"></i>`).join('');document.body.append(d)}"""


def small(f):
    """fewer colours for a smaller file, unless that would lose one: small bright icons on a dark page"""
    im = Image.open(f).convert("RGB"); q = im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    lost = max(hi for _, hi in ImageChops.difference(im.reduce(4), q.convert("RGB").reduce(4)).getextrema())
    (q if lost < 60 else im).save(f, optimize=True)


async def main(a):
    tmp = tempfile.mkdtemp(prefix="sciascent-shot-"); Path(tmp).chmod(0o755); D = Desk(a, tmp + "/pc"); a.out.mkdir(parents=True, exist_ok=True); seed = json.load(open(a.seed)); hub = Hub(tmp + "/hub")
    if a.mac:
        from test_mac import as_mac
        a.app = as_mac(a.app, Path(tmp) / "app"); subprocess.run(["chmod", "-R", "a+rX", tmp])
    async with async_playwright() as pw:
        try:
            pg = await D.start(pw); s = await pg.context.new_cdp_session(pg)
            await s.send("Emulation.setDeviceMetricsOverride", {"width": SIZE[0], "height": SIZE[1], "deviceScaleFactor": 1.5, "mobile": False})
            await pg.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.setItem('controlcenter.ui',JSON.stringify({syncNews:1}))}", {**seed, "suite.apps": '{"off":{},"at":1}'})

            async def gh(route):
                q = route.request; h = await q.all_headers(); code, head, body = await asyncio.get_event_loop().run_in_executor(None, hub.answer, q.method, q.url, h, q.post_data_buffer); await route.fulfill(status=code, headers=head, body=body)
            await pg.route("https://api.github.com/**", gh)

            async def shot(name):
                await pg.evaluate("document.querySelectorAll('.toast,.bk-toast,.sx-toast').forEach(t=>t.classList.remove('show','on'))"); await pg.evaluate(MAC_BUTTONS if a.mac else BUTTONS); await pg.wait_for_timeout(500)
                f = a.out / f"{name}.png"; await pg.screenshot(path=str(f)); small(f) if a.small else None; print("saved", f)

            async def to(page, ms=2500): await pg.evaluate("u=>{location.href=u}", page); await pg.wait_for_timeout(ms)
            if a.mac: await to("control-center.html?x#today"); await shot("mac-today"); return
            await to("control-center.html?x#backup"); await connect(pg, list(KEYS)[0]); await until(pg, "GH.state()&&GH.state().sync.at>0&&!GHB", 30000); await pg.evaluate("GH.renameDevice('Windows PC (OFFICE)')"); await pg.evaluate("sweep(true)"); await pg.wait_for_timeout(1500)
            head = hub.git(FULL, "rev-parse", "main").decode().strip(); dv = json.loads(hub.text(FULL, "Sync/devices.json")); me = next(iter(dv)); now = dv[me]["at"]
            t = hub.tree(FULL, head, [dict(path="Sync/devices.json", mode="100644", content=json.dumps({me: {**dv[me], "name": "Windows PC (OFFICE)"}, "ph": {"name": "Pixel 9", "kind": "phone", "at": now - 3 * 60000}}))]); hub.git(FULL, "update-ref", "refs/heads/main", hub.commit(FULL, "x", t, [head])); await pg.evaluate("GH.sync(true).then(()=>refresh(false))"); await pg.wait_for_timeout(1500)
            await pg.evaluate("document.querySelector('#ghCard').scrollIntoView({block:'start'});document.querySelector('#scroller').scrollTop-=110"); await shot("pc-sync")
            await to("control-center.html?x#today"); await shot("pc-today")
            await to("control-center.html?x#projects"); await pg.evaluate("UI.set('proj',MAPKEY);show('projects')"); await pg.wait_for_timeout(4500); await shot("pc-map")
            await to("literature-hub.html?x#graph", 4500); await pg.click("#nav .hub"); await pg.wait_for_timeout(600); await shot("pc-apps")
            await to("structure-studio.html#viewer"); await pg.evaluate("t=>SuiteStructures.keep({name:'1HVR',text:t})", Path(a.pdb).read_text()); sid = await pg.evaluate("SuiteStructures.lib().items.find(x=>x.name==='1HVR').id"); await pg.evaluate(f"SuiteLink.go('viewer',{{load:'kept:{sid}'}})"); await pg.wait_for_timeout(6000); await shot("pc-viewer")
        finally:
            D.stop(); shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--electron", type=Path, required=True, help="the electron program for this system"); ap.add_argument("--app", type=Path); ap.add_argument("--mac", action="store_true"); ap.add_argument("--out", type=Path, required=True, help="folder for the pictures")
    ap.add_argument("--user", default="", help="run the program as this user"); ap.add_argument("--seed", default=str(ROOT / "out/seed.json")); ap.add_argument("--pdb", default=str(ROOT / "tools/data/1HVR.pdb")); ap.add_argument("--small", action="store_true", help="256 colours, for the web")
    a = ap.parse_args(); a.app = a.app or ROOT / "build/desktop" / ("app-mac" if a.mac else "app"); asyncio.run(main(a))
