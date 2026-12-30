#!/usr/bin/env python3
"""The disk image: the program beside a link to Applications, on a picture that says what to do. Made on any system.

  python desktop/mac/dmg.py SciAscent.app OUT.dmg --tools DIR

A plain HFS+ volume (mkfs.hfsplus, hfsplus), packed with LZMA (dmg), which every macOS since 10.15 opens.
"""
import argparse
import datetime
import os
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

from ds_store import DSStore
from mac_alias import Alias
from mac_alias.alias import ALIAS_EJECTABLE_DISK, ALIAS_KIND_FILE, TargetInfo, VolumeInfo
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent.parent
NAME, SIZE, APP, LINK = "SciAscent", (640, 440), (172, 176), (468, 176)
SKY = [(0, "#2a3157"), (.34, "#7480ab"), (.62, "#8c8fb8"), (.78, "#6d6796"), (1, "#3a3563")]          # in the middle, behind the names, black and white can both be read: the Finder writes in one or the other
RIDGES = [("#4b4a7c", [(0, .74), (.14, .66), (.27, .72), (.43, .62), (.60, .71), (.78, .64), (1, .73)]), ("#242a52", [(0, .82), (.20, .74), (.38, .81), (.58, .73), (.80, .80), (1, .75)]), ("#0d1226", [(0, .86), (.30, .815), (.55, .85), (.80, .80), (1, .84)])]


def picture(k):
    """the background, k pixels to a point"""
    s = 2; w, h = SIZE[0] * k * s, SIZE[1] * k * s; im = Image.new("RGB", (w, h)); d = ImageDraw.Draw(im); rgb = lambda c: tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))
    for y in range(h):
        t = y / h; i = max(j for j, (p, _) in enumerate(SKY) if p <= t); a = SKY[i]; b = SKY[min(i + 1, len(SKY) - 1)]; f = (t - a[0]) / ((b[0] - a[0]) or 1); d.line([(0, y), (w, y)], fill=tuple(round(p + (q - p) * f) for p, q in zip(rgb(a[1]), rgb(b[1]))))
    for c, pts in RIDGES: d.polygon([(x * w, y * h) for x, y in pts] + [(w, h), (0, h)], fill=c)
    u = k * s; x0, x1, y = 262 * u, 378 * u, APP[1] * u; d.line([(x0, y), (x1 - 8 * u, y)], fill="#ffffff", width=3 * u); d.line([(x1 - 16 * u, y - 13 * u), (x1, y), (x1 - 16 * u, y + 13 * u)], fill="#ffffff", width=3 * u, joint="curve")
    im = im.resize((SIZE[0] * k, SIZE[1] * k), Image.LANCZOS); d = ImageDraw.Draw(im); f = lambda n: face(n * k)
    for y, n, c, t in ((22, 17, "#ffffff", "Drag SciAscent into Applications"), (382, 13, "#ffffff", "The first time, macOS says it cannot check SciAscent. Choose Done, then"), (402, 13, "#ffffff", "System Settings, Privacy & Security, Open Anyway. After that it just opens.")):
        d.text((SIZE[0] * k / 2, y * k), t, font=f(n), fill=c, anchor="mt")
    return im


def face(size):
    """the typeface of the app, unpacked for Pillow"""
    from fontTools.ttLib import TTFont
    t = Path(tempfile.gettempdir()) / "plex-sans-500.ttf"
    if not t.exists(): f = TTFont(ROOT / "src/fonts/plex-sans-latin-500.woff2"); f.flavor = None; f.save(t)
    return ImageFont.truetype(str(t), int(size))


def make(app, out, tools):
    tool = lambda n: next((str(p) for p in Path(tools).rglob(n) if p.is_file() and os.access(p, os.X_OK)), n) if tools else n; run = lambda *a: subprocess.run([str(x) for x in a], check=True, capture_output=True)
    t = Path(tempfile.mkdtemp()); raw = t / "raw.img"; hfs = tool("hfsplus")
    try:
        need = sum(f.stat().st_size + 8192 for f in app.rglob("*") if f.is_file() and not f.is_symlink())
        with open(raw, "wb") as h: h.truncate((need + need // 25 + (24 << 20)) // 4096 * 4096)
        run("mkfs.hfsplus", "-v", NAME, raw)
        with open(raw, "rb") as h: h.seek(1024); head = h.read(512)
        born = datetime.datetime(1904, 1, 1) + datetime.timedelta(seconds=struct.unpack_from(">I", head, 16)[0]); born = born.replace(tzinfo=datetime.timezone.utc); first, = struct.unpack_from(">I", head, 64)
        # the picture, in both sharpnesses. It comes first, so its number in the volume is known
        bg = t / "sky.tiff"; one, two = picture(1), picture(2); two.encoderinfo = {"dpi": (144, 144)}; one.save(bg, dpi=(72, 72), save_all=True, append_images=[two], compression="tiff_lzw")
        run(hfs, raw, "mkdir", "/.background"); run(hfs, raw, "add", bg, "/.background/sky.tiff")
        run(hfs, raw, "mkdir", "/SciAscent.app"); run(hfs, raw, "addall", app, "/SciAscent.app", "--symlinks", "clone_link", "--special-modes", "no")
        link = t / "links"; link.mkdir(); (link / "Applications").symlink_to("/Applications"); run(hfs, raw, "addall", link, "/", "--symlinks", "clone_link", "--special-modes", "no")
        # how the Finder shows it
        alias = Alias(volume=VolumeInfo(NAME, born, b"H+", ALIAS_EJECTABLE_DISK, 0, b"\0\0", posix_path="/Volumes/" + NAME),
                      target=TargetInfo(ALIAS_KIND_FILE, "sky.tiff", first, first + 1, born, b"\0\0\0\0", b"\0\0\0\0", folder_name=".background", cnid_path=[first], carbon_path=f"{NAME}:.background:\0sky.tiff", posix_path="/.background/sky.tiff"))
        ds = t / "DS_Store"
        with DSStore.open(str(ds), "w+") as d:
            d["."]["vSrn"] = ("long", 1)
            d["."]["bwsp"] = {"WindowBounds": "{{300, 220}, {%d, %d}}" % (SIZE[0], SIZE[1] + 28), "ShowStatusBar": False, "ShowTabView": False, "ShowToolbar": False, "ShowPathbar": False, "ShowSidebar": False, "ContainerShowSidebar": False, "PreviewPaneVisibility": False, "SidebarWidth": 180}
            d["."]["icvp"] = {"viewOptionsVersion": 1, "backgroundType": 2, "backgroundImageAlias": alias.to_bytes(), "backgroundColorRed": 1.0, "backgroundColorGreen": 1.0, "backgroundColorBlue": 1.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0, "gridSpacing": 100.0, "arrangeBy": "none", "showIconPreview": False, "showItemInfo": False, "labelOnBottom": True, "textSize": 13.0, "iconSize": 112.0, "scrollPositionX": 0.0, "scrollPositionY": 0.0}
            d["SciAscent.app"]["Iloc"] = APP; d["Applications"]["Iloc"] = LINK
        run(hfs, raw, "add", ds, "/.DS_Store")
        shutil.copyfile(app / "Contents/Resources/SciAscent.icns", t / "v.icns"); run(hfs, raw, "add", t / "v.icns", "/.VolumeIcon.icns"); run(hfs, raw, "attr", "/", "C")
        out.unlink(missing_ok=True); run(tool("dmg"), "--compression", "lzma", "--level", "9", "--run-sectors", "2048", "build", raw, out)
    except subprocess.CalledProcessError as e: raise SystemExit(f"{e.cmd[0]}: {(e.stderr or e.stdout or b'').decode(errors='replace')[-600:]}")
    finally: shutil.rmtree(t, ignore_errors=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("app", type=Path); ap.add_argument("out", type=Path)
    ap.add_argument("--tools", default="", help="folder with hfsplus and dmg, if they are not on the path"); a = ap.parse_args(); make(a.app, a.out, a.tools)
