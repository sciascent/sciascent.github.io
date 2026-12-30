#!/usr/bin/env python3
"""Serve the built site with the same backup API as the Android app and serve_apps.py.

  python tools/serve.py --root dist/site --backups /tmp/sciascent-backups --port 8765

GET  /api/backup/ping                  -> {"ok": true, "dir": ..., "keep": N, "relay": false}
GET  /api/backup/list?suite=S[&app=A]  -> {"ok": true, "files": [{file, date, app, tag, bytes, mtime}]}
POST /api/backup/save {suite, app, tag, payload} -> {"ok": true, "file": name, "bytes": n}
GET  /<YYYY-MM-DD>_<suite>_<app>[_pre-restore].json  -> a backup file
GET  /api/inbox, /api/inbox/0 ...      -> what was shared to the app (android/src/.../Inbox.java); here the files
POST /api/inbox/done?id=ID                meta.json, 0, 1 ... in the --inbox folder, put there by a test
GET  /api/keep?name=N                  -> {"ok": true, "value": ...}, POST with an X-Keep header sets it: the key for GitHub,
                                          which the app keeps outside phone backups (Keep.java); here in memory
"""
import argparse
import datetime as dt
import json
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}$")
FILE = re.compile(r"^(\d{4}-\d{2}-\d{2})_([a-z0-9-]+)_([a-z0-9-]+?)(?:_(pre-restore))?\.json$")


def make(root: Path, backups: Path, inbox: Path):
    kept = {}

    class H(SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(root), **k)

        def log_message(self, *a):
            pass

        def send_json(self, obj, code=200):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(b)

        def files(self, suite, app=None):
            out = []
            for f in sorted(backups.glob("*.json"), reverse=True):
                m = FILE.match(f.name)
                if not m or m.group(2) != suite or (app and m.group(3) != app):
                    continue
                out.append({"file": f.name, "date": m.group(1), "app": m.group(3), "tag": m.group(4) or "",
                            "bytes": f.stat().st_size, "mtime": int(f.stat().st_mtime * 1000)})
            return out

        def do_GET(self):
            u = urlparse(self.path)
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            if u.path == "/api/backup/ping":
                return self.send_json({"ok": True, "dir": str(backups), "keep": 30, "relay": False, "app": "test"})
            if u.path == "/api/backup/list":
                s = q.get("suite", "")
                if not NAME.match(s):
                    return self.send_json({"ok": False, "error": "bad suite or app"}, 400)
                return self.send_json({"ok": True, "files": self.files(s, q.get("app"))})
            if u.path == "/api/keep" and NAME.match(q.get("name", "")):
                return self.send_json({"ok": True, "value": kept.get(q["name"], "")})
            if u.path == "/api/inbox":
                f = inbox / "meta.json"
                return self.send_json(json.loads(f.read_text(encoding="utf-8")) if f.exists() else {"ok": True, "id": ""})
            if re.fullmatch(r"/api/inbox/\d", u.path) and (inbox / u.path[-1]).exists():
                b = (inbox / u.path[-1]).read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)
                return
            name = u.path.lstrip("/")
            if FILE.match(name) and (backups / name).exists():
                b = (backups / name).read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)
                return
            return super().do_GET()

        def do_POST(self):
            u = urlparse(self.path)
            if u.path == "/api/keep":
                name = parse_qs(u.query).get("name", [""])[0]
                if not NAME.match(name) or "X-Keep" not in self.headers:
                    return self.send_json({"ok": False, "error": "bad name"}, 400)
                v = self.headers["X-Keep"].strip()
                kept[name] = "" if v == "-" else v
                return self.send_json({"ok": True})
            if u.path == "/api/inbox/done":
                f = inbox / "meta.json"
                if f.exists() and u.query == "id=" + json.loads(f.read_text(encoding="utf-8")).get("id", ""):
                    for x in inbox.iterdir():
                        x.unlink()
                return self.send_json({"ok": True})
            if u.path != "/api/backup/save":
                return self.send_json({"ok": False, "error": "not found"}, 404)
            n = int(self.headers.get("Content-Length") or 0)
            try:
                j = json.loads(self.rfile.read(n))
            except Exception:
                return self.send_json({"ok": False, "error": "not JSON"}, 400)
            s, a, tag, p = j.get("suite", ""), j.get("app", ""), j.get("tag", ""), j.get("payload")
            if not NAME.match(s) or not NAME.match(a) or tag not in ("", "pre-restore") or not isinstance(p, dict):
                return self.send_json({"ok": False, "error": "bad suite, app or payload"}, 400)
            name = f"{dt.date.today().isoformat()}_{s}_{a}{'_pre-restore' if tag else ''}.json"
            b = json.dumps(p, ensure_ascii=False, indent=1).encode()
            (backups / name).write_bytes(b)
            return self.send_json({"ok": True, "file": name, "bytes": len(b)})
    return H


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", type=Path, default=Path("dist/site"))
    ap.add_argument("--backups", type=Path, default=Path("/tmp/sciascent-backups"))
    ap.add_argument("--inbox", type=Path, default=Path("/tmp/sciascent-inbox"))
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args()
    a.backups.mkdir(parents=True, exist_ok=True)
    a.inbox.mkdir(parents=True, exist_ok=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), make(a.root.resolve(), a.backups.resolve(), a.inbox.resolve())).serve_forever()


if __name__ == "__main__":
    main()
