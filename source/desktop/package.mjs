#!/usr/bin/env node
/* Make the Windows program and its installer, on any system (no Wine, no Windows needed).

     node desktop/package.mjs --electron DIR [--makensis PATH] [--app build/desktop/app] [--out dist]

   DIR is an unpacked electron-vVERSION-win32-x64.zip (github.com/electron/electron/releases); its SHA-256 is in the npm package
   "electron" of the same version, checksums.json. Needs, in a folder NODE_PATH points to or above this one:
     npm install resedit@2 @electron/asar @electron/fuses
   Writes OUT/SciAscent-Setup.exe and leaves the program itself in build/desktop/win.  --no-installer stops before the installer. */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { quiet } from "./quiet.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : process.argv[i + 1]; };
if (process.argv.includes("--help") || !arg("electron")) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^.*\n\/\*/, "")); process.exit(process.argv.includes("--help") ? 0 : 1); }
const from = p => { const q = createRequire(path.join(process.env.NODE_PATH || ROOT, "x.js")); return import(pathToFileURL(q.resolve(p))); };
const dirOf = p => { let d = process.env.NODE_PATH || path.join(ROOT, "node_modules"); return path.join(d, p); };
const load = async p => { try { return await from(p); } catch (e) { const j = JSON.parse(fs.readFileSync(path.join(dirOf(p), "package.json"), "utf8")), x = j.exports?.["."] ?? j.exports ?? j.main, f = typeof x === "string" ? x : x?.import?.default ?? x?.import ?? x?.default ?? j.module ?? j.main; return import(pathToFileURL(path.join(dirOf(p), f))); } };

const EL = path.resolve(arg("electron")), APP = path.resolve(arg("app", path.join(ROOT, "build/desktop/app"))), OUT = path.resolve(arg("out", path.join(ROOT, "dist"))), WIN = path.join(ROOT, "build/desktop/win"), EXE = path.join(WIN, "SciAscent.exe");
const { version } = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8")), four = version.split(".").concat("0").slice(0, 4).map(Number);

/* 1. Electron, with the languages of its few own texts that are likely to be needed */
fs.rmSync(WIN, { recursive: true, force: true }); fs.cpSync(EL, WIN, { recursive: true }); fs.renameSync(path.join(WIN, "electron.exe"), EXE);
for (const f of fs.readdirSync(path.join(WIN, "locales"))) if (!/^(en-US|en-GB|pt-PT|pt-BR|es|fr|de|it)\.pak$/.test(f)) fs.rmSync(path.join(WIN, "locales", f));
/* the compiler for WebGPU, which nothing here uses (it is switched off in main.js): a quarter of what is not the program itself */
fs.rmSync(path.join(WIN, "dxcompiler.dll"), { force: true });
fs.rmSync(path.join(WIN, "resources/default_app.asar"), { force: true }); fs.renameSync(path.join(WIN, "LICENSE"), path.join(WIN, "LICENSE.electron.txt")); fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(WIN, "LICENSE.txt"));

/* sounds that nobody hears */
quiet(path.join(WIN, "resources.pak"));

/* 2. our program in one file; the icons beside it, where Windows can read them */
const asar = await load("@electron/asar"); await (asar.createPackage ?? asar.default.createPackage)(APP, path.join(WIN, "resources/app.asar"));
fs.mkdirSync(path.join(WIN, "resources/icons")); for (const f of fs.readdirSync(path.join(APP, "icons"))) if (f.endsWith(".ico") || f === "control-center.png") fs.copyFileSync(path.join(APP, "icons", f), path.join(WIN, "resources/icons", f));

/* 3. its name, version and icon in the .exe */
const RE = await load("resedit"), R = RE.NtExecutable ? RE : RE.default, exe = R.NtExecutable.from(fs.readFileSync(EXE), { ignoreCert: true }), res = R.NtExecutableResource.from(exe);
const ico = R.Data.IconFile.from(fs.readFileSync(path.join(APP, "icons/control-center.ico"))), groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
for (const g of groups) R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map(i => i.data));
const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0], lang = vi.getAllLanguagesForStringValues()[0];
vi.setFileVersion(...four, lang.lang); vi.setProductVersion(...four, lang.lang); vi.removeStringValue(lang, "SquirrelAwareVersion");
vi.setStringValues(lang, { ProductName: "SciAscent", FileDescription: "SciAscent", CompanyName: "SciAscent", InternalName: "SciAscent", OriginalFilename: "SciAscent.exe", LegalCopyright: "MIT licence", FileVersion: version, ProductVersion: version }); vi.outputToResourceEntries(res.entries);
res.outputResource(exe); fs.writeFileSync(EXE, Buffer.from(exe.generate()));

/* 4. what this program never does is switched off in it for good */
const F = await load("@electron/fuses"), fx = F.flipFuses ? F : F.default, O = fx.FuseV1Options;
await fx.flipFuses(EXE, { version: fx.FuseVersion.V1, [O.RunAsNode]: false, [O.EnableCookieEncryption]: true, [O.EnableNodeOptionsEnvironmentVariable]: false, [O.EnableNodeCliInspectArguments]: false, [O.OnlyLoadAppFromAsar]: true, [O.GrantFileProtocolExtraPrivileges]: false });

/* 5. the sum in its header. Windows does not ask for it, but a program without one looks unfinished to an antivirus */
function sum(file) {
  const b = fs.readFileSync(file), at = b.readUInt32LE(60) + 88; b.writeUInt32LE(0, at); const w = new Uint16Array(b.buffer, b.byteOffset, b.length >> 1); let s = 0;
  for (let i = 0; i < w.length; i++) { s += w[i]; s = (s & 0xffff) + (s >>> 16); } if (b.length & 1) { s += b[b.length - 1]; s = (s & 0xffff) + (s >>> 16); }
  b.writeUInt32LE((s + b.length) >>> 0, at); fs.writeFileSync(file, b);
}
sum(EXE);

/* 6. the installer */
if (!process.argv.includes("--no-installer")) {
  fs.mkdirSync(OUT, { recursive: true }); execFileSync("python3", [path.join(HERE, "art.py"), "--out", path.join(ROOT, "build/desktop/art")], { stdio: "inherit" });
  const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
  execFileSync(arg("makensis", "makensis"), ["-V2", "-INPUTCHARSET", "UTF8", `-DVERSION=${version}`, `-DVERSION4=${four.join(".")}`, `-DFROM=${WIN}`, `-DART=${path.join(ROOT, "build/desktop/art")}`, `-DKB=${Math.round(size(WIN) / 1024)}`, `-DOUT=${path.join(OUT, "SciAscent-Setup.exe")}`, path.join(HERE, "installer.nsi")], { stdio: "inherit" });
  sum(path.join(OUT, "SciAscent-Setup.exe"));
  console.log(path.join(OUT, "SciAscent-Setup.exe"), (fs.statSync(path.join(OUT, "SciAscent-Setup.exe")).size / 1048576).toFixed(1) + " MB");
}
