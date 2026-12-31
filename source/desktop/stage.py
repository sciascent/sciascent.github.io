#!/usr/bin/env python3
"""Put the program folder of the computer app together: desktop/app, the built pages and the icons.

  python build.py && python desktop/stage.py            # writes build/desktop/app, for Windows (and to try it on any system)
  python build.py && python desktop/stage.py --mac      # writes build/desktop/app-mac
  ELECTRON build/desktop/app [--data DIR]               # runs it from there, on any system Electron runs on
"""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from fit import fit  # noqa: E402
SUITES = ["control-center", "lab-notebook", "literature-hub", "hpc-workbench", "structure-studio", "paper-kit"]
# for a browser's own installation of the pages; the program has no use for them
SKIP = {"suite-sw.js", "index.html", "structure-watcher.html"}

# what the pages say on a Mac instead (tools/fit.py)
MAC = [
    ("suite-photos.js", "or Windows does not allow it (Settings, Privacy, Camera).", "or macOS does not allow it (System Settings, Privacy & Security, Camera)."),
    ("control-center.html", "SciAscent now also runs on Windows, and your devices", "SciAscent runs on phones and computers, and your devices"),
    ("paper-kit.html", "copy with Ctrl+C", "copy with \u2318C"),
    ("paper-kit.html", "Undo (Ctrl+Z)", "Undo (\u2318Z)"),
    ("paper-kit.html", "Redo (Ctrl+Y)", "Redo (\u2318Y)"),
    ("paper-kit.html", "\\u003ckbd>Ctrl\\u003c/kbd>+\\u003ckbd>Z\\u003c/kbd>", "\\u003ckbd>\u2318\\u003c/kbd>+\\u003ckbd>Z\\u003c/kbd>"),
]


# a version that only the Mac app had, after the one of all: 5.8.1 brought back its 3D graphics
ONLY_MAC = {"5.8.0": "5.8.1"}


def version(mac=False):
    v = re.search(r'^VERSION = "([\d.]+)"', (ROOT / "build.py").read_text(encoding="utf-8"), re.M).group(1)
    return ONLY_MAC.get(v, v) if mac else v


def icons(out):
    """Windows icons with every size drawn from the large picture, and a PNG for other systems."""
    out.mkdir(parents=True, exist_ok=True)
    for s in SUITES:
        im = Image.open(ROOT / "src/static/icons" / f"{s}-512.png").convert("RGBA")
        box = im.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()          # the web icon has room around it
        im = im.crop(box); n = max(im.size); sq = Image.new("RGBA", (n, n), (0, 0, 0, 0)); sq.paste(im, ((n - im.width) // 2, (n - im.height) // 2))
        pic = lambda k: sq.resize((k, k), Image.LANCZOS)
        pic(256).save(out / f"{s}.ico", sizes=[(k, k) for k in (16, 20, 24, 32, 40, 48, 64, 128, 256)], append_images=[pic(k) for k in (16, 20, 24, 32, 40, 48, 64, 128)])
        pic(256).save(out / f"{s}.png")


def stage(site, out, mac=False):
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "desktop/app", out)
    shutil.copytree(site, out / "site", ignore=lambda d, names: [n for n in names if n in SKIP or n.endswith(".webmanifest")])
    if mac:          # its icon is in the bundle (package_mac.py)
        fit(out / "site", MAC + [("control-center.html", f"Version {version()}<", f"Version {version(True)}<")], ROOT / "desktop/mac/pages.js")
    else:
        icons(out / "icons")
    p = out / "package.json"; j = json.loads(p.read_text()); j["version"] = version(mac); p.write_text(json.dumps(j, indent=1) + "\n")
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", type=Path, default=ROOT / "dist/site", help="the built pages (default %(default)s)")
    ap.add_argument("--mac", action="store_true", help="for macOS: the pages fitted to a Mac")
    ap.add_argument("--out", type=Path, help="output folder (default build/desktop/app, or build/desktop/app-mac)")
    a = ap.parse_args(); print(stage(a.site, a.out or ROOT / "build/desktop" / ("app-mac" if a.mac else "app"), a.mac))
