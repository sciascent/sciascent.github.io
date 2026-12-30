"""The literature radar: topics as before, and authors: found by name or ORCID or picked from a paper, followed further back, their
papers put together with those of the topics; what is removed stays away; the same on another device. OpenAlex is played by this file.

  python tools/serve.py --root dist/site --port 8765 &
  python tools/seed.py --out out/seed.json
  python tests/test_radar.py
"""
import asyncio
import json
import os
import re
import sys
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE / "tests"))
from unfold import unfold  # noqa: E402

BASE, FAIL = os.environ.get("BASE", "http://127.0.0.1:8765"), []
SEED = json.loads((HERE / "out/seed.json").read_text())
ago = lambda n: (date.today() - timedelta(days=n)).isoformat()
O = "https://openalex.org/"
PEOPLE = {"A1": ("Ana Example", "University of Somewhere", "0000-0001-0000-0011"), "A2": ("Ana Example", "Another Institute", ""), "A3": ("Bo Sample", "University of Somewhere", "0000-0002-0000-0033"), "A7": ("<b>Zed</b> & Co", "", "")}
# id, title, days ago, authors
WORKS = [("W11", "Lysozyme again", 5, ["A1", "A3"]), ("W12", "Fields in pockets", 20, ["A1"]), ("W13", "An older idea", 200, ["A3", "A1"]), ("W14", "Before all that", 900, ["A1"]), ("W15", "Lysozyme and others", 9, ["A3"]), ("W16", "The other Ana", 3, ["A2"])]


def ok(what, good, more=""):
    print("ok  " if good else "FAIL", what, "" if good else str(more)[:600]); good or FAIL.append(what)


def person(i):
    n, inst, o = PEOPLE[i]
    return {"id": O + i, "display_name": n, "orcid": "https://orcid.org/" + o if o else None, "last_known_institutions": [{"display_name": inst}] if inst else [], "works_count": 1234, "cited_by_count": 56789, "topics": [{"display_name": "Enzyme catalysis"}, {"display_name": "Theory"}, {"display_name": "No"}]}


def answer(url, log):
    u = urlparse(url); q = {k: v[0] for k, v in parse_qs(u.query).items()}; log.append(unquote(url))
    if u.path == "/authors":
        L = [i for i, p in PEOPLE.items() if (q["filter"] == "orcid:" + p[2] if "filter" in q else all(w in p[0].lower() for w in q["search"].lower().split()))]
        return 200, {"meta": {"count": len(L) + (20 if q.get("search", "").lower() == "ana" else 0)}, "results": [person(i) for i in L]}
    if u.path.startswith("/works/"):
        w = next(w for w in WORKS if w[0] == u.path.split("/")[-1]); return 200, {"id": O + w[0], "authorships": [{"author": {"id": O + i, "display_name": PEOPLE[i][0], "orcid": None}, "institutions": [{"display_name": PEOPLE[i][1]}]} for i in w[3]]}
    if int(q.get("per-page", 25)) > 100: return 400, {"error": "per-page"}
    F = dict(f.split(":", 1) for f in q["filter"].split(",")); L = [w for w in WORKS if ago(w[2]) >= F.get("from_publication_date", "0")]
    if "authorships.author.id" in F: who = F["authorships.author.id"].split("|"); L = [w for w in L if set(who) & set(w[3])]
    else: t = F.get("title_and_abstract.search", F.get("default.search", "")).lower(); L = [w for w in L if any(a.strip() in w[1].lower() for a in t.split(" or "))]
    return 200, {"meta": {"count": len(L), "next_cursor": None}, "results": [{"id": O + w[0], "title": w[1], "doi": "https://doi.org/10.1/" + w[0], "publication_date": ago(w[2]), "type": "article", "language": "en", "cited_by_count": 0, "authorships": [{"author": {"display_name": PEOPLE[i][0]}} for i in w[3]], "open_access": {"is_oa": True}} for w in L]}


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)

        async def page(over, wide=False):
            c = await b.new_context(viewport={"width": 1280, "height": 800} if wide else {"width": 412, "height": 915}, reduced_motion="reduce", has_touch=not wide, is_mobile=not wide)
            p = await c.new_page(); p.errs, p.log, p.down, p.said = [], [], False, []

            async def route(r):
                if r.request.url.startswith(("http://127", "data:", "blob:")): await r.continue_()
                elif "api.openalex.org" in r.request.url and not p.down: s, body = answer(r.request.url, p.log); await r.fulfill(status=s, json=body, headers={"access-control-allow-origin": "*"})
                else: await r.abort()
            await c.route("**/*", route); p.on("pageerror", lambda e: p.errs.append(str(e)[:300])); p.on("dialog", lambda d: (p.said.append(d.message), asyncio.ensure_future(d.accept())))
            await p.goto(BASE + "/index.html"); await p.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,s[k])}", {**SEED, **over}); return p

        async def radar(p, wait=900):
            await p.goto("about:blank"); await p.goto(BASE + "/literature-hub.html#radar"); await p.wait_for_timeout(wait); return await (await p.query_selector("iframe.on")).content_frame()
        get = lambda p: p.evaluate("JSON.parse(localStorage.getItem('litradar.v1'))")

        async def shown(f, chip):
            await f.evaluate("c=>document.querySelector(`#chips [data-f=\"${c}\"]`).click()", chip); await f.wait_for_timeout(100); await unfold(f); return await f.evaluate("[...document.querySelectorAll('#list article')].map(a=>a.dataset.id)")
        EMPTY = {"litradar.v1": json.dumps({"topics": [], "works": [], "lastRun": 1})}

        # ---------------- from nothing: an author by name
        p = await page(EMPTY); f = await radar(p)
        nav = await p.evaluate("[...document.querySelectorAll('#nav [data-id]')].map(b=>b.dataset.id)"); ok("Topics comes after Radar", nav == ["papers", "radar", "graph", "citations"], nav)
        ok("an empty radar offers a topic first", await f.is_visible("#newTopic") and "Topic" in await f.get_attribute("#newTopic", "placeholder"))
        await f.click("[data-newtopic=author]"); ok("Author asks for a name", "ORCID" in await f.get_attribute("#newTopic", "placeholder") and await f.inner_text("#addTopic") == "Find")
        await f.fill("#newTopic", "ana"); await f.press("#newTopic", "Enter"); await p.wait_for_timeout(300); T = await f.inner_text("#who")
        ok("those who match, with what tells them apart", await f.locator("#who button").count() == 2 and "2 of 22 people" in T and "University of Somewhere" in T and "Another Institute" in T and "1,234 works" in T and "Enzyme catalysis" in T, T)
        fits = await f.evaluate("[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('#who button,#chips button,#kindSeg button,#addTopic')].map(b=>b.getBoundingClientRect()).filter(r=>r.width&&(r.height<36||r.right>innerWidth)).map(r=>[r.height,r.right])]"); ok("it fits a phone", fits == [0], fits)
        p.log.clear(); await f.click("#who button >> nth=0"); await p.wait_for_timeout(700); D = await get(p); t = D["topics"][0]
        ok("followed: name, profile and institution are kept", len(D["topics"]) == 1 and t["q"] == "Ana Example" and t["author"] == ["A1"] and t["inst"] == "University of Somewhere" and t["orcid"].endswith("0011"), t)
        ok("asked by the number of the author, a year back", any("authorships.author.id:A1" in x and "from_publication_date:" + ago(365) in x and "search" not in x for x in p.log), p.log)
        W = {w["id"]: w for w in D["works"]}; ok("their papers of the last year, not those of the other Ana; only the recent ones are new", set(W) == {"W11", "W12", "W13"} and not W["W11"]["seen"] and not W["W12"]["seen"] and W["W13"]["seen"], {k: v["seen"] for k, v in W.items()})
        ok("the chip is chosen and shows a person", await f.locator('#chips .tchip[aria-pressed=true] .i-user').count() == 1 and sorted(await shown(f, t["id"])) == ["W11", "W12", "W13"] and await f.inner_text("#total") == "2")
        ok("the bar is closed again", not await f.is_visible("#newTopic")); await f.click("#addBtn"); await f.click("[data-newtopic=author]"); await f.fill("#newTopic", "ana"); await f.click("#addTopic"); await p.wait_for_timeout(300); ok("who is followed already cannot be followed twice", await f.locator("#who button:disabled").count() == 1 and "You follow" in await f.inner_text("#who button:disabled"))

        # ---------------- ORCID, nobody, no connection
        for typed in ("0000-0002-0000-0033", "https://orcid.org/0000-0002-0000-0033", "0000000200000033"):
            await f.fill("#newTopic", typed); await f.click("#addTopic"); await p.wait_for_timeout(250); ok(f"by ORCID: {typed}", await f.locator("#who button").count() == 1 and "Bo Sample" in await f.inner_text("#who") and p.log[-1].endswith("filter=orcid:0000-0002-0000-0033"), p.log[-1])
        await f.fill("#newTopic", "qwerty"); await f.click("#addTopic"); await p.wait_for_timeout(250); ok("nobody: says so", "Nobody found" in await f.inner_text("#who"))
        await f.fill("#newTopic", "zed"); await f.click("#addTopic"); await p.wait_for_timeout(250); ok("a strange name is text, not code", await f.locator("#who button b >> nth=0").inner_text() == "<b>Zed</b> & Co" and "No institution listed" in await f.inner_text("#who"))
        p.down = True; await f.fill("#newTopic", "bo"); await f.click("#addTopic"); await p.wait_for_timeout(300); ok("no connection: says so", "No connection" in await f.inner_text("#who"), await f.inner_text("#who")); p.down = False

        # ---------------- a topic beside it: one paper, once
        await f.click("[data-newtopic=topic]"); ok("back to topics: the people are gone", not (await f.inner_text("#who")).strip() and "Topic" in await f.get_attribute("#newTopic", "placeholder")); p.log.clear()
        await f.fill("#newTopic", "lysozyme"); await f.click("#addTopic"); await p.wait_for_timeout(700); D = await get(p); tid = D["topics"][1]["id"]
        ok("a new topic asks only for itself, 45 days back", len(p.log) == 1 and "title_and_abstract.search:lysozyme" in p.log[0] and "from_publication_date:" + ago(45) in p.log[0], p.log)
        al = await shown(f, "all"); ok("a paper of both shows once under All, and in each of them", sorted(al) == ["W11", "W12", "W13", "W15"] and "W11" in await shown(f, tid) and "W11" in await shown(f, t["id"]) and len(D["works"]) == 5, al)
        await shown(f, "all"); ok("it says which author brought it", await f.locator('article[data-id=W11] .by').inner_text() == "Ana Example" and not await f.locator('article[data-id=W15] .by').count())
        await f.click("article[data-id=W11] [data-act=seen]"); await p.wait_for_timeout(200); D = await get(p); ok("seen once, seen everywhere", all(w["seen"] for w in D["works"] if w["id"] == "W11") and await f.inner_text("#total") == "2")

        # ---------------- from a paper
        await unfold(f); card = f.locator("article[data-id=W15]"); await card.locator(".q-more").click(); await p.wait_for_timeout(200); await f.locator(".lk-menu button", has_text="Follow an author").click(); await p.wait_for_timeout(400); L = await f.locator(".lk-menu").last.inner_text()
        ok("the authors of a paper, to follow", "Bo Sample" in L and "University of Somewhere" in L, L); await f.locator(".lk-menu button", has_text="Bo Sample").last.click(); await p.wait_for_timeout(700); D = await get(p); ok("one tap follows", [x.get("author") for x in D["topics"]] == [["A1"], None, ["A3"]], D["topics"])
        S = {w["id"]: w["seen"] for w in D["works"] if w["topic"] == D["topics"][2]["id"]}; ok("what was seen stays seen", S == {"W11": True, "W13": True, "W15": False}, S)

        # ---------------- removed means removed
        await shown(f, "all"); c15 = f.locator("article[data-id=W15]"); await c15.locator(".q-more").click(); await p.wait_for_timeout(200); await f.locator(".lk-menu button", has_text="Remove").click(); await p.wait_for_timeout(300); await f.click("#refreshBtn"); await p.wait_for_timeout(2200); D = await get(p)
        ok("a removed paper does not come back with the next check", not any(w["id"] == "W15" for w in D["works"]) and D["gone"] == ["W15"], D["gone"])
        # ---------------- filters
        await f.click("#moreBtn"); await f.click("#windowBtn"); ok("the filters have days for topics and for authors", [await f.input_value("#fDays"), await f.input_value("#fADays")] == ["45", "365"]); await f.fill("#fADays", "3000"); await f.select_option("#fMax", "500"); p.log.clear(); await f.click("#fApply"); await p.wait_for_timeout(2200); D = await get(p)
        ok("further back for authors only, a hundred at a time", any(w["id"] == "W14" for w in D["works"]) and all("per-page=100" in x for x in p.log) and sum(ago(3000) in x for x in p.log) == 2 and sum(ago(45) in x for x in p.log) == 1 and not any(x.get("err") for x in D["topics"]), [p.log, D["topics"]])
        # ---------------- the first page
        await p.goto(BASE + "/control-center.html"); await p.wait_for_timeout(1500); cc = await p.evaluate("[D.unseen.map(w=>w.id),D.topics.length]"); n = len({w["id"] for w in D["works"] if not w["seen"]}); ok("Main counts each new paper once, the older ones of authors too", len(cc[0]) == len(set(cc[0])) == n, [cc, n])
        await p.evaluate("show('apps')"); await p.wait_for_timeout(300); ok("and says what is followed", "1 topic, 2 authors" in await p.inner_text("#v-apps"), (await p.inner_text("#v-apps"))[:400])
        one = cc[0][0]; await p.evaluate("([i,t])=>OPS.radarSeen(i,t)", [one, next(w["topic"] for w in D["works"] if w["id"] == one)]); await p.wait_for_timeout(300); D2 = await get(p); ok("Seen there is seen everywhere", all(w["seen"] for w in D2["works"] if w["id"] == one))
        words = await p.evaluate("document.body.innerText+document.title"); ok("nothing calls it a control center any more", not re.search(r"control cent", words, re.I))
        # ---------------- unfollow
        f = await radar(p); aid = D["topics"][0]["id"]; await f.evaluate("i=>document.querySelector(`#chips [data-del=\"${i}\"]`).click()", aid); await p.wait_for_timeout(300); D = await get(p); ok("stop following: the author and what came with them go", "Stop following Ana Example" in p.said[-1] and not any(w["topic"] == aid for w in D["works"]) and len(D["topics"]) == 2, p.said)
        # ---------------- the topic map starts from topics, not people
        await p.evaluate("()=>{const d=JSON.parse(localStorage.getItem('paperlib.v1'));d.topics=[];d.papers.forEach(x=>x.tags=[]);d.papers[0].title='Bo Sample and lysozyme';localStorage.setItem('paperlib.v1',JSON.stringify(d))}"); await p.goto("about:blank"); await p.goto(BASE + "/literature-hub.html#graph"); await p.wait_for_timeout(900); g = await (await p.query_selector("iframe.on")).content_frame(); T = await g.inner_text("#main"); ok("the topic map offers radar topics, not authors", "lysozyme" in T and "Bo Sample" not in T, T)
        ok("no errors", not p.errs, p.errs); await p.context.close()

        # ---------------- there and back in a file, and damaged data
        p = await page({"litradar.v1": json.dumps({"topics": [{"id": "x", "q": "Ana Example", "author": ["A1"], "inst": "I"}, {"id": "y", "q": "Ana Example", "author": ["A2"], "inst": "J"}, {"id": "z", "q": 5, "author": "A9"}, {"id": "w", "q": "Bad", "author": [7, None]}], "works": [], "gone": ["W1", 3], "lastRun": 1})}); f = await radar(p, 3000); D = await get(p)
        ok("two people with one name are two", {w["topic"] for w in D["works"]} >= {"x", "y"} and not p.errs, [p.errs, D["topics"]])
        async with p.expect_download() as dl: await f.evaluate("document.querySelector('#exportBtn').click()")
        path = "/tmp/radar-test.json"; await (await dl.value).save_as(path); await p.evaluate("localStorage.setItem('litradar.v1','{\"topics\":[],\"works\":[],\"lastRun\":1}')"); f = await radar(p); await f.set_input_files("#importFile", path); await p.wait_for_timeout(400); D = await get(p); os.remove(path)
        ok("a backup brings authors back", [x.get("author") for x in D["topics"]][:2] == [["A1"], ["A2"]] and "W1" in D["gone"] and not p.errs, [D["topics"], p.errs])
        # the same author followed on two devices
        M = await p.evaluate("""()=>{const a={topics:[{id:'b1',q:'Ana Example',author:['A1']},{id:'b2',q:'Ana Example',author:['A2']}],works:[],gone:['W1','W2']},b={topics:[{id:'a1',q:'Ana Example',author:['A1']}],works:[],gone:['W3']};return SuiteData.merge(undefined,a,b,{key:'litradar.v1',remap:{}})}"""); ok("followed on two devices: one, and the other person stays", sorted(t["author"][0] for t in M["topics"]) == ["A1", "A2"] and set(M["gone"]) == {"W1", "W2", "W3"}, M)
        await p.context.close()
        # as it is on a computer, with the demo data
        p = await page({}, True); f = await radar(p); al = await shown(f, "all"); ok("the demo data: nine papers, one of them of a topic and an author", len(al) == len(set(al)) == 9, al); ok("no errors on a computer", not p.errs, p.errs); await p.context.close()
        await b.close()
    print("all good" if not FAIL else f"{len(FAIL)} failed: " + "; ".join(FAIL)); raise SystemExit(1 if FAIL else 0)


asyncio.run(main())
