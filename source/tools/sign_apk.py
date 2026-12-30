#!/usr/bin/env python3
"""Sign an APK with APK Signature Scheme v2 (Android 7.0 and newer), with no password involved.

The key is a plain private key file (PKCS#8, DER or PEM) and its X.509 certificate, the same pair
apksigner accepts with --key/--cert. --genkey creates such a pair once; keep it and sign every later
version with it, because Android only installs an update signed with the same key.

  python tools/sign_apk.py --genkey --key keys/key.pk8 --cert keys/key.x509.pem \\
      --cn "Your Name" --org "Your organisation" --country XX
  python tools/sign_apk.py --in dist/SciAscent-unsigned.apk --out dist/SciAscent.apk \\
      --key keys/key.pk8 --cert keys/key.x509.pem

The input must be zip-aligned already (tools/apk.py writes it that way); the entries are not
touched, the signing block is inserted before the central directory and the end-of-central-directory
record is updated. The signature is RSASSA-PKCS1-v1_5 with SHA-256 (algorithm 0x0103); the app's
minSdk is 26, so a v1 (JAR) signature is not needed.
"""
import argparse
import datetime
import hashlib
import struct
import sys
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.x509.oid import NameOID

V2_ID = 0x7109871A
ALG = 0x0103                       # RSASSA-PKCS1-v1_5 with SHA2-256
MAGIC = b"APK Sig Block 42"
CHUNK = 1 << 20


def lp(b):
    """uint32 little-endian length prefix."""
    return struct.pack("<I", len(b)) + b


def find_eocd(data):
    i = data.rfind(b"PK\x05\x06", max(0, len(data) - 65557))
    if i < 0:
        sys.exit("not a zip file: no end of central directory record")
    cd_size, cd_off = struct.unpack_from("<II", data, i + 12)
    return i, cd_off, cd_size


def digest(sections):
    chunks = []
    for s in sections:
        for k in range(0, len(s), CHUNK):
            c = s[k:k + CHUNK]
            chunks.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(c)) + c).digest())
    return hashlib.sha256(b"\x5a" + struct.pack("<I", len(chunks)) + b"".join(chunks)).digest()


def sign(src, dst, key_path, cert_path):
    data = Path(src).read_bytes()
    eocd, cd_off, cd_size = find_eocd(data)
    if data[cd_off - 16:cd_off] == MAGIC:
        sys.exit("the input is already signed with v2 or later; sign the unsigned build")
    entries, cd, end = data[:cd_off], data[cd_off:cd_off + cd_size], data[eocd:]
    key, cert = load_pair(key_path, cert_path)
    cert_der = cert.public_bytes(serialization.Encoding.DER)
    pub_der = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    if cert.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo) != pub_der:
        sys.exit("the certificate does not belong to this key")

    # in the unsigned file the central directory offset already points where the block will start
    dg = digest([entries, cd, end])
    signed_data = (lp(lp(struct.pack("<I", ALG) + lp(dg)))     # digests
                   + lp(lp(cert_der))                          # certificates
                   + lp(b""))                                  # additional attributes
    sig = key.sign(signed_data, padding.PKCS1v15(), hashes.SHA256())
    signer = lp(signed_data) + lp(lp(struct.pack("<I", ALG) + lp(sig))) + lp(pub_der)
    value = lp(lp(signer))
    pair = struct.pack("<Q", 4 + len(value)) + struct.pack("<I", V2_ID) + value
    size = len(pair) + 8 + 16
    block = struct.pack("<Q", size) + pair + struct.pack("<Q", size) + MAGIC

    new_end = bytearray(end)
    struct.pack_into("<I", new_end, 16, cd_off + len(block))
    Path(dst).write_bytes(entries + block + cd + bytes(new_end))
    return cert


def load_pair(key_path, cert_path):
    kb = Path(key_path).read_bytes()
    key = (serialization.load_pem_private_key(kb, None) if kb.lstrip().startswith(b"-----")
           else serialization.load_der_private_key(kb, None))
    cb = Path(cert_path).read_bytes()
    cert = (x509.load_pem_x509_certificate(cb) if cb.lstrip().startswith(b"-----")
            else x509.load_der_x509_certificate(cb))
    if not isinstance(key, rsa.RSAPrivateKey):
        sys.exit("only RSA keys are supported")
    return key, cert


def genkey(key_path, cert_path, cn, ou, org, country, years, bits):
    key = rsa.generate_private_key(public_exponent=65537, key_size=bits)
    attrs = [x509.NameAttribute(NameOID.COMMON_NAME, cn)]
    if ou:
        attrs.append(x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, ou))
    if org:
        attrs.append(x509.NameAttribute(NameOID.ORGANIZATION_NAME, org))
    if country:
        attrs.append(x509.NameAttribute(NameOID.COUNTRY_NAME, country))
    name = x509.Name(attrs)
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=365 * years)).sign(key, hashes.SHA256()))
    Path(key_path).parent.mkdir(parents=True, exist_ok=True)
    Path(key_path).write_bytes(key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                                                 serialization.NoEncryption()))
    Path(cert_path).write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return cert


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--in", dest="src", help="unsigned, zip-aligned APK")
    ap.add_argument("--out", dest="dst", help="signed APK to write")
    ap.add_argument("--key", required=True, help="private key, PKCS#8 (DER or PEM, unencrypted)")
    ap.add_argument("--cert", required=True, help="X.509 certificate (PEM or DER)")
    ap.add_argument("--genkey", action="store_true", help="create a new key and certificate at --key and --cert")
    ap.add_argument("--cn", default="SciAscent", help="certificate common name, for --genkey")
    ap.add_argument("--ou", default="", help="organisational unit, for --genkey")
    ap.add_argument("--org", default="", help="organisation, for --genkey")
    ap.add_argument("--country", default="", help="two-letter country code, for --genkey")
    ap.add_argument("--years", type=int, default=100, help="certificate validity in years (default 100)")
    ap.add_argument("--bits", type=int, default=3072, help="RSA key size (default 3072)")
    a = ap.parse_args()

    if a.genkey:
        if Path(a.key).exists() or Path(a.cert).exists():
            sys.exit("refusing to overwrite an existing key or certificate")
        c = genkey(a.key, a.cert, a.cn, a.ou, a.org, a.country, a.years, a.bits)
        print("new key:", a.key, "| certificate:", c.subject.rfc4514_string())
    if a.src:
        if not a.dst:
            sys.exit("--out is required with --in")
        c = sign(a.src, a.dst, a.key, a.cert)
        fp = hashlib.sha256(c.public_bytes(serialization.Encoding.DER)).hexdigest()
        print(f"signed {a.dst} (v2) | {c.subject.rfc4514_string()} | SHA-256 {fp}")


if __name__ == "__main__":
    main()
