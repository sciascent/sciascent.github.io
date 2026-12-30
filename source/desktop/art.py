#!/usr/bin/env python3
"""The pictures of the installer: its icon, the strip at the top and the side of the first and last page, from the logo and the backdrop's colours."""
import argparse
import shutil
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RIDGES = [("#241433", [(0, .60), (.18, .50), (.30, .57), (.48, .40), (.66, .52), (.82, .45), (1, .55)]), ("#141b3d", [(0, .72), (.22, .60), (.40, .70), (.62, .55), (.80, .68), (1, .60)]), ("#0c2438", [(0, .84), (.28, .72), (.52, .82), (.78, .70), (1, .80)]), ("#081a26", [(0, .93), (.35, .85), (.65, .92), (1, .84)])]


def main():
    ap = argparse.ArgumentParser(description=__doc__); ap.add_argument("--out", type=Path, default=ROOT / "build/desktop/art"); a = ap.parse_args(); a.out.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "build/desktop/app/icons/control-center.ico", a.out / "setup.ico"); mark = Image.open(ROOT / "brand/sciascent-mark.png").convert("RGBA"); mark = mark.crop(mark.getbbox())
    k = 2; w, h = 164 * 2 * k, 314 * 2 * k; im = Image.new("RGB", (w, h)); d = ImageDraw.Draw(im)
    for y in range(h): t = y / h; d.line([(0, y), (w, y)], fill=tuple(int(p + (q - p) * t) for p, q in zip((5, 6, 11), (13, 16, 38))))
    for c, pts in RIDGES: d.polygon([(x * w, y * h) for x, y in pts] + [(w, h), (0, h)], fill=c)
    m = mark.resize((int(w * .56), int(w * .56 * mark.height / mark.width)), Image.LANCZOS); im.paste(m, ((w - m.width) // 2, int(h * .14)), m); im.resize((w // k, h // k), Image.LANCZOS).save(a.out / "side.bmp")
    im = Image.new("RGB", (600, 228), "#ffffff"); dark = Image.open(ROOT / "brand/sciascent-mark-light.png").convert("RGBA"); dark = dark.crop(dark.getbbox()); m = dark.resize((int(170 * dark.width / dark.height), 170), Image.LANCZOS); im.paste(m, (600 - m.width - 30, 29), m); im.resize((300, 114), Image.LANCZOS).save(a.out / "header.bmp")


if __name__ == "__main__":
    main()
