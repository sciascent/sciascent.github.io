  /* ---------------------------------------------------------------- reminders (remind.js, part of suite-link.js)
     What is due is worked out here, and the device reminds: the phone by itself, also when the app is closed (android/…/Remind.java), a
     computer while SciAscent is open (desktop/app/main.js). A web page cannot, so the iPhone and the demo have none: can() is false.
       SuiteRemind.can()     is there anything here that could remind
       SuiteRemind.read()    {on: to-dos and deadlines, time: "09:00", timers: protocol timers}, kept on this device only
       SuiteRemind.ask()     the sheet where that is chosen
       SuiteRemind.offer()   asks once, after somebody gave something a date
       SuiteRemind.rings()   will the device itself ring for a timer? then the page need not
       SuiteRemind.timer()   a timer was started: the phone has to be allowed to ring
       SuiteRemind.list(now) what there is to remind of: [{id, at, kind: "day" | "timer", title, text, open}]
     One reminder a morning, for everything of that day. The list is made anew whenever something changes and handed over as a whole. */
  W.SuiteRemind = (function () {
    var KEY = "suite.remind", DAY = 864e5, top; try { top = W.top.document ? W.top : W; } catch (e) { top = W; }
    var phone = W.SuitesPhone || top.SuitesPhone, desk = top.SuitesDesktop && top.SuitesDesktop.remind ? top.SuitesDesktop : null;
    var can = function () { return !!(phone || desk); };
    function read() { var v = obj(S2(KEY)); return { on: !!v.on, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time) ? v.time : "09:00", timers: v.timers !== false, asked: v.asked || 0 }; }
    function S2(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    function save(p) { var v = read(); for (var k in p) v[k] = p[k]; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { say("Couldn't save"); } plan(); return v; }
    var info = function () { try { return phone ? JSON.parse(phone.info()) : { notify: true }; } catch (e) { return { notify: false }; } };
    var names = function () { return raw("suite.me").split(/[,;]/).map(norm).filter(Boolean); };
    function list(now) {
      now = now || Date.now(); var set = read(), out = [], me = names(), mineIs = function (o) { o = norm(o); return !o || /^(me|myself|eu|yo)$/.test(o) || me.indexOf(o) >= 0; };
      if (set.on) {
        var by = {}, put = function (d, rank, text, open) { (by[d] = by[d] || []).push({ r: rank, t: text, o: open }); }, shift = function (d, n) { var x = new Date(d + "T12:00"); x.setDate(x.getDate() - n); return day(x.getTime()); };
        var dd = obj(S2("deadlines.v1")), good = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(S(d)) && !isNaN(new Date(d + "T12:00")); };
        arr(dd.items).forEach(function (i) {
          if (!i || i.done || !good(i.date)) return; var t = clip(i.title, 90), o = "lab-notebook.html?" + new URLSearchParams({ pick: "dates", find: S(i.title).slice(0, 40) }) + "#deadlines";
          put(i.date, 0, "Deadline today" + (i.time ? ", " + i.time : "") + ": " + t, o); put(shift(i.date, 1), 1, "Deadline tomorrow: " + t, o); put(shift(i.date, 7), 3, "Deadline in a week: " + t, o);
        });
        var todo = function (a) { if (a && !a.done && good(a.due) && mineIs(a.owner)) put(a.due, 2, "To do: " + clip(a.text, 90), "lab-notebook.html?" + new URLSearchParams({ pick: "todos", find: S(a.text).slice(0, 40) }) + "#deadlines"); };
        arr(dd.todos).forEach(todo); arr(obj(S2("researchlog.v1")).entries).forEach(function (m) { if (m && m.kind === "meeting") arr(m.actions).forEach(todo); });
        Object.keys(by).sort().forEach(function (d) {
          var at = new Date(d + "T" + set.time).getTime(), L = by[d].sort(function (a, b) { return a.r - b.r; }); if (!(at > now) || at > now + 90 * DAY || out.length >= 60) return;
          out.push({ id: "day-" + d, at: at, kind: "day", title: L.length === 1 ? L[0].t : L.length + " things for today", text: L.length === 1 ? "" : L.slice(0, 7).map(function (x) { return x.t; }).join("\n") + (L.length > 7 ? "\nand " + (L.length - 7) + " more" : ""), open: L.length === 1 ? L[0].o : "control-center.html#today" });
        });
      }
      if (set.timers) arr(obj(S2("protocols.v1")).runs).forEach(function (r) {
        if (r && !r.ended) arr(r.timers).forEach(function (t) { if (t && t.state === "run" && t.end > now && t.end < now + 30 * DAY) out.push({ id: "timer-" + t.id, at: Math.round(t.end), kind: "timer", title: "Timer done: " + clip(t.label, 60), text: clip(r.title, 80), open: "lab-notebook.html?" + new URLSearchParams({ pick: "runs", at: S(r.id) }) + "#protocols" }); });
      });
      return out.sort(function (a, b) { return a.at - b.at; });
    }
    /* ---------------- handing it over: by the page around everything, which sees what its apps and other windows write ---------------- */
    var last = null, t = null, may = null;
    function plan() {
      if (W !== top) { if (top.SuiteRemind && top.SuiteRemind.plan) top.SuiteRemind.plan(); return; }
      if (!can()) return; clearTimeout(t); t = null;
      var now = info().notify; if (now !== may) { may = now; last = null; }          /* the phone sets nothing while it may not show it */
      try { var j = JSON.stringify(list()); if (j === last) return; last = j; if (phone) phone.remind(j); else desk.remind(JSON.parse(j)); } catch (e) { if (W.console) console.warn(e); }
    }
    var soon = function () { clearTimeout(t); t = setTimeout(plan, 900); };
    if (W === top && can()) {
      W.addEventListener("storage", function (e) { if (e.key === null || /^(deadlines\.v1|researchlog\.v1|protocols\.v1|suite\.me|suite\.remind)$/.test(e.key)) soon(); });
      D.addEventListener("visibilitychange", function () { if (D.hidden) plan(); else soon(); }); W.addEventListener("focus", soon); W.addEventListener("pagehide", plan);
      if (D.readyState === "complete") setTimeout(plan, 1500); else W.addEventListener("load", function () { setTimeout(plan, 1500); });
    }
    /* ---------------- choosing ---------------- */
    var allow = function () { if (phone && !info().notify) try { phone.askNotify(); } catch (e) { /* an older app around newer pages */ } };
    function ask() {
      if (!can()) return; var v = read();
      var d = dialog("lk-remind", '<style>.lk-remind .lk-tick span{opacity:1!important}.lk-remind .lk-tick + .lk-tick{border-top:0}</style><div class="lk-h"><div><b>Reminders</b><small>' + (phone ? "From the phone itself, also when SciAscent is closed" : "While SciAscent is open on this computer") + '</small></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" +
        '<label class="lk-tick"><span><b>To-dos and deadlines</b><small>One in the morning, when something is due: your to-dos of the day, and deadlines a week before, the day before and on the day</small></span><input type="checkbox" role="switch" data-r="on"' + (v.on ? " checked" : "") + "></label>" +
        '<div class="lk-f" data-time><label>At<input type="time" data-r="time" value="' + v.time + '" style="max-width:170px"></label></div>' +
        '<label class="lk-tick"><span><b>Protocol timers</b><small>' + (phone ? "Ring when a step is over, also with the phone locked" : "Ring when a step is over") + '</small></span><input type="checkbox" role="switch" data-r="timers"' + (v.timers ? " checked" : "") + "></label>" +
        '<p class="lk-e" data-no hidden>Android does not let SciAscent show notifications. <button type="button" data-set style="color:var(--t-accent)!important;min-height:36px">Change that</button></p>' +
        '<div class="lk-r"><button type="button" class="btn primary" data-lx style="padding:11px 22px;min-height:46px">Done</button></div>');
      var q = function (s) { return d.querySelector(s); }, paint = function () { var x = read(); q("[data-time]").hidden = !x.on; q("[data-no]").hidden = !phone || info().notify || !(x.on || (x.timers && x.asked > 1)); };
      d.addEventListener("change", function (e) { var k = e.target.dataset.r; if (!k) return; var p = { asked: 2 }; p[k] = k === "time" ? e.target.value || "09:00" : e.target.checked; save(p); if (e.target.checked) allow(); paint(); setTimeout(paint, 1200); });
      q("[data-set]").addEventListener("click", function () { try { phone.settings(); } catch (e) { /* none */ } });
      var back = function () { if (!D.hidden) paint(); }; D.addEventListener("visibilitychange", back); W.addEventListener("focus", back); d.addEventListener("close", function () { D.removeEventListener("visibilitychange", back); W.removeEventListener("focus", back); });
      paint();
    }
    return { KEY: KEY, can: can, read: read, save: save, list: list, plan: plan, ask: ask, info: info,
      rings: function () { return can() && read().timers && !!info().notify; },
      timer: function () { var v = read(); if (phone && v.timers && v.asked < 2 && !info().notify) { save({ asked: 2 }); allow(); } },
      offer: function () { var v = read(); if (!can() || v.on || v.asked) return; save({ asked: 1 }); setTimeout(function () { if (W.SuiteKit) W.SuiteKit.notice("Want to be reminded of it?", null, "ok", { label: "Reminders", run: ask }); }, 1500); } };
  })();
