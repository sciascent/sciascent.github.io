#!/usr/bin/env python3
"""Draw the launcher and web-app icons (headless Chrome renders the SVG).

Main carries the SciAscent mark (src/lib/logo.json): a flask that is the snow-capped
summit of a mountain range. Each suite puts its own object in the flask's place (src/lib/suite-marks.json,
drawn by tools/marks.py) over the same range in the suite's colours, so the six icons are one family.
tools/brand.py writes the logo files (mark, wordmark, lockups, suite marks).

  python tools/icons.py --out build/icons
  python tools/icons.py --out build/icons --preview out/icons.png   # also a contact sheet
  python tools/icons.py --out build/icons --one-colour              # every range in the logo's colours
  python tools/icons.py --out build/icons-clear --transparent       # no field, for apk.py --icon-style plain

Writes, in --out:
  android/mipmap-<density>-v4/ic_<suite>_fg.png    adaptive-icon foreground (108 dp canvas, drawn edge to edge)
  android/mipmap-<density>-v4/ic_<suite>_mono.png  themed-icon mask (white on transparent)
  web/<suite-id>-192.png, -512.png, -512-maskable.png
"""
import argparse
import asyncio
import json
import os
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
LOGO = json.loads((ROOT / "src" / "lib" / "logo.json").read_text(encoding="utf-8"))
G1, G2, G3 = LOGO_COLOURS = ("#2EF2FF", "#5B7CFF", "#B44DFF")
MARKS = {"control-center": {"cap": LOGO["cap"], "colours": LOGO_COLOURS},
         **json.loads((ROOT / "src" / "lib" / "suite-marks.json").read_text(encoding="utf-8"))}
ANDROID = {"control-center": "control_center", "lab-notebook": "lab_notebook", "literature-hub": "literature_hub",
           "hpc-workbench": "hpc_workbench", "structure-studio": "structure_studio", "paper-kit": "paper_kit"}
DENS = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
INK = "#F4F6FF"
FG_SCALE = 0.55                             # width of the mark on the 108 dp adaptive canvas: its corners stay inside
                                            # the 72 dp a round launcher shows
CLEAR_SCALE = 0.9                           # without a field the mark fills the canvas (--transparent)
WEB_SCALE = 0.68                            # and on the square web icon


def icon_svg(sid, size, mode, scale, radius=0, colours=None):
    """A mark centred on the dark field ('full'), or alone in white for themed icons ('mono')."""
    m = MARKS[sid]
    c = colours or m["colours"]
    x, y, w, h = LOGO["box"]
    k = size * scale / w
    up = 0.05 * k * w                       # wide at the foot, narrow at the top: raised a little, it sits centred in a round icon
    at = f'transform="translate({size / 2 - k * (x + w / 2):.2f} {size / 2 - k * (y + h / 2) - up:.2f}) scale({k:.4f})"'
    sw = f'stroke-width="{LOGO["stroke"]}" stroke-linejoin="round" fill-rule="evenodd"'
    head = f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
    if mode == "clear":                     # no field: a soft dark edge keeps the white object readable on light wallpapers
        at = f'transform="translate({size / 2 - k * (x + w / 2):.2f} {size / 2 - k * (y + h / 2):.2f}) scale({k:.4f})"'
        return head + (
            f'<defs><linearGradient id="ac" gradientUnits="userSpaceOnUse" x1="13" y1="58" x2="106" y2="76"><stop offset="0" stop-color="{c[0]}"/>'
            f'<stop offset=".48" stop-color="{c[1]}"/><stop offset="1" stop-color="{c[2]}"/></linearGradient>'
            '<filter id="ds" filterUnits="userSpaceOnUse" x="0" y="0" width="122" height="96"><feDropShadow dx="0" dy=".5" stdDeviation="1.5" flood-color="#0B1030" flood-opacity=".6"/></filter></defs>'
            f'<g {at} {sw} filter="url(#ds)"><path d="{m["cap"]}" fill="{INK}" stroke="{INK}"/><path d="{LOGO["range"]}" fill="url(#ac)" stroke="url(#ac)"/><path d="{LOGO["route"]}" fill="{INK}" stroke="none"/></g></svg>')
    if mode == "mono":
        return head + f'<g {at} {sw} fill="#fff" stroke="#fff"><path d="{m["cap"]}"/><path d="{LOGO["cut"]}" stroke="none"/></g></svg>'
    return head + (
        '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A1F36"/><stop offset="1" stop-color="#070912"/></linearGradient>'
        f'<linearGradient id="ac" gradientUnits="userSpaceOnUse" x1="13" y1="58" x2="106" y2="76"><stop offset="0" stop-color="{c[0]}"/>'
        f'<stop offset=".48" stop-color="{c[1]}"/><stop offset="1" stop-color="{c[2]}"/></linearGradient></defs>'
        f'<rect width="{size}" height="{size}" rx="{radius}" fill="url(#bg)"/>'
        f'<g {at} {sw}><path d="{m["cap"]}" fill="{INK}" stroke="{INK}"/><path d="{LOGO["range"]}" fill="url(#ac)" stroke="url(#ac)"/><path d="{LOGO["route"]}" fill="{INK}" stroke="none"/></g></svg>')


async def render(page, svg_text, path, size):
    await page.set_viewport_size({"width": size, "height": size})
    await page.set_content(f'<html><body style="margin:0;background:transparent">{svg_text}</body></html>')
    await page.locator("body > svg").screenshot(path=str(path), omit_background=True)


async def main(a):
    from urllib.parse import quote
    out, colours = Path(a.out), LOGO_COLOURS if a.one_colour else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        page = await b.new_page()
        for sid, an in ANDROID.items():
            for dn, px in DENS.items():
                d = out / "android" / f"mipmap-{dn}-v4"
                d.mkdir(parents=True, exist_ok=True)
                await render(page, icon_svg(sid, px, "clear", CLEAR_SCALE, 0, colours) if a.transparent else icon_svg(sid, px, "full", FG_SCALE, 0, colours), d / f"ic_{an}_fg.png", px)
                await render(page, icon_svg(sid, px, "mono", FG_SCALE), d / f"ic_{an}_mono.png", px)
            w = out / "web"
            w.mkdir(parents=True, exist_ok=True)
            await render(page, icon_svg(sid, 192, "full", WEB_SCALE, 42, colours), w / f"{sid}-192.png", 192)
            await render(page, icon_svg(sid, 512, "full", WEB_SCALE, 112, colours), w / f"{sid}-512.png", 512)
            await render(page, icon_svg(sid, 512, "full", FG_SCALE, 0, colours), w / f"{sid}-512-maskable.png", 512)
        if a.preview:
            # how the launcher shows them: the foreground under a circle and a squircle, and the themed icon
            def cut(sid, mode, shape):
                src = quote(icon_svg(sid, 240, mode, FG_SCALE, 0, colours))
                return (f'<div style="width:160px;height:160px;border-radius:{shape};overflow:hidden;position:relative;background:#2B3550">'
                        f'<img style="position:absolute;left:-40px;top:-40px" width="240" height="240" src="data:image/svg+xml,{src}"></div>')
            cells = "".join('<div style="display:flex;flex-direction:column;gap:14px;align-items:center">'
                            + cut(sid, "full", "50%") + cut(sid, "full", "38px") + cut(sid, "mono", "50%")
                            + f'<span style="font:500 15px system-ui;color:#CCD">{sid}</span></div>' for sid in ANDROID)
            await page.set_viewport_size({"width": 1400, "height": 700})
            await page.set_content(f'<html><body style="margin:0;background:#3A3D4A"><div id="s" style="display:flex;gap:28px;padding:28px;width:max-content">{cells}</div></body></html>')
            await page.wait_for_timeout(300)
            Path(a.preview).parent.mkdir(parents=True, exist_ok=True)
            await page.locator("#s").screenshot(path=str(a.preview))
            print("preview saved to", a.preview)
        await b.close()
    print("icons written to", out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="build/icons", help="output folder (default build/icons)")
    ap.add_argument("--one-colour", action="store_true", help="draw every range in the logo's cyan, blue and violet")
    ap.add_argument("--transparent", action="store_true",
                    help="launcher icons without the dark field, to be packaged with apk.py --icon-style plain (web icons keep it)")
    ap.add_argument("--preview", help="also save a contact sheet (circle, squircle and themed mono) here")
    asyncio.run(main(ap.parse_args()))
