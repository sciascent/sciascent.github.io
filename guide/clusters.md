---
layout: default
kind: guide
title: Cluster scripts
description: The two Python scripts that keep the workbench of SciAscent up to date from a cluster, with all their options.
scripts: [guide.js]
permalink: /guide/clusters/
---
<main id="content" class="wrap" markdown="0">
<header class="guide-head">
<h1 class="vh">SciAscent cluster scripts</h1>
<h2 aria-hidden="true">Cluster scripts</h2>
<p>All the details of the two scripts, for those who use them. The short version is in <a href="{{ '/guide/#clusters' | relative_url }}">the guide</a>.</p>
</header>
<div class="guide">
<aside class="toc-wrap" aria-label="Contents"><ol class="toc" id="toc" role="list">
<li><a href="#hpc-script">Jobs and hours</a></li>
<li><a href="#benchmark-script">Benchmarks</a></li>
<li><a href="#hpc-folder">Your own tables</a></li>
</ol></aside>
<article class="prose" markdown="1">

<h2 id="hpc-script">Jobs and hours</h2>

<p><a href="{{ '/sciascent_hpc.py' | relative_url }}" download>sciascent_hpc.py</a> fills the HPC tracker from any cluster that uses Slurm. It asks Slurm for your jobs, reads how far the simulations are, looks up the hours used of your allocations (the HPC projects of the app), and writes both as tables in the HPC folder of your <b>SciAscent_Data</b> repository, where the app finds them. It is not part of the app: a single Python file that you copy to the cluster, for those who want it. It works on the login node for a few seconds each time and never starts a job, so it takes nothing from your allocation.</p>


<p><b>What you need.</b> The app connected to GitHub (<a href="{{ '/guide/#github' | relative_url }}">how to connect</a>), Python 3.6 and git 2.3 or later on the cluster, and a GitHub key that may write to SciAscent_Data. The script never makes a key; you give it one of these:</p>

- **A token.** On GitHub open Settings, Developer settings, Personal access tokens, Fine-grained tokens. Choose *Only select repositories* with SciAscent_Data, and under permissions give *Contents* the access *Read and write*.
- **An SSH key** without a passphrase that GitHub knows, in your account or as a deploy key of the repository with *Allow write access*.

<p><b>1. Copy it to the cluster.</b> Download it here and copy it with <code>scp</code>, or, if the login node reaches the internet:</p>

```bash
curl -O {{ site.url }}/sciascent_hpc.py
```

<p><b>2. Set it up</b> once, on a login node, with your GitHub login in place of YOUR_LOGIN:</p>

```bash
python3 sciascent_hpc.py setup --repo YOUR_LOGIN
```

<p>It asks for the key (a token stays hidden while you paste it; <code>--key FILE</code> reads it from a file instead), sends the first tables and says how it will keep going:</p>

```text
1. Slurm
  mycluster in the last 14 days: 42 jobs, 6 running, 3 queued
  3 allocations, from the command billing

2. GitHub
  Reached YOUR_LOGIN/SciAscent_Data
  42 jobs, 6 running, 3 queued, 3 allocations, sent

3. Keeping it up to date
  Cron works. It updates every 30 minutes, also while you are logged out.
  It also catches up when you log in (a few lines in ~/.bashrc).
```

<p>If the cluster lets you use cron, it updates every 30 minutes, also while you are logged out. Many clusters do not, and then it updates each time you log in, from a few lines it adds to <code>.bashrc</code> (or the file of zsh or tcsh). Some centres have rules about cron on login nodes, so check yours.</p>

<p><b>3. Connect the hours to your projects</b> in the app: each allocation is an HPC project there, and its jobs come along when you connect it. If one serves several projects, rules on the name, the folder or the account of a job put it in the right one. The first rule that matches counts, and new rules replace the earlier ones, so give them all together:</p>

```bash
python3 ~/.sciascent/sciascent_hpc.py setup --map "lyso|hewl=Lysozyme folding" --map "^mem_=Membranes"
```

<p><b>Everyday use.</b> There is nothing to do. These are the commands for when you want to look or change something, all after <code>python3 ~/.sciascent/sciascent_hpc.py</code>:</p>

<div class="table-scroll" markdown="1">

| Command | What it does |
|---|---|
| `status` | when it last worked, and what went wrong if it did not |
| `update` | updates now |
| `update --dry-run` | shows the tables and sends nothing |
| `setup --every 60` | how often, in minutes, where cron works |
| `setup --cluster NAME` | what the cluster is called in the tracker, if not the name Slurm has |
| `setup --billing "COMMAND"` | the command that lists the hours of your accounts |
| `setup --map "REGEX=PROJECT"` | the project of the jobs whose name, folder or account matches |
| `setup --alloc "ACCOUNT=NAME"` | what the HPC project of an account is called; the same name adds accounts together |
| `setup --key FILE` | another key, for example when a token expires |
| `remove` | takes it all away: the key, the cron line and the lines in `.bashrc` |

</div>

<p><b>A new version</b> of the script is set up like the first time: copy it to the cluster and run <code>python3 sciascent_hpc.py setup</code>. It keeps your key and your rules.</p>

<p><code>--help</code> lists every option, such as looking further back, leaving jobs out or setting the software by hand.</p>

<p><b>Progress.</b> It reads software, type and progress from the output files of GROMACS, CP2K and AMBER, and recognises Gaussian and ORCA. A GROMACS run that was extended does not write its new length to <code>md.log</code>, so change the target in the app. Arrays of up to 20 tasks are listed task by task, larger ones become one row that counts them. When it cannot tell which job a file belongs to, it leaves the progress empty. On clusters that keep no record of finished jobs it follows the queue, and a job that disappears between two looks is shown as done, with a note.</p>

<p><b>HPC projects.</b> The hours come from the command <code>billing</code> where a cluster has one, or else from the limits set in Slurm. For any other command that prints a table with the account, the hours used and the limit (or the hours left), name it, for example <code>--billing "saldo -b"</code>. Each account becomes an HPC project with its name. One already in the tracker under that name is updated and keeps its dates and notes. Add the start and end dates in the app to see the projection.</p>

<p>With <code>--alloc</code> you choose the names. Accounts that get the same name are added together, which is what you want when one grant is split over several accounts, and an empty name leaves an account out. Give all the <code>--alloc</code> rules in one command, since new ones replace the earlier ones:</p>

```bash
python3 ~/.sciascent/sciascent_hpc.py setup --alloc "p1002c=My grant" --alloc "p1002g=My grant" --alloc "p1003=My other grant" --alloc "shared="
```

<p><b>A cluster that cannot reach GitHub, or without cron.</b> Run the same setup on another Linux machine that is always on and reaches the cluster by SSH without a password, and add <code>--ssh NAME</code>, the name you use with <code>ssh</code>. The script then asks the login node from there.</p>

<p><b>Privacy.</b> A pasted token is kept on the cluster in a file only you can read, in <code>~/.sciascent</code>. It opens the whole repository, backups included; a backup passphrase in the app (Settings, Privacy) keeps new backups private from anyone who gets hold of it. The tables hold the names, folders and accounts of your jobs, and the script refuses to send them to a repository that is public.</p>

<a id="bench-script"></a>
<h2 id="benchmark-script">Benchmarks</h2>

<p><a href="{{ '/sciascent_bench.py' | relative_url }}" download>sciascent_bench.py</a> reads the logs of your benchmarks on a cluster and sends them to Benchmarks in the app. You name a folder, it finds the output of <b>GROMACS, AMBER, NAMD, LAMMPS, CP2K, OpenMM, Gaussian and ORCA</b> below it, and takes from each the speed, the number of atoms, the timestep, the version, the nodes, cores, GPUs, ranks and threads, and the options that matter for speed. It is a single Python file as well, separate from the app and from the HPC script. It only reads, on the login node, and never starts a job.</p>


<p><b>1. Copy it to the cluster</b>, like the HPC script:</p>

```bash
curl -O {{ site.url }}/sciascent_bench.py
```

<p><b>2. Say where the logs are.</b> It shows what it found and asks before it sends anything:</p>

```bash
python3 sciascent_bench.py ~/benchmarks
```

```text
  lyso, 35,120 atoms
  +      412 ns/day  GROMACS 2024.3  1 node, 32 cores, 4 GPUs, 4x8  gpu  -nb gpu -pme gpu -npme 1  3 runs
  +      297 ns/day  GROMACS 2024.3  2 nodes, 256 cores, 128x2      cpu  -npme 32
  +      186 ns/day  GROMACS 2024.3  1 node, 128 cores, 64x2        cpu  -npme 16

  active site, 84 atoms
  +  1310 steps/day  ORCA 6.0.1      1 node, 64 cores               cpu  wB97X-D4 def2-TZVP

4 benchmarks in 6 runs
  Left out: 1 log, energy minimisation

Send them to YOUR_LOGIN/SciAscent_Data? [Y/n]
```

<p>If the HPC script is set up on the cluster, this one uses the same key and repository and there is nothing else to say. If not, it asks for your GitHub login and a key the first time; <a href="#hpc-script">which keys work</a> is said above.</p>

<p><b>3. Give the systems names.</b> They are called after their folders, and logs with the same number of atoms are the same system. A rule on the path gives a better name, now or later, and the same goes for the project:</p>

```bash
python3 sciascent_bench.py ~/benchmarks --system "lyso=Lysozyme in water, 35k atoms" --project "lyso=Lysozyme folding"
```

<p>You can also rename them in the app: new runs of that system follow the new name.</p>

<p><b>The number of atoms</b> comes from the output where it is written there. Where it is not, the script looks at the files beside it: the input, the topology or parameters, a restart, a structure or a trajectory (<code>tpr</code>, <code>gro</code>, <code>xtc</code> and <code>trr</code> of GROMACS; topologies, coordinates and NetCDF files of AMBER; <code>psf</code>, <code>pdb</code>, <code>cif</code>, <code>xyz</code> and <code>dcd</code>; LAMMPS data files; CP2K inputs and restarts; OpenMM XML), and says for which runs it did. If nothing there tells it, it asks for <code>--atoms</code>:</p>

```bash
python3 sciascent_bench.py ~/benchmarks --atoms "lyso=35120"
```

<p>Benchmarks sent with version 1.0 of the script get their atoms, where they were missing, when you run this one over the same folders.</p>

<div class="table-scroll" markdown="1">

| Option | What it does |
|---|---|
| no folder | reads the folders of last time again and sends what is new |
| `--dry-run` | shows the table and sends nothing |
| `--list` | shows what was sent from this cluster |
| `--name REGEX`, `--skip REGEX` | only the logs whose path matches, or not those |
| `--atoms "REGEX=N"` | how many atoms the systems have whose path or name matches (35120 or 35k) |
| `--shortest MINUTES` | leaves out runs measured over less than this |
| `--each` | every run by itself, instead of the mean of the runs with the same setup |
| `--partition NAME`, `--notes TEXT` | said about these runs |
| `--forget REGEX` | takes benchmarks out of the table (those in the app stay until you delete them there) |
| `--out FILE` | writes the table to a file, for a cluster that cannot reach GitHub; add it to the HPC folder yourself |

</div>

<p><b>What it makes of a log.</b> Runs with the same setup become one benchmark with their mean, and the note says how many there were and how far apart. A run measured over less than a minute gets a note too, because its speed says little. The partition comes from Slurm, from the job that was running in that folder at the time; where Slurm no longer knows it, run the script again on that folder with <code>--partition NAME</code>, or hold the line in the app and choose <i>Add the partition</i>, because benchmarks are compared by partition. For CP2K dynamics, which gives no ns/day, the speed comes from the time of a step without the first one. Gaussian, ORCA and CP2K without dynamics have no timestep, so theirs is in steps per day: how many energies, or steps of an optimisation, fit in a day. Logs without a speed at the end (still running, stopped or a minimisation) are left out, and it says how many.</p>

<p><b>A table of your own</b> works as well: <code>python3 sciascent_bench.py my_benchmarks.csv</code>, with the columns <code>system</code> and <code>ns_per_day</code> (or <code>steps_per_day</code>) and any of <code>atoms</code>, <code>qm_atoms</code>, <code>timestep_fs</code>, <code>software</code>, <code>version</code>, <code>partition</code>, <code>nodes</code>, <code>cores</code>, <code>gpus</code>, <code>mpi_ranks</code>, <code>omp_threads</code>, <code>date</code>, <code>flags</code>, <code>project</code>, <code>path</code> and <code>notes</code>. A file with these columns also works without the script, put directly in the HPC folder with a name such as <code>mycluster-benchmarks.csv</code>.</p>

<h2 id="hpc-folder">Your own tables</h2>

<p>The SciAscent_Data repository has a folder called HPC. Put a table of jobs there and the tracker follows it: new calculations are added, and those it knows get their status, times and progress. The app looks every few minutes while it is open. One file for each cluster is enough, with the columns you have, in any order:</p>

```csv
name,job_id,status,project,nodes,cores,gpus,started,walltime_h,done,target,unit
Lysozyme 310 K replica 1,4821133,running,Lysozyme folding,1,128,4,2026-12-27T09:12:00Z,48,310,1000,ns
```

<p>The tracker's own CSV export, the plain output of <code>sacct -P</code> and JSON work too, and a table with the columns name, total and used updates the HPC projects, one with system and ns_per_day (or steps_per_day) the benchmarks. Two separate scripts can fill the folder for you: one for the <a href="#hpc-script">jobs and hours</a> of a Slurm cluster, one for <a href="#bench-script">benchmarks</a>. What you edit in the app is kept, what you deleted does not come back, and rows that cannot be read are listed in the Backup tab with their line. The README of the folder has the whole format.</p>

</article>
</div>
</main>
