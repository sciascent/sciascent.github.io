#!/usr/bin/env python3
"""Write a demo dataset (localStorage keys -> values) for testing and screenshots.

All people, projects and results are invented. Dates are relative to today.
  python tools/seed.py --out out/seed.json [--off jobs,bench]
"""
import argparse
import json
import os
import time
from datetime import date, timedelta

DAY = 86400000
NOW = int(time.time() * 1000)


def d(offset):
    return (date.today() + timedelta(days=offset)).isoformat()


def ms(offset_days, hour=10):
    return NOW + int(offset_days * DAY) + (hour - 12) * 3600000


def build(off=()):
    S = {}
    S["suite.apps"] = {"off": {k: 1 for k in off}, "at": NOW}
    S["suite.me"] = "Sam, S. Rivera"
    S["researchlog.v1"] = {"lastProj": "Cutinase QM/MM", "entries": [
        {"id": "l1", "added": ms(0, 9), "updated": ms(0, 9), "date": d(0), "kind": "result", "proj": "Cutinase QM/MM",
         "text": "Window 11 converged: free-energy barrier 17.8 kcal/mol for acylation, within 1 kcal/mol of the experimental kcat. #umbrella", "pin": True},
        {"id": "l2", "added": ms(-1, 15), "updated": ms(-1, 15), "date": d(-1), "kind": "problem", "proj": "Lipase MD",
         "text": "LINCS warnings after 5 ns near the lid helix. Re-equilibrate with dt 1 fs.", "pin": False},
        {"id": "l3", "added": ms(-2, 11), "updated": ms(-2, 11), "date": d(-2), "kind": "result", "proj": "Esterase kinetics",
         "text": "Variant S131A: no activity above blank at 2 mM pNPB, confirms the nucleophile.", "pin": False},
        {"id": "l4", "added": ms(-3, 10), "updated": ms(-3, 10), "date": d(-3), "kind": "decision", "proj": "Esterase kinetics",
         "text": "Run kinetics at 30 °C, pH 8.0, 5 % DMSO, to match the MD set-up.", "pin": False},
        {"id": "m1", "added": ms(-4, 14), "updated": ms(-4, 14), "date": d(-4), "kind": "meeting", "mtype": "group", "title": "Weekly group meeting",
         "people": ["Sam", "Lea", "Tomás"], "proj": "Cutinase QM/MM", "text": "Umbrella sampling progress; plate reader booking.", "decisions": "Lea runs the pH profile next week.",
         "actions": [{"id": "a1", "text": "Rerun umbrella windows 12-15 with longer equilibration", "owner": "Me", "due": d(-1), "done": False},
                     {"id": "a2", "text": "Order 4-nitrophenyl butyrate", "owner": "Lea", "due": d(3), "done": False},
                     {"id": "a3", "text": "Share the QM region selection", "owner": "Me", "due": d(5), "done": False}]},
        *[{"id": f"o{k}", "added": ms(-n, 12), "updated": ms(-n, 12), "date": d(-n), "kind": kind, "proj": proj, "text": text, "pin": False} for k, (n, kind, proj, text) in enumerate([
            (11, "result", "Cutinase QM/MM", "Windows 8 to 10 overlap well; the barrier moves by less than 0.5 kcal/mol."),
            (12, "note", "Cutinase QM/MM", "Restarted window 9 from the last frame of window 8."),
            (17, "decision", "Cutinase QM/MM", "Keep both catalytic waters in the QM region."),
            (25, "result", "Esterase kinetics", "First plate: Km near 0.2 mM, signal linear for 6 min."),
            (31, "problem", "Cutinase QM/MM", "Proton hops to the wrong oxygen with the smaller basis set."),
            (33, "result", "Cutinase QM/MM", "Minimised QM/MM model agrees with the crystal structure within 0.4 Å."),
            (34, "note", "Cutinase QM/MM", "QM region: 86 atoms with link atoms at the side chains."),
            (39, "note", "Esterase kinetics", "Substrate stock is stable for a week at -20 °C in acetonitrile."),
            (52, "decision", "Cutinase QM/MM", "Use PBE0-D3 for the profile and check two points with a larger basis.")])],
    ]}
    S["ideaboard.v1"] = [
        {"id": "i1", "title": "Constant-pH MD for the catalytic histidine", "proj": "Cutinase QM/MM", "stage": "doing", "cat": "research", "tags": ["cphmd"], "notes": "", "created": ms(-20), "updated": ms(-2)},
        {"id": "i2", "title": "Thermostability screen with nanoDSF", "proj": "Esterase kinetics", "stage": "explore", "cat": "research", "tags": ["stability"], "notes": "", "created": ms(-12), "updated": ms(-5)},
        {"id": "i3", "title": "Machine-learned charges for PET oligomers", "proj": "PET models", "stage": "spark", "cat": "research", "tags": [], "notes": "", "created": ms(-6), "updated": ms(-6)},
        {"id": "i4", "title": "Teaching module on enzyme kinetics with real data", "stage": "spark", "cat": "teaching", "tags": [], "notes": "", "created": ms(-3), "updated": ms(-3)}]
    S["deadlines.v1"] = {"items": [
        {"id": "d1", "title": "Internal pre-check for the project call", "kind": "grant", "date": d(-1), "time": "", "yearly": False, "url": "", "notes": "", "done": False, "added": ms(-30), "updated": ms(-30)},
        {"id": "d2", "title": "Abstract for the enzyme engineering conference", "proj": "Cutinase QM/MM", "kind": "abstract", "date": d(4), "time": "23:59", "yearly": False, "url": "", "notes": "", "done": False, "added": ms(-15), "updated": ms(-15)},
        {"id": "d3", "title": "Progress report", "kind": "report", "date": d(12), "time": "", "yearly": False, "url": "", "notes": "", "done": False, "added": ms(-15), "updated": ms(-15)},
        {"id": "d4", "title": "Exam marking", "kind": "teaching", "date": d(26), "time": "", "yearly": True, "url": "", "notes": "", "done": False, "added": ms(-15), "updated": ms(-15)}],
        "todos": [
        {"id": "t1", "text": "Send the protonation states to Lea", "due": d(0), "owner": "", "done": False, "proj": "Cutinase QM/MM", "from": "Email from Lea", "url": "", "notes": "", "added": ms(-1), "updated": ms(-1)},
        {"id": "t2", "text": "Ask the plate reader service about the 405 nm filter", "due": d(2), "owner": "", "done": False, "proj": "Esterase kinetics", "from": "Conversation with Tomás", "url": "", "notes": "", "added": ms(-2), "updated": ms(-2)},
        {"id": "t3", "text": "Read the part on the two tautomers again", "due": "", "owner": "", "done": False, "proj": "Cutinase QM/MM", "from": "", "url": "", "notes": "", "ref": {"app": "papers", "title": "Constant-pH simulations of catalytic histidines", "find": "Constant-pH simulations of catalytic hist"}, "added": ms(-3), "updated": ms(-3)},
        {"id": "t4", "text": "Signed travel form", "due": d(6), "owner": "Ana", "done": False, "proj": "", "from": "Email to Ana", "url": "", "notes": "", "added": ms(-4), "updated": ms(-4)},
        {"id": "t5", "text": "Book the seminar room", "due": d(-2), "owner": "", "done": True, "doneAt": ms(-2, 16), "proj": "", "from": "Conversation with Sam", "url": "", "notes": "", "added": ms(-5), "updated": ms(-2, 16)}]}
    S["hpctracker.v1"] = {"jobs": [
        {"id": "j1", "name": "Cutinase acylation, QM/MM MD window 12", "status": "running", "proj": "Cutinase QM/MM", "hpc": "National call 2026, CPU", "cluster": "Boreal", "soft": "cp2k", "type": "QM/MM MD", "jobid": "21873402",
         "nodes": 2, "cores": 224, "gpus": 0, "wall": 48, "target": 25, "unit": "ps", "rate": 14, "done": 20.5, "doneAt": NOW - 3 * 3600000, "start": NOW - 36 * 3600000, "added": ms(-2), "submitted": ms(-2), "updated": ms(0)},
        {"id": "j2", "name": "Lipase B in octane, replica 2", "status": "failed", "proj": "Lipase MD", "hpc": "National call 2026, CPU", "cluster": "Boreal", "soft": "gromacs", "type": "Classical MD", "jobid": "4716660",
         "nodes": 4, "cores": 512, "wall": 24, "target": 500, "unit": "ns", "rate": 120, "done": 5.2, "start": NOW - 30 * 3600000, "end": NOW - 28 * 3600000, "added": ms(-2), "submitted": ms(-2), "updated": ms(-1), "notes": "LINCS warnings after 5 ns near the lid helix."},
        {"id": "j3", "name": "PET tetramer DFT scan, ωB97X-D/def2-TZVP", "status": "queued", "proj": "PET models", "hpc": "International call, QM/MM", "cluster": "Meridian", "soft": "gaussian", "type": "DFT", "jobid": "",
         "nodes": 1, "cores": 112, "wall": 72, "added": ms(-1), "submitted": ms(-1), "updated": ms(-1)},
        {"id": "j4", "name": "Laccase apo, 1 µs", "status": "done", "proj": "Laccase", "hpc": "National call 2026, GPU", "cluster": "Boreal", "soft": "amber", "type": "Classical MD", "jobid": "4711023",
         "nodes": 1, "gpus": 4, "cores": 32, "wall": 96, "target": 1000, "unit": "ns", "rate": 290, "done": 1000, "start": NOW - 5 * DAY, "end": NOW - 26 * 3600000, "added": ms(-6), "submitted": ms(-6), "updated": ms(-1)}],
        "allocs": [{"id": "al1", "name": "International call, QM/MM", "cluster": "Meridian", "unit": "core-h", "total": 2000000, "used": 1430000, "start": d(-200), "end": d(80), "proj": "PET models"},
                   {"id": "al2", "name": "National call 2026, CPU", "cluster": "Boreal", "unit": "CPU-h", "total": 1500000, "used": 312000, "usedAt": ms(-1), "start": d(-90), "end": d(275), "proj": "Cutinase QM/MM"},
                   {"id": "al3", "name": "National call 2026, GPU", "cluster": "Boreal", "unit": "GPU-h", "total": 8000, "used": 2950, "usedAt": ms(-1), "start": d(-90), "end": d(275), "proj": "Laccase"}]}
    script = "#!/bin/bash\n#SBATCH --job-name=acylation\n#SBATCH --nodes=2\n#SBATCH --ntasks-per-node=56\n#SBATCH --cpus-per-task=2\n#SBATCH --time=48:00:00\n\nmodule purge\nmodule load cp2k\n\nsrun cp2k.psmp -i window.inp -o window.out\n"
    S["jobscripts.v1"] = {"items": [{"id": "js1", "name": "QM/MM MD, one window", "proj": "Cutinase QM/MM", "notes": "", "text": script, "hand": False, "added": ms(-12), "updated": ms(-4),
                                     "set": {"sched": "slurm", "sw": "cp2k", "name": "acylation", "part": "", "acct": "", "time": "48:00:00", "nodes": 2, "ntasks": 56, "cpus": 2, "gpus": 0, "mem": 200, "mail": "", "mods": "module purge\nmodule load cp2k", "scratch": False, "scratchdir": "/tmp/$USER", "swv": {"input": "window.inp", "exe": "cp2k.psmp"}}}]}
    S["cmdvault.v1"] = {"cmds": [
        {"id": "c1", "title": "Extend a GROMACS run", "cmd": "gmx convert-tpr -s {tpr} -extend {ps} -o {tpr}", "tool": "GROMACS", "notes": "", "uses": 4, "added": ms(-40), "updated": ms(-3), "star": True},
        {"id": "c2", "title": "Queue on the cluster", "cmd": "squeue -u $USER -o '%.18i %.30j %.8T %.10M %.6D'", "tool": "SLURM", "notes": "", "uses": 12, "added": ms(-40), "updated": ms(-1), "star": False}]}
    S["paperlib.v1"] = {"collections": [{"id": "co1", "name": "PET hydrolases"}], "papers": [
        {"id": "p1", "title": "Example study of serine hydrolase acylation by QM/MM free-energy simulations", "proj": "Cutinase QM/MM", "authors": "Rivera S; Costa L", "venue": "Example Journal of Catalysis", "year": "2025", "doi": "", "coll": "co1", "star": True, "added": ms(-3), "updated": ms(-3), "tags": ["QM/MM", "PET hydrolases"]},
        {"id": "p2", "title": "A practical guide to Michaelis-Menten fitting with replicate data", "authors": "Okafor T; Lind M", "venue": "Example Methods in Enzymology", "year": "2024", "doi": "", "coll": "", "star": False, "added": ms(-9), "updated": ms(-9), "tags": ["Enzyme kinetics"]},
        *[{"id": f"p{i}", "title": t, "authors": a, "venue": v, "year": y, "doi": "", "coll": c, "star": s, "added": ms(-n), "updated": ms(-n), "tags": tags} for i, (t, a, v, y, c, s, n, tags) in enumerate([
            ("Lid dynamics of lipases at a water-oil interface", "Sato K; Brandt U", "Example Journal of Physical Chemistry", "2024", "", False, 12, ["Molecular dynamics", "Lipases"]),
            ("Engineering a cutinase for work at 70 °C", "Costa L; Rivera S", "Example Catalysis Letters", "2026", "co1", True, 5, ["PET hydrolases", "Protein engineering"]),
            ("Constant-pH simulations of catalytic histidines", "Lind M; Ferro A", "Example Journal of Chemical Theory", "2025", "", False, 20, ["Molecular dynamics"]),
            ("Product inhibition in the breakdown of PET films", "Okafor T; Sato K", "Example Polymer Science", "2025", "co1", False, 26, ["PET hydrolases", "Enzyme kinetics"]),
            ("How the QM region changes the barrier of an ester hydrolysis", "Ferro A; Rivera S", "Example Journal of Chemical Theory", "2023", "", False, 33, ["QM/MM"]),
            ("Force-field parameters for aromatic polyesters", "Brandt U; Lind M", "Example Macromolecular Modelling", "2024", "", False, 41, ["Molecular dynamics", "Polymer models"]),
            ("Amorphous and crystalline PET surfaces in atomistic models", "Moreau J; Costa L", "Example Macromolecular Modelling", "2026", "co1", False, 7, ["Polymer models", "PET hydrolases"]),
            ("A thermostable lipase by consensus design", "Haddad N; Sato K", "Example Protein Engineering", "2022", "", False, 60, ["Protein engineering", "Lipases"]),
            ("Reading free-energy profiles: a reviewer's checklist", "Lind M", "Example Reviews in Catalysis", "2025", "", False, 15, ["QM/MM", "Molecular dynamics"]),
            ("Plate-reader assays for insoluble substrates", "Moreau J; Okafor T", "Example Methods in Enzymology", "2023", "", False, 48, []),
        ], 3)]],
        "topics": [{"id": f"tp{i}", "name": n, "added": ms(-60 + i), "updated": ms(-60 + i)} for i, n in enumerate(["QM/MM", "PET hydrolases", "Enzyme kinetics", "Molecular dynamics", "Protein engineering", "Polymer models", "Lipases"])]}
    S["protocols.v1"] = {"lastProj": "Esterase kinetics", "protocols": [
        {"id": "pr1", "title": "Esterase activity with a 4-nitrophenyl ester (plate reader)", "cat": "assay", "proj": "Esterase kinetics", "v": 2, "star": True, "yield": "1 plate", "tags": ["#kinetics"],
         "desc": "Initial rates at 30 °C, pH 8.0.", "source": "", "history": [], "created": ms(-30), "updated": ms(-8),
         "reagents": [{"id": "r1", "name": "Assay buffer, 50 mM Tris pH 8.0", "amt": 20, "unit": "mL", "note": ""}, {"id": "r2", "name": "4-Nitrophenyl butyrate, 100 mM in DMSO", "amt": 200, "unit": "µL", "note": ""}, {"id": "r3", "name": "Enzyme, 1 µM", "amt": 500, "unit": "µL", "note": ""}],
         "steps": [{"id": "s1", "text": "Prepare 8 substrate concentrations with 5 % DMSO in every well", "dur": 0, "warn": False},
                   {"id": "s2", "text": "Pre-incubate the plate at 30 °C", "dur": 300, "warn": False},
                   {"id": "s3", "text": "Start the reactions with enzyme (multichannel)", "dur": 0, "warn": False},
                   {"id": "s4", "text": "Read A405 every 30 s", "dur": 600, "warn": False},
                   {"id": "s5", "text": "Subtract blanks and fit in Assays", "dur": 0, "warn": False}]},
        {"id": "pr2", "title": "Ni-NTA purification of His-tagged esterase", "cat": "protein", "proj": "Esterase kinetics", "v": 1, "star": False, "yield": "1 mL resin", "tags": ["#IMAC"],
         "desc": "", "source": "", "history": [], "created": ms(-40), "updated": ms(-40),
         "reagents": [{"id": "r4", "name": "Ni-NTA resin (50 % slurry)", "amt": 2, "unit": "mL", "note": ""}, {"id": "r5", "name": "Elution buffer, 300 mM imidazole", "amt": 5, "unit": "mL", "note": ""}],
         "steps": [{"id": "s6", "text": "Equilibrate the resin with 5 column volumes of binding buffer", "dur": 0, "warn": False},
                   {"id": "s7", "text": "Bind the clarified lysate at 4 °C", "dur": 3600, "warn": False},
                   {"id": "s8", "text": "Wash with 10 column volumes, 40 mM imidazole", "dur": 0, "warn": False},
                   {"id": "s9", "text": "Elute in 1 mL fractions", "dur": 0, "warn": False}]}],
        "runs": [
        {"id": "ru1", "pid": "pr2", "title": "Ni-NTA purification of His-tagged esterase", "v": 1, "proj": "Esterase kinetics", "started": NOW - 50 * 60000, "ended": None, "scale": 2, "yield": "1 mL resin",
         "reagents": [], "steps": [{"id": "s6", "text": "Equilibrate the resin", "dur": 0}, {"id": "s7", "text": "Bind the clarified lysate at 4 °C", "dur": 3600}, {"id": "s8", "text": "Wash", "dur": 0}, {"id": "s9", "text": "Elute", "dur": 0}],
         "done": {"s6": NOW - 40 * 60000}, "got": {}, "notes": "", "outcome": "",
         "timers": [{"id": "t1", "sid": "s7", "label": "2. Bind the clarified lysate at 4 °C", "dur": 3600, "state": "run", "end": NOW + 26 * 60000, "left": 3600}]},
        {"id": "ru2", "pid": "pr1", "title": "Esterase activity with a 4-nitrophenyl ester (plate reader)", "v": 2, "proj": "Esterase kinetics", "started": ms(-2, 10), "ended": ms(-2, 12), "scale": 1,
         "reagents": [], "steps": [], "done": {}, "got": {}, "notes": "Wild type and S131A; S131A inactive.", "outcome": "ok", "timers": []}]}
    st = lambda i, t, prog, h, cmd: {"id": i, "text": t, "prog": prog, "time": h, "cmd": cmd}
    md_stages = [
        st("s1", "Build and solvate the system, add ions and check the protonation", "AmberTools", 1, "tleap -f leap.in"),
        st("s2", "Minimise, heat and equilibrate with restraints", "GROMACS", 6, "gmx grompp -f eq.mdp -c {system}.gro -o eq.tpr\ngmx mdrun -deffnm eq"),
        st("s3", "Production, 3 replicas of 500 ns", "GROMACS", 48, "gmx mdrun -deffnm md_{system} -nsteps 250000000"),
        st("s4", "RMSD, contacts and clustering", "MDAnalysis", 2, "python analyse.py {system}")]
    qm_stages = [
        st("t1", "Cut the QM region around the catalytic triad and check its charge", "", 1, ""),
        st("t2", "Equilibrate the QM/MM system", "CP2K", 12, "cp2k.psmp -i equil.inp -o equil.out"),
        st("t3", "Umbrella windows along the reaction coordinate", "CP2K", 48, "cp2k.psmp -i window.inp -o window.out"),
        st("t4", "WHAM and the free-energy profile", "Python", 1, "python wham.py windows/")]
    S["pipelines.v1"] = {"lastProj": "Cutinase QM/MM", "pipelines": [
        {"id": "pl1", "title": "Enzyme-substrate MD, three replicas", "kind": "md", "proj": "Lipase MD", "v": 2, "star": True,
         "desc": "The standard run before any QM/MM work: a solvated complex, three replicas, and the analyses we always do.",
         "env": "module load gromacs/2024", "inputs": "{system}.pdb, the ligand parameters, em.mdp and eq.mdp",
         "tags": ["#MD"], "source": "", "history": [], "created": ms(-60), "updated": ms(-9), "stages": md_stages},
        {"id": "pl2", "title": "QM/MM free energy of the acylation step", "kind": "qmmm", "proj": "Cutinase QM/MM", "v": 1, "star": False,
         "desc": "Umbrella sampling along the attack of the serine, from an equilibrated classical snapshot.",
         "env": "module load cp2k/2024.1", "inputs": "An equilibrated frame, the QM region, the CP2K templates",
         "tags": ["#QMMM"], "source": "", "history": [], "created": ms(-25), "updated": ms(-6), "stages": qm_stages}],
        "runs": [
        {"id": "pz1", "pid": "pl2", "title": "QM/MM free energy of the acylation step", "name": "Cutinase, acylation", "v": 1, "proj": "Cutinase QM/MM",
         "dir": "/scratch/cutinase/acyl", "env": "module load cp2k/2024.1", "inputs": "", "vars": {}, "stages": qm_stages, "notes": "",
         "st": {"t1": {"s": "done", "at": ms(-5)}, "t2": {"s": "done", "at": ms(-4)}, "t3": {"s": "queue", "at": ms(-2), "job": "j1", "note": "Window 12 first, the rest when it looks right."}},
         "outcome": "", "started": ms(-5), "ended": None, "updated": ms(-2)},
        {"id": "pz2", "pid": "pl1", "title": "Enzyme-substrate MD, three replicas", "name": "Lipase B in octane", "v": 2, "proj": "Lipase MD",
         "dir": "/scratch/lipase/octane", "env": "module load gromacs/2024", "inputs": "", "vars": {}, "stages": md_stages, "notes": "",
         "st": {"s1": {"s": "done", "at": ms(-3)}, "s2": {"s": "done", "at": ms(-3)}, "s3": {"s": "queue", "at": ms(-2), "job": "j2"}},
         "outcome": "", "started": ms(-3), "ended": None, "updated": ms(-2)},
        {"id": "pz3", "pid": "pl1", "title": "Enzyme-substrate MD, three replicas", "name": "Laccase apo", "v": 1, "proj": "Laccase",
         "dir": "/scratch/laccase/apo", "env": "module load gromacs/2024", "inputs": "", "vars": {}, "stages": md_stages,
         "notes": "Three replicas of 1 µs. The lid stays closed in all three.",
         "st": {k: {"s": "done", "at": ms(-7)} for k in ("s1", "s2", "s3", "s4")},
         "outcome": "ok", "started": ms(-20), "ended": ms(-1), "updated": ms(-1)}]}
    S["inventory.v1"] = {"boxes": [{"id": "b1", "name": "Plasmids A", "rows": 9, "cols": 9, "temp": "−20 °C", "loc": "Freezer 2, shelf 3", "added": ms(-100)}], "items": [
        {"id": "v1", "name": "Imidazole", "kind": "chem", "cas": "288-32-4", "formula": "C3H4N2", "sup": "Example Chemicals", "cat": "I0125", "lot": "BCC1234", "qty": 80, "unit": "g", "min": 100,
         "temp": "RT", "loc": "Cabinet 4", "box": "", "pos": "", "exp": d(170), "haz": ["GHS05", "GHS06", "GHS08"], "log": [], "added": ms(-200), "updated": ms(-2)},
        {"id": "v2", "name": "4-Nitrophenyl butyrate", "kind": "chem", "cas": "2635-84-9", "formula": "C10H11NO4", "qty": 0.4, "unit": "g", "min": 1, "temp": "−20 °C", "loc": "Freezer 1", "box": "", "pos": "",
         "exp": d(9), "haz": ["GHS07"], "log": [], "added": ms(-300), "updated": ms(-3)},
        {"id": "v3", "name": "Ni-NTA resin", "kind": "consumable", "qty": 18, "unit": "mL", "min": 5, "temp": "4 °C", "loc": "Cold room, rack B", "box": "", "pos": "", "exp": d(-4), "haz": [], "log": [], "added": ms(-400), "updated": ms(-20)},
        {"id": "v4", "name": "pET-28a esterase WT", "kind": "plasmid", "feat": "KanR, T7, His6", "qty": 40, "unit": "µL", "conc": "120 ng/µL", "temp": "−20 °C", "loc": "Freezer 2, shelf 3", "box": "b1", "pos": "A1", "haz": [], "log": [], "added": ms(-90), "updated": ms(-90)},
        {"id": "v5", "name": "pET-28a esterase S131A", "kind": "plasmid", "feat": "KanR, T7, His6", "qty": 35, "unit": "µL", "conc": "95 ng/µL", "temp": "−20 °C", "loc": "Freezer 2, shelf 3", "box": "b1", "pos": "A2", "haz": [], "log": [], "added": ms(-60), "updated": ms(-60)},
        {"id": "v6", "name": "E. coli BL21(DE3) glycerol stock", "kind": "strain", "qty": 3, "unit": "vials", "min": 1, "temp": "−80 °C", "loc": "Freezer 3", "box": "", "pos": "", "haz": [], "log": [], "added": ms(-300), "updated": ms(-300)}]}
    rows = [[0.025, 9.8, 10.6, 9.1], [0.05, 17.2, 18.4, 16.7], [0.1, 29.1, 27.6, 30.3], [0.2, 43.5, 45.2, 41.8], [0.4, 58.6, 60.1, 57.0], [0.8, 70.3, 71.9, 68.5], [1.6, 77.4, 79.6, 76.1], [3.2, 82.6, 84.0, 81.1]]
    S["assays.v1"] = {"assays": [
        {"id": "as1", "title": "Esterase WT, 4-nitrophenyl butyrate, 30 °C", "model": "mm", "proj": "Esterase kinetics", "created": ms(-2), "updated": ms(-2), "xu": "mM", "yu": "µM/min", "reps": 3,
         "rows": [[str(v) for v in r] for r in rows], "off": [], "weight": "none", "fix": {}, "enz": "0.05", "enzu": "µM", "unknowns": [], "notes": "pH 8.0, 5 % DMSO",
         "fit": {"p": [87.73, 0.2015], "se": [0.622, 0.00524], "t": 2.074, "df": 22, "n": 24, "r2": 0.9979, "sy": 1.24, "free": [True, True], "warn": []}}]}
    # Structure watcher: two searches and three real PDB entries (titles, dates, resolutions and citations
    # as listed on rcsb.org for 7SH6, 6THT and 6EQE)
    S["structwatch.v1"] = {"lookback": 90, "auto": True, "lastRun": NOW - 2 * 3600000, "searches": [
        {"id": "ws1", "name": "PETases", "terms": "3.1.1.101, PETase, PET hydrolase", "pdb": True, "uniprot": True, "swissprot": False, "seq": "", "ident": 30, "computed": False,
         "last": {"pdb": NOW - 2 * 3600000, "uniprot": NOW - 2 * 3600000}, "err": {}, "total": {"pdb": 2, "uniprot": 0}, "got": {"pdb": 2, "uniprot": 0}},
        {"id": "ws2", "name": "Cutinases", "terms": "3.1.1.74, cutinase", "pdb": True, "uniprot": False, "swissprot": False, "seq": "", "ident": 30, "computed": False,
         "last": {"pdb": NOW - 2 * 3600000}, "err": {}, "total": {"pdb": 1}, "got": {"pdb": 1}}], "hits": [
        {"db": "pdb", "id": "7SH6", "key": "pdb:7SH6", "title": "Crystal structure of a PET hydrolase mutant from Ideonella Sakaiensis",
         "mol": "Poly(ethylene terephthalate) hydrolase", "org": "Pseudideonella sakaiensis", "date": "2022-04-06", "method": "X-RAY DIFFRACTION", "res": 1.44,
         "ec": ["3.1.1.101"], "uniprot": ["A0A0K8P6T7"], "searches": ["ws1"], "found": NOW - 2 * 3600000, "seen": False, "base": False,
         "cite": {"title": "Machine learning-aided engineering of hydrolases for PET depolymerization", "journal": "Nature", "year": 2022, "doi": "10.1038/s41586-022-04599-z",
                  "authors": ["Lu, H.", "Diaz, D.J.", "Czarnecki, N.J.", "Zhu, C."]}},
        {"db": "pdb", "id": "6THT", "key": "pdb:6THT", "title": "High resolution crystal structure of a Leaf-branch compost cutinase quintuple variant",
         "mol": "LCC", "org": "uncultured bacterium", "date": "2020-04-15", "method": "X-RAY DIFFRACTION", "res": 1.14,
         "ec": ["3.1.1.74"], "uniprot": ["G9BY57"], "searches": ["ws2"], "found": NOW - 2 * 3600000, "seen": False, "base": False,
         "cite": {"title": "An engineered PET depolymerase to break down and recycle plastic bottles", "journal": "Nature", "year": 2020, "doi": "10.1038/s41586-020-2149-4",
                  "authors": ["Tournier, V.", "Topham, C.M.", "Gilles, A.", "David, B."]}},
        {"db": "pdb", "id": "6EQE", "key": "pdb:6EQE", "title": "High resolution crystal structure of a polyethylene terephthalate degrading hydrolase from Ideonella sakaiensis",
         "mol": "Poly(ethylene terephthalate) hydrolase", "org": "Pseudideonella sakaiensis", "date": "2018-04-25", "method": "X-RAY DIFFRACTION", "res": 0.92,
         "ec": ["3.1.1.101"], "uniprot": ["A0A0K8P6T7"], "searches": ["ws1"], "found": NOW - 9 * DAY, "seen": True, "base": False,
         "cite": {"title": "Characterization and engineering of a plastic-degrading aromatic polyesterase", "journal": "Proc Natl Acad Sci U S A", "year": 2018, "doi": "10.1073/pnas.1718804115",
                  "authors": ["Austin, H.P.", "Allen, M.D.", "Donohoe, B.S.", "Rorrer, N.A."]}}]}
    S["structwatch.visit"] = {"prev": NOW - DAY, "cur": NOW - DAY}

    # Benchmarks (invented numbers)
    def run(i, sys_, atoms, soft, ver, cluster, part, nodes, cores, gpus, ranks, omp, perf, days, flags="", notes=""):
        return {"id": f"bn{i}", "sys": sys_, "atoms": atoms, "dt": 2, "soft": soft, "ver": ver, "cluster": cluster, "part": part, "nodes": nodes, "cores": cores,
                "gpus": gpus, "ranks": ranks, "omp": omp, "perf": perf, "date": d(-days), "flags": flags, "notes": notes, "added": ms(-days), "updated": ms(-days)}
    lip = "Lipase B in octane, 182k atoms"
    mhe = "Laccase apo, 95k atoms"
    S["benchlog.v1"] = {"targets": {lip: 500}, "runs": [
        run(1, lip, 182400, "GROMACS", "2024.3", "Boreal", "normal-x86", 16, 2048, 0, 512, 4, 176, 70, "-npme 64 -dlb yes", "PME tuning moved most load to real space; scaling flattens past 8 nodes."),
        run(2, lip, 182400, "GROMACS", "2024.3", "Boreal", "normal-x86", 8, 1024, 0, 512, 2, 141, 70, "-npme 32"),
        run(3, lip, 182400, "GROMACS", "2024.3", "Boreal", "normal-x86", 4, 512, 0, 256, 2, 82, 71),
        run(4, lip, 182400, "GROMACS", "2024.3", "Boreal", "normal-a100", 1, 32, 4, 4, 8, 214, 69, "-nb gpu -pme gpu -update gpu", "One node with 4 GPUs beats 16 CPU nodes."),
        run(5, mhe, 95210, "AMBER", "24", "Boreal", "normal-a100", 1, 8, 1, 1, 8, 290, 40, "pmemd.cuda", "Used for the 1 µs apo run."),
        run(6, mhe, 95210, "GROMACS", "2024.3", "Boreal", "normal-a100", 1, 32, 4, 4, 8, 405, 38, "-nb gpu -pme gpu -bonded gpu")]}

    # Literature radar (invented recent papers)
    def work(i, topic, title, authors, venue, days, cites, abs_, seen=False, preprint=False):
        return {"id": f"W90000{i}", "topic": topic, "title": title, "doi": "", "date": d(-days), "venue": venue, "preprint": preprint,
                "type": "preprint" if preprint else "article", "oa": True, "lang": "en", "authors": authors, "cites": cites, "abs": abs_,
                "found": NOW - days * DAY // 2, "seen": seen}
    S["litradar.v1"] = {"days": 45, "lastRun": NOW - 5 * 3600000, "topics": [
        {"id": "t1", "q": "PETase OR MHETase", "checked": NOW - 5 * 3600000, "total": 4, "got": 4},
        {"id": "t2", "q": "QM/MM serine hydrolase", "checked": NOW - 5 * 3600000, "total": 3, "got": 3},
        {"id": "t3", "q": "Wakana Kato", "author": ["A9000000002"], "inst": "Example Institute of Theoretical Chemistry", "checked": NOW - 5 * 3600000, "total": 3, "got": 3}], "works": [
        work(1, "t2", "Path collective variables for QM/MM free-energy calculations of serine hydrolases", "Rossi E, Santos M, Kato W", "Example Journal of Chemical Theory", 3, 0,
             "Choosing collective variables that describe bond breaking and forming is the main bottleneck of QM/MM free-energy simulations. We build path collective variables from a string of reactant, intermediate and product structures and use them as a single progress coordinate for QM/MM metadynamics of the acylation step of three serine hydrolases."),
        work(2, "t1", "Ancestral sequence reconstruction yields thermostable PETase variants active above 70 °C", "Lindqvist A, Mensah K, Duarte P", "Example Protein Engineering Letters", 6, 1,
             "We reconstructed ancestors of bacterial PET hydrolases and characterised twelve of them. Two ancestors keep activity on amorphous PET films above 70 °C, and a single back-mutation restores substrate binding lost in the reconstruction."),
        work(3, "t1", "Product inhibition of MHETase by terephthalate in two-enzyme PET depolymerisation", "Okafor T, Brennan L", "Example Biocatalysis Reports", 11, 0,
             "In coupled PETase and MHETase reactions the release of terephthalate slows MHET turnover. Kinetic modelling of both enzymes explains the plateau seen at high conversions."),
        work(4, "t1", "Surface charge engineering improves PETase binding to PET nanoparticles", "Ferreira R, Novak J, Ito S", "ExampleRxiv", 15, 0,
             "Coarse-grained simulations and binding assays on PET nanoparticles show that positive surface patches near the active site raise binding without loss of turnover.", preprint=True),
        work(5, "t2", "Benchmarking semi-empirical QM methods for acyl-enzyme formation", "Haddad N, Petrov I", "Example Journal of Chemical Theory", 20, 2,
             "We compare DFTB3, GFN2-xTB and AM1 against DFT reference barriers for acylation in twelve serine hydrolase active sites.", seen=True),
        work(6, "t1", "A plate-reader assay for PET hydrolysis products with a fluorescent reporter", "Mendes C, Walsh D", "Example Methods in Enzymology", 24, 1,
             "A coupled fluorescent assay detects terephthalate and MHET in 96-well format and agrees with HPLC within 8 %.", seen=True),
        work(7, "t2", "Electrostatic preorganisation in the oxyanion hole of cutinases", "Kato W, Rossi E", "Example Journal of Physical Chemistry", 30, 3,
             "QM/MM calculations show that the oxyanion hole lowers the acylation barrier mainly through preorganised electric fields.", seen=True),
        work(1, "t3", "Path collective variables for QM/MM free-energy calculations of serine hydrolases", "Rossi E, Santos M, Kato W", "Example Journal of Chemical Theory", 3, 0,
             "Choosing collective variables that describe bond breaking and forming is the main bottleneck of QM/MM free-energy simulations. We build path collective variables from a string of reactant, intermediate and product structures and use them as a single progress coordinate."),
        work(8, "t3", "Electric-field maps of catalytic pockets from polarisable embedding", "Kato W, Arai N, Lund P", "Example Journal of Physical Chemistry", 8, 0,
             "Maps of the electric field in twenty enzyme pockets show which residues do the work, and how much of it survives a change of force field."),
        work(9, "t3", "How far does the environment reach? Convergence of fields with the size of the QM region", "Arai N, Kato W", "Example Letters in Theoretical Chemistry", 120, 6,
             "The field at the scissile bond converges only when residues up to 12 Å away are polarisable.", seen=True)]}

    # Citation dashboard for the demo author (invented)
    years = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]
    cites = [4, 11, 19, 28, 41, 57, 74, 63]
    pubs = [1, 1, 2, 1, 2, 2, 3, 2]
    S["citedash.v1"] = {"lastRun": NOW - 2 * DAY, "author": {"id": "A9000000001", "name": "Sam Rivera", "inst": "Example University",
        "works": 14, "cites": sum(cites), "h": 8, "i10": 6, "byYear": [{"year": y, "cites": c, "works": w} for y, c, w in zip(years, cites, pubs)]},
        "works": [
        {"id": "W8000001", "title": "Acylation barriers of a PET hydrolase from QM/MM umbrella sampling", "doi": "", "year": 2021, "venue": "Example Journal of Catalysis", "cites": 61, "prev": 58},
        {"id": "W8000002", "title": "Molecular dynamics of polyester binding to cutinase-like enzymes", "doi": "", "year": 2019, "venue": "Example Journal of Chemical Information", "cites": 48, "prev": 48},
        {"id": "W8000003", "title": "Water channels and product release in a laccase", "doi": "", "year": 2022, "venue": "Example Journal of Physical Chemistry", "cites": 37, "prev": 35},
        {"id": "W8000004", "title": "Example study of serine hydrolase acylation by QM/MM free-energy simulations", "doi": "", "year": 2025, "venue": "Example Journal of Catalysis", "cites": 22, "prev": 19},
        {"id": "W8000005", "title": "Graphene oxide models for enzyme immobilisation", "doi": "", "year": 2023, "venue": "Example Nanoscale Letters", "cites": 19, "prev": 19},
        {"id": "W8000006", "title": "A practical guide to Michaelis-Menten fitting with replicate data", "doi": "", "year": 2024, "venue": "Example Methods in Enzymology", "cites": 12, "prev": 11}],
        "snaps": [{"date": d(-30), "cites": 280, "works": 13, "h": 8}, {"date": d(-2), "cites": sum(cites), "works": 14, "h": 8}]}

    S.update(scheme())
    return S


def scheme():
    """A mechanism scheme for the scheme editor: serine attack on a peptide carbonyl, giving the tetrahedral intermediate."""
    atoms, bonds = [], []
    def at(i, x, y, label="", charge="", lp=0):
        atoms.append({"id": i, "x": x, "y": y, "label": label, "charge": charge, "lp": lp, "rad": False}); return i
    def bd(i, a, b, order=1, style="plain"):
        bonds.append({"id": i, "a": a, "b": b, "order": order, "style": style}); return i
    # reactants
    at("a1", 40, 230); at("a2", 75, 210); at("o1", 110, 230, "O", "", 2); at("h1", 110, 268, "H")
    at("n1", 110, 318, "N", "", 1)
    at("c1", 175, 210); at("o2", 175, 168, "O", "", 2); at("r1", 212, 190, "R"); at("n2", 212, 232, "NHR'")
    bd("b1", "a1", "a2"); bd("b2", "a2", "o1"); bd("b3", "o1", "h1"); bd("b4", "c1", "o2", 2); bd("b5", "c1", "r1"); bd("b6", "c1", "n2")
    # product: tetrahedral intermediate
    at("a3", 330, 230); at("a4", 365, 210); at("o3", 400, 230, "O"); at("c2", 440, 210); at("o4", 440, 168, "O", "-", 3)
    at("r2", 477, 190, "R"); at("n3", 477, 232, "NHR'"); at("n4", 400, 318, "NH", "+")
    bd("b7", "a3", "a4"); bd("b8", "a4", "o3"); bd("b9", "o3", "c2"); bd("b10", "c2", "o4"); bd("b11", "c2", "r2"); bd("b12", "c2", "n3")
    arrows = [
        {"id": "e1", "from": {"t": "lp", "id": "o1", "i": 0}, "to": {"t": "atom", "id": "c1"}, "bend": -22, "head": "full", "color": "#C62828"},
        {"id": "e2", "from": {"t": "bond", "id": "b4"}, "to": {"t": "atom", "id": "o2"}, "bend": 16, "head": "full", "color": "#C62828"},
        {"id": "e3", "from": {"t": "lp", "id": "n1", "i": 0}, "to": {"t": "atom", "id": "h1"}, "bend": 16, "head": "full", "color": "#C62828"},
        {"id": "e4", "from": {"t": "bond", "id": "b3"}, "to": {"t": "atom", "id": "o1"}, "bend": -16, "head": "full", "color": "#C62828"}]
    rxns = [{"id": "x1", "x1": 250, "y1": 215, "x2": 305, "y2": 215, "type": "forward", "above": "k_1", "below": ""}]
    texts = [{"id": "t1", "x": 60, "y": 262, "text": "Ser_{195}", "size": 14}, {"id": "t2", "x": 110, "y": 350, "text": "His_{57}", "size": 14},
             {"id": "t3", "x": 350, "y": 262, "text": "Ser_{195}", "size": 14}, {"id": "t4", "x": 400, "y": 350, "text": "His_{57}", "size": 14},
             {"id": "t5", "x": 420, "y": 390, "text": "Tetrahedral intermediate", "size": 15}]
    sid = "sc1"
    return {"mech.index": {sid: {"name": "Serine attack on a peptide", "updated": NOW - DAY}},
            "mech.scheme_" + sid: {"atoms": atoms, "bonds": bonds, "arrows": arrows, "rxns": rxns, "texts": texts, "brackets": []},
            "mech.last": sid}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="out/seed.json")
    ap.add_argument("--off", default="", help="apps that are switched off, separated by commas (default: none)")
    a = ap.parse_args()
    S = build([x for x in a.off.split(",") if x])
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump({k: (v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)) for k, v in S.items()}, f, ensure_ascii=False)
    print(f"wrote {len(S)} keys to {a.out}")


if __name__ == "__main__":
    main()
