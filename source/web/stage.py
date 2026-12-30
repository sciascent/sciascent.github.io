#!/usr/bin/env python3
"""Put the web app for iPhone and iPad together: the built pages, fitted to it, with what makes them an app of their own.

  python build.py && python web/stage.py               # writes dist/app
  python -m http.server 8080 -d dist                   # and http://localhost:8080/app/ tries it on this computer

dist/app is a folder of plain files. It goes on a web server with https, on GitHub Pages as the folder app/ of the guide's repository, and
that address is the app: people open it in Safari and add it to the Home Screen. Everything in it is relative, so the folder can be anywhere, but
once people have installed it the address must not change: an installed app, and all that was written in it, belongs to that address.
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
import build  # noqa: E402
from fit import fit  # noqa: E402

PAGES = ["control-center.html"] + [s["id"] + ".html" for s in build.SUITES]
HOSTS = r"(github\.io|gitlab\.io|netlify\.app|pages\.dev|vercel\.app|codeberg\.page)$/i.test(location.hostname);"

# what the pages say or do here instead (tools/fit.py)
EDITS = [
    # the backups are answered by web.js, wherever the pages are
    ("control-center.html", r"const STATIC_HOST=/(^|\.)" + HOSTS, "const STATIC_HOST=false;"),
    *[(s["id"] + ".html", r'const STATIC_HOST=location.protocol==="file:"||/(^|\.)' + HOSTS, "const STATIC_HOST=false;") for s in build.SUITES],
    # they are inside the app, and go with it
    ("control-center.html", 'Files go to <code class="mono" style="font-size:.82rem">${esc(SRV.dir||"the suites folder")}</code>${SRV.keep?`, keeping ${SRV.keep} per app`:SRV.keep===0?", keeping all":""}.</p>',
     'Dated copies are kept inside the app, the last ${SRV.keep} of each. They are for going back to an earlier day. A copy outside the app is <b>Download as one file</b> (save it in Files or iCloud Drive), or GitHub.</p>'),
    ("control-center.html", """<p style="margin:0">Each app is saved as <code class="mono">${esc(todayStr())}_suite_app.json</code> next to the suites, the same files each suite writes from its Apps button, so either side can restore them. The single download also keeps each app's backup reminders and suite settings, and works without the server.</p>""",
     """<p style="margin:0">The single download holds every app, with its reminders and settings, and restores here or on any other device.</p>"""),
    ("control-center.html", '(SuiteHost.desk?"Your data stays in your user folder on this computer, also when the app is updated.":"Your data stays inside this app until you uninstall it.")+" With automatic backups on, every suite also keeps dated copies in "+(SRV.dir||"Documents/SciAscent")+", which survive an uninstall and restore with Restore, A file.";',
     '"Your data stays inside this app, also when it is updated. Deleting it from the Home Screen deletes the data and the dated copies. For a copy outside, use Backup, Download as one file, or connect GitHub.";'),
    ("control-center.html", '''Backup files already saved${SuiteHost.app?` in ${esc(SRV.dir||"Documents/SciAscent")}${SuiteHost.phone?", pictures you took that are in the gallery,":""}`:""}${GH.state()?" and the repository on GitHub, with your other devices,":""} are not touched.''',
     '''The dated backups go too, because they are inside the app. Files you saved outside it${GH.state()?" and the repository on GitHub, with your other devices,":""} are not touched.'''),
    ("control-center.html", "Reading text needs a newer Android System WebView (Play Store).", "Reading text needs iOS 16.4 or later."),
    ("control-center.html", "SciAscent now also runs on Windows, and your devices", "SciAscent runs on phones and computers, and your devices"),
    ("suite-github.js", '{ kind: "browser", name: "Browser" }', 'window.SuiteHost.device'),
]
# not a part of the app here: the watcher on its own, and what the pages have for a browser's own installation
SKIP = {"structure-watcher.html", "suite-sw.js", "index.html", "THIRD_PARTY_NOTICES.md"}

# the screens of iPhones and iPads in points, and how many pixels a point has: for the picture that is there while the app starts. iOS takes only
# one that fits exactly; on a newer device that is not on the list the screen is empty for that moment
PHONES = [(375, 667, 2), (375, 812, 3), (390, 844, 3), (393, 852, 3), (402, 874, 3), (414, 896, 2), (414, 896, 3), (420, 912, 3), (428, 926, 3), (430, 932, 3), (440, 956, 3)]
PADS = [(744, 1133, 2), (768, 1024, 2), (810, 1080, 2), (820, 1180, 2), (834, 1112, 2), (834, 1194, 2), (834, 1210, 2), (1024, 1366, 2), (1032, 1376, 2)]


def blur(out):
    """Safari before iOS 18 knows the frosted glass only under its old name, and not with a variable in it: there the numbers themselves are written"""
    css = (ROOT / "src/glass.css").read_text(encoding="utf-8"); n = 0
    for v in ("--g-blur", "--n-blur"):
        value = re.search(v + r":(blur\([^;}]*)", css)[1]
        for f in [*out.glob("*.js"), *out.glob("*.html")]:
            t = f.read_text(encoding="utf-8"); k = t.count(f"-webkit-backdrop-filter:var({v})"); n += k
            if k: f.write_text(t.replace(f"-webkit-backdrop-filter:var({v})", f"-webkit-backdrop-filter:{value}"), encoding="utf-8")
    if not n: raise SystemExit("no frosted glass found: has src/glass.css changed?")


def icon(out):
    """180 pixels, square and without see-through corners: iOS rounds it"""
    art = Image.open(ROOT / "brand/sciascent-icon-1024.png").convert("RGBA"); sky = Image.open(ROOT / "src/static/icons/control-center-512-maskable.png").convert("RGB")
    im = sky.crop((8, 0, 9, 512)).resize((1024, 1024), Image.BICUBIC).convert("RGBA"); im.alpha_composite(art); im.convert("RGB").resize((180, 180), Image.LANCZOS).save(out, optimize=True)


def splash(out):
    out.mkdir(); mark = Image.open(ROOT / "brand/sciascent-mark.png").convert("RGBA"); mark = mark.crop(mark.getbbox()); links = []
    for w, h, k, turn in [(*p, False) for p in PHONES] + [(*p, t) for p in PADS for t in (False, True)]:
        a, b = (h, w) if turn else (w, h); n = f"{a * k}x{b * k}.png"; im = Image.new("RGB", (a * k, b * k), "#000000"); m = mark.resize((round(132 * k), round(132 * k * mark.height / mark.width)), Image.LANCZOS)
        im.paste(m, ((im.width - m.width) // 2, (im.height - m.height) // 2), m); im.quantize(128, dither=Image.Dither.NONE).save(out / n, optimize=True)
        links.append(f'<link rel="apple-touch-startup-image" media="(device-width:{w}px) and (device-height:{h}px) and (-webkit-device-pixel-ratio:{k}) and (orientation:{"landscape" if turn else "portrait"})" href="splash/{n}">')
    return "\n".join(links)


def head(start):
    """what makes a page an app on the Home Screen. All pages say the same, so that there is one app whichever of them it is added from"""
    return f"""<link rel="manifest" href="sciascent.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="icons/control-center-192.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="SciAscent">
<meta name="format-detection" content="telephone=no">
{start}"""


# The app runs only where it is installed. In a tab of a browser it would share its storage with everything else at this address, and on the
# website that is the live demo, which empties it and fills it with invented data; Safari also clears a tab's storage after a week. An app on the
# Home Screen, or in the Dock of a Mac from Safari, has storage of its own. One installed from Chrome or Edge has not. localhost is for trying it out
OWN = r'(navigator.standalone===true||matchMedia("(display-mode: standalone)").matches&&!/Chrom(e|ium)\//.test(navigator.userAgent)||location.hostname==="localhost")'
# stops before any other script of the page has run: what follows is only text
GATE = "<script>if(!" + OWN + """){location.replace("index.html");document.write('<plaintext style="display:none">')}</script>\n"""

# before the first script, which looks at it (web.js)
BAR = '<meta name="apple-mobile-web-app-status-bar-style" content="black">\n<meta name="theme-color" content="#000000">\n<meta name="color-scheme" content="dark">\n'


def stage(site, out):
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(site, out, ignore=lambda d, names: [n for n in names if n in SKIP or n.endswith(".webmanifest")])
    shutil.copyfile(site / "THIRD_PARTY_NOTICES.md", out / "THIRD_PARTY_NOTICES.txt")          # GitHub Pages makes a page of every .md
    fit(out, EDITS, ROOT / "web/web.js")
    blur(out)
    icon(out / "icons/apple-touch-icon.png"); links = head(splash(out / "splash"))
    for p in PAGES:
        f = out / p; t = f.read_text(encoding="utf-8"); at = t.index("<title>"); h, rest = t[:at], t[at:]
        h, n = re.subn(r'<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*>\n|<meta name="(?:theme-color|color-scheme|mobile-web-app-capable)"[^>]*>\n', "", h)
        # a text field with small letters makes Safari zoom in and leave it like that; this stops it, and people can still zoom with two fingers in Safari
        h, m = re.subn("initial-scale=1, viewport-fit=cover", "initial-scale=1, maximum-scale=1, viewport-fit=cover", h); h, c = re.subn(r'(<meta charset="utf-8">\n)', lambda x: x[1] + GATE + BAR, h, count=1)
        if (n, m, c) != (6, 1, 1): raise SystemExit(f"{p}: its <head> is not the one this knows {n, m, c}")
        f.write_text(h + links + "\n" + rest, encoding="utf-8")
    t = (ROOT / "web/index.html").read_text(encoding="utf-8").replace("{{MARK}}", build.mark_svg()).replace("{{OWN}}", OWN.replace('||location.hostname==="localhost"', "")).replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n' + BAR, 1).replace("<title>", links + "\n<title>", 1); (out / "index.html").write_text(build.add_csp(t), encoding="utf-8")
    (out / "sciascent.webmanifest").write_text(json.dumps({"id": "./", "name": "SciAscent", "short_name": "SciAscent", "description": "A research app for computational and experimental (bio)chemistry", "lang": "en", "start_url": "control-center.html", "scope": "./", "display": "standalone",
        "background_color": "#000000", "theme_color": "#000000", "categories": ["productivity", "education"],
        "icons": [{"src": f"icons/control-center-{n}.png", "sizes": f"{k}x{k}", "type": "image/png", "purpose": q} for n, k, q in (("192", 192, "any"), ("512", 512, "any"), ("512-maskable", 512, "maskable"))]}, indent=1) + "\n", encoding="utf-8")
    # what is kept on the device: all but the pictures that only iOS itself fetches. Any change in a file makes a new version
    files = sorted(f.relative_to(out).as_posix() for f in out.rglob("*") if f.is_file() and f.parts[len(out.parts)] != "splash"); sw = (ROOT / "web/sw.js").read_text(encoding="utf-8")
    h = hashlib.sha256(sw.encode()); [h.update(f.encode() + b"\0" + (out / f).read_bytes()) for f in files]
    (out / "suite-sw.js").write_text(sw.replace("{{VERSION}}", f"{build.VERSION}-{h.hexdigest()[:8]}").replace("{{FILES}}", json.dumps(files)), encoding="utf-8")
    return out, sum((out / f).stat().st_size for f in files)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", type=Path, default=ROOT / "dist/site", help="the built pages (default %(default)s)")
    ap.add_argument("--out", type=Path, default=ROOT / "dist/app", help="output folder (default %(default)s)")
    a = ap.parse_args(); out, size = stage(a.site.resolve(), a.out.resolve()); print(f"{out}, {size / 1048576:.1f} MB on the device")
