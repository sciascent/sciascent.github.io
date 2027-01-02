/* Keeps the whole app on the device, so that it opens at once and without a network. web/stage.py writes the version and the list of files.

   All files of a version are fetched together, 10 MB, before it is used, and an app shows one version only, never half of the next: a page and
   the scripts beside it must fit each other and the data. A new version waits until the person takes it ("go", web.js) or until the app
   is started again. Lookups on other sites and everything else on this one go past it. */
"use strict";
const VERSION = "5.10.0-304236f6", CACHE = "sciascent-app-" + VERSION, FILES = ["LICENSE.txt", "THIRD_PARTY_NOTICES.txt", "control-center.html", "fonts/OFL-IBMPlex.txt", "fonts/plex-mono-latin-400.woff2", "fonts/plex-mono-latin-500.woff2", "fonts/plex-sans-greek-400.woff2", "fonts/plex-sans-greek-500.woff2", "fonts/plex-sans-greek-600.woff2", "fonts/plex-sans-latin-400.woff2", "fonts/plex-sans-latin-500.woff2", "fonts/plex-sans-latin-600.woff2", "fonts/plex-sans-latin-ext-400.woff2", "fonts/plex-sans-latin-ext-500.woff2", "fonts/plex-sans-latin-ext-600.woff2", "hpc-workbench.html", "icons/apple-touch-icon.png", "icons/control-center-192.png", "icons/control-center-512-maskable.png", "icons/control-center-512.png", "icons/hpc-workbench-192.png", "icons/hpc-workbench-512-maskable.png", "icons/hpc-workbench-512.png", "icons/lab-notebook-192.png", "icons/lab-notebook-512-maskable.png", "icons/lab-notebook-512.png", "icons/literature-hub-192.png", "icons/literature-hub-512-maskable.png", "icons/literature-hub-512.png", "icons/paper-kit-192.png", "icons/paper-kit-512-maskable.png", "icons/paper-kit-512.png", "icons/structure-studio-192.png", "icons/structure-studio-512-maskable.png", "icons/structure-studio-512.png", "index.html", "lab-notebook.html", "literature-hub.html", "ocr/eng.gz", "ocr/por.gz", "ocr/tesseract.js", "ocr/tesseract.wasm.gz", "ocr/worker.js", "paper-kit.html", "sciascent.webmanifest", "structure-studio.html", "suite-github.js", "suite-link.js", "suite-photos.js", "suite-structures.js", "suite-theme.js", "suite-work.js"];
const HOME = new URL("./", self.location).href, SET = new Set(FILES);
const get = f => new Request(HOME + f, { cache: "reload", credentials: "same-origin" });
async function fill() { const c = await caches.open(CACHE), have = new Set((await c.keys()).map(r => r.url.slice(HOME.length))), want = FILES.filter(f => !have.has(f)); await Promise.all(want.map(async f => { const r = await fetch(get(f)); if (!r.ok) throw new Error(f + ": " + r.status); await c.put(HOME + f, r); })); }

self.addEventListener("install", e => { e.waitUntil(fill().then(() => { if (!self.registration.active) return self.skipWaiting(); })); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^(sciascent-app-|suites-)/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("message", e => { if (e.data === "go") self.skipWaiting(); else if (e.data === "check") e.waitUntil(fill().catch(() => {})); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url); if (r.method !== "GET" || !u.href.startsWith(HOME)) return;
  const f = u.origin + u.pathname === HOME ? "index.html" : (u.origin + u.pathname).slice(HOME.length); if (!SET.has(f)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(HOME + f)).then(hit => hit || fetch(r)));
});
