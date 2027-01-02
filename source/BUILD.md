# SciAscent 5.10.0, source

SciAscent was called Scienista up to version 2.2.0 and SciSerra from 3.0.1 to 3.2.0. This folder rebuilds the pages of SciAscent 5.10.0 and packages them into the Android app, the Windows app, the Mac app and the web app for iPhone and iPad. All show the same pages; only what lies under them differs. The pages of Android and Windows are exactly those of `build.py`; those of the Mac and the iPhone are the same with a few sentences changed and a script added, when they are packaged (`tools/fit.py`). The Android side (the WebView wrapper, the local backup server and the backup store) is taken from the released APK (`SciAscent.apk`, in the guide repository; its Android code is the one of 2.0.0 with the names of the app and its launcher activities changed and, since 3.5.0, the classes in `android/`), so no Android SDK or Gradle is needed; only Python with `cryptography` for signing.

## Layout

| Path | What it is |
| --- | --- |
| `src/shell.html` | template shared by the five suite pages (dock with only the apps that are on, a line between two kinds of them, backup sheet, opening an app at one item) |
| `src/control-center.html` | Main (Today, Projects, Search, Apps, Backup, Settings) |
| `src/glass.css` | the design layer: windows and pop-ups are plain glass everywhere (`--g-*`), bars, buttons, choices and titles carry the light (`--e1`, `--e3`, `--n-*`, set for `data-look='neon'`), landscape backdrop, one pane per list, frosted dock and sheets, row icons, day and week ranges, icons. `build.py` puts it into `suite-theme.js`; `§` stands for `html[data-look]` and `$CARDS` for the card classes listed in `build.py` |
| `src/suite-link.js` | what ties the apps together: the registry, opening any app at one item, search over everything stored, projects and the project in focus, the Connect sheet, which apps are shown and the pop-up of checkboxes that asks (`SuiteApps`), the Apps sheet, and the small window that opens when something is held (`press(css, fn)` says what it offers; without one, a card offers the actions of its ⋮ menu). Its last part ("tidy") keeps screens quiet: it moves a card's icon buttons into one menu (mark a button `data-keep` to leave it in view, a list `data-tap="edit"` to open cards on a tap) and puts search, sorting and drop-downs behind the magnifier |
| `src/lib/merge.js` | putting two versions of the same data together (`SuiteData`, part of `suite-link.js`). `merge(base, mine, theirs)` works by item and by field, so two devices may change the same calculation; every app loads and saves through `load()` and `save()`, which merge as well when the stored copy has changed since the page read it |
| `src/lib/store.js` | storage without the 5 MB that browsers allow for `localStorage` (first part of `suite-theme.js`, so it runs before anything reads what is stored). The apps go on using `localStorage`; when it is half full, the largest texts move to IndexedDB (`suite-text`), a note stays behind under the same key, and a page with moved texts reads them into memory before its scripts run. The comment at the top says how a change survives the app being closed in that moment. Before anything that must not run ahead of the data (a sync that says it has it, a restore that says it is done): `await SuiteStore.settled()` |
| `src/lib/sync.js` | keeping devices in step through GitHub (part of `suite-github.js`): `once()` reads `Sync/` in the repository, merges it with what is here against the version both last agreed on (kept in IndexedDB `suite-sync`), and sends the rest in one commit on exactly the commit it read; if another device was faster it starts again. `HERE_ONLY` in `build.py` lists what belongs to one device and is never sent |
| `src/lib/desk.js` | what only the computer app has in the pages (part of `suite-theme.js`): the strip at the top of the window, dropping and pasting into Import, prompts, the message after a download |
| `src/lib/report.js`, `relay/` | *Report a problem*: the form (part of `suite-link.js`), and the relay that opens an issue in a private repository, a Cloudflare Worker in one file. The app has no key; it knows only the address of the relay, `REPORTS` in `build.py`. How to set it up: `relay/README.md` |
| `desktop/app/` | the computer app itself, for Windows and macOS, on Electron: `main.js` (windows, the pages under `app://sciascent`, menus, permissions, single instance), `backups.js` and `inbox.js` (the same small API the Android side offers), `reminders.js` (tells of what is due while the program is open), `preload.js` (the bridge to the pages), `ask.js` (prompt and confirm) |
| `desktop/stage.py`, `package.mjs`, `quiet.mjs`, `installer.nsi`, `art.py` | put the program folder together, make `SciAscent.exe` out of Electron, leave out parts of it that nothing here uses, and make the installer with its pictures |
| `desktop/package-mac.mjs`, `desktop/mac/` | the same for the Mac: `bundle.py` (names, icon, what macOS asks for and why), `dmg.py` (the disk image and its picture), `check.py` (is the signature whole, and is everything in the image?), `pages.js` (what the pages have on a Mac only) |
| `web/` | the web app for iPhone and iPad: `web.js` (what lies under the pages there), `sw.js` (keeps them on the device), `index.html` (the page that installs it), `stage.py` (puts the folder together), `pictures.py` (its pictures in the guide) |
| `tools/fit.py` | changes the built pages for one kind of device: exact texts, and it stops if one of them is not there any more. The lists are `MAC` in `desktop/stage.py` and `EDITS` in `web/stage.py`; when you change one of those sentences in `src/`, change it there too |
| `src/lib/icons.json` | the icon set (24 px strokes), used as `<i class="i i-name"></i>` |
| `src/lib/asks.js` | `Asks.find(text, {today, dates, subject})`: what an email, a chat or notes ask somebody to do, by the words people ask with in English, Portuguese and Spanish, with the person and the date if they are there. Import shows what it finds with ticks, and the to-dos of the app "To do" are made of what stays ticked. It reads sentences by rules and runs on the device; what it cannot see is a request that is only meant |
| `src/lib/refs.js` | `Refs.parse(text)` reads BibTeX, BibLaTeX, RIS and the .nbib of PubMed, `Refs.fresh()` leaves out what the library has. Used by Papers and by Import |
| `src/lib/remind.js` | reminders (`SuiteRemind`, part of `suite-link.js`): works out what there is to remind of and hands the whole list to the phone or the computer program, which does the rest. See [Reminders](#reminders) |
| `src/lib/update.js` | is there a newer version? Part of Main. See [Updates](#updates) |
| `src/project-map.js` | the network behind the project map and the topic map (`opt.words` and `opt.count` make the difference), its styles in `src/lib/net-map.css`: a force layout drawn on a canvas, which knows nothing about the apps. A focus never disturbs the layout: every node has a spring-driven offset on top of its place, and `arrange()` gives the neighbours of the selected node a place on rings around it. The walk through time works the same way, from the date in each node's `born`. `mapData()` in `control-center.html` turns the stored data into its nodes and links; what belongs to a project is decided in one place, `inside()` (`IN` and the ties), which the project pages use too. What is connected by hand is in the settings, `controlcenter.v1`: `ties` puts an item, a person, a cluster, a tag or a named bubble in a project beside its own, `shared` holds the named bubbles. The map only reports that a node was let go on a project (`drop`); `askConnect()` asks and `retie()` saves, with undo. A new app joins the map with one line in `mapData()` |
| `src/suite-github.js`, `src/repo/` | GitHub, for people who connect it: the private repository SciAscent_Data, backups to and from it, and the job lists in its HPC folder, which `parse()` reads and `merge()` puts into the tracker. `work()` writes the folders `Projects/` and `General/`: it asks `suite-work.js` for the files, compares them with what it wrote last time and sends what changed in one commit; a file somebody changed on GitHub is left alone. `src/repo` holds the files the app places in the repository, with the format of the tables. The key is never in the browser's storage on Android, and no backup file has it |
| `src/suite-work.js` | what is written to those folders: `SuiteWork.build()` turns the stored data into Markdown, CSV, BibTeX, scripts, structures and QM/MM inputs, and `folder()` says where a project goes. The same data always gives the same text |
| `src/suite-structures.js` | the structures that are kept: their text in IndexedDB, compressed, apart from the list (`structlib.v1`), one backup file each |
| `src/lib/molkit.js`, `molstage.js`, `molstage.css` | what the viewer and QM/MM share. `MolKit` reads files, selects in words, finds neighbours, contacts and the best superposition; `molstage` draws layers with 3Dmol.js, with a camera that fits what is looked at and cuts away what is in front, everything fingers, mouse and keys do (turn, move, zoom, centre, pick, hold; 3Dmol's own handling is off), and the panels |
| `src/lib/ribbon.js` | the backbone as smooth ribbons, for `molstage`: `Ribbon.path()` finds the curve and how the ribbon lies, `Ribbon.draw()` makes the surfaces and gives them to 3Dmol.js |
| `tools/mollight.py` | the light on the structures: `build.py` changes the shaders of 3Dmol.js on the way into the page and stops if the library is not the one it knows |
| `src/lib/plotlive.js` | the live examples of the plot guide: axes, fits and tests, and one short description for each of the 37 plots (the comment at the top says how to write one) |
| `src/lib/qmcore.js` | the chemistry of a QM/MM region, without a page: charges, electrons, cuts and what is wrong with them, and the input files. `suite-work.js` uses it too |
| `src/lib/bench.js` | what benchmarks say about how to run something, for Benchmarks and Main: `Bench.study()` sorts them into cells that can be compared (partition, program, size) with the best of each number of nodes, `Bench.estimate()` works out the same for a system of any size |
| `src/lib/motion.js` | a new screen is there in the next picture and only settles in (`build.py` puts it in `suite-theme.js`, as `SuiteMotion`): one short fade, never a delay, nothing that slides, and no script that waits for it. Also: a finger leaves no ring behind (`data-touch`) |
| `src/lib/groups.js` | lists in groups that open and close, for every app (`build.py` puts it in `suite-link.js`, as `Groups`). `Groups.fold(key, {...})` makes one: `html()` draws it, `bar()` is the line above it that says how it is grouped; a new list needs its `ways` of grouping and what a line says. `Groups.similar` groups by similar names (what varies between names, such as replica numbers, is found by comparing them). Main uses it through `foldRows()`, for the rows of a card, in several levels |
| `src/suite-photos.js` | photos in the research log: made smaller and stripped of place and camera on the way in, kept in IndexedDB apart from the text, one backup file each, with the form field and the full-screen viewer |
| `src/import.js`, `src/vendor/ocr/` | Import: `ImportKit` reads the text in a picture (Tesseract as WebAssembly in `ocr/worker.js`, English and Portuguese, about 5 MB, all on the device), works out what a text, link or picture is about, and fills the form of the kind the user picks. The sheets are in `control-center.html` (`openImport`, `checkInbox`). A new kind needs a score in `look()`, its fields in `fill()` and a line in `CAP_ALL` |
| `src/suite-theme.js` | palettes, a gradient of one's own (`ownPalette()` makes a whole palette out of three colours and keeps text readable), the ridges of the backdrop (`RIDGES`, `land()`), fonts, privacy layer (offline mode, per-service switches, lookup log), backup encryption, Android bridge |
| `src/lib/app-kit.css`, `app-kit.js`, `steps.js` | shared styles and helpers pulled into the apps with `/*@include ...*/` |
| `src/apps/<suite>/<app>.html` | one file per app |
| `src/plots_lab/*.py` | the six Lab data scripts of the plot guide (each runs on its own and saves a 600 dpi PNG) |
| `src/static/` | web manifests, web icons, service worker, notices |
| `src/fonts/`, `src/vendor/` | bundled fonts (IBM Plex Sans and Mono, OFL), 3Dmol.js and the text recogniser |
| `android/` | the Java classes added to the Android side: `OneApp` (Main and the suites as screens of one task, and where Back leads), `ShareActivity` (the entry in the share menu), `Inbox` (keeps a share until the page has taken it), `Camera`, and for reminders and updates `Phone` (what the pages see of both, `window.SuitesPhone`), `Remind`, `Updater`, `NoticeReceiver` and `NoticeActivity`; `hooks.py` fits them into the disassembled app. `android/wrapper/` has the other classes of the app, read back from the APK, so that all of it can be read |
| `build.py` | builds `dist/site` |
| `tools/apk.py` | swaps the new site, icons and version into a released SciAscent APK and writes an unsigned, aligned APK |
| `tools/release.sh` | makes the release on GitHub with the four apps, writes `version.json`, and then sends the site |
| `tools/finish.py` | the last step of a release where the key is: signs the unsigned app with it and writes the checksums |
| `tools/sign_apk.py` | signs the APK (v2) with a passwordless key pair, or creates one |
| `src/lib/suite-marks.json`, `tools/marks.py` | the five suite marks: each suite's object as the snow-capped summit of the logo's range, with the range's colours. Used by the launcher icons, the Apps sheet and Main's Apps view (`SuiteLink.mark(id)`). `marks.py` draws them and the ascent line of every mountain, the ones on the project map and in the backdrop included (needs shapely) |
| `src/lib/logo.json` | the logo as paths: the flask and its snow line, the range below, and the ascent line that climbs it (`route`, `cut`, `hubRoute` and `landRoute`, written by `tools/marks.py`). `build.py` puts it in the pages, `tools/icons.py` in the launcher icon |
| `brand/`, `tools/brand.py` | the logo and the suite marks as SVG and PNG (for dark and light backgrounds and in one colour) and the script that writes them |
| `tools/icons.py` | renders the launcher and web icons from the logo and the suite marks (`--preview` for a contact sheet, `--one-colour` for ranges in the logo's colours) |
| `tools/scheme_shots.py` | phone screenshots of one page in every colour scheme, with a contact sheet |
| `tools/serve.py` | serves `dist/site` with a mock of the app's backup API and share inbox, for testing in a desktop browser |
| `tools/seed.py`, `tools/screenshots.py` | demo data and every screenshot in the guide, plus its link preview image |
| `tools/data/1HVR.pdb` | PDB entry 1HVR, used for the structure viewer and QM/MM screenshots, and in the demo of the website |
| `tools/web_demo.py` | the live demo of the website: the pages of `build.py` with the demo data of `seed.py`, written to `../demo` |
| `tools/check.py` | opens every app and reports console errors |
| `tests/` | calculator, assay (against SciPy), protocol, inventory, privacy, backup, structure, GitHub, cross-app link and storage-fuzz tests, and `test_tidy.py`, which checks that every action of every card can still be reached |

Suites and apps are set in `SUITES` at the top of `build.py`, the line that describes each in `ABOUT`, and the ones that cannot be switched off, with the reason, in `MUST`; the allowed lookup hosts are in `CONNECT` there (they become the pages' content security policy).

## Build and package

```bash
python build.py                                              # writes dist/site
python tools/marks.py                                        # only if you change a suite mark or the ascent line (needs shapely)
python tools/icons.py --out build/icons-clear --transparent  # only if you change the icons or the logo, then copy
                                                             # build/icons-clear/web/ to src/static/icons/
python tools/brand.py --out brand                            # only if you change the logo (needs fonttools and brotli)
python tools/apk.py --base SciAscent.apk --site dist/site --version 5.10.0 --code 51000 \
    --out dist/SciAscent-unsigned.apk      # with new icons, add: --icons build/icons-clear/android
```

Raise `--version` and `--code` for every release (the code must be above the installed one). 5.10.0 is code 51000. The version of all apps is `VERSION` in `build.py`. For a release, make all four, so that every device has the same: this one, the [Windows app](#the-windows-app), the [Mac app](#the-mac-app) and the [web app](#the-web-app-for-iphone-and-ipad).

The Android code (`classes.dex`) comes with the base APK. To change a string in it, disassemble it with Apktool (`apktool d -r`), edit the `.smali` files, reassemble (`apktool b`) and pass the new `classes.dex` with `--dex`.

`hpc/` has the two scripts for clusters. They are not part of the app; the guide offers them for download. Each is a file of its own, so the code for the key, for GitHub and for Slurm stands in both, and `tests/test_bench.py` checks that it is the same.

The classes in `android/` are already in the released APK. After changing one, compile it against an `android.jar` (API 34) and the app's own classes (`d2j-dex2jar` turns `classes.dex` into a jar), make a dex of it (`d2j-jar2dex`, or `d8`), disassemble that and copy its `.smali` files over those of the app, run `python android/hooks.py` on the same folder (it changes nothing that is already in place), reassemble, and package with `--dex`. A base APK from before 3.5.0 also needs `--share`, which adds the share entry to the manifest, one from before 3.7.0 `--storage`, the storage permission of Android 9 and earlier, and one from before 5.10.0 `--notices`, the permissions, the receiver and the activity of reminders and updates. `BackupFolder` decides where copies of the backups go (Documents, the home folder, Downloads) and moves those of earlier versions; `Keep` holds the key for GitHub in the folder Android leaves out of phone backups. `tests/test_android.py` takes the classes out of a built APK and runs them on a computer, with stand-ins for the few Android classes they use (`android/test`). `Inbox` is plain Java, so it runs and can be tested without a phone.

**One app.** Main and the suites are one task with one icon and one card among the recent apps. Each suite still has an activity and a WebView of its own, so that it is as it was left when one comes back to it; `OneApp` brings the one that is there to the front instead of starting it again, keeps the way back, and clears away the cards of earlier versions, in which every suite was a task with its own icon (released up to 4.1.0). In the manifest only `.SummitActivity` is in the launcher; the other five share its name, icon and `taskAffinity`, are not exported, and all are `singleTop` (`singleTask` would throw away the open suites whenever Main comes to the front). `tools/apk.py --one-app` makes that out of a base APK from before.

Some launchers keep the name and icon they stored for an entry after an update. 3.1.0 renamed its launcher activities for that reason (`.LabNotebookActivity` became `.NotebookActivity`, and so on), two of them once more in 3.1.1 and 3.1.2, whose stored icons outlived the change to transparent icons, and 3.3.0 all six for the new name and the ascent line (`.SummitActivity`, `.LogbookActivity`, `.ReadingActivity`, `.WorkshopActivity`, `.MoleculesActivity` and `.WritingActivity`). A renamed activity is a new entry, so nothing stored can be shown for it. To do it again, rename the classes in the `.smali` files and pass `--component .Old=.New` for each; icons placed on the home screen then have to be added again.

<a id="reminders"></a>**Reminders.** `remind.js` makes a list of at most 60 mornings and the running timers, `[{id, at, kind, title, text, open}]`, whenever something changes, and hands over all of it. `Remind` keeps it in the folder Android leaves out of phone backups, and gives only the next one to `AlarmManager`: a timer as an alarm clock, which Android rings on the minute even when the phone lies still, a morning as an exact alarm where that is allowed. `NoticeReceiver` shows what is due and sets the next one, also after a restart and after an update, when Android has forgotten it. Android 13 and newer ask the person once whether the app may show notifications; `remind.js` asks for it when reminders are switched on or the first timer starts. A tap opens Main at `#open=<page>`, which goes on to the app. On a computer `desktop/app/reminders.js` does the same while the program is open. A web app has no such thing without a server that sends it messages, so on the iPhone and in the demo `SuiteRemind.can()` is false and nothing of it is shown.

<a id="updates"></a>**Updates.** Once a day Main reads `https://sciascent.github.io/version.json`, which has the version, the SHA-256 and the size of each of the four files; `tools/release.sh` writes it, and a file that did not change keeps its version. If the app's own file is newer than the app, Main says so. On a phone `Updater` fetches `SciAscent.apk` of that version from the releases (the address is made in Java, from the number only), compares the SHA-256 and hands the file to Android, which asks the person each time and refuses a file with another key. Windows and macOS only get the address opened in the browser: a program that fetches and starts installers is what antivirus programs look for, and macOS would put it in quarantine all the same. The switch is in Settings, Privacy (`updates` in `SERVICES`, `suite-theme.js`).

The launcher icons are transparent since 3.1.1. Android's adaptive format needs an opaque background, so they are ordinary icons: some launchers show them as they are, others put them on a white plate, and themed (tinted) icons are not available. To go back to icons on a dark field, which look the same on every launcher, draw them with `tools/icons.py --out build/icons` and package them with `--icons build/icons/android --icon-style adaptive`.

The file is always called `SciAscent.apk`, so the download link, which leads to the newest release on GitHub, does not change between versions; the version is in Main's Settings.

## The Windows app

It is made on any system, without Windows or Wine. It needs Python with Pillow, Node, NSIS (`makensis`, 3.x), three npm packages and Electron for Windows:

```bash
npm install --prefix build/node resedit@2 @electron/asar @electron/fuses
# electron-v45.8.3-win32-x64.zip from github.com/electron/electron/releases, unpacked to build/electron
# (its SHA-256 is in checksums.json of the npm package electron@45.8.3)
python build.py && python desktop/stage.py                   # writes build/desktop/app
NODE_PATH=$PWD/build/node/node_modules node desktop/package.mjs --electron build/electron --makensis makensis
python desktop/check.py dist/SciAscent-Setup.exe             # looks into the installer: every file of the program, bit by bit
```

To try it without packaging, run `electron build/desktop/app` on any system (`--data`, `--documents` and `--downloads` take other folders). To keep up with security fixes of Chromium, package again with the newest Electron from time to time; the installer replaces the old version and leaves the data alone.

The installer is for one user and needs no administrator. The data is in `%APPDATA%\SciAscent`, the automatic backups in `Documents\SciAscent`. Uninstalling asks before it removes the data, and never touches the backups.

Windows shows the reminders with the name and the picture that the installer puts under `HKCU\Software\Classes\AppUserModelId\io.researchsuites.sciascent`; the same id is `AUMID` in `main.js`.

Two things that no page uses are left out to keep the installer small: the WebGPU compiler and the recordings for three-dimensional sound. It is a file of a release, not of the repository, so the 100 MiB that GitHub takes for one file of a repository do not count; one of a release may have 2 GiB. The sums in `SHA256SUMS.txt` are written by `tools/release.sh`.

### Antivirus programs

An installer that nobody has signed and that few people have is judged by what it looks as if it could do. What keeps this one quiet:

- it ends no other program and starts no command (4.0.0 closed a running SciAscent with `taskkill`; now it asks the person to close it), and the program no longer changes the shortcuts on the desktop and in the Start menu
- it is packed file by file, not as one solid block, so a scanner can look into it, and nothing large passes through the temporary folder
- both `.exe` files carry their name, version, origin and a correct header sum, and the parts of NSIS are the ones of its official build

Only a signature ends the warnings for good. In the order of what they cost:

1. **Microsoft Store.** Registration is free for individuals, and Microsoft signs the package itself. It takes an MSIX package with the identity that the Partner Center gives, made from the same `build/desktop/win`.
2. **[SignPath Foundation](https://signpath.org).** Free for open-source projects that it accepts. It signs what a public build (GitHub Actions) makes from the public source, with its own name as publisher.
3. **A certificate of your own** (OV, from a certificate authority): `signtool sign` on `build/desktop/win/SciAscent.exe` before the installer is made, and on the installer. New files are still unknown to SmartScreen for a while.

A certificate that you make yourself does not help. A wrong detection can be reported to the maker of the antivirus, for Microsoft Defender at <https://www.microsoft.com/wdsi/filesubmission>; it holds for that file only, so report each version.

It is one program: one entry in the Start menu and one window under the icon of SciAscent, whatever it shows. A suite asked for from outside (the taskbar's menu, the Dock, a file from "Send to") opens in that window (`show()` in `main.js`); only while something is being written in it, it gets a second one. Ctrl+N opens another when somebody wants two. The installer removes the entries that earlier versions made for each suite.

The GitHub key is kept encrypted by Windows (DPAPI), outside the pages. The program contacts nothing by itself: the pages ask the website once a day for the newest version, unless that is switched off, and a problem report leaves only when somebody presses Send. The pages may only reach the hosts in `CONNECT`, which `main.js` enforces once more.

## The Mac app

It is made on any system too, without a Mac. Besides what the Windows app needs it takes:

```bash
cargo install apple-codesign                    # rcodesign, which signs programs for a Mac
apt install hfsprogs p7zip-full                 # mkfs.hfsplus, and 7z for the check
git clone https://github.com/mozilla/libdmg-hfsplus && cmake -S libdmg-hfsplus -B build/dmg && make -C build/dmg          # hfsplus and dmg
pip install ds_store mac_alias fonttools brotli
# electron-v45.8.3-darwin-arm64.zip and electron-v45.8.3-darwin-x64.zip, unpacked with unzip to build/electron-arm64 and build/electron-x64

python build.py && python desktop/stage.py --mac                   # writes build/desktop/app-mac
for a in arm64 x64; do NODE_PATH=$PWD/build/node/node_modules node desktop/package-mac.mjs --electron build/electron-$a --tools build/dmg; done
python desktop/mac/check.py build/desktop/mac-arm64/SciAscent.app --image dist/SciAscent.dmg
python desktop/mac/check.py build/desktop/mac-x64/SciAscent.app --image dist/SciAscent-Intel.dmg
```

`SciAscent.dmg` is for Macs with an Apple chip, `SciAscent-Intel.dmg` for the others. One image for both would be twice as large to download.

**3D graphics.** On a Mac with an Apple chip Chromium draws only with Graphite, so `main.js` must not switch `SkiaGraphite` off there, as it does on Windows; and `libvk_swiftshader.dylib`, which draws without the graphics processor, has to stay in the package. 5.8.0 had neither, so WebGL was missing and the structure viewer and QM/MM did not work. That is why the Mac app has a version of its own, 5.8.1 (`ONLY_MAC` in `desktop/stage.py`; it no longer applies once `VERSION` in `build.py` is higher). Where there is no WebGL all the same, `without3D()` in `molstage.js` keeps the pages working and says so; `tests/test_no3d.py` looks at that.

What `main.js` does differently on a Mac stands behind `MAC` there: its own menus with Command, the three buttons on the left, the menu of the icon in the Dock, files dropped on that icon, a program that stays when its last window is closed, and quitting, which waits for the pages like closing a window does. The data is in `~/Library/Application Support/SciAscent`, the automatic backups in `Documents/SciAscent`, the key for GitHub is encrypted with the Keychain.

**The signature.** A Mac with an Apple chip starts nothing that is not signed. `rcodesign` signs without a certificate ("ad hoc"), which costs nothing and says only that nothing was changed since. So macOS cannot say who made the app, and a person has to allow it once in the settings (the guide explains it). Nothing in `SciAscent.app` may be changed after it was signed, not one byte, or macOS calls the app damaged and cannot be told otherwise; `check.py` looks for that. Because such a signature is a new one for each version, macOS asks again after an update whether the app may write to Documents and use the Keychain. For the same reason macOS may show no notifications of the app; `tell()` in `main.js` then opens a small window instead. Only a membership in the Apple Developer Program (99 USD a year) ends all of it: then `rcodesign sign` with the certificate and `rcodesign notary-submit`, nothing else changes.

## The web app for iPhone and iPad

```bash
python build.py && python web/stage.py          # writes dist/app
python -m http.server 8080 -d dist              # and http://localhost:8080/app/ shows it on this computer
```

`dist/app` is a folder of plain files. In the guide's repository it is `app/`, and GitHub Pages serves it. People open it in Safari and add it to the Home Screen; that is the only way to an iPhone that costs nothing and that Apple does not have to approve.

**It runs only when installed.** In a tab of a browser it would share its storage with everything at the same address, and the live demo of the website empties that storage and fills it with invented data. So a page of the app that is opened in a tab goes to the page that installs it, before any of its scripts run (`GATE` in `stage.py`). `localhost` is let through.

**The address must not change.** An installed web app belongs to the address it came from, with everything that was written in it. If the folder moves, those who have it keep the old version and never see a new one.

A new version needs nothing but the new folder in the place of the old one. `stage.py` gives it a number made from all its files. The app looks for it when it is opened and every six hours, fetches all of it in the background, and says so; until the person takes it, or the app is started again, the old one runs, never a mix of both.

What it cannot do, because no web app can: be in the share menu of other apps, write to a folder in Files, or remind of something without a server that sends the messages. It has one icon, as everywhere: each icon would have storage of its own, so all pages name the same app. The dated backups are therefore in the storage of the app itself (`web.js`, the last 30 of each app, compressed) and go with it when it is deleted, which the pages say. iOS 16.4 is the first that has all it needs.

## The website

<https://sciascent.github.io> is the rest of this repository, built by GitHub Pages (Jekyll). Its live demo is the app itself, so make it again whenever the pages change:

```bash
python tools/web_demo.py                  # writes ../demo; ../demo/index.html, the page around it, stays as it is
```

`web_demo.py` stops with a message if a line it adapts is no longer in the source. The demo keeps its data in the browser under the address of the website, in the same places as the app. That is why `../app` runs only when it is installed (see above), and why no other copy of the app for real work may be put on sciascent.github.io.

## Release

The four apps are files of a release on GitHub, so the repository does not grow by 300 MB with every version. The buttons of the site, the QR code and the README lead to `releases/latest/download/`, which is always the newest release.

1. Put what is new into an up-to-date clone: `app/`, `source/`, the pictures in `../screenshots` that changed (only the ones that the guide and the README show are kept there), and run `web_demo.py`. The apps do not go into the clone.
2. `bash source/tools/release.sh v5.10.0 FOLDER_WITH_THE_NEW_APPS`, in the clone. It writes the sizes in `_config.yml`, the numbers in `SHA256SUMS.txt` and `version.json`, makes the release, downloads every file again to compare it, and only then sends the site. From then on the installed apps learn of it, within a day. An app that is not in the folder stays as it is in the release before. With [gh](https://cli.github.com) signed in it needs no hands; without it, it says what to do on the page of GitHub. `--dry-run` shows what it would do.

Every release holds all four files, because the links lead to the newest release only. The old addresses, such as sciascent.github.io/SciAscent.apk, are passed on by `404.html`.

## Sign

`tools/sign_apk.py` signs with APK Signature Scheme v2 using a plain key file, so no password or Android SDK is needed. Keep the key pair (`key.pk8` and `key.x509.pem`) and sign every later version with it; Android installs an update only when it carries the same key.

```bash
python tools/sign_apk.py --in dist/SciAscent-unsigned.apk --out dist/SciAscent.apk \
    --key key.pk8 --cert key.x509.pem
```

When the packages were made on another computer than the one with the key, put `SciAscent-unsigned.apk` in the folder of the guide and run `python source/tools/finish.py --key key.pk8 --cert key.x509.pem` there: it checks that this is the key of the earlier releases, signs the app and writes the checksums. `release.sh` finds the signed app there.

`--genkey` creates a new pair (only for a fresh start; an app signed with a new key has to be uninstalled and reinstalled once). `apksigner sign --key key.pk8 --cert key.x509.pem ...` from the Android SDK works with the same files.

## Test in a desktop browser

The tests use Playwright (`pip install playwright numpy scipy`, then `playwright install chromium`, or point `CHROME` at an installed Chrome) and expect the test server to be running:

```bash
python tools/serve.py --root dist/site --backups /tmp/sciascent-backups --port 8765 &
python tools/check.py                     # --off jobs,bench,... opens them with some apps switched off
python tests/test_apps.py                 # choosing the apps, the pop-up that leads from one to another, the topic map
python tests/test_radar.py               # the literature radar: topics and authors, against a stand-in for OpenAlex
python tests/fuzz_storage.py
python tests/test_calc.py
python tests/test_assays.py
python tests/test_protocols.py
python tests/test_pipelines.py           # pipelines: a pasted script becomes stages, a run follows the tracker, the log entry
python tests/test_inventory.py
python tests/test_privacy.py
python tests/test_report.py               # reporting a problem: the form, what it sends, no network, and the issue it becomes (needs node); node relay/test.mjs tests the relay alone
python tests/test_backup.py               # encryption and automatic backups from Main
python tests/test_store.py                # storage beyond 5 MB: random steps against a plain list, frames, two windows, a full device, and the browser killed while it writes
python tests/test_links.py                # Connect, projects, search and hand-offs between apps
python tests/test_tidy.py                 # every action of every card can still be reached
python tests/test_map.py                  # the project map: agrees with the project pages, stays live, focuses and steps back, plays through time, comes to rest, survives damaged data
python tests/test_settings.py             # best settings: only what is comparable is compared, and the answers against known ones
python tests/test_bench.py                # benchmarks through GitHub: the script on real logs (tests/data/bench), its table in the app
python tests/test_projects.py             # the list of projects: rename, merge, archive, delete, loose things, allocations, undo
python tests/test_connect.py              # dragging a bubble onto a project: the pop-up, both or move, shared bubbles, undo, damaged ties, full storage
python tests/test_theme.py                # Orchid by default, classic first, a gradient of one's own and its contrast
python tests/test_plots.py                # the 37 live plots: every control from end to end, touching, dragging, and the numbers against scipy
python tests/test_ribbon.py               # ribbons: round helices, true normals, layers, trajectories (made_up_structures.py makes the test files)
python tests/test_look.py                 # every palette: plain glass windows, lit bars, titles whole, no ghosting blur
python tests/test_stage.py                # turning, moving, zooming and centring, with fingers, mouse and keys
python tests/test_structures.py           # the viewer and QM/MM: selections, taps, layers, contacts, superposition, regions, cuts, charges, input files
python tests/test_region.py              # some of a structure as PDB, closing it, the QM region by parts of a residue, against lists made from the PDB file
python tests/test_bars.py                # the bottom bars and the tabs of a plot stand still, at three widths
python tests/test_moves.py               # screens, apps and windows change in the same frame, a finger leaves no box, and the mark of Main in the pop-up
python tests/test_folds.py                # long lists in groups, in every app and in Main, with the data of big_data.py (lists start folded: the other tests open them with unfold.py)
python tests/test_hold.py                 # holding a finger on things, groups, planning a run, kept job scripts
python tests/test_github.py                # connecting to GitHub, backups there and back, the HPC folder and its script, the work folders (`--only work`); against a stand-in on a real git repository (github_stub.py), no key needed
python tests/test_merge.py                # two versions put together: by hand, and 4000 random pairs
python tests/test_sync.py                 # two and three devices through one repository: both changing things, conflicts, photos, a passphrase, races
python tests/test_desktop.py --electron PATH/electron           # the computer app, on Linux (needs xvfb-run); --user NAME if you are root
python tests/test_mac.py --electron PATH/electron               # what it does only on a Mac, tried on Linux: closing, quitting, files, menus
python tests/test_web.py                  # the web app in WebKit, the engine of Safari (playwright install webkit): installing, without a network, backups, the share sheet, a new version, sync
python tests/test_android.py --dex2jar PATH/d2j-dex2jar.sh      # the Android code of dist/SciAscent.apk
python tests/test_photos.py               # photos in the log: smaller, no place or camera, backed up, restored, erased
python tests/test_todo.py                 # To do: to-dos from everywhere and deadlines, what is found in an email in three languages, references from BibTeX and RIS, reminders and the notice of a new version (with a made-up phone)
python tests/test_import.py               # shares, screenshots and copied text: recognised on the device, the right form filled
```

Run them from this folder. In `check.py` the only expected errors are network refusals when the machine has no internet access. Screenshots go to `out/`.

## Adding an app, or a link between apps

A new app needs an entry in `SUITES`, `NAMES` and `ABOUT` in `build.py`, its stored items in `index()` in `src/suite-link.js` (so search, projects and Connect find them), and the same in Main's `buildModel()`.

A card offers Connect with a button `<button class="ibtn" data-act="link" ...>` whose handler calls

```js
SuiteLink.connect({app:"jobs", id:j.id, title:j.name, sub:"Running", text:"what a log entry starts with",
  proj:j.proj, setProj:p=>{j.proj=p; save(); render()},      // leave out if the item cannot be in a project
  extra:[{icon:"terminal", label:"Commands", run:()=>SuiteLink.go("commands",{find:"GROMACS"})}]});
```

Log entries made this way keep a `ref` to their source, which the research log shows as a link.

## Guide screenshots

With the test server running, this remakes every screenshot the guide shows (copy them into its `screenshots/` folder) and the link preview image (its `assets/img/sciascent.png`):

```bash
python tools/seed.py --out out/seed.json
python tools/screenshots.py --out out/shots --card out/shots/sciascent.png
```

The demo people, projects and results are invented. Two things come from real sources so the pictures look right offline: Crossref lookups are answered with a fixed list of real PET hydrolase papers, and the structure watcher lists three real PDB entries (7SH6, 6THT, 6EQE). `--only` remakes just some, for example `--only ss-qmmm,pk-schemes`.

The pictures of the Windows app come from `python desktop/shots.py --electron PATH/electron --out out/shots`, the one of the Mac app from the same with `--mac`, and those of the iPhone from `python web/pictures.py --out out/shots`.

## Licence

MIT, see `LICENSE`. Third-party parts keep their own licences: see `src/static/THIRD_PARTY_NOTICES.md` and `src/fonts/`.
