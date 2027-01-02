#!/usr/bin/env python3
"""The app's Android code on a computer: where backups go, moving the earlier ones, the place for the GitHub
key, and the parts of reminders and updates that need no phone.

Takes the classes from the APK itself (its classes.dex, turned into a jar with dex2jar) and runs them with stand-ins for the
few Android classes they use (android/test). It checks the code that is in the release, not a copy of it; what it cannot
check is Android itself.

  python tests/test_android.py --apk dist/SciAscent.apk --dex2jar path/to/d2j-dex2jar.sh [--site dist/site]
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
CASES = [("plain", ""), ("old-android", "28"), ("prune", ""), ("moving", ""), ("home", ""), ("home", "28"), ("downloads", ""), ("downloads", "28"), ("taken", ""), ("keep", ""), ("asking", "28"), ("asking", ""), ("notices", "")]


def build(a, tmp):
    """the jar of the app and the compiled stand-ins; returns the class path"""
    env = {k: v for k, v in os.environ.items() if k not in ("JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS")}
    with zipfile.ZipFile(a.apk) as z:
        z.extract("classes.dex", tmp)
    subprocess.run(["sh", a.dex2jar, "-f", "-o", f"{tmp}/app.jar", f"{tmp}/classes.dex"], check=True, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    src = [str(f) for f in sorted((HERE / "android/test").rglob("*.java"))]
    subprocess.run(["javac", "-nowarn", "-Xlint:none", "-cp", f"{tmp}/app.jar", "-d", f"{tmp}/out", *src], check=True, env=env)
    return f"{tmp}/out:{tmp}/app.jar", env


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apk", default="dist/SciAscent.apk", help="the app (default %(default)s)")
    ap.add_argument("--dex2jar", required=True, help="d2j-dex2jar.sh from dex-tools (github.com/pxb1988/dex2jar)")
    ap.add_argument("--site", default="dist/site", help="the built pages (default %(default)s)")
    a = ap.parse_args()
    tmp, bad = tempfile.mkdtemp(prefix="sciascent-android-"), 0
    try:
        cp, env = build(a, tmp)
        for case, sdk in CASES:
            p = subprocess.run(["java", "-Xverify:all", "-cp", cp, "io.researchsuites.app.Run", case, f"{tmp}/{case}{sdk}", str(Path(a.site).resolve())] + ([sdk] if sdk else []),
                               env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=120)
            print("\n".join(line for line in p.stdout.splitlines() if "warning" not in line.lower())); bad += p.returncode != 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("all good" if not bad else f"{bad} cases failed")
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
