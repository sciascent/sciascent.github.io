"""Demo data of somebody who has used the app for a long time: hundreds of calculations, entries and papers. For the tests of
lists in groups (test_folds.py), and to look at the pages with a lot in them."""
import json
import random
import time

DAY, HOUR = 86400000, 3600000


def big(seed=5):
    rnd, now = random.Random(seed), int(time.time() * 1000)
    day = lambda n: time.strftime("%Y-%m-%d", time.localtime((now + n * DAY) / 1000))
    proj = ["Lysozyme folding", "Lipase MD", "Cutinase QM/MM", "Membranes", "Esterase kinetics"]
    S, jobs, n = {}, [], 0
    for sys_, p in (("lyso", 0), ("lipase", 1), ("cut", 2)):
        for v in ("WT", "D52N", "E35Q"):
            for t in (300, 350):
                for r in range(1, 5):
                    n += 1
                    st = rnd.choice(["running", "queued", "done", "done", "analysed", "analysed", "failed"])
                    jobs.append({"id": f"j{n}", "name": f"{sys_}_{v}_{t}K_r{r}", "status": st, "proj": proj[p], "hpc": "Grant A", "cluster": "MyCluster", "soft": "GROMACS", "type": "Classical MD", "jobid": str(48000 + n), "nodes": 1, "cores": 32, "gpus": 4,
                                 "wall": 48, "target": 500, "unit": "ns", "rate": 300 if st == "running" else None, "done": rnd.randint(20, 480) if st in ("running", "failed") else 500 if st in ("done", "analysed") else None, "doneAt": now - HOUR,
                                 "start": None if st == "queued" else now - rnd.randint(2, 40) * HOUR, "end": now - rnd.randint(1, 300) * HOUR if st in ("done", "analysed", "failed") else None, "added": now - n * HOUR, "submitted": now - n * HOUR, "updated": now - n * HOUR, "path": f"/scratch/me/{sys_}/{v}/{t}K/r{r}"})
    for w in range(24):
        n += 1
        jobs.append({"id": f"j{n}", "name": f"Acylation, QM/MM MD window {w}", "status": "done" if w < 15 else "running" if w < 20 else "queued", "proj": proj[2], "hpc": "Grant B", "cluster": "Other", "soft": "CP2K", "type": "QM/MM MD", "nodes": 2, "cores": 256, "wall": 48, "target": 25, "unit": "ps",
                     "start": now - (10 if w >= 15 else 90) * HOUR if w < 20 else None, "end": now - 60 * HOUR if w < 15 else None, "added": now - n * HOUR, "submitted": now - n * HOUR, "updated": now - n * HOUR})
    for t in ("PET tetramer DFT scan", "Water box test", "Membrane pull"):
        n += 1
        jobs.append({"id": f"j{n}", "name": t, "status": "done", "proj": "", "cluster": "MyCluster", "soft": "Gaussian", "type": "DFT", "added": now, "submitted": now, "updated": now - 3 * DAY, "end": now - 3 * DAY})
    S["hpctracker.v1"] = {"jobs": jobs, "allocs": [{"id": f"a{i}", "name": f"Grant {c}", "cluster": "MyCluster" if i % 2 else "Other", "unit": "GPU-h", "total": 10000, "used": 900 * (i + 1), "start": day(-200), "end": day(60 - 45 * i), "proj": proj[i % 5]} for i, c in enumerate("ABCDEFGHI")]}
    runs = []
    for i, (s, a) in enumerate((("Lysozyme in water", 35120), ("Lipase in octane", 182400), ("Cutinase dimer", 95200), ("Membrane patch", 410000), ("Small box", 9000), ("Peptide", 4200), ("Active site, QM/MM", 35121))):
        for k in range(rnd.randint(1, 9)):
            nodes = 2 ** rnd.randint(0, 4)
            runs.append({"id": f"b{i}_{k}", "added": now - k, "updated": now, "sys": s, "atoms": a, "dt": 2, "soft": rnd.choice(["GROMACS", "AMBER"]), "ver": "2024.3", "cluster": "MyCluster", "part": rnd.choice(["gpu", "cpu"]), "nodes": nodes, "cores": nodes * 128, "gpus": None, "ranks": nodes * 64, "omp": 2, "perf": round(4e6 / a * nodes ** .7 * rnd.uniform(.8, 1.2), 1), "date": day(-k), "flags": "", "notes": "", "proj": proj[i % 5]})
    S["benchlog.v1"] = {"targets": {}, "runs": runs}
    kinds = ["note", "result", "problem", "fix", "decision"]
    E = [{"id": f"e{i}", "kind": rnd.choice(kinds), "text": f"Entry {i}: {rnd.choice(['the box is equilibrated', 'RMSD is flat after 50 ns', 'restarted from the last frame', 'the gel shows one band', 'changed the thermostat'])} #tag{i % 4}", "date": day(-i // 2), "proj": rnd.choice(proj + [""]), "added": now - i * DAY // 2, "updated": now - i * DAY // 2, "pin": i in (3, 9)} for i in range(120)]
    E += [{"id": f"m{i}", "kind": "meeting", "mtype": rnd.choice(["group", "supervision"]), "title": f"Meeting {i}", "people": ["Lea", "Tomás"], "date": day(-7 * i), "proj": rnd.choice(proj), "text": "Notes", "decisions": "", "added": now - i * 7 * DAY, "updated": now - i * 7 * DAY,
           "actions": [{"id": f"m{i}a{k}", "text": f"Do thing {i}.{k}", "owner": rnd.choice(["", "Lea"]), "due": day(rnd.randint(-10, 25)), "done": rnd.random() < .4} for k in range(3)]} for i in range(14)]
    S["researchlog.v1"] = {"entries": E}
    S["ideaboard.v1"] = [{"id": f"i{i}", "title": f"Idea {i}", "notes": "", "cat": rnd.choice(["research", "grant", "teaching", "code"]), "stage": rnd.choice(["spark", "spark", "spark", "explore", "doing"]), "tags": [], "star": i == 2, "created": now - i * DAY, "updated": now - i * DAY, "proj": rnd.choice(proj + [""])} for i in range(48)]
    S["deadlines.v1"] = {"items": [{"id": f"d{i}", "title": f"Deadline {i}", "kind": rnd.choice(["grant", "abstract", "report", "teaching"]), "date": day(i * 5 - 12), "time": "", "yearly": False, "url": "", "notes": "", "done": i % 6 == 5, "added": now, "updated": now} for i in range(24)],
                         "todos": [{"id": f"t{i}", "text": f"Small thing {i}", "owner": rnd.choice(["", "", "Lea"]), "due": day(rnd.randint(-5, 30)) if i % 3 else "", "done": i % 4 == 3, "doneAt": now - i * HOUR if i % 4 == 3 else None, "proj": rnd.choice(proj + [""]), "from": rnd.choice(["", "Email from Lea", "Conversation with Tomás"]), "url": "", "notes": "", "added": now - i * HOUR, "updated": now} for i in range(18)]}
    J = ["Example J. Catal.", "Example Biochem.", "Example J. Chem. Phys."]
    S["paperlib.v1"] = {"collections": [{"id": "c1", "name": "PET hydrolases"}, {"id": "c2", "name": "Methods"}], "papers": [{"id": f"p{i}", "title": f"Paper {i} about {rnd.choice(['serine hydrolases', 'free energies', 'polymers', 'membranes'])}", "authors": rnd.choice(["Rivera S; Costa L", "Okafor T; Lind M", "Austin H"]), "venue": rnd.choice(J), "year": str(rnd.randint(2016, 2026)), "doi": f"10.1000/x{i}", "coll": rnd.choice(["c1", "c2", ""]), "star": i % 9 == 0, "added": now - i * 2 * DAY, "updated": now, "proj": rnd.choice(proj + ["", ""])} for i in range(140)]}
    S["litradar.v1"] = {"topics": [{"id": "t1", "q": "cutinase OR lipase"}, {"id": "t2", "q": "QM/MM umbrella sampling"}, {"id": "t3", "q": "polymer force field"}], "works": [{"id": f"W{i}", "topic": f"t{i % 3 + 1}", "title": f"New work {i}", "authors": "A. Author", "venue": rnd.choice(J), "date": day(-i), "doi": f"10.2000/w{i}", "cites": 0, "type": "article", "seen": i % 4 == 0, "found": now - i * HOUR, "abs": "Some words about it."} for i in range(60)], "lastRun": now - HOUR}
    S["cmdvault.v1"] = {"cmds": [{"id": f"c{i}", "title": f"Command {i}", "cmd": f"do_{i} {{x}}", "tool": rnd.choice(["GROMACS", "Slurm", "Bash", "VMD", ""]), "notes": "", "star": i == 1, "uses": i % 7, "added": now - i, "updated": now, "proj": rnd.choice(proj + [""])} for i in range(40)]}
    S["protocols.v1"] = {"protocols": [{"id": f"r{i}", "title": f"Protocol {i}", "cat": rnd.choice(["assay", "protein", "dna", "other"]), "proj": rnd.choice(proj), "v": 1, "star": False, "tags": [], "desc": "", "history": [], "created": now, "updated": now - i, "reagents": [], "steps": [{"id": "s", "text": "Do it", "dur": 0, "warn": False}]} for i in range(20)],
                         "runs": [{"id": f"x{i}", "pid": f"r{i % 5}", "title": f"Protocol {i % 5}", "v": 1, "started": now - i * DAY - HOUR, "ended": now - i * DAY, "outcome": rnd.choice(["ok", "ok", "partial", "failed"]), "steps": [{"id": "s", "text": "Do it"}], "done": {"s": 1}, "timers": [], "proj": rnd.choice(proj)} for i in range(30)]}
    S["pipelines.v1"] = {"pipelines": [{"id": f"q{i}", "title": f"Pipeline {i}", "kind": rnd.choice(["md", "qmmm", "qm", "sampling", "dock", "setup", "analysis", "other"]), "proj": rnd.choice(proj), "v": 1, "star": False, "tags": [], "desc": "", "env": "module load gromacs", "inputs": "{system}.pdb", "history": [], "created": now, "updated": now - i,
                                       "stages": [{"id": f"g{j}", "text": f"Stage {j}", "prog": rnd.choice(["GROMACS", "CP2K", "ORCA", ""]), "time": rnd.choice([0, 1, 24, 48]), "cmd": "gmx mdrun -deffnm {system}"} for j in range(4)]} for i in range(30)],
                         "runs": [{"id": f"w{i}", "pid": f"q{i % 5}", "title": f"Pipeline {i % 5}", "name": f"System {i}", "v": 1, "proj": rnd.choice(proj), "dir": "/scratch", "env": "", "inputs": "", "vars": {}, "notes": "",
                                   "stages": [{"id": f"g{j}", "text": f"Stage {j}", "prog": "GROMACS", "time": 24, "cmd": ""} for j in range(4)],
                                   "st": {f"g{j}": {"s": "done", "at": now - i * DAY} for j in range(i % 5)}, "outcome": rnd.choice(["ok", "ok", "partial", "failed"]) if i % 3 else "",
                                   "started": now - i * DAY - HOUR, "ended": now - i * DAY if i % 3 else None, "updated": now - i * DAY} for i in range(25)]}
    S["assays.v1"] = {"assays": [{"id": f"y{i}", "title": f"{rnd.choice(['Esterase', 'Lipase'])} {rnd.choice(['WT', 'S131A'])}, plate {i}", "model": rnd.choice(["mm", "dose", "linear"]), "proj": rnd.choice(proj), "rows": [[1, 2], [2, 3], [4, 5]], "reps": 1, "xu": "mM", "yu": "µM/min", "created": now - i * DAY - HOUR, "updated": now - i * DAY, "notes": ""} for i in range(24)]}
    S["inventory.v1"] = {"items": [{"id": f"n{i}", "name": f"Item {i}", "kind": rnd.choice(["chem", "sol", "enzyme", "plasmid", "primer"]), "loc": rnd.choice(["Freezer 1, shelf 2", "Freezer 2", "Cabinet 4"]), "temp": rnd.choice(["-20 °C", "RT"]), "qty": rnd.randint(1, 50), "min": 5, "unit": "g", "exp": day(rnd.randint(-20, 400)) if i % 3 == 0 else "", "added": now, "updated": now - i, "tags": [], "haz": [], "proj": rnd.choice(proj + ["", ""])} for i in range(70)], "boxes": [], "uses": []}
    S["jobscripts.v1"] = {"items": [{"id": f"k{i}", "name": f"Script {i}", "proj": rnd.choice(proj), "notes": "", "text": "#!/bin/bash\n", "hand": False, "added": now - i, "updated": now - i, "set": {"sched": "slurm", "sw": rnd.choice(["cp2k", "gromacs"]), "nodes": 1, "ntasks": 32, "cpus": 1, "gpus": 0}} for i in range(14)]}
    S["suite.apps"] = {"off": {}, "at": now}
    return {k: v if isinstance(v, str) else json.dumps(v) for k, v in S.items()}


def plain():
    """One series of calculations with names that are only numbers, one system benchmarked in many sizes, and the settings that
    3.11 and 3.12.0 kept."""
    rnd, now = random.Random(3), int(time.time() * 1000)
    jobs = [{"id": f"h{n}", "name": f"run_{n:02d}", "status": "running", "proj": "", "hpc": "Grant A", "cluster": "MyCluster", "soft": "GROMACS", "type": "Classical MD", "jobid": str(1200000 + n), "nodes": 1, "cores": 48, "wall": 48,
             "start": now - 29 * HOUR, "submitted": now - 30 * HOUR, "added": now - 20 * HOUR, "updated": now - HOUR, "path": f"/scratch/me/campaign/run_{n:02d}"} for n in range(1, 25)]
    sizes, runs = [int(15000 * x) for x in (1, 1.005, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160)], []
    for i in range(316):
        a, n, r = sizes[i % 16], 2 ** rnd.randint(0, 5), rnd.choice([24, 48, 96])
        runs.append({"id": f"b{i}", "added": now - (i + 1) * HOUR, "updated": now, "sys": "Polymer slab", "atoms": a, "dt": 2, "soft": "GROMACS", "ver": "2024.3", "cluster": "MyCluster", "part": "cpu", "nodes": n, "cores": n * 96, "ranks": n * r, "omp": 96 // r,
                     "perf": round(2.1e6 / a * n ** .8 * rnd.uniform(.7, 1.2), 2), "date": "2026-12-20", "flags": "", "notes": "", "proj": ""})
    S = {"hpctracker.v1": {"jobs": jobs, "allocs": []}, "benchlog.v1": {"targets": {"Polymer slab": 500}, "runs": runs}, "suite.apps": {"off": {"assays": 1, "inventory": 1}, "at": now},
         "benchlog.view": {"by": "system", "level": 0}, "hpctracker.view": {"by": "similar", "level": 0}}
    return {k: json.dumps(v) for k, v in S.items()}


def speed(atoms, nodes, top):
    """ns/day of a made-up machine: more nodes help until the pieces are small, the sooner the smaller the system"""
    return top * nodes / atoms / (1 + nodes ** 2 * 3000 / atoms)


def machines():
    """Benchmarks with known answers: 28 sizes on two partitions of one cluster, one of them also with another program, and a
    third partition with GPUs elsewhere. On normal 48 ranks x 1 thread is best, on dev 12 x 4; dev ran at 4 fs too."""
    now, runs = int(time.time() * 1000), []

    def add(cluster, part, soft, ver, atoms, nodes, ranks, omp, perf, dt=2, gpus=None, flags=""):
        runs.append({"id": f"m{len(runs)}", "added": now - (len(runs) + 1) * HOUR, "updated": now, "sys": "Water box" if atoms != 95000 else "Lipase in water", "atoms": atoms, "dt": dt, "soft": soft, "ver": ver, "cluster": cluster, "part": part, "nodes": nodes,
                     "cores": ranks * omp, "gpus": gpus, "ranks": ranks, "omp": omp, "perf": round(perf, 2), "date": "2026-12-20", "flags": flags, "notes": "", "proj": ""})
    sizes = [round(20000 * 1.2 ** i / 10) * 10 for i in range(27)] + [95000]
    for a in sorted(sizes):
        for n in (1, 2, 4, 8, 16):
            for r, o, f in ((48, 1, 1), (24, 2, .9), (12, 4, .7)):
                if (a + n + r) % 3 or r == 48: add("Cluster A", "normal", "GROMACS", "2024.3", a, n, n * r, o, speed(a, n, 4e6) * f, flags="-dlb yes" if n > 4 else "")
    for n in (1, 2):
        for r, o, f in ((48, 1, .6), (12, 4, 1)): add("Cluster A", "dev", "GROMACS", "2024.3", 95000, n, n * r, o, speed(95000, n, 2e6) * f)
        add("Cluster A", "dev", "GROMACS", "2023.1", 95000, n, n * 12, 4, speed(95000, n, 2e6) * 1.8, dt=4)
        add("Cluster A", "normal", "AMBER", "24", 95000, n, n * 48, 1, speed(95000, n, 1e6))
    for g in (1, 2, 4):
        for a in (35000, 95000, 180000): add("Cluster B", "gpu", "GROMACS", "2024.3", a, 1, g, 8, 2.5e7 / a * g ** .5, gpus=g, flags="-nb gpu -pme gpu -update gpu" + (" -npme 1" if g > 1 else ""))
    return {k: json.dumps(v) for k, v in {"benchlog.v1": {"targets": {}, "runs": runs}, "suite.apps": {"off": {"assays": 1, "inventory": 1}, "at": now}}.items()}


if __name__ == "__main__":
    import sys
    json.dump(big(), open(sys.argv[1], "w"))
