#!/usr/bin/env python3
"""Keep the SciAscent HPC tracker up to date from any cluster that uses Slurm.

Asks Slurm for your jobs, reads how far the simulations are and writes HPC/<cluster>.csv in your private
SciAscent_Data repository on GitHub, where the app finds it. The hours used of your allocations go next to it.

Set it up once, on a login node:

  python3 sciascent_hpc.py setup --repo YOUR_LOGIN

It asks for your GitHub key, which has to be allowed to write to that repository: paste a token, or name the file of
an SSH key. It never makes a key. With --key FILE it does not ask; the file holds a token or an SSH key.

Then it sends the first list and chooses how it keeps running: with cron if the cluster lets you (also while you are
logged out), and in any case with a few lines in your .bashrc that catch up when you log in. It stays on the login
node, for a second or two each time, and never starts a job, so it takes nothing from your allocation.

  python3 sciascent_hpc.py status                what it does and when it last worked
  python3 sciascent_hpc.py update                update now
  python3 sciascent_hpc.py update --dry-run      only show the table
  python3 sciascent_hpc.py remove                take it all away again

A job belongs to the project its hours are for. When those serve several projects, rules put the jobs in the right one.
They are tried in order on the name, folder and account of each job:

  python3 sciascent_hpc.py setup --map "lyso|hewl=Lysozyme folding" --map "^mem_=Membranes"

Allocations come from the command "billing" where there is one, or else from the limits Slurm itself has. For any
other command that prints a table with an account, the hours used and the limit (or what is left):

  python3 sciascent_hpc.py setup --billing "saldo -b"

In the app each one is an HPC project: hours on a cluster, which you connect there to the project they are for. They are
named after the account, or with --alloc. Accounts with one name are added together, an empty name leaves an account out:

  python3 sciascent_hpc.py setup --alloc "p1002c=My grant" --alloc "p1002g=My grant" --alloc "shared="

A cluster with no way out to the internet can be followed from another Linux machine that reaches it by ssh
without asking for a password. Run setup there and add --ssh NAME.

It lives in ~/.sciascent and only reads your jobs. Python 3.6 or later, git 2.3 or later, nothing to install.
"""
import argparse
import base64
import csv
import datetime as dt
import getpass
import hashlib
import io
import json
import os
import pwd
import random
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

VERSION = "2.5"
COLUMNS = ["name", "job_id", "status", "project", "hpc_project", "cluster", "software", "type", "nodes", "cores", "gpus", "submitted",
           "started", "ended", "walltime_h", "done", "target", "unit", "path", "notes"]
ASK = ["JobID", "JobName", "State", "Submit", "Start", "End", "AllocNodes", "ReqNodes", "AllocCPUS", "ReqCPUS",
       "AllocTRES", "ReqTRES", "Timelimit", "Partition", "Account", "WorkDir"]
MONEY = ["name", "project", "cluster", "unit", "total", "used", "start", "end", "notes"]
STATES = {"PENDING": "queued", "CONFIGURING": "queued", "REQUEUED": "queued", "SUSPENDED": "queued", "RESIZING": "running",
          "RUNNING": "running", "COMPLETING": "running", "COMPLETED": "done", "CANCELLED": "cancelled", "REVOKED": "cancelled", "ENDED": "done"}
UNKNOWN = "Ended. This cluster keeps no record of how"
OVER = ("done", "failed", "cancelled")
SKIP = r"^(interactive|bash|sh|zsh|sciascent|sys/dashboard/.*)$"
EVERY = [5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 720, 1440]
GITHUB = "https://github.com/"
CUT = "=====sciascent====="
GAP = "\n=====the middle was not read=====\n"
# https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
GITHUB_KEYS = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
               "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEmKSENjQEezOmxkZMy7opKgwFB9nkt5"
               "YRrYMjNuG5N87uRgg6CLrbo5wAdT/y6v0mKV0U2w0WZ2YB/++Tpockg="]


class Trouble(Exception):
    """something the person can act on"""


class KeyTrouble(Trouble):
    """another key would help"""


# ---------------------------------------------------------------------------------------------- small things
def run(cmd, env=None, cwd=None, give=None, wait=180):
    """(exit code, output, errors); 124 if it took too long, 127 if there is no such command"""
    try:
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE if give is not None else subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, env=env, cwd=cwd, start_new_session=True)
    except OSError as e:
        return 127, "", "%s: %s" % (cmd[0], e.strerror)
    try:
        out, err = p.communicate(give.encode("utf-8") if give is not None else None, timeout=wait)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        p.communicate()
        return 124, "", "%s did not answer within %d seconds" % (cmd[0], wait)
    return p.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace")


def last_line(text):
    lines = [x.strip() for x in (text or "").splitlines() if x.strip()]
    return lines[-1] if lines else ""


def first_line(*texts):
    for text in texts:
        for x in (text or "").splitlines():
            if x.strip():
                return x.strip()
    return ""


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "cluster"


def ago(t):
    if not t:
        return "never"
    s = max(0, time.time() - t)
    return "just now" if s < 90 else count(int(s / 60), "minute") + " ago" if s < 5400 else count(int(s / 3600), "hour") + " ago" if s < 129600 else count(int(s / 86400), "day") + " ago"


def count(n, word):
    return "%d %s%s" % (n, word, "" if n == 1 else "s")


def often(every):
    return "%d minutes" % every if every < 60 else "hour" if every == 60 else "%d hours" % (every // 60)


def load(path, other):
    try:
        with open(path, encoding="utf-8") as h:
            d = json.load(h)
        return d if isinstance(d, type(other)) else other
    except (OSError, ValueError):
        return other


def write(path, text, mode=0o600):
    """all of it or nothing"""
    tmp = "%s.%d" % (path, os.getpid())
    with open(tmp, "w", encoding="utf-8") as h:
        h.write(text)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


# ---------------------------------------------------------------------------------------------- Slurm
def when(text):
    """a time from sacct as UTC, or nothing"""
    m = re.match(r"^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)([+-]\d{4})?$", (text or "").strip())
    if not m:
        return ""
    base = dt.datetime.strptime(m.group(1), "%Y-%m-%dT%H:%M:%S")
    if m.group(2):
        z = m.group(2)
        base -= dt.timedelta(minutes=int(z[0] + "1") * (int(z[1:3]) * 60 + int(z[3:5])))
        return base.strftime("%Y-%m-%dT%H:%M:%SZ")
    return stamp(time.mktime(base.timetuple()))             # an older Slurm: the time of this machine


def stamp(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def seconds(iso):
    return (dt.datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ") - dt.datetime(1970, 1, 1)).total_seconds() if iso else None


def hours(limit):
    """2-00:00:00, 48:00:00 or 30:00 as hours"""
    m = re.match(r"^(?:(\d+)-)?(\d+):(\d\d)(?::(\d\d))?$", (limit or "").strip())
    if not m:
        return ""
    d, a, b, c = m.groups()
    s = int(a) * 3600 + int(b) * 60 + int(c) if c else int(a) * 60 + int(b)
    return "%g" % round((int(d or 0) * 86400 + s) / 3600.0, 3)


def gpus(tres):
    m = re.search(r"gres/gpu=(\d+)", tres or "") or re.search(r"gres/gpu:[^=,]+=(\d+)", tres or "")
    return m.group(1) if m else ""


def members(text):
    """the numbers in 1-5,8,10-20:5%2"""
    out = []
    for part in text.split("%")[0].split(","):
        m = re.match(r"^(\d+)(?:-(\d+)(?::(\d+))?)?$", part.strip())
        if m:
            out += range(int(m.group(1)), int(m.group(2) or m.group(1)) + 1, int(m.group(3) or 1))
    return out


def sacct(cfg, extra):
    env = dict(os.environ, SLURM_TIME_FORMAT="%Y-%m-%dT%H:%M:%S%z", SLURM_BITSTR_LEN="0")
    code, out, err = run(shlex.split(cfg["sacct"]) + ["-X", "-P", "-n", "-o", ",".join(ASK)] + extra, env=env)
    if code:
        raise Trouble("sacct did not work here: " + (last_line(err) or last_line(out) or "exit code %d" % code))
    return cells(out, ASK)


def cells(out, names):
    rows = []
    for line in out.splitlines():
        v = line.split("|")
        if len(v) < len(names):
            continue
        if len(v) > len(names):                             # a | inside the name of the job
            v = [v[0], "|".join(v[1:len(v) - len(names) + 2])] + v[len(v) - len(names) + 2:]
        rows.append(dict(zip(names, v)))
    return rows


def queue(cfg, days, seen, now):
    """for a cluster that keeps no record of finished jobs: what the queue shows, and what this script saw there before"""
    names = ["JobID", "JobName", "State", "Submit", "Start", "End", "AllocNodes", "AllocCPUS", "Gres", "Timelimit", "Partition", "Account", "WorkDir"]
    env = dict(os.environ, SLURM_TIME_FORMAT="%Y-%m-%dT%H:%M:%S%z", SLURM_BITSTR_LEN="0")
    code, out, err = run(["squeue", "-h", "-t", "all", "-u", cfg["user"], "-o", "%i|%j|%T|%V|%S|%e|%D|%C|%b|%l|%P|%a|%Z"] + (["-p", cfg["partition"]] if cfg["partition"] else []), env=env)
    if code:
        raise Trouble("squeue did not work here: " + (last_line(err) or last_line(out) or "exit code %d" % code))
    rows = []
    for r in cells(out, names):
        m, over = re.search(r"gpu(?::[A-Za-z][\w.-]*)?(?:[:=](\d+))?", r["Gres"]), STATES.get(r["State"], "failed") in OVER
        r.update(AllocTRES="gres/gpu=%d" % (int(m.group(1) or 1) * int(r["AllocNodes"] or 1)) if m else "", ReqTRES="", ReqNodes=r["AllocNodes"], ReqCPUS=r["AllocCPUS"])
        if not over:
            r["End"] = ""                                   # an estimate
        elif r["Start"] == r["End"] and r["State"].startswith("CANCELLED"):
            r["Start"] = ""                                 # it never began
        rows.append(r)
        if "[" not in r["JobID"]:
            seen[r["JobID"]] = {"row": r, "at": now, "over": over}
    here = {r["JobID"] for r in rows}
    for k in [k for k in seen if k not in here]:
        x = seen[k]
        if not x["over"]:                                   # it left the queue since the last look
            x["row"].update(State="ENDED", End=time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(now)))
            x.update(at=now, over=True)
        if now - x["at"] > days * 86400:
            del seen[k]
        else:
            rows.append(x["row"])
    return rows


def choose(cfg):
    """sacct if Slurm keeps a record of jobs here, or else squeue"""
    if cfg["source"] in ("sacct", "squeue"):
        return
    try:
        sacct(cfg, ["-u", cfg["user"], "-S", "now"])
        cfg["source"] = "sacct"
    except Trouble as e:
        if not re.search(r"disabled|not enabled|No such file|not configured", str(e), re.I):
            raise Trouble("%s\nIf it never works on this cluster, add --source squeue to go by the queue alone." % e)
        cfg["source"] = "squeue"


def listing(cfg, days, known, now):
    """the jobs Slurm knows, with every job array complete"""
    choose(cfg)
    if cfg["source"] == "squeue":
        return queue(cfg, days, known.setdefault("queue", {}), now)
    user = ["-u", cfg["user"]]
    rows = sacct(cfg, user + ["-S", time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(time.time() - days * 86400))]
                 + (["-r", cfg["partition"]] if cfg["partition"] else []))
    arrays = sorted({r["JobID"].split("_")[0] for r in rows if "_" in r["JobID"]})
    rows = [r for r in rows if "_" not in r["JobID"]]
    for i in range(0, len(arrays), 50):
        rows += sacct(cfg, user + ["-j", ",".join(arrays[i:i + 50])])
    return rows


def collect(cfg, days, known=None):
    """the rows of the table; known: what was read from the files of jobs that are over, kept for the next time"""
    known, now, jobs, arrays = {} if known is None else known, time.time(), [], {}
    files, sizes = known.setdefault("files", {}), known.setdefault("arrays", {})
    on_gpus = {}
    for r in listing(cfg, days, known, now):
        if cfg["name"] and not re.search(cfg["name"], r["JobName"]):
            continue
        if cfg["skip"] and re.search(cfg["skip"], r["JobName"]):
            continue
        state = r["State"].split(" ")[0].upper()
        status = STATES.get(state, "failed")
        start, end = when(r["Start"]), when(r["End"])
        if status == "queued":
            start = end = ""                                # an estimate, not a start
        project = cfg["project"]
        for rule in cfg["map"]:
            pat, _, name = rule.rpartition("=")
            if any(re.search(pat, r[k]) for k in ("JobName", "WorkDir", "Account")):
                project = name
                break
        if r["Account"]:
            on_gpus.setdefault(r["Account"], []).append(bool(gpus(r["AllocTRES"] or r["ReqTRES"])))
        nodes = r["AllocNodes"] if r["AllocNodes"] not in ("", "0") else r["ReqNodes"]
        cores = r["AllocCPUS"] if r["AllocCPUS"] not in ("", "0") else r["ReqCPUS"]
        job = {"name": r["JobName"], "job_id": r["JobID"], "status": status, "project": project, "hpc_project": r["Account"], "cluster": cfg["cluster"],
               "software": cfg["software"], "type": cfg["type"], "nodes": nodes, "cores": cores,
               "gpus": gpus(r["AllocTRES"] or r["ReqTRES"]), "submitted": when(r["Submit"]), "started": start, "ended": end,
               "walltime_h": hours(r["Timelimit"]), "done": "", "target": "", "unit": "", "path": r["WorkDir"],
               "notes": UNKNOWN if state == "ENDED" else state if status == "failed" and state != "FAILED" else "", "_index": None}
        m = re.match(r"^(\d+)_(?:(\d+)|\[(.*)\])$", r["JobID"])
        if not m:
            jobs.append(job)
            continue
        for i in [int(m.group(2))] if m.group(2) else members(m.group(3)):
            arrays.setdefault(m.group(1), []).append(dict(job, job_id="%s_%d" % (m.group(1), i), _index=i))
    for base in arrays:
        tasks = sorted(arrays[base], key=lambda t: t["_index"])
        if len(tasks) <= cfg["array_rows"]:
            jobs += [dict(t, name="%s [%d]" % (t["name"], t["_index"])) for t in tasks]
        else:
            sizes[base] = max(len(tasks), sizes.get(base, 0))   # a task that is just starting can be missing for a moment
            jobs.append(together(base, tasks, sizes[base], now))
    known["arrays"] = {b: sizes[b] for b in sizes if b in arrays}
    for account in on_gpus:                                 # what the hours of an account are, if nothing says it
        known.setdefault("units", {}).setdefault(account, "GPU-h" if all(on_gpus[account]) else "CPU-h")
    if cfg["progress"]:
        follow(cfg, jobs, now, files)
    jobs.sort(key=lambda j: (j["submitted"], [int(x) for x in re.findall(r"\d+", j["job_id"])]))
    return [{k: j[k] for k in COLUMNS} for j in jobs]


def together(base, tasks, size, now):
    """one row for a large job array, counting its tasks"""
    n = {s: sum(1 for t in tasks if t["status"] == s) for s in OVER + ("running", "queued")}
    left, first = n["running"] + n["queued"], min([t["started"] for t in tasks if t["started"]] or [""])
    last = "" if left else max([t["ended"] for t in tasks if t["ended"]] or [""])
    used = sum(int(t["cores"] or 0) * max(0, (seconds(t["ended"]) or now) - seconds(t["started"])) for t in tasks if t["started"])
    span = (seconds(last) or now) - seconds(first) if first else 0
    return dict(tasks[0], job_id=base, _index=-1, started=first, ended=last, done=str(n["done"]), target=str(size), unit="tasks",
                status="running" if left and first else "queued" if left else "failed" if n["failed"] else "cancelled" if n["cancelled"] else "done",
                cores=str(max(int(tasks[0]["cores"] or 0), int(round(used / span)))) if span > 0 else tasks[0]["cores"],    # in use, on average
                notes="%d of %s failed" % (n["failed"], count(size, "task")) if n["failed"] and not left else "")


# ---------------------------------------------------------------------------------------------- how far a run is
def local(text, form):
    try:
        return time.mktime(time.strptime(re.sub(r"\s+", " ", text), form))
    except ValueError:
        return None


def ends(path, tail=1 << 20):
    """the text of a file, without the middle if it is large"""
    with open(path, "rb") as h:
        size = os.fstat(h.fileno()).st_size
        if size <= max(4 << 20, tail + 400000):
            return h.read().decode("utf-8", "replace")
        head = h.read(400000)
        h.seek(-tail, 2)
        return head.decode("utf-8", "replace") + GAP + h.read().decode("utf-8", "replace")


def number(text, pattern, last=False):
    m = re.findall(pattern, text, re.M)
    return float(m[-1 if last else 0]) if m else None


def g(x):
    return "%g" % round(x, 4)


def gromacs(text):
    kind = re.search(r"^\s*integrator\s*=\s*(\S+)", text, re.M)
    out = {"software": "GROMACS"}
    at = re.findall(r"^Started mdrun on rank \d+ (.+?)\s*$", text.split(GAP)[-1], re.M)       # the latest start, if it was read
    out["began"] = local(at[-1], "%a %b %d %H:%M:%S %Y") if at else None
    if not kind:
        return out
    if not re.match(r"md|sd|bd", kind.group(1)):
        return dict(out, type="Minimisation")
    out["type"] = "Classical MD"
    step, steps = number(text, r"^\s*dt\s*=\s*([\d.eE+-]+)"), number(text, r"^\s*nsteps\s*=\s*(-?\d+)", True)
    given = number(text, r"^Overriding nsteps with value passed on the command line: (-?\d+) steps", True)
    begin = (number(text, r"^\s*tinit\s*=\s*([\d.eE+-]+)") or 0) + (number(text, r"^\s*init-step\s*=\s*(\d+)") or 0) * (step or 0)
    t = number(text, r"^\s+Step\s+Time[^\n]*\n\s+\d+\s+([\d.]+)", True)
    if t is not None and step:
        out.update(done=g((t - begin) / 1000), unit="ns")
        steps = steps if given is None else given
        if steps and steps > 0 and steps * step >= t - begin - step:   # a run that was extended does not say its new length
            out["target"] = g(steps * step / 1000)
    return out


def cp2k(text):
    out, mark = {"software": "CP2K"}, r"PROGRAM STARTED AT\s+(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)"
    at = re.findall(mark, text.split(GAP)[-1])
    if at:
        text = text[text.rindex("PROGRAM STARTED AT"):]     # CP2K adds a new run to the end of the same file
    out["began"] = local(at[-1], "%Y-%m-%d %H:%M:%S") if at else None
    kind, mixed = re.search(r"^ GLOBAL\| Run type\s+(\S+)", text, re.M), "Number of QM atoms:" in text
    kind = kind.group(1).upper() if kind else ""
    if kind.startswith("BAND"):
        out["type"] = "QM/MM NEB" if mixed else "NEB"
    elif re.match(r"GEO|CELL", kind):
        out["type"] = "QM/MM optimisation" if mixed else "Optimisation"
    elif kind in ("MD", "MOLECULAR_DYNAMICS"):
        out["type"] = "QM/MM MD" if mixed else "MD"
        steps, step = number(text, r"MD(?:_PAR)?\| Number of [Tt]ime [Ss]teps\s+(\d+)"), number(text, r"MD(?:_PAR)?\| Time [Ss]tep \[fs\]\s+([\d.]+)")
        first, t = number(text, r"(?:MD\| Step number|STEP NUMBER\s*=)\s+(\d+)"), number(text, r"(?:MD\| Time \[fs\]|TIME \[fs\]\s*=)\s+([\d.]+)", True)
        if t is not None:
            out.update(done=g(t / 1000), unit="ps")
            if steps and step and first and (first - 1 + steps) * step >= t - step:            # a restart goes on counting from where the last run stopped
                out["target"] = g((first - 1 + steps) * step / 1000)
    return out


def amber(text):
    out = {"software": "AMBER"}
    at = re.search(r"^\| Run on (\d\d/\d\d/\d{4}) at (\d\d:\d\d:\d\d)", text, re.M)
    out["began"] = local(" ".join(at.groups()), "%m/%d/%Y %H:%M:%S") if at else None
    if number(text, r"^\s+imin\s+=\s+(\d+)"):
        return dict(out, type="Minimisation")
    out["type"] = "QM/MM MD" if number(text, r"\bifqnt\s*=\s*(\d+)") else "Classical MD"
    steps, step, n = number(text, r"^\s+nstlim\s+=\s+(\d+)"), number(text, r"^\s+t\s+=\s+[\d.]+, dt\s+=\s+([\d.]+)"), number(text, r"^ NSTEP =\s+(\d+)", True)
    if steps and step and n is not None:
        out.update(done=g(n * step / 1000), target=g(steps * step / 1000), unit="ns")
    return out


def read(path):
    """what a file says about its run, or nothing if it is not from a program known here"""
    try:
        text = ends(path)
        if re.search(r":-\).*GROMACS.*\(-:", text[:400000]):
            return gromacs(text)
        if " CP2K| version string" in text[:400000]:
            if not re.search(r"MD\| Time \[fs\]|TIME \[fs\]", text) and os.path.getsize(path) > 4 << 20:
                text = ends(path, 16 << 20)                 # a step can print a lot
            return cp2k(text)
        if re.search(r"^\s+Amber \d+ (SANDER|PMEMD)", text[:20000], re.M):
            return amber(text)
        if "Entering Gaussian System" in text[:20000]:
            return {"software": "Gaussian"}
        if re.search(r"^\s+\* O   R   C   A \*", text[:20000], re.M):
            return {"software": "ORCA"}
    except (OSError, ValueError):
        pass
    return None


def outputs(folder, since):
    """(time of the last change, path) of the output files in a folder and the two levels below it"""
    out, todo, seen = [], [(folder, 0)], 0
    while todo and seen < 250 and len(out) < 2000:
        d, depth = todo.pop(0)
        seen += 1
        try:
            with os.scandir(d) as L:
                for e in L:
                    if e.name.startswith((".", "#")):
                        continue
                    if e.is_dir(follow_symlinks=False):
                        if depth < 2:
                            todo.append((e.path, depth + 1))
                    elif re.search(r"\.(log|out|mdout)$|^mdout", e.name):
                        m = e.stat().st_mtime
                        if m >= since:
                            out.append((m, e.path))
        except OSError:
            continue
    return sorted(out, reverse=True)


def words(text):
    return {w for w in re.split(r"[^a-z0-9]+", text.lower()) if w and w not in ("md", "log", "out", "prod", "mdout", "slurm")}


def fits(j, m, began):
    """could a file last written at m, of a run that began then, be from this job?"""
    start, end = seconds(j["started"]), seconds(j["ended"])
    return m >= start and (end is None or m <= end + 600) and (began is None or start - 5 <= began <= (end or time.time()) + 5)


def owner(jobs, m, began, rel):
    """which of the jobs that could have written it did: the one that was running when the run began, or else by the number
    of the job in the path, by numbers and words both names have, or by the job that had just started. Nobody, if that does
    not settle it. And whether they are all of a kind, such as the tasks of an array"""
    rivals = [x for x in jobs if fits(x, m, began)]
    if began is not None:
        rivals = [x for x in rivals if seconds(x["started"]) <= began <= (seconds(x["ended"]) or time.time())] or rivals
    if len(rivals) == 1:
        return rivals[0], True
    plain = lambda text: {x.lstrip("0") or "0" for x in re.findall(r"\d+", text)}
    nums, w, score = plain(rel), words(rel), []
    for j in rivals:
        base = j["job_id"].split("_")[0]
        mine = len(base) > 3 and base in nums and (j["_index"] is None or j["_index"] < 0 or str(j["_index"]) in nums - {base})
        score.append((100 if mine else 0) + 10 * len(nums & plain(j["name"])) + len({x for x in w & words(j["name"]) if not x.isdigit()}))
    best = [j for j, x in zip(rivals, score) if x == max(score)]
    if len(best) > 1 and began is not None:
        best = [j for j in best if 0 <= began - seconds(j["started"]) <= 120]
    return best[0] if len(best) == 1 else None, len({re.sub(r"\d+", "", j["name"]) for j in rivals}) == 1


def follow(cfg, jobs, now, known):
    """fill in software, type, done and target from the files of each job"""
    keys, stop, folders = ("software", "type", "done", "target", "unit"), now + 60, {}
    for j in jobs:
        if j["started"] and j["path"]:
            folders.setdefault(j["path"], []).append(j)
    fresh = {}
    for folder in folders:
        here = folders[folder]
        todo = [j for j in here if j["job_id"] not in known or j["status"] not in OVER]
        if todo and time.time() < stop and os.path.isdir(folder):
            files, seen = outputs(folder, min(seconds(j["started"]) for j in todo)), {}
            for j in sorted(todo, key=lambda x: x["started"], reverse=True):
                best, tries = {}, 0
                for m, path in files:
                    if tries >= 12 or time.time() > stop:
                        break
                    if not fits(j, m, None):
                        continue
                    if path not in seen:
                        tries += 1
                        seen[path] = read(path)
                    found = seen[path]
                    if not found or not fits(j, m, found.get("began")):
                        continue
                    who, alike = owner(here, m, found.get("began"), os.path.relpath(path, folder))
                    if who is None and "done" in found:
                        best = {k: found[k] for k in ("software", "type") if k in found} if alike else {}
                        break                               # it could be this one: better no progress than a wrong one
                    if who is not j and not (who is None and alike):
                        continue
                    best = dict(found, **{k: best[k] for k in best if k not in found}) if "done" in found or not best else best
                    if "done" in found:
                        break
                if time.time() < stop:
                    j["_read"] = {k: best[k] for k in keys if best.get(k)}
        for j in here:
            got = j.pop("_read", known.get(j["job_id"]))
            if got is not None and j["status"] in OVER and now - (seconds(j["ended"]) or now) > 900:
                fresh[j["job_id"]] = got                    # it will not change any more
            got = got or {}
            for k in keys:
                if got.get(k) and not (k in ("software", "type") and cfg[k]) and not (j["unit"] == "tasks" and k in ("done", "target", "unit")):
                    j[k] = got[k]
    known.clear()
    known.update(fresh)


def table(rows, columns=COLUMNS):
    h = io.StringIO()
    w = csv.DictWriter(h, columns, lineterminator="\n", extrasaction="ignore")
    w.writeheader()
    w.writerows(rows)
    return h.getvalue()


# ---------------------------------------------------------------------------------------------- allocations
FIELDS = {"name": "account accounts accountname accountid slurmaccount project projects projectname projectid bank group name allocation",
          "used": "used usage consumed spent charged utilized utilised totconsumed totalconsumed totalused usedtotal",
          "total": "limit total allocated granted awarded quota budget allocation grplimit totallimit totalallocated",
          "left": "remaining available left balance free unused remain", "start": "start startdate started begin from", "end": "end enddate ends expires expiry expiration expirationdate until"}


def column(head):
    """(what a column is, unit) from its title, or nothing"""
    h = head.lower()
    if "%" in h or "percent" in h:
        return None
    unit = "GPU-h" if "gpu" in h else "node-h" if "node" in h else "CPU-h" if "cpu" in h or "core" in h else ""
    h = re.sub(r"\(.*?\)|\[.*?\]", " ", h)
    h = re.sub(r"[^a-z]", "", re.sub(r"\b(in|of|cpu|gpu|node|core|hours?|hrs?|h|sus?|service|units?)\b", " ", re.sub(r"[_\W]+", " ", h)))
    return next(((f, unit) for f in ("name", "used", "total", "left", "start", "end") if h and h in FIELDS[f].split()), None)


def splits(line):
    """the cells of a line of a table, in the ways it can be read"""
    line = re.sub("[\u2502\u2503\u2551]", "|", line).strip()
    if "|" in line:
        return [[x.strip() for x in re.sub(r"^\||\|$", "", line).split("|")]]
    if "\t" in line:
        return [[x.strip() for x in line.split("\t")]]
    if line.count(",") > 1 and not re.search(r"\d,\d{3}\b", line):
        return [[x.strip().strip('"') for x in line.split(",")]]
    return [re.split(r"\s{2,}", line), line.split()]


def amount(text):
    t = re.sub(r"[\s,']|h(ours|rs)?$", "", text.strip().lower())
    if re.match(r"^\d+:\d\d:\d\d$", t):
        a, b, c = t.split(":")
        return int(a) + int(b) / 60.0 + int(c) / 3600.0
    m = re.match(r"^(\d+\.?\d*|\.\d+)([kmgt]?)$", t)
    return float(m.group(1)) * {"": 1, "k": 1e3, "m": 1e6, "g": 1e9, "t": 1e12}[m.group(2)] if m else None


def day(text):
    m = re.match(r"^(\d{4})[-/.]?(\d\d)[-/.]?(\d\d)(?:\D|$)", text.strip())
    return "-".join(m.groups()) if m else ""


def budget_table(text):
    """the allocations in what a command prints, whatever draws its table"""
    out, heads, seen = [], None, set()
    for line in re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", text).splitlines():
        if not re.search(r"[A-Za-z0-9]", line):
            continue
        ways = splits(line)
        for v in ways:
            c = [column(x) for x in v]
            have = {x[0] for x in c if x}
            if "name" in have and len(have & {"used", "total", "left"}) > 1:
                heads = c
                break
        else:
            v = next((v for v in ways if heads and len(v) == len(heads)), None)
            if not v:
                continue
            got = {}
            for x, h in zip(v, heads):
                if h:
                    got.setdefault(h, x)                    # of two columns with one title, the first
            name = next((got[k] for k in got if k[0] == "name" and got[k]), "")
            if not name or re.match(r"total\b", name, re.I):
                continue
            for unit in sorted({u for f, u in got if f in ("used", "total", "left")}):
                n = {f: amount(got.get((f, unit), "")) for f in ("used", "total", "left")}
                if n["total"] is None and None not in (n["used"], n["left"]):
                    n["total"] = n["used"] + n["left"]
                if n["used"] is None and None not in (n["total"], n["left"]):
                    n["used"] = n["total"] - n["left"]
                if n["total"] and n["used"] is not None and (name, unit) not in seen:
                    seen.add((name, unit))
                    out.append({"account": name, "unit": unit, "total": n["total"], "used": n["used"], "notes": "",
                                "start": next((day(got[k]) for k in got if k[0] == "start"), ""), "end": next((day(got[k]) for k in got if k[0] == "end"), "")})
    return out[:60]


def ask_command(command):
    """what a command of the cluster prints. It can also be a function that the login sets up"""
    parts = shlex.split(command)
    if not shutil.which(parts[0]):
        parts = ["bash", "-lc", command]
    code, out, err = run(parts, env=dict(os.environ, COLUMNS="250", LINES="60", NO_COLOR="1", PYTHONIOENCODING="utf-8"), wait=60)
    if code and not out.strip():
        raise Trouble("%s did not work: %s" % (command, first_line(err) or "exit code %d" % code))
    return out


def slurm_limits(cfg):
    """the hours Slurm lets an account or a QOS of yours use, and what it has counted"""
    code, out, err = run(["scontrol", "show", "assoc_mgr", "flags=assoc,qos", "users=" + cfg["user"]], wait=60)
    found = {}
    for block in re.split(r"\n(?=ClusterName=|QOS=)", "" if code else out):
        a, q = re.match(r"ClusterName=\S* Account=(\S+) UserName=(\S*)", block), re.match(r"QOS=([^\s(]+)", block)
        m = re.search(r"GrpTRESMins=(\S*)", block)
        if not m or not (a or q) or (q and not re.search(r"^\s+%s\(\d+\)\s*$" % re.escape(cfg["user"]), block, re.M)):
            continue                                        # a QOS nothing of yours runs in
        lim = {t: (int(x), int(y)) for t, x, y in re.findall(r"([\w/]+)=(\d+)\((\d+)\)", m.group(1)) if int(x)}
        use = [(u, lim[t], "") for t, u in (("gres/gpu", "GPU-h"), ("cpu", "CPU-h"), ("node", "node-h")) if t in lim]
        if not use and "billing" in lim:
            use = [("", lim["billing"], "In billing units of Slurm")]
        if use and (not a or not a.group(2) or a.group(1) not in found):      # a limit of the account counts before one of yours in it
            name = a.group(1) if a else q.group(1)
            found[name] = [{"account": name, "unit": u, "total": x / 60.0, "used": y / 60.0, "start": "", "end": "", "notes": n} for u, (x, y), n in use]
    return [x for name in found for x in found[name]]


def budgets(cfg):
    """the allocations, from where setup found them"""
    how = cfg["billing"]
    if not how:
        try:
            if shutil.which("billing") or not run(["bash", "-lc", "command -v billing"], wait=30)[0]:
                got = budget_table(ask_command("billing"))
                if got:
                    cfg["billing"] = "billing"
                    return got
        except Trouble:
            pass
        got = slurm_limits(cfg)
        cfg["billing"] = "slurm" if got else "-"
        return got
    if how in ("-", "off"):
        return []
    got = slurm_limits(cfg) if how == "slurm" else budget_table(ask_command(how))
    if not got:
        raise Trouble("Slurm shows no limits any more" if how == "slurm" else "%s printed no table with an account, the hours used and the limit" % how)
    return got


def survey(cfg, days, known=None):
    """the jobs and the allocations. Trouble with the second does not hold up the first"""
    known = {} if known is None else known
    rows, money, why = collect(cfg, days, known), [], ""
    try:
        money = budgets(cfg)
    except Trouble as e:
        why = str(e)
    for a in money:
        a["unit"] = a["unit"] or known.get("units", {}).get(a["account"], "CPU-h")
    return {"jobs": rows, "money": money, "why": why}


def christen(cfg, names, money):
    """the allocations as the tracker gets them, which are the HPC projects of the app. The name is what --alloc says, or the one it
    had before, or the account. Accounts with one name are added together, an empty name leaves an account out"""
    groups, split = {}, set(names.get("|split", []))
    for a in money:
        project = next((rule.rpartition("=")[2] for rule in cfg["map"] if re.search(rule.rpartition("=")[0], a["account"])), "")
        said = next((rule.partition("=")[2].strip() for rule in cfg["alloc"] if re.match("(?:%s)$" % rule.partition("=")[0], a["account"])), None)
        if said == "":
            continue
        name = said or names.get(a["account"]) or a["account"]
        names[a["account"]] = name                          # it stays, because the app knows the allocation by its name
        x = groups.setdefault((name, a["unit"]), {"name": name, "project": "", "cluster": cfg["cluster"], "unit": a["unit"], "total": 0, "used": 0, "start": "", "end": "", "notes": "", "of": []})
        x["total"] += float(a["total"])
        x["used"] += float(a["used"])
        x["project"] = x["project"] or project
        x["start"] = min(filter(None, (x["start"], a["start"])), default="")
        x["end"] = max(x["end"], a["end"])
        x["notes"] = x["notes"] or a["notes"]
        x["of"].append(a["account"])
    for name in {n for n, u in groups}:                     # hours of two kinds cannot be added
        if name in split or len([1 for n, u in groups if n == name]) > 1:
            split.add(name)
    if split:
        names["|split"] = sorted(split)
    for x in groups.values():
        x["name"] += " " + x["unit"] if x["name"] in split else ""
        x["project"] = "" if x["project"] == x["name"] else x["project"]
        x["total"], x["used"] = (g(round(x[k], 1)) if x[k] < 1000 else "%d" % round(x[k]) for k in ("total", "used"))
    return list(groups.values())


def resources(cfg, names, rows, money):
    """the HPC project of each job, in place of its account: the allocation of the account, by the name the tracker has. A project
    with that same name says nothing more and is left out. Without a list of allocations this time, the names they had count"""
    of = {}
    for x in money:
        for account in x["of"]:
            of.setdefault(account, []).append(x)
    for r in rows:
        account = r["hpc_project"]
        said = next((rule.partition("=")[2].strip() for rule in cfg["alloc"] if account and re.match("(?:%s)$" % rule.partition("=")[0], account)), None)
        mine = of.get(account, [])
        fits = [x for x in mine if x["unit"].startswith("GPU") == bool(str(r["gpus"]).strip("0 "))] or mine
        name = said if said is not None else names.get(account, account)
        r["hpc_project"] = fits[0]["name"] if fits else "" if name in names.get("|split", []) else name
        if r["project"] == r["hpc_project"]:
            r["project"] = ""
    return rows


def through_ssh(cfg, days, known=None):
    """run the part above on the cluster, from another machine"""
    with open(os.path.abspath(__file__), encoding="utf-8") as h:
        me = h.read()
    told = {k: v for k, v in cfg.items() if k not in ("key", "url", "repo", "ssh")}
    ask = base64.b64encode(json.dumps([told, days, known or {}]).encode()).decode()
    code, out, err = run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=30", cfg["ssh"], "python3 - collect"], give="ASKED = \"%s\"\n%s" % (ask, me), wait=300)
    parts = out.split(CUT)
    if code or len(parts) < 3:
        raise Trouble("Could not ask %s: %s" % (cfg["ssh"], last_line(err) or "exit code %d" % code))
    got = json.loads(parts[1])
    cfg.update(got["cfg"])
    if known is not None:
        known.clear()
        known.update(got["known"])
    return got["found"]


def other_end():
    cfg, days, known = json.loads(base64.b64decode(globals()["ASKED"]).decode())
    try:
        found = survey(cfg, days, known)
    except Trouble as e:
        sys.exit(str(e))
    sys.stdout.write(CUT + json.dumps({"found": found, "known": known, "cfg": {k: cfg[k] for k in ("source", "billing")}}) + CUT + "\n")


# ---------------------------------------------------------------------------------------------- GitHub
def explain(err):
    """what git or ssh said, as an error to raise"""
    e = err.lower()
    lines = [x.strip() for x in err.splitlines() if x.strip() and not re.match(r"To |hint:|Please make sure|and the repository exists|fatal: Could not read from remote|error: failed to push|@@@|@ +", x.strip())]
    line = lines[0] if lines else last_line(err)
    if re.search(r"marked as read only|write access to repository not granted|permission to \S+ denied|returned error: 403", e):
        return KeyTrouble("This key may read the repository but not write to it. A token needs the permission Contents: Read and write, a deploy key needs Allow write access.")
    if "host key verification failed" in e:
        return Trouble("Something other than GitHub answered (its host key is not the published one), so nothing was sent.")
    if re.search(r"invalid username or|authentication failed|bad credentials|could not read (username|password)|returned error: 401", e):
        return KeyTrouble("GitHub does not accept this key. It may be incomplete, expired or revoked.")
    if re.search(r"unprotected private key|bad permissions|permissions .* are too open", e):
        return KeyTrouble("Others can read this SSH key, so ssh does not use it. Run chmod 600 on it.")
    if "permission denied" in e:
        return KeyTrouble("GitHub does not know this SSH key. Its public half has to be on GitHub, in your account (Settings, SSH and GPG keys) or in the repository (Settings, Deploy keys).")
    if re.search(r"repository .*not found|access denied|does not appear to be a git repository", e):
        return KeyTrouble("GitHub shows this key no such repository. Check the name, and that the key covers it.")
    if re.search(r"could not resolve|timed out|refused|unreachable|did not answer|no route|network|connection (closed|reset)|failed to connect", e):
        return Trouble("GitHub cannot be reached from %s: %s" % (socket.gethostname(), line))
    return Trouble("git: " + line)


def kind_of(path):
    """token or ssh, from what is in the file; or why it cannot be used"""
    path = os.path.expanduser(path)
    try:
        with open(path, "rb") as h:
            text = h.read(65536).decode("utf-8", "replace").strip()
        shared = os.stat(path).st_mode & 0o077
    except OSError as e:
        raise KeyTrouble("%s: %s" % (path, e.strerror))
    if re.match(r"(ssh|ecdsa|sk)-\S+ AAAA", text):
        raise KeyTrouble("%s is the public half of an SSH key. Give the other file, without .pub." % path)
    if "PuTTY-User-Key-File" in text:
        raise KeyTrouble("%s is a PuTTY key. Export it in PuTTYgen as an OpenSSH key first." % path)
    ssh = "PRIVATE KEY-----" in text
    if not ssh and not re.match(r"^\S{20,}$", text):
        raise KeyTrouble("There is no GitHub key in %s. It should hold a token and nothing else, or be an SSH key." % path)
    if shared:
        raise KeyTrouble("Others on this machine can read %s. Run this first: chmod 600 %s" % (path, shlex.quote(path)))
    if ssh:
        code, _, err = run(["ssh-keygen", "-y", "-P", "", "-f", path])
        if code and "passphrase" in err.lower():
            raise KeyTrouble("%s has a passphrase, and nobody is there to type it when this runs by itself. Use a key without one, or a token." % path)
        if code:
            raise KeyTrouble("ssh cannot read %s: %s" % (path, first_line(err)))
    return "ssh" if ssh else "token"


def tell_key(cfg):
    q = urllib.parse.urlencode({"name": "SciAscent on " + cfg["cluster"], "description": "Job lists for the SciAscent app", "expires_in": "366", "contents": "write"})
    say("  It needs your GitHub key, one that may write to %s. Either\n"
        "   - a token. You can make one for this repository alone (Only select repositories; Contents: Read and write):\n       %ssettings/personal-access-tokens/new?%s\n"
        "   - or an SSH key without a passphrase that GitHub knows.\n" % (cfg["repo"] or cfg["url"], GITHUB, q))


def ask_key(home):
    """(file, kind) of the key the person gives"""
    while True:
        try:
            text = getpass.getpass("  Paste the token (it stays hidden), or press Enter to use an SSH key: ").strip()
            if text and not re.match(r"[~/.]", text):
                if not re.match(r"^\S{20,}$", text):
                    raise KeyTrouble("That does not look like a token.")
                write(os.path.join(home, "token"), text + "\n")
                return os.path.join(home, "token"), "token"
            if not text:
                have = [x for x in ("id_ed25519", "id_ecdsa", "id_rsa") if os.path.exists(os.path.expanduser("~/.ssh/" + x))]
                text = input("  File of the SSH key%s: " % (" [~/.ssh/%s]" % have[0] if have else "")).strip() or ("~/.ssh/" + have[0] if have else "")
            if text:
                path = os.path.abspath(os.path.expanduser(text))
                return path, kind_of(path)
        except KeyTrouble as e:
            say("  %s\n" % e)
        except (EOFError, KeyboardInterrupt):
            bad("Stopped. Nothing is running yet.")


def is_public(repo):
    """can anybody read it, without a key? Then nothing about your jobs goes there"""
    try:
        with urllib.request.urlopen(GITHUB + repo + ".git/info/refs?service=git-upload-pack", timeout=25) as r:
            return r.getcode() == 200
    except (OSError, ValueError):                           # refused, as it is for a private one, or no answer
        return False


class Hub:
    """adds files to a repository without a clone. Only the newest commit and the names of the files are fetched,
    never the backups, and nothing stays behind on the cluster"""

    def __init__(self, cfg, home):
        self.url, self.home, self.branch = cfg["url"], home, ""
        self.env = dict(os.environ, GIT_TERMINAL_PROMPT="0", LC_ALL="C", GIT_AUTHOR_NAME="SciAscent on " + cfg["cluster"], GIT_AUTHOR_EMAIL="hpc@localhost",
                        GIT_COMMITTER_NAME="SciAscent on " + cfg["cluster"], GIT_COMMITTER_EMAIL="hpc@localhost")
        self.first = ["git", "-c", "url.%s.insteadOf=%s" % (self.url, self.url)]              # no rule of ~/.gitconfig sends it elsewhere
        ssh = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "ControlPath=none"]
        if cfg["kind"] == "ssh":
            self.env.pop("SSH_AUTH_SOCK", None)
            ssh += ["-i", shlex.quote(cfg["key"]), "-o", "IdentitiesOnly=yes"]
            if cfg["repo"]:
                ssh += ["-o", "UserKnownHostsFile=" + shlex.quote(os.path.join(home, "known_hosts")), "-o", "GlobalKnownHostsFile=/dev/null", "-o", "StrictHostKeyChecking=yes"]
                write(os.path.join(home, "known_hosts"), "".join("%s %s\n" % (h, k) for h in ("github.com", "[ssh.github.com]:443") for k in GITHUB_KEYS))
        if cfg["kind"] == "token":                          # git asks this little script, so the token is in no command and no address
            self.first += ["-c", "credential.helper="]
            write(os.path.join(home, "askpass.sh"), "#!/bin/sh\ncase \"$1\" in Username*) echo x-access-token ;; *) tr -d ' \\t\\r\\n' < \"$SCIASCENT_KEY\" ;; esac\n", 0o700)
            self.env.update(GIT_ASKPASS=os.path.join(home, "askpass.sh"), SCIASCENT_KEY=cfg["key"])
        if cfg["kind"] == "ssh" or "GIT_SSH_COMMAND" not in self.env:
            self.env["GIT_SSH_COMMAND"] = " ".join(ssh)
        for k in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"):
            self.env.pop(k, None)

    def git(self, *a, **k):
        code, out, err = run(self.first + (["--git-dir", self.dir] if k.get("dir", True) else []) + list(a), env=dict(self.env, **k.get("env", {})), give=k.get("give"), cwd=self.home)
        if code and not k.get("ok"):
            raise explain(err or out)
        return (code, out, err) if k.get("ok") else out.strip()

    def look(self):
        """the default branch; fails if GitHub cannot be reached or does not know the key"""
        out = self.git("ls-remote", "--symref", self.url, "HEAD", dir=False)
        m = re.search(r"^ref: refs/heads/(\S+)\s+HEAD", out, re.M)
        if not out:
            raise Trouble("The repository is still empty. Connect the app to GitHub first: it puts the folders there.")
        self.branch = m.group(1) if m else "main"
        return self.branch

    def put(self, files, message, check=False):
        """True if there was something to send. check: if not, make sure that it could be sent"""
        if not self.branch:
            self.look()
        self.dir = tempfile.mkdtemp(prefix="push-", dir=self.home)
        try:
            self.git("init", "-q", "--bare", "--template=", self.dir, dir=False)
            self.git("remote", "add", "origin", self.url)
            index, ref = {"GIT_INDEX_FILE": os.path.join(self.dir, "list")}, "+refs/heads/%s:refs/heads/up" % self.branch
            for again in range(6):
                code, _, err = self.git("fetch", "-q", "--no-tags", "--depth", "1", "--filter=blob:none", "origin", ref, ok=True)
                if code and re.search(r"unknown option|usage: git fetch|partial.?clone|filter", err):
                    self.git("fetch", "-q", "--no-tags", "--depth", "1", "origin", ref)         # an older git
                elif code:
                    raise explain(err)
                new = {}
                for path in files:
                    sha, old = self.git("hash-object", "-w", "--stdin", give=files[path]), self.git("ls-tree", "refs/heads/up", "--", path).split()
                    if len(old) < 3 or old[2] != sha:
                        new[path] = sha
                if not new:
                    if check:
                        self.git("push", "-q", "--dry-run", "origin", "refs/heads/up:refs/heads/" + self.branch)
                    return False
                self.git("read-tree", "refs/heads/up", env=index)
                for path in new:
                    self.git("update-index", "--add", "--cacheinfo", "100644", new[path], path, env=index)
                tree = self.git("write-tree", "--missing-ok", env=index)
                commit = self.git("commit-tree", tree, "-p", "refs/heads/up", give=message + "\n")
                code, out, err = self.git("push", "-q", "origin", "%s:refs/heads/%s" % (commit, self.branch), ok=True)
                if not code:
                    return True
                if not re.search(r"fetch first|non-fast-forward|cannot lock ref|failed to update ref|incorrect old value|stale info", err):
                    raise explain(err or out)
                time.sleep(1 + random.random() * 3 * (again + 1))       # the app or another cluster was faster
            raise Trouble("The repository kept changing while this tried to send. It will try again next time.")
        finally:
            shutil.rmtree(self.dir, ignore_errors=True)


# ---------------------------------------------------------------------------------------------- one update
class Lock:
    """one update at a time, also between login nodes that share the home folder"""

    def __init__(self, home):
        self.path, self.mine = os.path.join(home, "lock"), False

    def take(self):
        for _ in range(2):
            try:
                f = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                os.write(f, ("%s %d" % (socket.gethostname(), os.getpid())).encode())
                os.close(f)
                self.mine = True
                return True
            except OSError:
                try:
                    if time.time() - os.path.getmtime(self.path) < 1200:
                        return False
                    os.remove(self.path)                    # left behind by one that was killed
                except OSError:
                    pass
        return False

    def drop(self):
        if self.mine:
            self.mine = False
            try:
                os.remove(self.path)
            except OSError:
                pass


def note(home, text):
    path = os.path.join(home, "log.txt")
    try:
        with open(path, encoding="utf-8", errors="replace") as h:
            old = h.read().splitlines()[-300:]
    except OSError:
        old = []
    write(path, "\n".join(old + [time.strftime("%Y-%m-%d %H:%M ") + text]) + "\n")


def summary(rows):
    n = {s: sum(1 for r in rows if r["status"] == s) for s in ("running", "queued")}
    return count(len(rows), "job") + "".join(", %d %s" % (n[s], s) for s in ("running", "queued") if n[s])


def gather(cfg, state):
    days = max(cfg["days"], (time.time() - state["ok"]) / 86400 + 1 if state.get("ok") else 0)      # catch up after a long pause
    return (through_ssh if cfg["ssh"] else survey)(cfg, days, state.setdefault("known", {}))


def update(cfg, home, source, force=False):
    """returns what happened, in words. Everything it learns goes to state.json"""
    lock, path = Lock(home), os.path.join(home, "state.json")
    if not lock.take():
        raise Trouble("Another update is running")
    state = load(path, {})
    try:
        try:
            found = gather(cfg, state)
            money = christen(cfg, state.setdefault("names", {}), found["money"])
            rows = resources(cfg, state["names"], found["jobs"], money)
            files = {"HPC/" + cfg["file"]: table(rows)}
            if money:
                files["HPC/" + cfg["file"][:-4] + "-allocations.csv"] = table(money, MONEY)
            what = summary(rows) + (", " + count(len(money), "allocation") if money else "")
            sent, done = hashlib.sha1((cfg["url"] + json.dumps(files, sort_keys=True)).encode("utf-8")).hexdigest(), "nothing new"
            if force or sent != state.get("sent") or time.time() - state.get("looked", 0) > 72000:
                done = "sent" if Hub(cfg, home).put(files, "%s: %s" % (cfg["cluster"], what), force) else "nothing new"
                state.update(sent=sent, looked=time.time())
            state["money"] = {"why": found["why"], "list": ["%s: %s of %s %s%s" % (a["name"], a["used"], a["total"], a["unit"], "" if a["of"] == [a["name"]] else " (%s)" % " + ".join(a["of"])) for a in money] or (state.get("money", {}).get("list", []) if found["why"] else [])}
            state.update(ok=time.time(), fails=0, why="", rows=what, projects=sum(1 for r in rows if not r["project"]), total=len(rows))
            state.setdefault("by", {})[source] = time.time()
            note(home, "%s: %s, %s%s" % (source, what, done, ". Allocations: " + found["why"] if found["why"] else ""))
            if os.path.exists(os.path.join(home, "trouble")):
                os.remove(os.path.join(home, "trouble"))
            return "%s, %s" % (what, done)
        except Trouble as e:
            state.update(fails=state.get("fails", 0) + 1, why=str(e), failed=time.time())
            state.setdefault("tried", {})[source] = time.time()
            note(home, "%s: FAILED: %s" % (source, e))
            if state["fails"] >= 3:                         # shown at the next login
                write(os.path.join(home, "trouble"), "SciAscent: the HPC tracker has not been updated since %s. %s\n" % (time.strftime("%d %b %H:%M", time.localtime(state["ok"])) if state.get("ok") else "it was set up", e))
            raise
        finally:
            write(path, json.dumps(state, indent=1))
    finally:
        lock.drop()


# ---------------------------------------------------------------------------------------------- keep running
def minutes(every, home):
    """the first two fields of a crontab line, not at the full hour with everybody else"""
    at = int(hashlib.sha1((home + socket.gethostname()).encode()).hexdigest(), 16) % min(every, 60)
    if every < 60:
        return "%s *" % ",".join(str(m) for m in range(at, 60, every))
    return "%d %s" % (at, "*" if every == 60 else "%d" % (at % 24) if every == 1440 else "*/%d" % (every // 60))


def marks(home):
    """what the lines of this script stand between; every --dir has its own"""
    who = "sciascent" + ("" if home == os.path.abspath(os.path.expanduser("~/.sciascent")) else " " + home)
    return "# >>> %s >>>" % who, "# <<< %s <<<" % who


def without(text, home):
    """a file without the lines put there by this script"""
    return re.sub(r"(?ms)^%s\n.*?^%s\n?" % tuple(re.escape(x) for x in marks(home)), "", text)


def crontab(home, lines):
    """put these lines in the crontab, or take them out. Everything else in it stays. Returns what is wrong, if anything"""
    code, now, err = run(["crontab", "-l"], wait=40)
    if code and not re.search(r"no crontab for", err + now, re.I):
        return first_line(err, now) or "exit code %d" % code
    now = "" if code else now
    (first, last), new = marks(home), without(now, home)
    if new and not new.endswith("\n"):
        new += "\n"
    if lines:
        new += "\n".join([first] + lines + [last]) + "\n"
    if new == now:
        return ""
    if now.strip() and first not in now:
        write(os.path.join(home, "crontab.before"), now)
    if new.strip():
        code, out, err = run(["crontab", "-"], give=new, wait=40)
    else:
        code, out, err = run(["crontab", "-r"], wait=40)
    return (first_line(err, out) or "exit code %d" % code) if code else ""


def cron_works(home, line):
    """cron may accept a crontab and never run it, or run where Slurm or GitHub cannot be reached. So let it do one real
    update, and see"""
    state, began = os.path.join(home, "state.json"), time.time()
    say("  Trying it: cron does one update by itself. This takes up to two minutes.")
    why = crontab(home, [line, "* * * * * %s update --from cron --force >/dev/null 2>&1" % command(home)])
    if why:
        return why
    try:
        while time.time() - began < 200:
            time.sleep(3)
            s = load(state, {})
            if s.get("by", {}).get("cron", 0) > began:
                return ""
            if s.get("tried", {}).get("cron", 0) > began:
                return s.get("why") or "the update failed"
            if time.time() - began > 140 and not os.path.exists(os.path.join(home, "lock")):
                break
        return "the crontab was accepted, but nothing ran"
    finally:
        crontab(home, [line])


def command(home):
    return shlex.quote(os.path.join(home, "run.sh")).replace("%", "\\%")


def login_file():
    """the file the shell of this account reads at a login"""
    shell, h = os.path.basename(pwd.getpwuid(os.getuid()).pw_shell), os.path.expanduser("~")
    if shell == "zsh":
        return os.path.join(h, ".zshrc")
    if shell in ("tcsh", "csh"):
        return os.path.join(h, ".login")
    if shell != "bash":
        return ""
    for name in (".bash_profile", ".bash_login", ".profile"):
        p = os.path.join(h, name)
        if os.path.exists(p):                               # the one bash reads at a login; it usually reads .bashrc in turn
            with open(p, "rb") as f:
                return os.path.join(h, ".bashrc") if b"bashrc" in f.read() else p
    return os.path.join(h, ".bash_profile")


def login_line(home, on):
    """the lines for .bashrc: only in a terminal, not inside a job, in the background and without a word unless it keeps failing"""
    path = login_file()
    if not path:
        return ""
    try:
        with open(path, "rb") as h:
            old = h.read()
    except OSError:
        old = b""
    text = old.decode("latin-1")                            # byte for byte
    (first, last), new = marks(home), without(text, home)
    q = shlex.quote(home)
    if on and path.endswith(".login"):
        new += ("" if not new or new.endswith("\n") else "\n") + "\n".join([
            first, "if ( $?prompt && ! $?SLURM_JOB_ID && -x %s/run.sh ) then" % q, "  if ( -s %s/trouble ) cat %s/trouble" % (q, q),
            "  ( nohup %s/run.sh update --from login < /dev/null >& /dev/null & )" % q, "endif", last]) + "\n"
    elif on:
        new += ("" if not new or new.endswith("\n") else "\n") + "\n".join([
            first, "if [ -z \"${SLURM_JOB_ID:-}\" ] && [ -x %s/run.sh ]; then case $- in *i*)" % q, "  [ -s %s/trouble ] && cat %s/trouble" % (q, q),
            "  (nohup %s/run.sh update --from login </dev/null >/dev/null 2>&1 &) ;;" % q, "esac; fi", last]) + "\n"
    if new == text:
        return path
    if old and first not in text:
        shutil.copyfile(path, os.path.join(home, os.path.basename(path)[1:] + ".before"))
    real = os.path.realpath(path)
    tmp = real + ".sciascent"
    try:                                                    # a full disk must not cost anybody their .bashrc
        with open(tmp, "wb") as h:
            h.write(new.encode("latin-1"))
            h.flush()
            os.fsync(h.fileno())
        if os.path.exists(real):
            shutil.copymode(real, tmp)
        else:
            os.chmod(tmp, 0o644)
        os.replace(tmp, real)
    except OSError as e:
        if os.path.exists(tmp):
            os.remove(tmp)
        bad("%s could not be written: %s" % (path, e.strerror))
    return path


# ---------------------------------------------------------------------------------------------- the four actions
def say(*a):
    print(*a)
    sys.stdout.flush()


def example(copy, cfg):
    """rules that put jobs into projects, with the ones there are"""
    rules = cfg["map"] + ["lyso|hewl=Lysozyme folding", "^mem_=Membranes"][len(cfg["map"]) and 1:]
    return "python3 %s setup %s" % (shlex.quote(copy), " ".join("--map \"%s\"" % x if not re.search(r"[\"$`\\!]", x) else "--map " + shlex.quote(x) for x in rules))


def bad(e):
    sys.exit("\n%s\n" % e)


def settings(a, home):
    """what was said before, and now"""
    cfg = {"cluster": "", "file": "", "url": "", "repo": "", "key": "", "kind": "", "user": pwd.getpwuid(os.getuid()).pw_name, "days": 14, "every": 30, "how": "", "partition": "",
           "name": "", "skip": SKIP, "project": "", "map": [], "alloc": [], "billing": "", "software": "", "type": "", "progress": True, "login": True, "array_rows": 20, "sacct": "sacct", "source": "", "wanted": "", "ssh": ""}
    cfg.update({k: v for k, v in load(os.path.join(home, "config.json"), {}).items() if k in cfg})
    for k in cfg:
        v = getattr(a, k, None)
        if v is not None and k != "key":
            cfg[k] = v
    for rule in cfg["map"]:
        if "=" not in rule:
            bad('--map needs REGEX=PROJECT, not "%s"' % rule)
    for rule in cfg["alloc"]:
        if "=" not in rule:
            bad('--alloc needs ACCOUNT=NAME, not "%s"' % rule)
    for what, pat in [("--map", r.rpartition("=")[0]) for r in cfg["map"]] + [("--alloc", r.partition("=")[0]) for r in cfg["alloc"]] + [("--name", cfg["name"]), ("--skip", cfg["skip"])]:
        try:
            re.compile(pat)
        except re.error as e:
            bad('%s: "%s" is not a valid pattern: %s' % (what, pat, e))
    return cfg


def setup(a, home):
    cfg = settings(a, home)
    was = cfg["how"] if not a.how and not a.every and cfg["how"] in ("cron", "login") else ""     # only a rule or the key changed: how it runs stays
    os.umask(0o077)
    os.makedirs(home, exist_ok=True)
    os.chmod(home, 0o700)
    ask = sys.stdin.isatty() and not a.yes

    say("\n1. Slurm")
    if not cfg["cluster"]:
        m = re.search(r"^ClusterName\s*=\s*(\S+)", run(["scontrol", "show", "config"], wait=60)[1], re.M) if not cfg["ssh"] else None
        cfg["cluster"] = m.group(1) if m else bad("Say what to call this cluster in the tracker, with --cluster NAME")
    cfg["file"] = os.path.basename(cfg["file"]) if cfg["file"] and (a.file or not a.cluster) else slug(cfg["cluster"]) + ".csv"
    if not cfg["file"].endswith(".csv"):
        cfg["file"] += ".csv"
    old = cfg["sacct"]                                      # one given with --sacct stays; the one found by itself is looked for again
    if a.sacct is None and not cfg["ssh"] and shutil.which("sacct") and (old == "sacct" or (old.startswith("/") and old.endswith("/sacct") and not os.path.exists(old))):
        cfg["sacct"] = shlex.quote(shutil.which("sacct"))
    copy = os.path.join(home, "sciascent_hpc.py")           # its own copy, so that it does not matter where this file goes
    if os.path.abspath(__file__) != copy:
        shutil.copyfile(os.path.abspath(__file__), copy)
    cfg["source"] = cfg["wanted"] = a.source_of or cfg.get("wanted", "")
    if a.billing is None and cfg["billing"] in ("-", "slurm", "billing"):
        cfg["billing"] = ""                                 # look again
    try:
        found = (through_ssh if cfg["ssh"] else survey)(cfg, cfg["days"])
    except Trouble as e:
        bad(e)
    rows = found["jobs"]
    if cfg["source"] == "squeue":
        say("  In the queue of %s: %s\n  This cluster keeps no record of finished jobs. A job that leaves the queue between two looks is shown as done, with a note." % (cfg["cluster"], summary(rows)))
    else:
        say("  %s in the last %g days: %s" % (cfg["cluster"], cfg["days"], summary(rows)))
    if found["money"]:
        say("  %s, from %s" % (count(len(found["money"]), "allocation"), "the limits in Slurm" if cfg["billing"] == "slurm" else "the command " + cfg["billing"]))
    elif found["why"]:
        say("  No allocations: " + found["why"])
    elif cfg["billing"] == "-":
        say("  No allocations found. If a command here lists them with the hours used and the limit, add --billing \"COMMAND\".")

    say("\n2. GitHub")
    v = [int(x) for x in re.findall(r"\d+", run(["git", "--version"])[1])[:2]]
    if v < [2, 3]:
        bad("This needs git 2.3 or later" + (", and here it is %d.%d" % tuple(v) if v else ", and there is none here") + ". Try: module load git")
    if a.url:
        cfg.update(repo="")
    elif a.repo or not cfg["url"]:
        try:
            said = cfg["repo"] or (input("  Your login on GitHub: ") if ask else "")
        except (EOFError, KeyboardInterrupt):
            said = ""
        m = re.match(r"^(?:https://github\.com/|git@github\.com:)?([A-Za-z0-9-]+)(?:/([\w.-]+?))?(?:\.git)?/?$", said.strip())
        if not m:
            bad("Say whose repository it is, with --repo YOUR_LOGIN (or YOUR_LOGIN/NAME if it is not called SciAscent_Data)")
        cfg["repo"] = "%s/%s" % (m.group(1), m.group(2) or "SciAscent_Data")
    if cfg["repo"] and is_public(cfg["repo"]):
        bad("%s is public, so everybody would see your jobs. Make it private on GitHub first." % cfg["repo"])
    if a.key is not None:
        path = os.path.abspath(os.path.expanduser(a.key))
        if not os.path.exists(path) and re.match(r"^(gh[a-z]_|github_pat_)", a.key):
            bad("Do not write the token itself in the command: others on this machine can see it there. Leave --key out and paste it\nwhen asked, or put it in a file and give the name of the file.")
        try:
            cfg.update(key=path, kind=kind_of(path))
        except KeyTrouble as e:
            bad(e)
    elif not os.path.exists(cfg["key"]):
        cfg.update(key="", kind="")
    if not cfg["key"] and cfg["repo"]:
        if not ask:
            bad("It needs your GitHub key: --key FILE, with a token or an SSH key in it")
        tell_key(cfg)
    while True:
        if not cfg["key"] and cfg["repo"]:
            cfg["key"], cfg["kind"] = ask_key(home)
        if cfg["repo"]:
            cfg["url"] = (GITHUB if cfg["kind"] == "token" else "ssh://git@github.com/") + cfg["repo"] + ".git"
        try:
            try:
                Hub(cfg, home).look()
            except KeyTrouble:
                raise
            except Trouble as e:
                if "cannot be reached" not in str(e):
                    raise
                if cfg["kind"] == "ssh" and cfg["repo"]:    # port 22 may be closed: GitHub also listens on 443
                    cfg["url"] = "ssh://git@ssh.github.com:443/%s.git" % cfg["repo"]
                    try:
                        Hub(cfg, home).look()
                        e = None
                    except KeyTrouble:
                        raise
                    except Trouble:
                        pass
                if e:
                    raise Trouble("%s\nIf this cluster has no way out to the internet, run setup on another Linux machine that reaches it by ssh, with --ssh NAME." % e)
            write(os.path.join(home, "config.json"), json.dumps(cfg, indent=1))
            say("  Reached " + (cfg["repo"] or cfg["url"]))
            say("  " + update(cfg, home, "setup", force=True))
            break
        except KeyTrouble as e:
            if not ask or not cfg["repo"]:
                bad(e)
            say("  %s\n" % e)
            cfg.update(key="", kind="")
        except Trouble as e:
            bad(e)
    if cfg["key"] != os.path.join(home, "token") and os.path.exists(os.path.join(home, "token")):
        os.remove(os.path.join(home, "token"))              # an earlier one

    say("\n3. Keeping it up to date")
    keep = ["PATH", "LD_LIBRARY_PATH", "SLURM_CONF", "GIT_EXEC_PATH", "GIT_SSH_COMMAND", "GIT_SSL_CAINFO", "SSL_CERT_FILE", "http_proxy", "https_proxy", "HTTPS_PROXY", "ALL_PROXY"]
    py = "/usr/bin/python3" if not run(["/usr/bin/python3", "-c", "import sys; sys.exit(sys.version_info < (3, 6))"])[0] else sys.executable
    write(os.path.join(home, "run.sh"), "#!/bin/sh\n# made by sciascent_hpc.py setup: the same surroundings as in your terminal\n"
          + "".join("export %s=%s\n" % (k, shlex.quote(os.environ[k])) for k in keep if os.environ.get(k))
          + "exec %s %s --dir %s \"$@\"\n" % (shlex.quote(py), shlex.quote(copy), shlex.quote(home)), 0o700)
    state, host, how, want = load(os.path.join(home, "state.json"), {}), socket.gethostname(), "", a.how or "auto"
    if was:
        how, host = "" if was == "login" else was, state.get("cron") or host
        if how:
            say("  With cron on %s, as before." % host)
    elif state.get("cron") and state["cron"] != host and want in ("auto", "cron"):
        say("  Cron already does this on %s. To have it here instead, run remove there first." % state["cron"])
        how = "cron"
        host = state["cron"]
    elif want in ("auto", "cron"):
        line = "%s * * * %s update --from cron >/dev/null 2>&1" % (minutes(cfg["every"], home), command(home))
        why = cron_works(home, line) if shutil.which("crontab") else "there is no cron on this machine"
        if why:
            crontab(home, []) if shutil.which("crontab") else None
            say("  Cron cannot be used here (%s), so it cannot run while you are logged out." % why)
        else:
            how = "cron"
            say("  Cron works. It updates every %s, also while you are logged out." % often(cfg["every"]))
    elif shutil.which("crontab"):
        crontab(home, [])
    path = login_line(home, cfg["login"])
    if not cfg["login"]:
        say("  Nothing happens when you log in, as you asked.")
    elif path:
        say("  %s (a few lines in %s)." % ("It also catches up when you log in" if how else "It updates each time you log in", path.replace(os.path.expanduser("~"), "~")))
    else:
        say("  Your login shell is not bash, zsh or tcsh. To update at each login, add this to its start file:\n    %s update --from login" % os.path.join(home, "run.sh"))
    cfg["how"] = how or "login"
    write(os.path.join(home, "config.json"), json.dumps(cfg, indent=1))
    state = load(os.path.join(home, "state.json"), {})
    state["cron"] = host if how == "cron" else ""
    write(os.path.join(home, "state.json"), json.dumps(state, indent=1))
    if state.get("money", {}).get("list"):
        say("\nYour allocations, the HPC projects of the app:\n" + "\n".join("  " + x for x in state["money"]["list"]) + "\nIf one is already there under another name, say which: --alloc \"ACCOUNT=NAME IN THE TRACKER\"\n"
            "Accounts with one name are added together. An empty name, --alloc \"ACCOUNT=\", leaves an account out.")
    if state.get("projects"):
        say("\nIn the app, connect each HPC project to the project its hours are for; its jobs come along. If one serves several projects,\n"
            "rules on the name, folder or account of a job put it in the right one%s:\n  %s" % (" (new rules replace the earlier ones, so those are here too)" if cfg["map"] else "", example(copy, cfg)))
    say("\nReady. To see how it is doing: python3 %s status\n" % shlex.quote(copy))


def status(a, home):
    cfg, s = settings(a, home), load(os.path.join(home, "state.json"), {})
    if not cfg["url"]:
        bad("It is not set up in %s yet. Run setup first." % home)
    by = s.get("by", {})
    say("\n%s -> %s, HPC/%s" % (cfg["cluster"] + (" (through ssh %s)" % cfg["ssh"] if cfg["ssh"] else ""), cfg["repo"] or cfg["url"], cfg["file"]))
    say("Key:         " + ({"token": "a token, in ", "ssh": "an SSH key, "}[cfg["kind"]] + cfg["key"].replace(os.path.expanduser("~"), "~") if cfg["kind"] else "the access git has by itself"))
    cron = cfg["how"] == "cron"
    say("Runs:        " + ("every %s with cron on %s" % (often(cfg["every"]), s.get("cron") or "?") if cron else "") + ((", and " if cron else "") + "at each login" if cfg["login"] else "" if cron else "only by hand"))
    say("Last update: %s (%s)" % (ago(s.get("ok")), s.get("rows", "")) if s.get("ok") else "Last update: never")
    if by:
        say("             " + ", ".join("%s %s" % (k, ago(by[k])) for k in sorted(by, key=by.get, reverse=True)))
    if s.get("fails"):
        say("Problem:     %s in a row, last %s\n             %s" % (count(s["fails"], "failure"), ago(s.get("failed")), s.get("why")))
    elif cron and time.time() - by.get("cron", 0) > max(3 * cfg["every"], 90) * 60:
        say("Problem:     cron has not run it for a while. Run setup --with cron again on %s" % (s.get("cron") or "a login node"))
    if s.get("money", {}).get("why"):
        say("Allocations: " + s["money"]["why"])
    for x in s.get("money", {}).get("list", []):
        say("Allocation:  " + x)
    for rule in cfg["map"]:
        say("Rule:        " + rule)
    try:
        with open(os.path.join(home, "log.txt"), encoding="utf-8", errors="replace") as h:
            say("\n" + "".join("  " + x for x in h.readlines()[-6:]))
    except OSError:
        pass


def remove(a, home):
    cfg, s, left = settings(a, home), load(os.path.join(home, "state.json"), {}), False
    if not os.path.isdir(home):
        bad("There is nothing to remove in %s" % home)
    if s.get("cron") and s["cron"] != socket.gethostname():
        left = True
        say("The crontab is on %s: run remove there too." % s["cron"])
    if shutil.which("crontab") and marks(home)[0] in run(["crontab", "-l"], wait=40)[1]:
        why = crontab(home, [])
        say("crontab: %s" % (why or "taken out"))
        left = left or bool(why)
    path = login_line(home, False)
    if path:
        say("%s: as before" % path.replace(os.path.expanduser("~"), "~"))
    if left:
        say("%s stays until that is done." % home)
        return
    shutil.rmtree(home, ignore_errors=True)
    say("%s: deleted. The table on GitHub and the calculations in the app stay." % home)
    if cfg["key"] == os.path.join(home, "token"):
        say("The token is gone from here. To end it on GitHub too: %ssettings/tokens" % GITHUB)
    elif cfg["key"]:
        say("Your key stays where it is: %s" % cfg["key"])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", nargs="?", default="update", choices=["setup", "update", "status", "remove", "collect"], metavar="setup | update | status | remove", help="what to do (default: update)")
    where = ap.add_argument_group("where from and where to (remembered by setup)")
    where.add_argument("--repo", metavar="LOGIN[/NAME]", help="your repository on GitHub (NAME is SciAscent_Data if you leave it out)")
    where.add_argument("--key", metavar="FILE", help="file with your GitHub key: a token, or an SSH key without a passphrase (default: setup asks)")
    where.add_argument("--cluster", metavar="NAME", help="name of the cluster in the tracker (default: the name Slurm has)")
    where.add_argument("--file", metavar="NAME.csv", help="file in the HPC folder (default: the name of the cluster)")
    where.add_argument("--url", help="any other address git can push to; with --key if git has no access of its own")
    where.add_argument("--ssh", metavar="HOST", help="follow the cluster from this machine, through ssh HOST")
    what = ap.add_argument_group("which jobs, and what is said about them (remembered by setup)")
    what.add_argument("--days", type=float, help="how far back to look (default 14)")
    what.add_argument("--map", action="append", metavar="REGEX=PROJECT", help="project of the jobs whose name, folder or account matches (repeatable, the first match counts; replaces the earlier rules)")
    what.add_argument("--billing", metavar="COMMAND", help='command that prints your allocations as a table, "slurm" for the limits in Slurm, "off" for none (default: the command billing, or else slurm)')
    what.add_argument("--alloc", action="append", metavar="ACCOUNT=NAME", help="what the allocation of an account is called in the tracker (repeatable, all together; default: the account). Accounts with one name are added together, an empty name leaves an account out")
    what.add_argument("--project", help="project of the jobs no --map matches")
    what.add_argument("--name", metavar="REGEX", help="only jobs whose name matches")
    what.add_argument("--skip", metavar="REGEX", help="not the jobs whose name matches (default: interactive sessions)")
    what.add_argument("--partition", help="only this partition")
    what.add_argument("--user", help="whose jobs (default: yours)")
    what.add_argument("--software", help="software of every job, instead of what its output files say")
    what.add_argument("--type", help="type of every job, instead of what its output files say")
    what.add_argument("--progress", dest="progress", action="store_true", default=None, help="read software, type and progress from the output of GROMACS, CP2K and AMBER (default)")
    what.add_argument("--no-progress", dest="progress", action="store_false", help="do not open any file")
    what.add_argument("--array-rows", type=int, metavar="N", help="job arrays with more tasks than this become one row (default 20)")
    what.add_argument("--source", dest="source_of", choices=["sacct", "squeue"], help="ask sacct, or go by the queue alone (default: sacct if this cluster keeps a record of jobs)")
    what.add_argument("--sacct", metavar="COMMAND", help='the sacct command, e.g. "sacct -M cluster2"')
    keep = ap.add_argument_group("keeping it up to date")
    keep.add_argument("--every", type=int, choices=EVERY, metavar="MINUTES", help="how often: %s (default 30)" % ", ".join(map(str, EVERY)))
    keep.add_argument("--with", dest="how", choices=["auto", "cron", "login"], help="auto and cron try cron and fall back to login (default auto); login does not use cron")
    keep.add_argument("--no-login", dest="login", action="store_false", default=None, help="leave .bashrc alone")
    keep.add_argument("--login", dest="login", action="store_true", help="also update at each login (default)")
    keep.add_argument("--yes", action="store_true", help="never wait for an answer")
    out = ap.add_argument_group("output of update")
    out.add_argument("--dry-run", action="store_true", help="print the table and send nothing")
    out.add_argument("--out", metavar="FILE", help="write the table to a file and send nothing")
    here = os.path.dirname(os.path.abspath(globals().get("__file__", "")))
    ap.add_argument("--dir", default=os.environ.get("SCIASCENT_DIR") or (here if os.path.exists(os.path.join(here, "run.sh")) else "~/.sciascent"), help="where it lives (default ~/.sciascent). Use another one for a second cluster")
    ap.add_argument("--force", action="store_true", help=argparse.SUPPRESS)
    ap.add_argument("--from", dest="source", default="hand", help=argparse.SUPPRESS)
    ap.add_argument("--version", action="version", version=VERSION)
    a = ap.parse_args()
    if (sys.stdout.encoding or "").lower().replace("-", "") != "utf8":  # a plain locale, and a job with an accent in its name
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace", line_buffering=True)
    if a.action == "collect":                               # the other end of --ssh
        return other_end()
    if os.environ.get("SLURM_JOB_ID") and a.action in ("setup", "update"):
        if a.source != "hand":
            return
        bad("This is inside a Slurm job. It belongs on a login node, where it takes nothing from your allocation.")
    home = os.path.abspath(os.path.expanduser(a.dir))
    if a.action != "update":
        return {"setup": setup, "status": status, "remove": remove}[a.action](a, home)
    cfg = settings(a, home)
    try:
        if a.dry_run or a.out:
            cfg["cluster"] = cfg["cluster"] or "cluster"
            found = (through_ssh if cfg["ssh"] else survey)(cfg, cfg["days"])
            names = dict(load(os.path.join(home, "state.json"), {}).get("names", {}))
            money = christen(cfg, names, found["money"])
            rows = resources(cfg, names, found["jobs"], money)
            if a.dry_run:
                sys.stdout.write(table(rows) + ("\n" + table(money, MONEY) if money else ""))
            else:
                write(os.path.abspath(a.out), table(rows), 0o644)
                if money:
                    write(os.path.splitext(os.path.abspath(a.out))[0] + "-allocations.csv", table(money, MONEY), 0o644)
                say("%s: %s%s" % (a.out, summary(rows), ", " + count(len(money), "allocation") if money else ""))
            if found["why"]:
                sys.stderr.write("Allocations: %s\n" % found["why"])
            return
        if not cfg["url"]:
            bad("Run setup first: python3 %s setup --repo YOUR_LOGIN\n(or use --dry-run to see the table, --out FILE to write it)" % shlex.quote(sys.argv[0]))
        if a.source == "login" and time.time() - load(os.path.join(home, "state.json"), {}).get("ok", 0) < 600:
            return                                          # it is fresh
        if a.source != "hand":
            os.nice(19)
        say(update(cfg, home, a.source, a.force))
    except Trouble as e:
        bad(e)


if __name__ == "__main__":
    main()
