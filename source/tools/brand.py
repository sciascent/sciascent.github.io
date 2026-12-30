#!/usr/bin/env python3
"""Write the SciAscent logo files from the geometry in src/lib/logo.json.

  python tools/brand.py --out brand
  python tools/brand.py --out brand --png-width 2400 --preview out/brand.png

Writes, in --out:
  sciascent-mark.svg / -light.svg / -mono.svg      the mark alone (for dark, for light, one colour)
  sciascent-logo.svg / -light.svg / -mono.svg      mark and name side by side, the name as outlines
  sciascent-logo-stacked.svg / -light.svg          mark above the name
  sciascent-icon-1024.png                          the app icon, square with round corners
  suites/<suite>.svg / -light.svg / -mono.svg     the five suite marks, and suites/<suite>-icon-1024.png
  and a transparent PNG of the mark and of each logo (--png-width, 0 for none)

The name is set in IBM Plex Sans (the app's typeface), "Sci" in semibold and "Ascent" in regular, and
converted to outlines, so the files look the same without the font. Needs fonttools and brotli.
"""
import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from icons import LOGO, LOGO_COLOURS, MARKS, icon_svg  # noqa: E402

SUITES = [s for s in MARKS if s != "control-center"]
THEMES = {"": ("#F4F6FF", None), "-light": ("#161B33", None), "-mono": ("currentColor", "currentColor")}


def word(text, weight, size, x0, tracking=-0.012):
    """Outlines of a word: (path data, end x). Baseline at y = 0."""
    f = TTFont(ROOT / "src" / "fonts" / f"plex-sans-latin-{weight}.woff2")
    gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm
    k, x, d = size / upm, x0, []
    for ch in text:
        g = gs[cmap[ord(ch)]]
        pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        g.draw(TransformPen(pen, (k, 0, 0, -k, x, 0)))
        d.append(pen.getCommands())
        x += g.width * k + tracking * size
    return "".join(d), x - tracking * size


def mark(ink, flat, suite="control-center", sid="r"):
    c = MARKS[suite]["colours"]
    fill = flat or f"url(#{sid})"
    s = f'stroke-width="{LOGO["stroke"]}" stroke-linejoin="round" fill-rule="evenodd"'
    defs = "" if flat else (
        f'<defs><linearGradient id="{sid}" gradientUnits="userSpaceOnUse" x1="13" y1="58" x2="106" y2="76"><stop offset="0" stop-color="{c[0]}"/>'
        f'<stop offset=".48" stop-color="{c[1]}"/><stop offset="1" stop-color="{c[2]}"/></linearGradient></defs>')
    if flat:                                # one colour: the ascent line is left open in the mountains
        return "", f'<g {s}><path d="{MARKS[suite]["cap"]}" fill="{ink}" stroke="{ink}"/><path d="{LOGO["cut"]}" fill="{ink}" stroke="none"/></g>'
    return defs, (f'<g {s}><path d="{MARKS[suite]["cap"]}" fill="{ink}" stroke="{ink}"/><path d="{LOGO["range"]}" fill="{fill}" stroke="{fill}"/>'
                  f'<path d="{LOGO["route"]}" fill="{ink}" stroke="none"/></g>')


def files():
    x, y, w, h = LOGO["box"]
    out = {}
    for suf, (ink, flat) in THEMES.items():
        defs, m = mark(ink, flat)
        head = lambda vb, t: f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="SciAscent"><title>{t}</title>'
        out[f"sciascent-mark{suf}.svg"] = head(f"{x:g} {y:g} {w:g} {h:g}", "SciAscent") + defs + m + "</svg>\n"
        for suite in SUITES:                # the same mark with the suite's object as the summit
            sdefs, sm = mark(ink, flat, suite)
            out[f"suites/{suite}{suf}.svg"] = head(f"{x:g} {y:g} {w:g} {h:g}", suite.replace("-", " ").capitalize()) + sdefs + sm + "</svg>\n"
        # side by side: the name stands on the same ground as the mountains
        size, base, x0 = 58, 81.8, x + w + 17
        a, x1 = word("Sci", 600, size, x0)
        b, x2 = word("Ascent", 400, size, x1)
        name = f'<path transform="translate(0 {base})" d="{a}{b}" fill="{ink}"/>'
        out[f"sciascent-logo{suf}.svg"] = head(f"{x:g} {y:g} {x2 - x + 1:.1f} {h + 14:g}", "SciAscent") + defs + m + name + "</svg>\n"
        if suf != "-mono":
            size = 34
            a, x1 = word("Sci", 600, size, 0)
            b, x2 = word("Ascent", 400, size, x1)
            width = max(w, x2) + 4
            cx = x + w / 2
            name = f'<path transform="translate({cx - x2 / 2:.2f} 119)" d="{a}{b}" fill="{ink}"/>'
            out[f"sciascent-logo-stacked{suf}.svg"] = head(f"{cx - width / 2:.1f} {y:g} {width:.1f} 116", "SciAscent") + defs + m + name + "</svg>\n"
    return out


async def main(a):
    out = Path(a.out)
    (out / "suites").mkdir(parents=True, exist_ok=True)
    fs = files()
    for n, s in fs.items():
        (out / n).write_text(s, encoding="utf-8")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        page = await b.new_page()

        async def shot(svg, path, w, h):
            await page.set_viewport_size({"width": w, "height": h})
            await page.set_content(f'<body style="margin:0;background:transparent;color:#161B33"><style>svg{{display:block;width:{w}px;height:{h}px}}</style>{svg}</body>')
            await page.screenshot(path=str(path), omit_background=True)

        await shot(icon_svg("control-center", 1024, "full", 0.68, 226), out / "sciascent-icon-1024.png", 1024, 1024)
        for suite in SUITES:
            await shot(icon_svg(suite, 1024, "full", 0.68, 226), out / "suites" / f"{suite}-icon-1024.png", 1024, 1024)
        if a.png_width:
            for n, s in fs.items():
                if n.startswith("suites/"):
                    continue
                vb = [float(v) for v in s.split('viewBox="')[1].split('"')[0].split()]
                w = a.png_width if "-logo" in n and "stacked" not in n else a.png_width // 2
                await shot(s, out / n.replace(".svg", ".png"), w, round(w * vb[3] / vb[2]))
        if a.preview:
            from base64 import b64encode
            img = lambda n, h: f'<img height="{h}" src="data:image/svg+xml;base64,{b64encode(fs[n].encode()).decode()}">'
            ic = b64encode((out / "sciascent-icon-1024.png").read_bytes()).decode()
            cell = lambda bg, x: f'<div style="background:{bg};display:grid;place-items:center;border-radius:24px;padding:48px">{x}</div>'
            await page.set_viewport_size({"width": 1240, "height": 760})
            await page.set_content('<body style="margin:0;background:#23262F"><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:20px">'
                                   + cell("#070912", img("sciascent-logo.svg", 118)) + cell("#F4F6FC", img("sciascent-logo-light.svg", 118))
                                   + cell("#11141F", f'<img height="240" src="data:image/png;base64,{ic}">')
                                   + cell("#FFFFFF", img("sciascent-logo-stacked-light.svg", 240)) + "</div></body>")
            await page.wait_for_timeout(200)
            Path(a.preview).parent.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=a.preview, clip={"x": 0, "y": 0, "width": 1240, "height": 630})
        await b.close()
    print(f"{sum(p.is_file() for p in out.rglob('*'))} files in {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="brand", help="output folder (default brand)")
    ap.add_argument("--png-width", type=int, default=2400, help="width of the logo PNGs in pixels, 0 for none (default 2400)")
    ap.add_argument("--preview", help="also save a sheet with the logo on dark and light")
    asyncio.run(main(ap.parse_args()))
