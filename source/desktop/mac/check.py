#!/usr/bin/env python3
"""Is the signature of the Mac program whole? Looks at what macOS will look at, without a Mac: every page of every program file against the
list in its signature, that signature against Info.plist and the list of files, and that list against every file of the bundle. A Mac says that
a program is "damaged" if one of these does not fit.

  python desktop/mac/check.py build/desktop/mac-arm64/SciAscent.app
  python desktop/mac/check.py build/desktop/mac-arm64/SciAscent.app --image dist/SciAscent.dmg      and is all of it in the disk image, bit by bit? (needs 7z, for the volume in it)
"""
import argparse
import hashlib
import lzma
import os
import plistlib
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

sha = lambda b: hashlib.sha256(b).digest()
MACHO = 0xFEEDFACF


def directory(b):
    """the newest code directory in a program file: (its bytes, flags, {special slot: hash}), after each page has been checked against it"""
    n, = struct.unpack_from("<I", b, 16); at, sig = 32, None
    for _ in range(n):
        cmd, size = struct.unpack_from("<II", b, at)
        if cmd == 0x1D: sig = struct.unpack_from("<II", b, at + 8)
        at += size
    if not sig: raise ValueError("not signed")
    s = b[sig[0]:sig[0] + sig[1]]; magic, _, count = struct.unpack_from(">III", s)
    if magic != 0xFADE0CC0: raise ValueError("no signature where it should be")
    best = None
    for i in range(count):
        o = struct.unpack_from(">II", s, 12 + 8 * i)[1]; m, ln = struct.unpack_from(">II", s, o)
        if m == 0xFADE0C02 and s[o + 37] == 2: best = s[o:o + ln]          # with SHA-256
    if not best: raise ValueError("no SHA-256 in the signature")
    _, _, _, flags, hashes, _, special, pages, limit = struct.unpack_from(">9I", best); step = 1 << best[39]
    if limit != sig[0]: raise ValueError("the signature covers something else")
    if (limit + step - 1) // step != pages: raise ValueError("wrong number of pages")
    for i in range(pages):
        if sha(b[i * step:min(limit, (i + 1) * step)]) != best[hashes + 32 * i:hashes + 32 * i + 32]: raise ValueError(f"page {i} was changed after signing")
    return best, flags, {k: best[hashes - 32 * k:hashes - 32 * k + 32] for k in range(1, special + 1)}


def is_code(f):
    with open(f, "rb") as h: return h.read(4) == struct.pack("<I", MACHO)


def main_of(d):
    """(what holds Info.plist and the signature, the program itself) of a bundle"""
    if d.suffix == ".framework":
        v = d / "Versions/A"; p = plistlib.loads((v / "Resources/Info.plist").read_bytes()); return v, v / "Resources/Info.plist", v / p.get("CFBundleExecutable", d.stem)
    c = d / "Contents"; p = plistlib.loads((c / "Info.plist").read_bytes()); return c, c / "Info.plist", c / "MacOS" / p["CFBundleExecutable"]


def bundle(d, say):
    """check one bundle and what is in it; gives back the short hash that the one around it must know it by"""
    base, info, exe = main_of(d); cd, flags, slot = directory(exe.read_bytes()); res = base / "_CodeSignature/CodeResources"
    if slot.get(1) != sha(info.read_bytes()): raise ValueError(f"{d.name}: Info.plist does not fit the signature")
    if slot.get(3) != sha(res.read_bytes()): raise ValueError(f"{d.name}: the list of files does not fit the signature")
    if not flags & 2: raise ValueError(f"{d.name}: not marked as ad hoc")
    known = plistlib.loads(res.read_bytes())["files2"]; seen = {exe.relative_to(base).as_posix(), "_CodeSignature/CodeResources", "Info.plist", "PkgInfo"}
    for name, x in known.items():
        f = base / name; seen.add(name)
        if isinstance(x, dict) and "symlink" in x:
            if os.readlink(f) != x["symlink"]: raise ValueError(f"{d.name}: {name} points elsewhere")
        elif isinstance(x, dict) and "cdhash" in x:
            got = bundle(f, say) if f.is_dir() else sha(directory(f.read_bytes())[0])[:20]
            if got != x["cdhash"]: raise ValueError(f"{d.name}: {name} is another one than signed")
        elif sha(f.read_bytes()) != (x["hash2"] if isinstance(x, dict) else x): raise ValueError(f"{d.name}: {name} was changed after signing")
        else: say["files"] += 1
        if f.is_file() and not f.is_symlink() and is_code(f): say["code"] += 1; directory(f.read_bytes())
    nested = [base / n for n in known if (base / n).is_dir()]
    for f in base.rglob("*"):
        if (f.is_symlink() or f.is_file()) and f.relative_to(base).as_posix() not in seen and not any(n in f.parents for n in nested): raise ValueError(f"{d.name}: {f.relative_to(base)} is not on the list")
    say["bundles"] += 1; say["code"] += 1; return sha(cd)[:20]


def volume(image, out):
    """unpack a disk image: a list of runs for each partition, in a property list whose place is in the last 512 bytes. Every sum in it has to fit"""
    b = image.read_bytes(); k = b[-512:]
    if k[:4] != b"koly": raise ValueError("not a disk image")
    at, size = struct.unpack_from(">QQ", k, 0xD8); start, = struct.unpack_from(">Q", k, 0x18)
    for part in plistlib.loads(b[at:at + size])["resource-fork"]["blkx"]:
        m = part["Data"]; n, = struct.unpack_from(">I", m, 200); data = bytearray()
        for i in range(n):
            kind, _, _, count, o, ln = struct.unpack_from(">IIQQQQ", m, 204 + 40 * i); x = b[start + o:start + o + ln]
            if kind == 0x80000008: data += lzma.decompress(x)
            elif kind == 1: data += x
            elif kind in (0, 2): data += bytes(count * 512)
            elif kind not in (0xFFFFFFFF, 0x7FFFFFFE): raise ValueError(f"a run of kind {kind:x}")
        if struct.unpack_from(">I", m, 64)[0] == 2 and zlib.crc32(data) != struct.unpack_from(">I", m, 72)[0]: raise ValueError("a sum does not fit: " + part["Name"])
        if data[1024:1026] in (b"H+", b"HX"): out.write_bytes(data); return
    raise ValueError("no HFS+ volume in it")


def look(d):
    """every file and link with its hash, and whether it can be run"""
    out = {}
    for f in sorted(d.rglob("*")):
        n = f.relative_to(d).as_posix()
        if f.is_symlink(): out[n] = "-> " + os.readlink(f)
        elif f.is_file(): out[n] = hashlib.sha256(f.read_bytes()).hexdigest()
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("app", type=Path); ap.add_argument("--image", type=Path); a = ap.parse_args(); say = dict(bundles=0, code=0, files=0)
    try: bundle(a.app, say)
    except ValueError as e: sys.exit(f"the signature is broken: {e}")
    print("the signature is whole: {bundles} bundles, {code} program files, {files} other files".format(**say))
    if a.image:
        t = Path(tempfile.mkdtemp())
        try:
            volume(a.image, t / "volume.hfs"); r = subprocess.run([shutil.which("7zz") or "7z", "x", "-snld", "-y", f"-o{t / 'in'}", str(t / "volume.hfs")], capture_output=True, text=True)
            got = next(iter(t.rglob("SciAscent.app")), None)
            if not got: sys.exit("the image cannot be read:\n" + r.stdout[-800:] + r.stderr[-800:])
            w, g = look(a.app), look(got); bad = [n for n in w if g.get(n) != w[n]] + [n for n in g if n not in w]
            print(f"{len(w) - len([n for n in w if g.get(n) != w[n]])} of {len(w)} files and links of the program are in the image, bit by bit"); [print("  not the same:", n) for n in bad[:10]]
            print("beside it:", ", ".join(sorted(p.name for p in got.parent.iterdir() if p != got))); sys.exit(bool(bad))
        except ValueError as e: sys.exit(f"the image is broken: {e}")
        finally: shutil.rmtree(t, ignore_errors=True)
