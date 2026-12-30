#!/usr/bin/env node
/* the recordings behind three-dimensional sound (FLAC, 5 MB that nothing can compress), which no page here plays: their places in the browser's
   resource file stay, empty. The file: version, encoding, number of entries, of aliases; then id and offset of each entry, one more for the end

     node desktop/quiet.mjs FILE        does it to a resources.pak on its own, for a test on another system */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export function quiet(file) {
  const b = fs.readFileSync(file); if (b.readUInt32LE(0) !== 5) throw new Error("resources.pak has another format"); const n = b.readUInt16LE(8), al = b.readUInt16LE(10), head = 12 + 6 * (n + 1) + 4 * al, h = Buffer.from(b.subarray(0, head)), parts = [h]; let at = head;
  for (let i = 0; i <= n; i++) { const p = 12 + 6 * i, o = b.readUInt32LE(p + 2); h.writeUInt32LE(at, p + 2); if (i === n) break; const d = b.subarray(o, b.readUInt32LE(p + 8)); if (d.subarray(0, 4).toString("latin1") === "fLaC") continue; parts.push(d); at += d.length; }
  const out = Buffer.concat(parts); if (out.length !== at) throw new Error("resources.pak: lengths"); fs.writeFileSync(file, out); return b.length - out.length;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(quiet(process.argv[2]) + " bytes less");
