<p align="center"><a href="https://sciascent.github.io/"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/img/brand/sciascent-logo.svg"><img src="assets/img/brand/sciascent-logo-light.svg" alt="SciAscent" width="420"></picture></a></p>

<p align="center">A research app for Android, iPhone, iPad, Windows and Mac, for computational and experimental (bio)chemistry.<br>
<b><a href="https://sciascent.github.io/">Website</a></b> &nbsp; <b><a href="https://sciascent.github.io/demo/">Live demo</a></b> &nbsp; <b><a href="https://sciascent.github.io/guide/">Guide</a></b></p>

<p align="center"><a href="https://sciascent.github.io/demo/"><img src="screenshots/project-map.png" alt="The project map, with invented projects" width="720"></a></p>

SciAscent is a lab notebook, a literature hub, a workbench (HPC jobs on one side, the bench on the other), a structure studio and a paper kit, tied together by Main, the screen it opens on. It works offline, needs no account and keeps your data on your own devices.

| Download | |
| --- | --- |
| [SciAscent.apk](https://github.com/sciascent/sciascent.github.io/releases/latest/download/SciAscent.apk) | Android 8.0 or newer |
| [SciAscent-Setup.exe](https://github.com/sciascent/sciascent.github.io/releases/latest/download/SciAscent-Setup.exe) | Windows 10 or 11, 64-bit |
| [SciAscent.dmg](https://github.com/sciascent/sciascent.github.io/releases/latest/download/SciAscent.dmg) | macOS 13 or newer, Apple chip |
| [SciAscent-Intel.dmg](https://github.com/sciascent/sciascent.github.io/releases/latest/download/SciAscent-Intel.dmg) | macOS 13 or newer, Intel |
| [sciascent.github.io/app](https://sciascent.github.io/app/) | iPhone and iPad, iOS 16.4 or newer: open it in Safari and add it to the Home Screen |
| [sciascent_hpc.py](sciascent_hpc.py), [sciascent_bench.py](sciascent_bench.py) | optional scripts for Slurm clusters: jobs and hours, benchmarks |

How to install it, and what to do if Windows, macOS or an antivirus stops the file, is in the [guide](https://sciascent.github.io/guide/#installation).

## Is it safe?

- **Who makes it.** One person, [Alexandre V. Pinto](https://arvpinto.github.io/), a computational chemist.
- **What it can reach.** Crossref, OpenAlex, RCSB PDB, UniProt, AlphaFold DB and PubChem, for lookups, GitHub if you connect it, and a small relay that takes a problem report when you press Send. Once a day it reads `version.json` from this website, to tell you about a new version; that can be switched off. The pages of the app carry a rule that makes the browser engine refuse every other address (`CONNECT` in [build.py](source/build.py)). There is no account and no tracking, and your work is never on a server of mine.
- **Where your data is.** On your device, with backups in your own Documents folder. On Android the phone's own cloud backup, if you use it, may include it, as with other apps.
- **Why there are warnings.** SciAscent is not in the app stores, and its files are not signed with paid certificates. So Android, Windows and macOS say that they do not know the maker. [More about that](https://sciascent.github.io/guide/#warnings).
- **What `SHA256SUMS.txt` is for.** It lists the fingerprint of each download. If your file has the same one, it is the original, complete and unchanged. [How to compare](https://sciascent.github.io/guide/#checksum).
- **Something does not work?** Press *Report a problem* in the app, at the end of Settings. It goes to a private list; [the relay](source/relay/worker.js) that puts it there is part of the source. For a weakness in security see [SECURITY.md](SECURITY.md).

## What is here

| Folder | |
| --- | --- |
| `source/` | the source of the apps and how to build them ([BUILD.md](source/BUILD.md)) |
| `index.html`, `guide/`, `_layouts/`, `_includes/`, `assets/` | the website, built by GitHub Pages |
| `demo/` | the live demo: the app itself with invented data, written by `source/tools/web_demo.py` |
| `app/` | the web app for iPhone and iPad, written by `source/web/stage.py`. Its address must not change: an installed app belongs to it |
| `screenshots/` | the pictures of the guide and of this page |
| `version.json` | the newest version, which the apps read once a day; written by `source/tools/release.sh` |

## Licence

MIT, see [LICENSE](LICENSE). Parts by others keep their own licences: [THIRD_PARTY_NOTICES.md](source/src/static/THIRD_PARTY_NOTICES.md).
