#!/usr/bin/env python3
"""The last step of a release, on the computer that has the signing key: sign the app and write the checksums.

  python source/tools/finish.py --key key.pk8 --cert key.x509.pem        (needs: pip install cryptography)

Takes SciAscent-unsigned.apk from the folder of the guide (the one above source/), writes SciAscent.apk and SHA256SUMS.txt beside it and
removes the unsigned file. It stops if the key is not the one of the earlier releases: phones would refuse the update.
"""
import argparse
import hashlib
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sign_apk  # noqa: E402

RELEASED = "f93b5da0e72d5187b32aa66b0a1390cdca73df05497b98691330eadc738a275b"          # SHA-256 of the certificate of the releases so far
HERE = Path(__file__).resolve().parents[2]


# the first lines of SHA256SUMS.txt, for people who open it. sha256sum -c skips them
ABOUT = """# Fingerprints (SHA-256) of the SciAscent downloads. If your file gives the number below, it is the original, complete and unchanged.
# How to compare them, in two lines: https://sciascent.github.io/guide/#checksum
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--key", required=True, help="private key (key.pk8)")
    ap.add_argument("--cert", required=True, help="its certificate (key.x509.pem)")
    ap.add_argument("--dir", type=Path, default=HERE, help="folder with SciAscent-unsigned.apk (default: the one above source/)")
    ap.add_argument("--released", default=RELEASED, help=argparse.SUPPRESS)
    a = ap.parse_args()
    raw, apk = a.dir / "SciAscent-unsigned.apk", a.dir / "SciAscent.apk"
    if not raw.exists():
        sys.exit(f"{raw} is not there")
    _, cert = sign_apk.load_pair(a.key, a.cert)
    if hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest() != a.released:
        sys.exit("This is not the key of the earlier releases (" + cert.subject.rfc4514_string() + "). Phones would refuse the update, so nothing was signed.")
    sign_apk.sign(str(raw), str(apk), a.key, a.cert)
    files = [f for f in (apk, *(a.dir / n for n in ("SciAscent-Setup.exe", "SciAscent.dmg", "SciAscent-Intel.dmg"))) if f.exists()]
    (a.dir / "SHA256SUMS.txt").write_text(ABOUT + "".join(f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.name}\n" for f in files), encoding="utf-8", newline="\n")
    raw.unlink()
    print(f"signed: {apk}\nchecksums: {a.dir / 'SHA256SUMS.txt'}")


if __name__ == "__main__":
    main()
