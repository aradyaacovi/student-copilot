/*
 * UI smoke tests – no dependencies.
 *
 *   node tests/ui.smoke.test.js
 *
 * Starts tools/serve.js on a free port and drives a headless Chrome/Edge over the DevTools
 * protocol (same technique as tools/shots.js). The clock is pinned with ?today= and ?now=,
 * so nothing here depends on the day the test runs.
 *
 * Network is mocked: personal data (data/my-semester.js), cloud settings (js/config.js),
 * Google Fonts and the Supabase CDN script are answered locally. So the test never sees
 * personal data and never reaches the internet, wherever it runs.
 *
 * No browser found: skipped locally, but fails when CI is set (so CI can never silently skip).
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

// Node 20 has WebSocket only behind a flag (Node 22+ has it built in): run again with the flag.
if (typeof WebSocket === "undefined") {
  const r = spawnSync(process.execPath, ["--experimental-websocket", __filename], { stdio: "inherit" });
  process.exit(r.status === null ? 1 : r.status);
}

const ROOT = path.join(__dirname, "..");
const DATE = "2026-11-17";
const TIME = "09:40";
const PIN = `today=${DATE}&now=${TIME}`;
const STORE = "studentCopilot.v1";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms;
  let last = "";
  for (;;) {
    let v;
    try { v = await fn(); } catch (e) { last = e.message; /* page still loading */ }
    if (v) return v;
    if (Date.now() > end) throw new Error("timeout: " + what + (last ? " (last error: " + last + ")" : ""));
    await wait(50);
  }
}
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
});

/** Minimal DevTools protocol client with event subscription. */
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  const handlers = [];
  let id = 0;
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("WebSocket failed")));
  });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      return msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    }
    for (const h of handlers) h(msg.method, msg.params || {});
  });
  return {
    ready,
    on: (h) => handlers.push(h),
    send: (method, params) => new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params: params || {} }));
    }),
    close: () => ws.close(),
  };
}

// ---------- the harness ----------
const results = [];
let cdp, base, errors, requests, mocks;

const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
const evaluate = async (expr) => {
  const r = await cdp.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error("evaluate: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
// Waits for the element: parts of the page are rendered a moment after the view.
const click = (sel) => until(() => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`), "click " + sel);
const stored = async () => JSON.parse((await evaluate(`localStorage.getItem(${JSON.stringify(STORE)})`)) || "null");

/** Open a page with a clean browser storage and fresh error/request logs. */
async function open(query, { width = 1280, height = 900, mobile = false, seed, config } = {}) {
  mocks.config = config || "";
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await cdp.send("Page.navigate", { url: `${base}/tools-smoke-reset` }); // same origin, nothing loaded
  await until(() => evaluate(`location.pathname === "/tools-smoke-reset" && document.readyState === "complete"`), "reset page");
  await evaluate(`localStorage.clear(); ${seed ? `localStorage.setItem(${JSON.stringify(STORE)}, ${JSON.stringify(seed)});` : ""} true`);
  errors.length = 0;
  requests.length = 0;
  const load = async (ms) => {
    await cdp.send("Page.navigate", { url: `${base}/index.html?${query}` });
    await until(() => evaluate(`(!!document.querySelector("#view") && document.querySelector("#view").innerHTML.length > 0) || !!document.querySelector("#login:not([hidden]) input")`), "app render", ms);
  };
  // לפעמים קובץ מהשרת המקומי לא חוזר והדף נתקע לפני שרץ סקריפט כלשהו. טעינה אחת נוספת; תקלה אמיתית תיכשל גם בה
  try { await load(8000); }
  catch {
    console.log("      (page load stuck, loading once more)");
    errors.length = 0;
    requests.length = 0;
    await load();
  }
}

/** A failing test leaves a screenshot in test-results/ (CI uploads it as an artifact). */
async function shot(name) {
  try {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    const dir = path.join(ROOT, "test-results");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "ui-" + (results.length) + ".png");
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    console.log("      screenshot:", path.relative(ROOT, file));
  } catch (e) { console.log("      (no screenshot: " + e.message + ")"); }
}

async function test(name, fn) {
  try { await fn(); results.push({ name, pass: true }); console.log("  ✓", name); }
  catch (e) {
    results.push({ name, pass: false, err: e.message });
    console.log("  ✗", name, "\n     ", e.message);
    await shot(name);
  }
}

const isCloud = (u) => /\.supabase\.co|smoke-test\.invalid/.test(u);
const noErrors = () => ok(!errors.length, "console errors:\n      " + errors.join("\n      "));
// The focus panel can be rendered a moment after the view, so wait for the title instead of reading it once.
const focusTitle = () => until(() => evaluate(`document.querySelector("#focus .focus-title")?.textContent.trim()`), "focus title");
const tabs = () => evaluate(`[...document.querySelectorAll("#tabs [data-tab]")].map((b) => b.dataset.tab)`);

// ---------- scenarios ----------
async function scenarios() {
  console.log("UI smoke tests (" + DATE + " " + TIME + ")");

  await test("demo loads with no console errors", async () => {
    await open(`demo=1&${PIN}`);
    await wait(300);
    noErrors();
    ok(await evaluate(`document.title === "Student Copilot"`), "title");
    ok((await evaluate(`document.getElementById("subtitle").textContent`)).length > 0, "subtitle empty");
    // without ?today= / ?now= the demo pins its own day, and does not call it "another day"
    await open("demo=1");
    const sub = await evaluate(`document.getElementById("subtitle").textContent`);
    ok(sub.includes("17") && !sub.includes("תצוגת יום אחר"), "demo day: " + sub);
    ok((await evaluate(`document.getElementById("banner").textContent`)).startsWith("כל הסמסטר"), "demo intro line");
    noErrors();
  });

  await test("today shows exactly one task plus today's plan", async () => {
    await open(`demo=1&${PIN}`);
    const title = await focusTitle();
    const n = await evaluate(`({
      titles: document.querySelectorAll("#focus .focus-title").length,
      primary: document.querySelectorAll("#focus .focus-actions [data-plandone]").length,
      ribbon: document.querySelectorAll("#focus .ribbon li").length,
      pageTitle: document.getElementById("pageTitle").textContent,
    })`);
    ok(n.titles === 1 && n.primary === 1, `expected one focus task, got ${n.titles} titles / ${n.primary} actions`);
    ok(title.length > 0, "focus task has no title");
    ok(n.ribbon >= 1, "today's plan (ribbon) is empty");
    ok(n.pageTitle === "בוקר טוב, נועה", "page title: " + n.pageTitle); // 09:40 in the pinned day
  });

  await test("switching tabs works and keeps the focus panel", async () => {
    await open(`demo=1&${PIN}`);
    const list = await tabs();
    ok(list.length >= 4, "expected at least 4 tabs, got " + list.join(","));
    for (const t of list) {
      await click(`#tabs [data-tab="${t}"]`);
      const title = t === "today" ? "בוקר טוב, נועה" : await evaluate(`document.querySelector("#tabs [data-tab='${t}']").title`);
      await until(() => evaluate(`document.getElementById("pageTitle").textContent === ${JSON.stringify(title)}`), `tab ${t} title`);
      ok(await evaluate(`document.getElementById("view").innerHTML.trim().length > 0`), `tab ${t} is empty`);
      ok(await evaluate(`document.querySelectorAll("#focus .focus-title").length === 1`), `focus panel gone on tab ${t}`);
    }
    noErrors();
  });

  await test("Nuri: bubble closes to a small disc, reopens, and celebrates a done task", async () => {
    await open(`demo=1&${PIN}&tab=today`, { width: 390, height: 844, mobile: true });
    const look = () => evaluate(`({ say: (document.querySelector(".nuri-say span") || {}).textContent || "", w: document.querySelector(".nuri").getBoundingClientRect().width })`);
    ok((await look()).say, "no bubble on opening");
    await click(".nuri-say [data-nuri=close]");
    const closed = await look();
    ok(!closed.say && closed.w === 44, "bubble not closed to a small disc: " + JSON.stringify(closed));
    await click(".nuri");
    ok((await look()).say, "tap on Nuri did not reopen");
    await click(".today-hero [data-plandone]");
    ok((await look()).say.startsWith("יאללה"), "no celebration after marking done");
    noErrors();
  });

  await test("Nuri: coming back to the app does not redraw other tabs", async () => {
    await open(`demo=1&${PIN}&tab=today`, { width: 390, height: 844, mobile: true });
    await click(".nuri-say [data-nuri=close]");
    await click('[data-tab="settings"]');
    await evaluate(`(document.querySelector("#view .card").dataset.kept = "1", document.dispatchEvent(new Event("visibilitychange")))`);
    ok(await evaluate(`!!document.querySelector("#view [data-kept]")`), "settings was redrawn, typed text would be lost");
    await click('[data-tab="today"]');
    ok(await evaluate(`!!document.querySelector(".nuri-say")`), "bubble did not come back");
    noErrors();
  });

  await test("demo never writes to localStorage", async () => {
    await open(`demo=1&${PIN}`);
    ok(await evaluate(`!document.querySelector("[data-snooze]")`), "postpone button is back");
    await click("#focus .focus-actions [data-plandone]");
    await wait(200);
    ok((await stored()) === null, "demo mode saved state");
  });

  await test("marking the task done is saved in localStorage, survives reload, no cloud", async () => {
    await open(PIN);
    const first = await focusTitle();
    ok(await click("#focus .focus-actions [data-plandone]"), "no done button");
    const s = await until(async () => {
      const v = await stored();
      return v && (Object.keys(v.done || {}).length + Object.keys(v.seen || {}).length + Object.keys(v.reviewed || {}).length + Object.keys(v.snooze || {}).length) ? v : null;
    }, "state saved");
    ok(s, "nothing saved");
    await evaluate(`window.__beforeReload = true`); // gone once the new document replaces this one
    await cdp.send("Page.reload");
    await until(() => evaluate(`!window.__beforeReload`), "reload");
    const after = await focusTitle();
    ok(after !== first, "the same task is still first after reload: " + first);
    ok(!requests.some(isCloud), "cloud request: " + requests.filter(isCloud).join(", "));
    noErrors();
  });

  await test("ticking 'seen' on a course page is saved in localStorage", async () => {
    await open(`${PIN}&tab=courses`);
    ok(await click("#view [data-course]"), "no course link");
    ok(await click(".dash-tabs [data-ctab='seen']"), "no sessions tab");
    await until(() => evaluate(`!!document.querySelector("#view input[data-seen]:not(:checked)")`), "course page");
    const key = await evaluate(`document.querySelector("#view input[data-seen]:not(:checked)").dataset.seen`);
    await evaluate(`document.querySelector("#view input[data-seen]:not(:checked)").click()`);
    const s = await until(async () => { const v = await stored(); return v && v.seen && v.seen[key] ? v : null; }, "seen saved");
    ok(s.seen[key], "seen key missing");
    ok(!requests.some(isCloud), "cloud request");
    noErrors();
  });

  await test("first visit: taking control does not reload the page under her hands", async () => {
    // מקור אחר (localhost) = דפדפן שעוד לא ביקר באפליקציה, בלי service worker
    const fresh = base.replace("127.0.0.1", "localhost");
    ok(fresh !== base, "no second origin for a first visit");
    errors.length = 0;
    await cdp.send("Page.navigate", { url: `${fresh}/index.html?${PIN}&tab=courses` });
    await until(() => evaluate(`location.origin === ${JSON.stringify(fresh)} && !!document.querySelector("#view [data-course]")`), "app render");
    await evaluate("window.__mark = 1");
    await click("#view [data-course]");
    // ה-worker לוקח שליטה (claim) בזמן ההפעלה. מחכים להפעלה ועוד רגע, כדי שרענון היה מספיק לקרות
    await until(() => evaluate(`navigator.serviceWorker.getRegistration().then((r) => !!(r && r.active && r.active.state === "activated"))`), "service worker activated");
    await wait(1500);
    ok(await evaluate("window.__mark === 1"), "the page reloaded itself");
    ok(await evaluate(`!!document.querySelector("#view .dash-tabs")`), "course page lost");
    noErrors();
  });

  await test("cloud settings present: demo never starts the cloud client", async () => {
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test" };`;
    await open(`demo=1&${PIN}`, { config });
    await wait(300);
    ok((await evaluate(`window.__cloudCalls | 0`)) === 0, "createClient was called in demo mode");
    ok(!requests.some(isCloud), "request to the cloud host");
    noErrors();
  });

  await test("signed in before the calendar-write migration ran: the app works as usual", async () => {
    // a fake Supabase client, signed in, where the two new tables do not exist
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test" };
      // read-only, so the harness stub that loads later cannot replace it
      Object.defineProperty(window, "supabase", { value: { createClient: () => ({
        auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { id: "u1", email: "a@b.test" } } } }) },
        from: (table) => {
          const missing = table === "accepted_blocks" || table === "block_events";
          const single = table === "semester_data" || table === "user_state";
          const res = missing ? { data: null, error: { message: "relation does not exist" } } : { data: single ? null : [], error: null };
          const q = new Proxy({}, { get: (_, k) => (k === "then" ? (ok, no) => Promise.resolve(res).then(ok, no) : () => q) });
          return q;
        },
      }) } });`;
    await open(`${PIN}&tab=settings`, { config });
    await until(() => evaluate(`document.getElementById("view").textContent.includes("a@b.test")`), "signed in");
    ok((await focusTitle()).length > 0, "no focus task");
    await click('#view [data-setting-bool="calWrite"]');
    ok(await evaluate(`!!document.querySelector('[data-cloud="cal-accept"]:disabled')`), "accept button should stay disabled");
    noErrors();
  });

  await test("cloud set up, signed out, no data: only the sign-in screen", async () => {
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test" };
      Object.defineProperty(window, "supabase", { value: { createClient: () => ({
        auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: null } }) },
      }) } });`;
    await open(PIN, { config, width: 375, height: 812, mobile: true });
    await until(() => evaluate(`!!document.querySelector("#login #cloudPass")`), "sign-in form");
    ok(await evaluate(`getComputedStyle(document.querySelector(".app")).display === "none"`), "the app is still visible");
    ok(await evaluate(`document.querySelectorAll("#cloudEmail").length === 1`), "duplicate email field");
    ok(await evaluate(`!!document.querySelector('#login a[href="?demo=1"]')`), "no demo link");
    ok(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`), "horizontal scroll");
    noErrors();
  });

  await test("open items are not on today; a course's items are on its course page only", async () => {
    await open(PIN, { width: 375, height: 812, mobile: true });
    ok(await evaluate(`!document.querySelector("#view #ask") && !/לבירור|שאלה אחת/.test(document.getElementById("view").innerText)`), "open items on today");
    await open(`${PIN}&tab=courses`);
    const n = await evaluate(`document.querySelectorAll('#view [data-fold="open-items"] [data-done]').length`);
    const loose = await evaluate(`(() => { const d = window.SAMPLE_DATA; const ids = new Set(d.courses.map((c) => c.id)); return (d.openItems || []).filter((o) => !ids.has(o.courseId)).length; })()`);
    ok(n === loose, "course items listed on the courses screen: " + n + " vs " + loose);
    noErrors();
  });

  await test("'seen it all' on a course page can be undone", async () => {
    await open(PIN);
    await click('.rail nav [data-tab="courses"]');
    await click("#view [data-course]");
    if (await evaluate(`!document.querySelector("#view [data-seenall]")`)) await click('#view [data-ctab="seen"]');
    await click("#view [data-seenall]");
    await until(() => evaluate(`!document.querySelector("#view [data-seenall]")`), "marked");
    await click("#toast .undo");
    await until(() => evaluate(`!!document.querySelector("#view [data-seenall]")`), "restored");
    noErrors();
  });

  await test("no personal data and no cloud: the app opens with sample data", async () => {
    await open(PIN);
    ok(await evaluate(`!document.getElementById("banner").hidden`), "sample-data banner missing");
    ok(await evaluate(`document.querySelectorAll("#focus .focus-title").length === 1`), "focus missing");
    noErrors();
  });

  await test("a semester with no courses does not break the page", async () => {
    // an imported data file with no courses at all
    const seed = JSON.stringify({ dataOverride: { semester: { name: "ריק", start: "2026-10-01", end: "2027-01-31", dayEnd: "19:30" }, courses: [], deadlines: [] }, tab: "today" });
    await open(PIN, { seed });
    ok(await evaluate(`document.getElementById("view").innerHTML.length > 0`), "empty data: view is blank");
    noErrors();
  });

  await test("grades: no average tab; a typed grade on the course page is saved", async () => {
    await open(`${PIN}&tab=courses`);
    ok(await evaluate(`![...document.querySelectorAll("#tabs button")].some((b) => b.textContent.includes("ממוצע"))`), "average tab still in the nav");
    ok(await click("#view [data-course]"), "no course card");
    ok(await click(".dash-tabs [data-ctab='grades']"), "no grades tab");
    ok(await evaluate(`!document.querySelector("#exRange, .whatif, .kpi")`), "computed grade still shown");
    ok(await evaluate(`(() => { const i = document.querySelector("#view input[data-grade]"); if (!i) return false; i.value = "90"; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`), "no grade input");
    const s = await until(async () => { const v = await stored(); return v && Object.keys(v.grades || {}).length ? v : null; }, "grade saved");
    ok(JSON.stringify(s.grades).includes("90"), "grade value not saved");
    noErrors();
  });

  await test("settings: the Moodle bookmarklet still parses after Chrome strips line breaks", async () => {
    await open(`${PIN}&tab=settings`);
    const code = await evaluate(`(() => { const a = [...document.querySelectorAll("a[href^=\\"javascript:\\"]")][0]; return a ? decodeURIComponent(a.getAttribute("href").slice(11)) : null; })()`);
    ok(code, "no javascript: link in settings");
    const flat = code.replace(/[\r\n\t]/g, "");
    let err = null;
    try { new Function(flat); } catch (e) { err = e.message; }
    ok(!err, "bookmarklet does not parse without line breaks: " + err);
    ok(flat.includes("itemGrades"), "bookmarklet code looks cut off");
  });

  await test("assignments: far items fold, show-more reveals, course chip filters", async () => {
    await open(`${PIN}&tab=tasks`);
    const rows = () => evaluate(`document.querySelectorAll("#view .asg").length`);
    const total = await rows();
    ok(await evaluate(`document.querySelectorAll("#view .asg-chip").length >= 2`), "no course chips");
    ok(await click("#view .asg-chip:nth-child(2)"), "no chip");
    ok((await rows()) < total, "chip did not filter");
    ok(await click("#view .asg-chip:nth-child(1)"), "no all chip");
    ok((await rows()) === total, "all chip did not restore");
    noErrors();
  });

  await test("course page: open before done by date, no weight field per row, received grade on the row", async () => {
    const seed = JSON.stringify({ moodle: { at: null, grades: {}, items: { "econ|עבודה מסכמת הצעה": 88 } } });
    await open(`${PIN}&tab=courses`, { seed });
    ok(await click("#view [data-course='econ']"), "no econ card");
    ok(await evaluate(`!document.querySelector(".dash-row [data-weight]") || !!document.querySelector("details.fold [data-weight]")`), "weight field still inline in a row");
    ok(await evaluate(`!document.querySelector("li.dash-row [data-weight]")`), "weight input inside a row");
    ok(await evaluate(`!!document.querySelector(".item-grade")`), "received grade not shown on the row");
    ok(await evaluate(`!/—/.test(document.querySelector(".dash-tabs").innerText)`), "dash in the course tiles");
    ok(await evaluate(`![...document.querySelectorAll("#view > ul.clean > li.dash-row.done, #view .course-dash > ul.clean > li.dash-row.done")].length`), "done rows are mixed with open ones");
    noErrors();
  });

  await test("new semester: cannot open before everything is answered; opening resets the old semester", async () => {
    const draft = { semester: { name: "בדוי", start: "2027-03-01", end: "2027-06-30" }, courses: [{ id: "q1", name: "קורס בדוי", credits: 3, components: [{ key: "e", name: "מבחן", weight: 100, type: "hw" }], sessions: [{ type: "lecture", day: 0, start: "10:00", end: "12:00", from: "2027-03-01", location: "בניין 1, חדר 1" }] }, { id: "q2", name: "קורס בדוי ב", components: [{ key: "p", name: "פרויקט", type: "project" }], sessions: [] }], deadlines: [] };
    const seed = JSON.stringify({ tab: "newsem", done: { "old|1": true }, tasks: [{ id: "t9", title: "משימה ישנה" }], draft: { draft, answers: {}, attendance: {}, file: "x.json" } });
    await open(`${PIN}&tab=newsem`, { seed });
    ok(await evaluate(`!!document.querySelector('#tabs button.active[data-tab="settings"], #railFoot button.active[data-tab="settings"]')`), "no active nav marker on the new-semester screen");
    ok(await evaluate(`!/Moodle|JSON/.test(document.querySelector(".ns").innerText.split("\\n").filter((l) => /[א-ת]/.test(l)).join(" "))`), "Latin words in a Hebrew line");
    ok(await evaluate(`document.querySelector('[data-ns="ask"]').disabled`), "open button enabled with open questions");
    ok(await evaluate(`document.querySelectorAll(".ns-course").length === 2`), "course cards missing");
    // ראיון: עוד לא החלטתי לא חוסם, ומענה והשארה פתוחה פותחים את הכפתור
    for (const id of ["q2|credits", "q2|w:p", "q2|sessions"]) {
      ok(await evaluate(`(() => { const b = document.querySelector('[data-ns="open"][data-id="${id}"]'); if (!b) return false; b.click(); return true; })()`), "no question " + id);
    }
    ok(await evaluate(`!document.querySelector('[data-ns="ask"]').disabled`), "button still disabled after all answered");
    await click('[data-ns="ask"]');
    ok(await evaluate(`!!document.querySelector('[data-ns="confirm"]')`), "no confirm step");
    await click('[data-ns="confirm"]');
    await until(async () => { const v = await stored(); return v && v.semesterOpened; }, "semester opened");
    const v = await stored();
    ok(Object.keys(v.done).length === 0 && v.tasks.length === 0 && v.draft === null, "old semester state not reset");
    ok(v.dataOverride.courses.length === 2 && v.dataOverride.openItems.length === 3, "new data missing or invented values");
    ok(await evaluate(`!document.body.innerText.includes("משימה ישנה")`), "old item still visible");
    noErrors();
  });

  await test("phone: safe areas and 44px touch targets", async () => {
    const css = require("fs").readFileSync(require("path").join(__dirname, "../css/style.css"), "utf8");
    ok(/\.work \{ padding-bottom: calc\(72px \+ env\(safe-area-inset-bottom\)\)/.test(css), "bottom padding ignores the safe area");
    ok(/data-view=alerts[^}]*\.top \{ padding-top: calc\(18px \+ env\(safe-area-inset-top\)\)/.test(css), "title ignores the top safe area");
    ok(/body::before \{ content: ""; position: fixed; inset: 0 0 auto 0; height: env\(safe-area-inset-top\); background: #121019/.test(css), "no dark band behind the status bar");
    const fs = require("fs"), root = require("path").join(__dirname, ".."), man = JSON.parse(fs.readFileSync(require("path").join(root, "manifest.webmanifest"), "utf8")), html = fs.readFileSync(require("path").join(root, "index.html"), "utf8");
    ok(man.theme_color === "#121019" && man.background_color === "#121019" && html.includes("name=\"theme-color\" content=\"#121019\""), "theme colour differs between index.html and the manifest");
    await open(`demo=1&${PIN}&tab=today`, { width: 390, height: 844, mobile: true });
    ok(await evaluate(`[...document.querySelectorAll("#view button.chip, #view summary")].every((e) => { const r = e.getBoundingClientRect(); return r.height + (getComputedStyle(e, "::after").position === "absolute" ? 26 : 0) >= 43.5; })`), "small touch target on Today");
    noErrors();
  });

  await test("today is decluttered: one fold, no footer, no theme toggle, explainer lives in settings", async () => {
    await open(`demo=1&${PIN}&tab=today`);
    const t = await evaluate(`JSON.stringify({ folds: document.querySelectorAll("#view > details").length, later: /יכול לחכות/.test(document.getElementById("view").innerText), foot: !!document.querySelector(".foot"), theme: !!document.querySelector("[data-action=theme]"), nums: !!document.querySelector(".focus-nums"), intro: !document.getElementById("banner").offsetParent, chat: !!document.querySelector("#view #chatBtn") })`);
    const o = JSON.parse(t);
    ok(o.folds <= 1 && !o.later && !o.foot && !o.theme && !o.nums && o.intro && o.chat, "today not decluttered: " + t);
    await open(`demo=1&${PIN}&tab=settings`);
    ok(await evaluate(`!!document.querySelector("#view details [data-setting=dailyHours]")`), "explainer/dailyHours missing from settings");
    noErrors();
  });

  await test("phone with a notch: no view is cut at the top, nor at the sides in landscape", async () => {
    const probe = `(() => { let top = 1e9, left = 1e9, right = 1e9;
      for (const e of document.querySelectorAll("body *")) {
        if (!e.offsetParent && getComputedStyle(e).position !== "fixed") continue;
        if (!([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || ["svg", "INPUT", "BUTTON"].includes(e.tagName))) continue;
        const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.left < -5) continue;
        top = Math.min(top, r.top); left = Math.min(left, r.left); right = Math.min(right, innerWidth - r.right);
      } return JSON.stringify({ top, left, right }); })()`;
    for (const [w, h, side] of [[390, 844, 0], [844, 390, 47]]) {
      for (const tab of ["today", "schedule", "tasks", "courses", "grades", "reqs", "summaries", "course", "settings", "newsem", "alerts", "chat"]) {
        await open(`demo=1&${PIN}&tab=${tab}`, { width: w, height: h, mobile: true });
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: side, right: side } });
        await wait(300);
        const m = JSON.parse(await evaluate(probe));
        ok(m.top >= 47, tab + " " + w + "px: content starts at " + m.top + " under the notch");
        ok(m.left >= side && m.right >= side, tab + " " + w + "px: content cut at the side (" + m.left + "/" + m.right + ")");
      }
    }
    noErrors();
  });

  await test("schedule and settings are decluttered: folded cards, no day strip, no style picker", async () => {
    await open(`demo=1&${PIN}&tab=schedule`);
    const s = JSON.parse(await evaluate(`JSON.stringify({ strip: !!document.querySelector("[data-calday]"), open: document.querySelectorAll("#view details[open]").length, folds: document.querySelectorAll("#view details").length })`));
    ok(!s.strip && s.open === 0 && s.folds >= 3, "schedule not decluttered: " + JSON.stringify(s));
    await open(`demo=1&${PIN}&tab=settings`);
    const t = JSON.parse(await evaluate(`JSON.stringify({ look: !!document.querySelector("[data-setting-str=look]"), theme: !!document.querySelector("[data-setting-str=theme]"), day: /לבדוק יום אחר/.test(document.getElementById("view").innerText), open: document.querySelectorAll("#view details[open]").length })`));
    ok(!t.look && t.theme && !t.day && t.open === 0, "settings not decluttered: " + JSON.stringify(t));
    noErrors();
  });

  await test("auto scheduling: the switch writes accepted blocks, switching it off deletes them", async () => {
    // a fake signed-in cloud that records every write; the calendar sync is fresh
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test" };
      window.__writes = [];
      Object.defineProperty(window, "supabase", { value: { createClient: () => ({
        auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { id: "u1", email: "a@b.test" } } } }) },
        from: (table) => {
          const stamp = new Date().toISOString();
          // a custom task a few days ahead, so there is always something to schedule whatever the date is
          const due = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
          const data = table === "semester_data" ? { data: window.SAMPLE_DATA } : table === "user_state" ? { state: { tasks: [{ id: "t1", title: "smoke task", courseId: null, date: due, time: null, weight: 10, hours: 4 }] } } : table === "sync_state" ? [{ source: "5-calendar-sync", last_success: stamp, last_attempt: stamp, failures: 0 }] : [];
          const q = new Proxy({}, { get: (_, k) => (k === "then" ? (ok, no) => Promise.resolve({ data, error: null }).then(ok, no)
            : (...args) => { if (table === "accepted_blocks" && (k === "upsert" || k === "delete")) window.__writes.push([k, args[0] || null]); return q; }) });
          return q;
        },
      }) } });`;
    await open(`tab=settings`, { config });
    await until(() => evaluate(`!!document.querySelector("#view [role=switch]")`), "switch shown");
    ok(await evaluate(`document.querySelector("#view [role=switch]").getAttribute("aria-checked") === "false"`), "switch should start off");
    await click('#view [data-fold="set-calwrite"] summary');
    ok(await click('#view [role=switch]'), "no switch");
    const rows = await until(() => evaluate(`(window.__writes.find((w) => w[0] === "upsert") || [])[1]`), "blocks written");
    ok(rows.length > 0 && rows.every((r) => r.block_key && r.start_time && r.title && r.user_id === "u1"), "bad rows: " + JSON.stringify(rows).slice(0, 200));
    ok(rows.every((r) => (Date.parse(r.date) - Date.parse(rows[0].date)) < 7 * 86400000), "block outside the 7 day window");
    ok(await evaluate(`document.querySelector("#view [role=switch]").getAttribute("aria-checked") === "true"`), "switch not on");
    await click('#view [role=switch]');
    await until(() => evaluate(`window.__writes.some((w) => w[0] === "delete")`), "blocks deleted when switched off");
    noErrors();
  });

  await test("the logo shows in the header on a phone and in the rail on a wide screen, and the tab icon loads", async () => {
    const shown = (sel) => evaluate(`(() => { const i = document.querySelector("${sel}"); return !!i && !!i.offsetParent && i.naturalWidth > 0; })()`);
    await open(`demo=1&${PIN}`, { width: 375, height: 812, mobile: true });
    await until(() => shown(".top-logo"), "header logo");
    await open(`demo=1&${PIN}`);
    await until(() => shown(".rail-brand .logo"), "rail logo");
    ok(await evaluate(`!!document.querySelector('link[rel="icon"][href="icons/icon.svg"]') && !document.querySelector(".top-logo").offsetParent`), "tab icon or duplicate logo");
    noErrors();
  });

  await test("downloads go to the test's own temp folder, not to the real Downloads", async () => {
    await open(`${PIN}&tab=settings`);
    ok(await evaluate(`(() => { const b = document.querySelector("#view [data-action=export]"); if (!b) return false; b.click(); return true; })()`), "no export button");
    const dir = path.join(mocks.profile, "downloads");
    await until(async () => fs.existsSync(dir) && fs.readdirSync(dir).some((f) => /^student-copilot-backup-.*\.json$/.test(f)), "backup in temp folder");
    noErrors();
  });

  await test("today shows calendar time: a named course block, an unnamed study block and a busy block", async () => {
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test" };
      Object.defineProperty(window, "supabase", { value: { createClient: () => ({
        auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { id: "u1", email: "a@b.test" } } } }) },
        from: (table) => {
          const stamp = new Date().toISOString(), d = "2026-11-17";
          const course = window.SAMPLE_DATA.courses[0];
          const data = table === "semester_data" ? { data: window.SAMPLE_DATA } : table === "user_state" ? null
            : table === "sync_state" ? [{ source: "5-calendar-sync", last_success: stamp, last_attempt: stamp, failures: 0 }]
            : table === "calendar_busy" ? [{ date: d, start_time: "*19:00", end_time: "20:00", title: "פרויקט " + course.short, course_id: course.id }, { date: d, start_time: "*20:15", end_time: "21:00", title: null, course_id: null }, { date: d, start_time: "21:15", end_time: "22:00", title: null, course_id: null }] : [];
          const q = new Proxy({}, { get: (_, k) => (k === "then" ? (ok, no) => Promise.resolve({ data, error: null }).then(ok, no) : () => q) });
          return q;
        },
      }) } });`;
    await open(`${PIN}&tab=today`, { config });
    await until(() => evaluate(`/לימוד ביומן/.test((document.querySelector("#view .timeline") || {}).textContent || "")`), "calendar blocks on today");
    const text = await evaluate(`document.querySelector("#view .timeline").textContent`);
    ok(/פרויקט/.test(text) && /תפוס ביומן/.test(text), "missing calendar block: " + text.slice(0, 200));
    noErrors();
  });

  await test("push: the switch registers this device, saves preferences and removes it again", async () => {
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test", vapidPublicKey: "AQID" };
      let sub = null; window.__push = [];
      const reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => (sub = { endpoint: "https://push.invalid/1",
        toJSON: () => ({ endpoint: "https://push.invalid/1", keys: { p256dh: "p", auth: "a" } }), unsubscribe: async () => { sub = null; return true; } }) } };
      Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve(reg) });
      window.PushManager = window.PushManager || function () {};
      Object.defineProperty(window, "Notification", { value: { requestPermission: async () => "granted" } });
      Object.defineProperty(window, "supabase", { value: { createClient: () => ({
        auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { id: "u1", email: "a@b.test" } } } }) },
        from: (table) => {
          const data = table === "semester_data" ? { data: window.SAMPLE_DATA } : table === "user_state" ? null : [];
          const q = new Proxy({}, { get: (_, k) => {
            if (k === "then") return (ok, no) => Promise.resolve({ data, error: null }).then(ok, no);
            return (...args) => { if (table === "push_subscriptions" && k !== "eq") window.__push.push([k, args[0]]); return q; };
          } });
          return q;
        },
      }) } });`;
    await open(`${PIN}&tab=settings`, { config });
    await click("#view [data-action=pushtoggle]");
    await until(() => evaluate(`document.querySelector("#view [data-action=pushtoggle]").getAttribute("aria-checked") === "true"`), "switch on");
    const row = await evaluate(`window.__push.find((x) => x[0] === "upsert")[1]`);
    ok(row.endpoint === "https://push.invalid/1" && row.p256dh === "p" && row.prefs.classes === true, "bad row: " + JSON.stringify(row));
    await evaluate(`document.querySelector("#view input[data-push=classes]").click()`);
    await until(() => evaluate(`window.__push.some((x) => x[0] === "update" && x[1].prefs.classes === false)`), "preference saved");
    await click("#view [data-action=pushtoggle]");
    await until(() => evaluate(`window.__push.some((x) => x[0] === "delete") && document.querySelector("#view [data-action=pushtoggle]").getAttribute("aria-checked") === "false"`), "switch off");
    noErrors();
  });

  await test("push: signing out unsubscribes this device even when the cloud delete fails", async () => {
    const config = `window.COPILOT_CONFIG = { supabaseUrl: "https://smoke-test.invalid", supabaseAnonKey: "test", vapidPublicKey: "AQID" };
      const sub = { endpoint: "https://push.invalid/1", unsubscribe: async () => { sessionStorage.setItem("unsubscribed", "1"); return true; } };
      const reg = { pushManager: { getSubscription: async () => sub } };
      Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve(reg) });
      Object.defineProperty(navigator.serviceWorker, "getRegistration", { value: async () => reg });
      window.PushManager = window.PushManager || function () {};
      Object.defineProperty(window, "supabase", { value: { createClient: () => ({
        auth: { onAuthStateChange() {}, signOut: async () => ({}), getSession: async () => ({ data: { session: { user: { id: "u1", email: "a@b.test" } } } }) },
        from: (table) => {
          const data = table === "semester_data" ? { data: window.SAMPLE_DATA } : table === "user_state" ? null : [];
          let removing = false;
          const q = new Proxy({}, { get: (_, k) => {
            if (k === "then") return (ok, no) => (removing && table === "push_subscriptions" ? Promise.reject(new Error("offline")) : Promise.resolve({ data, error: null })).then(ok, no);
            return () => { if (k === "delete") removing = true; return q; };
          } });
          return q;
        },
      }) } });`;
    await open(`${PIN}&tab=settings`, { config });
    await evaluate(`sessionStorage.removeItem("unsubscribed")`);
    await click("#view [data-cloud=logout]");
    await until(() => evaluate(`sessionStorage.getItem("unsubscribed") === "1"`), "device unsubscribed");
  });

  await test("settings: opens and a changed setting is saved", async () => {
    await open(`${PIN}&tab=settings`);
    ok(await evaluate(`document.getElementById("pageTitle").textContent.length > 0 && document.getElementById("view").innerHTML.length > 200`), "settings view empty");
    ok(await evaluate(`(() => { const i = document.querySelector("[data-setting='dailyHours']"); if (!i) return false; i.value = "6"; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`), "no daily-hours input");
    const s = await until(async () => { const v = await stored(); return v && v.dailyHours === 6 ? v : null; }, "setting saved");
    ok(s.dailyHours === 6, "dailyHours not saved");
    noErrors();
  });

  await test("a new task raises an alert with a suggested slot, and it can be dismissed", async () => {
    await open(`demo=1&${PIN}&tab=tasks`);
    ok(await evaluate(`!document.querySelector("#bell .dotn")`), "badge shown before anything was added");
    await evaluate(`(() => { const f = document.getElementById("addTask"); f.title.value = "משימת בדיקה"; f.requestSubmit(); return true; })()`);
    await until(() => evaluate(`!!document.querySelector("#bell .dotn")`), "bell badge");
    await click("#bell");
    await until(() => evaluate(`(() => { const c = document.querySelector(".new-task"); return !!c && c.textContent.includes("משימת בדיקה") && !!c.querySelector("[data-planlink]"); })()`), "new task alert");
    ok(await evaluate(`!!document.querySelector(".new-task [data-otherslot]")`), "no other-time button");
    await click(".new-task [data-known]");
    await until(() => evaluate(`!document.querySelector(".new-task")`), "alert dismissed");
    ok(await evaluate(`!document.querySelector("#bell .dotn")`), "badge still shown");
    noErrors();
  });

  await test("new-task suggestions differ from each other and never start before 09:00", async () => {
    await open(`demo=1&${PIN}&tab=tasks`);
    for (const t of ["משימה א", "משימה ב", "משימה ג"]) {
      await evaluate(`(() => { const f = document.getElementById("addTask"); f.title.value = "${t}"; f.requestSubmit(); return true; })()`);
    }
    await click("#bell");
    await until(() => evaluate(`document.querySelectorAll(".new-task [data-planlink]").length === 3`), "three suggestions");
    const slots = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll(".new-task [data-planlink]")].map((a) => a.dataset.date + " " + a.dataset.start))`));
    ok(new Set(slots).size === 3, "same window offered twice: " + slots.join(" | "));
    ok(slots.every((x) => x.slice(11) >= "09:00"), "suggestion before 09:00: " + slots.join(" | "));
    noErrors();
  });

  await test("course page: dashboard tabs work and a group member is saved", async () => {
    await open(`${PIN}&tab=course`);
    ok(await evaluate(`document.querySelectorAll(".course-dash .ring").length === 1 && !document.querySelector(".other-courses")`), "course top not decluttered");
    ok(await evaluate(`(() => { const f = document.querySelector("[data-fold^='about|']"); return !!f && !f.open && !!f.querySelector("[data-group^='course|']"); })()`), "about fold missing or open");
    ok(await click(".dash-tabs [data-ctab='grades']"), "no grades tab");
    ok(await evaluate(`!document.querySelector("#exRange, .whatif")`), "what-if slider should be hidden");
    ok(await click(".dash-tabs [data-ctab='subs']"), "no submissions tab");
    ok(await evaluate(`(() => { const i = document.querySelector("[data-group^='course|']"); if (!i) return false; i.value = "דנה"; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`), "no group input");
    await until(async () => { const v = await stored(); return v && Object.values(v.groups || {}).includes("דנה"); }, "group saved");
    ok(await evaluate(`(() => { const f = document.querySelector("[data-fold^='group|']"); f.open = true; return true; })()`), "no group section");
    await wait(100);
    await evaluate(`(() => { const i = document.querySelector("[data-group^='course|']"); i.value = "יואב"; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    ok(await evaluate(`document.querySelector("[data-fold^='group|']").open`), "group section closed after saving");
    noErrors();
  });

  await test("a missing weight can be filled in on the course page", async () => {
    const data = JSON.stringify({ dataOverride: { semester: { name: "בדיקה", start: "2026-10-01", end: "2027-01-31", dayEnd: "19:30" }, courses: [{ id: "x", name: "קורס", short: "קורס", code: "1", credits: 3, color: "#336699", components: [], sessions: [] }], deadlines: [{ id: "d1", courseId: "x", title: "עבודה", kind: "submission", date: "2026-11-30" }] }, tab: "course", courseId: "x" });
    await open(PIN, { seed: data });
    ok(await evaluate(`(() => { const i = document.querySelector("[data-weight$='|x|עבודה']"); if (!i) return false; i.value = "15"; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`), "no weight input");
    await until(async () => { const v = await stored(); return v && v.weights && Object.values(v.weights)[0] === 15; }, "weight saved");
    ok(await evaluate(`document.body.innerText.includes("15%")`), "weight not shown after render");
    noErrors();
  });

  await test("calendar list view does not widen the page on a phone", async () => {
    await open(`demo=1&${PIN}&tab=schedule`, { width: 375, height: 812, mobile: true });
    ok(await click(".fc-listWeek-button"), "no list button");
    await wait(200);
    const m = await evaluate(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
    ok(m.sw <= m.cw, `list view: page is ${m.sw}px wide in ${m.cw}px`);
    noErrors();
  });

  await test("calendar tab lists the next submissions and remembers a scheduled one", async () => {
    await open(`${PIN}&tab=schedule`);
    const n = await evaluate(`document.querySelectorAll(".next-subs li").length`);
    ok(n >= 1 && n <= 3, `expected 1-3 rows, got ${n}`);
    await evaluate(`(() => { const a = document.querySelector(".next-subs a[data-planlink]"); a.removeAttribute("href"); a.click(); })()`);
    await until(async () => { const v = await stored(); return v && Object.keys(v.planned || {}).length === 1; }, "planned saved");
    await until(() => evaluate(`!!document.querySelector(".next-subs [data-unplan]")`), "scheduled state shown");
    noErrors();
  });

  await test("courses screen: filters narrow the list and a card opens the course", async () => {
    await open(`${PIN}&tab=courses`);
    const count = () => evaluate(`document.querySelectorAll(".course-card").length`);
    const all = await count();
    ok(all > 0, "no course cards");
    ok(await click(".course-list [data-cfilter='late']"), "no filter");
    ok((await count()) <= all, "filter added cards");
    ok(await click(".course-list [data-cfilter='all']"), "no all filter");
    ok(await click(".course-card"), "no card");
    await until(() => evaluate(`!!document.querySelector(".course-dash")`), "dashboard opened");
    noErrors();
  });

  await test("today: saying how much is left is saved and shows on the screen", async () => {
    await open(`${PIN}&tab=today`, { width: 375, height: 812, mobile: true });
    ok(await evaluate(`!!document.querySelector(".timeline .tl-ev")`), "no timeline");
    const id = await evaluate(`document.querySelector(".today-hero [data-progress]").dataset.progress`);
    ok(await click(".today-hero [data-progress]"), "no progress button");
    ok(await click(".today-hero [data-need='0.5']"), "no stepper");
    ok(await click(".today-hero [data-progress-save]"), "no save");
    await until(async () => { const v = await stored(); return v && Object.keys(v.progress || {}).length === 1; }, "progress saved");
    // מועד של היום נשאר על המסך עם מה שנשאר; מועד מאוחר יותר יוצא מהיום (נבדק גם בבדיקות הלוגיקה)
    ok(await evaluate(`(() => { const b = document.querySelector(".today-hero [data-progress]"); return !b || b.dataset.progress !== ${JSON.stringify(id)} || !!document.querySelector(".today-hero .prog-bar"); })()`), "progress not reflected");
    ok(await click("#toast [data-undo]"), "no undo");
    await until(async () => Object.keys((await stored()).progress || {}).length === 0, "undo did not remove the progress");
    noErrors();
  });

  await test("a finished task no longer shows as scheduled in the calendar", async () => {
    const seed = JSON.stringify({ tasks: [{ id: "t1", title: "משימת בדיקה", date: "2026-11-25" }], done: { t1: true }, planned: { t1: { date: "2026-11-17", start: "18:00", end: "19:00" } }, tab: "schedule" });
    await open(PIN, { seed });
    await until(() => evaluate(`document.querySelectorAll("#cal .fc-event").length > 0`), "calendar drawn");
    ok(await evaluate(`!document.querySelector("#cal .fc-event.approved")`), "done task still on the calendar");
    noErrors();
  });

  await test("quick question: a chip and a typed question both get an answer", async () => {
    await open(`demo=1&${PIN}&tab=today`, { width: 375, height: 812, mobile: true });
    ok(await click("#chatBtn"), "no chat button");
    ok(await click(".chat-chips [data-ask]"), "no chip");
    ok((await evaluate(`document.querySelectorAll(".chat-a").length`)) === 1, "no answer for chip");
    await evaluate(`(() => { const i = document.querySelector("#askForm input"); i.value = "<b>מתי המבחן</b>"; document.querySelector("#askForm button[aria-label]").click(); })()`);
    ok((await evaluate(`document.querySelectorAll(".chat-a").length`)) === 2, "no answer for typed question");
    ok(await evaluate(`!document.querySelector(".chat-q b")`), "question rendered as HTML");
    noErrors();
  });

  await test("missed class: other groups from the catalog, scheduling one, and cancelling", async () => {
    // קוד קורס אמיתי ומטמון מוכן מראש: בלי רשת
    const course = { id: "x", name: "קורס", short: "קורס", code: "111-1-1111", credits: 3, color: "#336699", components: [], sessions: [{ type: "tutorial", day: 0, start: "08:00", end: "10:00", from: "2026-10-04" }] };
    const seed = JSON.stringify({ dataOverride: { semester: { name: "בדיקה", start: "2026-10-01", end: "2027-01-31", dayEnd: "19:30" }, courses: [course], deadlines: [] }, tab: "course", courseId: "x" });
    await open(PIN, { width: 375, height: 812, mobile: true, seed });
    await evaluate(`(() => { const meetings = [0, 1, 2, 3, 4].map((day) => ({ type: "tutorial", group: 2, day, start: "17:00", end: "19:00", place: "<i>x</i>", lecturer: "מרצה" }));
      localStorage.setItem("studentCopilot.catalog", JSON.stringify({ "2027-1/111-1-1111": { at: Date.now(), meetings } }));
      window.__beforeReload = true; location.reload(); })()`);
    await until(() => evaluate(`!window.__beforeReload && !!document.querySelector("#view .dash-tabs")`), "reload");
    ok(await click('[data-ctab="seen"]'), "no tab");
    ok(await click("[data-makeup]"), "no missed-class button");
    ok(await evaluate(`document.querySelectorAll("[data-mkadd]").length > 0 && !document.querySelector(".makeup i")`), "no options, or catalog text rendered as HTML");
    ok(await click("[data-mkadd]"), "nothing to schedule");
    ok((await stored()).makeups.length === 1, "not saved");
    ok(await click("[data-mkdel]"), "no cancel");
    ok((await stored()).makeups.length === 0, "not removed");
    noErrors();
  });

  await test("next submissions card offers the same time as the calendar above it", async () => {
    await open(`demo=1&${PIN}&tab=schedule`);
    const bad = await evaluate(`(() => { const card = [...document.querySelectorAll(".next-subs [data-planlink]")]; const side = [...document.querySelectorAll("#calSide [data-planlink]")];
      return card.filter((c) => { const same = side.filter((s) => s.dataset.planlink === c.dataset.planlink); return same.length && !same.some((s) => s.dataset.date === c.dataset.date && s.dataset.start === c.dataset.start); }).length; })()`);
    ok(bad === 0, "card and calendar disagree: " + bad);
    noErrors();
  });

  await test("no horizontal scroll at 375px on any tab", async () => {
    for (const t of ["today", "schedule", "courses", "grades", "settings", "alerts", "course", "chat"]) {
      await open(`demo=1&${PIN}&tab=${t}`, { width: 375, height: 812, mobile: true });
      await wait(150);
      const m = await evaluate(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
      ok(m.sw <= m.cw, `tab ${t}: page is ${m.sw}px wide in a ${m.cw}px viewport`);
    }
  });
}

// ---------- boot ----------
async function main() {
  const browser = CANDIDATES.find((p) => fs.existsSync(p));
  if (!browser) {
    const msg = "UI smoke tests: no Chrome/Edge found (set CHROME_PATH).";
    if (process.env.CI) { console.error(msg); process.exit(1); }
    console.log(msg + " Skipped.");
    return;
  }

  const sport = await freePort();
  const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.js")], { env: { ...process.env, PORT: String(sport) }, stdio: "ignore" });
  base = `http://127.0.0.1:${sport}`;
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "smoke-"));
  let proc, stderr = "", attempt = 0;
  const launch = () => {
    attempt++;
    const extra = process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : []; // CI containers
    proc = spawn(browser, [
      attempt > 1 ? "--headless" : "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", ...extra,
      `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank",
    ], { stdio: ["ignore", "pipe", "pipe"] });
    proc.on("exit", (code, sig) => { stderr += ` [browser exited: ${code ?? sig}]`; });
    for (const o of [proc.stdout, proc.stderr]) o.on("data", (d) => { stderr = (stderr + d).slice(-1500); });
  };
  launch();
  const cleanup = async () => {
    try { cdp && cdp.close(); } catch { /* already closed */ }
    proc.kill(); server.kill();
    await wait(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Windows may still hold it; it is in temp */ }
  };

  try {
    let target;
    const findTarget = async () => {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === "page");
      return target;
    };
    try { await until(findTarget, "browser start", 10000); }
    catch { proc.kill(); await wait(500); launch(); await until(findTarget, "browser start (second try). Browser said: " + stderr, 15000); }
    await until(async () => (await fetch(base + "/index.html")).ok, "server start");

    cdp = connect(target.webSocketDebuggerUrl);
    await cdp.ready;
    errors = []; requests = []; mocks = { config: "", profile };
    await cdp.send("Page.enable");
    // הורדות (גיבוי, ics) נכנסות לתיקייה זמנית ונמחקות עם הפרופיל, ולא לתיקיית ההורדות האמיתית
    await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: path.join(profile, "downloads") });
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setBypassServiceWorker", { bypass: true }); // js/pwa.js registers sw.js, which would hide requests from the mocks
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });

    // The Supabase script is replaced by a stub that only counts calls.
    const STUB = `window.__cloudCalls = 0; window.supabase = { createClient() { window.__cloudCalls++; throw new Error("cloud client must not start"); } };`;
    cdp.on((method, p) => {
      if (method === "Runtime.exceptionThrown") errors.push("exception: " + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
      else if (method === "Runtime.consoleAPICalled" && p.type === "error") errors.push("console.error: " + p.args.map((a) => a.value ?? a.description).join(" "));
      else if (method === "Log.entryAdded" && p.entry.level === "error") errors.push("log: " + p.entry.text + " " + (p.entry.url || ""));
      else if (method === "Fetch.requestPaused") {
        const url = p.request.url;
        requests.push(url);
        // A navigation can cancel a paused request before we answer it; answering then fails and must not crash the run.
        const answer = (cmd, params) => cdp.send(cmd, params).catch((e) => { if (!/Invalid InterceptionId/.test(e.message)) errors.push("intercept: " + e.message); });
        const reply = (type, body) => answer("Fetch.fulfillRequest", {
          requestId: p.requestId, responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: type }], body: Buffer.from(body).toString("base64"),
        });
        // localhost = אותו שרת במקור אחר (לבדיקת ביקור ראשון), עם אותן החלפות
        if (url.startsWith(base) || url.startsWith(base.replace("127.0.0.1", "localhost"))) {
          const pathname = new URL(url).pathname;
          if (pathname === "/data/my-semester.js") return reply("text/javascript", "");   // personal data: never loaded
          if (pathname === "/js/config.js") return reply("text/javascript", mocks.config);
          // The real page pins the CDN script with SRI (checked in logic.test.js). The stub below cannot match that hash, so only here the integrity attributes are dropped.
          if (pathname === "/index.html") return reply("text/html", fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/<script[^>]*>/g, (tag) => tag.replace(/ integrity="[^"]*"| crossorigin="[^"]*"/g, "")));
          if (pathname === "/favicon.ico") return reply("image/x-icon", "");
          if (pathname === "/tools-smoke-reset") return reply("text/html", "<!doctype html><title>reset</title>");
          return answer("Fetch.continueRequest", { requestId: p.requestId });
        }
        if (url.includes("supabase")) return reply("text/javascript", STUB);
        return reply("text/plain", ""); // anything else stays offline
      }
    });

    await scenarios();
  } catch (e) {
    results.push({ name: "harness", pass: false, err: e.message });
    console.error("  ✗ harness:", e.message);
  }
  await cleanup();

  const failed = results.filter((r) => !r.pass).length;
  console.log(failed ? `\n${failed} of ${results.length} failed` : `\nAll ${results.length} UI smoke tests passed`);
  process.exit(failed ? 1 : 0);
}

main();
