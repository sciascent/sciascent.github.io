/* node relay/test.mjs: the relay against a GitHub in memory (tests/relay_stub.mjs). Needs nothing but Node 20 or newer. */
import assert from "node:assert/strict";
import { ask, env, hub } from "../tests/relay_stub.mjs";
import { issue } from "./worker.js";

const good = { kind: "problem", app: "Structure viewer", text: "The ribbon vanishes when I open a second file.", email: "", details: "SciAscent 5.9.0\nWindows, Chromium 148", platform: "windows" };
const post = async (o, h, e) => { const r = await ask("POST", o, h, e); return [r.status, await r.json(), r]; }, errs = []; console.error = m => errs.push(m);
let n = 0; const test = async (name, f) => { errs.length = 0; Object.assign(hub, { issues: [], calls: [], fail: 0, badLabels: false, token: "good", until: "2099-01-01 00:00:00 UTC" }); await f(); n++; console.log("ok  " + name); };

await test("a report becomes an issue, with its labels", async () => {
  const [s, j, r] = await post(good); assert.equal(s, 201); assert.deepEqual(j, { ok: true, number: 1 }); assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const i = hub.issues[0]; assert.equal(i.title, "Structure viewer: The ribbon vanishes when I open a second file."); assert.deepEqual(i.labels, ["bug", "windows"]); assert.match(i.body, /```text\nSciAscent 5\.9\.0\nWindows, Chromium 148\n```/); assert.doesNotMatch(i.body, /Answer to|token/);
});
await test("an idea with an address, without details", async () => { await post({ ...good, kind: "idea", email: "ana@uni.pt", details: "", platform: "" }); const i = hub.issues[0]; assert.deepEqual(i.labels, ["idea"]); assert.match(i.body, /\*\*Answer to:\*\* `ana@uni\.pt`/); assert.doesNotMatch(i.body, /```/); });
await test("the pages of every platform are let in, others are not", async () => {
  for (const o of ["app://sciascent", "https://sciascent.github.io", "http://127.0.0.1:41873", "http://localhost:8080"]) assert.equal((await post(good, { Origin: o }))[0], 201, o);
  for (const o of ["https://evil.example", "null", "", "https://sciascent.github.io.evil.example", "http://127.0.0.1.evil.example:80", "app://other"]) assert.equal((await post(good, { Origin: o }))[0], 403, o); assert.equal(hub.issues.length, 4);
});
await test("nothing a stranger writes is more than words", async () => {
  await post({ ...good, text: "Hello @arvpinto see #1\n![x](https://evil.example/p.png) <img src=x> [link](http://a.b)\n# big\u202e", details: "a\n```\n![x](y)\n````" }); const b = hub.issues[0].body, quote = b.split("\n\n")[0];
  assert.doesNotMatch(quote, /@arvpinto|#1|(^|[^\\])[![\]]|<img|:\/\/|\u202e/); assert.ok(quote.split("\n").every(l => l.startsWith("> "))); assert.match(b, /\n`````text\n[\s\S]*\n`````$/);
});
await test("half a report, a wrong one and a huge one are refused", async () => {
  for (const o of [{ ...good, text: "short" }, { ...good, text: 5 }, { ...good, kind: "x" }, { ...good, kind: "constructor" }, { ...good, email: "no address" }, "not json", "[]", "null"]) assert.equal((await post(o))[0], 400, JSON.stringify(o));
  assert.equal((await post({ ...good, text: "a".repeat(30000) }))[0], 413); await post({ ...good, text: "a b ".repeat(1500), app: "x".repeat(90) }); assert.ok(hub.issues[0].body.length < 8000 && hub.issues[0].title.length < 125); assert.equal(hub.issues.length, 1);
});
await test("five from one address, then a pause", async () => { const h = { "CF-Connecting-IP": "9.9.9.9" }, s = []; for (let i = 0; i < 6; i++) s.push((await post(good, h))[0]); assert.deepEqual(s, [201, 201, 201, 201, 201, 429]); assert.equal((await post(good, { "CF-Connecting-IP": "8.8.8.8" }))[0], 201); });
await test("sixty in a day from everybody, and yesterday's do not count", async () => {
  const at = h => new Date(Date.now() - h * 36e5).toISOString(); hub.issues = Array.from({ length: 60 }, (_, i) => ({ number: i + 1, created_at: at(23) })); const [s, j] = await post(good); assert.equal(s, 429); assert.equal(j.error, "full");
  hub.issues = Array.from({ length: 60 }, (_, i) => ({ number: i + 1, created_at: at(i ? 23 : 25) })); assert.equal((await post(good))[0], 201);
});
await test("labels that GitHub refuses do not lose the report", async () => { hub.badLabels = true; assert.equal((await post(good))[0], 201); assert.equal(hub.issues[0].labels, undefined); });
await test("when GitHub says no, the app hears it and the log says why, without the report", async () => {
  hub.token = "new"; assert.equal((await post(good))[0], 502); assert.match(errs[0], /expired/); hub.token = "good"; hub.fail = -1; assert.equal((await post(good))[0], 502); assert.equal((await post(good, {}, {}))[0], 503); assert.ok(errs.every(e => !e.includes("ribbon")));
});
await test("the page for the owner", async () => {
  const get = async e => (await ask("GET", undefined, {}, e)).text(); assert.match(await get(), /^Ready\. The token works until 2099-01-01/); assert.match(await get({}), /missing/); hub.token = "x"; assert.match(await get(), /expired/); hub.token = "good"; assert.match(await get({ ...env, REPO: "a/b" }), /does not see/); hub.fail = 403; assert.match(await get(), /Read and write/); hub.fail = -1; assert.match(await get(), /cannot be reached/);
});
await test("a token about to end is mentioned in the next report", async () => { const now = Date.parse("2027-12-20"), x = { ...good }; assert.match(issue(x, "2027-12-31", now).body, /ends on 2027-12-31/); assert.doesNotMatch(issue(x, "2028-02-01", now).body, /ends on/); });
await test("the question before a request, and other ways of asking", async () => { const r = await ask("OPTIONS"); assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-headers"), "Content-Type"); assert.equal((await ask("PUT", "x")).status, 405); });
console.log(n + " tests passed");
