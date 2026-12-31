/* The relay for problem reports: takes one from the app and opens an issue in a private repository.

   The app cannot do that itself. It would need the key for the repository inside it, where anybody could take it out. So the key is
   here, as the secret GITHUB_TOKEN of this Cloudflare Worker, and nowhere else. How to set it up is in README.md beside this file.

   POST /   {kind, app, text, email, details, platform}   ->  {ok: true, number} or {ok: false, error}
   GET  /   says in words whether it works, for the person who looks after it. It never says anything about a report

   It keeps nothing. Addresses of senders are held in memory for ten minutes, to count, and are not in the issue. */
const REPO = "sciascent/reports";          // the private repository. A variable REPO of the Worker goes before this
const APPS = ["app://sciascent", "https://sciascent.github.io"];          // Windows and Mac; iPhone and iPad
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/;          // Android, which gives itself the pages on a port of its own
const MAX = { body: 20000, text: 4000, email: 120, details: 3000, app: 40 };
const EACH = 5, WINDOW = 10 * 60e3;          // from one address, in ten minutes
const DAY = 60;          // from everybody, in a day: a flood stops here and not in your mailbox
const KINDS = { problem: "bug", idea: "idea" }, PLATFORMS = ["android", "windows", "mac", "ios"];

const HEAD = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const say = (status, o) => new Response(JSON.stringify(o), { status, headers: { ...HEAD, "Content-Type": "application/json; charset=utf-8" } });
const no = (status, error) => say(status, { ok: false, error });
const words = t => new Response(t + "\n", { headers: { ...HEAD, "Content-Type": "text/plain; charset=utf-8" } });

const github = (env, path, init = {}) => fetch("https://api.github.com/repos/" + (env.REPO || REPO) + path, {
  ...init, headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + String(env.GITHUB_TOKEN).trim(), "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "sciascent-relay", ...(init.body ? { "Content-Type": "application/json" } : {}) } });

/* the last day of the key, which GitHub tells with every answer */
const ends = r => (/^\d{4}-\d{2}-\d{2}/.exec(r.headers.get("github-authentication-token-expiration") || "") || [""])[0];
const trouble = status => status === 401 ? "GitHub does not accept the token. It has expired or was deleted: make a new one and put it in GITHUB_TOKEN."
  : status === 403 ? "the token may not write issues. Give it Issues, Read and write."
    : status === 404 ? "the token does not see the repository. Look at its name in REPO, and at the repository that was chosen for the token."
      : status === 410 ? "issues are switched off in the repository (Settings, General, Features)." : "GitHub answered " + status + ".";

const seen = new Map();
function tooMany(ip, now) {
  if (seen.size > 5000) for (const [k, v] of seen) if (now - v[v.length - 1] > WINDOW) seen.delete(k);
  const L = (seen.get(ip) || []).filter(t => now - t < WINDOW); if (L.length >= EACH) return true;
  L.push(now); seen.set(ip, L); return false;
}

const text = (v, n) => typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, n) : "";
/* what a stranger wrote stays words: no pictures from elsewhere, no names that call somebody, no links to other issues */
const plain = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/([\\`*_~\[\]|!])/g, "\\$1").replace(/[@#]/g, m => m + "\u200b").replace(/(https?):\/\//gi, "$1:\u200b//").replace(/\bwww\./gi, m => m + "\u200b");
const fenced = t => { const f = "`".repeat(Math.max(3, ...(t.match(/`+/g) || []).map(x => x.length + 1))); return f + "text\n" + t + "\n" + f; };

export function issue(x, until, now) {
  const line = x.text.split("\n").find(l => l.trim()) || "", short = line.length > 80 ? line.slice(0, 79) + "…" : line;
  const body = [x.text.split("\n").map(l => "> " + plain(l)).join("\n")];
  if (x.email) body.push("**Answer to:** `" + x.email.replace(/`/g, "") + "`");
  if (x.details) body.push(fenced(x.details));
  if (until && Date.parse(until) - now < 21 * 864e5) body.push("---\nThe token of the relay ends on " + until + ". After that no report arrives, so make a new one before.");
  return { title: (x.app ? x.app + ": " : "") + short.replace(/[@#]/g, m => m + "\u200b"), body: body.join("\n\n"), labels: [KINDS[x.kind], ...(PLATFORMS.includes(x.platform) ? [x.platform] : [])] };
}

async function status(env) {
  if (!env.GITHUB_TOKEN) return words("Not ready: the secret GITHUB_TOKEN is missing.");
  let r; try { r = await github(env, "/issues?per_page=1"); } catch (e) { return words("Not ready: GitHub cannot be reached just now."); }
  if (!r.ok) return words("Not ready: " + trouble(r.status));
  const until = ends(r); return words("Ready." + (until ? " The token works until " + until + "." : ""));
}

async function take(req, env) {
  const from = req.headers.get("Origin") || ""; if (!APPS.includes(from) && !LOCAL.test(from)) return no(403, "origin");
  if (+req.headers.get("Content-Length") > MAX.body) return no(413, "long");
  const raw = await req.text(); if (raw.length > MAX.body) return no(413, "long");
  let j; try { j = JSON.parse(raw); } catch (e) { return no(400, "bad"); } if (!j || typeof j !== "object" || Array.isArray(j)) return no(400, "bad");
  const x = { kind: j.kind, app: text(j.app, MAX.app).replace(/[^\p{L}\p{N} /().-]/gu, ""), text: text(j.text, MAX.text), email: text(j.email, MAX.email), details: text(j.details, MAX.details), platform: j.platform };
  if (!Object.hasOwn(KINDS, x.kind) || x.text.length < 10 || (x.email && !/^[^\s@<>`]+@[^\s@<>`]+\.[^\s@<>`]+$/.test(x.email))) return no(400, "bad");
  if (!env.GITHUB_TOKEN) { console.error("the secret GITHUB_TOKEN is missing"); return no(503, "down"); }
  const now = Date.now(); if (tooMany(req.headers.get("CF-Connecting-IP") || "", now)) return no(429, "often");

  try {
    /* the DAY-th newest issue: if it is from today, that was enough for today */
    const old = await github(env, "/issues?state=all&sort=created&direction=desc&per_page=1&page=" + DAY);
    if (!old.ok) { console.error(trouble(old.status)); return no(502, "down"); }
    const last = (await old.json())[0]; if (last && now - Date.parse(last.created_at) < 864e5) { console.error("more than " + DAY + " reports in a day"); return no(429, "full"); }
    const it = issue(x, ends(old), now), send = o => github(env, "/issues", { method: "POST", body: JSON.stringify(o) });
    let r = await send(it); if (r.status === 422) r = await send({ title: it.title, body: it.body });          /* without the labels, if it was them */
    if (!r.ok) { console.error(trouble(r.status)); return no(502, "down"); }
    return say(201, { ok: true, number: (await r.json()).number });
  } catch (e) { console.error("GitHub cannot be reached"); return no(502, "down"); }
}

export default {
  async fetch(req, env) {
    if (new URL(req.url).pathname !== "/") return no(404, "not found");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...HEAD, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });
    if (req.method === "GET") return status(env);
    if (req.method === "POST") return take(req, env);
    return no(405, "method");
  }
};
