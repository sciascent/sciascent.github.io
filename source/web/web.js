/* SciAscent as a web app, for iPhone and iPad: installed from Safari with "Add to Home Screen". This is what the Java classes are in the
   Android app and main.js in the one for computers. web/stage.py puts it at the end of suite-theme.js, so every page, and every app inside
   one, has it before anything else runs.

   /api/backup/*, /DATE_...   the dated backups. There is no folder that a web app may write to, so they are in a database of the app itself
                              ("suite-backups"). They are for going back to an earlier day; a copy outside the app is the single file that Main
                              saves, or GitHub. Answered here and not in the service worker, so that nothing depends on whether that one runs yet
   files that an app saves    go to the share sheet: Save to Files, AirDrop, Mail. A web app on the Home Screen has no downloads
   links to other sites       open in the browser, also from inside an app
   a new version              is fetched while the old one runs, and used when the person says so or at the next start (sw.js)

   Only the installed app gets as far as this (GATE in stage.py says why).

   window.SuiteHost says {app, web: true, installed, here: "iPhone"}: the pages use those words. */
(function () {
  "use strict";
  const W = window, D = document; if (W.SuiteStore && W.SuiteStore.holding) return;
  let top = W; try { if (W.top.document) top = W.top; } catch (e) { /* framed elsewhere */ }
  const outer = top === W, ua = navigator.userAgent, phone = /iPhone|iPod/.test(ua), pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), ios = phone || pad;
  const installed = outer ? navigator.standalone === true || matchMedia("(display-mode: standalone)").matches : !!(top.SuiteHost && top.SuiteHost.installed);
  const here = phone ? "iPhone" : pad ? "iPad" : /Android|Mobile/.test(ua) ? "device" : "computer";
  W.SuiteHost = { app: true, phone: ios, desk: false, web: true, installed, ios, here, device: ios ? { kind: "phone", name: here } : { kind: "browser", name: (/Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Android/.test(ua) ? "Android" : "Computer") + ", browser" } };
  D.documentElement.setAttribute("data-web", ios ? "ios" : "");

  /* ---------------------------------------------------------------- the dated backups: the same small service as serve.py, Backups.java and backups.js */
  const FILE = /^(\d{4}-\d{2}-\d{2})_([a-z0-9-]+)_([a-z0-9-]+?)(?:_(pre-restore))?\.json$/, NAME = /^[a-z0-9][a-z0-9-]{0,47}$/, KEEP = 30, DB = "suite-backups";
  let db = null;
  const open = () => db || (db = new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => { r.result.createObjectStore("list", { keyPath: "file" }).createIndex("suite", "suite"); r.result.createObjectStore("data", { keyPath: "file" }); };
    r.onerror = () => { db = null; no(new Error("The storage of this app cannot be used")); };
    r.onsuccess = () => { const d = r.result; d.onversionchange = d.onclose = () => { try { d.close(); } catch (e) { /* closed */ } db = null; }; ok(d); };
  }));
  const tx = async (mode, fn) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(["list", "data"], mode); let out; const q = fn(t.objectStore("list"), t.objectStore("data")); if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(new Error(t.error && t.error.name === "QuotaExceededError" ? "The storage is full" : "Could not be stored")); }); };
  const through = (data, S) => { const z = new S("gzip"), w = z.writable.getWriter(); w.write(data).catch(() => {}); w.close().catch(() => {}); return new Response(z.readable).arrayBuffer(); }, small = typeof W.CompressionStream === "function";
  const list = async (suite, app) => (await tx("readonly", l => l.index("suite").getAll(suite))).filter(f => !app || f.app === app).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.mtime - a.mtime);
  async function save(suite, app, tag, text) {
    const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-"), file = day + "_" + suite + "_" + app + (tag ? "_" + tag : "") + ".json"; if (!FILE.test(file)) throw new Error("bad suite or app");
    const raw = new TextEncoder().encode(text), data = small ? await through(raw, W.CompressionStream) : raw.buffer;          /* before the transaction, which would not wait for it */
    await tx("readwrite", (l, b) => { l.put({ file, suite, app, tag, date: day, bytes: raw.length, mtime: d.getTime() }); b.put({ file, z: small, data }); });
    const L = (await list(suite, app)).filter(f => (f.tag || "") === tag).slice(KEEP); if (L.length) await tx("readwrite", (l, b) => { L.forEach(f => { l.delete(f.file); b.delete(f.file); }); });
    return { file, bytes: raw.length };
  }
  const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" } }), no = (status, error) => json({ ok: false, error }, status);
  async function answer(u, init) {
    const p = u.pathname, q = u.searchParams, post = String(init && init.method || "GET").toUpperCase() === "POST";
    if (p === "/api/backup/ping") { await open(); return json({ ok: true, dir: "this app", keep: KEEP, relay: false, app: "web" }); }
    if (p === "/api/backup/list") { const s = q.get("suite") || "", a = q.get("app"); return NAME.test(s) && (a == null || NAME.test(a)) ? json({ ok: true, files: (await list(s, a)).map(f => ({ file: f.file, date: f.date, app: f.app, tag: f.tag, bytes: f.bytes, mtime: f.mtime })) }) : no(400, "bad suite or app"); }
    if (p === "/api/backup/save" && post) {
      let j; try { j = JSON.parse(init.body); } catch (e) { return no(400, "not JSON"); } const { suite, app, tag = "", payload } = j || {};
      if (!NAME.test(suite || "") || !NAME.test(app || "") || !["", "pre-restore"].includes(tag) || !payload || typeof payload !== "object" || Array.isArray(payload)) return no(400, "bad suite, app or payload");
      return json({ ok: true, ...await save(suite, app, tag, JSON.stringify(payload)) });
    }
    if (p === "/api/inbox") return json({ ok: true, id: "" });          /* a web app on an iPhone cannot be in the share menu; Import takes what is pasted or picked */
    return no(404, "not found");
  }
  const past = W.fetch;
  W.fetch = function (input, init) {
    let u = null; try { u = new URL(typeof input === "string" ? input : input.url || String(input), D.baseURI); } catch (e) { /* its own error */ }
    if (u && u.origin === self.origin) {
      if (u.pathname.startsWith("/api/")) return answer(u, init).catch(e => no(500, String(e && e.message || e)));
      let name = ""; try { name = decodeURIComponent(u.pathname.slice(1)); } catch (e) { /* no file of ours */ }
      if (FILE.test(name)) return tx("readonly", (l, b) => b.get(name)).then(async x => x ? new Response(x.z ? await through(x.data, W.DecompressionStream) : x.data, { headers: { "Content-Type": "application/json; charset=utf-8" } }) : no(404, "not found")).catch(e => no(500, String(e && e.message || e)));
    }
    return past.apply(this, arguments);
  };

  const say = (msg, tone, act) => { try { top.SuiteKit.notice(msg, null, tone, act); } catch (e) { /* no page around it */ } };

  /* ---------------------------------------------------------------- saving a file. The sheet must come from a tap; if making the file took too long for that, one more is asked for */
  if (ios && installed && navigator.share) {
    const isFile = a => !!a && a.hasAttribute && a.hasAttribute("download") && /^(blob:|data:)/.test(a.href || "");
    const give = (w, f) => w.navigator.share({ files: [f] }).catch(e => { if (e && e.name === "AbortError") return; throw e; });
    const keep = a => {
      const name = a.getAttribute("download") || "download";
      past.call(W, a.href).then(r => r.blob()).then(b => {
        const f = new File([b], name, { type: (b.type || "application/octet-stream").split(";")[0] }); if (navigator.canShare && !navigator.canShare({ files: [f] })) throw new Error("not this kind");
        return give(W, f).catch(() => say(name + " is ready", "ok", { label: "Save", run: () => { give(top, f).catch(() => say("Could not save " + name)); } }));
      }).catch(() => say("Could not save " + name));
    };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (isFile(this)) { keep(this); return; } return click.apply(this, arguments); };
    D.addEventListener("click", e => { const a = e.target && e.target.closest ? e.target.closest("a[download]") : null; if (isFile(a)) { e.preventDefault(); keep(a); } }, true);
  }

  /* a web link without a target would open the site inside the app, or not at all */
  W.addEventListener("click", e => {
    if (e.defaultPrevented || e.button !== 0) return; const a = e.target && e.target.closest ? e.target.closest("a[href]") : null; if (!a || a.hasAttribute("download")) return;
    const t = (a.getAttribute("target") || "").toLowerCase(); if (t && t !== "_self") return; let u; try { u = new URL(a.href); } catch (x) { return; }
    if (!/^https?:$/.test(u.protocol) || u.origin === self.origin) return; e.preventDefault(); W.open(u.href, "_blank", "noopener,noreferrer");
  });
  if (!outer) return;

  /* ---------------------------------------------------------------- the page around everything */
  const s = D.createElement("style"); s.id = "web-app"; s.textContent = "html{-webkit-text-size-adjust:100%}html[data-web] body{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}"; (D.head || D.documentElement).appendChild(s);
  /* the strip with the clock: white on black for the dark colours, and as the system does it for the light ones. Read once, at the start */
  const bar = D.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (bar && W.SuiteTheme && W.SuiteTheme.resolve(W.SuiteTheme.read()) === "light") bar.setAttribute("content", "default");
  /* a page that Safari kept as it was when it was left shows old data */
  W.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  /* when the keyboard goes, the page sometimes stays where the keyboard had pushed it */
  if (ios && W.visualViewport) W.visualViewport.addEventListener("resize", () => { if (W.scrollY && W.visualViewport.height > W.innerHeight - 60) W.scrollTo(0, 0); });
  if (installed && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const main = /\/control-center\.html$/.test(location.pathname), at = k => { try { return +localStorage.getItem(k) || 0; } catch (e) { return 0; } }, mark = k => { try { localStorage.setItem(k, String(Date.now())); } catch (e) { /* full */ } }, DAY = 864e5;
  if ("serviceWorker" in navigator) {
    const sw = navigator.serviceWorker, had = !!sw.controller; let going = false;
    const ready = w => say("A new version of SciAscent is ready", "ok", { label: "Use it", run: () => { going = true; w.postMessage("go"); } });
    sw.addEventListener("controllerchange", () => { if (going) location.reload(); });
    sw.ready.then(r => {
      r.active.postMessage("check");          /* is every file still there? */
      if (r.waiting && had) ready(r.waiting); r.addEventListener("updatefound", () => { const w = r.installing; if (w) w.addEventListener("statechange", () => { if (w.state === "installed" && sw.controller) ready(w); }); });
      let last = Date.now(); D.addEventListener("visibilitychange", () => { if (!D.hidden && Date.now() - last > DAY / 4) { last = Date.now(); r.update().catch(() => {}); } });          /* the app may stay open for weeks */
    }).catch(() => {});
  }
  if (main && installed) W.addEventListener("load", () => setTimeout(() => {
    if (!at("web.first")) return mark("web.first");
    /* the only copy is on this device: say so now and then, once there is something to lose */
    const alone = !(W.SuiteGitHub && W.SuiteGitHub.state()), text = ["researchlog.v1", "paperlib.v1", "controlcenter.v1", "hpctracker.v1", "protocols.v1", "inventory.v1", "assays.v1"].some(k => (localStorage.getItem(k) || "").length > 600);
    if (alone && text && Date.now() - at("web.first") > 3 * DAY && Date.now() - at("controlcenter.lastBundle") > 30 * DAY && Date.now() - at("web.asked") > 7 * DAY) { mark("web.asked"); say("Your work is only on this " + here + ". Keep a copy outside the app", "warn", { label: "How", run: () => { location.hash = "#backup"; } }); }
  }, 2500));
})();
