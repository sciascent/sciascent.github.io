#!/usr/bin/env python3
"""Look into the finished installer without running it: is every file of the program in it, bit by bit, and nothing else but its own parts?

  python desktop/check.py dist/SciAscent-Setup.exe [--program build/desktop/win]
"""
import argparse
import hashlib
import lzma
import struct
import sys
from pathlib import Path


def blocks(exe):
    """the files packed in a solid LZMA installer of NSIS 3: after its first header comes one LZMA stream of [length][data] blocks, the script first"""
    b = exe.read_bytes(); i = b.index(b"\xef\xbe\xad\xdeNullsoftInst") - 4; flags, _, _, _, _, head, total = struct.unpack("<7I", b[i:i + 28]); c = b[i + 28:i + total]
    def open_(b):
        pb = b[0]; size = struct.unpack("<I", b[1:5])[0]; lc = pb % 9; pb //= 9
        return lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_LZMA1, "dict_size": size, "lc": lc, "lp": pb % 5, "pb": pb // 5}]).decompress(b[5:])
    if c[3] & 0x80:          # packed file by file: a length, whose highest bit says that what follows is packed
        at, end = 0, len(c) - 4
        while at + 4 <= end:
            n = struct.unpack("<I", c[at:at + 4])[0]; x = c[at + 4:at + 4 + (n & 0x7FFFFFFF)]; at += 4 + (n & 0x7FFFFFFF); yield open_(x) if n >> 31 else x
        return
    out = open_(c); at = 0          # all in one
    if struct.unpack("<I", out[:4])[0] != head: raise SystemExit("not the format this knows")
    while at + 4 <= len(out):
        n = struct.unpack("<I", out[at:at + 4])[0] & 0x7FFFFFFF; yield out[at + 4:at + 4 + n]; at += 4 + n


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("exe", type=Path)
    ap.add_argument("--program", type=Path, default=Path(__file__).resolve().parent.parent / "build/desktop/win"); a = ap.parse_args()
    want = {hashlib.sha256(f.read_bytes()).hexdigest(): f.relative_to(a.program).as_posix() for f in a.program.rglob("*") if f.is_file()}; got, other = set(), []
    for x in blocks(a.exe):
        h = hashlib.sha256(x).hexdigest(); got.add(h) if h in want else other.append((len(x), x[:4]))
    miss = [n for h, n in want.items() if h not in got]; print(f"{len(got)} of {len(want)} files of the program are in it, bit by bit; {len(other)} other blocks (script, pages, plug-ins, uninstaller)"); print("missing:", miss) if miss else None; sys.exit(bool(miss))
