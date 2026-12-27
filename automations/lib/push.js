// שליחת התראות הדחיפה. מה דחוף נקבע ב-L.pushPlan; כאן רק קוראים, שולחים ורושמים מה נשלח.
// send(row, payload) מגיע מבחוץ (web-push בענן, פונקציה מדומה בבדיקות).
const { loadContext } = require("./common.js");

const KEEP_DAYS = 7; // כמה זמן זוכרים מה כבר נשלח

async function runPush({ supa, userId, L, send, now }) {
  const subs = await supa.select("push_subscriptions", `user_id=eq.${userId}&select=*`);
  const result = { devices: subs.length, sent: 0, removed: 0 };
  if (!subs.length) return result;
  const ctx = await loadContext(supa, userId, L);
  const wall = { date: L.iso(now), time: now.toTimeString().slice(0, 5) };
  const cutoff = L.iso(new Date(now.getTime() - KEEP_DAYS * 86400000));
  let failed = null;
  for (const s of subs) {
    const where = `user_id=eq.${userId}&endpoint=eq.${encodeURIComponent(s.endpoint)}`;
    const log = (s.sent || []).filter((x) => x.day >= cutoff);
    const plan = L.pushPlan({ data: ctx.data, changes: ctx.changes, done: ctx.state.done, sent: log, now: wall, prefs: s.prefs });
    for (const m of plan) {
      try {
        await send(s, JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.key }));
      } catch (e) {
        // 404/410: המנוי כבר לא קיים (הוסר מהטלפון או שנותק בלי רשת)
        if (e.statusCode === 404 || e.statusCode === 410) { await supa.remove("push_subscriptions", where); result.removed++; }
        else failed = e;
        break;
      }
      log.push({ key: m.key, day: wall.date });
      await supa.update("push_subscriptions", where, { sent: log }); // מיד, כדי שכשל בהמשך לא ישלח פעמיים
      result.sent++;
    }
  }
  // בלי הכתובת ובלי גוף התשובה: הם מזהים את המכשיר
  if (failed) throw new Error(`שליחת הדחיפה נכשלה (HTTP ${failed.statusCode || "?"})`);
  return result;
}

module.exports = { runPush };
