#!/usr/bin/env python3
"""Repackage the SciAscent Android app with a new site build. Produces an UNSIGNED, zip-aligned APK.

The Android side (a WebView with a local server, the backup store and the share entry) is unchanged; this takes a released
SciAscent APK and swaps the pages in assets/site/, the launcher icons, the version, optionally some
resource strings (launcher labels) and the adaptive-icon background colour, and drops the old signature.
Sign the result with tools/sign_apk.py and the same key as the release you started from, so it installs
over it.

Usage:
  python tools/apk.py --base SciAscent.apk --site dist/site --icons build/icons-clear/android \
      --version 3.13.0 --code 31300 --out dist/SciAscent-unsigned.apk
  python tools/sign_apk.py --in dist/SciAscent-unsigned.apk --out dist/SciAscent.apk \
      --key key.pk8 --cert key.x509.pem

  --label "Old name=New name"   rename a launcher label (repeatable)
  --component ".A=.B"           rename a launcher activity (with --dex): launchers then treat it as a new entry and
                                cannot show a name or icon they stored for the old one
  --icon-bg 000000              adaptive-icon background colour (RGB hex)
  --dex classes.dex             replace the app code (e.g. reassembled with smali after editing strings)
  --share                       add the entry in Android's share menu to a base APK from before 3.5.0
  --one-app                     one launcher entry, and Main and the suites in one task (base APK from before that; --dex must have OneApp)
  --notices                     reminders and updates: what they need in a base APK from before 5.10.0 (--dex must have NoticeReceiver)
  --storage                     add the storage permission of Android 9 and earlier to a base APK from before 3.7.0
"""
import argparse
import struct
import sys
import zipfile
from pathlib import Path

ICON_BG_OLD = (0xFF212121,)          # adaptive-icon background colours used by earlier releases (ARGB)


# ------------------------------------------------------------------ string pools (binary XML and resources.arsc)
def read_pool(buf, off):
    typ, hsize, size, count, scount, flags, sstart, stystart = struct.unpack_from("<HHIIIIII", buf, off)
    assert typ == 0x0001, "not a string pool"
    utf8 = bool(flags & 0x100)
    offs = struct.unpack_from(f"<{count}I", buf, off + hsize)
    strings = []
    base = off + sstart
    for o in offs:
        p = base + o
        if utf8:
            def ln(p):
                b = buf[p]
                return ((b & 0x7F) << 8 | buf[p + 1], p + 2) if b & 0x80 else (b, p + 1)
            _, p = ln(p)
            n, p = ln(p)
            strings.append(buf[p:p + n].decode("utf-8"))
        else:
            n = struct.unpack_from("<H", buf, p)[0]
            p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", buf, p)[0]
                p += 2
            strings.append(buf[p:p + 2 * n].decode("utf-16-le"))
    styles = buf[off + stystart: off + size] if scount and stystart else b""
    style_offs = buf[off + hsize + 4 * count: off + hsize + 4 * count + 4 * scount]
    return dict(off=off, size=size, hsize=hsize, flags=flags, utf8=utf8, strings=strings, scount=scount,
                styles=styles, style_offs=style_offs, header_extra=buf[off + 28: off + hsize])


def write_pool(pool, strings):
    data = bytearray()
    offs = []
    for s in strings:
        offs.append(len(data))
        if pool["utf8"]:
            b = s.encode("utf-8")
            for n in (len(s), len(b)):
                data += bytes([n]) if n < 0x80 else bytes([0x80 | (n >> 8), n & 0xFF])
            data += b + b"\x00"
        else:
            b = s.encode("utf-16-le")
            n = len(s)
            data += struct.pack("<H", n) if n < 0x8000 else struct.pack("<HH", 0x8000 | (n >> 16), n & 0xFFFF)
            data += b + b"\x00\x00"
    while len(data) % 4:
        data += b"\x00"
    count, scount, hsize = len(strings), pool["scount"], pool["hsize"]
    sstart = hsize + 4 * count + 4 * scount
    stystart = sstart + len(data) if scount else 0
    size = sstart + len(data) + len(pool["styles"])
    head = struct.pack("<HHIIIIII", 0x0001, hsize, size, count, scount, pool["flags"], sstart, stystart) + pool["header_extra"]
    return head + struct.pack(f"<{count}I", *offs) + pool["style_offs"] + bytes(data) + pool["styles"]


def replace_pool(buf, pool_off, mapping, outer_size_at):
    """Rewrite the string pool at pool_off with some strings replaced; fix the enclosing chunk size."""
    pool = read_pool(buf, pool_off)
    new = [mapping.get(s, s) for s in pool["strings"]]
    if new == pool["strings"]:
        return bytes(buf), 0
    blob = write_pool(pool, new)
    out = bytearray(buf[:pool_off]) + blob + buf[pool_off + pool["size"]:]
    delta = len(blob) - pool["size"]
    total = struct.unpack_from("<I", out, outer_size_at)[0] + delta
    struct.pack_into("<I", out, outer_size_at, total)
    return bytes(out), sum(1 for a, b in zip(pool["strings"], new) if a != b)


# ------------------------------------------------------------------ manifest: version code and name
def patch_manifest(buf, version, code, components=None, icon_style=None):
    buf = bytearray(buf)
    assert struct.unpack_from("<H", buf, 0)[0] == 0x0003, "not binary XML"
    pool = read_pool(buf, 8)
    S = pool["strings"]
    old_name = None
    # walk the start-element chunks to find the <manifest> attributes
    p = 8 + pool["size"]
    while p < len(buf):
        typ, hsize, size = struct.unpack_from("<HHI", buf, p)
        if typ == 0x0102:   # RES_XML_START_ELEMENT_TYPE
            ns, name, ast, asz, acount = struct.unpack_from("<IIHHH", buf, p + 16)
            if S[name] == "manifest":
                a = p + 16 + ast
                for i in range(acount):
                    q = a + i * asz
                    ans, aname, araw, vsize, res0, vtype, vdata = struct.unpack_from("<IIIHBBI", buf, q)
                    if S[aname] == "versionCode":
                        struct.pack_into("<I", buf, q + 16, code)
                    elif S[aname] == "versionName":
                        old_name = S[vdata] if vtype == 0x03 else S[araw]
            elif icon_style and S[name] in ("application", "activity"):
                # ic_x (adaptive), ic_x_fg and ic_x_mono have consecutive ids, in threes: point android:icon at the first or the second
                a = p + 16 + ast
                for i in range(acount):
                    q = a + i * asz
                    aname, vtype, vdata = (struct.unpack_from("<IIIHBBI", buf, q)[k] for k in (1, 5, 6))
                    if S[aname] == "icon" and vtype == 0x01:
                        struct.pack_into("<I", buf, q + 16, vdata - (vdata & 0xFFFF) % 3 + (icon_style == "plain"))
        p += size
    if old_name is None:
        sys.exit("could not find versionName in the manifest")
    missing = [c for c in (components or {}) if c not in S]
    if missing:
        sys.exit(f"not in the manifest: {', '.join(missing)}")
    out, n = replace_pool(buf, 8, {old_name: version, **(components or {})}, 4)
    return out, old_name


# ------------------------------------------------------------------ manifest: the entry in Android's share menu
ANDROID = "http://schemas.android.com/apk/res/android"
ATTR = {"theme": 0x01010000, "label": 0x01010001, "icon": 0x01010002, "name": 0x01010003, "exported": 0x01010010,
        "taskAffinity": 0x01010012, "excludeFromRecents": 0x01010017, "configChanges": 0x0101001F, "mimeType": 0x01010026,
        "maxSdkVersion": 0x01010271}
EVERY = None                          # a permission without an upper Android version
REFERENCE, STRING, INT, HEX, BOOL = 0x01, 0x03, 0x10, 0x11, 0x12          # types of values
TRANSLUCENT = 0x01030010              # @android:style/Theme.Translucent.NoTitleBar
NONE = 0xFFFFFFFF


def edit_manifest(buf, attrs, make, like=".SummitActivity"):
    """Add elements to a manifest. attrs: the attribute names they use; make(start, end, look) returns (where, bytes), with
    where "first" (before <application>) or "last" (its last child); look has the label and icon of the activity like.
    In binary XML an attribute's meaning comes from its name's place in the string pool, which a table of resource ids
    covers from the start; so new attribute names go right after the covered ones and every later string moves up."""
    buf = bytes(buf)
    pool = read_pool(buf, 8)
    S = list(pool["strings"])
    p = 8 + pool["size"]
    typ, hsize, size = struct.unpack_from("<HHI", buf, p)
    if typ != 0x0180:
        sys.exit("no table of attribute ids in the manifest")
    ids = list(struct.unpack_from(f"<{(size - hsize) // 4}I", buf, p + hsize))
    body = p + size
    covered = len(ids)
    fresh = [a for a in ATTR if a in attrs and ATTR[a] not in ids]
    S2 = S[:covered] + fresh + S[covered:]
    ids += [ATTR[a] for a in fresh]
    up = lambda i: i if i == NONE or i < covered else i + len(fresh)

    def ref(text):                            # index of a string that is not an attribute name, added if new
        for i in range(len(ids), len(S2)):
            if S2[i] == text:
                return i
        S2.append(text)
        return len(S2) - 1
    attr = lambda a: ids.index(ATTR[a])

    # carry the existing elements over with their strings renumbered, and note where to insert and what to copy
    out, at, look, depth = bytearray(), {}, {}, []
    q = body
    while q < len(buf):
        typ, hsize, size = struct.unpack_from("<HHI", buf, q)
        c = bytearray(buf[q:q + size])
        put = lambda o: struct.pack_into("<I", c, o, up(struct.unpack_from("<I", c, o)[0]))
        put(12)                               # comment
        if typ in (0x0100, 0x0101, 0x0103):   # namespace start and end, element end: two strings
            put(16), put(20)
            if typ == 0x0103:
                if S[struct.unpack_from("<I", buf, q + 20)[0]] == "application":
                    at["last"] = len(out)
                depth.pop()
        elif typ == 0x0102:
            ns, name, ast, asz, n = struct.unpack_from("<IIHHH", buf, q + 16)
            depth.append(S[name])
            if S[name] == "application":
                at["first"] = len(out)
            vals = {}
            for i in range(n):
                o = 16 + ast + i * asz
                an, raw, vt, vd = struct.unpack_from("<4xII2xxBI", c, o)
                vals[S[an]] = (vt, vd)
                put(o), put(o + 4), put(o + 8)
                if vt == 0x03:
                    put(o + 16)
            if S[name] == "activity" and vals.get("name", (0, 0))[0] == 3 and S[vals["name"][1]] == like:
                look = {k: vals[k] for k in ("label", "icon") if k in vals}
            put(16), put(20)
        else:
            sys.exit(f"unexpected chunk {typ:#x} in the manifest")
        out += c
        q += size
    if len(at) < 2 or not look:
        sys.exit(f"could not find <application> and {like} in the manifest")

    # the new elements
    nsuri = ref(ANDROID)

    def start(tag, attrs):
        attrs = sorted(attrs, key=lambda a: ATTR[a[0]])      # Android looks attributes up in the order of their ids
        b = b""
        for name, vt, vd in attrs:
            raw = NONE
            if vt == STRING:
                vd = raw = ref(vd)
            b += struct.pack("<IIIHBBI", nsuri, attr(name), raw, 8, 0, vt, vd)
        return struct.pack("<HHIIIIIHHHHHH", 0x0102, 16, 36 + len(b), 1, NONE, NONE, ref(tag), 20, 20, len(attrs), 0, 0, 0) + b

    def end(tag):
        return struct.pack("<HHIIIII", 0x0103, 16, 24, 1, NONE, NONE, ref(tag))

    where, new = make(start, end, look)
    out = out[:at[where]] + new + out[at[where]:]
    blob = write_pool(pool, S2)
    table = struct.pack("<HHI", 0x0180, 8, 8 + 4 * len(ids)) + struct.pack(f"<{len(ids)}I", *ids)
    total = 8 + len(blob) + len(table) + len(out)
    return struct.pack("<HHI", 0x0003, 8, total) + blob + table + bytes(out)


def add_share(buf, activity=".ShareActivity", like=".SummitActivity"):
    """The share activity (with the label and icon of the main one) for text, links and pictures, unless it is there."""
    if activity in read_pool(bytes(buf), 8)["strings"]:
        return bytes(buf), False

    def make(start, end, look):
        def filt(action, types):
            x = start("intent-filter", []) + start("action", [("name", STRING, action)]) + end("action")
            x += start("category", [("name", STRING, "android.intent.category.DEFAULT")]) + end("category")
            for t in types:
                x += start("data", [("mimeType", STRING, t)]) + end("data")
            return x + end("intent-filter")

        new = start("activity", [(k, *v) for k, v in look.items()] + [
            ("name", STRING, activity), ("theme", REFERENCE, TRANSLUCENT), ("exported", BOOL, NONE), ("taskAffinity", STRING, ""),
            ("excludeFromRecents", BOOL, NONE), ("configChanges", HEX, 0x0DF0)])
        new += filt("android.intent.action.SEND", ["text/plain", "image/*"]) + filt("android.intent.action.SEND_MULTIPLE", ["image/*"]) + end("activity")
        return "last", new
    return edit_manifest(buf, ("label", "icon", "name", "theme", "exported", "taskAffinity", "excludeFromRecents", "configChanges", "mimeType"), make, like), True


def one_app(buf, main=".SummitActivity", share=".ShareActivity"):
    """Main keeps its place in the launcher; the other pages lose theirs, are closed to other apps, and take Main's name, icon and
    task. All get launchMode singleTop: singleTask would throw away the open suites whenever Main comes to the front."""
    buf = bytes(buf)
    S = read_pool(buf, 8)["strings"]
    p = 8 + struct.unpack_from("<I", buf, 12)[0]
    out, look, mine, inside, filters, n = bytearray(buf[:p]), {}, None, False, 0, 0

    def attrs(q):
        ast, asz, count = struct.unpack_from("<HHH", buf, q + 24)
        for i in range(count):
            o = 16 + ast + i * asz
            yield S[struct.unpack_from("<I", buf, q + o + 4)[0]], o, *struct.unpack_from("<BI", buf, q + o + 15)

    q, order = p, []
    while q < len(buf):                                        # Main's own values first, wherever it stands
        typ, _, size = struct.unpack_from("<HHI", buf, q)
        if typ == 0x0102 and S[struct.unpack_from("<I", buf, q + 20)[0]] == "activity":
            v = {k: (t, d) for k, _, t, d in attrs(q)}
            order.append(S[v["name"][1]])
            if order[-1] == main:
                look = {k: v[k] for k in ("label", "icon", "taskAffinity")}
        q += size
    if not look or share not in order:
        sys.exit(f"could not find {main} and {share} in the manifest")
    q = p
    while q < len(buf):
        typ, _, size = struct.unpack_from("<HHI", buf, q)
        c, name = bytearray(buf[q:q + size]), None
        if typ in (0x0102, 0x0103):
            name = S[struct.unpack_from("<I", buf, q + 20)[0]]
        if name == "activity":
            if typ == 0x0102:
                v = {k: (o, t, d) for k, o, t, d in attrs(q)}
                mine = S[v["name"][2]]
                inside = mine not in (main, share)
                if mine != share:
                    struct.pack_into("<I", c, v["launchMode"][0] + 16, 1)
                if inside:
                    n += 1
                    for k, (t, d) in look.items():
                        o = v[k][0]
                        struct.pack_into("<I", c, o + 8, d if t == STRING else NONE)
                        struct.pack_into("<BI", c, o + 15, t, d)
                    struct.pack_into("<I", c, v["exported"][0] + 16, 0)
            else:
                inside = False
        drop = inside and (filters > 0 or name == "intent-filter")
        if inside and name == "intent-filter":
            filters += 1 if typ == 0x0102 else -1
        if not drop:
            out += c
        q += size
    struct.pack_into("<I", out, 4, len(out))
    return bytes(out), n


def add_permission(buf, name, max_sdk):
    """A permission asked of Android versions up to max_sdk only, unless it is there."""
    if name in read_pool(bytes(buf), 8)["strings"]:
        return bytes(buf), False
    top = [("maxSdkVersion", INT, max_sdk)] if max_sdk is not EVERY else []
    return edit_manifest(buf, ("name", "maxSdkVersion"), lambda start, end, look: (
        "first", start("uses-permission", [("name", STRING, name)] + top) + end("uses-permission"))), True


# what reminders and updates need: to show notifications, to ring on the minute, to set the alarm again after a restart, and to hand a
# new version to Android, which still asks the person each time
NOTICES = [("android.permission.POST_NOTIFICATIONS", EVERY), ("android.permission.USE_EXACT_ALARM", EVERY), ("android.permission.SCHEDULE_EXACT_ALARM", 32),
           ("android.permission.RECEIVE_BOOT_COMPLETED", EVERY), ("android.permission.REQUEST_INSTALL_PACKAGES", EVERY)]


def add_notices(buf, receiver=".NoticeReceiver", activity=".NoticeActivity"):
    """The receiver of alarms and of Android's own news, and the activity behind a notification, both closed to other apps."""
    if receiver in read_pool(bytes(buf), 8)["strings"]:
        return bytes(buf), False
    for name, top in NOTICES:
        buf, _ = add_permission(buf, name, top)

    def make(start, end, look):
        new = start("receiver", [("name", STRING, receiver), ("exported", BOOL, 0)]) + start("intent-filter", [])
        for a in ("android.intent.action.BOOT_COMPLETED", "android.intent.action.MY_PACKAGE_REPLACED"):
            new += start("action", [("name", STRING, a)]) + end("action")
        new += end("intent-filter") + end("receiver")
        new += start("activity", [(k, *v) for k, v in look.items()] + [("name", STRING, activity), ("theme", REFERENCE, TRANSLUCENT), ("exported", BOOL, 0),
                                  ("taskAffinity", STRING, ""), ("excludeFromRecents", BOOL, NONE), ("configChanges", HEX, 0x0DF0)]) + end("activity")
        return "last", new
    return edit_manifest(buf, ("label", "icon", "name", "theme", "exported", "taskAffinity", "excludeFromRecents", "configChanges"), make), True


# ------------------------------------------------------------------ resources.arsc: launcher label and icon background
def patch_arsc(buf, labels, icon_bg):
    """Rename labels and set the adaptive-icon background. The background value is found as the one colour
    resource holding either an earlier release's colour or icon_bg itself (a base that already has it)."""
    assert struct.unpack_from("<H", buf, 0)[0] == 0x0002, "not a resource table"
    hsize = struct.unpack_from("<H", buf, 2)[0]
    out, n = replace_pool(bytearray(buf), hsize, labels, 4)
    out = bytearray(out)
    hits = []                                             # Res_value: size 8, any colour type (0x1C-0x1F)
    for colour in ICON_BG_OLD + (icon_bg,):
        for t in (0x1C, 0x1D, 0x1E, 0x1F):
            pat = struct.pack("<HBBI", 8, 0, t, colour)
            i = out.find(pat)
            while i >= 0:
                hits.append(i)
                i = out.find(pat, i + 1)
    if len(hits) != 1:
        sys.exit(f"expected one icon background colour, found {len(hits)}")
    struct.pack_into("<I", out, hits[0] + 4, icon_bg)
    return bytes(out), n


# ------------------------------------------------------------------ zip writing with 4-byte alignment of stored entries
def write_aligned(entries, path):
    """entries: list of (name, data, stored). Stored entries start on a 4-byte boundary (zipalign -p 4)."""
    with open(path, "wb") as f, zipfile.ZipFile(f, "w") as z:
        for name, data, stored in entries:
            zi = zipfile.ZipInfo(name, date_time=(1981, 1, 1, 1, 1, 2))
            zi.create_system = 0
            zi.external_attr = 0
            if stored:
                zi.compress_type = zipfile.ZIP_STORED
                header_len = 30 + len(name.encode("utf-8"))
                pad = (4 - (f.tell() + header_len) % 4) % 4
                zi.extra = b"\x00" * pad
            else:
                zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, data, compress_type=zi.compress_type, compresslevel=9)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", required=True, help="the released SciAscent APK to start from")
    ap.add_argument("--site", required=True, help="built site folder (python build.py)")
    ap.add_argument("--icons", help="folder with mipmap-*/ic_*_fg.png and _mono.png (python tools/icons.py)")
    ap.add_argument("--version", required=True, help="versionName, e.g. 3.13.0")
    ap.add_argument("--code", type=int, required=True, help="versionCode, must be above the installed one")
    ap.add_argument("--label", action="append", default=[], metavar="OLD=NEW",
                    help="rename a launcher label in resources.arsc (repeatable)")
    ap.add_argument("--component", action="append", default=[], metavar="OLD=NEW",
                    help="rename a component in the manifest, e.g. .OldActivity=.NewActivity (repeatable; the class in --dex must have the new name)")
    ap.add_argument("--icon-bg", default="000000", help="adaptive-icon background colour, RGB hex (default 000000)")
    ap.add_argument("--icon-style", choices=("plain", "adaptive"),
                    help="plain: the foreground pictures as ordinary icons, which can be transparent (icons.py --transparent), though some "
                         "launchers add a white plate; adaptive: the pictures on a field cut to the launcher's shape. Default: as in the base APK")
    ap.add_argument("--dex", help="replacement classes.dex (optional)")
    ap.add_argument("--share", action="store_true", help="put SciAscent in Android's share menu, if the base APK is older than 3.5.0 (the code in --dex must have ShareActivity)")
    ap.add_argument("--one-app", action="store_true", help="one icon and one task for Main and all suites, if the base APK is older than that (the code in --dex must have OneApp)")
    ap.add_argument("--storage", action="store_true", help="ask Android 9 and earlier for permission to write backups to Documents, if the base APK is older than 3.7.0; later versions need none")
    ap.add_argument("--notices", action="store_true", help="what reminders and updates need in the manifest, if the base APK is older than 5.10.0 (the code in --dex must have NoticeReceiver)")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    dex = Path(a.dex).read_bytes() if a.dex else None
    if dex is not None and dex[:4] != b"dex\n":
        sys.exit(f"{a.dex} is not a dex file")
    labels = {}
    for item in a.label:
        if "=" not in item:
            sys.exit(f"--label needs OLD=NEW, got {item!r}")
        old, new = item.split("=", 1)
        labels[old] = new
    components = {}
    for item in a.component:
        if "=" not in item:
            sys.exit(f"--component needs OLD=NEW, got {item!r}")
        old, new = item.split("=", 1)
        components[old] = new
    icon_bg = 0xFF000000 | int(a.icon_bg.lstrip("#"), 16)
    site, icons = Path(a.site), Path(a.icons) if a.icons else None
    src = zipfile.ZipFile(a.base)
    entries, seen = [], set()
    for zi in src.infolist():
        n = zi.filename
        if n.startswith("META-INF/") or n.startswith("assets/site/"):
            continue                                   # old signature and old pages go
        data = src.read(n)
        stored = zi.compress_type == zipfile.ZIP_STORED
        if n == "AndroidManifest.xml":
            data, old = patch_manifest(data, a.version, a.code, components, a.icon_style)
            print(f"manifest: versionName {old} -> {a.version}, versionCode -> {a.code}" + (f", {len(components)} component(s) renamed" if components else ""))
            if a.share:
                data, added = add_share(data)
                print("manifest: share menu entry " + ("added" if added else "already there"))
            if a.one_app:
                data, k = one_app(data)
                print(f"manifest: {k} suites in Main's task, one launcher entry")
            if a.storage:
                data, added = add_permission(data, "android.permission.WRITE_EXTERNAL_STORAGE", 28)
                print("manifest: storage permission up to Android 9 " + ("added" if added else "already there"))
            if a.notices:
                data, added = add_notices(data)
                print("manifest: reminders and updates " + ("added" if added else "already there"))
        elif n == "resources.arsc":
            data, k = patch_arsc(data, labels, icon_bg)
            stored = True
            print(f"resources: {k} label(s) renamed, icon background set")
        elif n == "classes.dex" and dex is not None:
            data = dex
            print(f"code: classes.dex replaced from {a.dex}")
        elif icons and n.startswith("res/mipmap-") and n.endswith(".png"):
            p = icons / Path(n).parent.name / Path(n).name
            if p.exists():
                data = p.read_bytes()
        entries.append((n, data, stored))
        seen.add(n)
    for p in sorted(site.rglob("*")):
        if p.is_file():
            n = "assets/site/" + p.relative_to(site).as_posix()
            entries.append((n, p.read_bytes(), p.suffix.lower() in (".png", ".woff2", ".gz")))
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    write_aligned(entries, a.out)
    print(f"wrote {a.out} ({Path(a.out).stat().st_size / 1e6:.1f} MB, {len(entries)} entries, unsigned)")


if __name__ == "__main__":
    main()
