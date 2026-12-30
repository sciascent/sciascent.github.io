# HPC

Put tables here and SciAscent updates its HPC tracker and its benchmarks from them: what it does not know is added, and what it knows gets the new values. The app looks every few minutes while it is open.

Write the tables yourself, export them from a spreadsheet, or let a program do it. There are two scripts for clusters on the page where you downloaded SciAscent: one keeps the jobs and hours of a Slurm cluster up to date, the other reads the logs of benchmarks. They are separate from the app.

## The files

Any `.csv`, `.tsv`, `.txt` or `.json` file directly in this folder is read (not in subfolders, and not files that start with `_`). Use one file for each cluster: rows without a `cluster` column belong to the cluster the file is named after, so `mycluster.csv` is about MyCluster.

### Tables

The first line names the columns, in any order, separated by commas, semicolons, tabs or `|`. Each row needs a `name` or a `job_id`; everything else is optional.

```csv
name,job_id,status,project,software,nodes,cores,gpus,started,walltime_h,done,target,unit
Lysozyme 300 K replica 2,4821133,running,Lysozyme folding,GROMACS,1,128,4,2026-12-27T09:12:00Z,48,310,1000,ns
```

| Column | Meaning |
|---|---|
| `name` | name of the calculation |
| `job_id` | number given by the scheduler. With the cluster, it says which calculation a row is about |
| `status` | `queued`, `running`, `done`, `failed`, `cancelled` or `analysed`. The states of Slurm (`PENDING`, `COMPLETED`, `TIMEOUT` and so on) work too |
| `project` | the project it belongs to, for a calculation that has one of its own |
| `hpc_project` | the HPC project whose hours it uses. Without a `project`, a calculation goes where its HPC project goes |
| `cluster`, `software`, `type` | text |
| `segment`, `nodes`, `cores`, `gpus` | numbers. `cores` is the total |
| `submitted`, `started`, `ended` | `2026-12-27T09:12:00Z`. Without the `Z` or an offset, the time zone of the phone is used |
| `walltime_h` | hours. `walltime` also takes `2-00:00:00` or `48:00:00` |
| `done`, `target`, `unit`, `rate_per_day` | progress: `310`, `1000`, `ns`, `120` |
| `path`, `notes` | text |

These are the columns of the tracker's own **Export jobs as CSV**, so an exported file works as it is. So does the plain output of `sacct`:

```bash
sacct -X -P -S now-7days -o JobID,JobName,State,Submit,Start,End,AllocNodes,AllocCPUS,AllocTRES,Timelimit,WorkDir > HPC/mycluster.txt
```

### JSON

A list of objects with the same names, or `{"cluster": "MyCluster", "jobs": [ ... ], "benchmarks": [ ... ]}`.

### HPC projects

A table with the columns `name`, `total` and `used` updates the HPC projects, the hours you were awarded on a cluster. `project`, `cluster`, `unit`, `start`, `end` and `notes` are optional; `project` is the project of yours they are for.

```csv
name,cluster,unit,total,used,start,end
Allocation 2026,MyCluster,GPU-h,20000,7450,2026-03-01,2027-02-28
```

### Benchmarks

A table with the columns `system` and `ns_per_day` (or `steps_per_day`) goes to Benchmarks. Everything else is optional, but without `atoms` the app cannot compare systems of different sizes, and without `nodes`, `cores` or `gpus` it cannot say what a nanosecond costs. Call the file `mycluster-benchmarks.csv`, for example.

```csv
system,atoms,qm_atoms,timestep_fs,software,version,cluster,partition,nodes,cores,gpus,mpi_ranks,omp_threads,ns_per_day,steps_per_day,date,flags,project,notes
"Lysozyme in water",35120,,2,GROMACS,2024.3,MyCluster,gpu,1,32,4,4,8,412,,2026-12-20,-nb gpu -pme gpu -npme 1,Lysozyme folding,
"Lysozyme active site, QM/MM",35120,84,,CP2K,2024.1,MyCluster,cpu,2,256,,64,4,,3100,2026-12-21,PBE DZVP,Lysozyme folding,
```

| Column | Meaning |
|---|---|
| `system` | what was simulated. Runs of the same system are compared with each other |
| `ns_per_day` | the performance of a simulation |
| `steps_per_day` | for calculations without a timestep (energies, optimisations): how many a day |
| `atoms` | how many atoms the system has. Runs of the same system, and systems of a similar size, are grouped by it |
| `qm_atoms` | how many of them are treated with quantum mechanics |
| `nodes`, `cores`, `gpus`, `mpi_ranks`, `omp_threads` | whole numbers. `cores` and `mpi_ranks` are totals |
| `timestep_fs` | in femtoseconds |
| `software`, `version`, `cluster`, `partition`, `flags`, `project`, `path`, `notes` | text |
| `date` | `2026-12-20` |
| `run_id` | says which benchmark a row is about when its other columns change. Without one, it is what the benchmark was run with |

These are the columns of **Export as CSV** in Benchmarks, so an exported file works as it is. If a benchmark of the same size and speed is in the app already, typed in by hand, the row belongs to that one.

## What the app does with a row

- A cell changes the app only when it is new or different from the last time the app read it, so what you edit in the app stays as you left it. Empty cells change nothing.
- A calculation you marked as analysed stays analysed unless its job is queued or running again.
- What you deleted in the app does not come back, and removing a row here deletes nothing in the app.
- Rows the app cannot use are listed in the app, under **Backup, GitHub**, with the line number.
