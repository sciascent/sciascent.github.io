#!/usr/bin/env node
/* Make the Mac program and its disk image, on any system (no Mac needed).

     node desktop/package-mac.mjs --electron DIR --rcodesign PATH --tools DIR [--name SciAscent.dmg] [--app build/desktop/app-mac] [--out dist]

   DIR is an unpacked electron-vVERSION-darwin-arm64.zip (Macs since 2020) or -darwin-x64.zip (Intel); its SHA-256 is in the npm package
   "electron" of the same version, checksums.json. Unpack it with unzip, which keeps the links in it. Needs what package.mjs needs, and
     rcodesign       cargo install apple-codesign
     --tools         where hfsplus and dmg are (github.com/mozilla/libdmg-hfsplus); and mkfs.hfsplus (hfsprogs), Python with ds_store, mac_alias, fonttools and brotli
   Writes OUT/NAME and leaves the program itself in build/desktop/mac-ARCH.  --no-image stops before the disk image. */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { quiet } from "./quiet.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : process.argv[i + 1]; };
if (process.argv.includes("--help") || !arg("electron")) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^.*\n\/\*/, "")); process.exit(process.argv.includes("--help") ? 0 : 1); }
const load = async p => { const d = path.join(process.env.NODE_PATH || path.join(ROOT, "node_modules"), p); try { return await import(pathToFileURL(createRequire(path.join(d, "x.js")).resolve(p))); } catch (e) { const j = JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8")), x = j.exports?.["."] ?? j.exports ?? j.main, f = typeof x === "string" ? x : x?.import?.default ?? x?.import ?? x?.default ?? j.module ?? j.main; return import(pathToFileURL(path.join(d, f))); } };
const run = (c, ...a) => execFileSync(c, a, { stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1 << 28 }).toString();

const EL = path.join(path.resolve(arg("electron")), "Electron.app"), SRC = path.resolve(arg("app", path.join(ROOT, "build/desktop/app-mac"))), OUT = path.resolve(arg("out", path.join(ROOT, "dist")));
const { version } = JSON.parse(fs.readFileSync(path.join(SRC, "package.json"), "utf8"));
/* which kind of processor it is for, from the header of the program */
const cpu = { 0x0100000c: "arm64", 0x01000007: "x64" }[fs.readFileSync(path.join(EL, "Contents/MacOS/Electron")).readUInt32LE(4)]; if (!cpu) throw new Error("not an Electron for macOS: " + EL);
const DIR = path.join(ROOT, "build/desktop/mac-" + cpu), APP = path.join(DIR, "SciAscent.app"), RES = path.join(APP, "Contents/Resources"), FW = path.join(APP, "Contents/Frameworks/Electron Framework.framework/Versions/A");

/* 1. Electron under our name (mac/bundle.py), without sounds that nobody hears */
fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true }); fs.cpSync(EL, APP, { recursive: true, verbatimSymlinks: true });
run("python3", path.join(HERE, "mac/bundle.py"), APP, "--version", version); quiet(path.join(FW, "Resources/resources.pak"));
/* drawing in 3D without a graphics processor: every Mac that this Electron runs on has one, and nothing looks for this before that has failed */
for (const f of ["libvk_swiftshader.dylib", "vk_swiftshader_icd.json"]) fs.rmSync(path.join(FW, "Libraries", f), { force: true });
fs.copyFileSync(path.join(path.dirname(EL), "LICENSE"), path.join(RES, "LICENSE.electron.txt")); fs.copyFileSync(path.join(path.dirname(EL), "LICENSES.chromium.html"), path.join(RES, "LICENSES.chromium.html"));

/* 2. our program in one file */
const asar = await load("@electron/asar"); await (asar.createPackage ?? asar.default.createPackage)(SRC, path.join(RES, "app.asar"));

/* 3. what this program never does is switched off in it for good. Cookies are not encrypted, unlike on Windows: there are none here, and the
   Mac would ask for the Keychain at the first start. Only the key for GitHub uses it, once there is one */
const F = await load("@electron/fuses"), fx = F.flipFuses ? F : F.default, O = fx.FuseV1Options;
await fx.flipFuses(APP, { version: fx.FuseVersion.V1, [O.RunAsNode]: false, [O.EnableCookieEncryption]: false, [O.EnableNodeOptionsEnvironmentVariable]: false, [O.EnableNodeCliInspectArguments]: false, [O.OnlyLoadAppFromAsar]: true, [O.GrantFileProtocolExtraPrivileges]: false });

/* 4. the signature. Without a certificate of Apple it says nothing about who made it, only that nothing was changed since ("ad hoc"), but a Mac
   starts no program without one, and one that is broken cannot be let through in the settings either. So this comes last */
execFileSync(arg("rcodesign", "rcodesign"), ["sign", APP], { stdio: "pipe", maxBuffer: 1 << 28 });          /* what it says is in the error if it fails */
console.log(run("python3", path.join(HERE, "mac/check.py"), APP).trim());

/* 5. the disk image */
if (!process.argv.includes("--no-image")) {
  const to = path.join(OUT, arg("name", cpu === "arm64" ? "SciAscent.dmg" : "SciAscent-Intel.dmg")); fs.mkdirSync(OUT, { recursive: true });
  run("python3", path.join(HERE, "mac/dmg.py"), APP, to, "--tools", arg("tools", ""));
  const mb = fs.statSync(to).size / 1048576; console.log(to, mb.toFixed(1) + " MiB" + (mb >= 100 ? ", too large for a file in a GitHub repository (100 MiB)" : ""));
}
