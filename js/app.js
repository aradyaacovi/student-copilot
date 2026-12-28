/* Student Copilot – UI. Plain JS, no build step. */
(function () {
  "use strict";
  const L = window.Logic;
  const STORE = "studentCopilot.v1";

  // ---------- state ----------
  const state = Object.assign(
    { seen: {}, done: {}, reviewed: {}, grades: {}, tasks: [], notes: {}, moodle: { at: null, grades: {} }, previous: null, dataOverride: null, target: 85, assume: 85, tab: "today", theme: "auto", reviews: false, courseId: null, snooze: {}, dailyHours: 4, questions: {}, planned: {}, known: null, groups: {}, weights: {}, progress: {}, makeups: [], preferRec: {} },
    new URLSearchParams(location.search).has("demo") ? {} : JSON.parse(localStorage.getItem(STORE) || "{}")
  );
  if (new URLSearchParams(location.search).has("demo") && window.SAMPLE_DATA.demoState) Object.assign(state, JSON.parse(JSON.stringify(window.SAMPLE_DATA.demoState)));
  if (!new URLSearchParams(location.search).has("demo")) L.resetReviewsOnce(state);
  { const q = new URLSearchParams(location.search); if (q.get("tab")) state.tab = q.get("tab"); if (q.get("theme")) state.theme = q.get("theme"); if (q.get("look")) state.look = q.get("look"); if (q.get("course")) state.courseId = q.get("course"); }
  let cloudPushTimer;
  const save = () => {
    if (new URLSearchParams(location.search).has("demo")) return;
    localStorage.setItem(STORE, JSON.stringify(state));
    clearTimeout(cloudPushTimer);
    cloudPushTimer = setTimeout(cloudPushState, 1200);
  };

  // ---------- data (local file / import / cloud) ----------
  // ?demo=1 → always the sample data, no cloud, nothing saved (for screenshots and the public site)
  const DEMO = new URLSearchParams(location.search).has("demo");
  let source = DEMO ? "sample" : state.dataOverride ? "import" : window.SEMESTER_DATA ? "mine" : "sample";
  let baseData = DEMO ? window.SAMPLE_DATA : state.dataOverride || window.SEMESTER_DATA || window.SAMPLE_DATA;
  let data, courses, byId, previous;
  const remote = { events: [], changes: [], inbox: [], sync: [], busy: [], accepted: [], blocks: [] };
  // העתק מקומי של מה שנטען מהענן: האפליקציה נפתחת מיד עם הנתונים שלך, גם בלי רשת ולפני שההתחברות הסתיימה
  const CACHE = "studentCopilot.cloudCache.v1";
  const cached = (() => { try { return DEMO || !(window.COPILOT_CONFIG || {}).supabaseUrl ? null : JSON.parse(localStorage.getItem(CACHE) || "null"); } catch { return null; } })();
  if (cached && cached.sd && !state.dataOverride) { baseData = cached.sd; source = "cloud"; }
  if (cached && cached.remote) Object.assign(remote, cached.remote);
  const dayEndOf = () => (data && data.semester && data.semester.dayEnd) || "19:30"; // ברירת מחדל: סוף יום לימודים 19:30
  function setData() {
    const merged = L.applyRemote(baseData, remote);
    // משקל שהשלמת בעצמך משלים רק מה שחסר בנתונים, ולא דורס משקל שהגיע מהמקור
    const filled = (merged.deadlines || []).map((d) => { const w = state.weights[L.deadlineId(d)]; return w !== undefined && !(Number(d.weight) > 0) ? { ...d, weight: w, userWeight: true } : d; });
    data = L.withMissingWeightItems({ ...merged, deadlines: filled });
    courses = data.courses;
    byId = Object.fromEntries(courses.map((c) => [c.id, c]));
    previous = state.previous || data.previous || {};
  }
  setData();

  // ?today=YYYY-MM-DD and ?now=HH:MM pin the clock (used for screenshots and for planning ahead).
  // The demo is pinned by default to a mid-semester Tuesday, so a visitor always sees a full day.
  const qp = new URLSearchParams(location.search).get("today") || (DEMO ? "2026-11-17" : null);
  const nowQp = new URLSearchParams(location.search).get("now") || (DEMO ? "09:40" : null);
  const now = (() => {
    const real = new Date();
    const d = qp ? L.parseDate(qp) : real;
    const [h, m] = nowQp && /^\d{1,2}:\d{2}$/.test(nowQp) ? nowQp.split(":").map(Number) : [real.getHours(), real.getMinutes()];
    d.setHours(h, m, 0, 0);
    return d;
  })();
  const todayIso = L.iso(now);
  let summaryCourse = courses[0] && courses[0].id;

  // ---------- helpers ----------
  const esc = L.escapeHtml;
  // אייקוני קו, במקום אמוג'י
  const LINE_ICONS = {
   "chat": "<path d=\"M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z\"/>",
   "bell": "<path d=\"M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8ZM10 20a2 2 0 0 0 4 0\"/>",
   "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19\"/>",
   "moon": "<path d=\"M20 14.5A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500Z\"/>",
   "calendar": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/>",
   "swap": "<path d=\"M5 9h13l-3-3M19 15H6l3 3\"/>",
   "clock": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
   "alert": "<path d=\"M12 3 2 20h20L12 3ZM12 10v4M12 17v.01\"/>",
   "question": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M9.5 9a2.500 2.500 0 1 1 3.500 2.300c-.7.300-1 .900-1 1.700M12 17v.01\"/>",
   "cloud": "<path d=\"M7 18a4 4 0 0 1-.500-8A6 6 0 0 1 18 9a4.500 4.500 0 0 1-.500 9Z\"/>",
   "pin": "<path d=\"M9 3h6l-1 6 3 3H7l3-3-1-6ZM12 12v9\"/>",
   "pencil": "<path d=\"M4 20l1-4L16 5l3 3L8 19l-4 1ZM14 7l3 3\"/>",
   "doc": "<path d=\"M6 3h8l4 4v14H6ZM14 3v4h4M9 12h6M9 16h6\"/>",
   "play": "<path d=\"M8 5v14l11-7Z\"/>",
   "repeat": "<path d=\"M4 9a6 6 0 0 1 6-4h9l-3-3M20 15a6 6 0 0 1-6 4H5l3 3\"/>",
   "plus": "<path d=\"M12 5v14M5 12h14\"/>",
   "folder": "<path d=\"M3 6h6l2 2h10v11H3Z\"/>",
   "book": "<path d=\"M12 6C9 4 5 4 3 5v14c2-1 6-1 9 1 3-2 7-2 9-1V5c-2-1-6-1-9 1Zm0 0v14\"/>",
   "users": "<circle cx=\"9\" cy=\"8\" r=\"3\"/><path d=\"M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 3 6\"/>",
   "link": "<path d=\"M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1\"/>",
   "trend": "<path d=\"M3 17l6-6 4 4 8-8M15 7h6v6\"/>",
   "download": "<path d=\"M12 3v12M7 10l5 5 5-5M5 21h14\"/>",
   "phone": "<rect x=\"7\" y=\"2\" width=\"10\" height=\"20\" rx=\"2\"/><path d=\"M11 18h2\"/>",
   "cap": "<path d=\"M2 9l10-5 10 5-10 5ZM6 11v5c3 3 9 3 12 0v-5M22 9v6\"/>",
   "disk": "<path d=\"M5 3h11l3 3v15H5ZM8 3v5h7V3M8 21v-7h8v7\"/>",
   "database": "<ellipse cx=\"12\" cy=\"6\" rx=\"8\" ry=\"3\"/><path d=\"M4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3\"/>",
   "palette": "<path d=\"M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2s0-2.500 2-2.500H18a3 3 0 0 0 3-3C21 7 17 3 12 3ZM7.500 11v.01M11 7v.01M16 8v.01\"/>",
   "flask": "<path d=\"M9 3h6M10 3v6l-5 10a1.500 1.500 0 0 0 1.300 2h11.400a1.500 1.500 0 0 0 1.300-2L14 9V3M7.500 15h9\"/>"
  };
  const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${LINE_ICONS[name]}</svg>`;
  const cname = (id) => (byId[id] ? byId[id].short || byId[id].name : "");
  const ccolor = (id) => (byId[id] ? byId[id].color : "#94a3b8");
  // צבע קורס כרקע: בצבע בהיר (צהוב) הטקסט כהה והרקע לא מוכהה
  const paint = (color) => `--c:${color}` + (L.isLight(color) ? ";--on:#17151f;--k:100%" : "");
  const chip = (id) => (id ? `<button class="chip" data-course="${esc(id)}" style="${paint(esc(ccolor(id)))}" title="לדף הקורס">${esc(cname(id))}</button>` : "");
  let toastTimer;
  // a reversible action says so: the toast carries an undo button (no confirm dialogs)
  let undoSnap = null;
  // ask: the planned item whose real duration we ask about, one tap, ignoring it saves nothing
  let pendingTook = null;
  const toast = (msg, snap, ask) => {
    let el = document.getElementById("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
    undoSnap = snap || null;
    el.textContent = msg;
    if (snap) { const b = document.createElement("button"); b.className = "undo"; b.dataset.undo = "1"; b.textContent = "ביטול"; el.append(" ", b); }
    const choices = ask && ask.courseId ? L.effortChoices(ask.hours) : [];
    pendingTook = choices.length ? { item: ask, snap } : null;
    if (pendingTook) {
      const box = document.createElement("div");
      box.className = "took";
      box.innerHTML = `<span>כמה זמן לקח?</span> ${choices.map((h) => `<button data-took="${h}">${hoursText(h)}</button>`).join("")}`;
      el.append(box);
    }
    el.classList.toggle("ask", !!pendingTook);
    el.classList.toggle("act", !!snap); el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), pendingTook ? 8000 : snap ? 5000 : 1600);
  };
  const snapState = () => JSON.stringify({ progress: state.progress, seen: state.seen, reviewed: state.reviewed, snooze: state.snooze, done: state.done, effortLog: state.effortLog || [], questions: state.questions });
  const applyTheme = () => {
    const dark = state.theme === "dark" || (state.theme === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const look = state.look || "spectrum"; if (look !== "spectrum") document.documentElement.dataset.look = look; else delete document.documentElement.dataset.look;
  };
  const r1 = (n) => (n === null || n === undefined ? "—" : (Math.round(n * 10) / 10).toString());
  const daysText = (d) => (d === 0 ? "היום" : d === 1 ? "מחר" : d < 0 ? `לפני ${-d} ימים` : `בעוד ${d} ימים`);
  const download = (name, text, type) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain;charset=utf-8" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // ---------- derived data ----------
  function deadlineItems() {
    // פורום, ערעור, פרסום וכותרות סעיף של Moodle אינם משימות, בשום מסך
    return data.deadlines.filter((d) => !L.isNoise(d)).map((d) => ({ ...d, id: L.deadlineId(d) }));
  }
  function allTaskItems() {
    const items = deadlineItems().filter((d) => !d.moedB).map((d) => ({ ...d, done: !!state.done[d.id] }));
    for (const t of state.tasks) items.push({ ...t, kind: "custom", done: !!state.done[t.id] });
    // catch-up tasks from the pace tracker
    for (const c of courses) {
      const p = L.paceStatus(c, data.semester, now, state.seen);
      const urgent = p.items.filter((x) => x.urgent);
      if (urgent.length === 1) {
        const it = urgent[0];
        items.push({ id: "pace|" + it.key, kind: "pace", courseId: c.id, title: `השלמה – ${it.label} (${L.fmt(it.date)})`, date: todayIso, weight: 4, paceKey: it.key });
      } else if (urgent.length > 1) {
        items.push({ id: "pace|" + c.id, kind: "paceGroup", courseId: c.id, title: `השלמות: ${urgent.length} מפגשים (${urgent.slice(0, 3).map((i) => i.label).join(", ")}${urgent.length > 3 ? " ועוד " + (urgent.length - 3) : ""})`, date: todayIso, weight: 3 + urgent.length });
      }
    }
    if (state.reviews) {
      const dates = {}, labels = {};
      for (const c of courses) for (const it of L.paceStatus(c, data.semester, now, state.seen).items) { dates[it.key] = it.date; labels[it.key] = [c.id, it.label]; }
      for (const r of L.dueReviews(state.seen, dates, state.reviewed, now)) {
        const [cid, label] = labels[r.key];
        items.push({ id: "rev|" + r.rKey, kind: "review", courseId: cid, title: `חזרה על ${label} (${r.step})`, date: r.due, weight: 2, reviewKey: r.rKey });
      }
    }
    return items;
  }

  // ---------- cloud (Supabase) ----------
  const cfg = window.COPILOT_CONFIG || {};
  const cloud = { client: null, user: null, status: "off", error: "" };
  let pulled = false;
  const STATE_KEYS = ["snooze", "dailyHours", "seen", "done", "reviewed", "grades", "tasks", "notes", "moodle", "previous", "attendance", "semesterOpened", "target", "assume", "reviews", "reviewsReset", "log", "calWrite", "calAuto", "calAutoNames", "calAutoAt", "calAutoKeys", "effortLog", "questions", "planned", "known", "groups", "weights", "progress", "makeups", "preferRec"];

  async function cloudInit() {
    if (DEMO || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
    if (!window.supabase) { cloud.status = "error"; cloud.error = "ספריית Supabase לא נטענה (אין אינטרנט?)"; return render(); }
    cloud.client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    // בקשה לאחסון קבוע: בלי זה הנייד עלול למחוק את ההתחברות והנתונים של הדפדפן אחרי זמן
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    // קישור כניסה שפג או נצרך (למשל סורק של ג׳ימייל) חוזר עם שגיאה בכתובת: מציגים אותה במקום לשתוק
    const hp = new URLSearchParams(location.hash.replace(/^#/, ""));
    if (hp.get("error_code") || hp.get("error")) {
      cloud.loginError = hp.get("error_code") === "otp_expired" ? "קישור הכניסה פג או כבר נוצל. אפשר לבקש קוד חדש ולהקליד אותו כאן." : "הכניסה נכשלה: " + (hp.get("error_description") || hp.get("error")).replace(/\+/g, " ");
      history.replaceState(null, "", location.pathname + location.search);
    }
    cloud.client.auth.onAuthStateChange((ev, session) => {
      if (ev === "SIGNED_OUT") { cloud.user = null; cloud.status = "signedOut"; render(); }
      else if (session && !cloud.user) { cloud.user = session.user; cloud.status = "on"; cloudPull().then(render); }
    });
    // חוזרים לאפליקציה אחרי שעות ברקע: מחדשים את ההתחברות ואת הנתונים בלי לבקש כלום
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || !cloud.client) return;
      cloud.client.auth.getSession().then(({ data: v }) => { if (v.session && cloud.user) cloudPull().then(render); });
    });
    const { data: s } = await cloud.client.auth.getSession();
    cloud.user = s.session ? s.session.user : null;
    cloud.status = cloud.user ? "on" : "signedOut";
    if (cloud.user) await cloudPull();
    render();
  }

  async function cloudPull() {
    const c = cloud.client;
    const [sd, us, ev, ch, ib, sy, cb, ab, be] = await Promise.all([
      c.from("semester_data").select("data,updated_at").maybeSingle(),
      c.from("user_state").select("state,updated_at").maybeSingle(),
      c.from("events").select("*").order("date"),
      c.from("schedule_changes").select("*").neq("status", "rejected"),
      c.from("inbox").select("*").order("created_at", { ascending: false }).limit(40),
      c.from("sync_state").select("*"), // אם הטבלה עוד לא נוצרה: מתעלמים בשקט ולא מציגים חיווי
      c.from("calendar_busy").select("*").gte("date", L.iso(L.addDays(now, -now.getDay()))),
      c.from("accepted_blocks").select("*").gte("date", todayIso), // טבלאות הכתיבה ליומן: אם עוד לא נוצרו, מתעלמים בשקט
      c.from("block_events").select("*").gte("date", todayIso),
    ]);
    const err = [sd, us, ev, ch, ib].find((r) => r.error);
    // בלי רשת, אבל יש העתק מקומי: ממשיכים איתו ולא מציגים שגיאה או מסך כניסה
    if (err && cached) { toast("אין חיבור לענן, מוצג המידע האחרון"); return; }
    if (err) { cloud.status = "error"; cloud.error = err.error.message; return; }
    // קובץ הנתונים המקומי חדש מזה שבענן (או שהענן ריק): מעלים אוטומטית, בלי ללחוץ על כלום
    const local = state.dataOverride || window.SEMESTER_DATA;
    if (local && local.courses && local.semester && (!sd.data || (local.updated || "") > ((sd.data.data || {}).updated || ""))) {
      const up = { ...local, updated: todayIso };
      const { error } = await c.from("semester_data").upsert({ user_id: cloud.user.id, data: up, updated_at: new Date().toISOString() });
      if (!error) sd.data = { data: up };
    }
    if (sd.data && !state.dataOverride) { baseData = sd.data.data; source = "cloud"; }
    if (us.data) {
      const reset = L.resetReviewsOnce(us.data.state); // גם למצב שנשמר בענן לפני האיפוס
      for (const k of STATE_KEYS) if (k in us.data.state) state[k] = us.data.state[k];
      localStorage.setItem(STORE, JSON.stringify(state));
      if (reset) save();
    }
    else cloudPushState(); // first sign-in: upload what this browser has
    const since = (state.semesterOpened || {}).start, ids = (state.semesterOpened || {}).courses, fresh = (x) => (!since || !x.date || x.date >= since) && (!ids || !x.course_id || ids.includes(x.course_id));
    remote.events = (ev.data || []).filter(fresh);
    remote.changes = (ch.data || []).filter((x) => x.status === "applied" && fresh(x));
    remote.review = (ch.data || []).filter((x) => x.status === "needs_review" && fresh(x));
    remote.inbox = (ib.data || []).filter((m) => !(state.semesterOpened || {}).at || String(m.created_at).slice(0, 10) >= state.semesterOpened.at);
    remote.sync = sy.error ? [] : sy.data || [];
    remote.busy = cb.error ? [] : cb.data || [];
    remote.accepted = ab.error ? [] : ab.data || [];
    remote.blocks = be.error ? [] : be.data || [];
    pulled = !ab.error && !us.error; // רק אחרי משיכה תקינה מהענן משבצים אוטומטית
    try { localStorage.setItem(CACHE, JSON.stringify({ sd: sd.data ? sd.data.data : null, remote })); } catch { /* אחסון מלא: ממשיכים בלי העתק */ }
    setData();
  }

  async function cloudPushState() {
    if (!cloud.user) return;
    const payload = Object.fromEntries(STATE_KEYS.map((k) => [k, state[k]]));
    const { error } = await cloud.client.from("user_state").upsert({ user_id: cloud.user.id, state: payload, updated_at: new Date().toISOString() });
    if (error) toast("שגיאה בשמירה לענן");
  }

  async function cloudAction(a, el) {
    const c = cloud.client;
    if (a === "login-again") { cloud.codeEmail = null; return render(); }
    if (a === "cal-accept") return calAccept();
    if (a === "login") {
      const email = document.getElementById("cloudEmail").value.trim();
      if (!email) return;
      const { error } = await c.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + (location.pathname === "/" ? "" : location.pathname) } });
      toast(error ? "שגיאה: " + error.message : "נשלח למייל קוד וקישור");
      if (!error) { cloud.codeEmail = email; cloud.loginError = ""; render(); }
    } else if (a === "loginPw") {
      const email = document.getElementById("cloudEmail").value.trim(), password = document.getElementById("cloudPass").value;
      if (!email || !password) return toast("להקליד מייל וסיסמה");
      const { data: r, error } = await c.auth.signInWithPassword({ email, password });
      if (error) return toast(!navigator.onLine || /fetch|network/i.test(error.message || "") ? "אין חיבור לאינטרנט" : "מייל או סיסמה שגויים");
      cloud.user = r.user; cloud.status = "on"; cloud.loginError = "";
      localStorage.setItem("studentCopilot.email", email); // רק המייל נזכר, לא הסיסמה: ההתחברות עצמה נשמרת כאסימון
      await cloudPull(); render(); toast("מחוברת ✓");
    } else if (a === "setPassword") {
      const password = document.getElementById("cloudNewPass").value;
      if (password.length < 8) return toast("הסיסמה צריכה להיות לפחות 8 תווים");
      const { error } = await c.auth.updateUser({ password });
      toast(error ? "שגיאה: " + error.message : "הסיסמה נשמרה ✓ מעכשיו אפשר להתחבר איתה בכל מכשיר");
      if (!error) document.getElementById("cloudNewPass").value = "";
    } else if (a === "verify") {
      const token = document.getElementById("cloudCode").value.replace(/\D/g, "");
      if (token.length < 6) return toast("להקליד את הקוד מהמייל");
      const { data: r, error } = await c.auth.verifyOtp({ email: cloud.codeEmail, token, type: "email" });
      if (error) return toast("הקוד שגוי או פג: " + error.message);
      cloud.user = r.user; cloud.status = "on"; cloud.codeEmail = null;
      await cloudPull(); render(); toast("מחוברת ✓");
    } else if (a === "logout") {
      localStorage.removeItem(CACHE); await pushSignOut(); await c.auth.signOut(); location.reload();
    } else if (a === "uploadData") {
      const src = state.dataOverride || window.SEMESTER_DATA;
      if (!src) return toast("אין קובץ נתונים להעלות");
      const { error } = await c.from("semester_data").upsert({ user_id: cloud.user.id, data: { ...src, updated: todayIso }, updated_at: new Date().toISOString() });
      toast(error ? "שגיאה: " + error.message : "הנתונים הועלו לענן ✓");
      if (!error) { await cloudPull(); render(); }
    } else if (a === "refresh") {
      await cloudPull(); render(); toast("עודכן מהענן ✓");
    } else if (a === "hideMails") {
      const ids = remote.inbox.filter((m) => !m.read && String(m.dedupe_key || "").startsWith("mail-unknown-")).map((m) => m.id);
      if (ids.length) await c.from("inbox").update({ read: true }).in("id", ids);
      remote.inbox.forEach((m) => { if (ids.includes(m.id)) m.read = true; }); render();
    } else if (a === "readAll") {
      const ids = remote.inbox.filter((m) => !m.read && m.kind !== "review").map((m) => m.id);
      if (ids.length) await c.from("inbox").update({ read: true }).in("id", ids);
      remote.inbox.forEach((m) => (m.read = true)); render();
    } else if (a === "approve" || a === "reject") {
      const id = Number(el.dataset.id);
      const { error } = await c.from("schedule_changes").update({ status: a === "approve" ? "applied" : "rejected" }).eq("id", id);
      if (error) return toast("שגיאה: " + error.message);
      await c.from("inbox").update({ read: true }).eq("ref_id", id).eq("kind", "review");
      await cloudPull(); render(); toast(a === "approve" ? "השינוי הוחל ✓" : "השינוי נדחה");
    }
  }

  // ---------- מרכז ההתראות: חמישה סוגים, אייקון לכל סוג, בלוק דדליין ----------
  const ALERT_ICON = { mailcheck: "doc", approve: "question", slot: "clock", newtask: "doc", datechange: "swap", classchange: "swap", system: "alert", other: "alert" };
  const badSync = () => { const h = L.syncHealth(remote.sync, now); return cloud.user && (h.status === "stale" || h.status === "failing") ? h.text : ""; };
  const reviewIds = () => new Set((remote.review || []).map((r) => r.id));
  const sameTask = (a, b) => a.courseId === b.courseId && a.due === b.due && !!a.title && !!b.title && (a.title.includes(b.title) || b.title.includes(a.title));

  // שורות inbox כהתראות: בלי תדריכים ותזכורות (גם ישנים); לאישור רק מה שעדיין מחכה; לידיעה רק מה שעוד לא סומן "ראיתי"
  function inboxAlerts(fresh) {
    const ctx = { events: remote.events, review: remote.review }, pending = reviewIds();
    return remote.inbox.map((m) => L.alertModel(m, ctx)).filter((x) => x && (x.type === "approve" ? pending.has(x.refId) : !x.read))
      .filter((x) => !(x.type === "newtask" && fresh.some((f) => sameTask(x, { courseId: f.courseId, due: f.due, title: f.title }))));
  }
  const alertCount = (fresh) => fresh.length + inboxAlerts(fresh).filter((x) => x.type !== "system").length + inboxAlerts(fresh).filter((x) => x.type === "system").length + (badSync() ? 1 : 0);

  function deadlineBlock(a) {
    if (!a.due) return "";
    const left = L.timeLeft(a.due, a.time, now), day = L.DAY_NAMES[L.parseDate(a.due).getDay()];
    const tag = left.tone === "later" ? `<span class="muted small">${left.text}</span>` : `<span class="badge ${left.tone === "late" ? "now" : "soon"}">${left.text}</span>`;
    return `<div class="dl"><div class="dd"><b dir="ltr">${L.fmt(a.due)}${a.time ? " · " + esc(a.time) : ""}</b><span>יום ${day}</span></div>${tag}</div>`;
  }

  function alertCard(a, actions) {
    const color = a.courseId ? ccolor(a.courseId) : "#94a3b8";
    return `<div class="card n" style="${paint(esc(color))}">
      <div class="nh"><span class="row" style="gap:8px;flex-wrap:nowrap"><span class="nic">${icon(ALERT_ICON[a.type] || "alert")}</span><b class="small">${esc(a.label)}</b>${a.courseId ? `<span class="muted small">${esc(cname(a.courseId))}</span>` : ""}</span><span class="muted small">${a.created ? L.agoText(a.created, now) : ""}</span></div>
      <div class="nt">${esc(a.title)}</div>${deadlineBlock(a)}
      ${a.body && !a.fresh ? `<details class="small muted"><summary>פרטים</summary><div class="msg-body">${esc(a.body)}</div></details>` : ""}
      <div class="row">${actions}</div></div>`;
  }

  // משימה חדשה מהאפליקציה: "שבצי" מציע בלוק לפני המועד, "ראיתי" סוגר
  function newTaskCard(item, sugg) {
    const days = sugg.map((d) => ({ ...d, items: d.items.filter((x) => x.id === item.id) })).filter((d) => d.items.length);
    const day = days[(slotPick[item.id] || 0) % (days.length || 1)];
    const slot = day && day.items[0];
    const actions = (slot ? planButton(slot, day.date, "שבצי") : "") + (days.length > 1 ? `<button class="btn sm ghost" data-otherslot="${esc(item.id)}">זמן אחר</button>` : "") + `<button class="btn ghost sm" data-known="${esc(item.id)}">ראיתי</button>`;
    const a = { type: "newtask", label: L.ALERT_TYPES.newtask.label, title: item.title, courseId: item.courseId, due: item.due, time: item.time, fresh: true };
    const note = slot ? `<p class="small muted">מוצע: ${L.fmtLong(day.date)} <bdi dir="ltr">${slot.start}–${slot.end}</bdi></p>` : `<p class="small muted">לא נמצא חלון פנוי השבוע.</p>`;
    return alertCard(a, actions).replace('<div class="card n', '<div class="card n new-task').replace('<div class="row">', note + '<div class="row">');
  }

  function viewAlerts() {
    const fresh = freshItems(), list = inboxAlerts(fresh);
    const mails = list.filter((x) => x.type === "mailcheck");
    const cards = L.sortAlerts(list.filter((x) => x.type !== "system" && x.type !== "mailcheck"));
    const decide = cards.filter((x) => x.group === "decide"), info = cards.filter((x) => x.group !== "decide");
    const older = info.filter((x) => L.isOldAlert(x, now)), recent = info.filter((x) => !older.includes(x));
    const sugg = fresh.length ? weekSuggestions(fresh, true, true) : []; // הכול יחד, כדי שכל מטלה תקבל חלון אחר
    const freshCards = fresh.map((it) => newTaskCard(it, sugg));
    const act = (x) => x.type === "approve"
      ? `<button class="btn sm" data-cloud="approve" data-id="${x.refId}">אשרי</button><button class="btn ghost sm" data-cloud="reject" data-id="${x.refId}">לא</button>`
      : `<button class="btn ghost sm" data-seenmsg="${esc(x.msgId)}">ראיתי</button>`;
    const system = list.filter((x) => x.type === "system"), warn = badSync();
    const sysCount = system.length + (warn ? 1 : 0);
    const askPermission = !DEMO && "Notification" in window && Notification.permission === "default";
    const infoCount = info.length + freshCards.length, total = decide.length + infoCount;
    return `<div class="alerts">
      <div class="row" style="gap:10px">${cloud.user ? `<button class="link small" data-cloud="refresh">רענון</button>` : ""}<span class="spacer"></span>${mails.length ? `<button class="link small" data-cloud="hideMails">הסתר שורות לבירור</button>` : ""}${info.length ? `<button class="link small" data-cloud="readAll">סימון הכול כנקרא</button>` : ""}</div>
      ${decide.length ? `<h2 class="g">דורש החלטה <small>${decide.length}</small></h2>${decide.map((x) => alertCard(x, act(x))).join("")}` : ""}
      ${infoCount ? `<h2 class="g">לידיעה <small>${infoCount}</small></h2>${freshCards.join("")}${recent.map((x) => alertCard(x, act(x))).join("")}${older.length ? `<details class="fold"><summary>בהמשך <span class="muted small">${older.length}</span></summary>${older.map((x) => alertCard(x, act(x))).join("")}</details>` : ""}` : ""}
      ${mails.length ? `<details class="fold"><summary>${icon("doc")} מיילים לבירור <span class="muted small">${mails.length}</span></summary>${mails.map((x) => `<div class="ns-q"><label><b>${esc(x.subject || "מייל בלי נושא ידוע")}</b>${x.sender ? ` <span class="muted small">${esc(x.sender)}</span>` : ""}</label><button class="btn ghost sm" data-seenmsg="${esc(x.msgId)}">ראיתי</button></div>`).join("")}</details>` : ""}
      ${total || mails.length ? "" : `<div class="card empty">אין התראות. משימה או עדכון חדשים יופיעו כאן.</div>`}
      ${sysCount ? `<details class="fold"><summary>מערכת <span class="muted small">${sysCount}</span></summary>${warn ? `<p class="warn small" style="margin:0 0 6px">${icon("alert")} ${esc(warn)}</p>` : ""}${system.map((x) => `<p class="small muted" style="margin:0 0 6px"><b>${esc(x.title)}</b>${x.body ? " (" + esc(x.body) + ")" : ""} <button class="link small" data-seenmsg="${esc(x.msgId)}">ראיתי</button></p>`).join("")}</details>` : ""}
      ${askPermission ? `<button class="link small" data-notify>להפעיל התראות במכשיר</button>` : ""}
    </div>`;
  }

  function loginForm() {
    if (cloud.codeEmail) return `<p class="small">שלחנו קוד ל-<b>${esc(cloud.codeEmail)}</b>. להקליד אותו כאן:</p>
      <input id="cloudCode" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="קוד מהמייל">
      <button class="btn" data-cloud="verify">כניסה</button>
      <button class="link small" data-cloud="login-again">שליחה מחדש / מייל אחר</button>`;
    return `<input id="cloudEmail" type="email" inputmode="email" autocomplete="username" placeholder="המייל שלך" aria-label="מייל" value="${esc(localStorage.getItem("studentCopilot.email") || "")}">
      <input id="cloudPass" type="password" autocomplete="current-password" placeholder="סיסמה" aria-label="סיסמה">
      <button class="btn" data-cloud="loginPw">כניסה</button>
      <button class="link small" data-cloud="login">אין סיסמה? לשלוח קוד למייל</button>`;
  }

  // מסך כניסה: רק כשיש ענן ואין שום נתונים אישיים להציג. מי שיש לה העתק או קובץ ממשיכה ישר לאפליקציה.
  const needsLogin = () => !DEMO && !!cfg.supabaseUrl && !cloud.user && source === "sample";

  function renderLogin() {
    const el = document.getElementById("login");
    const gate = needsLogin();
    document.body.classList.toggle("gated", gate);
    el.hidden = !gate;
    if (!gate) { el.innerHTML = ""; return false; }
    // בלי לדרוס את מה שהוקלד אם הציור חוזר על עצמו
    const step = cloud.status === "off" ? "wait" : cloud.status === "error" ? "error" : cloud.codeEmail ? "code" : "form";
    const key = step + (cloud.loginError || "");
    if (el.dataset.step !== key) {
      el.dataset.step = key;
      el.innerHTML = `<div class="login-card">
        <img class="logo" src="icons/icon.svg" alt="" width="64" height="64">
        <h1>Student Copilot</h1>
        <p class="muted">מה לעשות עכשיו, ומה אחר כך.</p>
        ${step === "wait" ? `<p class="small muted">רגע…</p>` : step === "error" ? `<p class="warn small">אין כרגע חיבור לענן. כדאי לרענן בעוד רגע.</p>`
          : (cloud.loginError ? `<p class="warn small">${esc(cloud.loginError)}</p>` : "") + loginForm()}
        <a class="small" href="?demo=1">להציץ בהדגמה</a>
      </div>`;
    }
    return true;
  }

  function cloudCard() {
    if (!cfg.supabaseUrl) return `<div class="card"><h3>${icon("cloud")} ענן ואוטומציות</h3>
      <p class="small muted">לא מוגדר. כדי לחבר: להעתיק את <code>js/config.example.js</code> ל-<code>js/config.js</code> ולמלא את פרטי Supabase (ראי automations/README.md).</p></div>`;
    if (cloud.status === "error") return `<div class="card"><h3>${icon("cloud")} ענן ואוטומציות</h3><p class="warn small">${esc(cloud.error)}</p></div>`;
    if (!cloud.user) return `<div class="card"><h3>${icon("cloud")} ענן ואוטומציות</h3>
      ${cloud.loginError ? `<p class="warn small">${esc(cloud.loginError)}</p>` : ""}
      <div class="login-card">${loginForm()}</div></div>`;
    return `<div class="card"><h3>${icon("cloud")} ענן ואוטומציות <span class="badge ok">מחובר</span></h3>
      <p class="small">${esc(cloud.user.email)} · מקור הנתונים: <b>${source === "cloud" ? "הענן" : "קובץ מקומי (עוד לא הועלה)"}</b></p>
      ${L.calendarAgeText(remote.sync, now) ? `<p class="small muted">${esc(L.calendarAgeText(remote.sync, now))}</p>` : ""}
      <div class="row" style="margin-top:8px"><button class="btn" data-cloud="uploadData">העלאת קובץ הנתונים לענן</button>
        <button class="btn ghost" data-cloud="refresh">רענון</button><button class="btn ghost" data-cloud="logout">התנתקות</button></div>
      <details class="small muted"><summary>מתקדם</summary>
      <p class="small muted">אחרי שינוי ב-my-semester.js – ללחוץ "העלאה" כדי שגם האוטומציות יראו אותו.</p>
        <p>מזהה משתמש לאוטומציות:</p><code class="uid">${esc(cloud.user.id)}</code></details>
      <p class="small muted" style="margin-top:12px">סיסמה לכניסה בלי מייל (בטלפון, באפליקציה המותקנת). לפחות 8 תווים:</p>
      <div class="row"><input id="cloudNewPass" type="password" autocomplete="new-password" placeholder="סיסמה חדשה" style="flex:1"><button class="btn ghost" data-cloud="setPassword">שמירת סיסמה</button></div></div>`;
  }

  // ---------- כתיבת התוכנית ליומן Google (כבוי כברירת מחדל) ----------
  // כותבים רק מה שהיא אישרה כאן. האוטומציה קוראת את accepted_blocks ומעדכנת יומן ייעודי בלבד. במצב הדגמה לא מוצג ולא נכתב כלום.
  const proposedBlocks = () => L.plannedBlocks(currentPlan().plan.today, todayIso, cname);
  const sameBlock = (b, r) => r.block_key === b.key && r.start_time === b.start && r.end_time === b.end && r.title === b.title;
  const acceptedRow = (b) => ({ user_id: cloud.user.id, block_key: b.key, date: b.date, start_time: b.start, end_time: b.end, title: b.title, course_id: b.courseId, session_type: b.sessionType, session_date: b.sessionDate });

  // ---------- שיבוץ אוטומטי: אותה כתיבה, בלי אישור לכל בלוק ----------
  const AUTO_EVERY_MS = 30 * 60000;
  let autoBusy = false, autoFailed = false;
  function autoDesired() {
    const today = L.plannedBlocks(currentPlan().plan.today.filter((t) => !state.planned[t.id]), todayIso, cname);
    const all = L.autoBlocks(today, weekSuggestions(planItems()), todayIso, cname);
    return state.calAutoNames === false ? all.map((b) => ({ ...b, title: "לימוד" })) : all;
  }
  const realHHMM = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
  // כיבוי: בלוק שכבר התחיל ובלוקים שאושרו ידנית נשארים. כל עוד נשאר משהו, הכתיבה נשארת דלוקה כדי שלא יימחק מהיומן.
  async function autoOff() {
    const drop = L.autoOffKeys(remote.accepted, state.calAutoKeys, todayIso, realHHMM());
    remote.accepted = remote.accepted.filter((r) => !drop.includes(r.block_key));
    state.calAuto = false;
    state.calAutoKeys = (state.calAutoKeys || []).filter((k) => !drop.includes(k));
    state.calWrite = remote.accepted.some((r) => r.date >= todayIso);
    save(); render();
    if (drop.length && cloud.client && cloud.user && !DEMO) {
      const { error } = await cloud.client.from("accepted_blocks").delete().eq("user_id", cloud.user.id).in("block_key", drop);
      if (error) toast("המחיקה נכשלה. כדאי לנסות שוב");
    }
  }
  async function autoSchedule() {
    if (DEMO || qp || source === "sample" || autoBusy || !pulled || !cloud.client || !cloud.user) return;
    if (state.calAuto !== true || state.calWrite !== true || !L.canWriteBlocks(remote.sync, now).ok) return;
    if (Date.now() - (state.calAutoAt || 0) < AUTO_EVERY_MS) return;
    const diff = L.autoBlockDiff(autoDesired(), remote.accepted, todayIso, realHHMM(), state.calAutoKeys);
    if (!diff.upsert.length && !diff.remove.length) return;
    autoBusy = true;
    try {
      const c = cloud.client, rows = diff.upsert.map(acceptedRow);
      let failed = false;
      if (rows.length) failed = !!(await c.from("accepted_blocks").upsert(rows, { onConflict: "user_id,block_key" })).error;
      if (!failed && diff.remove.length) failed = !!(await c.from("accepted_blocks").delete().eq("user_id", cloud.user.id).in("block_key", diff.remove)).error;
      autoFailed = failed;
      state.calAutoAt = Date.now(); // גם אחרי כשל: ניסיון נוסף רק בעוד חצי שעה
      if (!failed) {
        const gone = new Set([...diff.remove, ...rows.map((r) => r.block_key)]);
        remote.accepted = remote.accepted.filter((r) => !gone.has(r.block_key)).concat(rows);
        // מה שהשיבוץ כתב ועדיין קיים
        const live = new Set(remote.accepted.map((r) => r.block_key));
        state.calAutoKeys = [...new Set([...(state.calAutoKeys || []), ...rows.map((r) => r.block_key)])].filter((k) => live.has(k));
      }
      save();
      // כובה תוך כדי השמירה: מנקים את מה שנכתב עכשיו
      if (state.calAuto !== true) await autoOff();
    } finally { autoBusy = false; }
    render();
  }
  function autoBody() {
    const can = L.canWriteBlocks(remote.sync, now);
    const written = Object.fromEntries(remote.blocks.map((r) => [r.block_key, r]));
    const status = (b) => {
      const w = written[b.block_key];
      if (!w) return "ממתין לכתיבה";
      if (w.state === "moved") return "הוזז ביומן ונשאר שם";
      if (w.state === "removed") return "נמחק ביומן ולא ייכתב שוב";
      return w.start_time === b.start_time && w.end_time === b.end_time && w.title === b.title ? "נכתב ליומן" : "ממתין לעדכון";
    };
    const list = remote.accepted.filter((b) => b.date >= todayIso).sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
    const mins = state.calAutoAt ? Math.max(0, Math.round((Date.now() - state.calAutoAt) / 60000)) : null;
    return `<label class="row small" style="margin-top:8px;flex-wrap:nowrap"><input type="checkbox" data-setting-bool="calAutoNames" ${state.calAutoNames === false ? "" : "checked"}> לכתוב ל-Google שם קורס ומשימה (בלי סימון נכתב רק "לימוד")</label>
      ${can.ok ? "" : `<p class="warn small">${icon("alert")} לא כותבים עכשיו: ${esc(can.reason)}</p>`}
      ${autoFailed ? `<p class="warn small">${icon("alert")} השמירה נכשלה. ניסיון נוסף בעוד חצי שעה.</p>` : ""}
      <div class="small" style="margin-top:8px"><b>מה נכתב השבוע</b>${mins === null ? "" : ` <span class="muted">עודכן ${mins < 1 ? "עכשיו" : "לפני " + (mins < 60 ? mins + " דקות" : hoursText(Math.round(mins / 60)))}</span>`}</div>
      ${list.length ? `<ul class="clean small">${list.map((b) => `<li class="dash-row"><span><bdi dir="ltr">${esc(b.start_time)}–${esc(b.end_time)}</bdi> ${L.fmt(b.date)} · ${esc(b.title)}</span><span class="muted">${status(b)}</span></li>`).join("")}</ul>`
        : `<p class="small muted">אין עדיין בלוקים לשבוע הקרוב.</p>`}
      <p class="small muted">רק בלוקים של לימוד ומטלות, ביומן נפרד. התוכנית מתעדכנת כשהאפליקציה פתוחה, והכתיבה ל-Google נעשית עד שעה אחר כך.</p>`;
  }
  // ---------- התראות דחיפה ----------
  let pushSub; // undefined = עוד לא נבדק, null = אין מנוי במכשיר הזה
  let pushBusy = false;
  const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const pushPrefs = () => ({ deadlines: true, classes: true, from: "22:00", to: "07:00", ...(state.pushPrefs || {}) });
  async function pushCheck() {
    try { pushSub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); }
    catch { pushSub = null; }
    render();
  }
  async function pushOn() {
    if ((await Notification.requestPermission()) !== "granted") return toast("ההתראות חסומות. אפשר לאשר בהגדרות הדפדפן");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: L.vapidBytes(cfg.vapidPublicKey) });
    const j = sub.toJSON();
    const { error } = await cloud.client.from("push_subscriptions")
      .upsert({ user_id: cloud.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, prefs: pushPrefs() });
    if (error) { await sub.unsubscribe(); return toast("ההרשמה לא נשמרה. אולי קובץ המסד עוד לא הורץ"); }
    pushSub = sub;
    toast("התראות דחיפה הופעלו ✓");
  }
  async function pushOff() {
    if (!pushSub) return;
    const { error } = await cloud.client.from("push_subscriptions").delete().eq("user_id", cloud.user.id).eq("endpoint", pushSub.endpoint);
    if (error) return toast("הכיבוי לא נשמר. כדאי לנסות שוב");
    await pushSub.unsubscribe();
    pushSub = null;
  }
  // ביציאה מהחשבון המכשיר מפסיק לקבל התראות על הנתונים שלה
  async function pushSignOut() {
    try {
      if (!pushSupported() || !cfg.vapidPublicKey) return;
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (!sub) return;
      // המנוי מבוטל במכשיר גם אם מחיקת השורה בענן נכשלה (בלי רשת)
      try { await cloud.client.from("push_subscriptions").delete().eq("user_id", cloud.user.id).eq("endpoint", sub.endpoint); }
      finally { await sub.unsubscribe(); }
    } catch { /* היציאה ממשיכה */ }
  }
  async function pushToggle() {
    if (pushBusy) return;
    pushBusy = true;
    try { await (pushSub ? pushOff() : pushOn()); }
    catch { toast("לא הצלחתי לשנות את ההתראות"); }
    pushBusy = false;
    render();
  }
  async function pushPrefChange(key, value) {
    state.pushPrefs = { ...pushPrefs(), [key]: value };
    save();
    const { error } = await cloud.client.from("push_subscriptions").update({ prefs: pushPrefs() }).eq("user_id", cloud.user.id);
    if (error) toast("השינוי לא נשמר בענן");
  }
  function pushCard() {
    if (DEMO || !cloud.user || !cfg.vapidPublicKey) return "";
    const head = `<div class="card"><h3>${icon("bell")} התראות דחיפה</h3>`;
    if (!pushSupported()) return `${head}<p class="small muted">הדפדפן הזה לא תומך. באייפון: להתקין קודם את האפליקציה במסך הבית.</p></div>`;
    if (pushSub === undefined) { pushSub = null; pushCheck(); }
    const p = pushPrefs();
    const box = (key, text) => `<label class="row"><input type="checkbox" data-push="${key}" ${p[key] ? "checked" : ""}> ${text}</label>`;
    const time = (key, text) => `<label class="row">${text} <input type="time" data-push="${key}" value="${esc(p[key])}"></label>`;
    return `${head}<button type="button" class="switch" role="switch" aria-checked="${!!pushSub}" data-action="pushtoggle"><span class="knob" aria-hidden="true"></span><span>לשלוח לטלפון רק מה שדחוף</span></button>
      ${pushSub ? `${box("deadlines", "הגשה בתוך 24 שעות")}${box("classes", "שיעור שבוטל או הוזז היום או מחר")}<div class="row">${time("from", "שקט מ־")}${time("to", "עד")}</div>` : ""}
      <p class="small muted">עד שתיים ביום. התוכן עובר דרך שירות הדחיפה של הדפדפן.</p></div>`;
  }

  function calWriteCard() {
    if (DEMO || !cloud.user) return "";
    const on = state.calWrite === true, auto = on && state.calAuto === true;
    const sw = `<button type="button" class="switch" role="switch" aria-checked="${auto}" data-action="calauto"><span class="knob" aria-hidden="true"></span><span>לשבץ אוטומטית את התוכנית ליומן</span></button>`;
    const toggle = `<label class="row"><input type="checkbox" data-setting-bool="calWrite" ${on ? "checked" : ""}> לכתוב את התוכנית ליומן Google ייעודי (רק אחרי שאישרתי כאן)</label>`;
    let body = auto ? "" : `<p class="small muted">כבוי כברירת מחדל. ליומן הראשי שלך לא כותבים אף פעם, רק ליומן נפרד שהאפליקציה יצרה. כרגע רק התוכנית של היום.</p>${toggle}`;
    if (on && !auto) {
      const can = L.canWriteBlocks(remote.sync, now);
      const prop = proposedBlocks();
      const unchanged = prop.length === remote.accepted.length && prop.every((b) => remote.accepted.some((r) => sameBlock(b, r)));
      const moved = remote.blocks.filter((r) => r.state === "moved");
      const gone = remote.blocks.filter((r) => r.state === "removed");
      body += `<div class="small" style="margin-top:8px"><b>יכתבו ליומן אם תאשרי:</b></div>${prop.length
        ? `<ul class="small">${prop.map((b) => `<li><bdi dir="ltr">${esc(b.start)}–${esc(b.end)}</bdi> · ${esc(b.title)}</li>`).join("")}</ul>`
        : `<p class="small muted">אין עכשיו בלוקים עם שעה בתוכנית של היום. אישור יסיר מהיומן את מה שנכתב קודם.</p>`}
        ${moved.length ? `<p class="small muted">הוזזו ב-Google ונשארים במקומם (התוכנית מתחשבת בהם): ${moved.map((r) => esc(r.start_time + "–" + r.end_time)).join(", ")}</p>` : ""}
        ${gone.length ? `<p class="small muted">נמחקו ב-Google ולא ייכתבו שוב: ${gone.length}</p>` : ""}
        ${can.ok ? "" : `<p class="warn small">${icon("alert")} לא כותבים עכשיו: ${esc(can.reason)}</p>`}
        <div class="row"><button class="btn" data-cloud="cal-accept" ${can.ok && !unchanged ? "" : "disabled"}>${unchanged && remote.accepted.length ? "אושר ✓" : "אישור וכתיבה ליומן"}</button></div>
        <p class="small muted">הכתיבה בפועל נעשית על ידי האוטומציה, עד שעה אחרי האישור. בלוק שתזיזי ב-Google נשאר שם.</p>`;
    }
    return `<details class="card" ${foldAttr("set-calwrite")}><summary><h3 style="display:inline">${icon("calendar")} כתיבת התוכנית ליומן Google ${on ? '<span class="badge ok">דלוק</span>' : ""}</h3></summary>${sw}${auto ? autoBody() : body}</details>`;
  }
  async function calAccept() {
    const c = cloud.client;
    if (DEMO || !c || !cloud.user || state.calWrite !== true || !L.canWriteBlocks(remote.sync, now).ok) return;
    const prop = proposedBlocks();
    const rows = prop.map(acceptedRow);
    if (rows.length) {
      const { error } = await c.from("accepted_blocks").upsert(rows, { onConflict: "user_id,block_key" });
      if (error) return toast("שגיאה בשמירת האישור");
    }
    const stale = remote.accepted.map((r) => r.block_key).filter((k) => !prop.some((b) => b.key === k));
    if (stale.length) await c.from("accepted_blocks").delete().in("block_key", stale);
    await cloudPull(); render(); toast("אושר. האוטומציה תכתוב ליומן בריצה הקרובה");
  }
  async function clearAcceptedBlocks() {
    remote.accepted = [];
    if (cloud.client && cloud.user && !DEMO) await cloud.client.from("accepted_blocks").delete().gte("date", todayIso);
  }

  // ---------- views ----------
  const VIEWS = {
    alerts: { title: "התראות", render: viewAlerts, hidden: true, parent: "today" },
    chat: { title: "שאלה מהירה", render: viewChat, hidden: true, parent: "today" },
    today: { title: "היום", render: viewToday },
    schedule: { title: "יומן", render: viewSchedule },
    tasks: { title: "מטלות", render: viewTasks },
    courses: { title: "קורסים", render: viewCourses },
    // מוסתר בינתיים לפי החלטה (בלי ממוצע ובלי "ציון נדרש"). הלוגיקה והמסך נשארים כדי שאפשר יהיה להחזיר
    grades: { title: "ממוצע", render: viewGrades, hidden: true, parent: "courses" },
    reqs: { title: "דרישות", render: viewReqs, hidden: true, parent: "courses" },
    summaries: { title: "סיכומים", render: viewSummaries, hidden: true, parent: "courses" },
    course: { title: "קורס", render: viewCourse, hidden: true, parent: "courses" },
    settings: { title: "הגדרות", render: viewSettings, hidden: true },
    newsem: { title: "סמסטר חדש", render: viewNewSemester, hidden: true, parent: "settings" },
  };


  // ---------- the plan: one prioritization logic for everything ----------
  function planItems() {
    const items = [];
    for (const d of deadlineItems()) {
      if (d.moedB || state.done[d.id] || L.daysUntil(d.date, now) < -2) continue;
      items.push({ id: d.id, title: d.title, kind: ["submission", "quiz", "exam"].includes(d.kind) ? d.kind : "other", courseId: d.courseId, due: d.date, time: d.time, weight: d.weight, noWeight: d.weight === undefined || d.weight === null });
    }
    for (const t of state.tasks) if (!state.done[t.id]) items.push({ id: t.id, title: t.title, kind: "custom", courseId: t.courseId, due: t.date, time: t.time, weight: t.weight, effort: t.hours || undefined });
    items.push(...L.catchupItems(courses, data.semester, now, state.seen, 2));
    if (state.reviews) {
      const dates = {}, labels = {};
      for (const c of courses) for (const it of L.paceStatus(c, data.semester, now, state.seen).items) { dates[it.key] = it.date; labels[it.key] = [c.id, it.label]; }
      for (const r of L.dueReviews(state.seen, dates, state.reviewed, now)) {
        const [cid, label] = labels[r.key];
        items.push({ id: "rev|" + r.rKey, kind: "review", courseId: cid, title: `חזרה על ${label}`, due: todayIso, reason: `חזרה מרווחת · ${r.step}` });
      }
    }
    for (const it of items) {
      it.snoozeUntil = state.snooze[it.id];
      // התקדמת ולא סיימת: נשאר לשבץ רק את מה שאמרת שנשאר
      const p = state.progress[it.id];
      if (p) { it.effort = p.remaining; it.workedToday = p.date === todayIso; }
    }
    return items;
  }
  const makeupsOn = (date) => (state.makeups || []).filter((m) => m.date === date);
  // אירועי לימוד מהיומן שיש להם כותרת (רק של קורסים). מפגש קבוע שאירוע כזה מחליף לא מוצג
  function titledEvents() {
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    if (!cal || cal.status !== "ok") return [];
    return remote.busy.filter((r) => r.title && byId[r.course_id]).map((r) => ({ date: r.date, ...L.busyFromRow(r) }));
  }
  function sessionsFor(date) {
    const gone = L.replacedSessions(courses, data.semester, titledEvents(), date);
    const kept = L.sessionsOnDate(courses, data.semester, date).filter((s) => !gone.has(L.sessionKey(s)));
    // יומן מסונכרן ועדכני: מפגש בלי אירוע באותו יום לא מוצג ולא תופס זמן. טבלה ריקה לגמרי היא תקלה, לא "אין שיעורים"
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    if (!cal || cal.status !== "ok" || !remote.busy.length) return kept;
    const row = remote.sync.find((r) => r.source === "5-calendar-sync");
    return L.attendedSessions(kept, date, remote.busy.map((r) => ({ date: r.date, ...L.busyFromRow(r) })), L.calendarWindow(row.last_success, now));
  }
  // שיעור בקמפוס שהוזז ביומן תופס את הזמן החדש, גם שהאירוע מסומן כבלוק לימוד
  const movedClassesOn = (date) => L.replacedSessions(courses, data.semester, titledEvents(), date).movedClasses.filter((e) => e.date === date);
  const calendarOn = (date) => {
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    return cal && cal.status === "ok" ? remote.busy.filter((r) => r.date === date).map(L.busyFromRow) : [];
  };
  // בלוקי לימוד מהיומן בלי כותרת: מוצגים ב"היום", ולא משבצים עליהם משימה נוספת
  const studyOn = (date, sessions) => L.shownBusy(calendarOn(date).filter((b) => b.study && !b.title), sessions.filter((s) => !s.cancelled));
  // "שובצה ✓" רק כשהאירוע באמת נמצא ביומן. לחיצה על "לשבץ" רק פותחת אירוע מוכן, ולא שומרת אותו.
  // בלי יומן מסונכרן אין מול מה לבדוק, ולכן לא טוענים שהוא חסר
  const canCheck = () => L.syncHealth(remote.sync, now).items.some((i) => i.source === "5-calendar-sync" && i.status === "ok");
  const inCalendar = (p) => calendarOn(p.date).some((b) => b.start === p.start && b.end === p.end);
  const scheduledText = (p) => `${inCalendar(p) ? "שובצה ✓" : canCheck() ? "עוד לא נמצאה ביומן:" : "שיבצת:"} ${L.fmt(p.date)} ${p.start}`;
  // כל מה שתפוס ביום: שיעורים בקמפוס, אירועים מהיומן, שיבוצים והשלמות
  function takenOn(date) {
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    const sessions = sessionsFor(date).filter((x) => !x.cancelled && !x.session.recorded && !x.session.online);
    const busy = cal && cal.status === "ok" ? remote.busy.filter((r) => r.date === date).map(L.busyFromRow).filter((b) => !b.study) : [];
    return [
      ...sessions.map((x) => ({ start: x.start, end: x.end, label: (x.course.short || x.course.name) + " · " + L.SESSION_LABEL[x.session.type] })),
      ...[...L.dropSessionEchoes(busy.filter((b) => !b.title), sessions), ...busy.filter((b) => b.title), ...movedClassesOn(date)].map((x) => ({ start: x.start, end: x.end, label: "אירוע ביומן" })),
      ...Object.values(state.planned).filter((p) => p.date === date).map((p) => ({ start: p.start, end: p.end, label: "זמן ששיבצת" })),
      ...makeupsOn(date).map((m) => ({ start: m.start, end: m.end, label: m.title })),
    ];
  }

  // ---------- פספסת מפגש: קבוצות אחרות מהקטלוג, או הקלטה ----------
  // הקטלוג: מתכנן המערכת של סטודנטים מבן-גוריון. נשלח אליו רק מספר הקורס, והתשובה נשמרת בדפדפן ליום
  const CATALOG = "https://plan-schedule.github.io/bgu-schedule/";
  const CATALOG_KEY = "studentCopilot.catalog";
  let catalog = {}, makeup = null, offers = [];
  try { catalog = JSON.parse(localStorage.getItem(CATALOG_KEY)) || {}; } catch (e) { catalog = {}; }
  const catalogKey = (c) => L.catalogSemester(data.semester.start) + "/" + c.code;
  const hasCatalog = (c) => /^\d{3}-\d-\d{4}$/.test(c.code || "");

  async function loadCatalog(c) {
    const key = catalogKey(c), have = catalog[key];
    if (have && Date.now() - have.at < 864e5) return;
    if (DEMO) return;
    try {
      const res = await fetch(CATALOG + "data/" + catalogKey(c).replace("/", "/c/") + ".json");
      if (!res.ok) throw new Error(res.status);
      catalog[key] = { at: Date.now(), meetings: L.catalogMeetings(await res.json()) };
      try { localStorage.setItem(CATALOG_KEY, JSON.stringify(catalog)); } catch (e) { /* אין מקום: נשאר בזיכרון */ }
    } catch (e) {
      if (!have) catalog[key] = { at: 0, meetings: [], failed: true };
    }
    render();
  }

  function makeupBox(c) {
    const types = [...new Set((c.sessions || []).map((s) => s.type))];
    if (!hasCatalog(c) || !types.length) return "";
    const mine = (state.makeups || []).filter((m) => m.courseId === c.id && m.date >= todayIso);
    const open = makeup && makeup.courseId === c.id ? makeup.type : null;
    let body = "";
    offers = [];
    if (open) {
      const cat = catalog[catalogKey(c)];
      const own = c.sessions.find((s) => s.type === open);
      const minutes = L.hmMin(own.end) - L.hmMin(own.start);
      const recs = L.freeSlots({ now, minutes, dayEnd: dayEndOf(), takenOn }, 3);
      const when = (x) => `${L.fmtLong(x.date).replace("יום ", "")} <bdi dir="ltr">${x.start}–${x.end}</bdi>`;
      const offer = (x, kind, head, note) => `<div class="dash-row"><div><b>${head}</b><div class="small muted">${note}</div></div><span class="spacer"></span><button class="btn ghost" data-mkadd="${offers.push({ ...x, kind, courseId: c.id, type: open }) - 1}">לשבץ</button></div>`;
      const groups = cat ? L.makeupOptions(cat.meetings, c.sessions, open, now, data.semester, takenOn) : [];
      const groupRows = !cat ? `<p class="small muted">${DEMO ? "בהדגמה אין קטלוג קורסים." : "טוען את הקבוצות…"}</p>`
        : cat.failed ? `<p class="small warn">לא הצלחתי להביא את הקבוצות. אפשר לנסות שוב מאוחר יותר.</p>`
        : groups.length ? groups.map((g) => offer(g, "group", when(g) + (g.thisWeek ? "" : " · בשבוע הבא"), `קבוצה ${g.group} · ${esc(g.lecturer)} · ${esc(g.place)}${g.clash ? `<div class="warn">חופף ל${esc(g.clash)}</div>` : ""}`)).join("")
        : `<p class="small muted">אין קבוצה אחרת בשבעת הימים הקרובים.</p>`;
      const recRows = `<h4>צפייה בהקלטה</h4>${recs.map((r) => offer(r, "rec", when(r), "חלון פנוי")).join("") || `<p class="small muted">לא נשאר חלון פנוי השבוע.</p>`}`;
      const prefer = !!(state.preferRec || {})[c.id];
      body = (prefer ? recRows + `<h4>קבוצות אחרות</h4>` + groupRows : `<h4>קבוצות אחרות</h4>` + groupRows + recRows)
        + `<label class="small"><input type="checkbox" data-preferrec="${c.id}" ${prefer ? "checked" : ""}> בקורס הזה אני מעדיפה הקלטה</label>
        <p class="small muted">הקבוצות לפי <a href="${CATALOG}" target="_blank" rel="noopener">מתכנן המערכת של סטודנטים מבן-גוריון</a>. כדאי לוודא לפני שמגיעים.</p>`;
    }
    return `<div class="makeup">${mine.map((m) => `<div class="dash-row"><span>✓ ${esc(m.title)} · ${L.fmt(m.date)} <bdi dir="ltr">${esc(m.start)}</bdi></span><span class="spacer"></span><button class="link small" data-mkdel="${esc(m.id)}">לבטל</button></div>`).join("")}
      <p class="small"><b>פספסת מפגש?</b></p>
      <div class="chips">${types.map((t) => `<button data-makeup="${t}" data-mkcourse="${c.id}" class="${open === t ? "active" : ""}" aria-expanded="${open === t}">${L.SESSION_LABEL[t]}</button>`).join("")}</div>${body}</div>`;
  }

  function addMakeup(o) {
    const id = [o.courseId, o.type, o.date, o.start].join("|");
    const title = (o.kind === "rec" ? "הקלטה: " : "השלמה: ") + byId[o.courseId].short + " · " + L.SESSION_LABEL[o.type];
    state.makeups = (state.makeups || []).filter((m) => m.id !== id && m.date >= todayIso);
    state.makeups.push({ id, courseId: o.courseId, date: o.date, start: o.start, end: o.end, title, place: o.place || "" });
    makeup = null;
  }

  function currentPlan() {
    const todays = sessionsFor(todayIso);
    const busy = [...calendarBusyToday(todays), ...movedClassesOn(todayIso), ...makeupsOn(todayIso)];
    // אותו זמן תפוס גם לחישוב השעות הפנויות וגם לשיבוץ, כדי ש"4 ש׳ פנויות" ו"בלי חלון פנוי" לא יסתרו זו את זו
    const titled = titledEvents().filter((e) => e.date === todayIso && e.start && e.end);
    const capacity = L.freeHoursToday(todays, now, dayEndOf(), Number(state.dailyHours) || 4, [...busy, ...titled]);
    const freeWhy = capacity ? "" : L.noFreeText(todays, now, dayEndOf(), [...busy, ...titled]);
    const plan = L.buildPlan(planItems(), now, { capacity, hoursPerDay: Math.max(1, (Number(state.dailyHours) || 4) - 1), paceMult: L.paceMultipliers(state.effortLog) });
    // שעות בפועל: מוסיפות start/end לכל פריט, בלי לשנות את הסדר
    Object.assign(plan, L.applyPlanned(plan, state.planned, todayIso));
    plan.today = L.assignSlots(plan.today, { now, dayEnd: dayEndOf(), sessions: todays, busy: [...busy, ...titledEvents().filter((e) => e.date === todayIso), ...studyOn(todayIso, todays)], reserved: L.movedReserved(remote.blocks, todayIso) });
    plan.freeWhy = freeWhy;
    logTodaysPlan(plan);
    return { todays, plan };
  }
  // זמן תפוס מהיומן להיום. אם סנכרון היומן ישן או נכשל, מתעלמים ממנו וחוזרים להנחה הקודמת במקום להסתמך על מידע לא עדכני.
  // "ישן" = יותר מ-3 שעות פעילות (07:00-23:00) בלי הצלחה, כלומר הפעלה כל 30 דקות שנתקעה. הפער הלילי לא נספר. ראי L.syncHealth.
  function calendarBusyToday(todays) {
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    if (!cal || cal.status !== "ok") return [];
    const busy = remote.busy.filter((r) => r.date === todayIso).map(L.busyFromRow).filter((b) => !b.study);
    // מבחן עם כותרת תופס זמן תמיד, גם כשהוא חופף להרצאה מוקלטת
    return [...L.dropSessionEchoes(busy.filter((b) => !b.title), todays), ...busy.filter((b) => b.title)];
  }
  // מצלמים את תוכנית הבוקר פעם אחת ביום, כדי שאפשר יהיה למדוד כמה ממנה בוצע. לא בדמו ולא בתאריך מקובע.
  function logTodaysPlan(plan) {
    const q = new URLSearchParams(location.search);
    if (DEMO || q.has("today") || q.has("now") || !plan.today.length) return;
    state.log = state.log || {};
    if (state.log[todayIso]) return;
    state.log[todayIso] = plan.today.map((i) => i.id);
    const keep = L.iso(L.addDays(now, -60));
    for (const d of Object.keys(state.log)) if (d < keep) delete state.log[d];
    save();
  }
  const planItemDone = (id) => id.startsWith("pace|") ? !!state.seen[id.slice(5)] : id.startsWith("rev|") ? !!state.reviewed[id.slice(4)] : !!state.done[id];
  const KIND_ICON = { submission: icon("pin"), quiz: icon("pencil"), exam: icon("doc"), catchup: icon("play"), review: icon("repeat"), custom: "•", other: "•" };
  const hoursText = (h) => (h >= 1 ? `${h % 1 ? h.toFixed(1) : h} ש׳` : `${Math.round(h * 60)} דק׳`);
  // a time range reads start to end also inside right-to-left text
  const range = (start, end) => `<bdi dir="ltr">${esc(start)}–${esc(end)}</bdi>`;
  const doneLabel = (it) => (it.kind === "exam" ? "למדתי היום" : it.kind === "catchup" ? "ראיתי" : "סיימתי");

  function planRow(it, withHours) {
    const badge = L.dueBadge(it.daysLeft);
    const meta = [badge && it.daysLeft < 0 ? "" : it.reason, it.weight ? `${it.weight}%` : "", it.snoozed ? "נדחה" : ""].filter(Boolean).map(esc).join(" · ") + (it.noWeight ? ` <span class="badge week">חסר משקל</span>` : "");
    return `<div class="task" style="--c:${ccolor(it.courseId)}">
      <span class="kind">${KIND_ICON[it.kind] || "•"}</span>
      <div style="flex:1"><div class="t">${chip(it.courseId)} ${esc(it.title)} ${badge ? `<span class="badge ${badge.cls}">${esc(badge.text)}</span>` : ""}</div>
        <div class="meta">${meta}</div></div>
      ${withHours ? `<span class="hrs">${it.start ? range(it.start, it.end) : hoursText(it.hours)}</span>` : ""}
      <button class="btn ghost sm" data-plandone="${esc(it.id)}" title="${doneLabel(it)}">✓</button>
    </div>`;
  }

  const ICONS = {
    tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l2 2 3-3M4 17l2 2 3-3M12 7h8M12 18h8"/></svg>',
    today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/></svg>',
    schedule: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    courses: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h7v14H4zM13 5h7v9h-7z"/></svg>',
    grades: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>',
  };

  /** The panel that never leaves: one task, today's ribbon, today's numbers. */
  function renderFocus() {
    const el = document.getElementById("focus");
    const { todays, plan } = currentPlan();
    const first = plan.today[0];
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const c = first && byId[first.courseId];
    el.style.cssText = paint(c ? c.color : "var(--accent)");

    // the ribbon: classes that are still ahead, then the planned work
    const ribbon = [
      ...todays.filter((s) => toMin(s.end) > nowMin).map((s) => ({
        time: s.start, title: s.course.short + " · " + L.SESSION_LABEL[s.session.type],
        note: s.extra ? s.note : s.session.location || "", color: s.course.color,
        live: toMin(s.start) <= nowMin,
      })),
      ...[...L.shownTitled(titledEvents().filter((e) => e.date === todayIso), todays), ...studyOn(todayIso, todays)]
        .filter((e) => toMin(e.end) > nowMin)
        .map((e) => ({ time: e.start, title: e.title || "לימוד ביומן", note: "עד " + e.end, color: e.courseId ? ccolor(e.courseId) : "#8a8794", live: toMin(e.start) <= nowMin })),
      ...plan.today.map((t) => ({ time: t.start || null, title: t.title, note: t.unscheduled ? hoursText(t.hours) + " · אין חלון פנוי" : `עד ${t.end} · ${hoursText(t.hours)}`, color: ccolor(t.courseId), task: true })),
    ].sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || (a.time && b.time ? a.time.localeCompare(b.time) : 0));
    const behind = courses.reduce((s, x) => s + L.paceStatus(x, data.semester, now, state.seen).behind, 0);
    const nextDl = deadlineItems().find((d) => !d.moedB && !state.done[d.id] && L.daysUntil(d.date, now) >= 0);

    el.innerHTML = `
      <div class="focus-now">
        <div class="focus-eyebrow">${first ? "עכשיו" : plan.week.length ? "היום" : "סיימת להיום"}</div>
        ${first ? `
          <div class="focus-course">${esc(cname(first.courseId))}</div>
          <h2 class="focus-title">${esc(first.title)}</h2>
          <p class="focus-why">${esc(first.reason)}</p>
          ${taskChips(first)}
          <div class="focus-actions">
            ${progressControls(first)}
          </div>`
          : plan.week.length
            ? `<h2 class="focus-title">${plan.capacity ? "אין משימה מתוכננת להיום" : "אין זמן פנוי היום"}</h2>
               <p class="focus-why">משימות שמחכות ב״בהמשך השבוע״: ${plan.week.length}.</p>${plan.freeWhy ? `<p class="focus-why">${esc(plan.freeWhy)}</p>` : ""}`
            : `<h2 class="focus-title">הכול סגור</h2>
               <p class="focus-why">אין משימות דחופות לשבוע הקרוב.</p>`}
      </div>
      <div class="focus-rest">
        <div class="focus-head"><span>היום</span><span class="muted">${hoursText(plan.capacity)} פנויות</span></div>
        ${ribbon.length ? `<ol class="ribbon">${ribbon.map((r) => `
          <li class="${r.live ? "live" : ""} ${r.task ? "is-task" : ""}" style="--c:${r.color}">
            <span class="rb-time">${r.time || "·"}</span>
            <span class="rb-body"><b>${esc(r.title)}</b>${r.note ? `<i>${esc(r.note)}</i>` : ""}</span>
          </li>`).join("")}</ol>` : `<p class="empty small">אין עוד שיעורים או משימות היום.</p>`}
      </div>`;
  }

  // ---------- "התקדמתי, לא סיימתי" ----------
  let progressFor = null, need = 0;
  // ההערכה: מה שהוערך למשימה, פחות הבלוק של היום
  const remainingGuess = (it) => Math.max(0.5, Math.round((it.effort - it.hours) * 2) / 2);
  // למה דווקא זה: מועד, משקל וזמן, מתוך מה שהתוכנית כבר יודעת. מה שאין לו נתון לא מוצג
  function taskChips(it) {
    const due = L.dueBadge(it.daysLeft);
    const chips = [
      due && ["calendar", due.text, "מועד"],
      it.weight && ["cap", it.weight + "% מהציון", "משקל"],
      it.hours && ["clock", hoursText(it.hours), "זמן צפוי"],
    ].filter(Boolean);
    return chips.length ? `<ul class="why-chips">${chips.map(([i, text, label]) => `<li aria-label="${label}: ${esc(text)}">${icon(i)} ${esc(text)}</li>`).join("")}</ul>` : "";
  }

  function progressControls(it) {
    const p = state.progress[it.id];
    const bar = p ? `<div class="prog-bar"><i style="width:${Math.round((p.spent / (p.spent + p.remaining)) * 100)}%"></i></div><div class="small">עשית ${hoursText(p.spent)} · נשאר ${hoursText(p.remaining)}</div>` : "";
    if (progressFor !== it.id) return `${bar}<div class="prog-acts"><button class="pri" data-plandone="${esc(it.id)}">${doneLabel(it)}</button><button data-progress="${esc(it.id)}">התקדמתי, לא סיימתי</button></div>`;
    return `${bar}<div class="prog-ask"><b>כמה זמן עוד נשאר לך?</b><div class="small">ההערכה שלי: ${hoursText(remainingGuess(it))}. אפשר לשנות.</div>
      <div class="prog-acts step"><button data-need="-0.5" aria-label="פחות">−</button><b>${hoursText(need)}</b><button data-need="0.5" aria-label="יותר">+</button></div>
      <div class="prog-acts"><button class="pri" data-progress-save="${esc(it.id)}">לשמור ולשבץ</button><button data-progress-cancel>ביטול</button></div></div>`;
  }

  // הראש של מסך היום בטלפון: דבר אחד, ולמה דווקא הוא
  function todayHero(plan) {
    const first = plan.today[0];
    const c = first && byId[first.courseId];
    const body = first
      ? `<div class="small">עכשיו${first.start ? " · " + range(first.start, first.end) : ""}</div><h2>${esc(first.title)}</h2>
         <div class="small">${[cname(first.courseId), first.reason].filter(Boolean).map(esc).join(" · ")}</div>${taskChips(first)}${progressControls(first)}`
      : plan.week.length ? `<h2>${plan.capacity ? "אין משימה מתוכננת להיום" : "אין זמן פנוי היום"}</h2><div class="small">משימות שמחכות בהמשך השבוע: ${plan.week.length}</div>${plan.freeWhy ? `<div class="small muted">${esc(plan.freeWhy)}</div>` : ""}`
      : `<h2>הכול סגור</h2><div class="small">אין משימות דחופות לשבוע הקרוב</div>`;
    return `<div class="today-hero" style="${paint(c ? c.color : "var(--accent)")}">${body}</div>`;
  }

  // היום שלך: שורה לכל דבר לפי שעה. שיעור מלא, זמן לעבודה מקווקו, וחזרות מאותו קורס מקובצות
  function dayTimeline(todays, plan) {
    const work = plan.today.filter((t) => t.start);
    const workRow = (t) => ({ kind: "tl-work", start: t.start, end: t.end, title: t.title, note: cname(t.courseId), color: ccolor(t.courseId), id: t.id, done: doneLabel(t) });
    const blocks = [
      ...todays.filter((x) => !x.cancelled).map((x) => ({ kind: "tl-class", start: x.start, end: x.end, title: x.course.short + " · " + L.SESSION_LABEL[x.session.type], note: x.session.location || "", color: x.course.color })),
      ...L.shownBusy(calendarBusyToday(todays).filter((b) => !b.title), todays.filter((x) => !x.cancelled)).map((x) => ({ kind: "tl-busy", start: x.start, end: x.end, title: "תפוס ביומן", note: "", color: "#8a8794" })),
      ...makeupsOn(todayIso).map((m) => ({ kind: "tl-class", start: m.start, end: m.end, title: m.title, note: m.place, color: ccolor(m.courseId) })),
      ...L.shownTitled(titledEvents().filter((e) => e.date === todayIso), todays).map((e) => ({ kind: "tl-class", start: e.start, end: e.end, title: e.title, note: "מהיומן", color: ccolor(e.courseId) })),
      ...studyOn(todayIso, todays).map((e) => ({ kind: "tl-busy", start: e.start, end: e.end, title: "לימוד ביומן", note: "", color: "#8a8794" })),
      ...work.map(workRow),
    ].sort((x, y) => x.start.localeCompare(y.start));
    if (!blocks.length) return "";
    const hm = now.toTimeString().slice(0, 5);
    const check = (b) => b.id ? `<button class="tl-check" data-plandone="${esc(b.id)}" aria-label="${b.done}: ${esc(b.title)}"></button>` : "";
    const text = (b) => `<span class="tl-text"><b>${esc(b.title)}</b><small>${b.note ? esc(b.note) + " · " : ""}${range(b.start, b.end)}</small></span>`;
    const row = (b) => {
      const cls = `tl-ev ${b.kind}${b.start <= hm && hm < b.end ? " live" : ""}`;
      const body = `<div class="${cls}" style="${paint(b.color)}">${text(b)}${check(b)}</div>`;
      return `<li><span class="tl-time">${b.start}</span>${body}</li>`;
    };
    return `<ol class="timeline">${blocks.map(row).join("")}</ol>`;
  }

  // ---------- נורי: דמות העוזר, מעל כרטיס "עכשיו" ----------
  let nuriClosed = false, nuriDoneAt = 0, nuriSaid = "";
  const nuriLine = (d, w = 5) => `<path d="${d}" fill="none" stroke="#3d2b00" stroke-width="${w}" stroke-linecap="round"/>`;
  const NURI_EYES = `<g class="nu-eye" fill="#3d2b00"><circle cx="48" cy="50" r="6"/><circle cx="72" cy="50" r="6"/></g>`;
  const NURI_JOY = nuriLine("M42 52q6-9 12 0M66 52q6-9 12 0");
  const NURI_MOUTH = `<path d="M49 63q11 18 22 0z" fill="#3d2b00"/>`;
  const NURI_FACES = {
    open: NURI_EYES + nuriLine("M50 64q10 11 20 0") + `<g class="nu-wave"><path d="M92 72q14-2 16-18" stroke="#f2b705" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="108" cy="52" r="7" fill="#f2b705"/></g>`,
    class: NURI_EYES + NURI_MOUTH,
    done: NURI_JOY + NURI_MOUTH,
    evening: nuriLine("M42 50q6 6 12 0M66 50q6 6 12 0") + nuriLine("M52 65q8 6 16 0"),
  };

  function nuriRow(todays, plan) {
    const say = L.nuriSay({
      nowMin: now.getHours() * 60 + now.getMinutes(),
      doneAgoMin: nuriDoneAt ? (Date.now() - nuriDoneAt) / 60000 : null,
      classes: todays.filter((x) => !x.cancelled).map((x) => ({ start: x.start, location: x.session.location })),
      plan: plan.today, later: plan.week,
    });
    const open = !!say && !nuriClosed;
    const fresh = open && say.text !== nuriSaid; // קפיצה רק כשיש משפט חדש, לא בכל ציור מחדש
    if (open) nuriSaid = say.text;
    return `<div class="nuri-row${open ? "" : " quiet"}">
      <button class="nuri${fresh ? " hop" : ""}" data-nuri="open" aria-label="נורי, העוזר"><svg viewBox="0 0 120 120" aria-hidden="true">
        <path class="nu-rays" d="M60 4v8M21 19l7 7M99 19l-7 7M6 55h10M114 55h-10" stroke="#ffc400" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M60 18a36 36 0 0 1 22 65q-6 5-6 11H44q0-6-6-11a36 36 0 0 1 22-65z" fill="#ffc94d"/><path d="M47 101h26M51 111h18" stroke="#a7a1b8" stroke-width="7" stroke-linecap="round"/>
        ${NURI_FACES[say ? say.mood : "evening"]}<circle cx="36" cy="63" r="5" fill="#ff8fab"/><circle cx="84" cy="63" r="5" fill="#ff8fab"/></svg></button>
      ${open ? `<div class="nuri-say${fresh ? " pop" : ""}" role="status"><span>${esc(say.text)}</span><button data-nuri="close" aria-label="לסגור את הבועה">×</button></div>` : ""}</div>`;
  }

  // "בפתיחה הבאה": מי שסגרה את הבועה תראה אותה שוב כשתחזור לאפליקציה
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !nuriClosed) return;
    nuriClosed = false; nuriSaid = "";
    if (state.tab === "today") render(); // בלשוניות אחרות ציור מחדש היה מוחק טקסט שהוקלד
  });

  function viewToday() {
    const { todays, plan } = currentPlan();
    const unscheduled = plan.today.filter((t) => !t.start);
    const timeline = dayTimeline(todays, plan);
    const classes = todays.filter((x) => !x.cancelled).length;
    const fold = (title, items, open) => items.length
      ? `<details class="fold" ${open ? "open" : ""}><summary>${title} <span class="muted small">(${items.length})</span></summary>${items.map((i) => planRow(i, false)).join("")}</details>`
      : "";
    return `
      ${nuriRow(todays, plan)}
      ${todayHero(plan)}
      ${timeline ? `<div class="card day-card"><div class="row"><h3>היום שלך</h3><span class="spacer"></span><span class="muted small">${classes === 1 ? "שיעור אחד" : classes ? classes + " שיעורים" : "בלי שיעורים"} · ${hoursText(plan.capacity)} פנויות</span></div>${timeline}</div>` : ""}
      ${unscheduled.length ? `<div class="card" style="margin-bottom:16px"><h3>להיום, בלי חלון פנוי</h3>${unscheduled.map((i) => planRow(i, true)).join("")}</div>` : ""}
      ${plan.overload ? `<div class="warn small">${icon("alert")} יש היום יותר ממה שנכנס בזמן הפנוי (עוד ${hoursText(plan.overload)}). להתחיל ממה שקרוב ליום-יומיים.</div>` : ""}
      ${fold("בהמשך השבוע", plan.week, false)}
      <div class="row small" style="margin-top:14px">
        <button class="link" data-tab="tasks" title="כל המטלות" aria-label="משימה חדשה או כל המטלות">+ משימה</button>
        <span class="spacer"></span><button id="chatBtn" class="link" data-tab="chat">שאלה מהירה</button></div>`;
  }

  let courseFilter = "all";
  function viewCourses() {
    const open = (data.openItems || []).filter((o) => !byId[o.courseId] && !state.done["open|" + o.id]); // של קורס: רק בדף הקורס
    const rows = courses.map((c) => {
      const p = L.paceStatus(c, data.semester, now, state.seen);
      const next = deadlineItems().filter((d) => d.courseId === c.id && !d.moedB && !state.done[d.id] && L.daysUntil(d.date, now) >= 0).sort((x, y) => x.date.localeCompare(y.date))[0];
      const seen = p.items.filter((i) => i.seen).length;
      return { c, seen, all: p.items.length, missing: p.items.filter((i) => !i.seen && !i.attendance).length, urgent: p.items.some((i) => i.urgent), next, days: next ? L.daysUntil(next.date, now) : Infinity };
    }).sort((x, y) => (x.days === y.days ? 0 : x.days - y.days));
    const match = { all: () => true, late: (r) => r.missing > 0, due: (r) => r.days <= 7 };
    const cards = rows.filter(match[courseFilter]).map((r) => {
      const grade = state.moodle.grades[r.c.id];
      return `<button class="course-card" data-course="${r.c.id}" style="--c:${r.c.color}">
        <span class="mini-ring" style="--p:${r.all ? Math.round((r.seen / r.all) * 100) : 0}"><b>${r.seen}/${r.all}</b></span>
        <span class="info"><b>${esc(r.c.name)}</b><span class="small muted">${r.next ? `${esc(r.next.title)} · ${daysText(r.days)}` : "אין הגשות פתוחות"}${grade !== undefined ? ` · ב-Moodle ${r1(grade)}` : ""}</span></span>
        ${r.missing ? `<span class="badge ${r.urgent ? "now" : "soon"}">להשלים ${r.missing}</span>` : r.all ? `<span class="badge ok">בקצב</span>` : ""}</button>`;
    }).join("");
    const filters = [["all", "הכול"], ["late", "להשלמה"], ["due", "הגשה השבוע"]];
    const mg = courses.filter((c) => state.moodle.grades[c.id] !== undefined);
    const mgW = mg.reduce((a, c) => a + (c.credits || 1), 0);
    const mgAvg = mgW ? mg.reduce((a, c) => a + state.moodle.grades[c.id] * (c.credits || 1), 0) / mgW : null;
    return `<div class="course-list"><div class="filters">${filters.map(([k, t]) => `<button data-cfilter="${k}" class="${courseFilter === k ? "active" : ""}" aria-pressed="${courseFilter === k}">${t}</button>`).join("")}</div>
      ${cards || `<p class="empty">אין קורסים כאלה כרגע</p>`}
      ${false && mgAvg !== null ? `<div class="card" style="margin-top:16px"><b>ממוצע לפי Moodle: ${r1(mgAvg)}</b> <span class="muted small">(${mg.length} קורסים, משוקלל בנקודות זכות · עודכן ${L.fmt(state.moodle.at)}). זה סכום ה-Moodle ולא הציון הרשמי.</span></div>` : ""}
      ${open.length ? `<details class="fold" ${foldAttr("open-items")}><summary>${icon("question")} פתוח לבירור (${open.length})</summary>${open.map((o) => `<label class="row"><input type="checkbox" data-done="open|${esc(o.id)}"> ${chip(o.courseId)} ${esc(o.text)}${answerOf(o) ? ` <span class="muted small">· ${esc(answerOf(o))}</span>` : ""}</label>`).join("")}</details>` : ""}
      <div class="row small" style="margin-top:14px"><button class="link" data-tab="reqs">טבלת הדרישות המלאה</button></div></div>`;
  }

  function taskRow(t) {
    const days = t.date ? L.daysUntil(t.date, now) : null;
    const done = t.status === "done";
    const count = !t.date ? "" : days < 0 ? `<b>${-days}</b><span>${days === -1 ? "יום איחור" : "ימים איחור"}</span>`
      : days === 0 ? `<b class="word">היום</b>` : days === 1 ? `<b class="word">מחר</b>` : `<span>בעוד</span><b>${days}</b><span>ימים</span>`;
    const weight = Number(t.weight) > 0 ? `${t.weight}%` : t.custom ? "" : "חסר משקל";
    const course = byId[t.courseId] ? byId[t.courseId].short : "";
    const meta = [course, t.date ? L.fmt(t.date) + (t.time ? " " + t.time : "") : "", weight].filter(Boolean).map(esc).join(" · ");
    const pr = state.progress[t.id] || {};
    const total = (pr.spent || 0) + (pr.remaining || 0);
    const status = done ? "" : t.status === "work"
      ? `<span class="st work">בעבודה · נשארו ${pr.remaining} מתוך ${total} שעות</span><div class="prog"><div style="width:${Math.round(((total - pr.remaining) / total) * 100)}%"></div></div>`
      : `<span class="st">לא התחלתי</span>`;
    const p = state.planned[t.id];
    const planned = !done && p && p.date >= todayIso ? `<div class="when">מתוכנן ל${L.fmtLong(p.date)}, ${p.start}</div>` : "";
    const del = t.custom ? `<button class="link small" data-deltask="${esc(t.id)}">מחיקה</button>` : "";
    return `<div class="asg ${done ? "done" : t.group}" style="--c:${ccolor(t.courseId)}">
      ${count ? `<div class="count">${count}</div>` : ""}
      <div class="txt"><div class="name">${esc(t.title)}</div><div class="meta"><i></i>${meta} ${del}</div>${status}${planned}</div>
      <label class="check"><input type="checkbox" data-done="${esc(t.id)}" ${done ? "checked" : ""} aria-label="הגשתי את ${esc(t.title)}"><span>הגשתי</span></label></div>`;
  }

  // כרטיס לכל פרויקט, בתחתית "מטלות". מוצג רק כשבקובץ הסמסטר יש הגשות עם שדה project
  function projectCards() {
    return L.projects(deadlineItems(), state, todayIso).map((p) => {
      const step = (x) => `<li class="${x.status}"><span class="node">${x.done ? "✓" : x.status === "work" ? "◐" : ""}</span><div class="txt"><b>${esc(x.title)}</b>
        <div class="meta">${x.done ? "הוגשה" : x.status === "work" ? "בעבודה" : "לא התחלתי"}${x.days !== null && !x.done ? " · " + daysText(x.days) : ""}${x.weight ? " · " + x.weight + "%" : ""}</div>
        <div class="prog"><div style="width:${x.pct}%"></div></div></div>
        <div class="grade">${x.grade !== null ? `<b>${x.grade}</b>ציון` : `<b>${x.pct}%</b>בוצע`}</div></li>`;
      return `<div class="card project"><div class="phead">
        ${p.pct !== null ? `<div class="ring" style="--p:${p.pct}" role="img" aria-label="${p.pct} אחוז מהפרויקט הושלמו"><b>${p.pct}%</b></div>` : ""}
        <div><div class="name">${esc(p.name)}</div><div class="meta">${esc((byId[p.courseId] || {}).short || "")}${p.weight ? " · " + p.weight + "% מציון הקורס" : ""}</div>
        ${p.grade !== null ? `<div class="meta">ציון עד עכשיו: <strong>${p.grade}</strong> (על ${p.gradedWeight}% מהקורס)</div>` : ""}</div></div>
        <ol class="pj-steps">${p.parts.map(step).join("")}</ol></div>`;
    }).join("");
  }

  const TASK_SHOWN = 5;
  let taskCourse = "", taskMore = {};
  function viewTasks() {
    const all = L.assignments(deadlineItems(), state.tasks, state, todayIso).filter((t) => !taskCourse || t.courseId === taskCourse);
    const open = all.filter((t) => t.status !== "done");
    const of = (g) => open.filter((t) => t.group === g);
    const done = all.filter((t) => t.status === "done");
    // קבוצה פתוחה: חמש הראשונות ו"הצג עוד" (בלחיצה). "בעוד זמן" מקופלת, והמספר בכותרת
    const section = (g, title, note) => {
      const list = of(g);
      if (!list.length) return "";
      const shown = taskMore[g] ? list : list.slice(0, TASK_SHOWN);
      return `<section class="asg-group ${g}"><h3>${title} <small>${note}</small></h3>${shown.map(taskRow).join("")}${list.length > shown.length ? `<button class="btn ghost asg-more" data-taskmore="${g}">הצג עוד ${list.length - shown.length}</button>` : ""}</section>`;
    };
    const later = of("later");
    const laterBox = later.length ? `<details class="fold" ${foldAttr("tasks-later")}><summary>בעוד זמן (${later.length})</summary>${(taskMore.later ? later : later.slice(0, TASK_SHOWN)).map(taskRow).join("")}${later.length > TASK_SHOWN && !taskMore.later ? `<button class="btn ghost asg-more" data-taskmore="later">הצג עוד ${later.length - TASK_SHOWN}</button>` : ""}</details>` : "";
    const chip = (id, label) => `<button class="asg-chip ${taskCourse === id ? "on" : ""}" data-taskcourse="${esc(id)}" aria-pressed="${taskCourse === id}">${esc(label)}</button>`;
    const undated = of("undated"), other = taskCourse ? [] : data.undated || [];
    const imported = (state.moodle || {}).subsAt;
    return `
      <div class="asg-chips">${chip("", "הכול")}${courses.map((c) => chip(c.id, c.short)).join("")}</div>
      <p class="asg-week"><span><b class="soon">${of("urgent").length}</b> להגשה בשבוע הקרוב</span><span><b class="late">${of("late").length}</b> באיחור</span></p>
      ${open.length ? "" : `<div class="empty">אין מטלות פתוחות</div>`}
      ${section("late", "באיחור", "להגיש או לבקש הארכה")}
      ${section("urgent", "השבוע", "עד שבוע מהיום")}
      ${section("next", "שבוע הבא", "8 עד 14 ימים")}
      ${laterBox}
      ${undated.length + other.length ? `<details class="fold" ${foldAttr("tasks-undated")}><summary>בלי תאריך (${undated.length + other.length})</summary>${undated.map(taskRow).join("")}${other.length ? `<ul>${other.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : ""}</details>` : ""}
      <details class="fold" ${foldAttr("tasks-add")}><summary>${icon("plus")} משימה חדשה</summary>
        <form class="row" id="addTask">
          <input name="title" placeholder="מה לעשות" required style="flex:2;min-width:200px">
          <select name="courseId"><option value="">כללי</option>${courses.map((c) => `<option value="${c.id}">${esc(c.short)}</option>`).join("")}</select>
          <input type="date" name="date">
          <input type="time" name="time">
          <input type="number" name="weight" placeholder="משקל %" min="0" max="100">
          <input type="number" name="hours" placeholder="שעות" min="0" step="0.5">
          <button class="btn">הוספה</button>
        </form>
      </details>
      ${done.length ? `<details class="fold" ${foldAttr("tasks-done")}><summary>הוגשו (${done.length})</summary>${done.map(taskRow).join("")}</details>` : ""}
      ${projectCards()}
      <p class="small muted">${imported ? "הגשות מ-Moodle: עודכן " + L.fmt(imported) : "עוד לא יובאו הגשות מ-Moodle"}</p>`;
  }

  // ---------- הצעות שיבוץ: האפליקציה מציעה, את מאשרת במסך של Google ----------
  const studyTitle = (it) => (byId[it.courseId] ? byId[it.courseId].short + " – " : "") + (it.kind === "exam" ? "לימוד" : it.title);
  function weekSuggestions(items, everything, repeat) {
    for (const [id, p] of Object.entries(state.planned)) if (p.date < todayIso) delete state.planned[id];
    const plan = L.buildPlan(items, now, { capacity: 0, paceMult: L.paceMultipliers(state.effortLog) });
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    const list = [...plan.today, ...plan.week, ...plan.later.filter((x) => everything || x.slack <= 10)].filter((x) => x.kind !== "review");
    return L.suggestWeek(list, {
      now, dayEnd: dayEndOf(), perDay: Number(state.dailyHours) || 4, planned: state.planned, repeat,
      sessionsOn: (d) => sessionsFor(d),
      busyOn: (d) => [...(cal && cal.status === "ok" ? remote.busy.filter((r) => r.date === d).map(L.busyFromRow) : []), ...makeupsOn(d)],
    });
  }
  const planButton = (it, date, label) => `<a class="btn sm" data-planlink="${esc(it.id)}" data-date="${date}" data-start="${it.start}" data-end="${it.end}" href="${esc(L.gcalLink(date, it.start, it.end, studyTitle(it)))}" target="_blank" rel="noopener">${label}</a>`;

  // ---------- יומן (FullCalendar): שיעורים וזמן תפוס, ובתוכם ההצעות ----------
  let calendar = null, calView = null, calDate = null, calData = null;
  const moved = {}; // הצעה שגררת לשעה אחרת, עד שתשבצי או תרענני
  const hhmmOf = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  const dayOf = (d) => L.iso(d);
  const ideasOn = (date) => calData.week.flatMap((day) => day.items.map((it) => ({ ...it, date: day.date, ...(moved[it.id] || {}) }))).filter((it) => it.date === date && !state.planned[it.id]);
  const approvedOn = (date) => Object.entries(state.planned).filter(([id, p]) => p.date === date && !planItemDone(id)).map(([id, p]) => ({ id, title: (calData.byItem[id] || {}).title || "משימה", ...p }));

  function suggestionsCard() {
    const items = planItems();
    calData = { byItem: Object.fromEntries(items.map((i) => [i.id, i])), week: weekSuggestions(items) };
    return `<div class="card week-plan"><h3>${icon("calendar")} היומן, עם ההצעות</h3>
      <details class="fold small"><summary>איך לקרוא את היומן</summary><p class="muted">המסגרות המקווקוות הן הצעות. אפשר לגרור אותן לשעה אחרת. "לשבץ" פותח אירוע מוכן ביומן Google, ושמירה שם היא האישור.</p></details>
      <div id="cal"></div>
      <div id="calSide"></div>
    </div>`;
  }

  function calendarEvents(range) {
    const out = [];
    const add = (date, x, title, color, kind, extra) => out.push({ title, start: `${date}T${x.start}:00`, end: `${date}T${x.end}:00`, color, classNames: [kind], ...extra });
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    for (let d = new Date(range.start); d < range.end; d = L.addDays(d, 1)) {
      const date = dayOf(d);
      const sessions = sessionsFor(date).filter((x) => !x.cancelled);
      sessions.forEach((x) => add(date, x, `${x.course.short} · ${L.SESSION_LABEL[x.session.type]}`, x.course.color, "class", { extendedProps: { movable: !!(x.session.recorded || x.session.online) } }));
      const busy = cal && cal.status === "ok" ? remote.busy.filter((r) => r.date === date).map(L.busyFromRow) : [];
      // אירוע ביומן שהוא בעצם השיעור עצמו לא מוצג פעמיים
      L.shownTitled(busy.filter((x) => x.title && byId[x.courseId]), sessions).forEach((x) => add(date, x, x.title, ccolor(x.courseId), "class"));
      L.shownBusy(busy.filter((x) => !(x.title && byId[x.courseId])), sessions)
        .forEach((x) => add(date, x, x.study ? "לימוד ביומן" : "תפוס", "#8a8794", x.study ? "study" : "busy"));
      approvedOn(date).forEach((p) => add(date, p, (inCalendar(p) ? "✓ " : canCheck() ? "ממתין: " : "") + p.title, "#e0457b", "approved"));
      makeupsOn(date).forEach((m) => add(date, m, m.title, ccolor(m.courseId), "class"));
      ideasOn(date).forEach((it) => add(date, it, `הצעה: ${studyTitle(it)}`, ccolor(it.courseId), "idea", { editable: true, extendedProps: { item: it.id } }));
    }
    return out;
  }

  // אותן הצעות גם כרשימה עם כפתורים: נוח יותר מלחיצה בתוך היומן, ועובד גם בלי הרכיב
  function calendarSide(start, end) {
    const box = document.getElementById("calSide");
    if (!box) return;
    const rows = [];
    for (let d = new Date(start); d < end; d = L.addDays(d, 1)) {
      const date = dayOf(d), day = L.fmtLong(date).replace("יום ", "");
      makeupsOn(date).forEach((m) => rows.push(`<div class="row slot"><span class="muted small">${day} <bdi dir="ltr">${esc(m.start)}–${esc(m.end)}</bdi></span><span>${esc(m.title)}</span><span class="spacer"></span><button class="link small" data-mkdel="${esc(m.id)}">ביטול</button></div>`));
      approvedOn(date).forEach((p) => rows.push(`<div class="row slot"><span class="muted small">${day} <bdi dir="ltr">${p.start}–${p.end}</bdi></span><span>${inCalendar(p) ? "✓ " : canCheck() ? "ממתין לשמירה ביומן: " : ""}${esc(p.title)}</span><span class="spacer"></span><button class="link small" data-unplan="${esc(p.id)}">ביטול</button></div>`));
      ideasOn(date).forEach((it) => rows.push(`<div class="row slot"><span class="muted small">${day} <bdi dir="ltr">${it.start}–${it.end}</bdi></span>${chip(it.courseId)}<span>${esc(it.title)}</span><span class="spacer"></span>${planButton(it, date, "לשבץ")}</div>`));
    }
    box.innerHTML = rows.join("") || `<p class="small muted">אין הצעות בתצוגה הזאת.</p>`;
  }

  function mountCalendar() {
    if (calendar) { calendar.destroy(); calendar = null; }
    const el = document.getElementById("cal");
    if (!el) return;
    const narrow = window.innerWidth < 700;
    if (!window.FullCalendar) return calendarSide(now, L.addDays(now, 7));
    calendar = new FullCalendar.Calendar(el, {
      locale: "he", initialView: calView || (narrow ? "timeGridDay" : "timeGridWeek"), initialDate: calDate || todayIso, now: now,
      headerToolbar: { start: "prev,next today", center: "title", end: "timeGridDay,timeGridWeek,listWeek" },
      buttonText: { list: "רשימה" }, height: "auto", allDaySlot: false, hiddenDays: [6], nowIndicator: true,
      slotMinTime: "08:00:00", slotMaxTime: "21:00:00", slotEventOverlap: false, eventDurationEditable: true, longPressDelay: 300,
      titleFormat: { day: "numeric", month: "numeric" }, dayHeaderFormat: { weekday: "narrow", day: "numeric" },
      events: (range, done) => done(calendarEvents(range)),
      datesSet: (info) => { calView = info.view.type; calDate = dayOf(info.view.currentStart); calendarSide(info.view.currentStart, info.view.currentEnd); },
      eventDidMount: (info) => { info.el.style.setProperty("--c", info.event.backgroundColor); if (L.isLight(info.event.backgroundColor)) { info.el.style.setProperty("--on", "#17151f"); info.el.style.setProperty("--k", "100%"); } },
      // אי אפשר לגרור הצעה על שיעור בקמפוס, על זמן תפוס או לעבר. הרצאה מוקלטת או בזום אפשר להזיז
      eventOverlap: (still) => !!still.extendedProps.movable, eventAllow: (span) => span.start >= now,
      eventDrop: moveIdea, eventResize: moveIdea,
    });
    calendar.render();
  }

  function moveIdea(info) {
    const { start, end } = info.event;
    moved[info.event.extendedProps.item] = { date: dayOf(start), start: hhmmOf(start), end: hhmmOf(end) };
    calendarSide(calendar.view.currentStart, calendar.view.currentEnd);
    // גם כרטיס ההגשות מציג את השעה, אז הוא מתעדכן יחד עם היומן
    const card = document.querySelector(".next-subs");
    if (card) card.outerHTML = nextSubmissionsCard();
  }


  // ---------- משימה חדשה: התראה והצעת שיבוץ, מכל מקור (ידני, מודל, מייל, קובץ) ----------
  const incomingItems = () => {
    const mine = new Set([...deadlineItems(), ...state.tasks].map((x) => x.id));
    return planItems().filter((x) => x.kind !== "review" && mine.has(x.id));
  };

  function freshItems() {
    // לפני שההתחברות לענן הסתיימה לא קובעים מה "כבר מוכר", כדי לא להציף בהתראות על כל מה שיש
    if (!DEMO && cfg.supabaseUrl && !cloud.user) return [];
    if (!DEMO && source === "sample") return [];
    const items = incomingItems();
    if (!state.known) { state.known = items.map((x) => x.id); save(); return []; }
    const known = new Set(state.known);
    return items.filter((x) => !known.has(x.id) && !state.planned[x.id]);
  }
  const markKnown = (id) => { if (state.known && !state.known.includes(id)) state.known = [...state.known, id].slice(-600); };

  const slotPick = {}; // "זמן אחר": חלון ביום אחר. אין כפתור דחייה: המשימה נשארת עד שמשבצים או מסמנים שאינה רלוונטית
  function newTaskRow(item) {
    const days = weekSuggestions([item], true, true).filter((d) => d.items.length);
    const day = days[(slotPick[item.id] || 0) % (days.length || 1)];
    const slot = day && day.items[0];
    return `<div class="new-task">
      <p>${chip(item.courseId)} <b>משימה חדשה: ${esc(item.title)}</b>${item.due ? ` <span class="muted small">· עד ${L.fmtLong(item.due)}</span>` : ""}</p>
      <p class="small">${slot ? `מוצע: ${L.fmtLong(day.date)} <bdi dir="ltr">${slot.start}–${slot.end}</bdi>` : `<span class="muted">לא נמצא חלון פנוי השבוע.</span>`}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">${slot ? planButton(slot, day.date, "לשבץ") : ""}
        ${days.length > 1 ? `<button class="btn sm ghost" data-otherslot="${esc(item.id)}">זמן אחר</button>` : ""}
        <button class="link small" data-known="${esc(item.id)}">לא רלוונטי</button></div></div>`;
  }


  // התראה של המכשיר, פעם אחת לכל משימה. עובדת כשהאפליקציה פתוחה או ברקע
  async function notifyNew(fresh) {
    if (DEMO || !fresh.length || !("Notification" in window) || Notification.permission !== "granted" || !navigator.serviceWorker) return;
    const key = "studentCopilot.notified", sent = JSON.parse(localStorage.getItem(key) || "[]");
    const next = fresh.filter((x) => !sent.includes(x.id));
    if (!next.length) return;
    localStorage.setItem(key, JSON.stringify([...sent, ...next.map((x) => x.id)].slice(-300)));
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification(next.length > 1 ? `${next.length} משימות חדשות` : "משימה חדשה", { body: next[0].title + " · יש הצעה לשיבוץ", tag: "new-task", dir: "rtl", lang: "he", icon: "icons/icon-192.png" });
  }

  document.addEventListener("click", (e) => {
    const sm = e.target.closest("[data-seenmsg]");
    if (sm) {
      const m = remote.inbox.find((x) => String(x.id) === sm.dataset.seenmsg);
      if (m) { m.read = true; if (cloud.client) cloud.client.from("inbox").update({ read: true }).eq("id", m.id).then(() => {}); }
      return render();
    }
    const k = e.target.closest("[data-known]");
    if (k) { markKnown(k.dataset.known); save(); return render(); }
    const o = e.target.closest("[data-otherslot]");
    if (o) { slotPick[o.dataset.otherslot] = (slotPick[o.dataset.otherslot] || 0) + 1; return render(); }
    if (e.target.closest("[data-notify]")) Notification.requestPermission().then(() => render());
  });

  // היומן של Google הוא הלו״ז. כאן: הצעות שיבוץ, פתיחה שלו, מצב הסנכרון והמועדים הקרובים.
  // שלוש ההגשות הקרובות: כבר ביומן, או כפתור שיבוץ עם ההצעה הראשונה
  function nextSubmissionsCard() {
    const next = deadlineItems().filter((d) => d.kind === "submission" && !d.moedB && !state.done[d.id] && L.daysUntil(d.date, now) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
    if (!next.length) return "";
    // אותה שעה שמוצעת ביומן שמעל. מה שלא מופיע שם מחושב יחד עם כל השאר, כדי ששתי הגשות לא יקבלו את אותה שעה
    const shown = calData ? calData.week.map((x) => ({ date: x.date, items: ideasOn(x.date) })) : [];
    const wider = weekSuggestions(planItems(), true);
    const row = (d) => {
      const planned = state.planned[d.id];
      const day = !planned && [...shown, ...wider].map((x) => ({ date: x.date, items: x.items.filter((i) => i.id === d.id) })).find((x) => x.items.length);
      const action = planned ? `<span class="small">${scheduledText(planned)}</span> <button class="link small" data-unplan="${esc(d.id)}">לבטל</button>`
        : day ? planButton(day.items[0], day.date, `לשבץ · ${L.fmt(day.date)} ${day.items[0].start}`)
        : `<span class="small muted">לא נמצא זמן פנוי לפני המועד</span>`;
      return `<li class="row next-sub">${chip(d.courseId)}<div><b>${esc(d.title)}</b><div class="small muted">${L.fmt(d.date)} · ${daysText(L.daysUntil(d.date, now))}</div></div><span class="spacer"></span>${action}</li>`;
    };
    return `<details class="card fold next-subs" style="margin-top:16px"><summary>${icon("pin")} ההגשות הבאות <span class="muted small">(${next.length})</span></summary><ul class="clean">${next.map(row).join("")}</ul></details>`;
  }

  // שאלה ותשובה מתוך הנתונים (L.lookup). השיחה נשמרת רק עד לרענון הדף
  const chatLog = [];
  const CHAT_CHIPS = ["מה יש לי היום?", "מה ההגשות הקרובות?", "מתי המבחן הקרוב?", "מה יש לי להשלים?"];
  function askChat(text) {
    const q = String(text || "").trim();
    if (!q) return;
    chatLog.push({ q, a: L.lookup(q, { now, semester: data.semester, courses, deadlines: deadlineItems(), done: state.done, planned: state.planned, seen: state.seen, grades: state.grades, moodle: state.moodle.grades, target: state.target, assume: state.assume, makeups: state.makeups }) });
    if (chatLog.length > 20) chatLog.shift();
  }
  const chatDot = (id) => (id ? `<i class="chat-dot" style="--c:${ccolor(id)}"></i>` : "");
  function chatAnswer(a) {
    const link = a.courseId ? `<button class="link small" data-course="${esc(a.courseId)}">לדף הקורס ←</button>` : "";
    if (a.big) return `<div class="chat-a"><div class="small muted">${chatDot(a.courseId)}${esc(a.head)}</div><div class="chat-big">${esc(a.big)}</div><div class="small muted">${esc(a.foot)}</div>${link}</div>`;
    const rows = a.rows && a.rows.length
      ? a.rows.map((r) => `<div class="chat-row"><div>${chatDot(r.courseId)}${esc(r.text)}${r.sub ? `<div class="small muted">${esc(r.sub)}</div>` : ""}</div><bdi dir="ltr">${esc(r.side)}</bdi></div>`).join("")
      : a.lines.map((x) => `<div class="chat-row">${esc(x)}</div>`).join("");
    return `<div class="chat-a"><div class="small muted">${esc(a.title)}</div>${rows}${link}</div>`;
  }
  function viewChat() {
    return `<div class="chat">
      <div class="chat-log" aria-live="polite">${chatLog.length ? chatLog.map((m) => `<div class="chat-q">${esc(m.q)}</div>${chatAnswer(m.a)}`).join("")
        : `<p class="small muted chat-hello">שאלי על מועדים, מפגשים, ציונים או מה להשלים. התשובות מהנתונים שבאפליקציה בלבד, ושום דבר לא נשלח החוצה.</p>`}</div>
      <div class="chat-bar">
        <div class="chat-chips">${CHAT_CHIPS.map((x) => `<button data-ask="${esc(x)}">${esc(x)}</button>`).join("")}</div>
        <form id="askForm" class="chat-form"><input name="q" autocomplete="off" placeholder="לשאול משהו…" aria-label="שאלה"><button aria-label="שליחה">↑</button></form>
      </div>
    </div>`;
  }

  function viewSchedule() {
    const cal = L.syncHealth(remote.sync, now).items.find((i) => i.source === "5-calendar-sync");
    const state_ = !cal ? "" : cal.status === "ok" ? "היומן מסתנכרן. שעות תפוסות נלקחות בחשבון בתוכנית היומית." : "סנכרון היומן לא עדכני. התוכנית היומית לא מתחשבת בו כרגע.";
    return `
      ${suggestionsCard()}
      ${nextSubmissionsCard()}
      <details class="card fold" style="margin-top:16px">
        <summary>${icon("calendar")} היומן שלך (Google)</summary>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <a class="btn" href="https://calendar.google.com/calendar/r/week" target="_blank" rel="noopener">פתיחת השבוע ביומן Google</a>
          <a class="btn ghost" href="https://calendar.google.com/calendar/r/day" target="_blank" rel="noopener">היום</a>
          <button class="btn ghost" data-action="ics">הוספת ההגשות והמבחנים ליומן (.ics)</button>
        </div>
        ${state_ ? `<p class="small muted">${state_}</p>` : ""}
      </details>
      `;
  }

  function viewPace() {
    const cards = courses.map((c) => {
      const p = L.paceStatus(c, data.semester, now, state.seen);
      const seenCount = p.items.filter((i) => i.seen).length;
      const pct = p.items.length ? Math.round((seenCount / p.items.length) * 100) : 0;
      const lines = Object.entries(p.pace).map(([type, r]) => `
        <div class="small">${L.SESSION_LABEL[type]}: <b>${r.held.length}</b> התקיימו
        ${r.next ? ` · הבא: #${r.next.n} ב-${L.fmtLong(r.next.date)} ${r.next.start}` : " · הסתיים"}</div>`).join("");
      return `<div class="card course-bar" style="--c:${c.color}">
        <h3><button class="link title" data-course="${c.id}">${esc(c.name)}</button> <span class="spacer"></span>${p.behind ? `<span class="badge ${p.items.some((i) => i.urgent) ? "now" : "soon"}">מאחור ב-${p.behind}</span>` : p.items.length ? `<span class="badge ok">בקצב</span>` : ""}</h3>
        ${lines}
        <div class="progress"><span style="width:${pct}%"></span></div>
        <div class="seen-list">${p.items.map((i) => `
          <label class="seen-item ${i.seen ? "seen" : i.urgent ? "urgent" : ""}" title="${L.fmtLong(i.date)}${i.extra ? " · השלמה" : ""}">
            <input type="checkbox" data-seen="${esc(i.key)}" ${i.seen ? "checked" : ""}> ${i.label} <span class="muted">${L.fmt(i.date)}</span></label>`).join("") || `<span class="empty">עוד לא התקיימו מפגשים</span>`}</div>
      </div>`;
    }).join("");
    return `<div class="card span" style="margin-bottom:16px">
        <b>איך זה עובד:</b> המפגשים נספרים אוטומטית מהלו״ז הקבוע בקובץ הנתונים, בלי מפגשים שבוטלו ועם השלמות.
        מסמנים מה כבר ראית. <span class="chip" style="--c:var(--now)">אדום</span> = עבר יותר משבוע, או הרצאה שלא ראית לפני תרגול שמתקרב – זה עולה אוטומטית ל"משימות".
        <div class="muted small">ביטול או השלמה חדשים? מעדכנים ב-<code>data/my-semester.js</code> (שדות cancelled / extra), או מבקשים מ-Claude לפי prompts/weekly-pace.md.</div>
      </div><div class="grid wide">${cards}</div>`;
  }

  function viewGrades() {
    const avgFinal = L.averages(courses, state.grades, previous, false);
    const avgProj = L.averages(courses, state.grades, previous, true);
    const cards = courses.map((c) => {
      const g = state.grades[c.id] || {};
      const r = L.courseGrade(c, g);
      const need = L.neededExam(c, g, Number(state.target), Number(state.assume));
      const inputs = c.components.length
        ? `<table><tr><th>רכיב</th><th>משקל</th><th>ציון</th></tr>${c.components.map((k) => `
            <tr><td>${esc(k.name)}${k.min ? ` <span class="muted small">(מינ׳ ${k.min})</span>` : ""}</td><td>${Number(k.weight) > 0 ? k.weight + "%" : "?"}</td>
            <td><input type="number" min="0" max="100" step="0.5" data-grade="${c.id}|${k.key}" value="${esc(g.components && g.components[k.key] != null ? g.components[k.key] : "")}"></td></tr>`).join("")}
            <tr><td>בונוס / קנס (נק׳)</td><td></td><td><input type="number" step="0.5" data-grade="${c.id}|_bonus" value="${esc(g.bonus != null ? g.bonus : "")}"></td></tr></table>`
        : `<div class="row">ציון סופי: <input type="number" min="0" max="100" data-grade="${c.id}|_final" value="${esc(g.final != null ? g.final : "")}"></div>`;
      return `<div class="card course-bar" style="--c:${c.color}">
        <h3><button class="link title" data-course="${c.id}">${esc(c.name)}</button> <span class="spacer"></span><span class="muted small">${c.credits} נק״ז</span></h3>
        ${inputs}
        <div class="row" style="margin-top:10px">
          <div><div class="grade-big">${r1(r.grade !== null ? r.grade : r.projected)}</div>
          <div class="muted small">${r.complete ? "ציון סופי" : r.projected !== null ? `צפי לפי ${r.wEntered}% שהוזנו` : "עוד לא הוזנו ציונים"}</div></div>
          <span class="spacer"></span>
          ${need ? `<div class="small" style="max-width:220px">ל-${state.target} בקורס צריך <b>${need.possible ? r1(need.needed) : "יותר מ-100"}</b> במבחן${need.assumed.length ? ` <span class="muted">(בהנחת ${state.assume} ב: ${esc(need.assumed.join(", "))})</span>` : ""}</div>` : ""}
        </div>
        ${r.failed.length ? `<div class="warn small">${icon("alert")} ${esc(r.failed.join(" · "))}</div>` : ""}
      </div>`;
    }).join("");
    return `
      <div class="kpis">
        <div class="kpi"><div class="v">${r1(avgFinal.semester)}</div><div class="l">ממוצע סמסטר – ציונים סופיים (${avgFinal.semesterCredits} נק״ז)</div></div>
        <div class="kpi"><div class="v">${r1(avgProj.semester)}</div><div class="l">ממוצע סמסטר – צפי</div></div>
        <div class="kpi"><div class="v">${r1(avgProj.cumulative)}</div><div class="l">ממוצע מצטבר – צפי</div></div>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="row">
        <b>ממוצע קודם:</b> <input type="number" step="0.01" data-prev="average" value="${esc(previous.average != null ? previous.average : "")}" placeholder="ממוצע">
        על <input type="number" step="0.5" data-prev="credits" value="${esc(previous.credits != null ? previous.credits : "")}" placeholder="נק״ז"> נק״ז
        <span class="spacer"></span>
        יעד לכל קורס: <input type="number" data-setting="target" value="${esc(state.target)}">
        הנחה לרכיבים שלא הוזנו: <input type="number" data-setting="assume" value="${esc(state.assume)}">
      </div><div class="muted small">כלל ה-56: מבחן מתחת ל-56 – ציון הקורס הוא ציון המבחן. המחשבון מציג גם כמה צריך במבחן כדי להגיע ליעד.</div></div>
      <div class="grid">${cards}</div>`;
  }

  function viewReqs() {
    const total = courses.reduce((s, c) => s + c.credits, 0);
    return `
      <div class="card" style="margin-bottom:16px">
        <h3>${icon("book")} ${esc(data.semester.name)} · ${courses.length} קורסים · ${total} נק״ז</h3>
        <table><tr><th>קורס</th><th>נק״ז</th><th>מרכיבי הציון</th><th>תנאים</th></tr>
        ${courses.map((c) => `<tr><td><span class="dot" style="--c:${c.color}"></span> <b>${esc(c.name)}</b><div class="muted small">${esc(c.code)}</div></td>
          <td>${c.credits}</td>
          <td>${c.components.map((k) => `${esc(k.name)} ${Number(k.weight) > 0 ? k.weight + "%" : "(משקל לא ידוע)"}`).join("<br>") || "לא ידוע"}</td>
          <td class="small">${(c.conditions || []).map(esc).join("<br>")}</td></tr>`).join("")}
        </table>
      </div>
      <div class="grid wide">${courses.map((c) => `
        <div class="card course-bar" style="--c:${c.color}">
          <h3><button class="link title" data-course="${c.id}">${esc(c.name)}</button></h3>
          ${(c.staff || []).length ? `<div class="small">${icon("users")} ${c.staff.map(esc).join(" · ")}</div>` : ""}
          <div class="small">${icon("clock")} ${(c.sessions || []).map((s) => `${L.SESSION_LABEL[s.type]} ${L.DAY_NAMES[s.day]} ${range(s.start, s.end)} (${esc(s.location || "")})`).join(" · ")}</div>
          ${(c.notes || []).length ? `<ul class="small">${c.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
          ${(c.links || []).length ? `<div class="row small">${icon("link")} ${c.links.map((l) => `<a href="${esc(L.safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.title)}</a>`).join(" · ")}</div>` : ""}
        </div>`).join("")}</div>`;
  }

  function viewSummaries() {
    const c = byId[summaryCourse] || courses[0];
    const mine = state.notes[c.id] || [];
    const entries = [...(c.summaries || []).map((s) => ({ ...s, fromData: true })), ...mine];
    return `
      <div class="tabs-inline">${courses.map((x) => `<button data-sumcourse="${x.id}" class="${x.id === c.id ? "active" : ""}" style="--c:${x.color}">${esc(x.short)}</button>`).join("")}</div>
      <div class="grid wide">
        <div class="card span course-bar" style="--c:${c.color}">
          <div class="row"><h3>${icon("book")} הסיכום המצטבר – ${esc(c.name)}</h3><span class="spacer"></span>
            <button class="btn ghost" data-action="md">הורדה כ-Markdown</button>
            <button class="btn ghost" data-action="print">הדפסה / PDF</button></div>
          ${entries.length ? entries.map((s, i) => `
            <div class="summary-entry" style="--c:${c.color}">
              <div class="row"><b>${esc(s.session || "")}${s.title ? " – " + esc(s.title) : ""}</b>
                <span class="muted small">${s.date ? L.fmt(s.date) : ""}</span><span class="spacer"></span>
                ${s.link && L.safeUrl(s.link) ? `<a class="small" href="${esc(L.safeUrl(s.link))}" target="_blank" rel="noopener">לסיכום המלא</a>` : ""}
                ${s.fromData ? "" : `<button class="link small" data-delnote="${i - (c.summaries || []).length}">מחיקה</button>`}</div>
              <ul>${(s.points || []).map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
            </div>`).join("") : `<div class="empty">עוד אין סיכומים בקורס הזה.</div>`}
        </div>
        <div class="card span">
          <h3>${icon("plus")} להוסיף סיכום של מפגש</h3>
          <form id="addNote" class="stack">
            <div class="row"><input name="session" placeholder="למשל: הרצאה 4" required>
              <input name="title" placeholder="נושא" style="flex:1"><input type="date" name="date" value="${todayIso}"></div>
            <textarea name="points" placeholder="נקודה בכל שורה: מה חובה לדעת, נוסחה, מלכודת נפוצה..."></textarea>
            <input name="link" placeholder="קישור לסיכום מלא (לא חובה)" style="width:100%">
            <button class="btn">שמירה</button>
          </form>
        </div>
      </div>`;
  }

  // מאיזה קורס משימה מהתוכנית היומית (לפי המזהה שלה)
  function courseOfPlanId(id) {
    const p = id.split("|");
    if (p[0] === "pace" || p[0] === "rev") return p[1];
    if (p[0] === "dl") return p[2];
    const t = state.tasks.find((x) => x.id === id);
    return t ? t.courseId : null;
  }
  // שורת סטטוס קצרה לקורס. בלי מספיק היסטוריה לא מוצג כלום.
  function learnLine(c) {
    const ls = L.learningStatus(c, { log: state.log, isDone: planItemDone, courseOf: courseOfPlanId, now, days: 14, grades: state.grades[c.id] });
    const mult = L.paceMultipliers(state.effortLog)[c.id];
    const parts = [ls && ls.text, mult ? `הערכות הזמן מותאמות לקצב שלך (×${mult})` : ""].filter(Boolean);
    return parts.length ? `<div class="small muted" style="margin:8px 0">${icon("trend")} ${parts.map(esc).join(" · ")}</div>` : "";
  }

  // חברי הקבוצה: ברירת מחדל לקורס, ואפשר אחרת להגשה מסוימת. נשמר רק במצב האישי שלך
  function groupBox(c, dls) {
    const input = (key, label, hint) => `<label class="group-row"><span class="small">${label}</span><input type="text" data-group="${esc(key)}" value="${esc(state.groups[key] || "")}" placeholder="${esc(hint)}"></label>`;
    const def = state.groups["course|" + c.id] || "";
    const subs = dls.filter((d) => d.kind === "submission" && L.daysUntil(d.date, now) >= 0);
    return `<details class="fold" ${foldAttr("group|" + c.id)}><summary>${icon("users")} הקבוצה שלי${def ? `: ${esc(def)}` : ""}</summary>
      ${input("course|" + c.id, "בקורס", "שמות, מופרדים בפסיק")}
      ${subs.map((d) => input(d.id, `${esc(d.title)} · ${L.fmt(d.date)}`, def || "כמו בקורס")).join("")}</details>`;
  }
  const groupOf = (d) => (d.kind === "submission" ? state.groups[d.id] || state.groups["course|" + d.courseId] || "" : "");

  // ---------- דף קורס: דשבורד ----------
  let courseTab = "subs", slotsFor = null, examGuess = null;
  // קטע שפתחת נשאר פתוח גם אחרי שמירה, שבונה את המסך מחדש
  const openFolds = new Set();
  const foldAttr = (key) => `data-fold="${esc(key)}"${openFolds.has(key) ? " open" : ""}`;
  document.addEventListener("toggle", (e) => {
    const key = e.target.dataset && e.target.dataset.fold;
    if (key) openFolds[e.target.open ? "add" : "delete"](key);
  }, true);

  const ring = (pct, text, label, tab) => `<${tab ? `button data-ctab="${tab}"` : "div"} class="ring-box"><span class="ring" style="--p:${pct}"><b>${text}</b></span>${label}</${tab ? "button" : "div"}>`;

  // הציון בקורס אם במבחן יתקבל x. רכיבים שעוד לא הוזנו נלקחים לפי ההנחה מההגדרות
  function whatIfGrade(c, x) {
    const g = state.grades[c.id] || {};
    const components = {};
    for (const k of c.components) {
      const v = g.components && g.components[k.key];
      components[k.key] = k.type === "exam" ? x : v === undefined || v === null || v === "" ? Number(state.assume) : v;
    }
    return L.courseGrade(c, { ...g, components }).grade;
  }

  function nextCard(dls) {
    const next = dls.filter((d) => !d.moedB && !state.done[d.id] && L.daysUntil(d.date, now) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!next) return `<div class="next-card"><div>אין כרגע מועדים פתוחים בקורס</div></div>`;
    const planned = state.planned[next.id];
    const item = !planned && planItems().find((i) => i.id === next.id);
    const slots = item ? weekSuggestions([item], true, true).filter((d) => d.items.length).slice(0, 3) : [];
    const open = slotsFor === next.id;
    return `<div class="next-card"><div><div class="small muted">הדבר הבא</div><b>${esc(next.title)}</b>
        <div class="small muted">${L.fmt(next.date)} · ${daysText(L.daysUntil(next.date, now))}${planned ? ` · ${scheduledText(planned)}` : ""}</div></div>
      ${planned ? `<button class="link small" data-unplan="${esc(next.id)}">לבטל שיבוץ</button>` : slots.length ? `<button class="btn" data-slots="${esc(next.id)}" aria-expanded="${open}">לשבץ</button>` : ""}</div>
      ${open && slots.length ? `<div class="slots">${slots.map((d) => planButton(d.items[0], d.date, `${L.fmtLong(d.date).replace("יום ", "")} · ${d.items[0].start}`)).join("")}</div>` : ""}`;
  }

  function subsPanel(c, dls) {
    const row = (d) => {
      const x = L.daysUntil(d.date, now), done = !!state.done[d.id];
      const weight = d.weight || (state.weights && state.weights[d.id] > 0) ? ` <span class="muted small">${d.weight || state.weights[d.id]}%</span>` : "";
      const got = (state.moodle || {}).items && state.moodle.items[L.itemGradeKey(c.id, d.gradeItem || d.title)];
      const grade = got !== undefined ? ` <b class="item-grade">ציון ${got}</b>` : "";
      return `<li class="dash-row ${done ? "done" : ""}">${d.kind === "exam" ? `<span class="mark">${icon("doc")}</span>` : `<input type="checkbox" class="round" data-done="${esc(d.id)}" ${done ? "checked" : ""} aria-label="הגשתי: ${esc(d.title)}">`}
        <div><span class="title">${esc(d.title)}</span>${weight}${grade}<div class="small muted">${L.fmt(d.date)}${d.otherDate ? ` · אצלך רשום ${L.fmt(d.otherDate)}, ב-Moodle ${d.otherDate > d.date ? "מוקדם" : "מאוחר"} יותר` : ""}${x >= 0 && !done ? " · " + daysText(x) : ""}${groupOf(d) ? ` · ${icon("users")} ${esc(groupOf(d))}` : ""}</div></div></li>`;
    };
    // פתוח לפני הוגש, ובכל קבוצה לפי תאריך. משקל חסר מושלם בקיפול אחד ולא בכל שורה
    const openOnes = dls.filter((d) => !state.done[d.id]), doneOnes = dls.filter((d) => state.done[d.id]);
    const missing = dls.filter((d) => !d.weight && d.kind !== "exam" && L.missingWeights({ deadlines: [d] }).length);
    const fill = missing.length ? `<details class="fold" ${foldAttr("weights-" + c.id)}><summary>להשלים משקלים (${missing.length})</summary>${missing.map((d) => `<label class="dash-row weight-fill"><span>${esc(d.title)}</span><span><input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-weight="${esc(d.id)}" value="${esc(state.weights[d.id] != null ? state.weights[d.id] : "")}" aria-label="משקל: ${esc(d.title)}">%</span></label>`).join("")}</details>` : "";
    return `<ul class="clean">${openOnes.map(row).join("") || `<li class="empty">${doneOnes.length ? "אין הגשות פתוחות" : "אין הגשות או מבחנים"}</li>`}</ul>${doneOnes.length ? `<details class="fold" ${foldAttr("subs-done-" + c.id)}><summary>הוגשו (${doneOnes.length})</summary><ul class="clean">${doneOnes.map(row).join("")}</ul></details>` : ""}${fill}`;
  }

  // רק ציונים שהיא קיבלה: ציוני פריטים ששמרה מ-Moodle, והציון הכללי של הקורס אם יובא
  function receivedGrades(c) {
    const m = state.moodle || {}, out = [];
    const pre = c.id + "|";
    for (const [k, v] of Object.entries(m.items || {})) if (k.startsWith(pre)) out.push({ name: k.slice(pre.length), grade: v });
    if (m.grades && m.grades[c.id] !== undefined) out.push({ name: "ציון כללי ב-Moodle" + (m.at ? " (עודכן " + L.fmt(m.at) + ")" : ""), grade: m.grades[c.id] });
    return out;
  }

  function gradesPanel(c, s) {
    const g = state.grades[c.id] || {};
    const comps = c.components || [];
    const got = receivedGrades(c);
    const determined = s.determined === null || s.determined === undefined ? "" : `<p class="small muted">${s.determined}% מהציון כבר נקבע</p>`;
    const received = got.length ? `<h4>${icon("check")} ציונים שקיבלת</h4><ul class="clean">${got.map((x) => `<li class="dash-row"><span>${esc(x.name)}</span><b>${x.grade}</b></li>`).join("")}</ul>` : "";
    if (!comps.length) return `${determined}${received}<p class="small muted">מרכיבי הציון לא ידועים.</p><div class="row">ציון סופי: <input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-grade="${c.id}|_final" value="${esc(g.final != null ? g.final : "")}" aria-label="ציון סופי"></div>`;
    return `${determined}<ul class="clean">${comps.map((k) => `<li class="dash-row"><div>${esc(k.name)}<div class="small muted">${Number(k.weight) > 0 ? `${k.weight}% מהציון` : "משקל לא ידוע"}</div></div><input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-grade="${c.id}|${k.key}" value="${esc(g.components && g.components[k.key] != null ? g.components[k.key] : "")}" placeholder="—" aria-label="ציון ב${esc(k.name)}"></li>`).join("")}</ul>
      ${received}`;
  }

  function condPanel(c) {
    const terms = (c.conditions || []).concat(c.notes || []);
    const open = (data.openItems || []).filter((o) => o.courseId === c.id && !state.done["open|" + o.id]);
    return `${terms.length ? `<ul class="clean">${terms.map((n) => `<li class="dash-row">${esc(n)}</li>`).join("")}</ul>` : `<p class="small muted">לא ידועים תנאים לקורס.</p>`}
      ${open.length ? `<h4>${icon("question")} פתוח לבירור</h4>${open.map((o) => `<label class="dash-row"><input type="checkbox" data-done="open|${esc(o.id)}" aria-label="נסגר"><span>${esc(o.text)}</span></label>`).join("")}` : ""}`;
  }

  function seenPanel(c, p) {
    const row = (i) => `<label class="dash-row ${i.seen ? "done" : ""}"><input type="checkbox" class="round" data-seen="${esc(i.key)}" ${i.seen ? "checked" : ""}><span class="title">${i.label}</span><span class="spacer"></span><span class="small ${i.urgent ? "warn" : "muted"}">${L.fmt(i.date)}</span></label>`;
    const open = p.items.filter((i) => !i.seen), done = p.items.filter((i) => i.seen);
    const next = Object.entries(p.pace).map(([type, x]) => (x.next ? `${L.SESSION_LABEL[type]} הבא: #${x.next.n} ${L.fmtLong(x.next.date)} ${x.next.start} · ${esc(x.session.location || "")}` : "")).filter(Boolean);
    return `${makeupBox(c)}${open.map(row).join("") || `<p class="small muted">${p.items.length ? "ראית הכול" : "עוד לא התקיימו מפגשים"}</p>`}
      ${open.length ? `<button class="link small" data-seenall="${c.id}">ראיתי הכול עד היום</button>` : ""}
      ${done.length ? `<details class="fold" ${foldAttr("seen|" + c.id)}><summary>נצפו (${done.length})</summary>${done.map(row).join("")}</details>` : ""}
      ${next.length ? `<p class="small muted">${next.join("<br>")}</p>` : ""}`;
  }

  function viewCourse() {
    const c = byId[state.courseId] || courses[0];
    const p = L.paceStatus(c, data.semester, now, state.seen);
    const g = state.grades[c.id] || {};
    const s = L.courseStatus(c, g, p.items);
    const dls = deadlineItems().filter((d) => d.courseId === c.id).sort((a, b) => a.date.localeCompare(b.date));
    const subs = dls.filter((d) => d.kind === "submission" && !d.moedB);
    const terms = (c.conditions || []).concat(c.notes || []).length;
    const tiles = [["subs", subs.length ? `${subs.filter((d) => state.done[d.id]).length}/${subs.length}` : "—", "הגשות"],
      ["grades", receivedGrades(c).length || "+", receivedGrades(c).length ? "ציונים" : "הוספת ציון"], ["cond", terms || "—", "תנאים"], ["seen", p.items.filter((i) => !i.seen && !i.attendance).length, "להשלים"]];
    const panel = { subs: () => subsPanel(c, dls), grades: () => gradesPanel(c, s), cond: () => condPanel(c), seen: () => seenPanel(c, p) }[courseTab]();
    return `<div class="course-dash" style="${paint(c.color)}">
      <div class="course-hero">
        <h2>${esc(c.name)}</h2>
        <div class="rings">
          ${ring(s.sessions ? Math.round((s.seen / s.sessions) * 100) : 0, `${s.seen}/${s.sessions}`, "מפגשים שראית", "seen")}
        </div>
      </div>
      ${nextCard(dls)}
      <div class="dash-tabs">${tiles.map(([k, n, label]) => `<button data-ctab="${k}" class="${courseTab === k ? "active" : ""}" aria-pressed="${courseTab === k}"><b>${n}</b>${label}</button>`).join("")}</div>
      <div class="dash-panel">${panel}</div>
      ${(c.links || []).length ? `<p class="small">${icon("link")} ${c.links.map((l) => `<a href="${esc(L.safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.title)}</a>`).join(" · ")}</p>` : ""}
      ${learnLine(c)}
      <details class="fold" ${foldAttr("about|" + c.id)}><summary>על הקורס</summary>
        <div class="small">${esc(c.code)} · ${c.credits} נק״ז${(c.staff || []).length ? " · " + c.staff.map(esc).join(" · ") : ""}</div>
        ${DEMO ? "" : `<div class="tabs-inline" style="margin:6px 0">${Object.entries(L.ATTENDANCE).map(([k, label]) => `<button type="button" data-att="${k}" data-course="${esc(c.id)}" class="${k === ((state.attendance || {})[c.id] || "undecided") ? "active" : ""}">${label}</button>`).join("")}</div>`}
        ${groupBox(c, dls)}
      </details>
    </div>`;
  }

  function appCard() {
    const p = window.PWA || { state: "unsupported" };
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    let body;
    if (p.state === "update") body = `<p class="small">יש גרסה חדשה של האפליקציה.</p><button class="btn" data-action="pwaUpdate">עדכון עכשיו</button>`;
    else if (p.standalone || p.state === "installed") body = `<p class="small">האפליקציה מותקנת ✓ היא עובדת גם בלי אינטרנט. הנתונים שלך מסונכרנים דרך הענן, כשיש חיבור.</p>`;
    else if (p.state === "installable") body = `<p class="small muted">להתקין כאפליקציה: אייקון במסך הבית, בלי שורת כתובת, ועובד גם בלי אינטרנט.</p>
        <button class="btn" data-action="pwaInstall">${icon("download")} התקנת האפליקציה</button>`;
    else if (ios) body = `<p class="small muted">באייפון: לפתוח ב-Safari ← כפתור <b>שיתוף</b> ← <b>הוספה למסך הבית</b>.</p>`;
    else if (p.state === "ready") body = `<p class="small">מוכנה לעבודה בלי אינטרנט ✓</p>
        <p class="small muted">להתקנה כאפליקציה: בכרום או אדג׳ – תפריט ⋮ ← <b>התקנת האפליקציה</b>, או סמל ההתקנה בשורת הכתובת. בדפדפן הזה אין התקנה.</p>`;
    else body = `<p class="small muted">כדי להתקין ולעבוד בלי אינטרנט צריך לפתוח את האפליקציה ב-localhost או בכתובת מאובטחת (https), לא כקובץ מהמחשב.</p>`;
    return `<div class="card"><h3>${icon("phone")} האפליקציה</h3>${body}</div>`;
  }

  // מדד הצלחה: כמה ממשימות הבוקר בוצעו בשבועיים האחרונים. יעד ראשוני: 70 אחוז ומעלה.
  function adherenceCard() {
    const a = L.adherence(state.log, planItemDone, now, 14);
    const text = a.days < 3
      ? "עוד אין מספיק ימים למדידה. המערכת שומרת את תוכנית הבוקר כל יום, והמספר יופיע אחרי שלושה ימים."
      : `<b>${a.pct}%</b> ממשימות הבוקר בוצעו (${a.done} מתוך ${a.planned}, ב-${a.days} ימים). היעד: 70% ומעלה.`;
    return `<div class="card"><details><summary><h3 style="display:inline">${icon("trend")} ביצוע התוכנית</h3></summary><p class="small">${text}</p>
      <p class="small muted">נספרים ימים שעברו בלבד. משימה שהושלמה בדיעבד נחשבת. הנתונים נשמרים רק אצלך.</p></details></div>`;
  }

  // הקוד הזה רץ בדף Moodle (לא באפליקציה), ולכן חייב להיות עצמאי: בלי משתנים מהסביבה של האפליקציה.
  // Chrome מוחק ירידות שורה מכתובת javascript:, ולכן בתוכו רק הערות /* */ ושורות שנגמרות ב-; או סוגריים (נבדק בבדיקת הדפדפן)
  async function moodleCollector(app) {
    const txt = (el) => (el ? el.innerText.trim() : "");
    const rows = [...document.querySelectorAll("table tr")].map((tr) => { const c = tr.querySelectorAll("td,th"); return c.length >= 2 ? { name: txt(c[0]), grade: txt(c[1]) } : null; }).filter(Boolean);
    if (!rows.length) { alert("לא נמצאה טבלת ציונים. פתחי את דוח הציונים הכללי."); return; }
    const submitted = [], itemGrades = [];
    const links = [...document.querySelectorAll("table a[href*='mode=grade']")].slice(0, 60);
    await Promise.all(links.map(async (a) => {
      try {
        const doc = new DOMParser().parseFromString(await (await fetch(a.href, { credentials: "same-origin" })).text(), "text/html");
        doc.querySelectorAll("table tr").forEach((tr) => {
          const c = tr.querySelectorAll("td,th");
          if (c.length < 3) return;
          const grade = (c[2].textContent || "").trim();
          const lines = (c[0].textContent || "").split("\n").map((x) => x.trim()).filter(Boolean);
          if (/^\d{1,3}(\.\d+)?$/.test(grade) && lines.length) itemGrades.push({ course: a.textContent.trim(), item: lines[lines.length - 1].replace(/^מטלה/, "").trim(), grade });
          if (grade === "הוגש" && lines.length) submitted.push({ course: a.textContent.trim(), item: lines[lines.length - 1].replace(/^מטלה/, "").trim() });
        });
        /* סטטוס הגשה אמיתי נמצא בדף המטלה עצמו ("הוגש למתן ציון"). בדוח הציונים הוא מופיע רק אחרי שהמרצה נתן ציון. */
        await Promise.all([...doc.querySelectorAll("a[href*='mod/assign/view.php']")].slice(0, 40).map(async (l) => {
          try {
            const page = await (await fetch(new URL(l.getAttribute("href"), location.href).href, { credentials: "same-origin" })).text();
            if (page.includes("הוגש למתן ציון")) submitted.push({ course: a.textContent.trim(), item: l.textContent.trim() });
          } catch (e) { /* מטלה שנכשלה נדלג עליה */ }
        }));
      } catch (e) { /* קורס שנכשל נדלג עליו */ }
    }));
    window.open(app + "#moodle=" + encodeURIComponent(JSON.stringify({ rows, submitted, itemGrades })));
  }
  function moodleBookmarklet() {
    return "javascript:" + encodeURIComponent("(" + moodleCollector.toString() + ")(" + JSON.stringify(location.origin + location.pathname) + ")");
  }
  function importMoodleFromHash() {
    if (!location.hash.startsWith("#moodle=") || new URLSearchParams(location.search).has("demo")) return;
    let payload = {};
    try { payload = JSON.parse(decodeURIComponent(location.hash.slice(8))); } catch { payload = {}; }
    history.replaceState(null, "", location.pathname + location.search);
    const rows = (Array.isArray(payload) ? payload : payload.rows || []).slice(0, 200);
    const grades = L.matchMoodleGrades(rows, courses);
    const subs = L.matchSubmitted((payload.submitted || []).slice(0, 300), courses, deadlineItems()).filter((x) => !state.done[x.id]);
    const items = L.matchItemGrades((payload.itemGrades || []).slice(0, 400), courses);
    if (Object.keys(items).length) state.moodle = { ...state.moodle, items: { ...((state.moodle || {}).items || {}), ...items } };
    // תאריך ייבוא ההגשות נשמר גם כשאין ציונים וגם כשהכול כבר מסומן
    const subsAt = (payload.submitted || []).length ? todayIso : (state.moodle || {}).subsAt;
    if (!grades.length && !subs.length) { if (Object.keys(items).length) toast("נשמרו ציוני פריטים מ-Moodle"); state.moodle = { ...state.moodle, subsAt }; save(); toast("לא נמצא ב-Moodle משהו שמתאים לקורסים שלך"); return; }
    const nl = String.fromCharCode(10);
    const msg = ["לשמור מ-Moodle?", "", ...(grades.length ? ["ציונים:", ...grades.map((x) => x.courseName + ": " + x.grade)] : []), ...(subs.length ? ["", "הגשות שיסומנו כבוצעו:", ...subs.map((x) => x.courseName + " – " + x.title)] : [])].join(nl);
    if (!confirm(msg)) return;
    if (grades.length) state.moodle = { ...state.moodle, at: todayIso, grades: Object.fromEntries(grades.map((x) => [x.courseId, x.grade])) };
    if (subsAt) state.moodle = { ...state.moodle, subsAt };
    subs.forEach((x) => { state.done[x.id] = true; });
    save();
    toast("נשמר מ-Moodle ✓");
  }
  // ---------- סמסטר חדש: טיוטה, ראיון קצר, מה חסר, פתיחה, ביטול ל-14 יום ----------
  const PREV = "studentCopilot.prevSemester";
  const prevSemester = () => { try { const p = JSON.parse(localStorage.getItem(PREV) || "null"); return p && p.until >= todayIso ? p : null; } catch { return null; } };

  function nsQuestion(m) {
    const open = m.status === "open";
    const field = m.input === "none" ? "" : `<input type="${m.input === "date" ? "date" : m.input === "number" ? "number" : "text"}" ${m.input === "number" ? 'min="0" step="0.5" inputmode="decimal"' : ""} data-nsanswer="${esc(m.id)}" value="${esc(m.value)}" aria-label="${esc(m.text)}">`;
    const openBtn = m.status === "answered" ? "" : open ? `<span class="muted small">נשאר פתוח</span> <button class="link small" data-ns="reopen" data-id="${esc(m.id)}">בטלי</button>` : `<button class="link small" data-ns="open" data-id="${esc(m.id)}">אין מידע, השאירי פתוח</button>`;
    return `<div class="ns-q"><label>${esc(m.text)}</label>${field}${openBtn}</div>`;
  }

  function nsCourseCard(card, dr) {
    const c = card.course, mode = (dr.attendance || {})[c.id] || "undecided";
    const badge = card.ready ? `<span class="badge ok">מוכן</span>` : `<span class="badge soon">חסר ${card.todo}</span>`;
    return `<div class="card ns-course" style="${paint(esc(c.color || "#2f6bff"))}">
      <div class="row" style="justify-content:space-between"><b>${esc(c.name || "קורס חדש")}</b>${badge}</div>
      <p class="small muted" style="margin:8px 0 4px">איך את מגיעה להרצאות?</p>
      <div class="tabs-inline">${Object.entries(L.ATTENDANCE).map(([k, label]) => `<button type="button" data-ns="att" data-id="${esc(c.id)}" data-mode="${k}" class="${k === mode ? "active" : ""}">${label}</button>`).join("")}</div>
      ${card.missing.length ? `<details class="fold" ${card.todo ? "open" : ""}><summary>מה חסר או לא הובן <span class="muted small">${card.missing.length}</span></summary>${card.missing.map(nsQuestion).join("")}</details>` : ""}
      ${c.manual ? `<button class="link small" data-ns="rmcourse" data-id="${esc(c.id)}">הסירי את הקורס</button>` : ""}</div>`;
  }

  function viewNewSemester() {
    const dr = state.draft, sem = (dr && dr.draft && dr.draft.semester) || {};
    const review = dr ? L.draftReview(dr.draft, dr.answers) : null;
    const semOk = !!(sem.start && sem.end && sem.start < sem.end);
    const ready = !!review && review.ready && semOk;
    const undo = prevSemester();
    return `<div class="ns">
      <div class="card"><h3>${icon("doc")} הקובץ</h3>
        <p class="small muted">טעינת קובץ טיוטה עם פרטי הקורסים. קריאה אוטומטית של מסמך וסילבוסים ממודל תתווסף בשלב הבא. אפשר גם להוסיף קורסים ידנית.</p>
        <div class="row"><label class="btn ghost" style="cursor:pointer">טעינת קובץ טיוטה<input type="file" accept=".json" data-nsfile hidden></label><button class="btn ghost" data-ns="addcourse">+ הוסיפי קורס ידנית</button></div>
        ${dr && dr.file ? `<p class="small muted">נקרא: ${esc(dr.file)} · ${review.cards.length} קורסים</p>` : ""}</div>
      ${dr ? `<div class="card"><h3>${icon("calendar")} תאריכי הסמסטר</h3><div class="row">
        <label class="small">שם <input data-nssem="name" value="${esc(sem.name || "")}"></label>
        <label class="small">התחלה <input type="date" data-nssem="start" value="${esc(sem.start || "")}"></label>
        <label class="small">סיום <input type="date" data-nssem="end" value="${esc(sem.end || "")}"></label></div></div>${review.cards.map((c) => nsCourseCard(c, dr)).join("")}` : ""}
      <div class="card"><h3>פתיחת הסמסטר</h3>
        <p class="small">${review ? `${review.readyCourses} מתוך ${review.cards.length} קורסים מוכנים · ${review.todo ? "עוד " + review.todo + " שאלות" : "אין שאלות פתוחות"}${semOk ? "" : " · חסרים תאריכי סמסטר"}` : "עוד לא נטען קובץ ולא נוסף קורס."}</p>
        ${dr && dr.confirm ? `<p class="small">יורד קובץ גיבוי של הסמסטר הנוכחי. המטלות, הציונים והסימונים שלו יוצאים מהמסך, והוא לא יופיע באפליקציה. אפשר לבטל תוך 14 יום.</p>
          <div class="row"><button class="btn" data-ns="confirm">אישור ופתיחה</button><button class="btn ghost" data-ns="cancel">חזרה</button></div>`
          : `<button class="btn" data-ns="ask" ${ready ? "" : "disabled"}>פתחי סמסטר</button>`}
        ${undo ? `<p class="small muted" style="margin-top:12px">נפתח סמסטר חדש. אפשר לבטל עד ${L.fmt(undo.until)}. <button class="link small" data-ns="undo">בטלי</button></p>` : ""}</div></div>`;
  }

  function nsSetAttendance(courseId, mode) {
    state.attendance = state.attendance || {};
    state.attendance[courseId] = mode;
    state.preferRec = state.preferRec || {};
    if (L.attendancePrefersRecording(mode)) state.preferRec[courseId] = true; else delete state.preferRec[courseId];
  }

  function openSemester() {
    const dr = state.draft, review = dr && L.draftReview(dr.draft, dr.answers);
    if (!review || !review.ready) return;
    const next = L.buildSemester(dr.draft, dr.answers, now);
    const backup = { archivedAt: new Date().toISOString(), state: { ...state, draft: undefined }, override: state.dataOverride || null, data: baseData };
    // בתצוגת יום אחר (?today=, בדיקות והדגמה) לא מורידים קובץ. הביטול נשמר בדפדפן כך או כך
    if (!qp) download(`student-copilot-semester-backup-${todayIso}.json`, JSON.stringify(backup, null, 2), "application/json");
    try { localStorage.setItem(PREV, JSON.stringify({ ...backup, until: L.iso(L.addDays(now, 14)) })); } catch { return toast("אין מקום לשמור את הביטול, לא פתחתי"); }
    const attendance = dr.attendance || {};
    Object.assign(state, L.freshSemesterState(), { dataOverride: next, semesterOpened: { at: todayIso, start: next.semester.start, courses: next.courses.map((c) => c.id) }, tab: "today" });
    for (const [id, m] of Object.entries(attendance)) nsSetAttendance(id, m);
    baseData = next; source = "import";
    remote.events = []; remote.changes = []; remote.review = [];
    if (cloud.client && cloud.user) cloud.client.from("semester_data").upsert({ user_id: cloud.user.id, data: { ...next, updated: todayIso }, updated_at: new Date().toISOString() }).then(() => {});
    save(); setData(); render(); toast("הסמסטר נפתח ✓");
  }

  async function undoSemester() {
    const p = prevSemester();
    if (!p) return toast("אי אפשר לבטל, עברו 14 יום");
    // מחכים לענן לפני הרענון, אחרת הסמסטר החדש שבענן מנצח אחרי הטעינה והישן לא חוזר
    if (cloud.client && cloud.user && p.data) {
      const { error } = await cloud.client.from("semester_data").upsert({ user_id: cloud.user.id, data: p.data, updated_at: new Date().toISOString() });
      if (error) return toast("הביטול לא נשמר בענן: " + error.message + ". לא שיחזרתי.");
    }
    Object.assign(state, p.state, { dataOverride: p.override || null, semesterOpened: null, draft: null });
    localStorage.removeItem(PREV); save(); location.reload();
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ns], [data-att]");
    if (!b) return;
    if (b.dataset.att) { nsSetAttendance(b.dataset.course, b.dataset.att); save(); return render(); }
    const a = b.dataset.ns, dr = state.draft;
    if (a === "undo") return undoSemester();
    if (a === "addcourse") {
      state.draft = dr || { draft: { semester: {}, courses: [], deadlines: [] }, answers: {}, attendance: {}, file: "" };
      state.draft.draft.courses.push({ id: "c" + Date.now(), name: "", credits: null, components: [], sessions: [], manual: true });
    } else if (!dr) return;
    else if (a === "att") { dr.attendance = dr.attendance || {}; dr.attendance[b.dataset.id] = b.dataset.mode; }
    else if (a === "open") dr.answers[b.dataset.id] = { open: true };
    else if (a === "reopen") delete dr.answers[b.dataset.id];
    else if (a === "rmcourse") dr.draft.courses = dr.draft.courses.filter((c) => c.id !== b.dataset.id);
    else if (a === "ask") dr.confirm = true;
    else if (a === "cancel") dr.confirm = false;
    else if (a === "confirm") return openSemester();
    save(); render();
  });

  document.addEventListener("change", (e) => {
    const t = e.target, dr = state.draft;
    if (t.dataset && t.dataset.nsfile !== undefined && t.files && t.files[0]) {
      const f = t.files[0], rd = new FileReader();
      rd.onload = () => {
        try {
          const p = JSON.parse(rd.result);
          if (!p || !Array.isArray(p.courses) || !p.courses.length) throw new Error("אין קורסים בקובץ");
          state.draft = { draft: { ...p, semester: p.semester || {}, deadlines: Array.isArray(p.deadlines) ? p.deadlines : [] }, answers: {}, attendance: {}, file: f.name };
          save(); render();
        } catch (err) { toast("הקובץ לא נקרא: " + err.message); }
      };
      rd.readAsText(f);
      return;
    }
    if (!dr || !t.dataset) return;
    if (t.dataset.nsanswer) {
      if (t.value === "") delete dr.answers[t.dataset.nsanswer]; else dr.answers[t.dataset.nsanswer] = { value: t.value };
    } else if (t.dataset.nssem) dr.draft.semester = { ...dr.draft.semester, [t.dataset.nssem]: t.value };
    else return;
    save(); render();
  });

  // כרטיס קיים בתוך קיפול סגור (נפתח אוטומטית כשיש תקלה)
  function wrapFold(key, title, html, forceOpen) {
    if (!html) return "";
    return `<details class="fold" ${foldAttr(key)}${forceOpen && !openFolds.has(key) ? " open" : ""}><summary>${title}</summary>${html}</details>`;
  }
  function viewSettings() {
    const srcText = { sample: "נתוני הדגמה (data/sample-semester.js)", mine: "הקובץ שלך (data/my-semester.js)", import: "נתונים שייבאת לדפדפן הזה", cloud: "הענן (Supabase)" }[source];
    return `<div class="grid">
      ${wrapFold("set-app", "התקנה כאפליקציה", appCard())}
      ${wrapFold("set-cloud", "התחברות וענן", cloudCard(), cloud.status === "error")}
      ${pushCard()}
      ${calWriteCard()}
      ${adherenceCard()}
      ${DEMO ? "" : `<div class="card"><h3>${icon("cap")} סמסטר חדש</h3><p class="small muted">פתיחת סמסטר מקובץ: ראיון קצר, מה חסר, ורק אז פתיחה. הסמסטר הנוכחי נשמר בקובץ גיבוי.</p><button class="btn" data-tab="newsem">לפתיחת סמסטר חדש</button>${prevSemester() ? `<p class="small muted" style="margin-top:8px">אפשר עוד לבטל את הפתיחה האחרונה. <button class="link small" data-ns="undo">בטלי</button></p>` : ""}</div>`}
      <details class="card fold" ${foldAttr("set-moodle")}><summary>${icon("cap")} ייבוא ציונים מ-Moodle</summary><div class="small">גררי את הכפתור לסרגל הסימניות. ב-Moodle, בדוח "ציונים", לחצי עליו פעם אחת: הציונים יעברו לכאן דרך הדפדפן בלבד, ותאשרי לפני השמירה.</div><p><a class="btn" href="${esc(moodleBookmarklet())}" onclick="return false">שאיבת ציונים</a></p></details>
      <details class="card fold" ${foldAttr("set-backup")}><summary>${icon("disk")} גיבוי ההתקדמות שלך</summary>
        <p class="small muted">מה שסימנת (ראיתי / בוצע), ציונים, משימות וסיכומים שהוספת נשמרים רק בדפדפן. כדאי לגבות מדי פעם.</p>
        <div class="row"><button class="btn" data-action="export">ייצוא גיבוי</button>
        <label class="btn ghost" style="cursor:pointer">ייבוא גיבוי<input type="file" accept=".json" data-import="state" hidden></label></div></details>
      <details class="card fold" ${foldAttr("set-source")}><summary>${icon("database")} מקור הנתונים</summary>
        <p class="small">כרגע: <b>${srcText}</b> · עודכן ${esc(data.updated || "—")}</p>
        <p class="small muted">באתר בגיטהאב (GitHub Pages) הקובץ האישי לא קיים, אז אפשר לטעון אותו כאן פעם אחת והוא יישמר בדפדפן.</p>
        <div class="row"><label class="btn ghost" style="cursor:pointer">טעינת my-semester.js<input type="file" accept=".js,.json" data-import="data" hidden></label>
        ${source === "import" ? `<button class="btn danger" data-action="clearData">חזרה לקובץ המקומי</button>` : ""}</div></details>
      <div class="card"><h3>${icon("palette")} תצוגה</h3>
        <div class="row" style="margin-top:8px">מצב כהה: <select data-setting-str="theme">${[["auto", "לפי המחשב"], ["light", "בהיר"], ["dark", "כהה"]].map(([v, l]) => `<option value="${v}" ${state.theme === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <label class="row" style="margin-top:8px"><input type="checkbox" data-setting-bool="reviews" ${state.reviews ? "checked" : ""}> חזרות מרווחות: יום, שבוע וחודש אחרי שראית הרצאה</label>
        <div class="muted small">קיצורי מקלדת: 1–4 מעבר בין לשוניות.</div></div>
      <details class="card fold small"><summary>איך נקבע סדר המשימות</summary>
        <b>איך נקבע הסדר:</b> לכל משימה יש הערכת שעות (לפי הסוג והמשקל בציון). מזה נגזר <b>מתי חייבים להתחיל</b> כדי להספיק.
        ככל שקרובים יותר למועד ההתחלה – המשימה גבוהה יותר; בשוויון, מה ששוקל יותר בציון קודם.
        התוכנית להיום מתמלאת עד מספר השעות הפנויות (עד שעתיים למשימה ביום). פיגור בהרצאות מתפזר: 2 ביום, מהישן לחדש, הרצאה לפני תרגול.
        <div class="row" style="margin-top:6px">שעות לימוד ביום: <input type="number" min="1" max="10" step="0.5" data-setting="dailyHours" value="${esc(state.dailyHours)}"></div></details>
      <p class="muted small" style="margin:14px 0 0">הנתונים נשמרים בדפדפן הזה, ובענן אם התחברת.</p>
      ${new URLSearchParams(location.search).has("debug") ? `<div class="card"><h3>${icon("flask")} לבדוק יום אחר</h3>
        <p class="small muted">להוסיף לכתובת <code>?today=2026-12-01</code> כדי לראות איך ייראה יום מסוים.</p></div>` : ""}
    </div>`;
  }

  // ---------- render & events ----------
  const answerOf = (o) => (((state.questions || {}).answers || {})[o.id] || {}).answer || "";

  function drawBell(count) {
    const cb = document.getElementById("chatBtn"); if (cb) cb.classList.toggle("active", state.tab === "chat");
    const bell = document.getElementById("bell");
    bell.innerHTML = `${icon("bell")}${count ? `<em class="dotn">${count > 9 ? "9+" : count}</em>` : ""}`;
    bell.setAttribute("aria-label", count ? `התראות, ${count} חדשות` : "התראות");
    bell.classList.toggle("active", state.tab === "alerts");
  }

  function render() {
    if (!VIEWS[state.tab]) state.tab = "today";
    applyTheme();
    if (renderLogin()) { document.getElementById("view").innerHTML = ""; return; }
    document.body.dataset.view = state.tab;
    const fresh = freshItems(), count = alertCount(fresh);
    drawBell(count);
    document.getElementById("tabs").innerHTML = Object.entries(VIEWS).filter(([, v]) => !v.hidden)
      .map(([k, v]) => `<button data-tab="${k}" class="${k === state.tab || VIEWS[state.tab].parent === k ? "active" : ""}" title="${v.title}">
        <i>${ICONS[k] || ""}</i><span>${v.title}</span></button>`).join("");
    document.getElementById("railFoot").innerHTML =
      `<button data-tab="settings" class="${state.tab === "settings" || VIEWS[state.tab].parent === "settings" ? "active" : ""}" title="הגדרות"><i>${ICONS.settings}</i><span>הגדרות</span></button>`;
    const first = ((data.student && data.student.name) || "").split(" ")[0];
    const hello = now.getHours() < 12 ? "בוקר טוב" : now.getHours() < 17 ? "צהריים טובים" : now.getHours() < 22 ? "ערב טוב" : "לילה טוב";
    document.getElementById("pageTitle").textContent = state.tab === "today" && first ? `${hello}, ${first}` : VIEWS[state.tab].title;
    const sw = L.semesterWeek(data.semester, now);
    document.getElementById("subtitle").textContent =
      `${L.fmtLong(todayIso)}${sw.n ? ` · שבוע ${sw.n} מתוך ${sw.total}` : ""}${qp && !DEMO ? " (תצוגת יום אחר)" : ""}`;
    const banner = document.getElementById("banner");
    banner.hidden = source !== "sample" || DEMO;
    banner.classList.toggle("intro", DEMO);
    banner.textContent = DEMO ? "כל הסמסטר במקום אחד: מה לעשות עכשיו, ומה אחר כך. נתוני הדגמה." : "מוצגים נתוני דוגמה. עוד אין נתוני סמסטר משלך: אפשר לטעון קובץ בהגדרות.";
    renderFocus();
    autoSchedule(); // שיבוץ אוטומטי, אם דלוק (לכל היותר פעם בחצי שעה)
    const v = VIEWS[state.tab];
    notifyNew(fresh);
    document.getElementById("view").innerHTML = `<h2 class="sr-only">${v.title}</h2>` + (v.parent && state.tab !== "alerts" ? `<button class="link back" data-tab="${v.parent}">→ חזרה ל${VIEWS[v.parent].title}</button>` : "") + v.render();
    mountCalendar();
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-undo]") && undoSnap) {
      Object.assign(state, JSON.parse(undoSnap)); undoSnap = null; nuriDoneAt = 0; save(); toast("בוטל");
      return render();
    }
    const nu = e.target.closest("[data-nuri]");
    if (nu) { nuriClosed = nu.dataset.nuri === "close"; nuriSaid = ""; return render(); }
    const cb = e.target.closest("[data-cloud]");
    if (cb) return cloudAction(cb.dataset.cloud, cb);
    const tk = e.target.closest("[data-took]");
    if (tk && pendingTook) {
      const { item, snap } = pendingTook;
      state.effortLog = L.addEffortSample(state.effortLog, L.effortSample(item, tk.dataset.took, todayIso));
      save(); toast("נשמר ✓", snap);
      return render();
    }
    const t = e.target.closest("[data-plandone],[data-seenall],[data-ctab],[data-cfilter],[data-ask],[data-makeup],[data-mkadd],[data-mkdel],[data-progress],[data-need],[data-progress-save],[data-progress-cancel],[data-slots],[data-course],[data-tab],[data-action],[data-deltask],[data-sumcourse],[data-delnote],[data-taskcourse],[data-taskmore]");
    if (!t) return;
    if (t.dataset.plandone) {
      const id = t.dataset.plandone, snap = snapState();
      const planned = currentPlan().plan.today.find((i) => i.id === id); // לפני הסימון, כדי לדעת כמה תוכנן
      if (id.startsWith("pace|")) state.seen[id.slice(5)] = todayIso;
      else if (id.startsWith("rev|")) state.reviewed[id.slice(4)] = true;
      else if ((planItems().find((i) => i.id === id) || {}).kind === "exam") state.snooze[id] = L.iso(L.addDays(now, 1));
      else state.done[id] = true;
      if (!state.snooze[id]) nuriDoneAt = Date.now();
      save(); toast("יפה! ✓", snap, planned);
    }
    else if (t.dataset.seenall) {
      const c = byId[t.dataset.seenall], snap = snapState();
      for (const it of L.paceStatus(c, data.semester, now, state.seen).items) if (!it.seen) state.seen[it.key] = true;
      save(); toast("סומן: ראיתי הכול ✓", snap);
    }
    else if (t.dataset.progress) { const it = currentPlan().plan.today.find((i) => i.id === t.dataset.progress); if (it) { progressFor = it.id; need = remainingGuess(it); } }
    else if (t.dataset.need) need = Math.max(0.5, need + Number(t.dataset.need));
    else if (t.dataset.progressCancel !== undefined) progressFor = null;
    else if (t.dataset.progressSave) {
      const id = t.dataset.progressSave, snap = snapState(), it = currentPlan().plan.today.find((i) => i.id === id);
      if (it) state.progress[id] = { remaining: need, spent: ((state.progress[id] || {}).spent || 0) + it.hours, date: todayIso };
      progressFor = null; save(); toast(`נשמר ✓ נשאר לשבץ ${hoursText(need)}`, snap);
    }
    else if (t.dataset.ask) askChat(t.dataset.ask);
    else if (t.dataset.makeup) {
      const same = makeup && makeup.courseId === t.dataset.mkcourse && makeup.type === t.dataset.makeup;
      makeup = same ? null : { courseId: t.dataset.mkcourse, type: t.dataset.makeup };
      if (makeup) loadCatalog(byId[makeup.courseId]);
    }
    else if (t.dataset.mkadd) { addMakeup(offers[Number(t.dataset.mkadd)]); save(); toast("שובץ ✓"); }
    else if (t.dataset.mkdel) { state.makeups = state.makeups.filter((m) => m.id !== t.dataset.mkdel); save(); }
    else if (t.dataset.ctab) courseTab = t.dataset.ctab;
    else if (t.dataset.cfilter) courseFilter = t.dataset.cfilter;
    else if (t.dataset.slots) slotsFor = slotsFor === t.dataset.slots ? null : t.dataset.slots;
    else if (t.dataset.course) { e.preventDefault(); courseTab = "subs"; slotsFor = null; examGuess = null; state.tab = "course"; state.courseId = t.dataset.course; save(); window.scrollTo(0, 0); }
    else if (t.dataset.tab) { if (t.dataset.sumcourse) summaryCourse = t.dataset.sumcourse; state.tab = t.dataset.tab; save(); window.scrollTo(0, 0); }
    else if (t.dataset.taskcourse !== undefined) { taskCourse = t.dataset.taskcourse; taskMore = {}; render(); }
    else if (t.dataset.taskmore) { taskMore[t.dataset.taskmore] = true; render(); }
    else if (t.dataset.deltask) { state.tasks = state.tasks.filter((x) => x.id !== t.dataset.deltask); save(); }
    else if (t.dataset.sumcourse) summaryCourse = t.dataset.sumcourse;
    else if (t.dataset.delnote !== undefined) { (state.notes[summaryCourse] || []).splice(Number(t.dataset.delnote), 1); save(); }
    else if (t.dataset.action) return action(t.dataset.action);
    render();
  });

  function action(a) {
    if (a === "pushtoggle") return pushToggle();
    if (a === "calauto") {
      autoFailed = false;
      if (state.calWrite === true && state.calAuto === true) autoOff();
      else { state.calAuto = true; state.calWrite = true; state.calAutoAt = 0; save(); render(); }
    }
    if (a === "ics") download("student-copilot-deadlines.ics", L.buildIcs(data.deadlines, courses), "text/calendar;charset=utf-8");
    if (a === "export") download(`student-copilot-backup-${todayIso}.json`, JSON.stringify({ ...state, dataOverride: undefined }, null, 2), "application/json");
    if (a === "clearData") { state.dataOverride = null; save(); location.reload(); }
    if (a === "print") window.print();
    if (a === "pwaInstall") return window.PWA.install().then((ok) => { if (ok) toast("מותקן ✓"); render(); });
    if (a === "pwaUpdate") { toast("מעדכן…"); return window.PWA.update(); }
    if (a === "md") {
      const c = byId[summaryCourse];
      const all = [...(c.summaries || []), ...(state.notes[c.id] || [])];
      const md = `# ${c.name} – סיכום מצטבר\n\n` + all.map((s) =>
        `## ${s.session || ""}${s.title ? " – " + s.title : ""}${s.date ? ` (${L.fmt(s.date)})` : ""}\n` +
        (s.points || []).map((p) => `- ${p}`).join("\n") + (s.link ? `\n\n[לסיכום המלא](${s.link})` : "")).join("\n\n");
      download(`${c.short || c.id}-summary.md`, md, "text/markdown;charset=utf-8");
    }
  }

  // הפס "אם אקבל במבחן" מתעדכן תוך כדי גרירה, בלי לבנות את המסך מחדש
  document.addEventListener("input", (e) => {
    if (e.target.id !== "exRange") return;
    examGuess = Number(e.target.value);
    document.getElementById("exGuess").textContent = examGuess;
    document.getElementById("exTotal").textContent = r1(whatIfGrade(byId[e.target.dataset.courseId], examGuess));
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    const d = t.dataset;
    if (t.id === "exRange") return;
    if (d.push) return pushPrefChange(d.push, t.type === "checkbox" ? t.checked : t.value);
    if (d.done) { state.done[d.done] = t.checked; nuriDoneAt = t.checked ? Date.now() : 0; toast(t.checked ? "סומן כבוצע ✓" : "בוטל הסימון"); }
    else if (d.seen) { if (t.checked) state.seen[d.seen] = todayIso; else delete state.seen[d.seen]; toast(t.checked ? "סומן: ראיתי ✓" : "בוטל הסימון"); }
    else if (d.review) { state.reviewed[d.review] = true; toast("חזרה סומנה ✓"); }
    else if (d.preferrec) { state.preferRec = state.preferRec || {}; state.preferRec[d.preferrec] = t.checked; }
    else if (d.weight) { if (t.value === "") delete state.weights[d.weight]; else state.weights[d.weight] = Math.max(0, Math.min(100, Number(t.value))); setData(); toast("נשמר ✓"); }
    else if (d.group) { const v = t.value.trim(); if (v) state.groups[d.group] = v; else delete state.groups[d.group]; toast("נשמר ✓"); }
    else if (d.settingStr) { state[d.settingStr] = t.value; }
    else if (d.settingBool) { state[d.settingBool] = t.checked; if (d.settingBool === "calAutoNames") state.calAutoAt = 0; if (d.settingBool === "calWrite" && !t.checked) clearAcceptedBlocks(); }
    else if (d.grade) {
      const [cid, key] = d.grade.split("|");
      const g = (state.grades[cid] = state.grades[cid] || { components: {} });
      g.components = g.components || {};
      const v = t.value === "" ? null : Number(t.value);
      if (key === "_bonus") g.bonus = v; else if (key === "_final") g.final = v; else g.components[key] = v;
    } else if (d.prev) {
      state.previous = Object.assign({}, previous, state.previous, { [d.prev]: t.value === "" ? null : Number(t.value) });
      Object.assign(previous, state.previous);
    } else if (d.setting) { state[d.setting] = Number(t.value); }
    else if (d.import) return importFile(t, d.import);
    else return;
    save();
    render();
  });

  function importFile(input, kind) {
    const f = input.files[0];
    if (!f) return;
    f.text().then((txt) => {
      try {
        if (kind === "data") {
          const json = txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1);
          const parsed = JSON.parse(json);
          if (!parsed.courses || !parsed.semester) throw new Error("חסרים courses או semester");
          state.dataOverride = parsed;
        } else {
          const parsed = JSON.parse(txt);
          for (const k of ["seen", "done", "reviewed", "grades", "tasks", "notes", "previous", "target", "assume", "groups", "weights", "progress"]) if (k in parsed) state[k] = parsed[k];
        }
        save();
        location.reload();
      } catch (err) {
        alert("הקובץ לא נקרא: " + err.message);
      }
    });
  }

  // שיבוץ: הקישור נפתח כרגיל, וכאן רק זוכרים מה שובץ
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-planlink]"), un = e.target.closest("[data-unplan]");
    if (a) { markKnown(a.dataset.planlink); state.planned[a.dataset.planlink] = { date: a.dataset.date, start: a.dataset.start, end: a.dataset.end }; }
    else if (un) delete state.planned[un.dataset.unplan];
    else return;
    setTimeout(() => { save(); render(); }, 0);
  });

  document.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (e.target.id === "askForm") askChat(f.get("q"));
    else if (e.target.id === "addTask") {
      state.tasks.push({
        id: "t" + Date.now(), title: f.get("title"), courseId: f.get("courseId") || null,
        date: f.get("date") || null, time: f.get("time") || null, weight: Number(f.get("weight")) || 0, hours: Number(f.get("hours")) || 0,
      });
      const added = state.tasks[state.tasks.length - 1].id;
      toast(freshItems().some((x) => x.id === added) ? "נוספה ✓ הצעה לשיבוץ מחכה מאחורי הפעמון" : "נוספה ✓");
    } else if (e.target.id === "addNote") {
      (state.notes[summaryCourse] = state.notes[summaryCourse] || []).push({
        session: f.get("session"), title: f.get("title"), date: f.get("date"), link: f.get("link"),
        points: String(f.get("points")).split("\n").map((s) => s.trim()).filter(Boolean),
      });
    }
    save();
    render();
    if (e.target.id === "askForm") { const box = document.querySelector("#askForm input"); box.focus(); window.scrollTo(0, document.body.scrollHeight); }
  });

  document.addEventListener("keydown", (e) => {
    // Enter בשדה כניסה לוחץ על הכפתור הראשי
    if (e.key === "Enter" && /^cloud(Email|Pass|Code)$/.test(e.target.id)) { e.target.parentElement.closest(".login-card, .card").querySelector(".btn[data-cloud]").click(); return; }
    if (e.target.closest("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
    const keys = Object.keys(VIEWS).filter((k) => !VIEWS[k].hidden);
    const i = Number(e.key) - 1;
    if (i >= 0 && i < keys.length) { state.tab = keys[i]; save(); render(); }
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);

  document.addEventListener("pwa-change", () => { if (state.tab === "settings") render(); });

  importMoodleFromHash();
  render();
  cloudInit().catch((err) => { cloud.status = "error"; cloud.error = err.message; render(); });
})();
