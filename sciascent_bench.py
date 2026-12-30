#!/usr/bin/env python3
"""Read the logs of your benchmarks on a cluster and send them to SciAscent.

Finds the output of GROMACS, AMBER, NAMD, LAMMPS, CP2K, OpenMM, Gaussian and ORCA below the folders you name, takes what each
says about its speed, its size and what it ran on, and writes HPC/<cluster>-benchmarks.csv in your private SciAscent_Data
repository on GitHub, where the app finds it.

The speed of dynamics is in ns/day. Gaussian, ORCA and CP2K without dynamics have steps/day: how many energies a day, one for
each step of an optimisation. The number of atoms comes from the output or, if it does not say, from the input, topology,
restart, structure or trajectory next to it. If those do not say it either: --atoms "PART OF THE PATH=35120"

  python3 sciascent_bench.py ~/benchmarks             read the logs below a folder, show them, and send them
  python3 sciascent_bench.py ~/benchmarks --dry-run   only show them
  python3 sciascent_bench.py                          the folders of last time again, for what is new in them

The first time it asks for your GitHub login and key, unless sciascent_hpc.py is set up here: then it uses what that one
knows. It never makes a key. It only reads your files, on the login node, and never starts a job.

Runs of the same setup become one benchmark with their mean. Systems are named after their folders; give them better names
here or in the app. A rule goes by the path of the log:

  python3 sciascent_bench.py ~/benchmarks --system "lyso=Lysozyme in water" --project "lyso=Lysozyme folding"

A table of your own works too, with the columns system and ns_per_day (or steps_per_day) and any of those of --dry-run:

  python3 sciascent_bench.py my_benchmarks.csv

Python 3.6 or later, git 2.3 or later, nothing to install.
"""
import argparse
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

VERSION = "1.1"
COLUMNS = ["system", "atoms", "qm_atoms", "timestep_fs", "software", "version", "cluster", "partition", "nodes", "cores", "gpus", "mpi_ranks",
           "omp_threads", "ns_per_day", "steps_per_day", "date", "flags", "project", "path", "notes", "run_id"]
ASK = ["JobID", "JobName", "State", "Submit", "Start", "End", "AllocNodes", "ReqNodes", "AllocCPUS", "ReqCPUS",
       "AllocTRES", "ReqTRES", "Timelimit", "Partition", "Account", "WorkDir"]
GITHUB = "https://github.com/"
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


def count(n, word):
    return "%d %s%s" % (n, word, "" if n == 1 else "s")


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


def say(*a):
    print(*a)
    sys.stdout.flush()


def bad(e):
    sys.exit("\n%s\n" % e)


# ---------------------------------------------------------------------------------------------- reading a log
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


FLAGS = set("nb pme pmefft bonded update npme ntomp_pme dlb dd dds rdd rcon tunepme notunepme nstlist pin pinstride pinoffset gpu_id gputasks ddorder".split())


class Not(Exception):
    """a log that has no speed to offer, and why"""


def hardware(name):
    """the name of a processor or a GPU without what only its maker cares about"""
    name = re.sub(r"\((R|TM)\)|\bCPU\b|@.*|\b\d+-Core\b|\bProcessor\b|with Radeon.*", " ", name, flags=re.I)
    name = re.sub(r"\s+", " ", name).strip(" ,")
    return "" if re.search(r"unknown", name, re.I) else name


def command_flags(line):
    """what a GROMACS command says about how to run, without the names of files"""
    try:
        words = shlex.split(line)
    except ValueError:
        words = line.split()
    out, i = [], 0
    while i < len(words):
        if words[i].startswith("-") and words[i][1:] in FLAGS:
            out.append(words[i])
            while i + 1 < len(words) and (not words[i + 1].startswith("-") or re.match(r"-\d", words[i + 1])):
                i += 1
                out.append(words[i])
        i += 1
    return " ".join(out)


def gromacs(text):
    at = text.rfind(":-) GROMACS")                          # a run that went on in the same log starts here again
    last = text[at if at >= 0 else 0:]

    def one(pattern, group=1):
        m = re.search(pattern, last, re.M) or re.search(pattern, text, re.M)
        return m.group(group).strip() if m else None
    kind = one(r"^\s*integrator\s*=\s*(\S+)")
    if kind and not re.match(r"md|sd|bd", kind):
        raise Not("minimisation")
    perf = number(last, r"^Performance:\s+([\d.]+)", True)
    if not perf:
        raise Not("not finished")
    out = {"software": "GROMACS", "perf": perf, "wall": number(last, r"^\s+Time:\s+[\d.]+\s+([\d.]+)", True), "version": re.sub(r"[-_ ].*", "", one(r"^GROMACS version:\s+(?:VERSION )?(\S+)") or "")}
    out["atoms"] = number(last, r"^There are: (\d+) Atoms") or number(text, r"^There are: (\d+) Atoms")
    step = one(r"^\s*dt\s*=\s*([\d.eE+-]+)")
    out["dt"] = float(step) * 1000 if step else None
    # what the accounting at the end says, or else the beginning
    a = re.findall(r"^\s*On (\d+) MPI ranks?(?: doing PP)?(?:,(?: each)? using (\d+) OpenMP threads)?(?:, and\s+on (\d+) MPI ranks? doing PME(?:,(?: each)? using (\d+) OpenMP threads)?)?", last, re.M)
    if a:
        pp, omp, pme, omp2 = [int(x or 0) for x in a[-1]]
        out.update(ranks=pp + pme, omp=omp or 1, cores=pp * (omp or 1) + pme * (omp2 or 1))
    else:
        ranks, omp = one(r"^Using (\d+) MPI (?:process|thread)") or one(r"number of ranks:\s+(\d+)"), one(r"^Using (\d+) OpenMP thread")
        out.update(ranks=int(ranks) if ranks else None, omp=int(omp) if omp else None, cores=int(ranks) * int(omp) if ranks and omp else None)
    m = re.search(r"^Running on (\d+) nodes? with total (\d+) cores(?:, (\d+) (?:logical cores|processing units))?", last, re.M) or re.search(r"^Running on (\d+) nodes? with total (\d+) cores()", text, re.M)
    if m:
        out["nodes"], real = int(m.group(1)), int(m.group(2))
        out["cores"] = min(out["cores"] or real, real)      # two threads on one core are one core
    m = re.search(r"^On host .*?(\d+) GPUs? (?:auto-|user-)?selected for this run", last, re.M)
    out["gpus"] = int(m.group(1)) * (out.get("nodes") or 1) if m else 0
    card = one(r"^\s+#\d+: (?:name: )?([^,\n]+?),")
    out["hw"] = hardware(card or "" if out["gpus"] else one(r"^\s+Brand:\s+(.+)$") or "")
    cmd = one(r"^Command line:\n\s+(.+)$")
    out["flags"] = command_flags(cmd or "")
    at = re.findall(r"^Started mdrun on rank \d+ (.+?)\s*$", last, re.M) or re.findall(r"^Log file opened on (.+?)\s*$", text, re.M)
    out["began"] = local(at[-1], "%a %b %d %H:%M:%S %Y") if at else None
    out["who"] = one(r"^Process ID:\s+(\d+)") or one(r"pid:\s+(\d+)")
    return out


def amber(text):
    m = re.search(r"^\s+Amber (\S+) (SANDER|PMEMD)", text, re.M)
    if number(text, r"^\s+imin\s+=\s+(\d+)"):
        raise Not("minimisation")
    perf = re.findall(r"Average timings for all steps:\s*\n\|\s+Elapsed\(s\) =\s+([\d.]+).*\n\|\s+ns/day =\s+([\d.]+)", text)
    if not perf or not float(perf[-1][1]):
        raise Not("not finished")
    ranks, cards = number(text, r"Running AMBER/MPI version on\s+(\d+)"), len(re.findall(r"^\|\s+(?:CUDA|HIP) Device ID in use:", text, re.M))
    step, at = number(text, r"^\s+t\s+=\s+[\d.]+, dt\s+=\s+([\d.]+)"), re.search(r"^\| Run on (\d\d/\d\d/\d{4}) at (\d\d:\d\d:\d\d)", text, re.M)
    card = re.search(r"^\|\s+(?:CUDA|HIP) Device Name:\s+(.+)$", text, re.M)
    exe = m.group(2).lower() + ("." + ("hip" if "HIP Device" in text else "cuda") if cards else "") + (".MPI" if ranks else "")
    return {"software": "AMBER", "version": m.group(1), "perf": float(perf[-1][1]), "wall": float(perf[-1][0]), "atoms": number(text, r"^ NATOM\s+=\s+(\d+)"), "dt": step * 1000 if step else None,
            "ranks": int(ranks or 1), "omp": None, "cores": int(ranks or 1), "gpus": cards, "flags": exe, "hw": hardware(card.group(1)) if card else "",
            "began": local(" ".join(at.groups()), "%m/%d/%Y %H:%M:%S") if at else None}


def cp2k(text):
    text = text[max(text.rfind("PROGRAM STARTED AT"), 0):] if text.count("PROGRAM STARTED AT") > 1 else text
    kind = re.search(r"^ GLOBAL\| Run type\s+(\S+)", text, re.M)
    ranks, omp = number(text, r"^ GLOBAL\| Total number of message passing processes\s+(\d+)"), number(text, r"^ GLOBAL\| Number of threads for this process\s+(\d+)")
    cards, version = number(text, r"ACC: Number of devices/node\s+(\d+)"), re.search(r"CP2K version ([\d.]+)", text)
    at = re.search(r"PROGRAM STARTED AT\s+(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)", text)
    quantum = number(text, r"Number of QM atoms:\s+(\d+)")
    out = {"software": "CP2K", "version": version.group(1) if version else "", "atoms": number(text, r"^\s+- Atoms:\s+(\d+)") or number(text, r"Number of atoms\s+(\d+)"), "qm": quantum,
           "ranks": int(ranks or 1), "omp": int(omp or 1), "cores": int((ranks or 1) * (omp or 1)), "gpus": int(cards or 0), "flags": "QM/MM" if "Number of QM atoms:" in text else "",
           "began": local(at.group(1), "%Y-%m-%d %H:%M:%S") if at else None}
    if kind and kind.group(1).upper() not in ("MD", "MOLECULAR_DYNAMICS"):
        n, over = len(re.findall(r"^ ENERGY\| Total FORCE_EVAL", text, re.M)), re.search(r"PROGRAM ENDED AT\s+(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)", text)
        wall = (local(over.group(1), "%Y-%m-%d %H:%M:%S") or 0) - (out["began"] or 0) if over and out["began"] else 0
        if not n or wall <= 0 or GAP in text:
            raise Not("not finished")
        out.update(perf=n * 86400 / wall, unit="steps", wall=wall, dt=None, flags=" ".join(x for x in (kind.group(1).lower().replace("_", " "), out["flags"]) if x))
        return out
    steps = re.findall(r"^ (?:MD\| CPU time per MD step \[s\]|CPU TIME \[s\]\s*=)\s+([\d.E+-]+)\s+([\d.E+-]+)", text, re.M)
    step = number(text, r"MD(?:_PAR)?\| Time [Ss]tep \[fs\]\s+([\d.]+)")
    if len(steps) < 3 or not step:
        raise Not("not finished")
    n = number(text, r"(?:MD\| Step number|STEP NUMBER\s*=)\s+(\d+)", True) or len(steps)
    one = float(steps[-1][0]) if GAP in text else sum(float(x[0]) for x in steps[1:]) / (len(steps) - 1)          # the first step has the wave function to find
    if one <= 0:
        raise Not("not finished")
    out.update(perf=step * 1e-6 * 86400 / one, wall=float(steps[-1][1]) * n, dt=step)
    return out


def namd(text):
    m = re.search(r"^Info: NAMD (\S+) for (\S+)", text, re.M)
    step, perf = number(text, r"^Info: TIMESTEP\s+([\d.]+)"), number(text, r"^PERFORMANCE:.*?averaging ([\d.]+) ns/day", True)
    if not perf:
        b = re.findall(r"^Info: Benchmark time: \d+ CPUs ([\d.eE+-]+) s/step ([\d.eE+-]+) (days/ns|ns/day)", text, re.M)
        if b and float(b[-1][1]):
            perf = float(b[-1][1]) if b[-1][2] == "ns/day" else 1 / float(b[-1][1])
    if not perf:
        raise Not("not finished")
    r = re.search(r"^Info: Running on (\d+) processors(?:, (\d+) nodes)?(?:, (\d+) physical nodes)?", text, re.M)
    cards = set(re.findall(r"binding to CUDA device (\d+) on (\S+(?: \d+)?)", text))
    card = re.search(r"binding to CUDA device \d+ on [^:]+: '([^']+)'", text)
    pes, nodes = int(r.group(1)) if r else int(number(text, r"^Info: Benchmark time: (\d+) CPUs") or 0) or None, int(r.group(2)) if r and r.group(2) else None
    return {"software": "NAMD", "version": m.group(1) if m else "", "perf": perf, "wall": number(text, r"^WallClock:\s+([\d.]+)", True), "atoms": number(text, r"^Info: (\d+) ATOMS\s*$"), "dt": step,
            "cores": pes, "ranks": nodes, "omp": pes // nodes if pes and nodes else None, "nodes": int(r.group(3)) if r and r.group(3) else None, "gpus": len(cards), "flags": re.sub(r"^Linux-[^-]+-?", "", m.group(2)) if m else "",
            "hw": hardware(card.group(1)) if card else "", "began": None}


def lammps(text):
    runs = re.findall(r"^Loop time of ([\d.eE+-]+) on (\d+) procs for (\d+) steps with (\d+) atoms\s+Performance: ([\d.eE+-]+) ns/day.*\n(?:.*with (\d+) MPI tasks x (\S+) OpenMP threads)?", text, re.M)
    if not runs:
        raise Not("no ns/day" if re.search(r"^Loop time of", text, re.M) else "not finished")
    wall, procs, steps, atoms, perf, ranks, omp = max(runs, key=lambda x: int(x[2]))         # the longest run is the one that counts
    kokkos, cards = number(text, r"will use up to (\d+) GPU\(s\) per node"), set(re.findall(r"^Device (\d+):", text, re.M))
    unit, step = re.search(r"^\s*units\s+(\S+)", text, re.M), number(text, r"^\s*timestep\s+([\d.eE+-]+)", True) or number(text, r"^\s*Time step\s*:\s*([\d.eE+-]+)", True)
    card, version = re.search(r"^Device \d+: ([^,\n]+)", text, re.M), re.search(r"^LAMMPS \(([^)]+)\)", text, re.M)
    return {"software": "LAMMPS", "version": re.sub(r"\s*-\s*", " ", version.group(1)) if version else "", "perf": float(perf), "wall": float(wall), "atoms": int(atoms), "dt": step * (1000 if unit and unit.group(1) == "metal" else 1) if step else None,
            "cores": int(procs), "ranks": int(ranks) if ranks else None, "omp": int(omp) if omp.isdigit() else None, "gpus": int(kokkos or len(cards)), "flags": "kokkos" if "KOKKOS mode" in text else "", "hw": hardware(card.group(1)) if card else "", "began": None}


def openmm(text):
    head = next(x for x in text.splitlines() if "Speed (ns/day)" in x)
    names = [x.strip(' "#') for x in re.split(r'"[,\t ]"|\t|","', head)]
    rows = []
    for line in text[text.index(head) + len(head):].splitlines():
        v = [x.strip() for x in re.split(r"[,\t]|\s+", line.strip()) if x.strip()]
        if len(v) == len(names):
            rows.append(dict(zip(names, v)))
    speeds = [float(r["Speed (ns/day)"]) for r in rows if re.match(r"^[\d.]+(e[+-]?\d+)?$", r["Speed (ns/day)"]) and float(r["Speed (ns/day)"])]
    if not speeds:
        raise Not("not finished")
    try:
        step = round((float(rows[-1]["Time (ps)"]) - float(rows[0]["Time (ps)"])) / (int(rows[-1]["Step"]) - int(rows[0]["Step"])) * 1000, 3)
    except (KeyError, ValueError, ZeroDivisionError):
        step = None
    return {"software": "OpenMM", "version": "", "perf": speeds[-1], "wall": None, "atoms": None, "dt": step, "flags": "", "began": None}


def spent(m):
    """seconds from days, hours, minutes and seconds"""
    return sum(float(x or 0) * y for x, y in zip(m, (86400, 3600, 60, 1, .001)))


def gaussian(text):
    """Gaussian: energies a day, from the part of the file with the most of them. An optimisation has one for each step"""
    best, whole_ = None, text.split("Normal termination of Gaussian")
    if len(whole_) < 2:
        raise Not("not finished")
    for part in whole_[:-1]:
        both = re.findall(r"^ ONIOM: extrapolated energy", part, re.M)
        n = len(both or re.findall(r"^ SCF Done:", part, re.M))
        t = re.findall(r"^ Elapsed time:\s+(\d+) days\s+(\d+) hours\s+(\d+) minutes\s+([\d.]+) seconds", part, re.M)
        wall = sum(spent(x) for x in t)
        if not t:                                           # older versions say only when each part ended, and only with #p
            at = [local(x, "%a %b %d %H:%M:%S %Y") for x in re.findall(r"^ Leave Link\s+\d+ at (\w+ \w+ +\d+ \d\d:\d\d:\d\d \d{4})", part, re.M)]
            wall = at[-1] - at[0] if len(at) > 1 and at[0] and at[-1] and at[-1] - at[0] >= 60 else 0
        if n and wall and (not best or n > best[0]):
            best = (n, wall, part, bool(both))
    if not best:
        raise Not("without the time it took" if re.search(r"^ SCF Done:", text, re.M) else "not finished")
    n, wall, part, layers = best
    find = lambda pat, last=False: number(part, pat, last) or number(text, pat, last)
    route = re.search(r"^ -+\n #(.*?)\n -+$", part, re.M | re.S)
    route = re.sub(r"\n ", "", route.group(1)) if route else ""
    links = re.search(r"^ %lindaworkers=(\S+)", text, re.M | re.I)
    nodes = len(links.group(1).split(",")) if links else 1
    cores = int(find(r"^ Will use up to\s+(\d+) processors") or find(r"(?i)^ %nproc(?:shared)?=(\d+)") or 1)
    at = re.findall(r"^ of Gaussian \d+ at (.+?)\.\s*$|^ at (\w+ \w+ +\d+ \d\d:\d\d:\d\d \d{4})", "\n".join(" of Gaussian" + x[:80] for x in whole_[1:]), re.M)
    end = local((at[-1][0] or at[-1][1]), "%a %b %d %H:%M:%S %Y") if at else None
    m = re.search(r"^ Gaussian (\d+):\s+\S+?Rev([A-Z]\.\d+)", text, re.M)
    sizes = [int(x) for x in re.findall(r"^ NAtoms=\s*(\d+)", part, re.M)]
    return {"software": "Gaussian", "version": "%s %s" % m.groups() if m else "", "perf": n * 86400 / wall, "unit": "steps", "wall": wall, "atoms": max(sizes) if sizes else None, "dt": None,
            "nodes": nodes, "ranks": nodes, "omp": cores, "cores": cores * nodes, "gpus": len(re.findall(r"\d+", (re.search(r"^ %gpucpu=([^=\s]+)", text, re.M | re.I) or [0, ""])[1])),
            "flags": re.sub(r"\s+", " ", re.sub(r"(?i)\b(geom|guess|iop|pop|nosymm|int|scf)\b(=\([^)]*\)|=\S+|\([^)]*\))?", "", re.sub(r"^\s*[pnt]?\s+", "", route, flags=re.I))).strip()[:120], "hw": "", "began": end - wall if end else None}


def orca(text):
    """ORCA: energies a day; an optimisation or a run of dynamics has one for each step"""
    t = re.findall(r"^TOTAL RUN TIME:\s+(\d+) days (\d+) hours (\d+) minutes (\d+) seconds (\d+) msec", text, re.M)
    n = len(re.findall(r"^FINAL SINGLE POINT ENERGY", text, re.M))
    if not t or not n or "ORCA TERMINATED NORMALLY" not in text:
        raise Not("not finished")
    wall = spent(t[-1])
    lines = re.findall(r"^\|\s*\d+>\s*!\s*(.+?)\s*$", text, re.M)
    ranks = int(number(text, r"Program running with\s+(\d+) parallel MPI-processes") or 1)
    version = re.search(r"Program Version (\S+)", text)
    quantum = number(text, r"^Size of QM (?:Region|System)\s+\.\.\.\s+(\d+)")
    return {"software": "ORCA", "version": version.group(1) if version else "", "perf": n * 86400 / max(wall, 1e-3), "unit": "steps", "wall": wall, "atoms": number(text, r"^Size of (?:QMMM System|the system)\s+\.\.\.\s+(\d+)") or number(text, r"^Number of atoms\s+\.+\s+(\d+)"),
            "qm": quantum, "dt": None, "ranks": ranks, "omp": 1, "cores": ranks, "gpus": 0, "flags": re.sub(r"(?i)\b(pal\d+|usesym|(very|no)?tightscf|normalprint|miniprint|largeprint)\b\s*", "", " ".join(lines)).strip()[:120], "hw": "", "began": None}


def read(path):
    """what a log says about its run. None if it is no log of a program known here; Not if it has no speed"""
    with open(path, "rb") as h:
        first = h.read(65536).decode("utf-8", "replace")
    if re.search(r"^GROMACS version:", first, re.M):
        return gromacs(ends(path)) if re.search(r"\bmdrun\b", first) else None
    if re.search(r"^\s+Amber \S+ (SANDER|PMEMD)", first, re.M):
        return amber(ends(path))
    if " CP2K| version string" in first:
        return cp2k(ends(path, 16 << 20))
    if re.search(r"^Info: NAMD \S+ for|^Info: Benchmark time:", first, re.M):
        return namd(ends(path))
    if re.search(r"^LAMMPS \(", first, re.M):
        return lammps(ends(path))
    if re.search(r'^#?".*Speed \(ns/day\)', first, re.M):
        return openmm(ends(path))
    if re.search(r"^ Entering Gaussian System", first, re.M):
        return gaussian(ends(path, 64 << 20))
    if "* O   R   C   A *" in first:
        return orca(ends(path, 64 << 20))
    return None


def netcdf_atoms(b):
    """the length of the dimension "atom" in the beginning of a NetCDF file (AMBER trajectories and restarts)"""
    wide = 8 if b[3] == 5 else 4                            # the 64-bit data format counts in 8 bytes
    n = lambda at, w=4: int.from_bytes(b[at:at + w], "big")
    at = 4 + wide
    if n(at) != 10:
        return None
    many, at = n(at + 4, wide), at + 4 + wide
    for _ in range(min(many, 100)):
        long_ = n(at, wide)
        name, at = b[at + wide:at + wide + long_], at + wide + (long_ + 3) // 4 * 4
        if name == b"atom":
            return n(at, wide)
        at += wide
    return None


def tpr_atoms(b):
    """from the header of a GROMACS run input file, of any version since 3.3"""
    at = [0]

    def whole_():
        at[0] += 4
        return int.from_bytes(b[at[0] - 4:at[0]], "big", signed=True)

    def text():
        whole_()
        long_ = whole_()
        at[0] += (long_ + 3) // 4 * 4
        return b[at[0] - (long_ + 3) // 4 * 4:at[0]]
    if not text().startswith(b"VERSION"):
        return None
    whole_()                                                # 4 or 8: single or double precision
    version = whole_()
    if 77 <= version <= 79:
        text()
    if version >= 26:
        whole_()
    if version >= 80:
        text()
    return whole_()


def dcd_atoms(b):
    """from the header of a trajectory of NAMD, CHARMM, LAMMPS or OpenMM"""
    for order in ("little", "big"):
        n = lambda at: int.from_bytes(b[at:at + 4], order)
        if n(0) == 84 and b[4:8] == b"CORD":
            title = n(92)
            return n(92 + 4 + title + 4 + 4)
    return None


def count_lines(path, begins, ends_=()):
    """how many lines begin with one of these, up to a line that begins with one of the others"""
    n = 0
    with open(path, "rb") as h:
        for line in h:
            if line.startswith(begins):
                n += 1
            elif n and ends_ and line.startswith(ends_):
                break
    return n


# how much a file is to be believed: what a run starts from or goes on from has all its atoms, a trajectory may have only some of them
KINDS = [("tpr prmtop parm7 psf top prm", 0), ("rst rst7 ncrst restrt inpcrd restart coor data lmp", 1), ("gro g96 trr", 2), ("pdb ent pqr cif mmcif xyz crd", 3), ("xtc nc ncdf mdcrd dcd xml", 4)]
RANK = {x: r for names, r in KINDS for x in names.split()}
_sizes = {}


def atoms_in(path):
    """the number of atoms a topology, structure, restart or trajectory has; None if it does not say"""
    if path not in _sizes:
        try:
            n = _atoms_in(path)
        except (OSError, ValueError, IndexError, UnicodeDecodeError):
            n = None
        _sizes[path] = int(n) if n and 0 < n < 10 ** 10 else None
    return _sizes[path]


def _atoms_in(path):
    kind, size = path.rsplit(".", 1)[-1].lower(), os.path.getsize(path)
    if not size:
        return None
    with open(path, "rb") as h:
        b = h.read(1 << 16)
    if b[:3] == b"CDF":
        return netcdf_atoms(b)
    if kind == "tpr":
        return tpr_atoms(b)
    if b[4:8] == b"CORD":
        return dcd_atoms(b)
    if kind == "xtc":
        return int.from_bytes(b[4:8], "big") if int.from_bytes(b[:4], "big") in (1995, 2023) else None
    if kind == "trr":                                       # a number, a name with its length twice, and the sizes of ten blocks before the atoms
        at = 12 + (int.from_bytes(b[8:12], "big") + 3) // 4 * 4
        return int.from_bytes(b[at + 40:at + 44], "big") if int.from_bytes(b[:4], "big") == 1993 else None
    if b"\0" in b[:2000]:                                   # some other binary file; NAMD's begins with the number of atoms
        n = int.from_bytes(b[:4], "little")
        return n if size == 4 + 24 * n else None
    text = b.decode("utf-8", "replace")
    m = re.search(r"%FLAG POINTERS\s*\n(?:%COMMENT.*\n)*%FORMAT\([^\n]*\n\s*(\d+)", text)
    if m:                                                   # AMBER topology
        return int(m.group(1))
    if text.startswith("%VERSION"):                         # the same, with a very long title or list before
        with open(path, encoding="utf-8", errors="replace") as h:
            for line in h:
                if line.startswith("%FLAG POINTERS"):
                    return int(next(x for x in h if not x.startswith("%")).split()[0])
        return None
    if kind == "psf" or text.startswith("PSF"):
        m = re.search(r"^\s*(\d+)\s+!NATOM", text, re.M)
        if m:
            return int(m.group(1))
        with open(path, encoding="utf-8", errors="replace") as h:
            for line in h:
                if "!NATOM" in line:
                    return int(line.split()[0])
        return None
    m = re.search(r"^\s*(\d+)\s+atoms\s*(?:#.*)?$", text[:6000], re.M)
    if m:                                                   # LAMMPS data
        return int(m.group(1))
    lines = text.split("\n")
    if kind in ("gro", "xyz", "rst7", "rst", "restrt", "inpcrd", "crd", "g96"):
        if kind == "gro":
            return int(lines[1].split()[0])
        if kind == "xyz":
            return int(lines[0].split()[0])
        if kind == "g96":
            return count_lines(path, (b" ", b"\t"), (b"END",)) if text.startswith("POSITION") else None
        if lines[0].startswith("*"):                        # CHARMM: a title of lines with a star, then the number
            return int(next(x for x in lines if not x.startswith("*")).split()[0])
        return int(lines[1].split()[0]) if re.match(r"\s*\d+(\s+[-\d.E+]+)*\s*$", lines[1]) else None      # AMBER coordinates
    if kind in ("pdb", "ent", "pqr"):
        return count_lines(path, (b"ATOM  ", b"HETATM"), (b"ENDMDL", b"END\n", b"END "))
    if kind in ("cif", "mmcif"):
        return count_lines(path, (b"ATOM ", b"HETATM "))
    if kind == "xml":                                       # OpenMM: a system or a state
        n = count_lines(path, (b"\t\t<Particle mass", b"    <Particle mass", b"\t\t<Particle ", b"\t<Position", b"\t\t<Position"))
        return n or None
    m = re.search(r"^\s*&COORD\s*$(.*?)^\s*&END", text, re.M | re.S | re.I)
    if m and kind in ("restart", "inp"):                    # CP2K, with the coordinates in its input
        with open(path, encoding="utf-8", errors="replace") as h:
            m = re.search(r"^\s*&COORD\s*$(.*?)^\s*&END", h.read(64 << 20), re.M | re.S | re.I)
        return sum(1 for x in m.group(1).splitlines() if re.match(r"\s*[A-Za-z]\w*(\s+[-+\d.Ee]+){3}", x)) or None
    return None


# where a log or an input names the files of the run
NAMED = re.compile(r"""(?mix)
    ^\s*(?:\|\s*)?(?:PARM|INPCRD|REFC|RESTRT)\s*:\s*(\S+)                                     # AMBER
  | ^Info:\s+(?:STRUCTURE\ FILE|COORDINATE\ PDB|BINARY\ COORDINATES|DCD\ FILENAME)\s+(\S+)    # NAMD
  | ^\s*(?:structure|coordinates|bincoordinates|parmfile|ambercoor|grocoorfile)\s+(\S+)       # its input
  | ^\s*(?:read_data|read_restart)\s+(\S+)                                                    # LAMMPS
  | (?:COORD_FILE_NAME|CONN_FILE_NAME|Coordinate\ file\ name|Topology\ file\ name|RESTART_FILE_NAME)\s+(\S+)      # CP2K
  | ^\s*\*\s*xyzfile\s+\S+\s+\S+\s+(\S+)                                                      # ORCA
  | \s-(?:s|c|p|deffnm|x|r)\s+(\S+)                                                           # the options of a command""")


def around(log, text=""):
    """(atoms, name of the file that says so) from the files a run left or started from: those its log or the inputs next to
    it name, then those with the name of the log, then any in the folder if they agree"""
    here = os.path.dirname(os.path.abspath(log))
    stem = re.sub(r"\.[^.]*$", "", os.path.basename(log)).lower()
    try:
        there = [e.name for e in sorted(os.scandir(here), key=lambda e: e.name)[:4000] if e.is_file()]
    except OSError:
        return None, ""
    inputs = ""
    for x in [x for x in there if re.search(r"\.(in|inp|conf|namd|mdin|sh|slurm|sbatch|job|py|lmp|lammps)$|^in\.|^mdin", x)][:20]:
        try:
            with open(os.path.join(here, x), encoding="utf-8", errors="replace") as h:
                inputs += h.read(1 << 18) + "\n"
        except OSError:
            pass
    for source in (text[:400000], inputs):
        best = {}
        for m in NAMED.finditer(source):
            word = next(x for x in m.groups() if x).strip("\"'`;,")
            for end in ("", ".tpr"):
                p = os.path.normpath(os.path.join(here, word + end))
                if os.path.isfile(p) and p != os.path.abspath(log) and atoms_in(p):
                    best.setdefault(RANK.get(p.rsplit(".", 1)[-1].lower(), 2), {}).setdefault(atoms_in(p), p)
        if best and len(best[min(best)]) == 1:
            return next((n, os.path.basename(p)) for n, p in best[min(best)].items())
    for mine in (True, False):
        best = {}
        for x in there:
            kind = x.rsplit(".", 1)[-1].lower()
            if kind in RANK and not x.startswith(("#", ".", "step")) and (not mine or x.lower().startswith(stem + ".") or x.lower().startswith(stem + "_")):
                n = atoms_in(os.path.join(here, x))
                if n:
                    best.setdefault(RANK[kind], {}).setdefault(n, x)
        if best and len(best[min(best)]) == 1:
            return next(iter(best[min(best)].items()))
    return None, ""


def files(top, depth):
    """the files below a folder that could be logs"""
    if os.path.isfile(top):
        return [top]
    out, base = [], top.rstrip("/").count("/")
    for d, dirs, names in os.walk(top):
        dirs[:] = sorted(x for x in dirs if not x.startswith(".")) if d.count("/") - base < depth else []
        out += [os.path.join(d, x) for x in sorted(names) if not x.startswith((".", "#")) and re.search(r"\.(log|out|mdout|txt|csv)$|^mdout|^log\.", x)]
    return out


def whole(x):
    return "" if x in (None, "") or not float(x) else "%d" % float(x)


def own_table(path):
    """the rows of a table with the columns of the app, or None if it is something else"""
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as h:
        text = h.read(4 << 20)
    head = next((x for x in text.splitlines() if x.strip()), "")
    plain = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    names = {"system": "system", "sys": "system", "timestepfs": "timestep_fs", "timestep": "timestep_fs", "nsperday": "ns_per_day", "nsday": "ns_per_day", "stepsday": "steps_per_day", "natoms": "atoms", "qmatoms": "qm_atoms", "mpiranks": "mpi_ranks", "ranks": "mpi_ranks", "ompthreads": "omp_threads", "omp": "omp_threads", "threads": "omp_threads"}
    names.update({plain(x): x for x in COLUMNS})
    sep = max(",;\t", key=head.count)
    have = {names.get(plain(x)) for x in head.split(sep)}
    if "system" not in have or not have & {"ns_per_day", "steps_per_day"}:
        return None
    out = []
    for r in csv.DictReader(io.StringIO(text), delimiter=sep):
        v = {names[plain(k)]: (x or "").strip() for k, x in r.items() if k and plain(k) in names}
        try:
            perf, unit = float(v.get("ns_per_day") or 0), ""
            if not perf:
                perf, unit = float(v.get("steps_per_day") or 0), "steps"
            n = {a: float(v[b]) if v.get(b) else None for a, b in (("atoms", "atoms"), ("qm", "qm_atoms"), ("dt", "timestep_fs"), ("nodes", "nodes"), ("cores", "cores"), ("gpus", "gpus"), ("ranks", "mpi_ranks"), ("omp", "omp_threads"))}
        except ValueError:
            continue
        if v.get("system") and perf > 0:
            out.append(dict(n, perf=perf, unit=unit, wall=None, software=v.get("software", ""), version=v.get("version", ""), cluster=v.get("cluster", ""), partition=v.get("partition", ""), flags=v.get("flags", ""), date=v.get("date", ""),
                            system=v["system"], project=v.get("project", ""), notes=v.get("notes", ""), path=v.get("path", ""), hw="", began=None, given=True, named=bool(v.get("run_id")), who=v.get("run_id") or json.dumps(v, sort_keys=True)))
    return out


def collect(tops, depth, show=None):
    """(runs, how many logs had no speed and why, how many files were looked at)"""
    runs, why, seen = {}, {}, 0
    for top in tops:
        root = os.path.abspath(os.path.expanduser(top))
        if not os.path.exists(root):
            raise Trouble("There is no %s" % top)
        for path in files(root, depth):
            seen += 1
            if show and seen % 500 == 0:
                show(seen)
            try:
                table_ = own_table(path) if root == path and re.search(r"\.(csv|tsv|txt)$", path) else None
                got = table_ if table_ is not None else [read(path)]
            except Not as e:
                why[str(e)] = why.get(str(e), 0) + 1
                continue
            except (OSError, ValueError, StopIteration, IndexError, KeyError):
                why["not readable"] = why.get("not readable", 0) + 1
                continue
            for r in got:
                if not r:
                    continue
                m = os.path.getmtime(path)
                r["id"] = r["who"] if r.get("given") and r.pop("named", False) else hashlib.sha1(repr([r.get("software"), r.get("atoms"), r["perf"], r.get("wall"), r.get("began"), r.get("who")]).encode("utf-8")).hexdigest()[:12]       # a copy of a log is the same run
                if not r.get("given"):
                    if not r.get("atoms"):
                        r["atoms"], r["from"] = around(path, ends(path))
                    r.update(path=os.path.dirname(path), log=path, root=root if os.path.isdir(root) else os.path.dirname(root), when=r["began"] or m, date=time.strftime("%Y-%m-%d", time.localtime(r["began"] or m)))
                runs.setdefault(r["id"], r)
    return sorted(runs.values(), key=lambda r: (r.get("when") or 0, r.get("path", ""))), why, seen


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


def gpus(tres):
    m = re.search(r"gres/gpu=(\d+)", tres or "") or re.search(r"gres/gpu:[^=,]+=(\d+)", tres or "")
    return m.group(1) if m else ""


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


def ask_slurm(cfg, runs):
    """the partition of each run, and what its log leaves out, from the job that was running in its folder at the time"""
    times = sorted({r["when"] for r in runs if r.get("when")})
    spans = []
    for t in times:                                         # few questions: runs of the same half day go together
        if spans and t - spans[-1][0] < 43200:
            spans[-1][1] = t
        else:
            spans.append([t, t])
    jobs, form = {}, "%Y-%m-%dT%H:%M:%S"
    for a, b in spans[-60:]:
        for j in sacct(cfg, ["-u", cfg["user"], "-S", time.strftime(form, time.localtime(a - 1)), "-E", time.strftime(form, time.localtime(b + 1))]):
            if when(j["Start"]):
                jobs[j["JobID"]] = dict(j, a=seconds(when(j["Start"])), b=seconds(when(j["End"])) if when(j["End"]) else time.time())
    n = 0
    for r in runs:
        if not r.get("when"):
            continue
        live = [j for j in jobs.values() if j["a"] - 5 <= r["when"] <= j["b"] + 5]
        near = [j for j in live if j["WorkDir"] and (r["path"] + "/").startswith(j["WorkDir"].rstrip("/") + "/")]
        depth = max([len(j["WorkDir"]) for j in near] or [0])
        mine = [j for j in near if len(j["WorkDir"]) == depth] or [j for j in live if (j["WorkDir"].rstrip("/") + "/").startswith(r["path"] + "/")] or (live if len(live) == 1 else [])
        if len({j["Partition"] for j in mine}) == 1 and not r.get("partition"):
            r["partition"] = mine[0]["Partition"]
            n += 1
        if len(mine) == 1:
            j = mine[0]
            part = r.get("cores") and j["AllocCPUS"].isdigit() and r["cores"] * 2 < int(j["AllocCPUS"]) and j["AllocNodes"] != "1"       # it used some of the job, nobody knows how many nodes
            for k, v in (("nodes", "" if part else j["AllocNodes"]), ("cores", j["AllocCPUS"]), ("gpus", gpus(j["AllocTRES"]))):
                if r.get(k) is None and str(v).isdigit():
                    r[k] = int(v)
    return n


# ---------------------------------------------------------------------------------------------- from runs to benchmarks
SAME = ("atoms", "qm", "unit", "software", "version", "dt", "nodes", "cores", "gpus", "ranks", "omp", "flags", "hw")
DULL = re.compile(r"^((bench(mark)?s?|tests?|runs?|md|prod(uction)?|scaling|scan|perf(ormance)?|logs?|out(put)?s?|results?|data|sims?|simulations?|gromacs|gmx|amber|namd|lammps|cp2k|openmm|pmemd|sander|gaussian|g16|g09|orca|opt|sp|freq|ts|cpu|gpu|x86|arm|a100|h100|v100|cuda|hip|ref(erence)?|normal|large|dev"
                  r"|n(odes?)?|r(anks?)?|t(hreads?|asks?)?|c(ores?|pus?)?|g(pus?)?|omp|nt|ntmpi|ntomp|npme|mpi|np|rep(lica|eat)?|seed|try|v|x|a|b|scratch|home|projects?|work|tmp|users?)|\d+|[-_. ])+$", re.I)


def kilo(n):
    return "%d atoms" % n if n < 1000 else "%.3gk atoms" % (n / 1000.0) if n < 999500 else "%.3gM atoms" % (n / 1e6)


def christen(runs, known, rules):
    """a name for the system of each run: what a rule says, the one it had, the one runs of the same size have, or its folder"""
    for r in runs:
        old = known.get(r["id"], {})
        r["system"] = ruled(rules, r) or old.get("system") or r.get("system", "")
    sizes = {}
    for r in known.values():
        if r.get("system") and r.get("atoms"):
            sizes.setdefault(int(r["atoms"]), {}).setdefault(r["system"], []).append(r.get("path", ""))
    groups = {}
    for r in runs:
        if not r["system"]:
            have = sizes.get(int(r["atoms"])) if r.get("atoms") else None
            if have and len(have) == 1:
                r["system"] = next(iter(have))
            else:
                groups.setdefault(int(r["atoms"]) if r.get("atoms") else r["path"], []).append(r)
    for size, L in groups.items():
        parts = [([os.path.basename(r["root"].rstrip("/"))] + os.path.relpath(r["path"], r["root"]).split("/")) for r in L]
        both = [x[0] for x in zip(*parts) if len(set(x)) == 1 and x[0] not in (".", "")]
        names = [x for x in both if not DULL.match(x)] or [x for x in parts[0] if x not in (".", "") and not DULL.match(x)] or both or ["System"]
        name = re.sub(r"[_\s]+", " ", names[-1]).strip()[:60]
        if isinstance(size, int) and any(name in x and n != size for n, x in sizes.items()):
            name += ", " + kilo(size)                       # two sizes of the same name are two systems
        for r in L:
            r["system"] = name
            if isinstance(size, int):
                sizes.setdefault(size, {})[name] = []


def ruled(rules, r, before=False):
    """the name the first rule that fits gives to a run, by the path of its log or the system it has. A rule without = is
    for all the runs of now, not for those from before"""
    for rule in rules or []:
        pat, eq, name = rule.rpartition("=")
        if re.search(pat, r.get("log") or r.get("path") or "") or re.search(pat, r.get("system") or "") if eq else not before:
            return name
    return ""


def settle(known):
    """runs of one benchmark that have got different systems are different benchmarks from now on"""
    by = {}
    for k in sorted(known):
        by.setdefault(known[k]["row"], {}).setdefault(known[k]["system"], []).append(k)
    for row, names in by.items():
        if len(names) > 1:
            keeps = next((n for n in names if row in names[n]), sorted(names)[0])
            for n in names:
                for k in names[n]:
                    known[k]["row"] = row if n == keeps else names[n][0]


def join(run, known, each):
    """the benchmark a run belongs to: the one with the same setup, or a new one"""
    if not each and not run.get("given"):
        for r in known.values():
            if not r.get("given") and not r.get("each") and r.get("system") == run["system"] and all((r.get(k) or "") == (run.get(k) or "") for k in SAME) and (not r.get("partition") or not run.get("partition") or r["partition"] == run["partition"]):
                return r["row"]
    return run["id"]


def two(x):
    return "%.3g" % x if x < 100 else "%d" % round(x)


def rows(known, cfg):
    """the table: one row for each benchmark, with the mean of its runs"""
    by = {}
    for r in sorted(known.values(), key=lambda r: (r.get("when") or 0, r["id"])):
        by.setdefault(r["row"], []).append(r)
    out = []
    for row, L in by.items():
        z, perf, notes = L[-1], [r["perf"] for r in L], []
        if z.get("hw"):
            notes.append(z["hw"])
        if len(L) > 1:
            notes.append("mean of %d runs, %s to %s %s/day" % (len(L), two(min(perf)), two(max(perf)), z.get("unit") or "ns"))
        wall = max([r.get("wall") or 0 for r in L])
        if wall and wall < 60:
            notes.append("measured over only %s s" % two(wall))
        notes += [x for x in [z.get("notes", "")] if x]
        part = next((r["partition"] for r in reversed(L) if r.get("partition")), "")
        speed = "%.4g" % (sum(perf) / len(perf))
        out.append({"system": z["system"], "atoms": whole(z.get("atoms")), "qm_atoms": whole(z.get("qm")), "timestep_fs": g(z["dt"]) if z.get("dt") else "", "software": z.get("software", ""), "version": z.get("version", ""), "cluster": z.get("cluster") or cfg["cluster"], "partition": part,
                    "nodes": whole(z.get("nodes")), "cores": whole(z.get("cores")), "gpus": whole(z.get("gpus")), "mpi_ranks": whole(z.get("ranks")), "omp_threads": whole(z.get("omp")), "ns_per_day": "" if z.get("unit") else speed, "steps_per_day": speed if z.get("unit") else "",
                    "date": z.get("date", ""), "flags": z.get("flags", ""), "project": z.get("project", ""), "path": z.get("path", ""), "notes": "; ".join(notes), "run_id": row})
    return sorted(out, key=lambda x: (x["system"].lower(), int(x["atoms"] or 0), -float(x["ns_per_day"] or x["steps_per_day"])))


def draw(table_, new):
    """the table for a terminal"""
    lines = []
    for r in table_:
        size = ", ".join(x for x in (r["nodes"] and count(int(r["nodes"]), "node"), r["cores"] and count(int(r["cores"]), "core"), r["gpus"] and count(int(r["gpus"]), "GPU"), r["mpi_ranks"] and r["omp_threads"] and "%sx%s" % (r["mpi_ranks"], r["omp_threads"])) if x)
        name = r["system"] + (", %s atoms" % format(int(r["atoms"]), ",") if r["atoms"] else ", atoms not known") + (", %s of them QM" % r["qm_atoms"] if r["qm_atoms"] else "")
        lines.append((name, ["+" if r["run_id"] in new else " ", "%s ns/day" % r["ns_per_day"] if r["ns_per_day"] else "%s steps/day" % r["steps_per_day"], " ".join(x for x in (r["software"], r["version"]) if x), size, r["partition"], r["flags"][:40], (re.findall(r"mean of (\d+ runs)", r["notes"]) or [""])[0]]))
    wide = [max([len(x[1][i]) for x in lines] or [0]) for i in range(7)]
    last = None
    for name, cells_ in lines:
        if name != last:
            say("\n  " + name)
            last = name
        say(("  " + "  ".join(x.rjust(w) if i == 1 else x.ljust(w) for i, (x, w) in enumerate(zip(cells_, wide)) if w)).rstrip())


def table(rows, columns=COLUMNS):
    h = io.StringIO()
    w = csv.DictWriter(h, columns, lineterminator="\n", extrasaction="ignore")
    w.writeheader()
    w.writerows(rows)
    return h.getvalue()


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


def connect(cfg, home, ask):
    """the repository and the key, asked for once"""
    v = [int(x) for x in re.findall(r"\d+", run(["git", "--version"])[1])[:2]]
    if v < [2, 3]:
        bad("This needs git 2.3 or later" + (", and here it is %d.%d" % tuple(v) if v else ", and there is none here") + ". Try: module load git")
    if cfg["repo"] and is_public(cfg["repo"]):
        bad("%s is public, so everybody would see your benchmarks and folders. Make it private on GitHub first." % cfg["repo"])
    if cfg["url"] and (not cfg["key"] or os.path.exists(cfg["key"])):
        return
    if not cfg["repo"]:
        try:
            said = input("Your login on GitHub: ") if ask else ""
        except (EOFError, KeyboardInterrupt):
            said = ""
        cfg["repo"] = repo_name(said)
        return connect(cfg, home, ask)
    if not cfg["key"] or not os.path.exists(cfg["key"]):
        if not ask:
            bad("It needs your GitHub key: --key FILE, with a token or an SSH key in it")
        q = urllib.parse.urlencode({"name": "SciAscent on " + cfg["cluster"], "description": "Benchmarks for the SciAscent app", "expires_in": "366", "contents": "write"})
        say("\nIt needs your GitHub key, one that may write to %s. Either\n   - a token. You can make one for this repository alone (Only select repositories; Contents: Read and write):\n       %ssettings/personal-access-tokens/new?%s\n"
            "   - or an SSH key without a passphrase that GitHub knows.\n" % (cfg["repo"], GITHUB, q))
        cfg["key"], cfg["kind"] = ask_key(home)
    cfg["url"] = (GITHUB if cfg["kind"] == "token" else "ssh://git@github.com/") + cfg["repo"] + ".git"


def repo_name(said):
    m = re.match(r"^(?:https://github\.com/|git@github\.com:)?([A-Za-z0-9-]+)(?:/([\w.-]+?))?(?:\.git)?/?$", said.strip())
    if not m:
        bad("Say whose repository it is, with --repo YOUR_LOGIN (or YOUR_LOGIN/NAME if it is not called SciAscent_Data)")
    return "%s/%s" % (m.group(1), m.group(2) or "SciAscent_Data")


def push(cfg, home, files_, message, ask):
    """sends the table; asks for another key if this one is not accepted"""
    while True:
        try:
            try:
                return Hub(cfg, home).put(files_, message, True)
            except KeyTrouble:
                raise
            except Trouble as e:
                if "cannot be reached" not in str(e) or cfg["kind"] != "ssh" or not cfg["repo"] or "443" in cfg["url"]:
                    raise
                cfg["url"] = "ssh://git@ssh.github.com:443/%s.git" % cfg["repo"]                 # port 22 may be closed
        except KeyTrouble as e:
            if not ask or not cfg["repo"]:
                raise
            say("%s\n" % e)
            cfg.update(key="", kind="", url="")
            connect(cfg, home, ask)


# ---------------------------------------------------------------------------------------------- what it does
def settings(a, home):
    """what sciascent_hpc.py knows, what was said here before, and now"""
    cfg = {"cluster": "", "url": "", "repo": "", "key": "", "kind": "", "user": pwd.getpwuid(os.getuid()).pw_name, "sacct": "sacct"}
    old = load(os.path.join(home, "config.json"), {})
    mine = load(os.path.join(home, "bench.json"), {}).get("cfg", {})
    for x in (old if not old.get("ssh") else {k: old.get(k) for k in ("url", "repo", "key", "kind")}, mine):
        cfg.update({k: v for k, v in x.items() if k in cfg and v})
    for k in ("cluster", "user", "sacct"):
        if getattr(a, k):
            cfg[k] = getattr(a, k)
    if a.repo:
        cfg.update(repo=repo_name(a.repo), url="")
    if a.key is not None:
        path = os.path.abspath(os.path.expanduser(a.key))
        if not os.path.exists(path) and re.match(r"^(gh[a-z]_|github_pat_)", a.key):
            bad("Do not write the token itself in the command: others on this machine can see it there. Leave --key out and paste it\nwhen asked, or put it in a file and give the name of the file.")
        try:
            cfg.update(key=path, kind=kind_of(path), url="")
        except KeyTrouble as e:
            bad(e)
    if a.url:
        cfg.update(url=a.url, repo="", **({} if a.key is not None else {"key": "", "kind": ""}))
    if cfg["repo"] and cfg["key"] and not cfg["url"]:
        cfg["url"] = (GITHUB if cfg["kind"] == "token" else "ssh://git@github.com/") + cfg["repo"] + ".git"
    if not cfg["cluster"]:
        m = re.search(r"^ClusterName\s*=\s*(\S+)", run(["scontrol", "show", "config"], wait=60)[1], re.M)
        cfg["cluster"] = m.group(1) if m else bad("Say what this machine is called in the app, with --cluster NAME")
    for x in a.atoms or []:
        if not re.match(r"^\d[\d,. ]*k?$", x.rpartition("=")[2], re.I):
            bad('--atoms: "%s" is not a number of atoms' % x.rpartition("=")[2])
    for what, rules in (("--system", a.system), ("--project", a.project), ("--atoms", a.atoms), ("--forget", a.forget)):
        for rule in rules or []:
            try:
                re.compile(rule.rpartition("=")[0] if what != "--forget" else rule)
            except re.error as e:
                bad('%s: "%s" is not a valid pattern: %s' % (what, rule, e))
    return cfg


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folders", nargs="*", metavar="FOLDER", help="where the logs are, with everything below; also single logs, or a table of your own (default: the folders of last time)")
    what = ap.add_argument_group("what is said about them")
    what.add_argument("--system", action="append", metavar="[REGEX=]NAME", help="name of the system, for all logs or for those whose path or present name matches (repeatable, the first match counts). Also gives another name to what was sent before")
    what.add_argument("--project", action="append", metavar="[REGEX=]NAME", help="project they belong to, in the same way")
    what.add_argument("--atoms", action="append", metavar="[REGEX=]N", help="number of atoms, in the same way (default: what the output says, or the input, topology, restart, structure or trajectory next to it)")
    what.add_argument("--partition", metavar="NAME", help="partition of these runs (default: what Slurm says about the job that was running in the folder)")
    what.add_argument("--notes", metavar="TEXT", help="a note for these runs")
    what.add_argument("--each", action="store_true", help="every run is a benchmark, instead of the mean of the runs with the same setup")
    which = ap.add_argument_group("which logs")
    which.add_argument("--name", metavar="REGEX", help="only logs whose path matches")
    which.add_argument("--skip", metavar="REGEX", help="not the logs whose path matches")
    which.add_argument("--shortest", type=float, default=0, metavar="MINUTES", help="leave out runs that were measured over less than this (default 0: keep them, with a note if it is less than a minute)")
    which.add_argument("--depth", type=int, default=8, metavar="N", help="how many folders deep to look (default 8)")
    which.add_argument("--forget", action="append", metavar="REGEX", help="take benchmarks out of the table whose path or system matches. Those that are in the app already stay there")
    out = ap.add_argument_group("where it goes")
    out.add_argument("--dry-run", action="store_true", help="print the table and send nothing")
    out.add_argument("--out", metavar="FILE", help="write the table to a file and send nothing")
    out.add_argument("--list", action="store_true", help="show the benchmarks that were sent from here")
    out.add_argument("--yes", action="store_true", help="never wait for an answer")
    where = ap.add_argument_group("once (taken over from sciascent_hpc.py if that is set up here, and remembered)")
    where.add_argument("--repo", metavar="LOGIN[/NAME]", help="your repository on GitHub (NAME is SciAscent_Data if you leave it out)")
    where.add_argument("--key", metavar="FILE", help="file with your GitHub key: a token, or an SSH key without a passphrase (default: it asks)")
    where.add_argument("--cluster", metavar="NAME", help="name of the cluster in the app (default: the name Slurm has)")
    where.add_argument("--url", help="any other address git can push to; with --key if git has no access of its own")
    where.add_argument("--user", help="whose jobs to ask Slurm about (default: yours)")
    where.add_argument("--sacct", metavar="COMMAND", help='the sacct command, e.g. "sacct -M cluster2"')
    where.add_argument("--dir", default=os.environ.get("SCIASCENT_DIR") or "~/.sciascent", help="where it keeps what it knows (default ~/.sciascent)")
    ap.add_argument("--version", action="version", version=VERSION)
    a = ap.parse_args()
    if sys.version_info < (3, 6):
        bad("This needs Python 3.6 or later")
    if os.environ.get("SLURM_JOB_ID"):
        bad("This is a job. Run it on a login node, so that it takes nothing from your allocation.")
    for what, pat in (("--name", a.name), ("--skip", a.skip)):
        try:
            re.compile(pat or "")
        except re.error as e:
            bad('%s: "%s" is not a valid pattern: %s' % (what, pat, e))
    os.nice(10)
    os.umask(0o077)
    home = os.path.abspath(os.path.expanduser(a.dir))
    try:
        work(a, home, settings(a, home))
    except Trouble as e:
        bad(e)
    except KeyboardInterrupt:
        bad("Stopped. Nothing was sent.")


def work(a, home, cfg):
    path = os.path.join(home, "bench.json")
    state = load(path, {})
    known, folders = {k: v for k, v in state.get("runs", {}).items() if isinstance(v, dict)}, [os.path.abspath(os.path.expanduser(x)) for x in a.folders] or [x for x in state.get("folders", []) if os.path.exists(x)]
    if a.list:
        if known:
            draw(rows(known, cfg), ())
        return say("\n%s in HPC/%s of %s\n" % (count(len({r["row"] for r in known.values()}), "benchmark"), slug(cfg["cluster"]) + "-benchmarks.csv", cfg["repo"] or cfg["url"] or "no repository yet"))
    if not folders and not (known and (a.system or a.project or a.atoms or a.forget)):
        bad("Say where the logs are, for example: python3 %s ~/benchmarks" % shlex.quote(sys.argv[0]))
    before = {x["run_id"]: x for x in rows(known, cfg)}
    talk = sys.stderr.isatty()
    found, why, seen = collect(folders, a.depth, (lambda n: sys.stderr.write("\r  %d files" % n)) if talk else None)
    if talk and seen >= 500:
        sys.stderr.write("\r" + " " * 20 + "\r")
    found = [r for r in found if r.get("given") or ((not a.name or re.search(a.name, r["log"])) and not (a.skip and re.search(a.skip, r["log"])))]
    short = [r for r in found if a.shortest and r.get("wall") and r["wall"] < a.shortest * 60]
    found = [r for r in found if r not in short]
    fresh = [r for r in found if r["id"] not in known or not known[r["id"]].get("partition")]
    slurm = ""
    if any(not r.get("given") for r in fresh) and not a.partition:
        try:
            ask_slurm(cfg, [r for r in fresh if not r.get("given")])
        except Trouble as e:
            slurm = str(e)
    for r in found + [x for k, x in known.items() if k not in {y["id"] for y in found}]:
        said = ruled(a.atoms, r, r not in found)            # before the names: they go by the size
        if said:
            r["atoms"] = float(re.sub(r"[ ,]", "", said.lower().rstrip("k"))) * (1000 if said.lower().endswith("k") else 1)
        elif not r.get("atoms"):
            r["atoms"] = known.get(r["id"], {}).get("atoms")
    christen(found, known, a.system)
    for r in found:
        old = known.get(r["id"], {})
        for k in ("nodes", "cores", "gpus"):
            r[k] = old.get(k) if r.get(k) is None else r[k]
        r["project"] = ruled(a.project, r) or old.get("project") or r.get("project", "")
        r["partition"] = a.partition or r.get("partition") or old.get("partition", "")
        r["notes"] = a.notes if a.notes is not None else old.get("notes") or r.get("notes", "")
        r["each"] = bool(a.each or old.get("each"))
        r["row"] = old.get("row") if old and not (a.each and not old.get("each")) else join(r, {k: v for k, v in known.items() if k != r["id"]}, a.each)
        known[r["id"]] = r
    now = {r["id"] for r in found}
    for k, r in known.items():
        if k not in now:                                    # a rule also reaches what was sent before
            r["system"], r["project"] = ruled(a.system, r, True) or r["system"], ruled(a.project, r, True) or r.get("project", "")
    settle(known)
    gone = {k for k, r in known.items() if any(re.search(p, r.get("log") or r.get("path") or "") or re.search(p, r["system"]) for p in a.forget or [])}
    known = {k: r for k, r in known.items() if k not in gone}
    beside = [r["from"] for r in found if r.get("from")]
    for r in known.values():
        r.pop("root", None)
        r.pop("from", None)
    table_ = rows(known, cfg)
    new = {x["run_id"] for x in table_ if before.get(x["run_id"]) != x}
    touched = {r["row"] for r in found if r["id"] in known}
    if a.dry_run:
        return sys.stdout.write(table([x for x in table_ if x["run_id"] in touched or not folders]))
    if a.out:
        write(os.path.abspath(os.path.expanduser(a.out)), table(table_), 0o644)
        return say("%s: %s" % (a.out, count(len(table_), "benchmark")))
    show = [x for x in table_ if x["run_id"] in new]
    if show:
        draw(show, {x for x in new if x not in before})
    say("\n%s in %s%s" % (count(len(touched), "benchmark"), count(len(found), "run"), ", %d of them new or changed" % len(new) if before and new else ""))
    for n, text in sorted(((n, t) for t, n in why.items()), reverse=True):
        say("  Left out: %s, %s" % (count(n, "log"), {"minimisation": "energy minimisation", "not finished": "without a speed at the end (still running, or stopped)", "no ns/day": "of LAMMPS with units that give no ns/day"}.get(text, text)))
    if short:
        say("  Left out: %s, shorter than %g minutes" % (count(len(short), "run"), a.shortest))
    if gone:
        say("  Forgotten: %s" % count(len(gone), "run"))
    if slurm:
        say("  No partitions: %s. Name one with --partition." % slurm)
    if not found and not new and not gone and not a.forget:
        bad("There is no finished benchmark of GROMACS, AMBER, NAMD, LAMMPS, CP2K, OpenMM, Gaussian or ORCA below %s (%s looked at)." % (", ".join(folders) or "these folders", count(seen, "file")))
    if beside:
        say("  Atoms: for %s from the files next to the output (%s)" % (count(len(beside), "run"), ", ".join(sorted(set(beside))[:4]) + (", ..." if len(set(beside)) > 4 else "")))
    if any(not r.get("atoms") for r in found):
        say("  Atoms not known for %s. Say it with --atoms \"PART OF THE PATH=35120\"" % count(sum(1 for r in found if not r.get("atoms")), "run"))
    if new and not a.system:
        say("  Other names for the systems: --system \"PART OF THE PATH=NAME\", or in the app")
    ask = sys.stdin.isatty() and not a.yes
    if not new and not gone and state.get("sent"):
        return say("\nNothing new to send.\n")
    if ask:
        try:
            if input("\nSend them to %s? [Y/n] " % (cfg["repo"] or cfg["url"] or "GitHub")).strip().lower() not in ("", "y", "yes", "s", "sim"):
                return say("Nothing was sent.\n")
        except EOFError:
            return say("\nNothing was sent.\n")
    os.makedirs(home, exist_ok=True)
    os.chmod(home, 0o700)
    connect(cfg, home, ask)
    lock = Lock(home)
    for _ in range(45):                                     # sciascent_hpc.py may be sending the jobs just now
        if lock.take():
            break
        time.sleep(2)
    else:
        raise Trouble("Another update is running. Try again in a minute.")
    try:
        name = "HPC/%s-benchmarks.csv" % slug(cfg["cluster"])
        try:
            done = push(cfg, home, {name: table(table_)}, "%s: %s" % (cfg["cluster"], count(len(table_), "benchmark")), ask)
        except KeyTrouble:
            raise
        except Trouble as e:
            if "cannot be reached" in str(e):
                raise Trouble("%s\nIf this cluster has no way out to the internet, write the table with --out %s and add it to the HPC folder of the repository yourself." % (e, name[4:]))
            raise
        state = {"cfg": {k: cfg[k] for k in ("cluster", "url", "repo", "key", "kind", "user", "sacct")}, "folders": folders or state.get("folders", []), "runs": known, "sent": time.time()}
        write(path, json.dumps(state, indent=1))
    finally:
        lock.drop()
    say("\n%s %s in %s. The app reads it the next time it looks, within a few minutes.\n" % ("Sent" if done else "It was there already:", name, cfg["repo"] or cfg["url"]))


if __name__ == "__main__":
    main()
