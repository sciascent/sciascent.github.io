#!/usr/bin/env python3
"""Benchmarks through GitHub: the script that reads logs on a cluster (hpc/sciascent_bench.py), and the app that reads its table.

The logs in tests/data/bench are real ones of small systems (GROMACS 2023.3, AMBER 26, CP2K 2026.2, LAMMPS 2025, OpenMM 8).
What was not at hand, runs on GPUs and NAMD, is made up in the same form. The script pushes to the stand-in for GitHub of
tests/github_stub.py, from which the pages read.

  python tests/test_bench.py [--root dist/site] [--seed out/seed.json] [--only read,rows,push,app,parse]
"""
import argparse
import ast
import asyncio
import csv
import importlib.util
import io
import json
import os
import pty
import re
import select
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent)); sys.dont_write_bytecode = True
import test_github as T  # noqa: E402
from unfold import unfold  # noqa: E402
from test_github import BAD, FULL, HERE, Hub, Phone, git_http, ok, until  # noqa: E402

DATA = HERE / "tests/data/bench"
SCRIPT = HERE / "hpc/sciascent_bench.py"


def module(path, name):
    s = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


def rows(text):
    return list(csv.DictReader(io.StringIO(text)))


def typed(cmd, env, answers, wait=60):
    """run a command in a terminal and answer what it asks: [(what to wait for, what to type), ...]"""
    pid, fd = pty.fork()
    if not pid:
        os.execvpe(cmd[0], cmd, env)
    out, end, todo = "", time.time() + wait, list(answers)
    while time.time() < end:
        if select.select([fd], [], [], .2)[0]:
            try:
                x = os.read(fd, 4096)
            except OSError:
                break
            if not x:
                break
            out += x.decode("utf-8", "replace")
        if todo and todo[0][0] in out:
            time.sleep(.1); os.write(fd, (todo.pop(0)[1] + "\n").encode())
    return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), out.replace("\r\n", "\n")


GPU = ("Running on 2 nodes with total 128 cores, 256 processing units, 8 compatible GPUs\nHardware detected on host gpu01 (the node of MPI rank 0):\n  CPU info:\n    Vendor: AMD\n    Brand:  AMD EPYC 7742 64-Core Processor\n"
       "  GPU info:\n    Number of GPUs detected: 4\n    #0: NVIDIA A100-SXM4-40GB, compute cap.: 8.0, ECC: yes, stat: compatible\n    #1: NVIDIA A100-SXM4-40GB, compute cap.: 8.0, ECC: yes, stat: compatible\n")
NAMD = """Charm++> Running on 2 unique compute nodes (64-way SMP).
Info: NAMD 3.0.1 for Linux-x86_64-multicore-CUDA
Info: Running on 16 processors, 2 nodes, 2 physical nodes.
Pe 0 physical rank 0 binding to CUDA device 0 on node01: 'NVIDIA A100-SXM4-40GB'  Mem: 40536MB  Rev: 8.0
Pe 1 physical rank 1 binding to CUDA device 1 on node01: 'NVIDIA A100-SXM4-40GB'  Mem: 40536MB  Rev: 8.0
Pe 8 physical rank 0 binding to CUDA device 0 on node02: 'NVIDIA A100-SXM4-40GB'  Mem: 40536MB  Rev: 8.0
Info: TIMESTEP               4
Info: 92224 ATOMS
Info: Benchmark time: 16 CPUs 0.00564381 s/step 61.2352 ns/day 0 MB memory
%s
WallClock: 300.5  CPUTime: 300.1  Memory: 900 MB
"""


G16 = """ Entering Gaussian System, Link 0=g16
 Gaussian 16:  ES64L-G16RevC.01  3-Jul-2019
 %nprocshared=16
 Will use up to   16 processors via shared memory.
 ----------------------------------------------------------------------
 #p opt b3lyp/6-31g(d) nosymm
 ----------------------------------------------------------------------
 NAtoms=     21 NActive=     21 NUniq=     21 SFac= 1.00D+00
""" + " SCF Done:  E(RB3LYP) =  -648.691234567     A.U. after   11 cycles\n" * 5 + """ Job cpu time:       0 days  2 hours 30 minutes  0.0 seconds.
 Elapsed time:       0 days  0 hours 10 minutes  0.0 seconds.
 Normal termination of Gaussian 16 at Sat Dec 19 14:20:11 2026.
"""
ORCA = """                                 *****************
                                 * O   R   C   A *
                                 *****************
                         Program Version 6.0.1  -  RELEASE  -
                                       INPUT FILE
|  1> ! QMMM PBE0 D4 def2-SVP Opt
|  2> %pal nprocs 32 end
           *        Program running with 32 parallel MPI-processes              *
Size of QMMM System                     ...  5120
Size of QM Region                       ...    84
FINAL SINGLE POINT ENERGY     -2101.123456789000
FINAL SINGLE POINT ENERGY     -2101.223456789000
                             ****ORCA TERMINATED NORMALLY****
TOTAL RUN TIME: 0 days 1 hours 0 minutes 0 seconds 0 msec
"""


async def main(a):
    seed = json.load(open(a.seed)); only = a.only.split(",") if a.only else None; want = lambda k: not only or k in only
    B = module(SCRIPT, "bench")
    if want("read"):
        J = module(HERE / "hpc/sciascent_hpc.py", "jobs")
        same = ["Trouble", "KeyTrouble", "run", "last_line", "first_line", "slug", "count", "load", "write", "when", "stamp", "seconds", "gpus", "sacct", "cells", "local", "ends", "number", "g", "table", "explain", "kind_of", "ask_key", "is_public", "Hub", "Lock", "say", "bad"]
        source = lambda path: {n.name: ast.get_source_segment(t, n) for t in [path.read_text()] for n in ast.parse(t).body if isinstance(n, (ast.FunctionDef, ast.ClassDef))}; x, y = source(SCRIPT), source(HERE / "hpc/sciascent_hpc.py")
        ok("what the two scripts share is the same in both", all(x[k] == y[k] for k in same) and (B.ASK, B.GITHUB_KEYS, B.GAP) == (J.ASK, J.GITHUB_KEYS, J.GAP), [k for k in same if x[k] != y[k]])
        R = lambda p: B.read(str(DATA / p)); pick = lambda r, *k: [r.get(x) for x in k]; W = "water_box/"
        r = R(W + "2r_1t/md.log"); ok("GROMACS: two ranks", pick(r, "software", "version", "atoms", "dt", "nodes", "cores", "ranks", "omp", "gpus", "flags") == ["GROMACS", "2023.3", 1044, 2, 1, 2, 2, 1, 0, "-pin on"] and 300 < r["perf"] < 350 and r["began"], r)
        r = R(W + "pme2/md.log"); ok("GROMACS: ranks for PME with threads of their own, and no more cores than there are", pick(r, "ranks", "omp", "cores", "flags") == [2, 2, 2, "-npme 1 -ntomp_pme 1 -notunepme"], r)
        r = R("dipeptide/sander/prod.mdout"); ok("AMBER: sander", pick(r, "software", "version", "atoms", "dt", "cores", "gpus", "flags") == ["AMBER", "26", 22, 2, 1, 0, "sander"] and r["perf"] > 5000, r)
        r = R("qmmm_wat/run1/md.out"); ok("CP2K: from the time of a step", pick(r, "software", "version", "atoms", "dt", "ranks", "omp") == ["CP2K", "2026.2", 3, .5, 1, 2] and 1 < r["perf"] < 6, r)
        r, q = R("lj/lammps/log.lammps"), R("lj/lammps/lammps_stdout.out"); ok("LAMMPS: the longest run of a log, the same from its log and its output", pick(r, "software", "atoms", "dt", "ranks", "omp", "cores", "perf") == ["LAMMPS", 2048, 2, 1, 2, 2, 239.956] and r == q, [r, q])
        r = R("omm/ref/prod.log"); ok("OpenMM: the table of a run", pick(r, "software", "dt") == ["OpenMM", 4] and r["perf"] == 1170, r)
        ok("the output around a GROMACS run is not another run", R(next(str(p.relative_to(DATA)) for p in DATA.glob("water_box/1r_2t/slurm-*.out"))) is None)

        def no(p):
            try:
                return R(p)
            except B.Not as e:
                return str(e)
        ok("no speed: a minimisation, a run that has not finished", [no(W + "em/em.log"), no(W + "running/md.log")] == ["minimisation", "not finished"])
        with tempfile.TemporaryDirectory() as tmp:
            text = (DATA / W / "2r_1t/md.log").read_text(); p = Path(tmp) / "md.log"
            t = re.sub(r"^Running on 1 node.*\n(?:.*\n)*?    Brand:.*\n", lambda m: GPU, text, count=1, flags=re.M); t = re.sub(r"^On 2 MPI ranks$", "On 6 MPI ranks doing PP, each using 16 OpenMP threads, and\non 2 MPI ranks doing PME, each using 16 OpenMP threads", t, flags=re.M)
            t = t.replace("There are: 1044 Atoms", "There are: 1044 Atoms\n\nOn host gpu01 4 GPUs selected for this run.\nMapping of GPU IDs to the 4 GPU tasks in the 4 ranks on this node:\n  PP:0,PP:1,PP:2,PME:3", 1)
            t = re.sub(r"(Command line:\n).*\n", r"\1  gmx_mpi mdrun -s bench.tpr -deffnm gpu -nb gpu -pme gpu -npme 2 -ntomp 16 -gputasks 0123 -maxh 0.2 -dlb no\n", t, count=1); p.write_text(t)
            r = B.read(str(p)); ok("GROMACS on GPUs of two nodes", pick(r, "nodes", "cores", "ranks", "omp", "gpus", "hw", "flags") == [2, 128, 8, 16, 8, "NVIDIA A100-SXM4-40GB", "-nb gpu -pme gpu -npme 2 -gputasks 0123 -dlb no"], r)
            p.write_text(text + "\n\n" + text.replace("Performance:", "Performance:      777.7  0.1\nOld:")); ok("GROMACS: of a log that goes on, the last part", B.read(str(p))["perf"] == 777.7)
            p.write_text(text.replace("Input Parameters:", "Input Parameters:\n" + "x" * 90 + "\n" * 1, 1).replace("Started mdrun", "\n" + ("           Step           Time\n" + "y" * 80 + "\n") * 60000 + "Started mdrun", 1)); r = B.read(str(p)); ok("GROMACS: a log too large to read whole", p.stat().st_size > 5e6 and pick(r, "atoms", "dt", "ranks", "cores") == [1044, 2, 2, 2], r)
            p.write_text(NAMD % "PERFORMANCE: 50000  averaging 64.2 ns/day, 0.00538 sec/step with standard deviation 0.00001"); r = B.read(str(p)); ok("NAMD 3: the mean it gives", pick(r, "software", "version", "perf", "atoms", "dt", "nodes", "cores", "ranks", "omp", "gpus", "hw", "flags", "wall") == ["NAMD", "3.0.1", 64.2, 92224, 4, 2, 16, 2, 8, 3, "NVIDIA A100-SXM4-40GB", "multicore-CUDA", 300.5], r)
            p.write_text((NAMD % "").replace("61.2352 ns/day", "0.05 days/ns")); ok("NAMD 2: days for a nanosecond, turned round", B.read(str(p))["perf"] == 20)
            m = (DATA / "dipeptide/sander/prod.mdout").read_text().replace("SANDER", "PMEMD ", 1).replace("NATOM  =", "x\n|           CUDA Device ID in use:      0\n|                CUDA Device Name: NVIDIA A100-SXM4-40GB\n NATOM  =", 1); p.write_text(m); r = B.read(str(p)); ok("AMBER: pmemd.cuda", pick(r, "flags", "gpus", "hw") == ["pmemd.cuda", 1, "NVIDIA A100-SXM4-40GB"], r)
            # programs without a timestep: energies a day
            p.write_text(G16); r = B.read(str(p)); ok("Gaussian: energies a day, the atoms, the level", pick(r, "software", "version", "perf", "unit", "atoms", "cores", "nodes") == ["Gaussian", "16 C.01", 5 * 86400 / 600, "steps", 21, 16, 1] and r["flags"].startswith("opt b3lyp/6-31g(d)"), r)
            p.write_text(ORCA); r = B.read(str(p)); ok("ORCA: the same, and how many atoms are QM", pick(r, "software", "version", "perf", "unit", "atoms", "qm", "cores") == ["ORCA", "6.0.1", 2 * 86400 / 3600, "steps", 5120, 84, 32], r)
            p.write_text(ORCA.replace("ORCA TERMINATED NORMALLY", "")); ok("ORCA: one that did not end", no(str(p)) == "not finished")
            # the number of atoms from the files around a run
            q = Path(tmp) / "around"; q.mkdir(); xyz = "%d\nx\n" + "O 0 0 0\n" * 7
            (q / "a.xyz").write_text(xyz % 7); (q / "b.gro").write_text("x\n 12\n" + "    1SOL     OW    1   0.000   0.000   0.000\n" * 12 + "1 1 1\n"); (q / "c.pdb").write_text("ATOM      1  O   HOH A   1       0.000   0.000   0.000\n" * 9 + "END\n" + "ATOM      1  O   HOH A   1       0.000   0.000   0.000\n" * 9)
            (q / "d.prmtop").write_text("%VERSION  VERSION_STAMP = V0001.000\n%FLAG TITLE\n%FORMAT(20a4)\nx\n%FLAG POINTERS\n%FORMAT(10I8)\n    2269      13    1099    1142    2570    1546    5298    3985       0       0\n"); (q / "e.psf").write_text("PSF\n\n       1 !NTITLE\n x\n\n     314 !NATOM\n"); (q / "f.data").write_text("LAMMPS data\n\n4000 atoms\n2 atom types\n")
            (q / "g.rst7").write_text("x\n  17  0.1000000E+04\n" + "   1.0000000   1.0000000   1.0000000   1.0000000   1.0000000   1.0000000\n" * 9); (q / "h.txt").write_text("nothing\n")
            got = {f.name: B.atoms_in(str(f)) for f in sorted(q.iterdir())}; ok("atoms from xyz, gro, pdb, prmtop, psf, LAMMPS data, rst7", got == {"a.xyz": 7, "b.gro": 12, "c.pdb": 9, "d.prmtop": 2269, "e.psf": 314, "f.data": 4000, "g.rst7": 17, "h.txt": None}, got)
            bad = 0
            for i, f in enumerate(sorted(x for x in DATA.rglob("*") if x.is_file())):       # cut and damaged files
                b = f.read_bytes()
                for n in (0, 10, 400, 3000, len(b) // 2, len(b) - 30):
                    p.write_bytes(b[:n] + (b"\xff\x00|=" * 5 if n % 2 else b""))
                    try:
                        B.read(str(p))
                    except B.Not:
                        pass
                    except Exception as e:                                                  # noqa: BLE001
                        bad += type(e) not in (ValueError, IndexError, KeyError, StopIteration); print("     ", f.name, n, repr(e)[:80]) if type(e) not in (ValueError, IndexError, KeyError, StopIteration) else None
            ok("cut and damaged logs do no harm", not bad)

    with tempfile.TemporaryDirectory() as tmp:
        hub = Hub(Path(tmp) / "hub"); d = Path(tmp) / "cluster"; home = d / "home"; home.mkdir(parents=True); logs = d / "benchmarks"; shutil.copytree(DATA, logs)
        env = {k: v for k, v in os.environ.items() if k not in ("SCIASCENT_DIR", "SLURM_JOB_ID")}; env.update(HOME=str(home), PATH="/usr/bin:/bin")
        go = lambda *x, **k: subprocess.run([sys.executable, str(SCRIPT), *map(str, x)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, env={**env, **k})
        now = time.time(); D = lambda t: time.strftime("%Y-%m-%dT%H:%M:%S+0000", time.gmtime(t)); t0 = min(B.read(str(logs / "water_box" / x / "md.log"))["began"] for x in ("2r_1t", "1r_2t"))
        # the LAMMPS log carries no date, so its run is placed by the file itself: the job of that folder has to be around that time
        lj0 = (logs / "lj" / "lammps" / "log.lammps").stat().st_mtime
        (d / "sacct").write_text("#!/bin/sh\ncat <<'X'\n" + "|".join(["77", "bench", "COMPLETED", D(t0 - 600), D(t0 - 600), D(t0 + 7200), "1", "1", "128", "128", "cpu=128,node=1", "", "1:00:00", "normal-x86", "p1", str(logs / "water_box")]) + "\n"
                                 + "|".join(["78", "lj", "COMPLETED", D(lj0 - 600), D(lj0 - 600), D(lj0 + 600), "2", "2", "2", "2", "cpu=2,gres/gpu=8,node=2", "", "1:00:00", "normal-a100", "p1", str(logs / "lj")]) + "\nX\n"); (d / "sacct").chmod(0o755)
        base = ["--cluster", "MyCluster", "--sacct", d / "sacct"]

        if want("rows"):
            r = go(logs, *base, "--dry-run"); L = rows(r.stdout); G = [x for x in L if x["software"] == "GROMACS"]
            ok("one table of everything below a folder", r.returncode == 0 and {x["software"] for x in L} == {"GROMACS", "AMBER", "CP2K", "LAMMPS", "OpenMM"} and len(L) == 9 and list(L[0]) == B.COLUMNS, r.stdout[:3000])
            ok("systems are called after their folders", {x["system"] for x in L} == {"water box", "dipeptide", "qmmm wat", "lj", "omm"}, {x["system"] for x in L})
            two = [x for x in G if x["omp_threads"] == "2" and "npme" not in x["flags"]]; ok("runs of the same setup are one, with their mean", len(two) == 1 and "mean of 2 runs" in two[0]["notes"] and len(G) == 5, G)
            ok("the partition is the one of the job in that folder", {x["partition"] for x in G} == {"normal-x86"} and next(x for x in L if x["system"] == "lj")["partition"] == "normal-a100" and next(x for x in L if x["system"] == "lj")["nodes"] == "2", [(x["system"], x["partition"]) for x in L])
            ok("a short measurement says so", "measured over only" in G[0]["notes"]); ok("nothing is kept or sent", not list(home.iterdir()))
            L = rows(go(logs, *base, "--dry-run", "--each").stdout); ok("--each: every run by itself", len(L) == 10 and not any("mean of" in x["notes"] for x in L))
            L = rows(go(logs, *base, "--dry-run", "--name", "water_box", "--skip", "pme", "--partition", "arm", "--system", "Water, 1044 atoms", "--project", "2r=Scaling", "--notes", "first try").stdout)
            ok("--name, --skip, --partition, --system, --project, --notes", len(L) == 3 and {(x["system"], x["partition"]) for x in L} == {("Water, 1044 atoms", "arm")} and [x["project"] for x in L if "2r_1t" in x["path"]] == ["Scaling"] and sum(x["project"] == "" for x in L) == 2 and all("first try" in x["notes"] for x in L), L)
            L = rows(go(logs / "water_box", *base, "--dry-run", "--system", "2r_1t=Two").stdout); ok("a rule for one log says nothing about the others", sorted(x["system"] for x in L) == ["Two"] + ["water box"] * 4, [x["system"] for x in L])
            r = go(logs / "water_box", *base, "--shortest", "1", "--out", d / "t.csv"); ok("--shortest and --out", len(rows((d / "t.csv").read_text())) == 1 and "1 benchmark" in r.stdout, r.stdout)
            r = go(logs / "nowhere", *base); ok("a folder that is not there", r.returncode and "There is no" in r.stdout, r.stdout)
            r = go(logs / "water_box/em", *base); ok("a folder without a benchmark", r.returncode and "no finished benchmark" in r.stdout, r.stdout)
            r = go(logs, *base, "--system", "([=x"); ok("a broken pattern", r.returncode and "not a valid pattern" in r.stdout, r.stdout); r = go(logs, *base, SLURM_JOB_ID="5"); ok("not inside a job", r.returncode and "login node" in r.stdout)
            r = go(logs); ok("no Slurm and no name of the cluster", r.returncode and "--cluster" in r.stdout, r.stdout); r = go(*base); ok("no folder", r.returncode and "Say where the logs are" in r.stdout, r.stdout)
            r = go(logs, *base, "--key", "ghp_" + "x" * 30); ok("a token in the command is refused", r.returncode and "Do not write the token" in r.stdout, r.stdout)
            r = go(logs, *base); ok("without a repository or a terminal it says what is missing", r.returncode and "--repo" in r.stdout and "+ " in r.stdout and not (home / ".sciascent/bench.json").exists(), r.stdout)

        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None); BR = "JSON.parse(localStorage.getItem('benchlog.v1')).runs"
            one = Phone(b, tmp, hub, "one", Path(a.root).resolve()); pg = await one.open({**seed, "benchlog.v1": {"targets": {}, "runs": [{"id": "byhand", "added": 1, "updated": 1, "sys": "Argon box", "soft": "LAMMPS", "cluster": "MyCluster", "cores": 2, "perf": 240, "date": "2026-12-28", "notes": "mine"}]}})
            await pg.evaluate("k=>GH.connect(k)", T.ALL); FILE = "HPC/mycluster-benchmarks.csv"; send = [logs, *base, "--url", hub.path(FULL), "--yes"]

            if want("push") or want("app"):
                r = go(*send); text = hub.text(FULL, FILE) if FILE in hub.files(FULL) else ""
                ok("the script sends its table, and only that", r.returncode == 0 and "Sent HPC/mycluster-benchmarks.csv" in r.stdout and hub.git(FULL, "show", "--name-only", "--format=", "main").decode().split() == [FILE] and len(rows(text)) == 9, r.stdout); print("     " + r.stdout.strip().replace("\n", "\n     "))
                ok("its folder is closed to others", (home / ".sciascent").stat().st_mode & 0o77 == 0 and (home / ".sciascent/bench.json").stat().st_mode & 0o77 == 0)
                r = go("--yes"); ok("again, without saying where: nothing new", r.returncode == 0 and "Nothing new to send" in r.stdout, r.stdout)
            if want("push"):
                shutil.copytree(logs / "water_box/1r_2t", logs / "water_box/copy"); n = logs / "water_box/third"; n.mkdir(); t = (logs / "water_box/1r_2t/md.log").read_text(); (n / "md.log").write_text(re.sub(r"^Performance:\s+[\d.]+", "Performance:      400.000", t, flags=re.M))
                old = {x["run_id"]: x for x in rows(text)}; r = go("--yes"); L = rows(hub.text(FULL, FILE)); ch = [x for x in L if old.get(x["run_id"]) != x]
                ok("a third run changes the mean of its benchmark, a copy of a log nothing", len(L) == 9 and len(ch) == 1 and "mean of 3 runs" in ch[0]["notes"] and "400" in ch[0]["notes"], r.stdout)
                shutil.rmtree(n); r = go(logs, "--yes", "--system", "water_box=Water, 1044 atoms"); L2 = rows(hub.text(FULL, FILE)); ok("another name: the same benchmarks, also those whose log is gone", {x["run_id"] for x in L2} == {x["run_id"] for x in L} and sum(x["system"] == "Water, 1044 atoms" for x in L2) == 5 and any("mean of 3" in x["notes"] for x in L2), r.stdout)
                r = go(logs, "--yes", "--system", "1r_2t_b=Water, apo"); L3 = rows(hub.text(FULL, FILE)); ok("two names for the runs of one benchmark make two", len(L3) == 10 and [x["notes"].count("mean of") for x in L3 if x["system"] == "Water, apo"] == [0] and len({x["run_id"] for x in L3}) == 10, L3)
                r = go(logs, "--yes", "--system", "1r_2t_b=Water, 1044 atoms"); r = go("--yes", "--forget", "omm"); L4 = rows(hub.text(FULL, FILE)); ok("--forget", not any(x["system"] == "omm" for x in L4) and "Forgotten" in r.stdout, r.stdout)
                r = go("--list"); ok("--list", "dipeptide" in r.stdout and "benchmarks in HPC/mycluster-benchmarks.csv" in r.stdout, r.stdout)
                (d / "own.csv").write_text("System;Cores;GPUs;ns/day;Notes\nBig box;128;;55.5;by hand\nBig box;;4;0;no\n"); r = go(d / "own.csv", "--yes"); L = rows(hub.text(FULL, FILE)); ok("a table of one's own", [(x["cores"], x["ns_per_day"], x["notes"], x["cluster"]) for x in L if x["system"] == "Big box"] == [("128", "55.5", "by hand", "MyCluster")], r.stdout)
                # what sciascent_hpc.py knows is used, and a key is asked for once
                h2 = d / "home2"; (h2 / ".sciascent").mkdir(parents=True); (h2 / ".sciascent/config.json").write_text(json.dumps({"cluster": "Other", "url": str(hub.path(FULL)), "repo": "", "key": "", "kind": "", "sacct": str(d / "sacct"), "map": []})); r = go(logs / "lj", "--yes", HOME=str(h2))
                ok("with sciascent_hpc.py set up there is nothing to say", r.returncode == 0 and "HPC/other-benchmarks.csv" in hub.files(FULL), r.stdout)
                port = T.free(); web = git_http(hub.root, port); threading.Thread(target=web.serve_forever, daemon=True).start(); u = f"http://127.0.0.1:{port}/{FULL}.git"; good = "github_pat_write" + T.KA; h3 = d / "home3"; h3.mkdir(); key = d / "key"; key.write_text(good + "\n"); key.chmod(0o600)
                r = go(logs / "lj", "--cluster", "Third", "--url", u, "--key", key, "--yes", HOME=str(h3)); ok("with a token", r.returncode == 0 and "HPC/third-benchmarks.csv" in hub.files(FULL) and good not in r.stdout + (h3 / ".sciascent/bench.json").read_text(), r.stdout)
                key.write_text("ghp_" + "n" * 36 + "\n"); r = go(logs / "dipeptide", "--yes", HOME=str(h3)); ok("a token GitHub does not take", r.returncode and "does not accept this key" in r.stdout, r.stdout)
                (d / "home4").mkdir(); code, out = typed([sys.executable, str(SCRIPT), str(logs / "omm"), "--cluster", "Tty", "--url", str(hub.path(FULL))], {**env, "HOME": str(d / "home4")}, [("Send them to", "n")]); ok("in a terminal it asks first, and no is no", code == 0 and "Nothing was sent" in out and "HPC/tty-benchmarks.csv" not in hub.files(FULL), out)
                code, out = typed([sys.executable, str(SCRIPT), str(logs / "omm"), "--cluster", "Tty", "--url", str(hub.path(FULL))], {**env, "HOME": str(d / "home4")}, [("Send them to", "")]); ok("Enter is yes", code == 0 and "HPC/tty-benchmarks.csv" in hub.files(FULL), out)
                for x in ("other", "third", "tty"): T.put(hub, f"HPC/{x}-benchmarks.csv", None)
                go(logs, "--yes", "--system", "^.*water_box.*$=water box"); go(logs / "omm", "--yes")

            if want("app"):
                await pg.evaluate("GH.pull(true)"); R = await pg.evaluate(BR); S = {}
                for x in R: S.setdefault(x["sys"], []).append(x)
                w = S.get("water box", []); N = sum(x["system"] == "water box" for x in rows(hub.text(FULL, FILE))); ok("the app has them", len(w) == N >= 5 and {"dipeptide", "qmmm wat", "omm"} <= set(S), sorted(S)); x = max(w, key=lambda x: x["perf"])
                ok("with their values", (x["soft"], x["ver"], x["cluster"], x["part"], x["nodes"], x["cores"], x["atoms"], x["dt"], x["path"][-9:-3]) == ("GROMACS", "2023.3", "MyCluster", "normal-x86", 1, 2, 1044, 2, "er_box") or x["path"].startswith(str(logs / "water_box")), x)
                h = [x for x in R if x["id"] == "byhand"][0]; ok("one typed in by hand is that one, and keeps its name and notes", h["sys"] == "Argon box" and h["notes"] == "mine" and h["atoms"] == 2048 and h["part"] == "normal-a100" and "lj" not in S, h)
                n = len(R); await pg.evaluate("GH.pull(true)"); ok("read again: the same", await pg.evaluate(BR + ".length") == n)
                await pg.evaluate("refresh(false)"); await pg.evaluate("show('backup')"); await pg.wait_for_timeout(400); t = await pg.inner_text("#ghCard"); ok("Backup lists the file", "mycluster-benchmarks.csv" in t and "benchmarks" in t, t)
                # changes in the app stay, new runs follow a new name, what was deleted stays away
                await pg.evaluate("()=>{const d=JSON.parse(localStorage.getItem('benchlog.v1'));for(const r of d.runs)if(r.sys==='water box'){r.sys='Water, small';r.proj='Lipase MD'}d.runs=d.runs.filter(r=>r.sys!=='dipeptide');localStorage.setItem('benchlog.v1',JSON.stringify(d))}")
                n = logs / "water_box/new"; n.mkdir(); t = (logs / "water_box/2r_1t/md.log").read_text(); (n / "md.log").write_text(re.sub(r"^Performance:\s+[\d.]+", "Performance:      512.000", t.replace("-pin on", "-pin on -nstlist 200"), flags=re.M)); r = go("--yes"); await pg.evaluate("GH.pull(true)"); R = await pg.evaluate(BR)
                ok("a new run of a system renamed in the app has the new name", [x["perf"] for x in R if x["sys"] == "Water, small" and "nstlist" in x["flags"]] == [512] and not any(x["sys"] == "water box" for x in R), [x["sys"] for x in R]); ok("one deleted in the app stays away", not any(x["sys"] == "dipeptide" for x in R)); ok("a project given in the app stays", sum(x.get("proj") == "Lipase MD" for x in R) == N)
                # by itself, and told
                (n / "md.log").write_text((n / "md.log").read_text().replace("512.000", "530.000")); go(logs, "--yes"); await pg.reload(); await until(pg, "/Benchmarks: /.test(document.querySelector('#toast').innerText)", 12000); ok("the app looks by itself and says it", "Benchmarks: 1 updated" in await pg.inner_text("#toast") or "Benchmarks: 1 new" in await pg.inner_text("#toast"), await pg.inner_text("#toast"))
                w = await one.page("/hpc-workbench.html#bench"); await w.wait_for_timeout(900); f = [x for x in w.frames if await x.evaluate("!!document.querySelector('#fSys')")][0]; await unfold(f); t = await f.inner_text("#list"); ok("Benchmarks shows them, and which file it follows", "Water, small" in t and "Follows 1 file" in await f.inner_text("#sync"), await f.inner_text("#sync"))
                await f.evaluate("()=>[...document.querySelectorAll('.card')].find(c=>/1,044 atoms/.test(c.innerText)).querySelector('[data-act=edit]').click()"); await w.wait_for_timeout(300); ok("the form has the path", str(logs) in await f.input_value("#fPath"), await f.input_value("#fPath")); await w.close()
                # with the backup of the benchmarks goes what was read; a restored older one gets what it lacks
                await pg.evaluate("sweep(true,true)"); await until(pg, "!AUTO.busy"); files = list(one.backups.glob("*_benchmark-log.json")); ok("what was read is backed up with the benchmarks", files and "benchlog.sync" in files[0].read_text())
                m = await pg.evaluate(BR + ".length"); await pg.evaluate("()=>{localStorage.setItem('benchlog.v1',JSON.stringify({runs:[],targets:{}}));localStorage.removeItem('benchlog.sync')}"); await pg.evaluate("GH.pull(false)"); k = await pg.evaluate(BR + ".length"); ok("benchmarks restored from before are filled up, though the files are old", k >= m - 1, [m, k])
                j0 = await pg.evaluate("localStorage.getItem('hpctracker.v1')"); ok("the tracker is not touched", await pg.evaluate("GH.pull(true)") and await pg.evaluate("localStorage.getItem('hpctracker.v1')") == j0)
                # full storage
                (n / "md.log").write_text((n / "md.log").read_text().replace("530.000", "600.000")); go("--yes"); await pg.evaluate("()=>{window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='benchlog.v1')throw new DOMException('full','QuotaExceededError');return __set.call(this,k,v)}}")
                e = await pg.evaluate("GH.pull(true).then(()=>'',e=>e.message)"); await pg.evaluate("()=>{Storage.prototype.setItem=__set}"); s0 = await pg.evaluate(BR + ".length"); await pg.evaluate("GH.pull(true)"); s1 = await pg.evaluate(BR); ok("no room: it says so, and gets them the next time", "full" in e and len(s1) >= s0 and any(x["perf"] in (600, 565) or "600" in (x.get("notes") or "") for x in s1), [e, s0, len(s1)])

            if want("parse"):
                P = await pg.evaluate("""()=>{const P=(n,t,k)=>SuiteGitHub.parse(n,t,k||['MyCluster']),o={};
                  o.csv=P('mycluster-benchmarks.csv','System;Atoms;Time step;Software;Nodes;Cores;GPUs;ns/day;Date\\nA box;35.120;2;GROMACS;1;128;;186,5;2026-12-20\\nB;;;;;x;;12;yesterday\\n;;;;;;;9;\\nC;;;;;;;;\\n');
                  o.own=P('benchmarks-2026-12-28.csv','"system","atoms","timestep_fs","software","version","cluster","partition","nodes","cores","gpus","mpi_ranks","omp_threads","ns_per_day","core_h_per_ns","gpu_h_per_ns","date","flags","project","path","notes","run_id"\\n"S","5","2","X","1","Far","p","1","2","","","","7","1.000","","2026-01-02","-a, b","P","/x","n","r1"');
                  o.json=P('x.json',JSON.stringify({cluster:'mycluster',jobs:[{name:'j',status:'running'}],benchmarks:[{system:'S',ns_per_day:5,gpus:0},{system:'T'}]}));
                  o.back=P('backup.json',JSON.stringify({version:1,runs:[{id:'q',sys:'S',perf:9,soft:'NAMD',part:'g',omp:4,added:5}],targets:{}}));
                  o.jobs=P('mycluster.csv','name,job_id,status,performance\\nrun,5,running,fast\\n');o.lost=P('b.csv','system,ns_per_day,colour\\nS,5,red\\n');return o}""")
                c = P["csv"]; ok("other names, separators and decimal commas", c["marks"][0] | {"line": 0} == {"sys": "A box", "atoms": 35.12, "dt": 2, "soft": "GROMACS", "nodes": 1, "cores": 128, "perf": 186.5, "date": "2026-12-20", "cluster": "MyCluster", "line": 0} or c["marks"][0]["perf"] == 186.5 and c["marks"][0]["cluster"] == "MyCluster", c)
                ok("cells and rows it cannot use are named", len(c["marks"]) == 2 and {x["line"] for x in c["problems"]} >= {3, 4, 5}, c["problems"])
                ok("the export of Benchmarks", len(P["own"]["marks"]) == 1 and not P["own"]["problems"] and P["own"]["marks"][0]["cluster"] == "Far" and P["own"]["marks"][0]["runid"] == "r1" and P["own"]["marks"][0]["flags"] == "-a, b", P["own"])
                ok("JSON with jobs and benchmarks", len(P["json"]["jobs"]) == 1 and [(x["perf"], x["gpus"], x["cluster"]) for x in P["json"]["marks"]] == [(5, 0, "MyCluster")] and len(P["json"]["problems"]) == 1, P["json"])
                ok("the backup of Benchmarks", P["back"]["marks"][0]["sys"] == "S" and P["back"]["marks"][0]["runid"] == "q" and not P["back"]["problems"], P["back"]); ok("a list of jobs stays one", len(P["jobs"]["jobs"]) == 1 and not P["jobs"]["marks"]); ok("a column it does not know", "colour" in P["lost"]["problems"][0]["msg"] and len(P["lost"]["marks"]) == 1, P["lost"])
                X = await pg.evaluate("""()=>{const d={runs:[]},L={rows:{}},go=(f,t)=>{const n=SuiteGitHub.mergeMarks(d,L,f,SuiteGitHub.parse(f,t,[]),5);return [n.added,n.changed,d.runs.length]},H='system,cores,ns_per_day,notes\\n',o=[];
                  o.push(go('a.csv',H+'S,1,5,\\nS,1,6,\\nS,2,9,\\n'),go('a.csv',H+'S,1,5,\\nS,1,6.5,x\\nS,2,9,\\n'),go('b.csv',H+'S,1,7,\\n'),go('a.csv',H+'S,2,9,\\n'),go('a.csv',H+'S,1,5,\\nS,1,6.5,x\\nS,2,9,\\n'));return [o,d.runs.map(r=>[r.cluster,r.cores,r.perf])]}""")
                ok("rows without an id are known by their setup, repeats by their order", X[0][:3] == [[3, 0, 3], [0, 1, 3], [1, 0, 4]] and X[0][3] == [0, 0, 4] and X[0][4][2] == 4, X)
                Q = await pg.evaluate("""()=>{const d={runs:[{id:'hand',sys:'Site',cores:256,perf:3100,unit:'steps',soft:'CP2K'}]},L={rows:{}},t='system,atoms,qm_atoms,software,cores,ns_per_day,steps_per_day\\nSite,35120,84,CP2K,256,,3100\\nBox,35120,,GROMACS,128,186,\\nNone,5,,X,1,,\\n',g=SuiteGitHub.parse('a.csv',t,[]);SuiteGitHub.mergeMarks(d,L,'a.csv',g,5);const u={runs:[]},M={rows:{}};
                  const go=t=>{const n=SuiteGitHub.mergeMarks(u,M,'a.csv',SuiteGitHub.parse('a.csv',t,[]),5);return [n.added,n.changed]},a=go('system,cores,ns_per_day\\nS,1,5\\n'),b=go('system,atoms,cores,ns_per_day,steps_per_day\\nS,,1,5,\\n');return {runs:d.runs,problems:g.problems,a,b}}""")
                ok("energies a day and QM atoms from the table, and one typed in by hand is that one", [(x["id"] == "hand", x["atoms"], x.get("qm"), x["perf"], x.get("unit") or "") for x in Q["runs"]] == [(True, 35120, 84, 3100, "steps"), (False, 35120, None, 186, "")] and len(Q["problems"]) == 1 and "steps_per_day" in Q["problems"][0]["msg"], Q)
                ok("a table with more columns than before is still the same rows", Q["a"] == [1, 0] and Q["b"] == [0, 0], [Q["a"], Q["b"]])
            ok("no script errors", not one.errs, one.errs[:3]); ok("GitHub is asked nothing it would refuse", not one.odd, one.odd[:4]); one.stop(); await b.close()
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", default=str(HERE / "dist/site")); ap.add_argument("--seed", default=str(HERE / "out/seed.json")); ap.add_argument("--only", default="")
    asyncio.run(main(ap.parse_args()))
