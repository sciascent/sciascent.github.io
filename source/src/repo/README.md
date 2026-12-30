# SciAscent_Data

Private data of the SciAscent app. The app made this repository and keeps it up to date.

| Folder | What it is for |
|---|---|
| `Projects/` | your work as ordinary files, one folder for each project: notebook, meetings, protocols, pipelines, papers with BibTeX, job scripts, structures, QM/MM preparations with their input files, calculations, benchmarks, assays. Written by the app, if you switch it on there |
| `General/` | the same for what is in no project, and the inventory |
| `Backups/` | copies of the app's backups, written by the app, for the app to read back |
| `Sync/` | what keeps your devices the same, written and read by the apps on each of them |
| `HPC/` | files you or your clusters add, read by the app to update the HPC tracker and the benchmarks. The format is in `HPC/README.md` |

`Projects/` and `General/` follow the app. A file that you change here yourself is left as you made it, and what you change does not go back into the app.

Keep this repository private. The work folders are plain files, and unless you set a backup passphrase in the app, the backups are plain JSON: anyone with access to the repository can read them.
