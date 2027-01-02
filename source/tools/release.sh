#!/usr/bin/env bash
# Makes a release on GitHub with the four apps, and then publishes the site, whose buttons lead to the newest release.
#
#   bash source/tools/release.sh [--dry-run] [--notes FILE] v5.10.0 NEW_APPS...
#
# NEW_APPS are the new files, or folders with them: SciAscent.apk, SciAscent-Setup.exe, SciAscent.dmg, SciAscent-Intel.dmg.
# One that is not given stays as it is in the release before. Run it in an up-to-date clone of the repository. What was changed
# there for the new version (app/, demo/, source/, screenshots/) is sent with it; the sizes in _config.yml, SHA256SUMS.txt and
# version.json, from which the apps learn that there is something new, are written here.
#
# With the command line of GitHub (gh, signed in) it does everything. Without it, it says what to do on the page of GitHub and
# waits. Nothing changes on the site before everybody can download the new files and they were found to be the right ones. When
# it is stopped half way, it can be started again.
set -euo pipefail

APPS="SciAscent.apk SciAscent-Setup.exe SciAscent.dmg SciAscent-Intel.dmg"
die()  { echo "ERROR: $*" >&2; exit 1; }
info() { echo "==> $*"; }
sum()  { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{print $1}' | tr -d '\\'; }
want() { awk -v f="$2" '$2 == f {print $1}' "$1"; }                               # the number of a file in a list
size() { wc -c < "$1" | tr -d ' '; }
in_mb() { awk -v b="$1" 'BEGIN { m = b / 1e6; printf(m < 10 ? "%.1f MB" : "%.0f MB", m) }'; }

dry=0 notes="" tag="" ; given=()
while [ $# -gt 0 ]; do
  case "$1" in
    -n|--dry-run) dry=1 ;;
    --notes) [ $# -ge 2 ] && [ -f "$2" ] || die "--notes needs a file"; notes="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift ;;
    -*) die "unknown option: $1" ;;
    v[0-9]*) [ -z "$tag" ] || die "two versions: $tag and $1"; tag="$1" ;;
    *) [ -e "$1" ] || die "there is no $1"; given+=("$(cd "$(dirname "$1")" && pwd)/$(basename "$1")") ;;
  esac
  shift
done
[ -n "$tag" ] || die "which version? For example: bash source/tools/release.sh v5.10.0 ~/Downloads/new-apps"
command -v curl >/dev/null || die "curl is not installed"

top="$(cd "$(dirname "${BASH_SOURCE[0]}")" && git rev-parse --show-toplevel 2>/dev/null)" || die "this folder is a copy of the site and not a clone, so it cannot send anything. Make one with
  git clone $(sed -n 's/^repo_url: *//p' "$(dirname "${BASH_SOURCE[0]}")/../../_config.yml").git
copy what is new into it, and start this script there. Nothing was changed."
cd "$top"
repo="$(sed -n 's/^repo_url: *//p' _config.yml)"; slug="${repo#https://github.com/}"; page="${RELEASE_PAGE:-$repo}"          # RELEASE_PAGE: for tests
git fetch --quiet origin main
git merge-base --is-ancestor FETCH_HEAD HEAD || die "this clone is behind the site. Run git pull first."

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
base="$HOME"; [ ! -d "$HOME/Downloads" ] || base="$HOME/Downloads"; up="$base/SciAscent-$tag"
[ "$dry" -eq 0 ] || up="$work/up"
mkdir -p "$up"

# ------------------------------------------------------------ the four files
last="$work/last"; : > "$last"
for n in $APPS; do
  from=""
  for p in ${given[@]+"${given[@]}"}; do
    if [ -d "$p" ] && [ -f "$p/$n" ]; then from="$p/$n"; elif [ -f "$p" ] && [ "$(basename "$p")" = "$n" ]; then from="$p"; fi
  done
  if [ -n "$from" ]; then say="new"
  elif [ -f "$n" ]; then from="$n"; say="from the repository"
  else
    say="as in the last release"; [ -s "$last" ] || curl -fsSL "$page/releases/latest/download/SHA256SUMS.txt" -o "$last" || die "$n was not given, and there is no release to take it from"
    [ -f "$up/$n" ] && [ "$(sum "$up/$n")" = "$(want "$last" "$n")" ] || curl -fL --progress-bar "$page/releases/latest/download/$n" -o "$up/$n" || die "$n could not be fetched from the last release"
    [ "$(sum "$up/$n")" = "$(want "$last" "$n")" ] || die "$n arrived damaged from the last release. Try again."
  fi
  [ -z "$from" ] || [ "$from" -ef "$up/$n" ] || cp "$from" "$up/$n"
  echo "    $n, $(in_mb "$(size "$up/$n")"), $say"
done
# an app that is called new and is an old one inside would ask for the same update again and again
if command -v unzip >/dev/null; then
  in_apk="$(unzip -p "$up/SciAscent.apk" assets/site/control-center.html 2>/dev/null | grep -o 'Version [0-9][0-9.]*<' | sort -u | head -n 1 | tr -dc '0-9.' || true)"
  [ -z "$in_apk" ] || [ "$in_apk" = "${tag#v}" ] || [ -z "${given[*]:-}" ] || info "WARNING: SciAscent.apk is version $in_apk inside, and this is $tag"
fi
# the form for problem reports in the apps needs its relay (source/relay). It says itself whether it works
relay="$(sed -n 's/^REPORTS = "\(.*\)"$/\1/p' source/build.py)"
if [ -n "$relay" ]; then
  said="$(curl -fsSL -m 20 "$relay" 2>/dev/null || echo "Not ready: nobody answers at $relay.")"
  case "$said" in Ready*) info "problem reports: $said" ;; *) info "WARNING, problem reports from the apps will not arrive. $said See source/relay/README.md" ;; esac
fi
if [ "$dry" -eq 1 ]; then
  if command -v gh >/dev/null && gh auth status --hostname github.com >/dev/null 2>&1; then info "gh is here and signed in, so the release will make itself"
  else info "gh is not here or not signed in, so you will be asked to put the files on the page of GitHub"; fi
  info "dry run: nothing was changed or sent"; exit 0
fi

# ------------------------------------------------------------ the numbers and the sizes on the site
{ grep '^#' SHA256SUMS.txt; for n in $APPS; do echo "$(sum "$up/$n")  $n"; done; } > "$work/sums"
for n in $APPS; do
  [ "$(want SHA256SUMS.txt "$n")" = "$(want "$work/sums" "$n")" ] && continue
  case "$n" in *.apk) k=apk ;; *.exe) k=windows ;; *-Intel.dmg) k=mac_intel ;; *) k=mac ;; esac
  sed "s/^${k}_size: .*/${k}_size: $(in_mb "$(size "$up/$n")")/" _config.yml > "$work/config" && cat "$work/config" > _config.yml
done
cat "$work/sums" > SHA256SUMS.txt; cp SHA256SUMS.txt "$up/"
# what the apps read once a day (src/lib/update.js). A file that is the same as before keeps its version, so nobody is asked to install it again
{ echo '{"files":{'; c=""
  for n in $APPS; do
    s="$(sum "$up/$n")"; v="$(sed -n "s/^,\{0,1\}\"$n\":{\"version\":\"\([0-9.]*\)\",\"sha256\":\"$s\".*/\1/p" version.json 2>/dev/null || true)"
    echo "$c\"$n\":{\"version\":\"${v:-${tag#v}}\",\"sha256\":\"$s\",\"bytes\":$(size "$up/$n")}"; c=","
  done; echo '}}'; } > "$work/version"
cat "$work/version" > version.json
# shellcheck disable=SC2086
git rm --quiet --cached --ignore-unmatch $APPS; for n in $APPS; do rm -f "$n"; done
git add -A
if ! git diff --cached --quiet; then git diff --cached --stat | tail -n 25; git commit --quiet -m "SciAscent ${tag#v}"; fi

# ------------------------------------------------------------ the tag: the state of the source that belongs to these files
there="$(git ls-remote origin "refs/tags/$tag" | awk '{print $1}')"
if [ -z "$there" ]; then git push --quiet origin "HEAD:refs/tags/$tag"
elif [ "$there" != "$(git rev-parse HEAD)" ]; then
  git fetch --quiet origin "refs/tags/$tag"
  if [ "$(git rev-parse 'FETCH_HEAD^{tree}')" = "$(git rev-parse 'HEAD^{tree}')" ] && [ "$(git rev-parse FETCH_HEAD^)" = "$(git rev-parse HEAD^)" ]; then git reset --quiet --hard FETCH_HEAD          # an earlier try of the same
  else die "$tag is on GitHub already, with another content. Take a higher number, or delete that tag and its release first:
  $repo/releases"; fi
fi

# ------------------------------------------------------------ the release
if [ -z "$notes" ]; then
  notes="$work/notes"; cat > "$notes" <<EOF
The four apps of SciAscent. The buttons on https://sciascent.github.io/ lead here and show the steps for each system. For iPhone and iPad there is no file: open https://sciascent.github.io/app/ in Safari.

- \`SciAscent.apk\`: Android 8.0 or newer
- \`SciAscent-Setup.exe\`: Windows 10 or 11, 64-bit
- \`SciAscent.dmg\`: macOS 13 or newer, Apple chip
- \`SciAscent-Intel.dmg\`: macOS 13 or newer, Intel

To update, install it over the old one; your data stays. \`SHA256SUMS.txt\` has the [fingerprints](https://sciascent.github.io/guide/#checksum).
EOF
fi
remote_size() {   # what GitHub says about a file of the release, without fetching it
  curl -fsSL -r 0-0 -o /dev/null -D - "$page/releases/download/$tag/$1" 2>/dev/null | tr -d '\r' | awk 'tolower($1) == "content-range:" { split($3, a, "/"); s = a[2] } END { print s }' || true
}
missing() { for n in $APPS SHA256SUMS.txt; do [ "$(remote_size "$n")" = "$(size "$up/$n")" ] || printf ' %s' "$n"; done; }
encoded() { LC_ALL=C; local s="$1" i c; for ((i = 0; i < ${#s}; i++)); do c="${s:i:1}"; case "$c" in [a-zA-Z0-9.~_-]) printf '%s' "$c" ;; *) printf '%%%02X' $(($(printf '%d' "'$c") & 255)) ;; esac; done; }

miss="$(missing)"
if [ -n "$miss" ] && command -v gh >/dev/null && gh auth status --hostname github.com >/dev/null 2>&1; then
  info "making the release with gh (about $(in_mb "$(cat "$up"/SciAscent* | wc -c | tr -d ' ')") to send, this takes a while)"
  files=() ok=1; for n in $APPS SHA256SUMS.txt; do files+=("$up/$n"); done
  if gh release view "$tag" -R "$slug" >/dev/null 2>&1; then gh release upload "$tag" "${files[@]}" --clobber -R "$slug" || ok=0
  else gh release create "$tag" "${files[@]}" --verify-tag --latest --title "SciAscent ${tag#v}" --notes-file "$notes" -R "$slug" || ok=0; fi
  for _ in 1 2 3 4 5 6; do [ "$ok" -eq 1 ] || break; miss="$(missing)"; [ -n "$miss" ] || break; sleep 5; done
  [ -z "$miss" ] || info "gh did not manage it, so by hand:"
fi
while [ -n "$miss" ]; do
  cat <<EOF

  Now make the release on GitHub. The files are in
      $up

  1. Open this page (signed in):
      $repo/releases/new?tag=$tag&title=$(encoded "SciAscent ${tag#v}")&body=$(encoded "$(cat "$notes")")
  2. Drag the five files of that folder into the box "Attach binaries" and wait until all of them are there.
  3. Press "Publish release".

EOF
  { : < /dev/tty; } 2>/dev/null && read -r -p "  Then press Enter here (Ctrl+C stops; the site has not changed): " _ < /dev/tty || die "nobody is here to do it. The site has not changed; start this again when you are at the keyboard."
  for _ in 1 2 3; do miss="$(missing)"; [ -n "$miss" ] || break; sleep 3; done
  [ -z "$miss" ] || info "not there yet, or not published:$miss"
done

# ------------------------------------------------------------ what a visitor gets, byte by byte
for n in SHA256SUMS.txt $APPS; do
  info "downloading $n as a visitor, to compare it"
  curl -fsSL "$page/releases/latest/download/$n" -o "$work/got" || die "$n cannot be downloaded from the newest release. Is $tag marked as the latest? $repo/releases"
  [ "$(sum "$work/got")" = "$(sum "$up/$n")" ] || die "$n from the newest release is another file. Is $tag marked as the latest? The site has not changed. $repo/releases"
done
git push --quiet origin HEAD:main
for n in $APPS SHA256SUMS.txt; do rm -f "$up/$n"; done; rmdir "$up" 2>/dev/null || true
info "done. The site shows it in a few minutes: https://sciascent.github.io/"
