/* SciAscent: your work as ordinary files, in folders by project, for the private repository on GitHub (suite-github.js sends them).
   Backups are for the app to read back; these are for you: Markdown, CSV, BibTeX, scripts, structures and input files.

     SuiteWork.KINDS                 what can be switched on and off, {key: name}
     SuiteWork.build(kinds, had)     -> [{path, text} | {path, data (a Blob)} | {path, sig, make}], the whole set, always in the same words
                                     for the same data, so that nothing is sent again without a reason. make() is asked only when sig,
                                     which says what the file is made from, is not the one in had[path].s
     SuiteWork.folder(name)          the folder of a project, "Projects/PET-models"

   Where a thing goes: into the project it is put in, or the one it is tied to on the map, or General/. A project that has other
   things tied to it lists them in its README, with links. */
(function () {
  "use strict";
  const KINDS = { notebook: "Notebook, ideas, to-dos, deadlines, protocols, pipelines", papers: "Papers", scripts: "Job scripts, commands", structures: "Structures and QM/MM", data: "Calculations, benchmarks, assays, schemes", lab: "Inventory" };
  const BIG = 10e6, V = 1;                                     /* V goes up when files are written differently */
  const arr = v => Array.isArray(v) ? v : [], obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {}, S = v => v == null ? "" : String(v), ok = x => x && typeof x === "object" && !Array.isArray(x);
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }, norm = p => S(p).trim().toLowerCase();
  const L = (k, f) => { const v = read(k); return arr(f ? obj(v)[f] : v).filter(ok); };
  const day = ms => { const d = new Date(+ms); if (!+ms || isNaN(d)) return ""; d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }, iso = ms => +ms && Math.abs(+ms) < 8e15 ? new Date(+ms).toISOString().slice(0, 19) + "Z" : "";
  const n = (x, w, ws) => `${x} ${x === 1 ? w : ws || w + "s"}`, one = s => S(s).replace(/\s*\n+\s*/g, " ").trim(), cell = s => one(s).replace(/\|/g, "\\|"), big = x => Number(x).toLocaleString("en-GB"), cap = s => S(s).replace(/^./, c => c.toUpperCase());
  const fnv = s => { let h = 0x811c9dc5; s = S(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36) + s.length.toString(36); };
  /* a name that works in any folder and in a shell */
  const slug = (s, max) => S(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}._+-]+/gu, "-").replace(/-*([._])-*/g, "$1").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, max || 70).replace(/[-.]+$/, "") || "untitled";
  const csv = (cols, rows) => { const q = v => { v = S(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }; return [cols, ...rows].map(r => r.map(q).join(",")).join("\n") + "\n"; };
  const md = lines => lines.flat(9).filter(x => x != null).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n", link = (t, p) => `[${S(t).replace(/([\[\]])/g, "\\$1")}](${p.split("/").map(encodeURIComponent).join("/")})`;
  const byDate = (a, b) => (S(b.date) < S(a.date) ? -1 : S(b.date) > S(a.date) ? 1 : 0) || (b.added || 0) - (a.added || 0) || (S(a.id) < S(b.id) ? -1 : 1);
  const LOGK = { note: "Note", result: "Result", problem: "Problem", fix: "Fix", decision: "Decision", idea: "Idea" }, MEET = { group: "Group meeting", supervision: "Supervision", collab: "Collaboration", seminar: "Seminar or talk", oneone: "One-to-one", other: "Meeting" }, STAGE = { spark: "Sparks", explore: "Exploring", doing: "Doing", done: "Done" };
  const LOGI = ["Bottom", "Top", "logEC50", "Hill slope"], MODEL = { mm: ["Michaelis-Menten", "Vmax", "Km"], subinh: ["Michaelis-Menten with substrate inhibition", "Vmax", "Km", "Ki"], hill: ["Hill", "Vmax", "K½", "n"], binding: ["One-site binding", "Bmax", "Kd"], linear: ["Linear standard curve", "Intercept", "Slope"], dose: ["Dose-response", ...LOGI], logistic: ["Four-parameter standard curve", ...LOGI], decay: ["Exponential decay", "Span", "k", "Plateau"], assoc: ["One-phase association", "Y0", "Plateau", "k"] };
  const dur = s => { s = +s || 0; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = Math.round(s % 60); return [h && h + " h", m && m + " min", x && x + " s"].filter(Boolean).join(" "); };

  /* ---------------------------------------------------------------- the projects, and where each thing belongs */
  function places() {
    const cc = obj(read("controlcenter.v1")), pr = obj(cc.projects), was = {}, P = new Map(), hp = obj(read("hpctracker.v1")), allocs = arr(hp.allocs).filter(ok); let hpc = {};
    try { hpc = window.SuiteLink ? window.SuiteLink.hpcKeys() : {}; } catch (e) { /* none */ }
    for (const k in pr) arr(obj(pr[k]).was).forEach(w => { if (!pr[w]) was[w] = k; });
    const at = p => { let k = norm(p); if (!k) return ""; k = was[k] || k; if (hpc[k]) return ""; if (!P.has(k)) P.set(k, { key: k, name: S(obj(pr[k]).name) || S(p).trim(), kw: arr(obj(pr[k]).kw).map(S).filter(Boolean) }); return k; };
    Object.keys(pr).forEach(k => { if (!hpc[k]) at(k); });
    for (const [k, f] of [["researchlog.v1", "entries"], ["ideaboard.v1"], ["deadlines.v1", "items"], ["deadlines.v1", "todos"], ["protocols.v1", "protocols"], ["protocols.v1", "runs"], ["pipelines.v1", "pipelines"], ["pipelines.v1", "runs"], ["paperlib.v1", "papers"], ["jobscripts.v1", "items"], ["cmdvault.v1", "cmds"], ["structlib.v1", "items"], ["structlib.v1", "preps"], ["hpctracker.v1", "jobs"], ["benchlog.v1", "runs"], ["assays.v1", "assays"]]) L(k, f).forEach(x => at(x.proj));
    const ties = {}; arr(cc.ties).forEach(t => { if (ok(t) && t.n && t.p) { const k = at(t.p); if (k) (ties[t.n] = ties[t.n] || []).push(k); } });
    /* the hours of an HPC project that only one project has: what ran in them is of that project */
    const ran = {}; allocs.forEach(a => { const h = norm(a.name), k = at(a.proj); if (h) (ran[h] = ran[h] || new Set()).add(k || "?"); });
    return { P, of: (x, ref) => at(x.proj) || arr(ties[ref])[0] || (x.hpc && ran[norm(x.hpc)] && ran[norm(x.hpc)].size === 1 && ![...ran[norm(x.hpc)]].includes("?") ? [...ran[norm(x.hpc)]][0] : "") || (norm(x.proj) && ran[norm(x.proj)] && ran[norm(x.proj)].size === 1 && ![...ran[norm(x.proj)]].includes("?") ? [...ran[norm(x.proj)]][0] : ""), also: (ref, home) => arr(ties[ref]).filter(k => k !== home) };
  }
  const folders = P => { const used = new Set(), out = new Map(); [...P.values()].sort((a, b) => a.key < b.key ? -1 : 1).forEach(p => { let d = slug(p.name), k = d, i = 2; while (used.has(k.toLowerCase())) k = d + "-" + i++; used.add(k.toLowerCase()); out.set(p.key, "Projects/" + k); }); return out; };
  function folder(name) { const { P } = places(), k = norm(name), F = folders(P); return F.get(k) || F.get([...P.keys()].find(x => norm(P.get(x).name) === k)) || ""; }

  /* ---------------------------------------------------------------- everything, file by file */
  async function build(kinds, had) {
    const on = k => !kinds || kinds[k] !== false; had = obj(had);
    const W = places(), D = folders(W.P), dir = k => k ? D.get(k) : "General", out = new Map(), box = new Map();                    /* box: project -> what its README lists */
    const page = k => { if (!box.has(k)) box.set(k, { n: {}, files: [], also: [], open: [], due: [] }); return box.get(k); };
    [...W.P.keys()].forEach(page);
    const free = p => { const m = /^(.*?)(\.[A-Za-z0-9.]+)?$/.exec(p.split("/").pop()), base = p.slice(0, p.length - p.split("/").pop().length); let q = p, i = 2; while (out.has(q.toLowerCase())) q = base + m[1] + "-" + i++ + (m[2] || ""); return q; };
    const put = (path, x) => { path = free(path); out.set(path.toLowerCase(), { path, ...(typeof x === "string" ? { text: x } : x) }); return path; };
    const group = (list, kind) => { const by = new Map(); list.forEach(x => { const ref = kind + "|" + x.id, k = W.of(x, ref); if (!by.has(k)) by.set(k, []); by.get(k).push(x); W.also(ref, k).forEach(o => page(o).also.push([x, kind, k])); }); return [...by].sort((a, b) => a[0] < b[0] ? -1 : 1); };
    const count = (k, what, m) => { if (m) page(k).n[what] = (page(k).n[what] || 0) + m; }, file = (k, sec, title, path, sub) => page(k).files.push([sec, title, path, sub || ""]), at = new Map();

    if (on("notebook")) {
      const all = L("researchlog.v1", "entries"), PH = window.SuitePhotos;
      const act = a => `- [${a.done ? "x" : " "}] ${one(a.text)}${a.owner ? ` (${a.owner})` : ""}${a.due ? `, due ${a.due}` : ""}`;
      for (const [k, E] of group(all, "entries")) {
        const d = dir(k), logs = E.filter(e => e.kind !== "meeting").sort(byDate), meets = E.filter(e => e.kind === "meeting").sort(byDate), months = new Map();
        const pics = (e, up) => { const I = PH ? PH.clean(e.photos) : []; return I.map(id => { const p = `${d}/notebook/photos/${id}.jpg`; if (!out.has(p.toLowerCase())) put(p, { sig: id, make: async () => { const x = await PH.get(id); return x && x.blob || null; } }); return `![](${up}photos/${id}.jpg)`; }); };
        logs.forEach(e => { const m = /^\d{4}-\d{2}/.test(S(e.date)) ? S(e.date).slice(0, 7) : "undated"; if (!months.has(m)) months.set(m, []); months.get(m).push(e); });
        months.forEach((M, m) => { const T = [`# Notebook, ${m === "undated" ? "without a date" : new Date(m + "-15T12:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`, ""]; let cur = "";
          M.forEach(e => { if (e.date !== cur) { cur = e.date; T.push(`## ${cur || "No date"}`, ""); } T.push(`**${LOGK[e.kind] || "Note"}**${e.pin ? " (pinned)" : ""}  `, S(e.text).trim(), ...pics(e, "").flatMap(p => ["", p]), obj(e.ref).title ? `\n*From: ${one(e.ref.title)}*` : null, ""); });
          file(k, "Notebook", m, put(`${d}/notebook/${m}.md`, md(T)), n(M.length, "entry", "entries")); });
        count(k, "entries", logs.length); count(k, "meetings", meets.length);
        meets.forEach(m => { const T = [`# ${one(m.title) || "Meeting"}`, "", `${S(m.date)}, ${(MEET[m.mtype] || "Meeting").toLowerCase()}${arr(m.people).length ? `. ${m.mtype === "seminar" ? "Speaker" : "People"}: ${m.people.join(", ")}` : ""}`, "", S(m.text), ...pics(m, "../notebook/").flatMap(p => ["", p]), "", m.decisions ? ["## Decisions", "", S(m.decisions), ""] : null, arr(m.actions).filter(ok).length ? ["## To do", "", ...arr(m.actions).filter(ok).map(act)] : null];
          file(k, "Meetings", `${S(m.date)} ${one(m.title)}`, put(`${d}/meetings/${slug(S(m.date) + "-" + S(m.title))}.md`, md(T))); arr(m.actions).filter(ok).filter(a => !a.done).forEach(a => page(k).open.push([S(a.due), act(a) + `. From ${one(m.title)}, ${S(m.date)}`])); });
      }
      for (const [k, I] of group(L("ideaboard.v1"), "ideas")) { const T = ["# Ideas", ""]; Object.keys(STAGE).forEach(s => { const G = I.filter(i => (STAGE[i.stage] ? i.stage : "spark") === s).sort((a, b) => S(a.title) < S(b.title) ? -1 : 1); if (G.length) T.push(`## ${STAGE[s]}`, "", ...G.map(i => `- **${one(i.title)}**${arr(i.tags).length ? " " + i.tags.map(t => "#" + S(t).replace(/^#/, "")).join(" ") : ""}${i.notes ? `\n  ${S(i.notes).trim().replace(/\n/g, "\n  ")}` : ""}`), ""); }); file(k, "Ideas, to-dos and deadlines", "Ideas", put(`${dir(k)}/ideas.md`, md(T)), n(I.length, "idea")); count(k, "ideas", I.length); }
      for (const [k, I] of group(L("deadlines.v1", "todos"), "todos")) {
        const from = a => a.from || obj(a.ref).title ? `. From: ${one(a.from || a.ref.title)}` : "", line = a => act(a) + from(a) + (a.notes ? `\n  ${S(a.notes).trim().replace(/\n/g, "\n  ")}` : ""), by = (a, b) => (S(a.due) || "9") < (S(b.due) || "9") ? -1 : (S(a.due) || "9") > (S(b.due) || "9") ? 1 : S(a.id) < S(b.id) ? -1 : 1, O = I.filter(a => !a.done).sort(by), X = I.filter(a => a.done).sort((a, b) => (+b.doneAt || 0) - (+a.doneAt || 0) || (S(a.id) < S(b.id) ? -1 : 1));
        file(k, "Ideas, to-dos and deadlines", "To do", put(`${dir(k)}/to-do.md`, md(["# To do", "", ...O.map(line), "", ...(X.length ? ["## Done", "", ...X.map(line)] : [])])), n(O.length, "open", "open")); O.forEach(a => page(k).open.push([S(a.due), act(a) + from(a)]));
      }
      for (const [k, I] of group(L("deadlines.v1", "items"), "deadlines")) { const T = ["# Deadlines", ""], line = i => `- [${i.done ? "x" : " "}] ${S(i.date)}${i.time ? " " + i.time : ""}: ${one(i.title)}${i.kind && i.kind !== "other" ? ` (${i.kind})` : ""}${i.url ? `, ${i.url}` : ""}${i.notes ? `\n  ${S(i.notes).trim().replace(/\n/g, "\n  ")}` : ""}`, O = I.filter(i => !i.done).sort((a, b) => S(a.date) < S(b.date) ? -1 : 1), X = I.filter(i => i.done).sort(byDate); if (O.length) T.push(...O.map(line), ""); if (X.length) T.push("## Done", "", ...X.map(line)); file(k, "Ideas, to-dos and deadlines", "Deadlines", put(`${dir(k)}/deadlines.md`, md(T)), n(O.length, "open", "open")); O.forEach(i => page(k).due.push([S(i.date), `- ${S(i.date)}: ${one(i.title)}`])); }
      const pr = obj(read("protocols.v1"));
      for (const [k, I] of group(arr(pr.protocols).filter(ok), "protocols")) I.sort((a, b) => S(a.id) < S(b.id) ? -1 : 1).forEach(p => { const T = [`# ${one(p.title)}`, "", S(p.desc), "", p.yield ? `Amounts for: ${p.yield}` : null, "", arr(p.reagents).filter(ok).length ? ["## Reagents", "", ...arr(p.reagents).filter(ok).map(r => `- ${one(r.name)}${r.amt != null && r.amt !== "" ? `: ${r.amt} ${S(r.unit)}` : ""}${r.note ? ` (${one(r.note)})` : ""}`), ""] : null, "## Steps", "", ...arr(p.steps).filter(ok).map((s, i) => `${i + 1}. ${s.warn ? "**Caution:** " : ""}${one(s.text)}${s.dur ? ` [${dur(s.dur)}]` : ""}`), "", p.source ? `Source: ${p.source}` : null, `Version ${p.v || 1}, ${day(p.updated || p.created)}`]; file(k, "Protocols", one(p.title), put(`${dir(k)}/protocols/${slug(p.title)}.md`, md(T))); count(k, "protocols", 1); });
      for (const [k, I] of group(arr(pr.runs).filter(r => ok(r) && r.ended), "pruns")) I.sort((a, b) => a.started - b.started).forEach(r => { const done = obj(r.done), T = [`# ${one(r.title)}, ${day(r.started)}`, "", `Version ${r.v || 1}${r.scale && r.scale !== 1 ? `, amounts times ${r.scale}` : ""}. From ${iso(r.started)} to ${iso(r.ended)}.`, "", r.outcome ? `Outcome: ${{ ok: "worked", partial: "partly worked", failed: "failed" }[r.outcome] || one(r.outcome)}` : null, "", S(r.notes), "", arr(r.reagents).filter(ok).length ? ["## Used", "", ...arr(r.reagents).filter(ok).map(x => `- ${one(x.name)}${x.amt != null && x.amt !== "" ? `: ${x.amt} ${S(x.unit)}` : ""}${x.lot ? `, lot ${x.lot}` : ""}`), ""] : null, arr(r.steps).length ? "## Steps" : null, "", ...arr(r.steps).filter(ok).map((s, i) => `${i + 1}. [${done[s.id] ? "x" : " "}] ${one(s.text)}${+done[s.id] ? ` (${iso(done[s.id]).slice(11, 16)} UTC)` : ""}`)]; file(k, "Protocols", `Run of ${day(r.started)}: ${one(r.title)}`, put(`${dir(k)}/protocols/runs/${slug(day(r.started) + "-" + S(r.title))}.md`, md(T))); });
      const pl = obj(read("pipelines.v1")), PKIND = { md: "Classical MD", qmmm: "QM/MM", qm: "QM and DFT", sampling: "Enhanced sampling", dock: "Docking and screening", setup: "Modelling and setup", analysis: "Analysis", other: "Other" };
      const hrs = h => { const m = Math.round((+h || 0) * 60); return !m ? "" : m < 60 ? `${m} min` : m <= 5760 ? (m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`) : `${Math.floor(m / 1440)} d`; };
      const PST = { todo: " ", queue: "queued", run: "running", done: "x", failed: "failed", skip: "skipped" };
      for (const [k, I] of group(arr(pl.pipelines).filter(ok), "pipelines")) I.sort((a, b) => S(a.id) < S(b.id) ? -1 : 1).forEach(p => {
        const St = arr(p.stages).filter(ok), tot = St.reduce((a, s) => a + (+s.time || 0), 0);
        const T = [`# ${one(p.title)}`, "", `${PKIND[S(p.kind)] || "Other"}, ${n(St.length, "stage")}${tot ? `, about ${hrs(tot)}` : ""}. Version ${p.v || 1}, ${day(p.updated || p.created)}.`, "", S(p.desc), "",
          p.env ? ["## Environment", "", "```bash", S(p.env).trim(), "```", ""] : null, p.inputs ? ["## Inputs", "", one(p.inputs), ""] : null, "## Stages", "",
          ...St.flatMap((s, i) => [`${i + 1}. ${one(s.text) || one(s.prog) || "Stage"}${s.prog || s.time ? ` (${[S(s.prog), hrs(s.time)].filter(Boolean).join(", ")})` : ""}`,
            ...(S(s.cmd).trim() ? ["", ...["```bash", S(s.cmd).trim(), "```"].map(x => "   " + x), ""] : [])]),
          "", p.source ? `Source: ${p.source}` : null];
        file(k, "Pipelines", one(p.title), put(`${dir(k)}/pipelines/${slug(p.title)}.md`, md(T))); count(k, "pipelines", 1);
      });
      for (const [k, I] of group(arr(pl.runs).filter(r => ok(r) && r.ended), "pipeRuns")) I.sort((a, b) => a.started - b.started).forEach(r => {
        const st = obj(r.st), St = arr(r.stages).filter(ok);
        const T = [`# ${one(r.name)}, ${day(r.started)}`, "", `Pipeline ${one(r.title)}, version ${r.v || 1}. From ${iso(r.started)} to ${iso(r.ended)}.`, "",
          r.outcome ? `Outcome: ${{ ok: "worked", partial: "partly worked", failed: "failed" }[r.outcome] || one(r.outcome)}` : null, r.dir ? `Where: ${one(r.dir)}` : null, "", S(r.notes), "",
          St.length ? "## Stages" : null, "", ...St.map((s, i) => { const x = obj(st[s.id]), w = PST[S(x.s)] || " ";
            return `${i + 1}. [${w === "x" || w === " " ? w : " "}] ${one(s.text) || one(s.prog) || "Stage"}${w !== "x" && w !== " " ? ` — ${w}` : ""}${x.note ? `\n   ${one(x.note)}` : ""}`; })];
        file(k, "Pipelines", `Run of ${day(r.started)}: ${one(r.name)}`, put(`${dir(k)}/pipelines/runs/${slug(day(r.started) + "-" + S(r.name))}.md`, md(T)));
      });
    }

    if (on("papers")) {
      const pl = obj(read("paperlib.v1")), C = new Map(arr(pl.collections).filter(ok).map(c => [c.id, S(c.name)])), used = new Set(), safe = s => one(s).replace(/[{}]/g, "");
      for (const [k, I] of group(arr(pl.papers).filter(ok), "papers")) {
        I.sort((a, b) => S(b.year).localeCompare(S(a.year)) || S(a.title).localeCompare(S(b.title)) || (S(a.id) < S(b.id) ? -1 : 1)); used.clear();
        const key = p => { const b = (S(p.authors).split(";")[0].split(",")[0].normalize("NFD").replace(/[^A-Za-z]/g, "") || "ref") + S(p.year); let q = b, i = 1; while (used.has(q)) q = b + String.fromCharCode(96 + i++); used.add(q); return q; };
        const bib = I.map(p => { const f = [["title", safe(p.title)], ["author", S(p.authors).split(";").map(s => safe(s)).filter(Boolean).join(" and ")], ["journal", safe(p.venue)], ["year", safe(p.year)], ["volume", safe(p.volume)], ["pages", safe(p.pages)], ["doi", safe(p.doi)], ["url", p.doi ? "" : safe(p.url)], ["keywords", arr(p.tags).map(safe).join(", ")]].filter(x => x[1]); return `@article{${key(p)},\n${f.map(([a, b]) => `  ${a} = {${b}}`).join(",\n")}\n}`; }).join("\n\n") + "\n";
        const T = ["# Papers", ""]; let last = null; [...I].sort((a, b) => S(C.get(a.coll)).localeCompare(S(C.get(b.coll)))).forEach(p => { const c = C.get(p.coll) || ""; if (c !== last && (c || last !== null)) T.push("", `## ${c || "Unsorted"}`, ""); last = c; T.push(`- ${p.star ? "★ " : ""}${one(p.authors) || "Unknown"} (${S(p.year) || "n.d."}). ${one(p.title)}.${p.venue ? ` *${one(p.venue)}*.` : ""}${p.doi ? ` https://doi.org/${p.doi}` : p.url ? ` ${p.url}` : ""}${p.notes ? `\n  ${S(p.notes).trim().replace(/\n/g, "\n  ")}` : ""}`); });
        const d = dir(k); file(k, "Papers", "List with your notes", put(`${d}/papers/README.md`, md(T)), n(I.length, "paper")); file(k, "Papers", "BibTeX", put(`${d}/papers/papers.bib`, bib)); count(k, "papers", I.length);
      }
    }

    if (on("scripts")) {
      const SW = { gaussian: "Gaussian", orca: "ORCA", cp2k: "CP2K", gromacs: "GROMACS", amber: "AMBER" };
      for (const [k, I] of group(L("jobscripts.v1", "items"), "scripts")) I.sort((a, b) => (a.added || 0) - (b.added || 0)).forEach(x => { const s = obj(x.set); file(k, "Scripts", one(x.name), put(`${dir(k)}/scripts/${slug(x.name)}.${s.sched === "pbs" ? "pbs" : "slurm"}.sh`, S(x.text).replace(/\r\n?/g, "\n")), [SW[s.sw], one(x.notes)].filter(Boolean).join(". ")); count(k, "job scripts", 1); });
      for (const [k, I] of group(L("cmdvault.v1", "cmds"), "cmds")) { const T = ["# Commands", ""]; let tool = null; I.sort((a, b) => S(a.tool).localeCompare(S(b.tool)) || S(a.title).localeCompare(S(b.title))).forEach(c => { if (S(c.tool) !== tool) { tool = S(c.tool); T.push(`## ${tool || "Other"}`, ""); } T.push(`**${one(c.title)}**`, "", "```bash", S(c.cmd).trim(), "```", c.notes ? ["", S(c.notes).trim()] : null, ""); }); file(k, "Scripts", "Commands", put(`${dir(k)}/scripts/commands.md`, md(T)), n(I.length, "command")); count(k, "commands", I.length); }
    }

    if (on("structures") && window.SuiteStructures) {
      const SS = window.SuiteStructures, lib = SS.lib(), ext = f => ({ pdb: "pdb", gro: "gro", cif: "cif", mmcif: "cif", xyz: "xyz", sdf: "sdf", mol: "sdf", mol2: "mol2", pqr: "pqr" })[f] || "pdb";
      for (const [k, I] of group(lib.items, "structures")) {
        const d = dir(k), rows = []; I.sort((a, b) => (a.added || 0) - (b.added || 0)).forEach(x => { const name = slug(S(x.name).replace(/\.(pdb|gro|cif|xyz|sdf|mol2|pqr|ent)$/i, "")) + "." + ext(x.fmt), large = (x.size || 0) > BIG, p = large ? "" : put(`${d}/structures/${name}`, { sig: x.id, make: () => SS.text(x.id) });
          rows.push(`| ${p ? link(p.split("/").pop(), p.split("/").pop()) : cell(x.name) + " (over 10 MB, not copied)"} | ${x.atoms ? big(x.atoms) : ""} | ${cell(arr(x.ligs).join(", "))} | ${cell(x.notes)} |`); if (p) at.set(x.id, p); });
        file(k, "Structures", "Structures", put(`${d}/structures/README.md`, md(["# Structures", "", "| File | Atoms | Ligands | Notes |", "|---|---|---|---|", ...rows])), n(I.length, "structure")); count(k, "structures", I.length);
      }
      for (const [k, I] of group(lib.preps, "preps")) I.sort((a, b) => (a.added || 0) - (b.added || 0)).forEach(x => {
        /* the folder of one preparation: the structure, what is in the region, and the input of every program */
        let d = `${dir(k)}/qmmm/${slug(x.name)}`, i = 2; while ([...out.keys()].some(p => p.startsWith(d.toLowerCase() + "/"))) d = `${dir(k)}/qmmm/${slug(x.name)}-${i++}`;
        const s = obj(x.sum), sig = fnv(JSON.stringify([V, x.sid, x.name, x.notes, x.region, x.opts])); let made = null; const all = () => made = made || inputs(x), names = ["README.md", "structure.pdb", "cp2k_qmmm.inc", "qmmm.mdp", "qmmm.ndx", "amber_qmmm.in", "orca_qmmm.inp", "gaussian_oniom.gjf", "selections.txt", "qm_region.xyz", "cuts.csv"];
        names.forEach(f => put(`${d}/${f}`, { sig, make: async () => (await all())[f] || null })); file(k, "QM/MM", one(x.name), `${d}/README.md`, [s.qm ? n(s.qm, "QM atom") : "", s.qm ? `charge ${s.q > 0 ? "+" : ""}${s.q || 0}` : ""].filter(Boolean).join(", ")); count(k, "QM/MM preparations", 1);
      });
    }

    if (on("data")) {
      const hp = obj(read("hpctracker.v1"));
      for (const [k, I] of group(arr(hp.jobs).filter(ok), "jobs")) { I.sort((a, b) => (a.submitted || a.added || 0) - (b.submitted || b.added || 0) || (S(a.id) < S(b.id) ? -1 : 1)); file(k, "Calculations", "Calculations", put(`${dir(k)}/calculations/calculations.csv`, csv(["name", "job_id", "status", "project", "hpc_project", "cluster", "software", "type", "segment", "nodes", "cores", "gpus", "submitted", "started", "ended", "walltime_h", "done", "target", "unit", "path", "notes"], I.map(j => [j.name, j.jobid, j.status, j.proj, j.hpc, j.cluster, j.soft, j.type, j.seg, j.nodes, j.cores, j.gpus, iso(j.submitted), iso(j.start), iso(j.end), j.wall, j.done, j.target, j.unit, j.path, j.notes]))), n(I.length, "calculation")); count(k, "calculations", I.length); }
      for (const [k, I] of group(L("benchlog.v1", "runs"), "runs")) { I.sort((a, b) => S(a.cluster).localeCompare(S(b.cluster)) || S(a.part).localeCompare(S(b.part)) || S(a.soft).localeCompare(S(b.soft)) || (a.atoms || 0) - (b.atoms || 0) || (a.nodes || 0) - (b.nodes || 0) || (b.perf || 0) - (a.perf || 0) || (S(a.id) < S(b.id) ? -1 : 1)); file(k, "Calculations", "Benchmarks", put(`${dir(k)}/calculations/benchmarks.csv`, csv(["system", "atoms", "qm_atoms", "timestep_fs", "software", "version", "cluster", "partition", "nodes", "cores", "gpus", "mpi_ranks", "omp_threads", "ns_per_day", "steps_per_day", "date", "flags", "project", "path", "notes"], I.map(r => [r.sys, r.atoms, r.qm, r.dt, r.soft, r.ver, r.cluster, r.part, r.nodes, r.cores, r.gpus, r.ranks, r.omp, r.unit === "steps" ? "" : r.perf, r.unit === "steps" ? r.perf : "", r.date, r.flags, r.proj, r.path, r.notes]))), n(I.length, "run")); count(k, "benchmarks", I.length); }
      for (const [k, I] of group(L("assays.v1", "assays"), "assays")) I.sort((a, b) => (a.created || 0) - (b.created || 0)).forEach(a => { const d = dir(k), reps = Math.max(1, Math.min(24, Math.round(+a.reps) || 1)), off = new Set(arr(a.off)), base = `${d}/assays/${slug(a.title || "Assay")}`, f = obj(a.fit), xs = arr(a.rows).filter(Array.isArray), c = put(base + ".csv", csv([`x (${S(a.xu)})`, ...Array.from({ length: reps }, (_, i) => `y${i + 1} (${S(a.yu)})`), "used"], xs.map((r, i) => [...Array.from({ length: reps + 1 }, (_, j) => r[j] ?? ""), off.has(i) ? "no" : "yes"])));
        file(k, "Assays", one(a.title) || "Assay", put(base + ".md", md([`# ${one(a.title) || "Assay"}`, "", `Model: ${(MODEL[a.model] || [S(a.model)])[0]}. Data: ${link(c.split("/").pop(), c.split("/").pop())}.`, "", arr(f.p).length ? ["Fit: " + arr(f.p).map((v, i) => `${(MODEL[a.model] || [])[i + 1] || "p" + (i + 1)} = ${v}${arr(f.se)[i] != null ? ` ± ${arr(f.se)[i]}` : ""}`).join(", ") + (f.r2 != null ? `. R² = ${f.r2}` : "") + ".", ""] : null, S(a.notes)]))); count(k, "assays", 1); });
      const mi = obj(read("mech.index")); for (const [k, I] of group(Object.entries(mi).filter(x => ok(x[1])).map(([id, v]) => ({ id, name: S(v.name) || "Scheme", proj: "" })), "schemes")) I.sort((a, b) => S(a.id) < S(b.id) ? -1 : 1).forEach(x => { const svg = read("mech.svg_" + x.id); if (typeof svg === "string" && svg) { file(k, "Schemes", one(x.name), put(`${dir(k)}/schemes/${slug(x.name)}.svg`, svg)); count(k, "schemes", 1); } });
    }

    if (on("lab")) {
      const iv = obj(read("inventory.v1")), B = new Map(arr(iv.boxes).filter(ok).map(b => [b.id, S(b.name)])), I = arr(iv.items).filter(x => ok(x) && !x.archived);
      if (I.length) { I.sort((a, b) => S(a.name).localeCompare(S(b.name)) || (S(a.id) < S(b.id) ? -1 : 1)); file("", "Lab", "Inventory", put("General/inventory.csv", csv(["name", "kind", "cas", "formula", "supplier", "catalog", "lot", "quantity", "unit", "reorder_below", "concentration", "temperature", "location", "box", "position", "received", "opened", "expires", "ghs", "owner", "project", "notes"], I.map(x => [x.name, x.kind, x.cas, x.formula, x.sup, x.cat, x.lot, x.qty, x.unit, x.min, x.conc, x.temp, x.loc, B.get(x.box), x.pos, x.recv, x.opened, x.exp, arr(x.haz).join(" "), x.owner, x.proj, x.notes]))), n(I.length, "item")); count("", "things in the inventory", I.length); }
    }

    /* ---------------------------------------------------------------- the pages that explain it: one for each project, and the list of all */
    const sum = b => Object.entries(b.n).map(([w, m]) => m === 1 ? "1 " + w.replace(/^things/, "thing").replace(/entries$/, "entry").replace(/ies$/, "y").replace(/analyses$/, "analysis").replace(/s$/, "") : `${m} ${w}`).join(", ");
    const where = (x, kind) => at.get(x.id) || "", shown = [];
    for (const [k, b] of [...box].sort((a, c) => a[0] < c[0] ? -1 : 1)) {
      if (!b.files.length && !b.also.length) continue; const d = dir(k), p = W.P.get(k), rel = q => q.startsWith(d + "/") ? q.slice(d.length + 1) : "../".repeat(d.split("/").length) + q, T = [`# ${k ? one(p.name) : "General"}`, "", k ? (p.kw.length ? `Keywords: ${p.kw.join(", ")}` : null) : "What is in no project.", ""];
      if (b.open.length) T.push("## To do", "", ...b.open.sort((x, y) => (x[0] || "9") < (y[0] || "9") ? -1 : 1).map(x => x[1]), ""); if (b.due.length) T.push("## Deadlines", "", ...b.due.sort((x, y) => x[0] < y[0] ? -1 : 1).map(x => x[1]), "");
      const secs = new Map(); b.files.forEach(f => { if (!secs.has(f[0])) secs.set(f[0], []); secs.get(f[0]).push(f); }); secs.forEach((F, s) => T.push(`## ${s}`, "", ...F.map(f => `- ${link(f[1], rel(f[2]))}${f[3] ? `: ${f[3]}` : ""}`), ""));
      if (b.also.length) T.push("## Also part of it", "", ...b.also.map(([x, kind, home]) => { const w = where(x, kind), h = home ? W.P.get(home).name : ""; return `- ${w ? link(one(x.title || x.name || x.sys || x.text).slice(0, 90), rel(w)) : one(x.title || x.name || x.sys || x.text).slice(0, 90)}${h ? `, in ${h}` : ""}`; }).sort(), "");
      put(`${d}/README.md`, md(T)); shown.push([k, d, sum(b)]);
    }
    const pr = shown.filter(x => x[0]); if (pr.length) put("Projects/README.md", md(["# Projects", "", "| Project | What is in it |", "|---|---|", ...pr.sort((a, b) => W.P.get(a[0]).name.localeCompare(W.P.get(b[0]).name)).map(([k, d, s]) => `| ${link(W.P.get(k).name.replace(/\|/g, "\\|"), d.slice(9) + "/README.md")} | ${s} |`), "", box.has("") && box.get("").files.length ? "What is in no project is in [General](../General/README.md)." : null, "", "SciAscent writes these folders from what is in the app, and brings them up to date by itself. If you change a file here, the app leaves it as you made it; what you change does not go back into the app."]));
    return [...out.values()].map(f => f.sig ? { ...f, sig: V + "." + f.sig } : f);
  }

  /* ---------------------------------------------------------------- the files of one QM/MM preparation */
  async function inputs(x) {
    const text = await window.SuiteStructures.text(x.sid); if (!text) return {}; const out = {}; if (text.length <= BIG) out["structure.pdb"] = text;
    const S_ = QMCore(text), O = { numbering: "order", q: "", m: "", tot: "", pad: "5", ecoupl: "GAUSS", alpha: "geom", gmx: "PBE", theory: "DFTB3", qmcut: "10", orca: "PBE0 D4 def2-SVP", move: "12", method: "B3LYP/6-31G(d):UFF", route: "opt nosymm geom=connectivity", nproc: "16", mem: "32GB", chk: "qmmm.chk", link: "H-HC", conn: true, ...obj(x.opts), name: "structure.pdb" };
    S_.setRegion(x.region); S_.update(); if (!S_.qm.size) return out; const cut = r => S_.what(r).replace(/^[A-Z](?![-=])/, c => c.toLowerCase()), lab = i => `${S_.residues[S_.atoms[i].res].label} ${S_.atoms[i].name}`, I = S_.issues(O).filter(i => i.sev !== "info");
    for (const k of S_.kinds) for (const f of S_.files(k, O)) if (f.text.length <= BIG) out[f.name] = f.text;
    out["README.md"] = md([`# ${one(x.name)}`, "", S(x.notes), "", `${S_.qm.size} QM atoms, ${n(S_.links.length, "bond")} cut, charge ${S_.q(O)}, multiplicity ${S_.mult(O)}, ${S_.electrons(O)} electrons. Made from ${one(x.file) || "a structure"} (${big(S_.atoms.length)} atoms${out["structure.pdb"] ? ", `structure.pdb`" : ""}).`, "", "| Residue | In QM | Atoms |", "|---|---|---|", ...[...S_.sel].sort((a, b) => a[0] - b[0]).map(([r, e]) => `| ${cell(S_.residues[r].label)} | ${cell(cut(r))} | ${S_.atomsFor(r, e).length} |`), "",
      S_.links.length ? ["## Bonds that are cut", "", "| QM atom | MM atom | Length (Å) | |", "|---|---|---|---|", ...S_.links.map(l => `| ${cell(lab(l.q))} | ${cell(lab(l.m))} | ${l.d.toFixed(2)} | ${cell(l.msg)} |`), ""] : null, I.length ? ["## To check", "", ...I.map(i => `- ${i.text}`), ""] : null,
      "## Files", "", "| Program | File |", "|---|---|", "| CP2K | `cp2k_qmmm.inc`: the &QMMM section |", "| GROMACS with CP2K | `qmmm.mdp` and `qmmm.ndx` |", "| Amber (sander) | `amber_qmmm.in` |", "| ORCA | `orca_qmmm.inp` |", out["gaussian_oniom.gjf"] ? "| Gaussian ONIOM | `gaussian_oniom.gjf` |" : null, "| VMD, PyMOL | `selections.txt` |", "", O.numbering === "serial" ? "Atoms are numbered by the serial numbers of the PDB file." : "Atoms are numbered in the order of the file: the topology has to have the same order."]);
    return out;
  }

  window.SuiteWork = { KINDS, build, folder, slug };
/*@include qmcore.js*/
})();
