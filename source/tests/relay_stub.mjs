/* relay/worker.js itself, on this computer, with a GitHub that exists only in memory. For tests/test_report.py, or to try the form by hand:

     node tests/relay_stub.mjs 8799          POST / as the app does; GET /__issues shows what arrived; POST /__set {token, fail, old} changes the stand-in */
import http from "node:http";
import worker from "../relay/worker.js";

export const hub = { token: "good", until: "2099-01-01 00:00:00 UTC", issues: [], fail: 0, badLabels: false, calls: [] };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), h = new Headers(init.headers), J = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "github-authentication-token-expiration": hub.until } });
  hub.calls.push([init.method || "GET", u.pathname + u.search]);
  if (hub.fail === -1) throw new TypeError("no network"); if (hub.fail) return J(hub.fail, {});
  if (!h.get("User-Agent")) return J(403, { message: "user agent" }); if (h.get("Authorization") !== "Bearer " + hub.token) return J(401, {}); if (u.pathname !== "/repos/sciascent/reports/issues") return J(404, {});
  if (init.method === "POST") { const b = JSON.parse(init.body); if (hub.badLabels && b.labels) return J(422, {}); const it = { number: hub.issues.length + 1, created_at: new Date().toISOString(), ...b }; hub.issues.push(it); return J(201, it); }
  const per = +u.searchParams.get("per_page"), page = +(u.searchParams.get("page") || 1); return J(200, hub.issues.slice().reverse().slice((page - 1) * per, page * per));
};
export const env = { GITHUB_TOKEN: "good" };
export const ask = (method, body, headers = {}, e = env) => worker.fetch(new Request("https://report.sciascent.workers.dev/", { method, headers: { Origin: "app://sciascent", "CF-Connecting-IP": "10.0.0." + Math.floor(Math.random() * 1e9), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), e);

if (process.argv[2]) http.createServer(async (q, s) => {
  const parts = []; for await (const c of q) parts.push(c); const body = Buffer.concat(parts);
  if (q.url === "/__issues") { s.end(JSON.stringify(hub.issues)); return; } if (q.url === "/__set") { Object.assign(hub, JSON.parse(body)); s.end("{}"); return; }
  const r = await worker.fetch(new Request("https://report.sciascent.workers.dev" + q.url, { method: q.method, headers: { ...q.headers, "cf-connecting-ip": q.headers["x-test-ip"] || "1.1.1.1" }, body: body.length ? body : undefined }), env);
  s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
}).listen(+process.argv[2], "127.0.0.1", () => console.log("relay on http://127.0.0.1:" + process.argv[2]));
