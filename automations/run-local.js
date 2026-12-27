// מריץ אוטומציה אחת מהמחשב, בלי n8n – לבדיקה מול Supabase האמיתי.
//   node automations/run-local.js upload     מעלה את data/my-semester.js לענן
//   node automations/run-local.js 1-moodle-sync   מריץ workflow (1-moodle-sync / 2-email-changes ...)
const fs = require("fs");
const path = require("path");
const { loadEnv, missingKeys, invalidKeys, setEnvLine, redactCalendarIds, writeNotConfigured } = require("./env.js");
const { makeSupa, recordRun } = require("./lib/common.js");
const L = require("../js/logic.js");
const { runPush } = require("./lib/push.js");
const envPath = path.join(__dirname, ".env");
// בענן (GitHub Actions) אין קובץ .env: ההגדרות מגיעות ממשתני סביבה.
const env = loadEnv(fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "", process.env);
const http = async (o) => {
  // גוף שכבר מחרוזת (למשל טופס של Google) נשלח כמו שהוא. אובייקט נשלח כ-JSON.
  const body = o.body === undefined ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body);
  const res = await fetch(o.url, { method: o.method, headers: o.headers, body });
  const text = await res.text();
  if (!res.ok) throw new Error(redactCalendarIds(`${o.method} ${o.url.split("?")[0]} → HTTP ${res.status}: ${text.slice(0, 300)}`));
  if (o.json === false) return text;
  return text ? JSON.parse(text) : [];
};

async function runPushJob() {
  const webpush = require("web-push"); // מותקנת רק בענן (ובמחשב אם רוצים להריץ ידנית)
  webpush.setVapidDetails("https://aradyaacovi.github.io/student-copilot/", env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const send = (s, payload) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600 });
  const supa = makeSupa(http, env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  const heartbeat = (err) => recordRun(supa, env.USER_ID, "7-push", err, new Date(), L.SYNC_LABEL, L.shortError);
  let out;
  try { out = await runPush({ supa, userId: env.USER_ID, L, send, now: new Date() }); }
  catch (e) { await heartbeat(e.message); throw e; }
  await heartbeat(null);
  console.log("התראות דחיפה →", JSON.stringify(out));
}

(async () => {
  const what = process.argv[2];
  // לפני כל פנייה לרשת, ובלי דופק: כך לא מופיעה אזהרה על משהו שלא הופעל
  if (writeNotConfigured(what, env)) return console.log("כתיבה ליומן לא מוגדרת (אין סודות כתיבה), לא עושה כלום");
  const missing = missingKeys(env, what);
  if (missing.length) throw new Error("חסרות הגדרות: " + missing.join(", ") + " (בקובץ automations/.env או כסוד ב-GitHub)");
  const bad = invalidKeys(env, what);
  if (bad.length) throw new Error("הערך נראה שגוי (כתובת חייבת להתחיל ב-https://, USER_ID הוא 36 תווים): " + bad.join(", "));
  if (what === "upload") {
    global.window = {};
    require("../data/my-semester.js");
    const data = { ...window.SEMESTER_DATA, updated: new Date().toISOString().slice(0, 10) };
    const key = env.SUPABASE_SERVICE_KEY;
    const rows = await http({ method: "POST", url: `${env.SUPABASE_URL}/rest/v1/semester_data?on_conflict=user_id`, json: true,
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
      body: [{ user_id: env.USER_ID, data, updated_at: new Date().toISOString() }] });
    return console.log(`הועלה: ${rows[0].data.courses.length} קורסים, ${rows[0].data.deadlines.length} הגשות ומבחנים`);
  }
  // התראות דחיפה: אין להן workflow של n8n, רק ההרצה הזאת
  if (what === "7-push") return runPushJob();
  const wf = JSON.parse(fs.readFileSync(path.join(__dirname, "workflows", what + ".json"), "utf8"));
  const code = wf.nodes.find((n) => n.type === "n8n-nodes-base.code").parameters.jsCode;
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const supa = makeSupa(http, env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  const heartbeat = (err) => recordRun(supa, env.USER_ID, what, err, new Date(), L.SYNC_LABEL, L.shortError);
  // המייל נקרא מג׳ימייל (IMAP). הספריות מותקנות בענן בלבד, ומעבירים אותן פנימה כדי שהבדיקות ירוצו בלי רשת.
  let mail = null;
  if (what === "2-email-changes") {
    const { fetchNewMail, describeMailError } = require("./fetch-mail.js");
    try {
      mail = await fetchNewMail({ address: env.GMAIL_ADDRESS, password: env.GMAIL_APP_PASSWORD }, { ImapFlow: require("imapflow").ImapFlow, simpleParser: require("mailparser").simpleParser });
    } catch (e) {
      // כשל בהתחברות לג׳ימייל חייב להיות מדווח באפליקציה, לא רק בלוג של GitHub.
      const msg = describeMailError(e);
      await heartbeat(msg);
      throw new Error(msg);
    }
  }
  const inputs = mail ? mail.items : [];
  let out;
  try {
    out = await new AsyncFunction("$env", "$input", code).call({ helpers: { httpRequest: http } }, env, { all: () => inputs });
  } catch (e) {
    if (mail) await mail.close();
    await heartbeat(e.message); // הדופק נרשם גם בכשל, כדי שהאפליקציה תדע ולא תשתוק
    throw e;
  }
  if (mail) await mail.markDone();
  await heartbeat(null);
  // מזהה היומן שנוצר נשמר בקובץ ולא מודפס
  for (const o of out) if (o.json.created_calendar) {
    const text = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
    fs.writeFileSync(envPath, setEnvLine(text, "GOOGLE_WRITE_CALENDAR_ID", o.json.created_calendar));
    o.json.created_calendar = "נשמר ב-automations/.env (GOOGLE_WRITE_CALENDAR_ID)";
  }
  console.log(wf.name, "→", JSON.stringify(out.map((o) => o.json)));
})().catch((e) => { const why = e.cause && (e.cause.code || e.cause.name); // קוד שגיאה בלבד (למשל ENOTFOUND), בלי כתובות וערכים
  console.error("נכשל:", e.message + (why ? " (" + why + ")" : "")); process.exit(1); });
