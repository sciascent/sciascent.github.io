"""Git over http with tokens, answering the way github.com does, on top of real bare repositories.

  python tests/git_http.py --root DIR --port 8090      DIR/LOGIN/NAME.git; tokens: see TOKENS

Used to test src/repo/HPC/sciascent_hpc.py with --url http://127.0.0.1:8090/LOGIN/NAME.git --key FILE.
"""
import argparse
import base64
import os
import re
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

A = "a" * 36
TOKENS = {"github_pat_write" + A: "write", "github_pat_read" + A: "read", "github_pat_other" + A: "none"}


def server(root, port, log=None, public=()):
    class Git(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def say(self, code, text, **h):
            self.send_response(code)
            for k, v in {"Content-Type": "text/plain", "Content-Length": str(len(text)), **h}.items():
                self.send_header(k.replace("_", "-"), v)
            self.end_headers()
            self.wfile.write(text.encode())

        def do_GET(self):
            path, _, query = self.path.partition("?")
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0)) if self.headers.get("Transfer-Encoding") != "chunked" else self.chunks()
            m = re.match(r"^/([\w.-]+/[\w.-]+?)\.git/(info/refs|git-(?:upload|receive)-pack)$", path)
            auth = base64.b64decode((self.headers.get("Authorization") or "Basic ").split(" ", 1)[1]).decode()
            if log is not None:
                log.append((self.command, self.path, auth))
            if not auth and m and m.group(1) in public and "receive-pack" not in self.path:
                return self.say(200, "refs")
            if not auth:
                return self.say(401, "No anonymous write access.", WWW_Authenticate='Basic realm="GitHub"')
            may = TOKENS.get(auth.partition(":")[2])
            if not may:
                return self.say(401, "Invalid username or token. Password authentication is not supported for Git operations.", WWW_Authenticate='Basic realm="GitHub"')
            if not m or may == "none" or not (Path(root) / (m.group(1) + ".git")).is_dir():
                return self.say(404, "Repository not found.")
            if "receive-pack" in self.path and may != "write":
                return self.say(403, "Write access to repository not granted.")
            env = {**os.environ, "GIT_PROJECT_ROOT": str(root), "GIT_HTTP_EXPORT_ALL": "1", "PATH_INFO": path, "QUERY_STRING": query, "REQUEST_METHOD": self.command, "REMOTE_USER": "x", "REMOTE_ADDR": "127.0.0.1",
                   "CONTENT_TYPE": self.headers.get("Content-Type", ""), "CONTENT_LENGTH": str(len(body)), "HTTP_CONTENT_ENCODING": self.headers.get("Content-Encoding", ""), "GIT_PROTOCOL": self.headers.get("Git-Protocol", ""),
                   "GIT_CONFIG_COUNT": "3", "GIT_CONFIG_KEY_0": "safe.directory", "GIT_CONFIG_VALUE_0": "*", "GIT_CONFIG_KEY_1": "uploadpack.allowFilter", "GIT_CONFIG_VALUE_1": "true", "GIT_CONFIG_KEY_2": "http.receivepack", "GIT_CONFIG_VALUE_2": "true"}
            out = subprocess.run(["git", "http-backend"], input=body, stdout=subprocess.PIPE, env=env).stdout
            head, _, data = out.partition(b"\r\n\r\n")
            H = dict(x.split(": ", 1) for x in head.decode().split("\r\n"))
            self.send_response(int(H.pop("Status", "200 OK").split()[0]))
            for k, v in {**H, "Content-Length": str(len(data))}.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        do_POST = do_GET

        def chunks(self):
            out = b""
            while True:
                n = int(self.rfile.readline().strip() or b"0", 16)
                if not n:
                    self.rfile.readline()
                    return out
                out += self.rfile.read(n)
                self.rfile.readline()

    return ThreadingHTTPServer(("127.0.0.1", port), Git)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", required=True, help="folder with the bare repositories")
    ap.add_argument("--port", type=int, default=8090)
    ap.add_argument("--public", action="append", default=[], metavar="LOGIN/NAME", help="a repository anybody can see")
    a = ap.parse_args()
    print("http://127.0.0.1:%d" % a.port, *TOKENS)
    server(a.root, a.port, public=a.public).serve_forever()
