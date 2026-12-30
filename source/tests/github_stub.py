"""A stand-in for the part of GitHub's REST API that src/suite-github.js uses, on top of a real git repository.

  python tests/github_stub.py --dir /tmp/stub --port 8799      keys: ghp_all..., github_pat_one..., see KEYS

Repositories are bare git repositories in --dir/LOGIN/NAME.git, so a clone of one works, and what the HPC script pushes
is what the app then reads. Answers, status codes and headers follow GitHub's documentation (REST, version 2022-11-28).
"""
import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

A = "a" * 36
KEYS = {
    "ghp_" + A: dict(login="sam", scopes="repo", make=True, write=True, only=None),                     # classic, repo scope
    "ghp_none" + A: dict(login="sam", scopes="read:user", make=False, write=False, only=[]),            # classic, wrong scope
    "github_pat_one" + A: dict(login="sam", scopes=None, make=False, write=True, only=["SciAscent_Data"]),
    "github_pat_read" + A: dict(login="sam", scopes=None, make=False, write=False, only=["SciAscent_Data"]),
}
EXPOSE = "ETag, Link, Location, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-OAuth-Scopes, X-Accepted-OAuth-Scopes"
ALLOW = "Authorization, Content-Type, If-Match, If-Modified-Since, If-None-Match, If-Unmodified-Since, X-GitHub-OTP, X-Requested-With"


class Hub:
    def __init__(self, root):
        self.root, self.lock, self.log, self.fail, self.public, self.dead = Path(root), threading.RLock(), [], [], set(), set()
        self.before_ref = None                    # called once before the next change of a branch: someone else pushes
        self.root.mkdir(parents=True, exist_ok=True)

    def path(self, full):
        return self.root / (full + ".git")

    def git(self, full, *a, inp=None, env=None, ok=True):
        p = subprocess.run(["git", "--git-dir", str(self.path(full)), *a], input=inp, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                           env={**os.environ, "GIT_AUTHOR_NAME": "sam", "GIT_AUTHOR_EMAIL": "a@x", "GIT_COMMITTER_NAME": "sam", "GIT_COMMITTER_EMAIL": "a@x", **(env or {})})
        if ok and p.returncode:
            raise RuntimeError(p.stderr.decode())
        return p.stdout if ok else p

    def make(self, full, init=True):
        p = self.path(full)
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(p)], check=True)
        if init:
            b = self.blob(full, ("# " + full.split("/")[1]).encode())
            t = self.tree(full, None, [dict(path="README.md", mode="100644", type="blob", sha=b)])
            self.git(full, "update-ref", "refs/heads/main", self.commit(full, "Initial commit", t, []))

    def blob(self, full, data):
        return self.git(full, "hash-object", "-w", "--stdin", inp=data).decode().strip()

    def commit(self, full, msg, tree, parents):
        return self.git(full, "commit-tree", tree, *[x for p in parents for x in ("-p", p)], inp=msg.encode()).decode().strip()

    def files(self, full, ref="main"):
        out = {}
        p = self.git(full, "ls-tree", "-r", "-l", "-z", ref, ok=False)
        for e in p.stdout.decode().split("\0"):
            if e:
                meta, name = e.split("\t", 1)
                mode, typ, sha, size = meta.split()
                out[name] = dict(path=name, mode=mode, type=typ, sha=sha, size=int(size))
        return out

    def text(self, full, name, ref="main"):
        return self.git(full, "show", f"{ref}:{name}").decode()

    def tree(self, full, base, entries):
        with tempfile.TemporaryDirectory() as d:
            env = {"GIT_INDEX_FILE": d + "/index"}
            if base:
                self.git(full, "read-tree", base, env=env)
            have = self.files(full, base) if base else {}
            lines = []
            for e in entries:
                if "sha" in e and e["sha"] is None:
                    if e["path"] not in have:
                        raise KeyError("GitRPC::BadObjectState")
                    lines.append(f"0 {'0' * 40}\t{e['path']}")
                else:
                    lines.append(f"{e['mode']} {e.get('sha') or self.blob(full, e['content'].encode())}\t{e['path']}")
            self.git(full, "update-index", "--add", "--index-info", inp=("\n".join(lines) + "\n").encode(), env=env)
            return self.git(full, "write-tree", env=env).decode().strip()

    # one request: (status, headers, body bytes)
    def answer(self, method, url, headers, body):
        with self.lock:
            u = urlparse(url); path, q = unquote(u.path), parse_qs(u.query)
            h = {k.lower(): v for k, v in headers.items()}
            self.log.append((method, path, len(body or b"")))
            base = {"Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": EXPOSE, "Content-Type": "application/json; charset=utf-8", "X-RateLimit-Remaining": "4990"}
            if method == "OPTIONS":
                asked = [x.strip().lower() for x in h.get("access-control-request-headers", "").split(",") if x.strip()]
                extra = [x for x in asked if x not in ALLOW.lower().split(", ")]
                return (403 if extra else 204), {**base, "Access-Control-Allow-Headers": ALLOW, "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE"}, b""

            def out(code, obj, **more):
                return code, {**base, **{k.replace("_", "-"): v for k, v in more.items()}}, json.dumps(obj).encode()
            no = lambda code, m: out(code, {"message": m, "documentation_url": "https://docs.github.com/rest"})
            for i, (rx, code, extra, msg) in enumerate(self.fail):
                if re.search(rx, method + " " + path):
                    self.fail.pop(i)
                    return code, {**base, **extra}, json.dumps({"message": msg}).encode()
            tok = re.sub(r"^(Bearer|token) ", "", h.get("authorization", ""))
            k = KEYS.get(tok)
            if not k or tok in self.dead:
                return no(401, "Bad credentials")
            if k["scopes"] is not None:
                base["X-OAuth-Scopes"] = k["scopes"]
            J = json.loads(body) if body else {}
            if path == "/user":
                return out(200, {"login": k["login"], "id": 1})
            if path == "/user/repos" and method == "POST":
                if not k["make"]:
                    return no(403 if k["scopes"] is None else 404, "Resource not accessible by personal access token" if k["scopes"] is None else "Not Found")
                full = k["login"] + "/" + J["name"]
                if self.path(full).exists():
                    return no(422, "Repository creation failed.")
                self.make(full, J.get("auto_init"))
                if not J.get("private"):
                    self.public.add(full)
                return out(201, self.repo(full))
            m = re.match(r"^/repos/([^/]+/[^/]+)(/.*)?$", path)
            if not m:
                return no(404, "Not Found")
            full, rest = m.group(1), m.group(2) or ""
            if not self.path(full).exists() or (k["only"] is not None and full.split("/")[1] not in k["only"]):
                return no(404, "Not Found")
            if method != "GET" and not k["write"]:
                return no(403, "Resource not accessible by personal access token")
            if not rest:
                return out(200, self.repo(full))
            head = self.git(full, "rev-parse", "-q", "--verify", "refs/heads/main", ok=False).stdout.decode().strip()
            if not head and rest.startswith("/git/"):
                return no(409, "Git Repository is empty.")
            m = re.match(r"^/git/refs?/heads/(.+)$", rest)
            if m and method == "GET":
                return (304, {**base, "ETag": f'"{head}"'}, b"") if h.get("if-none-match") == f'"{head}"' else out(200, {"ref": "refs/heads/main", "object": {"type": "commit", "sha": head}}, ETag=f'"{head}"') if m.group(1) == "main" else no(404, "Not Found")
            if m and method == "PATCH":
                if self.before_ref:
                    f, self.before_ref = self.before_ref, None
                    f(); head = self.git(full, "rev-parse", "refs/heads/main").decode().strip()
                if not J.get("force") and self.git(full, "merge-base", "--is-ancestor", head, J["sha"], ok=False).returncode:
                    return no(422, "Update is not a fast forward")
                self.git(full, "update-ref", "refs/heads/main", J["sha"])
                return out(200, {"ref": "refs/heads/main", "object": {"type": "commit", "sha": J["sha"]}})
            m = re.match(r"^/git/commits/([0-9a-f]{40})$", rest)
            if m:
                return out(200, {"sha": m.group(1), "tree": {"sha": self.git(full, "rev-parse", m.group(1) + "^{tree}").decode().strip()}})
            if rest == "/git/commits":
                return out(201, {"sha": self.commit(full, J["message"], J["tree"], J["parents"])})
            if rest == "/git/trees":
                try:
                    return out(201, {"sha": self.tree(full, J.get("base_tree"), J["tree"])})
                except KeyError as e:
                    return no(422, str(e))
            m = re.match(r"^/git/trees/([^/]+)$", rest)
            if m:
                files = self.files(full, m.group(1)) if "recursive" in q else {}
                dirs = sorted({"/".join(p.split("/")[:i]) for p in files for i in range(1, p.count("/") + 1)})
                return out(200, {"sha": "x", "truncated": False, "tree": [{"path": d, "type": "tree", "mode": "040000"} for d in dirs] + list(files.values())})
            if rest == "/git/blobs":
                return out(201, {"sha": self.blob(full, J["content"].encode() if J.get("encoding") != "base64" else base64.b64decode(J["content"]))})
            m = re.match(r"^/git/blobs/([0-9a-f]{40})$", rest)
            if m:
                b = self.git(full, "cat-file", "blob", m.group(1))
                return (200, {**base, "Content-Type": "application/vnd.github.raw+json; charset=utf-8"}, b) if "raw" in h.get("accept", "") else out(200, {"content": base64.b64encode(b).decode(), "encoding": "base64"})
            m = re.match(r"^/contents/(.+)$", rest)
            if m and method == "PUT":
                old = self.files(full) if head else {}
                if m.group(1) in old and "sha" not in J:
                    return no(422, 'Invalid request.\n\n"sha" wasn\'t supplied.')
                t = self.tree(full, head or None, [dict(path=m.group(1), mode="100644", type="blob", sha=self.blob(full, base64.b64decode(J["content"])))])
                c = self.commit(full, J["message"], t, [head] if head else [])
                self.git(full, "update-ref", "refs/heads/main", c)
                return out(201, {"commit": {"sha": c}})
            if m:
                d = m.group(1).rstrip("/") + "/"
                L = {}
                for p, f in self.files(full).items() if head else ():
                    if p.startswith(d):
                        n = p[len(d):].split("/")[0]
                        L[n] = dict(name=n, path=d + n, type="file" if d + n == p else "dir", sha=f["sha"], size=f["size"])
                if not L:
                    return no(404, "Not Found")
                body = json.dumps(list(L.values())).encode()
                tag = 'W/"' + hashlib.sha256(body).hexdigest() + '"'
                if h.get("if-none-match") == tag:
                    return 304, {**base, "ETag": tag}, b""
                return 200, {**base, "ETag": tag}, body
            return no(404, "Not Found")

    def repo(self, full):
        return {"full_name": full, "name": full.split("/")[1], "private": full not in self.public, "html_url": "https://github.com/" + full, "default_branch": "main", "permissions": {"admin": True, "push": True, "pull": True}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", required=True, help="folder for the repositories")
    ap.add_argument("--port", type=int, default=8799)
    a = ap.parse_args()
    hub = Hub(a.dir)

    class H(BaseHTTPRequestHandler):
        def do(self):
            n = int(self.headers.get("content-length") or 0)
            code, head, body = hub.answer(self.command, self.path, dict(self.headers), self.rfile.read(n) if n else b"")
            self.send_response(code)
            for k, v in head.items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        do_GET = do_POST = do_PATCH = do_PUT = do_OPTIONS = do

        def log_message(self, *a):
            pass
    print(f"stand-in for api.github.com on http://127.0.0.1:{a.port}, repositories in {a.dir}")
    ThreadingHTTPServer(("127.0.0.1", a.port), H).serve_forever()


if __name__ == "__main__":
    main()
