#!/usr/bin/env python3
"""The names, the icon and what is written about the program in its bundle. package-mac.mjs calls this on its copy of Electron.app.

  python desktop/mac/bundle.py SciAscent.app --version 5.8.0
"""
import argparse
import plistlib
import re
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent.parent
NAME, ID = "SciAscent", "io.researchsuites.sciascent"
LANGS = re.compile(r"^(en|en_GB|pt_PT|pt_BR|es|fr|de|it)\.lproj$")
WHY = {          # what macOS shows when it asks for the first time
    "NSCameraUsageDescription": "To take photos for your research log.",
    "NSDocumentsFolderUsageDescription": "To keep a copy of your automatic backups in Documents/SciAscent.",
    "NSDownloadsFolderUsageDescription": "To save the files you download from SciAscent.",
}
# "Open with" and the icon in the Dock take the same as "Send to" on Windows: pictures and text, for Import. Never by default
TAKES = [("Picture", ["public.image"]), ("Text", ["public.text"])]


def icon(out):
    """the icon on Apple's grid: 824 of 1024 points, with a soft shadow"""
    art = Image.open(ROOT / "brand/sciascent-icon-1024.png").convert("RGBA").resize((824, 824), Image.LANCZOS)
    im = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0)); shade = Image.new("RGBA", im.size, (0, 0, 0, 0))
    shade.paste((0, 0, 0, 90), (100, 112), art.getchannel("A")); im.alpha_composite(shade.filter(ImageFilter.GaussianBlur(14))); im.alpha_composite(art, (100, 100))
    im.save(out, format="ICNS", append_images=[im.resize((k, k), Image.LANCZOS) for k in (16, 32, 64, 128, 256, 512)])


def edit(f, **new):
    p = plistlib.loads(f.read_bytes()); drop = [k for k, v in new.items() if v is None]
    p.update({k: v for k, v in new.items() if v is not None}); [p.pop(k, None) for k in drop]; f.write_bytes(plistlib.dumps(p))


def bundle(app, version):
    c = app / "Contents"
    # the program inside knows its helpers by the name of the bundle
    (c / "MacOS/Electron").rename(c / "MacOS" / NAME)
    for h in sorted((c / "Frameworks").glob("Electron Helper*.app")):
        n = h.stem.replace("Electron", NAME); part = re.search(r"\((\w+)\)", n); (h / "Contents/MacOS" / h.stem).rename(h / "Contents/MacOS" / n)
        edit(h / "Contents/Info.plist", CFBundleName=n, CFBundleDisplayName=n, CFBundleExecutable=n, CFBundleIdentifier=ID + ".helper" + ("." + part[1].lower() if part else ""), CFBundleShortVersionString=version, CFBundleVersion=version)
        h.rename(h.with_name(n + ".app"))
    edit(c / "Info.plist", CFBundleName=NAME, CFBundleDisplayName=NAME, CFBundleExecutable=NAME, CFBundleIdentifier=ID, CFBundleShortVersionString=version, CFBundleVersion=version, CFBundleIconFile=NAME + ".icns",
         NSHumanReadableCopyright="MIT licence", LSApplicationCategoryType="public.app-category.productivity", **WHY,
         CFBundleDocumentTypes=[{"CFBundleTypeName": n, "CFBundleTypeRole": "Viewer", "LSHandlerRank": "Alternate", "LSItemContentTypes": t} for n, t in TAKES],
         ElectronAsarIntegrity=None, NSAppTransportSecurity=None, NSMicrophoneUsageDescription=None, NSAudioCaptureUsageDescription=None, NSBluetoothAlwaysUsageDescription=None, NSBluetoothPeripheralUsageDescription=None)
    # the languages of its few own texts that are likely to be needed
    for d in [*(c / "Resources").glob("*.lproj"), *(c / "Frameworks/Electron Framework.framework/Versions/A/Resources").glob("*.lproj")]:
        if not LANGS.match(d.name): shutil.rmtree(d)
    (c / "Resources/electron.icns").unlink(); (c / "Resources/default_app.asar").unlink(); icon(c / "Resources" / (NAME + ".icns"))
    shutil.copyfile(ROOT / "LICENSE", c / "Resources/LICENSE.txt")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("app", type=Path); ap.add_argument("--version", required=True); a = ap.parse_args(); bundle(a.app, a.version)
