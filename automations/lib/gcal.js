// סנכרון יומן Google (קריאה בלבד): אסימון גישה, שליפת אירועים והפיכתם לזמן תפוס.
// http = this.helpers.httpRequest מתוך n8n (או פונקציה מדומה בבדיקות). אין כאן גישה ישירה לרשת.
// פרטיות: מבקשים מ-Google שעות וסטטוס. כותרת מתבקשת רק בחיפוש לפי שם קורס, ונשמרת רק כשהיא עצמה מזוהה
// כאירוע של קורס (L.courseOfTitle). מיקומים, תיאורים ומשתתפים לא מגיעים לכאן בכלל.

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const EVENTS_FIELDS = "nextPageToken,items(id,status,transparency,start,end,extendedProperties/private)";
// מהמשתתפים מתבקשים רק "זו אני" והתשובה שלי, בלי שמות וכתובות
const TITLE_FIELDS = "nextPageToken,items(id,summary,organizer/self,attendees(self,responseStatus))";
/** אירוע שלה או שאישרה. הזמנה של מישהו אחר שלא אושרה לא מקבלת כותרת, ולכן גם לא מסתירה מפגש. */
const isHers = (e) => !e.organizer || e.organizer.self === true || (e.attendees || []).some((a) => a.self && a.responseStatus === "accepted");

/** מחליף את אסימון הרענון (שנשמר כסוד) באסימון גישה קצר טווח. */
async function accessToken(http, env) {
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: env.GOOGLE_REFRESH_TOKEN,
    grant_type: "refresh_token",
  }).toString();
  let res;
  try {
    res = await http({ method: "POST", url: TOKEN_URL, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, json: true });
  } catch (e) {
    if (/invalid_grant/.test(e.message)) {
      throw new Error("האישור של Google פג או בוטל. להתחבר מחדש: node tools/google-auth.js (ראי docs/CALENDAR_SETUP.he.md)");
    }
    throw e;
  }
  if (!res || !res.access_token) throw new Error("Google לא החזיר אסימון גישה");
  return res.access_token;
}

/** שולף אירועים בטווח. singleEvents מפרק אירועים חוזרים למופעים בודדים. */
async function fetchEvents(http, token, calendarId, timeMin, timeMax, search, fields) {
  const items = [];
  let pageToken = "";
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({
      singleEvents: "true", orderBy: "startTime", maxResults: "250", timeMin, timeMax, fields: fields || EVENTS_FIELDS,
    });
    if (pageToken) q.set("pageToken", pageToken);
    if (search) q.set("q", search);
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId || "primary")}/events?${q}`;
    const res = await http({ method: "GET", url, headers: { Authorization: "Bearer " + token }, json: true });
    items.push(...((res && res.items) || []));
    pageToken = res && res.nextPageToken;
    if (!pageToken) break;
  }
  return items;
}

const EXAM_TERMS = ["מבחן", "בוחן", "בחינה", "מועד", "exam", "הגנה"];

/** מילת החיפוש לכל קורס. כינוי עם ראשי תיבות ("ניתוח מ״מ") לא יופיע כך ביומן, ולכן מחפשים את המילה הראשונה. */
const studyTerms = (courses) => [...new Set((courses || []).map((c) => String((c && c.short) || "").trim()).filter(Boolean)
  .map((s) => (/["״]/.test(s) ? s.split(/\s+/)[0] : s)))];

/**
 * מסמן בלוקי לימוד (אירוע שמזכיר קורס): זה זמן ללמידה ולא זמן תפוס לתוכנית היומית, אבל לא משבצים עליו משימה נוספת. שיעורים בקמפוס נספרים מקובץ הסמסטר.
 * מבחנים והגנות נשארים תפוסים. עם L, אירוע שהכותרת שלו היא בבירור של קורס מקבל גם title ו-courseId.
 */
async function markStudyBlocks(http, token, calendarId, events, courses, timeMin, timeMax, L) {
  const titles = new Map();
  const ids = async (terms, fields) => {
    const found = new Set();
    for (const t of terms) for (const e of await fetchEvents(http, token, calendarId, timeMin, timeMax, t, fields)) {
      found.add(e.id);
      const courseId = fields && isHers(e) && L.courseOfTitle(e.summary, courses);
      if (courseId) titles.set(e.id, { title: String(e.summary).trim().slice(0, 80), courseId });
    }
    return found;
  };
  const terms = studyTerms(courses);
  if (!terms.length) return events;
  const study = await ids(terms, L ? TITLE_FIELDS : undefined);
  if (!study.size) return events;
  const exams = await ids(EXAM_TERMS);
  return events.map((e) => (study.has(e.id) ? { ...e, ...titles.get(e.id), ...(exams.has(e.id) ? {} : { study: true }) } : e));
}

/** שורות לטבלת calendar_busy: קטעי זמן תפוס לכל יום מ-fromIso ו-days ימים קדימה. */
function busyRows(events, fromIso, days, L) {
  const rows = [];
  let d = L.parseDate(fromIso);
  for (let i = 0; i < days; i++, d = L.addDays(d, 1)) {
    const date = L.iso(d);
    const byTime = new Map(); // שני אירועים באותן שעות הם שורה אחת, ועדיף זו עם הכותרת
    for (const b of L.calendarBusyForDay(events, date)) {
      const row = { date, start_time: (b.study ? "*" : "") + b.start, end_time: b.end, title: b.title || null, course_id: b.courseId || null };
      const key = row.start_time + "|" + row.end_time;
      if (!byTime.has(key) || row.title) byTime.set(key, row);
    }
    rows.push(...byTime.values());
  }
  return rows;
}

// ---------- כתיבה ליומן ייעודי ----------
// ההרשאה היחידה: calendar.app.created. היא נותנת גישה רק ליומנים שהאפליקציה עצמה יצרה (ראי ADR 0005),
// ולכן אי אפשר בכלל לגעת ביומן הראשי. בנוסף, כל אירוע שנכתב מסומן ב-copilot=1, ואנחנו נוגעים רק באירועים כאלה.
const TZ = "Asia/Jerusalem";
/**
 * כותבים רק ליומן משני (ייעודי). primary, כתובת מייל (היומן הראשי) ויומן הקריאה נדחים, גם אם ההרשאה בטעות רחבה.
 * ההודעה לא כוללת את המזהה, כדי שלא יגיע ללוג.
 */
function assertWriteCalendar(calendarId, readCalendarId) {
  const id = String(calendarId || "").trim().toLowerCase();
  const read = String(readCalendarId || "").trim().toLowerCase();
  if (!/^[^@\s/]+@group\.calendar\.google\.com$/.test(id) || id === read) {
    throw new Error("GOOGLE_WRITE_CALENDAR_ID חייב להיות היומן הייעודי שהאפליקציה יצרה, ולא היומן הראשי או יומן הקריאה");
  }
}
// כל קריאה שנוגעת באירועים ביומן הכתיבה עוברת כאן
function calUrl(calendarId, tail) {
  assertWriteCalendar(calendarId);
  return `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}${tail || ""}`;
}
const GET_FIELDS = "id,status,start,end,extendedProperties/private";
const httpStatus = (e) => { const m = /HTTP (\d{3})/.exec((e && e.message) || ""); return m ? Number(m[1]) : 0; };

/** יוצר יומן ייעודי חדש. פעם אחת בלבד, ביד. מחזיר את המזהה שלו. */
async function createCalendar(http, token, summary) {
  const res = await http({ method: "POST", url: "https://www.googleapis.com/calendar/v3/calendars", headers: { Authorization: "Bearer " + token }, body: { summary, timeZone: TZ }, json: true });
  if (!res || !res.id) throw new Error("Google לא החזיר מזהה ליומן החדש");
  return res.id;
}

/** גוף האירוע. השעות בשעון קיר עם אזור זמן, כדי שמעבר שעון חורף וקיץ יעבוד. */
function eventBody(block, eventId) {
  return {
    id: eventId, summary: block.title,
    start: { dateTime: `${block.date}T${block.start}:00`, timeZone: TZ },
    end: { dateTime: `${block.date}T${block.end}:00`, timeZone: TZ },
    reminders: { useDefault: false },
    extendedProperties: { private: { copilot: "1", blockKey: block.key } },
  };
}

/** מצב אירוע ב-Google: exists (קיים ולא בוטל), ours (נכתב על ידינו), ואם קיים – התאריך והשעות בשעון קיר. */
async function getBlockEvent(http, token, calendarId, eventId, L) {
  let ev;
  try {
    ev = await http({ method: "GET", url: calUrl(calendarId, `/events/${eventId}?fields=${encodeURIComponent(GET_FIELDS)}`), headers: { Authorization: "Bearer " + token }, json: true });
  } catch (e) {
    if ([404, 410].includes(httpStatus(e))) return { exists: false };
    throw e;
  }
  if (!ev || ev.status === "cancelled") return { exists: false };
  const ours = !!(ev.extendedProperties && ev.extendedProperties.private && ev.extendedProperties.private.copilot === "1");
  if (!ev.start || !ev.start.dateTime || !ev.end || !ev.end.dateTime) return { exists: true, ours, date: "", start: "", end: "" };
  const s = L.wallClock(ev.start.dateTime), f = L.wallClock(ev.end.dateTime);
  return { exists: true, ours, date: s.date, start: L.hhmm(s.min), end: L.hhmm(f.min) };
}

/** כתיבה חוזרת: יוצר, ואם המזהה כבר קיים (409, למשל אירוע שנמחק ונוצר שוב) מעדכן אותו וגם מחזיר אותו לפעיל. */
async function upsertBlockEvent(http, token, calendarId, block, eventId, L) {
  const body = eventBody(block, eventId);
  const headers = { Authorization: "Bearer " + token };
  try {
    await http({ method: "POST", url: calUrl(calendarId, "/events"), headers, body, json: true });
    return "created";
  } catch (e) {
    if (httpStatus(e) !== 409) throw e;
  }
  const cur = await getBlockEvent(http, token, calendarId, eventId, L);
  if (cur.exists && !cur.ours) return "foreign"; // לא שלנו: לא נוגעים
  const { id, ...patch } = body;
  await http({ method: "PATCH", url: calUrl(calendarId, `/events/${eventId}`), headers, body: { ...patch, status: "confirmed" }, json: true });
  return "updated";
}

async function patchBlockEvent(http, token, calendarId, block, eventId) {
  const { id, ...patch } = eventBody(block, eventId);
  await http({ method: "PATCH", url: calUrl(calendarId, `/events/${eventId}`), headers: { Authorization: "Bearer " + token }, body: patch, json: true });
}

async function deleteBlockEvent(http, token, calendarId, eventId) {
  try {
    await http({ method: "DELETE", url: calUrl(calendarId, `/events/${eventId}`), headers: { Authorization: "Bearer " + token }, json: true });
  } catch (e) {
    if (![404, 410].includes(httpStatus(e))) throw e; // כבר נמחק: זה בסדר
  }
}

module.exports = { accessToken, fetchEvents, busyRows, studyTerms, markStudyBlocks, TOKEN_URL, createCalendar, assertWriteCalendar, eventBody, getBlockEvent, upsertBlockEvent, patchBlockEvent, deleteBlockEvent };
