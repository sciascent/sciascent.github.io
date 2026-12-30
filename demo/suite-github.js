/* SciAscent: GitHub, for people who connect it. Nothing here runs or asks anything until then.

     SuiteGitHub.connect(key)     makes (or finds) the private repository SciAscent_Data and sets it up
     SuiteGitHub.send(now)        copies the new backup files of this device to Backups/, one commit at a time
     SuiteGitHub.list(), read()   what is in Backups/, for a restore
     SuiteGitHub.work(now)        writes your work as files into Projects/ and General/ (suite-work.js says which), if that is on
     SuiteGitHub.pull(now)        reads the tables in HPC/ and updates the HPC tracker and the benchmarks
     SuiteGitHub.start({changed}) does send and pull by itself while a page is open
     SuiteGitHub.sync(now)        puts the data of this device and of the others together, through Sync/ (lib/sync.js), if that is on
     SuiteGitHub.parse(name, text, known)   a job list as the tracker's own fields; no network

   The work folders: only files that the app wrote itself, and that are still as it wrote them, are changed or taken away.
   suite.github.work remembers them, {full, files: {path: {h: what GitHub calls the text, s: what it was made from}}, left: {path: why}}.

   Storage: suite.github says what is connected and what was sent; it is on this device only and never backed up. The key is
   not in it: the Android app keeps it in a file outside the reach of phone backups (/api/keep, Keep.java), and a desktop
   browser, which has no such place, in suite.github.key. hpctracker.sync remembers what each row of a job list said last, so
   that only what changed there reaches the tracker; it belongs to the tracker and is backed up with it. benchlog.sync is the
   same for the benchmarks, and goes with them. */
(function () {
  "use strict";
  const API = "https://api.github.com", REPO = "SciAscent_Data", KEY = "suite.github", SPARE = "suite.github.key", JOBS = "hpctracker.v1", LEDGER = "hpctracker.sync", BENCH = "benchlog.v1", BLEDGER = "benchlog.sync", WORK = "suite.github.work";
  const KEEP = 60, SEND_GAP = 30 * 60e3, LOOK_GAP = 3 * 60e3, PART = 3e6, COMMIT = 9e6, DAY = 864e5;
  const SUITES = ["lab-notebook", "literature-hub", "hpc-workbench", "structure-studio", "paper-kit", "control-center"];
  const ONCE = ["photos", "structures"];                      /* never change: a file each, written once and kept */
  const FILE = /^(\d{4}-\d{2}-\d{2})_([a-z0-9-]+)_([a-z0-9-]+?)(?:_(pre-restore))?\.json$/;
  /* the files placed in the repository (src/repo, put in by build.py) */
  const FILES = {"Backups/README.md": "# Backups\n\nOne folder for each part of the app (`photos` for the pictures in the research log), with files named `DATE_suite_app.json`. They are the same files the app keeps on the phone, one for each app and day. The last 60 of each app stay here; older ones can still be found in the history of the repository.\n\nTo restore, open SciAscent on any phone, connect it to GitHub and choose **Backup, Restore, From GitHub**. A single file can also be downloaded from here and restored with **From a file**.\n", "HPC/README.md": "# HPC\n\nPut tables here and SciAscent updates its HPC tracker and its benchmarks from them: what it does not know is added, and what it knows gets the new values. The app looks every few minutes while it is open.\n\nWrite the tables yourself, export them from a spreadsheet, or let a program do it. There are two scripts for clusters on the page where you downloaded SciAscent: one keeps the jobs and hours of a Slurm cluster up to date, the other reads the logs of benchmarks. They are separate from the app.\n\n## The files\n\nAny `.csv`, `.tsv`, `.txt` or `.json` file directly in this folder is read (not in subfolders, and not files that start with `_`). Use one file for each cluster: rows without a `cluster` column belong to the cluster the file is named after, so `mycluster.csv` is about MyCluster.\n\n### Tables\n\nThe first line names the columns, in any order, separated by commas, semicolons, tabs or `|`. Each row needs a `name` or a `job_id`; everything else is optional.\n\n```csv\nname,job_id,status,project,software,nodes,cores,gpus,started,walltime_h,done,target,unit\nLysozyme 300 K replica 2,4821133,running,Lysozyme folding,GROMACS,1,128,4,2026-12-27T09:12:00Z,48,310,1000,ns\n```\n\n| Column | Meaning |\n|---|---|\n| `name` | name of the calculation |\n| `job_id` | number given by the scheduler. With the cluster, it says which calculation a row is about |\n| `status` | `queued`, `running`, `done`, `failed`, `cancelled` or `analysed`. The states of Slurm (`PENDING`, `COMPLETED`, `TIMEOUT` and so on) work too |\n| `project` | the project it belongs to, for a calculation that has one of its own |\n| `hpc_project` | the HPC project whose hours it uses. Without a `project`, a calculation goes where its HPC project goes |\n| `cluster`, `software`, `type` | text |\n| `segment`, `nodes`, `cores`, `gpus` | numbers. `cores` is the total |\n| `submitted`, `started`, `ended` | `2026-12-27T09:12:00Z`. Without the `Z` or an offset, the time zone of the phone is used |\n| `walltime_h` | hours. `walltime` also takes `2-00:00:00` or `48:00:00` |\n| `done`, `target`, `unit`, `rate_per_day` | progress: `310`, `1000`, `ns`, `120` |\n| `path`, `notes` | text |\n\nThese are the columns of the tracker's own **Export jobs as CSV**, so an exported file works as it is. So does the plain output of `sacct`:\n\n```bash\nsacct -X -P -S now-7days -o JobID,JobName,State,Submit,Start,End,AllocNodes,AllocCPUS,AllocTRES,Timelimit,WorkDir > HPC/mycluster.txt\n```\n\n### JSON\n\nA list of objects with the same names, or `{\"cluster\": \"MyCluster\", \"jobs\": [ ... ], \"benchmarks\": [ ... ]}`.\n\n### HPC projects\n\nA table with the columns `name`, `total` and `used` updates the HPC projects, the hours you were awarded on a cluster. `project`, `cluster`, `unit`, `start`, `end` and `notes` are optional; `project` is the project of yours they are for.\n\n```csv\nname,cluster,unit,total,used,start,end\nAllocation 2026,MyCluster,GPU-h,20000,7450,2026-03-01,2027-02-28\n```\n\n### Benchmarks\n\nA table with the columns `system` and `ns_per_day` (or `steps_per_day`) goes to Benchmarks. Everything else is optional, but without `atoms` the app cannot compare systems of different sizes, and without `nodes`, `cores` or `gpus` it cannot say what a nanosecond costs. Call the file `mycluster-benchmarks.csv`, for example.\n\n```csv\nsystem,atoms,qm_atoms,timestep_fs,software,version,cluster,partition,nodes,cores,gpus,mpi_ranks,omp_threads,ns_per_day,steps_per_day,date,flags,project,notes\n\"Lysozyme in water\",35120,,2,GROMACS,2024.3,MyCluster,gpu,1,32,4,4,8,412,,2026-12-20,-nb gpu -pme gpu -npme 1,Lysozyme folding,\n\"Lysozyme active site, QM/MM\",35120,84,,CP2K,2024.1,MyCluster,cpu,2,256,,64,4,,3100,2026-12-21,PBE DZVP,Lysozyme folding,\n```\n\n| Column | Meaning |\n|---|---|\n| `system` | what was simulated. Runs of the same system are compared with each other |\n| `ns_per_day` | the performance of a simulation |\n| `steps_per_day` | for calculations without a timestep (energies, optimisations): how many a day |\n| `atoms` | how many atoms the system has. Runs of the same system, and systems of a similar size, are grouped by it |\n| `qm_atoms` | how many of them are treated with quantum mechanics |\n| `nodes`, `cores`, `gpus`, `mpi_ranks`, `omp_threads` | whole numbers. `cores` and `mpi_ranks` are totals |\n| `timestep_fs` | in femtoseconds |\n| `software`, `version`, `cluster`, `partition`, `flags`, `project`, `path`, `notes` | text |\n| `date` | `2026-12-20` |\n| `run_id` | says which benchmark a row is about when its other columns change. Without one, it is what the benchmark was run with |\n\nThese are the columns of **Export as CSV** in Benchmarks, so an exported file works as it is. If a benchmark of the same size and speed is in the app already, typed in by hand, the row belongs to that one.\n\n## What the app does with a row\n\n- A cell changes the app only when it is new or different from the last time the app read it, so what you edit in the app stays as you left it. Empty cells change nothing.\n- A calculation you marked as analysed stays analysed unless its job is queued or running again.\n- What you deleted in the app does not come back, and removing a row here deletes nothing in the app.\n- Rows the app cannot use are listed in the app, under **Backup, GitHub**, with the line number.\n", "HPC/examples/allocations.csv": "name,cluster,unit,total,used,start,end,notes\nAllocation 2026,MyCluster,GPU-h,20000,7450,2026-03-01,2027-02-28,\n", "HPC/examples/benchmarks.csv": "system,atoms,qm_atoms,timestep_fs,software,version,partition,nodes,cores,gpus,mpi_ranks,omp_threads,ns_per_day,steps_per_day,date,flags,project,notes\nLysozyme in water,35120,,2,GROMACS,2024.3,cpu,1,128,,64,2,186,,2026-12-20,-npme 16,Lysozyme folding,\nLysozyme in water,35120,,2,GROMACS,2024.3,cpu,2,256,,128,2,297,,2026-12-20,-npme 32,Lysozyme folding,\nLysozyme in water,35120,,2,GROMACS,2024.3,gpu,1,32,4,4,8,412,,2026-12-20,-nb gpu -pme gpu -npme 1,Lysozyme folding,mean of 3 runs\n\"Lysozyme active site, QM/MM\",35120,84,,CP2K,2024.1,cpu,2,256,,64,4,,3100,2026-12-21,PBE DZVP,Lysozyme folding,\n", "HPC/examples/jobs.csv": "name,job_id,status,project,software,type,nodes,cores,gpus,submitted,started,ended,walltime_h,done,target,unit,path,notes\nLysozyme 300 K replica 2,4821133,running,Lysozyme folding,GROMACS,MD,1,128,4,2026-12-26T18:40:00Z,2026-12-27T09:12:00Z,,48,310,1000,ns,/projects/lysozyme/300K_rep2,\nKinase reaction window 12,4821207,queued,Kinase mechanism,CP2K,QM/MM MD,2,256,,2026-12-27T08:01:00Z,,,24,0,40,ps,/projects/kinase/w12,\"restart from window 11, step 3\"\nPolymer box equilibration,4819950,done,Polymers,GROMACS,MD,1,128,2,2026-12-24T11:00:00Z,2026-12-24T11:20:00Z,2026-12-25T07:45:00Z,24,200,200,ns,/projects/polymer/eq1,\n", "README.md": "# SciAscent_Data\n\nPrivate data of the SciAscent app. The app made this repository and keeps it up to date.\n\n| Folder | What it is for |\n|---|---|\n| `Projects/` | your work as ordinary files, one folder for each project: notebook, meetings, protocols, pipelines, papers with BibTeX, job scripts, structures, QM/MM preparations with their input files, calculations, benchmarks, assays. Written by the app, if you switch it on there |\n| `General/` | the same for what is in no project, and the inventory |\n| `Backups/` | copies of the app's backups, written by the app, for the app to read back |\n| `Sync/` | what keeps your devices the same, written and read by the apps on each of them |\n| `HPC/` | files you or your clusters add, read by the app to update the HPC tracker and the benchmarks. The format is in `HPC/README.md` |\n\n`Projects/` and `General/` follow the app. A file that you change here yourself is left as you made it, and what you change does not go back into the app.\n\nKeep this repository private. The work folders are plain files, and unless you set a backup passphrase in the app, the backups are plain JSON: anyone with access to the repository can read them.\n", "Sync/README.md": "# Sync\n\nWhat keeps your devices the same. The SciAscent apps on your phone and computers write and read these files by themselves: one file for each app, with everything it stores. Photos and structures are in `Backups/photos` and `Backups/structures`.\n\n- When two devices changed different things, both changes are kept, item by item and field by field.\n- When both changed the same field, the one changed last stays, and the app lists the other one under Backup, GitHub.\n- Every version is in the history of this repository.\n\nDo not edit these files by hand. To stop, switch off \"Keep in step\" in the apps; after that this folder can be deleted.\nIf you set a backup passphrase, the files are encrypted with it, and each of your devices asks for it once.\n"};
  const arr = v => Array.isArray(v) ? v : [], obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {}, S = v => v == null ? "" : String(v);
  const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const bytes = t => new Blob([t]).size;
  const b64 = t => { const a = new TextEncoder().encode(t); let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };

  const b64blob = async b => { const a = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };

  /* ---------------------------------------------------------------- what is connected */
  const state = () => {
    const v = load(KEY); if (!v || typeof v !== "object" || !/^[\w.-]+\/[\w.-]+$/.test(v.full)) return null;
    return { ...v, login: S(v.login), url: /^https:\/\/github\.com\//.test(v.url) ? v.url : "https://github.com/" + v.full, branch: S(v.branch) || "main", sent: obj(v.sent), wrote: obj(v.wrote), work: { ...obj(v.work), on: !!obj(v.work).on, kinds: obj(obj(v.work).kinds) }, sync: { ...obj(v.sync), on: !!obj(v.sync).on, name: S(obj(v.sync).name) },
      last: v.last && +v.last.at > 0 ? v.last : null, err: v.err && typeof v.err === "object" ? { ...v.err, code: S(v.err.code), msg: S(v.err.msg) } : null };
  };
  const patch = p => { const s = state(); if (!s) return null; const n = { ...s, ...p }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch (e) { /* full: it will ask again */ } return n; };
  let key = null, seen = { at: 0, sent: 0, work: 0, sync: 0 };      // seen: this page only, so that looking does not write to storage every time
  async function getKey() {
    if (key) return key;
    try { const r = await fetch("/api/keep?name=github", { cache: "no-store" }); if (r.ok) { const j = await r.json(); if (j.ok) return key = S(j.value); } } catch (e) { /* not the Android app */ }
    try { return key = localStorage.getItem(SPARE) || ""; } catch (e) { return ""; }
  }
  async function setKey(v) {
    key = v || null;
    try { const r = await fetch("/api/keep?name=github", { method: "POST", headers: { "X-Keep": v || "-" } }); if (r.ok && (await r.json()).ok) { localStorage.removeItem(SPARE); return; } } catch (e) { /* not the Android app */ }
    if (v) localStorage.setItem(SPARE, v); else localStorage.removeItem(SPARE);
  }
  window.addEventListener("storage", e => { if (e.key === KEY || e.key == null) key = null; });

  /* ---------------------------------------------------------------- asking GitHub */
  /* code: key (not accepted), denied, gone, public, wait (rate limit), busy (GitHub's side), net, off (switched off in Privacy), local */
  class Trouble extends Error { constructor(code, msg, more) { super(msg); this.code = code; Object.assign(this, more); } }
  async function call(method, path, body, o) {
    o = o || {}; const t = o.key || await getKey(); if (!t) throw new Trouble("key", "The key for GitHub is missing on this device. Connect again.");
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), body || o.raw ? 180e3 : 45e3); let r, text;
    try {
      const h = { Authorization: "Bearer " + t, Accept: o.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" };
      if (body) h["Content-Type"] = "application/json"; if (o.etag) h["If-None-Match"] = o.etag;
      r = await fetch(API + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: "no-store", signal: stop.signal }); text = r.status === 304 ? "" : await r.text();
    } catch (e) { throw e && e.blocked ? new Trouble("off", e.message) : new Trouble("net", "GitHub could not be reached"); } finally { clearTimeout(timer); }
    if (r.status === 304) return { same: true };
    let j = null; if (!o.raw || !r.ok) try { j = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
    if (r.ok) return o.full ? { data: o.raw ? text : j, headers: r.headers } : o.raw ? text : j;
    const m = S(obj(j).message), left = r.headers.get("x-ratelimit-remaining"), after = +r.headers.get("retry-after") || 0;
    if (r.status === 401) throw new Trouble("key", "GitHub does not accept the key: it has expired, was deleted, or was not copied whole.");
    if ((r.status === 403 || r.status === 429) && (left === "0" || after || /rate limit|abuse/i.test(m))) throw new Trouble("wait", "GitHub asks to wait a while before the next request.", { until: Date.now() + Math.max(60e3, after ? after * 1e3 : (+r.headers.get("x-ratelimit-reset") || 0) * 1e3 - Date.now()) });
    if (r.status === 403) throw new Trouble("denied", "The key is not allowed to do this. It needs read and write access to the contents of " + REPO + ".", { status: 403, said: m });
    if (r.status === 404) throw new Trouble("gone", REPO + " was not found, or the key does not reach it.", { status: 404 });
    if (r.status === 409 || r.status === 422) throw new Trouble("clash", m || "GitHub refused the change", { status: r.status, said: m });
    throw new Trouble(r.status >= 500 ? "busy" : "denied", "GitHub answered with an error (" + r.status + ")" + (m ? ": " + m : ""), { status: r.status });
  }
  const at = s => "/repos/" + s.full;

  /* ---------------------------------------------------------------- one commit with several files */
  async function tip(s) {
    for (let i = 0; ; i++) {
      try { const h = (await call("GET", at(s) + "/git/ref/heads/" + encodeURIComponent(s.branch))).object.sha; return { commit: h, tree: (await call("GET", at(s) + "/git/commits/" + h)).tree.sha }; }
      catch (e) {
        if (!(e.code === "clash" || e.code === "gone") || i > 4) throw e;
        /* empty (made by hand without a first file), or so new that its first commit is not there yet */
        if (e.code === "clash") { try { await call("PUT", at(s) + "/contents/README.md", { message: "First file", content: b64(FILES["README.md"] || "# " + REPO + "\n") }); } catch (x) { if (x.code !== "clash") throw x; } }
        await sleep(700 * (i + 1));
      }
    }
  }
  /* files: [{path, text}] to write, [{path, gone: true}] to take away */
  async function entries(s, files) {
    const parts = [[]]; let size = 0;
    for (const f of files) {
      const e = { path: f.path, mode: "100644", type: "blob" };
      if (f.gone) e.sha = null;
      else if (f.data) e.sha = (await call("POST", at(s) + "/git/blobs", { content: await b64blob(f.data), encoding: "base64" })).sha;
      else if (bytes(f.text) > PART) e.sha = (await call("POST", at(s) + "/git/blobs", { content: f.text, encoding: "utf-8" })).sha;
      else e.content = f.text;
      const n = e.content ? bytes(e.content) : 100; if (size + n > PART && parts[parts.length - 1].length) { parts.push([]); size = 0; } parts[parts.length - 1].push(e); size += n;
    }
    return parts;
  }
  async function commit(s, files, message) {
    const parts = await entries(s, files);
    for (let i = 0; ; i++) {
      const t = await tip(s); let tree = t.tree;
      for (const p of parts) tree = (await call("POST", at(s) + "/git/trees", { base_tree: tree, tree: p })).sha;
      if (tree === t.tree) return t.commit;                      /* it says all this already */
      const c = await call("POST", at(s) + "/git/commits", { message, tree, parents: [t.commit] });
      try { await call("PATCH", at(s) + "/git/refs/heads/" + encodeURIComponent(s.branch), { sha: c.sha }); return c.sha; }
      catch (e) { if (e.code !== "clash" || i > 3) throw e; await sleep(400 + 800 * Math.random()); }      /* a cluster pushed in between: again, on top of that */
    }
  }
  async function whole(s) { const r = await call("GET", at(s) + "/git/trees/" + encodeURIComponent(s.branch) + "?recursive=1"); return { cut: !!r.truncated, files: arr(r.tree).filter(x => x.type === "blob") }; }

  /* ---------------------------------------------------------------- connecting */
  const sane = t => /^(gh[a-z]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,}|[0-9a-f]{40})$/.test(t);
  async function connect(text) {
    const t = S(text).replace(/\s+/g, ""); if (!sane(t)) throw new Trouble("key", "That does not look like a key from GitHub. It starts with ghp_ or github_pat_.");
    const who = await call("GET", "/user", null, { key: t, full: true }), login = who.data.login, scopes = who.headers.get("x-oauth-scopes") || "", old = state();
    let repo = null, made = false;
    try { repo = await call("GET", "/repos/" + login + "/" + REPO, null, { key: t }); } catch (e) { if (e.code !== "gone") throw e; }
    if (!repo) {
      try { repo = await call("POST", "/user/repos", { name: REPO, private: true, auto_init: true, description: "Private data of the SciAscent app: backups and job lists", has_issues: false, has_projects: false, has_wiki: false }, { key: t }); made = true; }
      catch (e) { if (e.code === "denied" || e.code === "gone") throw new Trouble("norepo", "This key cannot make a repository, and there is no " + REPO + " it can reach."); throw e; }
    }
    if (!repo.private) throw new Trouble("public", REPO + " is public on GitHub, so anyone could read your backups. Make it private in its settings there, then connect again.");
    const s = { v: 1, login, full: repo.full_name, url: repo.html_url, branch: repo.default_branch || "main", broad: /\brepo\b/.test(scopes), on: old ? old.on !== false : true, since: Date.now(), sent: {}, wrote: {}, err: null };
    const again = old && old.full === s.full; if (again) Object.assign(s, { sent: obj(old.sent), wrote: obj(old.wrote), work: obj(old.work), sync: obj(old.sync), last: old.last, since: old.since, hold: old.hold });
    key = t;
    try { await furnish(s, made); } catch (e) { key = null; if (e.code === "denied" || e.code === "gone") throw new Trouble("denied", "The key can see " + REPO + " but not write to it. Give it read and write access to the contents of that repository."); throw e; }
    const all = again ? [] : (await whole(s)).files, there = listed(all).filter(f => !ONCE.includes(f.suite)), synced = all.filter(f => /^Sync\/[a-z0-9-]+\/[a-z0-9-]+\.json$/.test(f.path)).length;
    if (there.length || synced) s.hold = true;                    /* another device's: ask before adding to them */
    await setKey(t); localStorage.setItem(KEY, JSON.stringify(s));
    return { login, made, found: there.length || synced ? { latest: there.length ? there[0].date : "", apps: new Set(there.map(f => f.suite + "/" + f.app)).size, synced } : null };
  }
  /* the folders and what explains them. What the app wrote is brought up to date with the app; what someone changed is left alone */
  const GONE = ["HPC/sciascent_hpc.py"];                                                               /* put there by an earlier version, no longer part of the app */
  async function furnish(s, made) {
    await tip(s); const now = new Map((await whole(s)).files.map(f => [f.path, f.sha])), put = [], wrote = { ...obj(s.wrote) };
    for (const p in FILES) { const text = FILES[p].split("USER/").join(s.login + "/"), has = now.get(p); if (!has || (made && p === "README.md") || (wrote[p] && wrote[p] === has)) put.push({ path: p, text, has }); }
    const fresh = []; for (const f of put) { const sha = await blobSha(f.text); if (sha !== f.has) fresh.push(f); wrote[f.path] = sha; }
    for (const p of GONE) { if (wrote[p] && wrote[p] === now.get(p)) fresh.push({ path: p, gone: true }); delete wrote[p]; }
    if (fresh.length) await commit(s, fresh, made ? "Set up by SciAscent" : "Files of SciAscent");
    s.wrote = wrote; return fresh.length;
  }
  /* what git calls a file with this in it */
  async function blobSha(x) {
    const a = typeof x === "string" ? new TextEncoder().encode(x) : new Uint8Array(await x.arrayBuffer()), h = new TextEncoder().encode("blob " + a.length + "\0"), b = new Uint8Array(h.length + a.length); b.set(h); b.set(a, h.length);
    return [...new Uint8Array(await crypto.subtle.digest("SHA-1", b))].map(x => x.toString(16).padStart(2, "0")).join("");
  }
  async function disconnect() { await setKey(""); try { localStorage.removeItem(KEY); localStorage.removeItem(WORK); localStorage.removeItem(SLOG); } catch (e) { /* blocked */ } await forgetSync(); }

  /* ---------------------------------------------------------------- Backups/ */
  const pathOf = f => { const m = FILE.exec(f); return "Backups/" + m[2] + "/" + f; };
  /* newest first */
  const list = async s => listed((await whole(s || state())).files);
  function listed(files) {
    const out = [];
    for (const f of files) { const m = /^Backups\/([a-z0-9-]+)\/([^/]+)$/.exec(f.path), n = m && FILE.exec(m[2]); if (n && n[2] === m[1] && !n[4]) out.push({ file: m[2], date: n[1], suite: n[2], app: n[3], sha: f.sha, bytes: f.size || 0 }); }
    return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  }
  const read = async sha => JSON.parse(await call("GET", at(state()) + "/git/blobs/" + sha, null, { raw: true }));
  async function localFiles(suite) {
    const r = await fetch("/api/backup/list?suite=" + suite, { cache: "no-store" }); if (!r.ok) throw new Trouble("local", "The backups of this device could not be read");
    return arr((await r.json()).files).filter(f => FILE.test(f.file) && !f.tag);
  }
  /* what has not been sent yet. Of an app never sent before, only its newest file */
  async function waiting(s) {
    const out = [];
    for (const suite of SUITES) {
      const by = new Map(); for (const f of await localFiles(suite)) { if (!by.has(f.app)) by.set(f.app, []); by.get(f.app).push(f); }
      by.forEach((L, app) => { const k = suite + "/" + app, last = obj(s.sent)[k]; L.sort((a, b) => a.mtime - b.mtime); (last ? L.filter(f => f.mtime > last) : L.slice(-1)).forEach(f => out.push({ ...f, k })); });
    }
    for (const k of ONCE) (await localFiles(k)).sort((a, b) => a.mtime - b.mtime).filter(f => f.mtime > (obj(s.sent)[k] || 0)).forEach(f => out.push({ ...f, k }));
    return out;
  }
  async function send(now) {
    return alone(now, async () => {
      let s = state(); if (!s || s.hold || (!now && !ready(s))) return null;
      try {
        let todo = await waiting(s); if (!todo.length) { seen.sent = Date.now(); if (now) patch({ err: null }); return { files: 0 }; }
        /* it was private when it was connected: make sure it still is, every time */
        const repo = await call("GET", at(s)); if (!repo.private) throw new Trouble("public", REPO + " is public now, so nothing was sent. Make it private again on GitHub.");
        if (repo.full_name !== s.full || repo.default_branch !== s.branch) s = patch({ full: repo.full_name, url: repo.html_url, branch: repo.default_branch });
        const day = new Date().toISOString().slice(0, 10), clean = s.pruned !== day; let there = null, n = 0;
        if (clean || todo.some(f => ONCE.includes(f.k))) there = await whole(s);
        if (there) for (const kind of ONCE) { const has = partsIn(there.files), skip = todo.filter(f => f.k === kind && has[f.app]);
          if (skip.length) { const gone = new Set(skip); todo = todo.filter(f => !gone.has(f)); const first = todo.find(f => f.k === kind); s = patch({ sent: { ...obj(s.sent), [kind]: first ? first.mtime - 1 : skip[skip.length - 1].mtime } }) || s; } }
        while (todo.length) {
          const batch = [], sent = {}; let size = 0;
          while (todo.length && (!batch.length || size + todo[0].bytes < COMMIT)) {
            const f = todo.shift(), r = await fetch("/" + encodeURIComponent(f.file), { cache: "no-store" });
            if (r.ok) { const text = await r.text(); batch.push({ path: pathOf(f.file), text }); size += text.length; } sent[f.k] = Math.max(sent[f.k] || 0, f.mtime);
          }
          const old = clean && there && !there.cut && !todo.length ? surplus(there.files, batch) : [];
          if (batch.length) await commit(s, batch.concat(old), "Backup of " + new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) + ", " + batch.length + (batch.length === 1 ? " file" : " files"));
          n += batch.length; s = patch({ sent: { ...obj(state() && state().sent), ...sent }, last: { at: Date.now(), files: n }, err: null, ...(todo.length ? {} : { pruned: day }) }); if (!s) return null;
        }
        seen.sent = Date.now(); tell("sent", { files: n }); return { files: n };
      } catch (e) { return fail(e, now); }
    });
  }
  /* ================================================================ keeping several devices the same (Sync/)
     The data of each app is one file, Sync/SUITE/APP.json: {format: "suite-sync", suite, app, label, saved, by: {id, name}, json: {key: value}, text: {}},
     encrypted like a backup if a passphrase is set. A round reads the files that changed since the last one, puts them together with
     what is here (SuiteData.merge: base is what this device and the repository last agreed on, kept in IndexedDB "suite-sync"),
     stores the result here, and sends what the repository does not have yet in one commit on top of exactly what was read. If
     another device was faster, the commit is refused and the round starts again. Photos and structures never change, so they are
     only fetched and sent, as the backup files they are (Backups/photos, Backups/structures).
     Nothing is ever deleted elsewhere because it is missing here as a whole: that takes a deletion inside the app.

     state().sync = {on, at, sentAt, head, etag, n, id, name, broken, err}: head is the commit of the last round, n counts the changes of the
     bases, broken the files there that cannot be read.  suite.sync.log: what both had changed, and what was kept.
     The choice of apps goes along too. Stays on each device: colours, privacy switches, the passphrase, views, and everything about GitHub itself. */
  const APPS = [{"suite": "control-center", "suiteTitle": "Main", "file": "settings", "label": "Projects and settings", "keys": ["controlcenter.v1", "suite.apps", "suite.me", "net.mailto"], "prefixes": [], "not": []}, {"suite": "lab-notebook", "suiteTitle": "Lab notebook", "file": "research-log", "label": "Research log", "keys": ["researchlog.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "lab-notebook", "suiteTitle": "Lab notebook", "file": "idea-board", "label": "Idea board", "keys": ["ideaboard.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "lab-notebook", "suiteTitle": "Lab notebook", "file": "protocols", "label": "Protocols", "keys": ["protocols.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "lab-notebook", "suiteTitle": "Lab notebook", "file": "pipelines", "label": "Pipelines", "keys": ["pipelines.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "lab-notebook", "suiteTitle": "Lab notebook", "file": "deadline-tracker", "label": "Deadline tracker", "keys": ["deadlines.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "literature-hub", "suiteTitle": "Literature hub", "file": "paper-library", "label": "Paper library", "keys": ["paperlib.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "literature-hub", "suiteTitle": "Literature hub", "file": "literature-radar", "label": "Literature radar", "keys": ["litradar.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "literature-hub", "suiteTitle": "Literature hub", "file": "citation-tracker", "label": "Citation tracker", "keys": ["citedash.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "hpc-tracker", "label": "HPC tracker", "keys": ["hpctracker.v1", "hpctracker.sync"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "job-script-generator", "label": "Job script generator", "keys": ["bench.jobPresets", "jobscripts.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "benchmark-log", "label": "Benchmark log", "keys": ["benchlog.v1", "benchlog.sync"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "command-vault", "label": "Command vault", "keys": ["cmdvault.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "calculators", "label": "Calculators", "keys": ["benchcalc.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "assay-fits", "label": "Assay fitting", "keys": ["assays.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "hpc-workbench", "suiteTitle": "Workbench", "file": "inventory", "label": "Inventory", "keys": ["inventory.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "structure-studio", "suiteTitle": "Structure studio", "file": "structure-viewer", "label": "Structure viewer", "keys": ["structlib.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "structure-studio", "suiteTitle": "Structure studio", "file": "structure-watcher", "label": "Structure watcher", "keys": ["structwatch.v1"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "paper-kit", "suiteTitle": "Paper kit", "file": "mechanism-scheme-editor", "label": "Mechanism scheme editor", "keys": [], "prefixes": ["mech."], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}, {"suite": "paper-kit", "suiteTitle": "Paper kit", "file": "journal-selector", "label": "Journal selector", "keys": ["bench.journals"], "prefixes": [], "not": ["cmdvault.sort", "mech.last", "net.mailto", "qmmm.prefs", "structviewer.prefs"]}];
  const SLOG = "suite.sync.log", IDB = "suite-sync", PUSH_GAP = 90e3, QUIET = 8e3, SPATH = a => "Sync/" + a.suite + "/" + a.file + ".json";
  const LOCAL = { "controlcenter.v1": ["auto"] };                       /* settings of the device itself, inside a document that is shared */
  const LEDGERS = { "hpctracker.sync": "hpctracker.v1", "benchlog.sync": "benchlog.v1" }, SD = () => window.SuiteData;
  const TIES = { jobs: "jobs", allocs: "jobs", papers: "papers" };
  const desk = () => { try { return window.SuitesDesktop || (window.top && window.top.SuitesDesktop) || null; } catch (e) { return null; } };
  function thisDevice() {
    const d = desk(); if (d) return { kind: "computer", name: (d.platform === "win32" ? "Windows PC" : d.platform === "darwin" ? "Mac" : "Computer") + (d.host ? " (" + d.host + ")" : "") };
    const m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/|\))/.exec(navigator.userAgent), n = m && !/^(K|wv|Mobile)$/i.test(m[1]) ? m[1].trim() : "";
    return window.SuitesAndroid ? { kind: "phone", name: n || "Android phone" } : { kind: "browser", name: "Browser" };
  }
  const setSync = p => { const s = state(); return s && patch({ sync: { ...s.sync, ...p } }); };

  /* ---------------------------------------------------------------- what the repository and this device last agreed on */
  let sdb = null;
  function openDB() {
    if (!sdb) sdb = new Promise((ok, no) => {
      const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => { r.result.createObjectStore("base", { keyPath: "path" }); };
      r.onerror = () => { sdb = null; no(new Trouble("local", "This device cannot remember what was synced: its storage is blocked or full")); };
      r.onsuccess = () => { const d = r.result; d.onversionchange = d.onclose = () => { try { d.close(); } catch (e) { /* closed */ } sdb = null; }; ok(d); };
    });
    return sdb;
  }
  async function dbx(mode, fn) {
    const d = await openDB();
    return new Promise((ok, no) => { const t = d.transaction("base", mode); let out; const q = fn(t.objectStore("base")); if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(new Trouble("local", "This device cannot remember what was synced: its storage is full")); });
  }
  let cache = { n: -1, full: "", m: new Map() };                        /* read again when another window has synced */
  async function bases(s) {
    const n = +s.sync.n || 0; if (cache.n === n && cache.full === s.full) return cache.m;
    const m = new Map(); for (const x of await dbx("readonly", o => o.getAll())) if (x && x.repo === s.full) m.set(x.path, x);
    cache = { n, full: s.full, m }; return m;
  }
  async function remember(s, list, more) {
    if (list.length) await dbx("readwrite", o => { list.forEach(x => o.put({ ...x, repo: s.full })); });
    const now = state(); if (!now) return null; const n = (+now.sync.n || 0) + (list.length ? 1 : 0), m = await bases(now); list.forEach(x => m.set(x.path, { ...x, repo: s.full }));
    cache = { n, full: s.full, m }; return setSync({ n, ...more });
  }
  const forgetSync = async () => { cache = { n: -1, full: "", m: new Map() }; try { await dbx("readwrite", o => { o.clear(); }); } catch (e) { /* none */ } };
  /* the browser threw a text away (lib/store.js): that is no deletion, so what was agreed on is forgotten and the other devices give it back */
  if (window.SuiteStore && SuiteStore.lost.length) forgetSync();

  /* ---------------------------------------------------------------- what is here */
  const keysOf = a => { const out = new Set(); try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k != null && (a.keys.includes(k) || a.prefixes.some(p => k.startsWith(p) && !a.not.includes(k)))) out.add(k); } } catch (e) { /* blocked */ } return out; };
  const rawOf = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  /* a stored text as a value: JSON documents as what they say, other texts (an address, a name) as they are */
  const val = r => { if (r == null) return undefined; if (/^\s*[[{]/.test(r)) try { return JSON.parse(r); } catch (e) { return undefined; } return r; };
  const cut = (k, v) => { if (!LOCAL[k] || !v || typeof v !== "object") return v; v = { ...v }; for (const f of LOCAL[k]) delete v[f]; return v; };
  const put1 = (k, v) => { if (v === undefined) { localStorage.removeItem(k); return; } if (LOCAL[k]) { const o = obj(val(rawOf(k))); v = { ...v }; for (const f of LOCAL[k]) if (f in o) v[f] = o[f]; } localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); };
  /* is there anything the repository has not seen? Compares texts, so it is quick enough to ask often */
  function changedHere(m) { return APPS.some(a => { const b = m.get(SPATH(a)), raw = obj(b && b.raw), K = keysOf(a); for (const k of K) if (raw[k] !== rawOf(k)) return true; return Object.keys(raw).some(k => !K.has(k)); }); }

  const packDoc = (a, v, me) => { const json = {}, text = {}; for (const k of Object.keys(v).sort()) if (typeof v[k] === "string") text[k] = v[k]; else if (v[k] !== undefined) json[k] = v[k];
    return { format: "suite-sync", version: 1, suite: a.suite, suiteTitle: a.suiteTitle, app: a.file, label: a.label, saved: new Date().toISOString(), by: me, json, text }; };
  const LOCK = () => window.SuiteLock || null;
  async function unseal(d) {
    if (!d || d.format !== "suite-backup-sealed") return d; const L = LOCK(); if (!L) throw new Trouble("locked", "What is on GitHub is encrypted, and this browser cannot decrypt");
    const x = await L.openQuiet(d); if (!x) throw new Trouble("locked", "Your other device encrypts what it sends. Type the same passphrase here to go on."); return x;
  }
  const flat = d => { const o = {}; for (const [k, v] of Object.entries(obj(d.json))) if (v && typeof v === "object") o[k] = v; for (const [k, v] of Object.entries(obj(d.text))) if (typeof v === "string") o[k] = v; return o; };

  /* ---------------------------------------------------------------- one commit on top of exactly the one that was read; null if there is a newer one by now */
  async function commitOn(s, head, files, message) {
    const base = (await call("GET", at(s) + "/git/commits/" + head)).tree.sha; let tree = base; for (const p of await entries(s, files)) tree = (await call("POST", at(s) + "/git/trees", { base_tree: tree, tree: p })).sha;
    if (tree === base) return head;
    const c = await call("POST", at(s) + "/git/commits", { message, tree, parents: [head] });
    try { await call("PATCH", at(s) + "/git/refs/heads/" + encodeURIComponent(s.branch), { sha: c.sha }); return c.sha; } catch (e) { if (e.code === "clash") return null; throw e; }
  }
  const isOpen = async s => { const repo = await call("GET", at(s)); if (!repo.private) throw new Trouble("public", REPO + " is public now, so nothing was sent. Make it private again on GitHub."); };

  /* ---------------------------------------------------------------- one round; null if another device was faster */
  const PARTS = "parts", DEVS = "Sync/devices.json";
  async function once(s) {
    const refs = at(s) + "/git/ref/heads/" + encodeURIComponent(s.branch), ask = () => call("GET", refs, null, { full: true, etag: s.sync.head ? S(s.sync.etag) : "" });
    const ref = await ask().catch(async e => { if (e.code !== "clash") throw e; await tip(s); return ask(); });                      /* a repository without a first file */
    const head = ref.same ? s.sync.head : ref.data.object.sha, etag = ref.same ? s.sync.etag : ref.headers.get("etag") || "", m = await bases(s), first = !s.sync.head || !m.size, moved = first || head !== s.sync.head;
    const L = LOCK(), key = L && L.enabled() ? L.id() : "", plainThere = key && APPS.some(a => { const b = m.get(SPATH(a)); return b && b.enc !== key; });      /* a passphrase was set here since: what is there gets encrypted too */
    if (!moved && !plainThere && !changedHere(m)) return { got: 0, sent: 0, both: 0 };

    /* what changed there */
    const tree = moved ? (await call("GET", at(s) + "/git/trees/" + (await call("GET", at(s) + "/git/commits/" + head)).tree.sha + "?recursive=1")).tree.filter(f => f.type === "blob") : null;
    const there = tree && new Map(tree.map(f => [f.path, f.sha])), theirs = new Map(), broken = tree ? [] : arr(s.sync.broken).slice(), extra = [];
    if (tree) extra.push({ path: PARTS, raw: {}, map: partsIn(tree) });
    const seed = first && !APPS.some(a => there.has(SPATH(a))) && !Object.keys(s.sent).length ? newest(tree) : null;                /* the other device only sends backups so far: start from those */
    for (const a of tree ? APPS : []) {
      const p = SPATH(a), b = m.get(p), sha = there.get(p) || (seed && seed.get(a.suite + "/" + a.file)); if (!sha || (b && b.sha === sha)) continue;
      const text = await call("GET", at(s) + "/git/blobs/" + sha, null, { raw: true }); let d = null; try { d = JSON.parse(text); } catch (e) { /* somebody edited it by hand */ }
      const enc = d && d.format === "suite-backup-sealed" ? S(obj(d.key).id) : ""; if (d) d = await unseal(d);
      if (!d || !/^suite-(sync|backup)$/.test(d.format) || d.app !== a.file) { broken.push(p); continue; }                          /* left as it is, and said */
      theirs.set(p, { sha: there.has(p) ? sha : "", v: flat(d), by: obj(d.by), enc });
    }
    const dv = there && there.get(DEVS), was = m.get(DEVS); if (dv && !(was && was.sha === dv)) { let map = {}; try { map = obj(JSON.parse(await call("GET", at(s) + "/git/blobs/" + dv, null, { raw: true }))); } catch (e) { if (e.code) throw e; } extra.push({ path: DEVS, sha: dv, raw: {}, map }); }

    /* from here until everything is stored nothing waits, so nobody writes in between */
    const log = [], remap = {}, plan = [], names = new Set();
    for (const a of APPS) {
      const p = SPATH(a), b = m.get(p), T = theirs.get(p); if (broken.includes(p)) continue;
      const B = b ? Object.fromEntries(Object.entries(obj(b.raw)).map(([k, r]) => [k, cut(k, val(r))])) : null, R = T ? T.v : B || {}, here = keysOf(a), out = {};
      const keys = [...new Set([...here, ...Object.keys(R), ...Object.keys(B || {})])].filter(k => mineKey(a, k)).sort((x, y) => (x in LEDGERS) - (y in LEDGERS) || (x < y ? -1 : 1));      /* a ledger after what it is about */
      for (const k of keys) {
        const mine = cut(k, val(rawOf(k))), other = cut(k, R[k]), base = B ? B[k] : undefined, drawing = !a.keys.includes(k); let x;
        if (mine === undefined && other === undefined) continue;
        if (mine === undefined) { if (drawing && base !== undefined && dropped(k) && SD().same(base, other)) continue; x = other; }  /* a whole document that is missing here is fetched again; a drawing may have been deleted */
        else if (other === undefined) { if (drawing && base !== undefined && T && SD().same(base, mine)) continue; x = mine; }
        else x = k in LEDGERS ? ledger(base, mine, other, remap) : SD().merge(base, mine, other, { key: k, prefer: base === undefined ? "theirs" : "mine", log, remap });
        out[k] = x;
      }
      plan.push({ a, p, b, T, R, out });
    }
    if (Object.keys(remap).length) for (const x of plan) if (x.out["controlcenter.v1"]) x.out["controlcenter.v1"] = retie(x.out["controlcenter.v1"], remap);
    for (const x of plan) if (Object.keys(x.out).some(k => shrink(val(rawOf(k)), x.out[k]) >= 5)) keepCopy(x.a);                     /* much is about to go here: it stays in the backups of this device */
    for (const x of plan) {
      for (const k of new Set([...keysOf(x.a), ...Object.keys(x.out)])) {
        const raw = rawOf(k); if (x.out[k] === undefined ? val(raw) === undefined : raw != null && SD().same(cut(k, val(raw)), x.out[k])) continue;
        try { put1(k, x.out[k]); } catch (e) { throw new Trouble("local", "There is no room left on this device for what your other devices sent"); } names.add(k);
      }
      x.raw = {}; for (const k of new Set([...keysOf(x.a), ...Object.keys(x.out)])) x.raw[k] = rawOf(k);
    }
    if (log.length) noteBoth(log);
    const who = [...theirs.values()].map(x => S(x.by.name)).find(n => n && n !== s.sync.name) || "";
    if (names.size) tell("sync", { keys: [...names], from: who });

    /* what the repository does not have yet */
    const me = { id: s.sync.id, name: s.sync.name }, put = [], keep = extra;
    for (const x of plan) {
      const sha = x.T ? x.T.sha : x.b ? x.b.sha : "", enc = x.T ? x.T.enc : x.b ? S(x.b.enc) : "", any = Object.keys(x.out).length;
      if (any && (!sha || !SD().same(x.out, x.R) || (key && enc !== key))) { let d = packDoc(x.a, x.out, me); if (key) d = await L.seal(d); put.push({ x, text: JSON.stringify(d, null, 1) + "\n" }); }
      else if (any && sha && (x.T || !x.b || Object.keys(x.raw).some(k => x.raw[k] !== x.b.raw[k]))) keep.push({ path: x.p, sha, raw: x.raw, enc, by: x.T ? x.T.by : x.b.by });
    }
    let last = head;
    if (put.length) {
      await isOpen(s); const known = obj((extra.find(x => x.path === DEVS) || was || {}).map), map = { ...known, [me.id]: { name: me.name, kind: thisDevice().kind, at: Date.now() } }, dt = JSON.stringify(map, null, 1) + "\n";
      last = await commitOn(s, head, put.map(f => ({ path: f.x.p, text: f.text })).concat({ path: DEVS, text: dt }), "Sync from " + me.name + ": " + (put.length > 3 ? put.length + " apps" : put.map(f => f.x.a.label).join(", "))); if (!last) return null;
      for (const f of put) keep.push({ path: f.x.p, sha: await blobSha(f.text), raw: f.x.raw, enc: key, by: me }); keep.push({ path: DEVS, sha: await blobSha(dt), raw: {}, map });
    }
    if (window.SuiteStore) await SuiteStore.settled();                      /* what came is written, before this device says that it has it */
    await remember(s, keep, { head: last, etag: last === head ? etag : "", at: Date.now(), ...(put.length ? { sentAt: Date.now() } : {}), broken: broken.length ? broken : undefined, err: null });
    return { got: names.size, sent: put.length, both: log.length, from: who };
  }
  const mineKey = (a, k) => a.keys.includes(k) || (a.prefixes.some(p => k.startsWith(p)) && !a.not.includes(k));
  function keepCopy(a) {
    const json = {}, text = {}; for (const k of keysOf(a)) { const v = val(rawOf(k)); if (typeof v === "string") text[k] = v; else if (v !== undefined) json[k] = v; }
    const p = { format: "suite-backup", version: 1, suite: a.suite, suiteTitle: a.suiteTitle, app: a.file, label: a.label, saved: new Date().toISOString(), json, text }, L = LOCK();
    (L && L.enabled() ? L.seal(p) : Promise.resolve(p)).then(payload => fetch("/api/backup/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suite: a.suite, app: a.file, tag: "pre-restore", payload }) })).catch(() => {});
  }
  /* the newest backup of each app */
  function newest(tree) {
    const m = new Map(), d = {}; for (const f of tree) { const x = /^Backups\/([a-z0-9-]+)\/([^/]+)$/.exec(f.path), n = x && FILE.exec(x[2]); if (n && n[2] === x[1] && !n[4] && !ONCE.includes(n[2])) { const k = n[2] + "/" + n[3]; if (!d[k] || d[k] < n[1]) { d[k] = n[1]; m.set(k, f.sha); } } } return m;
  }

  /* ---------------------------------------------------------------- photos and structures: {id: sha} of those in the repository */
  function partsIn(tree) { const o = {}; for (const f of tree) { const m = /^Backups\/(photos|structures)\/\d{4}-\d{2}-\d{2}_\1_([a-z0-9]+)\.json$/.exec(f.path); if (m) o[m[2]] = f.sha; } return o; }
  const KITS = () => [["photos", "photo", window.SuitePhotos], ["structures", "structure", window.SuiteStructures]].filter(x => x[2]);
  function wantedParts(kind) {
    if (kind === "photos") return [...new Set(arr(obj(load("researchlog.v1")).entries).slice().sort((a, b) => (+obj(b).updated || 0) - (+obj(a).updated || 0)).flatMap(e => arr(obj(e).photos)))].filter(id => window.SuitePhotos.isId(id));
    const d = window.SuiteStructures.lib(); return [...new Set([...d.items.map(x => x.id), ...d.preps.map(x => x.sid)])].filter(window.SuiteStructures.isId);
  }
  async function takePart(s, sha, id, at1, KIT) {
    const d = await unseal(JSON.parse(await call("GET", at(s) + "/git/blobs/" + sha, null, { raw: true }))), p = obj(obj(d).json)[at1]; return p && p.id === id ? KIT.unpack([p], true) : 0;
  }
  const done1 = new Set(); let partsNow = null;                          /* those that are here and there; this page only */
  async function parts(s) {
    const rec = (await bases(s)).get(PARTS), have = obj(rec && rec.map), up = [], out = { up: 0, down: 0, left: 0 }, phone = !!window.SuitesAndroid, net = navigator.connection, dear = phone && net && (net.type === "cellular" || net.saveData);
    for (const [kind, one, KIT] of KITS()) {
      let n = 0;
      for (const id of wantedParts(kind)) {
        if (done1.has(id)) continue; const here = await KIT.has(id);
        if (here && have[id]) { done1.add(id); continue; }
        if (here) { up.push([kind, id, KIT]); continue; }
        if (!have[id]) continue; if ((dear && n >= 6) || (phone && document.hidden)) { out.left++; continue; }                       /* on a phone's data plan only the latest ones; the others when they are looked at */
        n++; try { out.down += await takePart(s, have[id], id, one, KIT) ? 1 : 0; } catch (e) { if (e.code && !["gone", "locked"].includes(e.code)) throw e; }                               /* one from before the passphrase was changed stays away */
        if (out.down && out.down % 4 === 0) tell("parts", out);
      }
    }
    const L = LOCK(); let head = s.sync.head, map = { ...have };
    while (up.length && head) {
      const batch = [], ids = []; let size = 0; while (up.length && size < COMMIT / 2) { const [kind, id, KIT] = up.shift(), f = await KIT.file(id); if (!f) continue; const text = JSON.stringify(L && L.enabled() ? await L.seal(f.payload) : f.payload, null, 1); size += text.length; batch.push({ path: "Backups/" + kind + "/" + f.name, text }); ids.push(id); }
      if (!batch.length) break; if (!out.up) await isOpen(s); const next = await commitOn(s, head, batch, "Sync: " + batch.length + (batch.length === 1 ? " file" : " files") + " (photos, structures)"); if (!next) break;      /* somebody was faster: with the next round */
      head = next; out.up += ids.length; for (let i = 0; i < ids.length; i++) map[ids[i]] = await blobSha(batch[i].text); await remember(state() || s, [{ path: PARTS, raw: {}, map }], { head, etag: "" });
    }
    if (out.down) tell("parts", out); return out;
  }
  /* one that is missing here, because somebody looks at it now */
  async function part(kind, id) {
    const s = state(); if (!s || !s.sync.on || !ready(s)) return false; const rec = (await bases(s)).get(PARTS), sha = obj(rec && rec.map)[id], k = KITS().find(x => x[0] === kind); if (!sha || !k) return false;
    try { return !!await takePart(s, sha, id, k[1], k[2]) || await k[2].has(id); } catch (e) { return false; }
  }

  /* ---------------------------------------------------------------- the whole thing */
  async function sync(now) {
    return alone(now, async () => {
      let s = state(); if (!s || s.hold || !s.sync.on || (!now && (!ready(s) || s.sync.err))) return null;
      try {
        let r = null; for (let i = 0; !(r = await once(state() || s)); i++) { if (i > 5) throw new Trouble("busy", "Your other devices are sending right now. It goes on in a minute."); await sleep(300 + 900 * Math.random()); }
        seen.sync = Date.now(); dirtyAt = 0; s = state(); if (!s) return null; if (s.err && !HARD.includes(s.err.code)) patch({ err: null });
        r.parts = await parts(s); return r;
      } catch (e) {
        if (e && e.code === "locked") { seen.sync = Date.now(); setSync({ err: { code: "locked", msg: e.message } }); tell("trouble", { code: "locked", msg: e.message }); if (now) throw e; return null; }
        return fail(e, now);
      }
    });
  }
  let dirtyAt = 0;
  /* a change here goes out by itself a little later, when it has been quiet */
  async function watch() {
    const s = state(); if (!s || !s.sync.on || s.hold || s.sync.err || !s.sync.head || document.hidden || Date.now() < quiet || !ready(s)) return;
    if (!changedHere(await bases(s))) { dirtyAt = 0; return; } if (!dirtyAt) { dirtyAt = Date.now(); return; }
    if (Date.now() - dirtyAt >= QUIET && Date.now() - (+s.sync.sentAt || 0) > PUSH_GAP) await sync(false);
  }
  function setOn(on) {
    const s = state(); if (!s) return null; const d = thisDevice();
    return patch({ ...(on ? { hold: false } : {}), sync: { ...s.sync, on, err: null, id: s.sync.id || uid(), name: s.sync.name || d.name } });
  }
  /* the passphrase of the other device, for what it encrypts: kept here from now on, like one that was set here */
  async function unlock(pass) {
    const s = state(), L = LOCK(); if (!s || !L) return false; const files = (await whole(s)).files.filter(f => /^Sync\/.+\/.+\.json$|^Backups\/(?!photos|structures)/.test(f.path)).sort((a, b) => (a.path < b.path ? 1 : -1));
    for (const f of files) { let d = null; try { d = JSON.parse(await call("GET", at(s) + "/git/blobs/" + f.sha, null, { raw: true })); } catch (e) { if (e.code) throw e; continue; } if (d && d.format === "suite-backup-sealed") { if (!await L.adopt(pass, d)) return false; setSync({ err: null }); return true; } }
    setSync({ err: null }); return true;
  }
  /* what both had changed */
  function noteBoth(L) {
    const now = Date.now(), old = arr(load(SLOG)), small = v => JSON.stringify(v ?? null).length < 2e4 ? v ?? null : "(too long to show)";
    try { localStorage.setItem(SLOG, JSON.stringify(L.slice(0, 60).map((x, i) => ({ n: now.toString(36) + i, at: now, key: x.key, path: x.path, title: x.title, field: x.field, kept: small(x.kept), lost: small(x.lost) })).concat(old).slice(0, 60))); } catch (e) { /* full */ }
  }
  function both() { return arr(load(SLOG)).filter(x => x && typeof x === "object" && Array.isArray(x.path)); }
  /* swap: the other version after all */
  function settle(n, swap) {
    const L = both(), x = L.find(y => y.n === n); if (!x) return false;
    if (swap) { const d = val(rawOf(x.key)); if (!d || typeof d !== "object" || !SD().put(d, x.path, x.lost ?? undefined)) return false; let o = d; for (const k of x.path.slice(0, -1)) { o = Array.isArray(o) ? o.find(y => y && ["id", "key"].some(f => "\u0001" + y[f] === k)) : o && o[k]; if (o && +o.updated) o.updated = Date.now(); } localStorage.setItem(x.key, JSON.stringify(d)); tell("sync", { keys: [x.key], from: "" }); }
    localStorage.setItem(SLOG, JSON.stringify(L.filter(y => y !== x))); return true;
  }
  const devices = async () => { const s = state(); if (!s || !s.sync.on) return []; const m = { [s.sync.id]: { name: s.sync.name, kind: thisDevice().kind, at: 0 }, ...obj(((await bases(s)).get(DEVS) || {}).map) }; m[s.sync.id] = { ...obj(m[s.sync.id]), name: s.sync.name }; return Object.entries(m).filter(([, d]) => d && typeof d === "object").map(([id, d]) => ({ id, name: S(d.name) || "Device", kind: S(d.kind), at: +d.at || 0, me: id === s.sync.id })).sort((a, b) => b.me - a.me || b.at - a.at); };
  const waitingHere = async () => { const s = state(); return !!s && s.sync.on && changedHere(await bases(s)); };

  /* a drawing that its own list no longer has was deleted by hand */
  const dropped = k => { const m = /^mech\.(?:scheme|svg)_(.+)$/.exec(k), ix = val(rawOf("mech.index")); return !!m && !!ix && typeof ix === "object" && !(m[1] in ix); };
  /* the table reader's memory: what it says about rows is put together, and the tables are read once more if both had read some */
  function ledger(b, m, t, remap) {
    if (SD().same(m, t)) return m; if (b !== undefined && SD().same(b, m)) return t; if (b !== undefined && SD().same(b, t)) return m;
    const x = SD().merge(b, m, t, { prefer: (+m.at || 0) >= (+t.at || 0) ? "mine" : "theirs" }), rows = {};
    for (const [k, r] of Object.entries(obj(x.rows))) if (r && typeof r === "object") rows[k] = remap[r.id] ? { ...r, id: remap[r.id] } : r; return { ...x, rows, files: {}, etag: "" };
  }
  const retie = (c, remap) => Array.isArray(c.ties) ? { ...c, ties: c.ties.map(t => { if (!t || typeof t.n !== "string") return t; const i = t.n.indexOf("|"), id = t.n.slice(i + 1); return TIES[t.n.slice(0, i)] && remap[id] ? { ...t, n: t.n.slice(0, i + 1) + remap[id] } : t; }) } : c;
  /* how many items a list, or the lists of a document, would lose */
  function shrink(a, b) { if (Array.isArray(a)) { const n = new Set(arr(b).map(x => x && x.id)); return a.filter(x => x && x.id && !n.has(x.id)).length; } return a && typeof a === "object" ? Object.keys(a).reduce((n, k) => n + (Array.isArray(a[k]) ? shrink(a[k], obj(b)[k]) : 0), 0) : 0; }

  /* ---------------------------------------------------------------- Projects/ and General/: the work itself, as files */
  const notes = s => { const v = obj(load(WORK)); return v.full === s.full ? { full: s.full, files: Object.fromEntries(Object.entries(obj(v.files)).filter(([, f]) => f && typeof f.h === "string")), left: obj(v.left) } : { full: s.full, files: {}, left: {} }; };
  async function work(now, over) {
    return alone(now, async () => {
      let s = state(); if (!s || s.hold || !window.SuiteWork || (!s.work.on && !over) || (!now && !ready(s))) return null;
      try {
        const N = notes(s), want = [], left = {};
        for (const f of await window.SuiteWork.build(s.work.kinds, N.files)) {
          const was = N.files[f.path]; if (f.sig && was && was.s === f.sig) { want.push({ path: f.path, h: was.h, s: f.sig, f }); continue; }
          let x = f.text ?? f.data; if (f.make) try { x = await f.make(); } catch (e) { x = null; }
          if (x == null) { if (was) want.push({ path: f.path, h: was.h, s: was.s, f: null }); continue; }                                    /* its coordinates or picture are not here now: leave what is there */
          want.push({ path: f.path, h: await blobSha(x), s: f.sig || "", x });
        }
        const names = new Set(want.map(w => w.path)), gone = Object.keys(N.files).filter(p => !names.has(p)), changed = want.filter(w => !N.files[w.path] || N.files[w.path].h !== w.h);
        const day = new Date().toISOString().slice(0, 10); if (!over && !changed.length && !gone.length && s.work.day === day && !now) { seen.work = Date.now(); return { files: 0 }; }
        const repo = await call("GET", at(s)); if (!repo.private) throw new Trouble("public", REPO + " is public now, so nothing was sent. Make it private again on GitHub.");
        const there = await whole(s), has = new Map(there.files.map(f => [f.path, f.sha])), put = [], files = {}, M = s.sync.on ? await wrote(s, has) : {};
        for (const w of want) {
          const r = has.get(w.path), was = N.files[w.path] && (N.files[w.path].h === r || !M[w.path]) ? N.files[w.path] : M[w.path] ? { h: M[w.path] } : N.files[w.path];      /* another device may have written it since */
          if (r === w.h) { files[w.path] = { h: w.h, ...(w.s ? { s: w.s } : {}) }; continue; }
          if (!over && r && !(was && was.h === r)) { left[w.path] = was ? "changed" : "there"; if (was) files[w.path] = was; continue; }      /* someone wrote something else there */
          if (!over && !r && was && was.h === w.h) { left[w.path] = "deleted"; files[w.path] = was; continue; }                               /* taken away on GitHub, and nothing new to say */
          if (w.x == null && w.f && w.f.make) try { w.x = await w.f.make(); } catch (e) { w.x = null; } if (w.x == null) { if (was) files[w.path] = was; continue; }
          put.push(w);
        }
        const away = there.cut ? [] : gone.filter(p => { const r = has.get(p); return r && r === N.files[p].h; }); let k = 0; const total = put.length + away.length;
        const save = more => { try { localStorage.setItem(WORK, JSON.stringify({ full: s.full, files: { ...(more ? Object.fromEntries(gone.filter(p => !(p in files)).map(p => [p, N.files[p]])) : {}), ...files }, left })); } catch (e) { throw new Trouble("local", "There is no room left on this device to remember what was sent"); } };
        const heads = [...new Set([...put.map(w => w.path), ...away].map(p => { const m = /^Projects\/([^/]+)\//.exec(p); return m ? m[1] : /^General/.test(p) ? "General" : ""; }).filter(Boolean))], msg = "Work" + (heads.length ? ": " + heads.slice(0, 3).join(", ") + (heads.length > 3 ? " and " + (heads.length - 3) + " more" : "") : "");
        const weigh = x => typeof x === "string" ? x.length : x.size; let first = true;
        while (put.length || (first && away.length)) {
          const batch = []; let size = 0; while (put.length && (!batch.length || (size + weigh(put[0].x) < COMMIT && batch.length < 200))) { const w = put.shift(); size += weigh(w.x); batch.push(w); }
          await commit(s, batch.map(w => typeof w.x === "string" ? { path: w.path, text: w.x } : { path: w.path, data: w.x }).concat(first ? away.map(p => ({ path: p, gone: true })) : [], s.sync.on ? { path: WROTE, text: JSON.stringify(first && away.length ? without(noteWork(M, batch), away) : noteWork(M, batch), null, 1) + "\n" } : []), msg);
          batch.forEach(w => { files[w.path] = { h: w.h, ...(w.s ? { s: w.s } : {}) }; w.x = null; }); k += batch.length; first = false; save(put.length > 0);
        }
        save(false); seen.work = Date.now(); const st = obj(state() && state().work); patch({ work: { ...st, at: Date.now(), day, files: Object.keys(files).length, left: Object.keys(left).length }, err: null }); if (total) tell("work", { files: total }); return { files: total, left: Object.keys(left).length };
      } catch (e) { return fail(e, now); }
    });
  }
  /* with several devices: what any of them wrote there, {path: what GitHub calls the text} */
  const WROTE = "Sync/work.json", noteWork = (M, batch) => { batch.forEach(w => { M[w.path] = w.h; }); return M; }, without = (M, L) => { L.forEach(p => { delete M[p]; }); return M; };
  async function wrote(s, has) { const sha = has.get(WROTE); if (!sha) return {}; try { return Object.fromEntries(Object.entries(obj(JSON.parse(await call("GET", at(s) + "/git/blobs/" + sha, null, { raw: true })))).filter(([, h]) => typeof h === "string")); } catch (e) { if (e.code) throw e; return {}; } }
  /* the backups older than the last KEEP of each app; git remembers them anyway */
  function surplus(files, batch) {
    const by = new Map(), all = new Set(files.map(f => f.path)); batch.forEach(f => all.add(f.path));
    all.forEach(p => { const m = /^Backups\/([a-z0-9-]+)\/([^/]+)$/.exec(p), n = m && FILE.exec(m[2]); if (n && !ONCE.includes(m[1]) && n[2] === m[1]) { const k = n[2] + "/" + n[3]; if (!by.has(k)) by.set(k, []); by.get(k).push(p); } });
    const out = []; by.forEach(L => L.sort().slice(0, Math.max(0, L.length - KEEP)).forEach(p => out.push({ path: p, gone: true }))); return out;
  }

  /* ---------------------------------------------------------------- a job list */
  const plain = h => S(h).toLowerCase().replace(/[^a-z0-9]/g, "");
  const NAMES = { name: "name jobname title", status: "status state", proj: "project proj", hpc: "hpcproject allocation", cluster: "cluster machine host", soft: "software soft program code", type: "type kind", jobid: "jobid slurmjobid slurmid", seg: "segment seg",
    nodes: "nodes nnodes allocnodes", cores: "cores ncpus alloccpus cpus", gpus: "gpus ngpus", tres: "alloctres tres reqtres", start: "started start starttime", end: "ended end endtime finished", submitted: "submitted submit submittime",
    wall: "walltimeh walltime timelimit wall", done: "done progress", doneAt: "doneat asof", target: "target", unit: "unit", rate: "rateperday rate", path: "path workdir directory", notes: "notes note comment" };
  const FIELD = {}; for (const f in NAMES) NAMES[f].split(" ").forEach(n => { FIELD[n] = f; });
  const IGNORE = new Set("id coreh gpuh added updated partition account user elapsed exitcode reqnodes reqcpus".split(" "));
  const ALLOC = { name: "name", allocation: "name", project: "proj", proj: "proj", cluster: "cluster", unit: "unit", total: "total", awarded: "total", granted: "total", used: "used", spent: "used", start: "start", end: "end", notes: "notes" };
  /* the columns of a benchmark: those of the export of Benchmarks, and the names its own backup has */
  const MARKS = { sys: "system sys molecule", atoms: "atoms natoms", qm: "qmatoms nqm qm", steps: "stepsperday stepsday", unit: "unit", dt: "timestepfs timestep dt dtfs", soft: "software soft program code engine", ver: "version ver softwareversion", cluster: "cluster machine host", part: "partition part queue",
    nodes: "nodes nnodes", cores: "cores ncpus cpus totalcores", gpus: "gpus ngpus", ranks: "mpiranks ranks mpi ntasks", omp: "ompthreads omp threads openmpthreads", perf: "nsperday nsday perf performance performancensday performancensperday", date: "date", flags: "flags settings options",
    notes: "notes note comment", proj: "project proj", path: "path folder directory workdir", runid: "runid id" };
  const MARK = {}; for (const f in MARKS) MARKS[f].split(" ").forEach(n => { MARK[n] = f; });
  const isMark = cols => cols.some(h => MARK[plain(h)] === "perf" || MARK[plain(h)] === "steps") && cols.some(h => MARK[plain(h)] === "sys") && !cols.some(h => /^(status|state|jobname)$/.test(plain(h)));
  const DERIVED = /^(coreh|gpuh|nodeh)perns$|^(added|updated|perf\w*|hoursperns)$/;
  const STATES = {}; [["queued", "queued pending pd configuring cf requeued rq suspended held waiting q h"], ["running", "running r completing cg resizing signaling stageout exiting"], ["done", "done completed cd complete finished"],
    ["failed", "failed f timeout to outofmemory oom nodefail nf bootfail bf deadline dl error preempted pr"], ["cancelled", "cancelled canceled ca revoked"], ["analysed", "analysed analyzed"]].forEach(([s, w]) => w.split(" ").forEach(x => { STATES[x] = s; }));
  const nothing = v => v == null || /^(|unknown|none|n\/a|null|-|invalid|partition_limit)$/i.test(S(v).trim());
  const number = v => { const t = S(v).trim().replace(/^(-?\d+),(\d+)$/, "$1.$2"); return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? +t : NaN; };
  function time(v) {
    const t = S(v).trim(); if (/^\d{9,10}$/.test(t)) return +t * 1e3; if (/^\d{12,13}$/.test(t)) return +t;
    const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(t); if (!m) return NaN;
    return Date.parse(m[1] + "T" + (m[2] || "12:00") + (m[3] ? m[3].replace(/^([+-]\d{2})(\d{2})$/, "$1:$2").toUpperCase() : ""));
  }
  function span(v) {
    const t = S(v).trim(), n = number(t.replace(/\s*h(ours)?$/i, "")); if (!isNaN(n)) return n;
    const m = /^(?:(\d+)-)?(\d+)(?::(\d{2}))?(?::(\d{2}))?$/.exec(t); if (!m) return NaN;
    const d = +(m[1] || 0) * 24; if (m[4] != null || m[1]) return +(d + +m[2] + +(m[3] || 0) / 60 + +(m[4] || 0) / 3600).toFixed(4); return +(+m[2] / 60 + +m[3] / 3600).toFixed(4);
  }
  /* separated by , ; tab or |, with quotes; [cells], each with .line */
  function table(text) {
    const L = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), first = L.split("\n").find(l => l.trim() && !/^\s*#/.test(l)) || "", bare = first.replace(/"[^"]*"/g, "");
    const sep = [",", ";", "\t", "|"].map(c => [c, bare.split(c).length]).sort((a, b) => b[1] - a[1])[0][0], out = []; let row = [], cell = "", q = false, line = 1, from = 1;
    const end = () => { row.push(cell); cell = ""; }, close = () => { end(); if (row.some(c => c.trim()) && !/^\s*#/.test(row[0])) { row.line = from; out.push(row); } row = []; };
    for (let i = 0; i < L.length; i++) {
      const c = L[i]; if (c === "\n") line++;
      if (q) { if (c === '"') { if (L[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell.trim()) { cell = ""; q = true; } else if (c === sep) end(); else if (c === "\n") { close(); from = line; } else cell += c;
    }
    close(); return out;
  }
  /* known: the clusters the tracker has, so that names are written the same way */
  function parse(file, text, known) {
    const out = { jobs: [], allocs: [], marks: [], problems: [] }, say = (line, msg) => { if (out.problems.length < 30) out.problems.push({ line, msg }); };
    const base = file.replace(/\.[^.]+$/, "").replace(/[-_. ]+(allocations?|benchmarks?)$/i, ""), own = /^(jobs?|hpc|tracker|slurm|sacct|squeue|data|queue|allocations?|benchmarks?(-\d.*)?|hpc-jobs-.*|hpc-\d.*)$/i.test(base) ? "" : base, same = c => arr(known).find(k => plain(k) === plain(c)) || c;
    let rows = [], cluster = own;
    if (/^\s*[[{]/.test(text) && !/\.(csv|tsv)$/i.test(file)) {
      let j; try { j = JSON.parse(text); } catch (e) { say(0, "This is not valid JSON: " + S(e && e.message).slice(0, 120)); return out; }
      if (!Array.isArray(j) && j.cluster) cluster = S(j.cluster); const take = (L, kind) => arr(L).forEach((x, i) => { if (x && typeof x === "object" && !Array.isArray(x)) rows.push({ line: i + 1, kind, cells: Object.entries(x).filter(([, v]) => v == null || typeof v !== "object") }); else say(i + 1, "This entry is not an object"); });
      if (Array.isArray(j)) take(j, ""); else { take(j.jobs, "job"); take(j.allocs || j.allocations, "alloc"); take(j.benchmarks || j.runs, "mark"); if (!rows.length && !out.problems.length) say(0, "There is no list of jobs or benchmarks in this file"); }
    } else {
      const T = table(text), head = arr(T.shift()).map(h => h.trim()); if (!head.length) { if (text.trim()) say(1, "There is no table in this file"); return out; }
      const marks = isMark(head);
      if (!marks && !head.some(h => FIELD[plain(h)] === "name" || FIELD[plain(h)] === "jobid" || ALLOC[plain(h)] === "name")) { say(1, "The first line has to name the columns, with name or job_id among them"); return out; }
      const lost = head.filter(h => h && (marks ? !MARK[plain(h)] && !DERIVED.test(plain(h)) : !FIELD[plain(h)] && !ALLOC[plain(h)] && !IGNORE.has(plain(h)))); if (lost.length) say(1, "Not used: " + lost.slice(0, 6).join(", "));
      const kind = marks ? "mark" : head.some(h => ALLOC[plain(h)] === "total") && head.some(h => ALLOC[plain(h)] === "used") && !head.some(h => FIELD[plain(h)] === "status") ? "alloc" : "job";
      T.forEach(r => { if (r.length > head.length && r.slice(head.length).some(c => c.trim())) say(r.line, "This row has more cells than there are columns; put quotes around text with a separator in it"); else rows.push({ line: r.line, kind, cells: head.map((h, i) => [h, r[i]]) }); });
    }
    for (const r of rows) if (!r.kind && isMark(r.cells.map(c => c[0]))) r.kind = "mark";
    const isAlloc = r => r.kind === "alloc" || (!r.kind && r.cells.some(([h]) => ALLOC[plain(h)] === "total") && r.cells.some(([h]) => ALLOC[plain(h)] === "used"));
    const whole = { atoms: 1, qm: 1, nodes: 1, cores: 1, gpus: 1, ranks: 1, omp: 1 };
    function mark(r) {
      const v = {}; for (const [h, x] of r.cells) {
        const f = MARK[plain(h)]; if (!f || nothing(x) || f in v) continue; let y = S(x).trim();
        if (f === "unit") { if (/^steps/i.test(y)) v.unit = "steps"; continue; }
        if (whole[f] || f === "dt" || f === "perf" || f === "steps") { const n = number(y.replace(/\s*(ns\/day|steps\/day|fs)$/i, "")); if (isNaN(n) || n < 0 || (whole[f] && n % 1)) { say(r.line, h + ": " + y.slice(0, 40) + " is not understood"); continue; } if (!n && f !== "gpus") continue; y = n; }
        else if (f === "date") { const t = time(y); if (isNaN(t)) { say(r.line, h + ": " + y.slice(0, 40) + " is not understood"); continue; } y = /^\d{4}-\d{2}-\d{2}/.test(y) ? y.slice(0, 10) : new Date(t).toISOString().slice(0, 10); }
        else y = y.slice(0, f === "notes" ? 1500 : f === "flags" || f === "path" ? 300 : f === "sys" ? 80 : 60);
        v[f] = y;
      }
      /* a calculation without dynamics is counted in energies a day */
      if (v.steps) { if (!v.perf) { v.perf = v.steps; v.unit = "steps"; } delete v.steps; }
      if (!v.sys || !v.perf) { say(r.line, "A benchmark needs a system and ns_per_day or steps_per_day"); return; }
      if (v.cluster || cluster) v.cluster = same(v.cluster || cluster); out.marks.push(Object.assign(v, { line: r.line }));
    }
    for (const r of rows.slice(0, 3000)) {
      if (r.kind === "mark") { mark(r); continue; }
      const v = {}, alloc = isAlloc(r), bad = (h, x) => say(r.line, h + ": " + S(x).slice(0, 40) + " is not understood");
      for (const [h, x] of r.cells) {
        const f = (alloc ? ALLOC : FIELD)[plain(h)]; if (!f || nothing(x) || f in v) continue; let y = S(x).trim();
        if (alloc) { if (f === "total" || f === "used") { y = number(y); if (isNaN(y)) { bad(h, x); continue; } } else if (f === "start" || f === "end") { if (!/^\d{4}-\d{2}-\d{2}/.test(y)) { bad(h, x); continue; } y = y.slice(0, 10); } }
        else if (f === "status") { const w = STATES[plain(y.split(/\s/)[0])]; if (!w) { bad(h, x); continue; } if (w === "failed" && !/^f(ailed)?$/i.test(y) && y.length > 3) v.why = y.toUpperCase(); y = w; }
        else if (f === "tres") { const g = n => { const m = new RegExp("(?:^|,)" + n + "=(\\d+)").exec(y); return m ? +m[1] : null; }, g2 = /(?:^|,)gres\/gpu:[^=,]+=(\d+)/.exec(y), gp = g("gres/gpu") ?? (g2 ? +g2[1] : null); if (gp != null && v.gpus == null) v.gpus = gp; if (g("cpu") && v.cores == null) v.cores = g("cpu"); if (g("node") && v.nodes == null) v.nodes = g("node"); continue; }
        else if (f === "start" || f === "end" || f === "submitted" || f === "doneAt") { y = time(y); if (isNaN(y)) { bad(h, x); continue; } }
        else if (f === "wall") { if (/^unlimited$/i.test(y)) continue; y = span(y); if (isNaN(y)) { bad(h, x); continue; } }
        else if (["seg", "nodes", "cores", "gpus", "done", "target", "rate"].includes(f)) { y = number(y); if (isNaN(y)) { bad(h, x); continue; } if ((f === "nodes" || f === "cores") && !y) continue; }
        else y = y.slice(0, f === "notes" ? 2000 : 300);
        v[f] = y;
      }
      if (v.jobid && /^[\d_[\]\-%+]+\.(\d+|batch|extern|interactive)$/.test(v.jobid)) continue;      /* a step of a job, from sacct without -X */
      if (alloc ? !v.name : !v.name && !v.jobid) { say(r.line, alloc ? "An HPC project needs a name" : "A row needs a name or a job_id"); continue; }
      if (v.cluster || cluster) v.cluster = same(v.cluster || cluster);
      if (!alloc && v.status === "queued") { delete v.start; delete v.end; }                            /* an estimate of the scheduler, not a start */
      (alloc ? out.allocs : out.jobs).push(Object.assign(v, { line: r.line }));
    }
    if (rows.length > 3000) say(0, "Only the first 3000 rows are read"); return out;
  }

  /* ---------------------------------------------------------------- HPC/ into the tracker */
  const fnv = v => { const s = S(v); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
  /* the same row gets the same id on every device that reads the table */
  const rowId = (k, has) => { const id = "g" + fnv(k) + fnv(k.split("").reverse().join("") + k.length); return (Array.isArray(has) ? has.some(x => x && x.id === id) : has.has(id)) ? uid() : id; };
  const near = (a, b) => !plain(a) || !plain(b) || plain(a) === plain(b), OVER = ["done", "failed", "cancelled", "analysed"];
  const READER = 5;                                        /* goes up when a table is read differently */
  const nowCalled = () => { const pr = obj(obj(load("controlcenter.v1")).projects); return p => { const k = S(p).trim().toLowerCase(); if (pr[k]) return p; for (const n in pr) if (arr(obj(pr[n]).was).includes(k)) return S(pr[n].name) || p; return p; }; };
  const news = (v, old, skip) => { const f = {}, diff = {}; for (const k in v) if (!skip.includes(k)) { f[k] = fnv(v[k]); if (!old || obj(old.f)[k] !== f[k]) diff[k] = v[k]; } return [f, diff]; };
  /* the same for benchmarks. A row is known by its run_id or, without one, by what it was run with */
  const SETUP = ["sys", "atoms", "dt", "soft", "ver", "part", "nodes", "cores", "gpus", "ranks", "omp", "flags"];
  function mergeMarks(d, ledger, file, got, now) {
    const was = obj(ledger.rows), rows = {}, n = { added: 0, changed: 0 }, called = nowCalled(), seen = {}; if (!Array.isArray(d.runs)) d.runs = [];
    for (const k in was) { if (!was[k] || typeof was[k] !== "object") delete was[k]; else if (was[k].file !== file) rows[k] = was[k]; }
    const byId = new Map(d.runs.filter(r => r && r.id).map(r => [r.id, r])), taken = new Set(Object.values(was).map(x => x.id));
    /* a system that got another name in the app keeps it, for new runs too */
    const names = {}; for (const k in was) { const r = byId.get(was[k].id), h = obj(was[k].f).sys; if (r && h && r.sys) (names[h] = names[h] || new Set()).add(S(r.sys)); }
    const eq = (a, b) => a == null || a === "" || b == null || b === "" || +a === +b, soft = (a, b) => !plain(a) || !plain(b) || plain(a).startsWith(plain(b)) || plain(b).startsWith(plain(a));
    for (const v of got.marks) {
      let k = "b|" + plain(v.cluster) + "|" + (v.runid || "~" + SETUP.map(x => plain(v[x])).join("~") + (v.qm ? "~qm" + v.qm : "") + (v.unit ? "~" + v.unit : "")); if (!v.runid) { seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) k += "#" + seen[k]; }
      const old = was[k], [f, diff] = news(v, old, ["line", "runid"]); if (v.proj) { v.proj = called(v.proj); if ("proj" in diff) diff.proj = v.proj; }
      const now1 = names[f.sys]; if (now1 && now1.size === 1 && "sys" in diff) diff.sys = v.sys = [...now1][0];
      let r = old ? byId.get(old.id) : null; if (old && !r) { rows[k] = { ...old, file, f }; continue; }                    /* deleted in the app: it stays deleted */
      if (!r && v.runid && byId.has(v.runid) && !taken.has(v.runid)) r = byId.get(v.runid);                               /* exported from here */
      if (!r) r = d.runs.filter(x => x && !taken.has(x.id) && S(x.unit) === S(v.unit) && near(x.cluster, v.cluster) && soft(x.soft, v.soft) && ["nodes", "cores", "gpus", "ranks", "omp"].every(q => eq(x[q], v[q])) && Math.abs((+x.perf || 0) - v.perf) <= .005 * v.perf)      /* typed in by hand before */
        .sort((a, b) => Math.abs(a.perf - v.perf) - Math.abs(b.perf - v.perf))[0] || null;
      if (r && !old) for (const x of ["sys", "notes", "flags", "proj"]) if (r[x]) delete diff[x];
      if (!r) { r = { id: rowId(k, byId), added: now, sys: "", atoms: null, qm: null, unit: "", dt: null, soft: "", ver: "", cluster: "", part: "", nodes: null, cores: null, gpus: null, ranks: null, omp: null, perf: null, date: "", flags: "", notes: "", updated: now }; d.runs.push(r); byId.set(r.id, r); n.added++; for (const x in v) if (x !== "line" && x !== "runid") r[x] = v[x]; }
      else { let c = false; for (const x in diff) if (r[x] !== diff[x]) { r[x] = diff[x]; c = true; } if (c) { r.updated = now; n.changed++; } }
      taken.add(r.id); rows[k] = { file, id: r.id, f };
    }
    ledger.rows = rows; return n;
  }
  /* rows of one file into the tracker's data d and the ledger; returns what happened. A cell counts only if it differs from what it was at the last reading */
  function merge(d, ledger, file, got, now) {
    /* a project that was renamed or merged in the app keeps its new name, whatever the table still calls it */
    const called = nowCalled(), was = obj(ledger.rows), rows = {}, n = { added: 0, changed: 0 }; if (!Array.isArray(d.jobs)) d.jobs = []; if (!Array.isArray(d.allocs)) d.allocs = [];
    for (const k in was) { if (!was[k] || typeof was[k] !== "object") delete was[k]; else if (was[k].file !== file) rows[k] = was[k]; }
    const taken = new Set(Object.values(was).map(x => x && x.id));
    /* an allocation that got another name in the app: the calculations of the HPC project follow */
    const other = {}; for (const k in was) if (/^a\|/.test(k)) { const a = d.allocs.find(x => x && x.id === was[k].id); if (a && plain(a.name) && k !== "a|" + k.split("|")[1] + "|" + plain(a.name)) other[k] = a.name; }
    const hours = (v, diff) => { const at = p => other["a|" + plain(v.cluster) + "|" + plain(p)]; if (v.hpc && at(v.hpc)) { v.hpc = at(v.hpc); if ("hpc" in diff) diff.hpc = v.hpc; }
      if (v.proj && at(v.proj) && !(window.SuiteLink && window.SuiteLink.projects().some(p => p.key === v.proj.trim().toLowerCase()))) { if (!v.hpc) { v.hpc = at(v.proj); if ("proj" in diff) diff.hpc = v.hpc; } v.proj = ""; delete diff.proj; } };
    for (const v of got.jobs) {
      const k = "j|" + plain(v.cluster) + "|" + (v.jobid || "~" + plain(v.name) + "~" + (v.seg || "")), old = was[k], [f, diff] = news(v, old, ["line", "why"]); if (v.proj) { v.proj = called(v.proj); if ("proj" in diff) diff.proj = v.proj; } hours(v, diff);
      let j = old && old.id ? d.jobs.find(x => x && x.id === old.id) : null;
      if (old && !j) { rows[k] = { ...old, file, f }; continue; }                                       /* deleted in the app: it stays deleted */
      if (!j && v.jobid) j = d.jobs.find(x => x && S(x.jobid) === v.jobid && near(x.cluster, v.cluster)) || null;
      if (!j && v.name) {                                                                                /* written down in the app before it had a number: one that is waiting or running, or else the latest */
        const live = x => x.status === "queued" || x.status === "running";
        j = d.jobs.filter(x => x && (!x.jobid || !v.jobid) && plain(x.name) === plain(v.name) && near(x.cluster, v.cluster) && (!v.seg || !x.seg || +x.seg === v.seg) && (!v.jobid || live(x)) && !taken.has(x.id)).sort((a, b) => live(b) - live(a) || (b.updated || 0) - (a.updated || 0))[0] || null;
      }
      if (j) taken.add(j.id);
      if (!j) {
        j = { id: rowId(k, d.jobs), added: now, submitted: v.submitted || v.start || now, name: v.name || "Job " + v.jobid, status: "queued", proj: "", cluster: "", soft: "", type: "", jobid: "", seg: null, nodes: null, cores: null, gpus: null, start: null, wall: null, done: null, target: null, unit: "", rate: null, path: "", notes: v.notes || v.why || "", updated: now, doneAt: now, end: null };
        d.jobs.push(j); put(j, v, now, true); n.added++;
      } else if (Object.keys(diff).length && put(j, diff, now)) n.changed++;
      rows[k] = { file, id: j.id, f };
    }
    for (const v of got.allocs) {
      const k = "a|" + plain(v.cluster) + "|" + plain(v.name), old = was[k], [f, diff] = news(v, old, ["line"]); if (v.proj) { v.proj = called(v.proj); if ("proj" in diff) diff.proj = v.proj; } let a = old && old.id ? d.allocs.find(x => x && x.id === old.id) : null;
      if (old && !a) { rows[k] = { ...old, file, f }; continue; }
      if (!a) a = d.allocs.find(x => x && plain(x.name) === plain(v.name) && near(x.cluster, v.cluster)) || null;
      if (!a) { if (v.total == null) { got.problems.push({ line: v.line, msg: "A new HPC project needs a total" }); continue; } a = { id: rowId(k, d.allocs), name: v.name, proj: v.proj || "", cluster: v.cluster || "", unit: v.unit || "CPU-h", total: v.total, used: v.used || 0, usedAt: now, start: v.start || "", end: v.end || "", notes: v.notes || "" }; d.allocs.push(a); n.added++; }
      else { let c = false; for (const x of ["name", "proj", "cluster", "unit", "total", "used", "start", "end", "notes"]) if (x in diff && a[x] !== diff[x]) { a[x] = diff[x]; c = true; if (x === "used") a.usedAt = now; } if (c) n.changed++; }
      rows[k] = { file, id: a.id, f };
    }
    ledger.rows = rows; return n;
  }
  /* the new values into one calculation, the way the tracker's own form does it */
  function put(j, v, now, fresh) {
    const was = JSON.stringify(j), from = j.status;
    for (const k of ["name", "proj", "hpc", "cluster", "soft", "type", "jobid", "seg", "nodes", "cores", "gpus", "wall", "target", "unit", "path", "notes", "submitted"]) if (k in v) j[k] = v[k];
    if (v.status && !(from === "analysed" && OVER.includes(v.status))) j.status = v.status;
    if (v.done != null && v.done !== j.done) {
      const t = Math.min(v.doneAt || now, now), days = j.doneAt ? (t - j.doneAt) / DAY : 0;
      if (!fresh && v.rate == null && j.status === "running" && j.done != null && v.done > j.done && days > .02) j.rate = +((v.done - j.done) / days).toFixed(3);
      j.done = v.done; j.doneAt = t;
    }
    if (v.rate != null) j.rate = v.rate;
    if ("start" in v) j.start = v.start; else if (j.status === "running" && !j.start) j.start = now;
    if ("end" in v) j.end = v.end; else if (OVER.includes(j.status)) { if (!j.end) j.end = now; } else j.end = null;
    if (v.why && !j.notes) j.notes = v.why;
    if (JSON.stringify(j) === was) return false; j.updated = now; return true;
  }
  async function pull(now) {
    return alone(now, async () => {
      const s = state(); if (!s || (!now && !ready(s)) || (!now && s.sync.on && !s.sync.head)) return null;      /* what the other devices read from the tables comes first */
      try {
        let led = obj(load(LEDGER)); if (led.reader !== READER) led = { ...led, etag: "", files: {} };      /* this version reads more than the last one did: look at every file again */
        const bled0 = obj(load(BLEDGER)), readB = (name, f) => !(+obj(f).marks > 0) || (bled0.repo === s.full && obj(bled0.files)[name] === f.sha);      /* the benchmarks may have been restored from a backup since */
        const etag = !now && led.repo === s.full && Object.entries(obj(led.files)).every(([k, f]) => readB(k, f)) && led.etag, r = await call("GET", at(s) + "/contents/HPC", null, { etag, full: true }); seen.at = Date.now();
        if (r.same) return { added: 0, changed: 0 };
        const old = led.repo === s.full && obj(led.files) || {}, files = {}, sum = { added: 0, changed: 0 }, L = arr(r.data).filter(f => f && f.type === "file" && /\.(csv|tsv|txt|json)$/i.test(f.name) && !/^[_.]/.test(f.name)).slice(0, 50), fresh = [];
        for (const f of L) {
          if (old[f.name] && old[f.name].sha === f.sha && readB(f.name, old[f.name])) { files[f.name] = old[f.name]; continue; }
          if (f.size > 4e6) { files[f.name] = { sha: f.sha, at: Date.now(), jobs: 0, allocs: 0, problems: [{ line: 0, msg: "This file is larger than 4 MB" }] }; continue; }
          fresh.push({ f, text: await call("GET", at(s) + "/git/blobs/" + f.sha, null, { raw: true }) });
        }
        /* from here on nothing waits, so nobody else can write to the tracker in between */
        const raw = load(JOBS), d = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : { jobs: [], allocs: [] }, ledger = { ...obj(load(LEDGER)), repo: s.full }; if (led.repo !== s.full) ledger.rows = {}; ledger.rows = obj(ledger.rows);
        const rawB = load(BENCH), b = rawB && typeof rawB === "object" && !Array.isArray(rawB) ? rawB : { runs: [], targets: {} }, bled = { ...obj(load(BLEDGER)), repo: s.full }; if (bled0.repo !== s.full) bled.rows = {}; bled.rows = obj(bled.rows); bled.files = {}; sum.marks = { added: 0, changed: 0 };
        const known = [...new Set([...arr(d.jobs), ...arr(d.allocs), ...arr(b.runs)].map(x => S(obj(x).cluster)).filter(Boolean))];
        for (const { f, text } of fresh) { const got = parse(f.name, text, known), n = merge(d, ledger, f.name, got, Date.now()); sum.added += n.added; sum.changed += n.changed;
          const m = mergeMarks(b, bled, f.name, got, Date.now()); sum.marks.added += m.added; sum.marks.changed += m.changed; files[f.name] = { sha: f.sha, at: Date.now(), jobs: got.jobs.length, allocs: got.allocs.length, marks: got.marks.length, problems: got.problems }; }
        for (const k in files) if (files[k].marks > 0) bled.files[k] = files[k].sha;
        for (const k in bled.rows) if (!files[obj(bled.rows[k]).file]) delete bled.rows[k];
        for (const k in obj(ledger.rows)) if (!files[obj(ledger.rows[k]).file]) delete ledger.rows[k];
        const newB = sum.marks.added || sum.marks.changed;
        try { if (newB) localStorage.setItem(BENCH, JSON.stringify(b)); if (Object.keys(bled.files).length || bled0.files) localStorage.setItem(BLEDGER, JSON.stringify(bled)); if (sum.added || sum.changed) localStorage.setItem(JOBS, JSON.stringify(d)); localStorage.setItem(LEDGER, JSON.stringify({ ...ledger, reader: READER, files, etag: r.headers.get("etag") || "", at: Date.now() })); } catch (e) { throw new Trouble("local", "What the clusters sent could not be saved: storage is full or blocked"); }
        if (s.err) patch({ err: null }); if (sum.added || sum.changed || newB || fresh.length) tell("tracker", sum); return sum;
      } catch (e) {
        if (e.code === "gone") { try { await call("GET", at(s)); localStorage.setItem(LEDGER, JSON.stringify({ ...obj(load(LEDGER)), repo: s.full, files: {}, etag: "", at: Date.now() })); return { added: 0, changed: 0, none: true }; } catch (x) { e = x; } }      /* only the folder is missing */
        return fail(e, now);
      }
    });
  }

  /* ---------------------------------------------------------------- by itself */
  const HARD = ["key", "public", "gone", "denied"];      // nothing changes until someone does something
  const ready = s => !(s.err && (HARD.includes(s.err.code) || (s.err.until || 0) > Date.now()));
  function fail(e, now) {
    const code = e && e.code || "odd", msg = S(e && e.message || e), wait = { wait: 0, net: 2, busy: 5, off: 5, local: 10 }[code] ?? 30, soft = code === "net" || code === "off"; if (!soft) seen.at = seen.sent = Date.now();
    if (!soft) patch({ err: { code, msg, at: Date.now(), until: e.until || Date.now() + wait * 60e3 } }); else if (!now) patchQuiet(code, wait);
    tell("trouble", { code, msg }); if (now) throw e; return null;
  }
  const patchQuiet = (code, wait) => { quiet = Date.now() + wait * 60e3; }; let quiet = 0;
  /* one page at a time, of all the windows of the app */
  let busy = Promise.resolve();
  function alone(now, fn) {
    const go = () => navigator.locks ? navigator.locks.request("suite.github", now ? {} : { ifAvailable: true }, l => l ? fn() : null) : fn();
    const p = busy.then(go, go); busy = p.catch(() => {}); return p;
  }
  let opt = {}; const tell = (what, info) => { try { if (opt.changed) opt.changed(what, info); } catch (e) { /* the page's own trouble */ } };
  async function round(first) {
    const s = state(); if (!s || document.hidden || Date.now() < quiet || !ready(s)) return;
    if (s.sync.on && (first || Date.now() - seen.sync > 50e3)) await sync(false);
    if (first || Date.now() - seen.at > LOOK_GAP) await pull(false);
    if (s.on && Date.now() - Math.max(seen.sent, obj(s.last).at || 0) > SEND_GAP) await send(false);
    if (s.work.on && (!s.sync.on || Date.now() - seen.sync < 6e4) && Date.now() - Math.max(seen.work, s.work.at || 0) > SEND_GAP) await work(false);      /* with several devices, only from what they agree on */
  }
  function start(o) {
    opt = o || {}; setTimeout(() => round(true).catch(() => {}), 2500); setInterval(() => round().catch(() => {}), 60e3); setInterval(() => watch().catch(() => {}), 10e3);
    if (window.SuiteDesk) window.SuiteDesk.leaving(() => { const s = state(); return s && s.sync.on && s.sync.head && ready(s) ? sync(false) : null; });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { const s = state(); if (s && s.sync.on && s.sync.head && ready(s)) setTimeout(() => sync(false).catch(() => {}), 700); if (s && s.on && ready(s) && Date.now() - Math.max(seen.sent, obj(s.last).at || 0) > SEND_GAP) setTimeout(() => send(false).catch(() => {}), 1500); if (s && s.work.on && ready(s) && Date.now() - Math.max(seen.work, s.work.at || 0) > SEND_GAP) setTimeout(() => work(false).catch(() => {}), 2500); }      /* after the page has written its own backups */
      else setTimeout(() => round(Date.now() - seen.at > 30e3).catch(() => {}), 400);
    });
  }

  window.SuiteGitHub = {
    KEY, SPARE, LEDGER, REPO, state, sync, setSync: setOn, renameDevice: n => setSync({ name: S(n).trim().slice(0, 60) || thisDevice().name }), unlock, part, devices, waitingHere, both, settle, connect, disconnect, start, send, work, pull, list, read, parse, merge, mergeMarks,
    set: p => patch(p), setWork: p => { const s = state(); return s && patch({ work: { ...s.work, ...p } }); }, left: () => { const s = state(); return s ? notes(s).left : {}; },
    /* where a project is on GitHub, if its folder is there */
    page: name => { const s = state(), d = s && s.work.on && s.work.at && window.SuiteWork ? window.SuiteWork.folder(name) : ""; return d && notes(s).files[d + "/README.md"] ? s.url + "/tree/" + s.branch + "/" + d.split("/").map(encodeURIComponent).join("/") : ""; }, waiting: async () => { const s = state(); return s ? (await waiting(s)).length : 0; },
    furnish: () => alone(true, async () => { const s = state(); const n = await furnish(s, false); patch({ wrote: s.wrote }); return n; }),
    hpc: () => { const s = state(), l = obj(load(LEDGER)); return s && l.repo === s.full ? { at: Math.max(+l.at || 0, seen.at), files: Object.fromEntries(Object.entries(obj(l.files)).filter(([, f]) => f && typeof f === "object").map(([n, f]) => [n, { ...f, jobs: +f.jobs || 0, allocs: +f.allocs || 0, marks: +f.marks || 0, at: +f.at || 0, problems: arr(f.problems).filter(p => p && typeof p === "object") }])) } : null; }
  };
})();
