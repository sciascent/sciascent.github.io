/* Reads the text in a picture, on this device. A small worker around Tesseract (tesseract.js-core 6.1.2,
   Apache 2.0): the page posts a picture, the worker answers with its lines and where they are.
   Everything it needs lies beside it; it can reach nothing else (see the first lines). */
"use strict";
["XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "RTCPeerConnection"].forEach(k => { try { Object.defineProperty(self, k, { value: undefined }); } catch (e) { /* not there */ } });
const bring = self.fetch.bind(self);
self.fetch = () => Promise.reject(new Error("no network here"));

async function gz(name) {
  const r = await bring(new URL(name + ".gz", self.location.href), { cache: "force-cache" });
  if (!r.ok) throw new Error(name + " is missing");
  let b = await r.arrayBuffer(); const h = new Uint8Array(b, 0, 2);
  /* some servers unpack .gz files on the way */
  if (h[0] === 0x1f && h[1] === 0x8b) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return new Uint8Array(b);
}
let core = null; const langs = new Set();
let tell = () => {};
async function start() {
  if (core) return core;
  if (typeof WebAssembly !== "object" || typeof DecompressionStream !== "function") throw new Error("old");
  importScripts("tesseract.js");
  const wasmBinary = await gz("tesseract.wasm"); tell(.12);
  core = await self.TesseractCore({ wasmBinary, print() {}, printErr() {}, TesseractProgress: p => tell(.3 + .7 * p / 100) });
  return core;
}
async function read(buf, lang) {
  const T = await start();
  for (const l of lang.split("+")) if (!langs.has(l)) { T.FS.writeFile(l + ".traineddata", await gz(l)); langs.add(l); }
  tell(.3);
  const api = new T.TessBaseAPI();
  try {
    if (api.Init(null, lang) === -1) throw new Error("could not start");
    api.SetPageSegMode(3);
    T.FS.writeFile("/input", new Uint8Array(buf)); api.SetImageFile(1, 0);
    if (api.Recognize(null) !== 0) throw new Error("could not read it");
    /* word rows of the table: level page block par line word left top width height conf text */
    const out = [], at = new Map();
    for (const row of api.GetTSVText(0).split("\n")) {
      const c = row.split("\t"); if (c[0] !== "5" || !c[11] || !c[11].trim()) continue;
      const k = c[2] + "." + c[3] + "." + c[4], x = +c[6], y = +c[7], w = +c[8], h = +c[9], conf = +c[10];
      let l = at.get(k); if (!l) { l = { x, y, r: x + w, b: y + h, block: +c[2], par: c[2] + "." + c[3], words: [], hs: [] }; at.set(k, l); out.push(l); }
      l.words.push([c[11], conf]); l.hs.push(h); l.x = Math.min(l.x, x); l.y = Math.min(l.y, y); l.r = Math.max(l.r, x + w); l.b = Math.max(l.b, y + h);
    }
    return out.map(l => { l.hs.sort((a, b) => a - b); return { text: l.words.map(w => w[0]).join(" "), conf: l.words.reduce((s, w) => s + w[1], 0) / l.words.length, x: l.x, y: l.y, w: l.r - l.x, h: l.b - l.y, size: l.hs[l.hs.length >> 1], block: l.block, par: l.par }; });
  } finally { try { api.End(); T.destroy(api); T.FS.unlink("/input"); } catch (e) { /* gone */ } }
}
self.onmessage = async e => {
  const { id, buf, lang } = e.data; tell = p => self.postMessage({ id, p });
  try { self.postMessage({ id, lines: await read(buf, lang) }); }
  catch (x) { self.postMessage({ id, error: String(x && x.message || x) }); }
};
