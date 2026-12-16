// כתיבת הבלוקים שאושרו ליומן Google ייעודי. הלוגיקה של "מה לכתוב" נמצאת ב-js/logic.js (diffBlockEvents),
// כאן רק ההפעלה מול Google ומול block_events. אפשר להריץ שוב ושוב: אותו בלוק = אותו מזהה אירוע.
// d: { http, supa, env, L, Gcal, now, userId, ctx, sync } – http ו-supa מדומים בבדיקות.

async function run(d) {
  const { http, supa, env, L, Gcal, now, userId } = d;
  const today = L.iso(now);
  const q = `user_id=eq.${userId}`;
  const [acceptedAll, rowsAll] = await Promise.all([
    supa.select("accepted_blocks", `${q}&select=*&date=gte.${today}`),
    supa.select("block_events", `${q}&select=*`),
  ]);
  const enabled = !!(d.ctx.state && d.ctx.state.calWrite === true);
  const rows = rowsAll.filter((r) => r.date >= today);
  // כבוי ואין מה לנקות: אפילו לא פונים ל-Google
  if (!enabled && !rows.length) return { skipped: "off" };
  // סנכרון יומן ישן: לא כותבים כלום, גם לא מוחקים
  const can = L.canWriteBlocks(d.sync, now);
  if (!can.ok) return { skipped: "stale", reason: can.reason };
  if (!env.GOOGLE_WRITE_CALENDAR_ID) throw new Error("חסר GOOGLE_WRITE_CALENDAR_ID (ראי docs/CALENDAR_WRITE_SETUP.he.md)");
  Gcal.assertWriteCalendar(env.GOOGLE_WRITE_CALENDAR_ID, env.GOOGLE_CALENDAR_ID);

  // כבוי עם בלוקים קיימים: מנקים את מה שנכתב. דלוק: מה שאושר, בלי שיעורים שבוטלו.
  const accepted = enabled ? acceptedAll.map((r) => ({
    key: r.block_key, date: r.date, start: r.start_time, end: r.end_time, title: r.title,
    courseId: r.course_id, sessionType: r.session_type, sessionDate: r.session_date,
  })) : [];
  const desired = L.desiredBlocks(accepted, today, d.ctx.data.courses, d.ctx.data.semester);

  const token = await Gcal.accessToken(http, { ...env, GOOGLE_REFRESH_TOKEN: env.GOOGLE_WRITE_REFRESH_TOKEN });
  const cal = env.GOOGLE_WRITE_CALENDAR_ID;
  const remote = {};
  for (const r of rows) remote[r.event_id] = await Gcal.getBlockEvent(http, token, cal, r.event_id, L);
  const diff = L.diffBlockEvents(desired, rows, remote, today);

  const save = [], gone = [];
  const rowOf = (b, eventId, state) => ({ user_id: userId, block_key: b.key, event_id: eventId, date: b.date, start_time: b.start, end_time: b.end, title: b.title, state: state || "ok", updated_at: now.toISOString() });
  const result = { created: 0, updated: 0, deleted: 0, moved: 0, removedByUser: 0, foreign: diff.foreign.length };

  for (const b of diff.create) {
    const how = await Gcal.upsertBlockEvent(http, token, cal, b, b.eventId, L);
    if (how === "foreign") { result.foreign++; continue; }
    save.push(rowOf(b, b.eventId)); result.created++;
  }
  for (const b of diff.update) {
    await Gcal.patchBlockEvent(http, token, cal, b, b.eventId);
    save.push(rowOf(b, b.eventId)); result.updated++;
  }
  for (const x of diff.remove) {
    await Gcal.deleteBlockEvent(http, token, cal, x.eventId);
    gone.push(x.eventId); result.deleted++;
  }
  for (const m of diff.markMoved) {
    save.push(rowOf({ key: m.key, date: m.date || today, start: m.start, end: m.end, title: m.title }, m.eventId, "moved")); result.moved++;
  }
  for (const m of diff.markRemoved) {
    const r = rows.find((x) => x.event_id === m.eventId);
    save.push({ user_id: userId, block_key: r.block_key, event_id: r.event_id, date: r.date, start_time: r.start_time, end_time: r.end_time, title: r.title, state: "removed", updated_at: now.toISOString() });
    result.removedByUser++;
  }
  for (const x of diff.dropRows) gone.push(x.eventId);

  await supa.upsert("block_events", save, "user_id,block_key", "merge");
  if (gone.length) await supa.remove("block_events", `${q}&event_id=in.(${gone.join(",")})`);
  return result;
}

module.exports = { run };
