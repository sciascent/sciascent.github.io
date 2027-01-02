---
layout: default
kind: guide
title: Guide
description: How to install SciAscent and take the first steps, what each suite is for, and how to keep your data safe.
scripts: [guide.js]
permalink: /guide/
---
{%- comment -%} The guide, kept short on purpose. The options of the two cluster scripts are in guide/clusters.md. Screenshots are in /screenshots (source/tools/screenshots.py makes them). The empty anchors are addresses that older versions of the guide had. {%- endcomment -%}
<main id="content" class="wrap" markdown="0">
<header class="guide-head">
<h1 class="vh">SciAscent guide</h1>
<h2 aria-hidden="true">Guide</h2>
<p>How to install it, how to start, and what each part is for. The quickest way to learn the rest is to <a href="{{ '/demo/' | relative_url }}">open the demo</a> and press things.</p>
</header>
<div class="guide">
<aside class="toc-wrap" aria-label="Contents"><ol class="toc" id="toc" role="list">
<li><a href="#installation">Install</a></li>
<li><a href="#first-steps">First steps</a></li>
<li><a href="#the-suites">The suites</a></li>
<li><a href="#backups-looks-and-privacy">Backups and devices</a></li>
<li><a href="#privacy">Privacy and colours</a></li>
<li><a href="#clusters">Clusters</a></li>
</ol></aside>
<article class="prose">

<h2 id="installation">Install</h2>
<div class="put">
  <section id="android">
    <h3>Android</h3>
    <ol>
      <li>Download <a href="{{ site.apk | prepend: site.downloads }}" download>{{ site.apk }}</a> on the phone.</li>
      <li>Open it and allow the install.</li>
    </ol>
    <p>Android 8.0 or newer. It warns about every app that does not come from the Play Store; <a href="#warnings">why SciAscent is not there</a>.</p>
  </section>
  <section id="iphone">
    <h3>iPhone and iPad</h3>
    <ol>
      <li>Open <a href="{{ site.ios | relative_url }}">sciascent.github.io/app</a> in Safari.</li>
      <li>Tap Share, Add to Home Screen, Add.</li>
    </ol>
    <p>iOS 16.4 or newer. <b>Deleting the app also deletes your data and its backups</b>, which live inside it. Keep <a href="#iphone-copy">a copy elsewhere</a>.</p>
  </section>
  <section id="windows">
    <h3>Windows</h3>
    <ol>
      <li>Download <a href="{{ site.windows | prepend: site.downloads }}">{{ site.windows }}</a>.</li>
      <li>Open it. No administrator is needed.</li>
    </ol>
    <p>Windows 10 or 11, 64-bit.</p>
  </section>
  <section id="mac">
    <h3>Mac</h3>
    <ol>
      <li>Download the file for an <a href="{{ site.mac | prepend: site.downloads }}">Apple chip</a> or for <a href="{{ site.mac_intel | prepend: site.downloads }}">Intel</a>. About This Mac says which you have.</li>
      <li>Open it and drag SciAscent onto Applications.</li>
    </ol>
    <p>macOS 13 or newer.</p>
  </section>
</div>

<p id="updates"><b>To update</b>, press Update when SciAscent tells you about a new version; it looks once a day. On Android it gets the file, and Android asks you to confirm; the first time you also allow SciAscent to install apps. On Windows and Mac the download opens in your browser, and you install it over the old one. Your data stays. On an iPhone the app updates itself. Versions before 5.10 do not look, so install 5.10 by hand once.</p>

<details id="warnings">
  <summary>Why there are warnings</summary>
  <p>Google and Apple vouch for apps whose makers register with them and pay, and Windows trusts programs that are signed with a paid certificate. SciAscent is free and made by one person, <a href="{{ site.author_url }}">{{ site.author }}</a>, without that. So the warnings say that they do not know the maker. They do not say that something was found in the file.</p>
  <p>What you can check yourself: that the file is <a href="#checksum">the original one</a>, what an online scanner such as VirusTotal says about it, and <a href="{{ site.repo_url }}/tree/main/source">the source</a>. The <a href="{{ '/demo/' | relative_url }}">demo</a> shows the whole app without installing anything.</p>
</details>
<details id="antivirus">
  <summary>Windows or an antivirus stops the installer</summary>
  <p>The installer has no paid certificate, and that is often enough for a warning. When Windows says that it protected your PC, choose More info and Run anyway. If an antivirus puts the file away, <a href="#checksum">check first that it is the right one</a>, then restore it and report it to the maker of the antivirus as a false positive. A question about writing to Documents is SciAscent saving your backups.</p>
</details>
<details id="gatekeeper">
  <summary>A Mac does not open it the first time</summary>
  <p>Apple checks only the apps of developers who pay for it every year, and SciAscent is free. Choose Done, open System Settings, Privacy &amp; Security, scroll down to Security and click Open Anyway. The button is there for about an hour after you tried. macOS may also ask about Documents, for your backups, and about the Keychain, where the GitHub key is kept if you use one.</p>
</details>
<details id="checksum">
  <summary>Check that a download is the original</summary>
  <p>Every file has a fingerprint, a long number (SHA-256) that is worked out from its content. Change one byte and the number is another. The fingerprints of the originals are in <a href="{{ '/SHA256SUMS.txt' | relative_url }}">SHA256SUMS.txt</a>. If your file gives the same number, it arrived complete and nobody has changed it. If not, delete it and download it again.</p>
  <p>To get the number of your file, on Windows: <code>certutil -hashfile {{ site.windows }} SHA256</code></p>
  <p>On a Mac: <code>shasum -a 256 {{ site.mac }}</code></p>
</details>
<details>
  <summary>Updating from the first Android release</summary>
  <p>The very first release has another signature and has to be uninstalled, which deletes its data. First save a backup with Main, Backup, Download everything as one file. Then uninstall it, install the new version and restore that file from Backup.</p>
</details>

<a id="computational-experimental-or-both"></a><a id="control-center"></a><a id="groups"></a>
<h2 id="first-steps">First steps</h2>
<ol class="steps">
  <li><b>Choose your apps.</b> The app starts with a list of everything it has. Untick what you don't need; you can change it later in Settings, and nothing is lost.</li>
  <li><b>Add something.</b> The + button takes log entries, ideas, to-dos, deadlines, papers, calculations and more. A paper needs only its DOI or a few words of the title.</li>
  <li><b>Give it a project.</b> Whatever has the same project belongs together, in lists, in the search and on the project map.</li>
  <li><b>Move around.</b> The bar shows the apps of the suite you are in. Its first button, four dots, leads to the other suites and searches everything.</li>
  <li><b>Hold a finger on anything</b>, or right-click it, to see what you can do with it.</li>
  <li><b>Send papers to it.</b> On Android use the share menu of any app; on a computer drop them on the window or paste them; on an iPhone copy them, press + and choose Paper. It finds the paper in a link, a DOI, a list of references or a screenshot of the first page. Any other text or picture goes into the log or the ideas as it is.</li>
</ol>
<p>On a computer, <span class="keys"><kbd>Ctrl</kbd> <kbd>K</kbd></span> searches, <span class="keys"><kbd>Ctrl</kbd> <kbd>1</kbd> to <kbd>6</kbd></span> open Main and the suites, and <span class="keys"><kbd>Ctrl</kbd> <kbd>N</kbd></span> opens another window. On a Mac it is <kbd>Command</kbd>.</p>

<p id="reminders"><b>Reminders</b> are off until you want them, in Settings, Reminders. You get one in the morning when something is due that day, and a week and a day before a deadline. Timers of a protocol ring when a step is over. On Android this works with the app closed; on Windows and Mac only while SciAscent is open; on an iPhone not at all: a web app there gets reminders only from a server, and SciAscent has none.</p>

<h2 id="the-suites">The suites</h2>
{%- capture shot %}type="button" aria-label="Enlarge the picture"{% endcapture %}
<ul class="parts shots-list" role="list">
  <li id="main">
    <button {{ shot }}><img src="{{ '/screenshots/cc-today.png' | relative_url }}" width="824" height="1830" loading="lazy" alt="Main, with what needs attention and the next 14 days"></button>
    <div><h3>Main</h3><p>The screen it opens on. Today lists what needs you: failed calculations, late to-dos, expired stock and the next two weeks. Projects draws everything you have as a map; tap a mountain to see what belongs to it.</p></div>
  </li>
  <li id="lab-notebook">
    <button {{ shot }}><img src="{{ '/screenshots/ln-pipeline-run.png' | relative_url }}" width="824" height="1830" loading="lazy" alt="A pipeline run, with the command of each stage"></button>
    <div><h3>Lab notebook</h3><p>A log with photos and meetings, and ideas. To do holds what you have to do, what you wait for from others, and your deadlines; what is agreed in a meeting comes there by itself. Protocols turn pasted steps into a checklist with timers. Pipelines do the same for calculations: write the stages once, and each run fills in the commands for its system.</p></div>
  </li>
  <li id="literature-hub">
    <button {{ shot }}><img src="{{ '/screenshots/lh-topics.png' | relative_url }}" width="824" height="1830" loading="lazy" alt="The topic map, with papers between their topics"></button>
    <div><h3>Literature hub</h3><p>Your papers, with BibTeX and RIS in both directions: export them, or bring in the library of Zotero, Mendeley or EndNote. Topics is a map of which paper is about what; drag a paper onto a topic to connect them. Radar brings new papers on your topics or by authors you follow, and Citations counts your own.</p></div>
  </li>
  <li id="workbench">
    <button {{ shot }}><img src="{{ '/screenshots/hpc-bench-plan.png' | relative_url }}" width="824" height="1830" loading="lazy" alt="Best settings for a simulation, from earlier benchmarks" style="object-position: 50% 22%"></button>
    <div id="best-settings"><h3>Workbench</h3><p>For the cluster: a tracker of calculations and hours, job scripts, commands, and benchmarks that answer how many nodes to ask for. For the bench: about 30 calculators, assay fits, and an inventory with freezer boxes and expiry dates.</p></div>
  </li>
  <li id="structure-studio">
    <button {{ shot }}><img src="{{ '/screenshots/ss-qmmm.png' | relative_url }}" width="824" height="1830" loading="lazy" alt="A QM region, with the parts of one residue"></button>
    <div><h3>Structure studio</h3><p>A 3D viewer for your files and for entries of the PDB, AlphaFold DB and PubChem. QM/MM builds a QM region residue by residue, checks its cuts, and writes input for CP2K, GROMACS, Amber, ORCA and Gaussian. Watcher tells you about new structures.</p></div>
  </li>
  <li id="paper-kit">
    <button {{ shot }}><img src="{{ '/screenshots/pk-plots-live.png' | relative_url }}" width="824" height="1830" loading="lazy" alt="A plot that can be tried, with its Python code behind a tab" style="object-position: 50% 52%"></button>
    <div><h3>Paper kit</h3><p>Draw reaction mechanisms and save them as SVG or PNG. Try 37 chart types with your finger, then copy the Python script that draws each one at 600 dpi. Compare journals before you submit.</p></div>
  </li>
</ul>

<h2 id="backups-looks-and-privacy">Backups and devices</h2>
<p><b>Backups make themselves.</b> A few seconds after a change, a dated copy goes to Documents/SciAscent. To restore one, or to move to a new device, open Main, Backup; Download as one file holds everything.</p>
<p id="iphone-copy"><b>On an iPhone or iPad</b> those copies are inside the app and go when it is deleted. Now and then use Download as one file and save it in Files or iCloud Drive, or connect GitHub.</p>
<h3 id="github">A second copy on GitHub</h3>
<p>In Main, open Backup, Connect to GitHub, and choose Smaller key. You make a private repository in your own account, SciAscent_Data, and a key that reaches only that one; the app opens both pages filled in. The other choice, Let the app make it, is a step shorter, but its key can read and change all your repositories. Swap it afterwards with More, Change the key.</p>
<h3 id="sync">Phone and computer in step</h3>
<ol class="steps">
  <li>On the device that has your data, connect to GitHub, switch on Keep this phone (or computer) in step, and wait until it says In step.</li>
  <li>On the other one, connect to the same account and choose Keep them in step.</li>
</ol>
<p>From then on changes go both ways by themselves. That includes what you delete.</p>
<h3 id="work-folders">Your work as files</h3>
<p>In the same place, Write it as files, by project puts your notes, papers and tables in the repository as Markdown, BibTeX and CSV, for you and for the people you work with.</p>

<h2 id="privacy">Privacy and colours</h2>
<p>There is no account and no tracking, and your work never goes to a server of mine. The app goes online when you look something up, when you open the radar, the citations or the watcher and they check for news, when you connect GitHub, and when you send a report. Once a day it also asks this website which version is the newest (not on an iPhone); nothing about you goes with the question. In Settings, Privacy you can switch off each service or all of them, and see every request that was made.</p>
<p id="reports"><b>Report a problem</b> is at the end of Settings, and in the menu that opens when you hold the button with four dots. The form shows everything it sends: what you wrote, your email if you want an answer, and, if you leave the tick, the version, the system and the last errors of the app. It passes a small relay at Cloudflare, which stores no reports, and ends in a private list on GitHub that only I read. To have a report deleted, <a href="{{ site.author_url }}">write to me</a>.</p>
<p><b>Android's own backup</b>, if you use it, may keep a copy of the app's data in your Google account, as it does for other apps. You can switch it off in the settings of the phone.</p>
<p><b>A passphrase</b> encrypts the backups and what your devices share. Write it down: without it, nobody can open them on a new device. Work written as files stays readable.</p>
<p><b>The radar and the citations</b> use OpenAlex, which needs a free key. Copy it from <a href="https://openalex.org/settings/api">openalex.org/settings/api</a> and paste it in Settings.</p>
<p><b>Colours</b> are in Settings too: dark or light, eleven palettes, and a gradient of your own.</p>

<a id="hpc-script"></a>
<h2 id="clusters">Clusters</h2>
<p>Two optional Python scripts keep the workbench up to date from a cluster. They run on the login node, never start a job, and send tables with the names, folders and accounts of your jobs to your own private SciAscent_Data repository, so <a href="#github">connect GitHub</a> first.</p>
<p><b>Jobs and hours</b>, from any cluster with Slurm. Set it up once:</p>
<pre><code>curl -O {{ site.url }}/{{ site.hpc_script }}
python3 {{ site.hpc_script }} setup --repo YOUR_GITHUB_LOGIN</code></pre>
<p>It keeps itself going with a cron line, or with a few lines in your <code>.bashrc</code>, and says so. <code>python3 ~/.sciascent/{{ site.hpc_script }} remove</code> takes all of it away.</p>
<p id="bench-script"><b>Benchmarks</b>, read from the log files in a folder. It shows what it found and asks before it sends anything:</p>
<a id="benchmark-script"></a>
<pre><code>curl -O {{ site.url }}/{{ site.bench_script }}
python3 {{ site.bench_script }} ~/benchmarks</code></pre>
<p>Which key they need, how to connect jobs to projects, and every option: <a href="{{ '/guide/clusters/' | relative_url }}">the cluster scripts in detail</a>.</p>

<p class="guide-end">Something missing or wrong? Press <a href="#reports">Report a problem</a> in the app, or <a href="{{ site.repo_url }}/issues">tell me on GitHub</a>, where everybody can read it. SciAscent is free software under the {{ site.license.name }}; the parts it is built on are in <a href="{{ site.repo_url }}/blob/main/source/src/static/THIRD_PARTY_NOTICES.md">the notices</a>.</p>
</article>
</div>
<dialog class="lightbox" id="lightbox" aria-label="Screenshot"><img alt=""><p></p><button type="button" class="btn btn-sm">Close</button></dialog>
</main>
