# Security

Only the newest version is looked after. It is the one on [sciascent.github.io](https://sciascent.github.io/).

**To report a weakness**, please do not describe it in a public issue. Use *Report a vulnerability* in the Security tab of this repository, or write to the address on [arvpinto.github.io](https://arvpinto.github.io/). You get an answer as soon as I can, and credit for the find if you want it.

**What is worth knowing**

- The data is on the device, in the storage of the app. Whoever can use the unlocked device can open the app.
- Backups are plain files unless you set a passphrase in Settings, Privacy. Then they are encrypted with AES-256-GCM.
- The key for GitHub, if you connect it, stays on the device, outside every backup. A key for the one repository SciAscent_Data is enough.
- On a phone the pages come from a small server inside the app that listens on 127.0.0.1 only and answers only to the app itself.
- A problem report is sent only when you press Send. The form shows all of it. It goes through a relay ([source/relay](source/relay/worker.js), a Cloudflare Worker that stores no reports) to a private repository on GitHub that only I read. The key for that repository is in the relay and not in the app.
- The app looks once a day for a new version (`version.json` on this website) and asks before it does anything. On Android it gets the file from the releases here, compares its SHA-256, and hands it to Android, which asks you again and refuses a file that is not signed with the key of the installed app. On Windows and Mac it only opens the download in your browser.
- The two scripts for clusters read what Slurm and your log files say, and write to your own repository. They never start a job.
