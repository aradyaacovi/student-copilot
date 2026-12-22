/*
 * Portfolio graphics: PNG images and a LinkedIn carousel (PDF), in English and Hebrew.
 *
 *   node tools/graphics.js            writes docs/portfolio/graphics/{en,he}/*
 *
 * Each graphic is plain HTML rendered by a headless Chrome or Edge over the DevTools protocol
 * (same approach as tools/shots.js). App screenshots come from docs/screenshots (demo data only).
 * Numbers are facts taken from the repository; change them here when they change.
 */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "docs", "portfolio", "graphics");
const url = (p) => "file:///" + encodeURI(path.join(ROOT, p).replace(/\\/g, "/"));
const SHOT = (n) => url("docs/screenshots/" + n + ".png");

// ---------- facts ----------
const FACTS = { tests: 219, lighthouse: "57 / 88 / 93", demo: "aradyaacovi.github.io/student-copilot", repo: "github.com/aradyaacovi/student-copilot" };
const COURSE = ["#ff2d6f", "#6d5bd0", "#1f9e8a", "#f5a524", "#2f54eb"];

// ---------- text, per language ----------
const T = {
  en: {
    dir: "ltr", font: `"Rubik","Space Grotesk",sans-serif`,
    name: "Student Copilot", q: "What should I work on right now?",
    tag: "A semester command center", chips: ["4 tabs", "1 task on screen", "a plan sized to free hours"],
    kicker: "CASE STUDY", kicker2: "RIGHT NOW",
    s1sub: "Building a tool that answers one question.",
    s2t: "Everything I needed was in four places", s2items: ["Course site", "Calendar", "Email", "My head"], s2b: "A long task list adds pressure. It does not say what to do next.",
    s3t: "My first version showed everything", s3before: "8 tabs", s3b: "Overwhelming. So I started over from one question.", s3after: "Now: 4 tabs and one task on screen", tabs: ["Today", "Calendar", "Tasks", "Courses"],
    s4k: "Decision 1", s4t: "One task, with the reason", s4b: "Not a list. One thing to do now, and a line saying why.",
    s5k: "Decision 2", s5t: "A model may read the email. Code decides.", s5steps: ["Email arrives", "Its content is extracted", "Code checks the real timetable", "Applied, or I approve"], s5b: "An email is data, never instructions.",
    s6k: "How it picks", s6t: "One function ranks everything", s6steps: [["Estimate effort", "A 20% project is about 10 hours"], ["Find the start-by date", "Due date minus the days that effort needs"], ["Rank by slack", "Ties go to the bigger grade weight"], ["Fill today's free hours", "At most 2 hours per item"]],
    s7k: "Under the hood", s7t: "One logic file, two places", s7b: `${FACTS.tests} automated tests run in CI.`,
    s8t: "What is measured, and what is not", m: "Measured", nm: "Not measured yet",
    mlist: [`${FACTS.tests} automated tests pass in CI`, "Lighthouse on the demo, 28 Nov: performance 57 mobile, 88 desktop; accessibility 93"],
    nmlist: ["Time until I know what to do", "Share of days the plan was completed", "Whether other students have this problem"],
    status: "Status: not in daily use yet.",
    s9t: "Try the demo. Tell me what is wrong with it.", s9b: "Are you a student juggling several courses? I would like 15 minutes: how do you decide what to do first?", s9c: "Live demo and code", s9note: "Demo data, interface in Hebrew.",
    arch: { title: "How it fits together", browser: "Browser", views: "app.js · views and events", logic: "logic.js · pure functions", cal: "FullCalendar · bundled", db: "Supabase", dbs: "Postgres with row-level security", auth: "Auth", gh: "GitHub Actions", wf: ["Moodle sync", "Email changes", "Calendar sync"], src: ["Moodle iCal feed", "Gmail (IMAP)", "Google Calendar, read-only"], ai: "Claude API (optional)", same: "the same logic.js", keyA: "publishable key + user token", keyB: "secret key, server side", hb: "heartbeat: the app warns when a sync is late" },
    pri: { title: "How the plan is built", ex: "Example", exs: ["20% project", "~10 hours", "start 10 days before the due date", "slack 0 days: first", "2 hours today"], foot: "Each item carries a one-line reason, so the order can be explained." },
    ba: { before: "First version", after: "Now", b1: "8 tabs, everything visible", a1: "4 tabs, one task" },
    screens: { title: "The screens", items: ["Today", "Tasks", "On a phone"] },
    scoreT: "Honest scorecard",
  },
  he: {
    dir: "rtl", font: `"Rubik",sans-serif`,
    name: "Student Copilot", q: "מה עושים עכשיו?",
    tag: "מרכז שליטה לסמסטר", chips: ["4 לשוניות", "משימה אחת על המסך", "תוכנית לפי השעות הפנויות"],
    kicker: "מקרה בוחן", kicker2: "עכשיו",
    s1sub: "בניית כלי שעונה על שאלה אחת.",
    s2t: "כל מה שהייתי צריכה היה בארבעה מקומות", s2items: ["אתר הקורס", "היומן", "המייל", "הראש שלי"], s2b: "רשימת משימות ארוכה מוסיפה לחץ. היא לא אומרת מה לעשות עכשיו.",
    s3t: "הגרסה הראשונה הציגה הכול", s3before: "8 לשוניות", s3b: "זה היה מציף. אז התחלתי מחדש משאלה אחת.", s3after: "היום: 4 לשוניות ומשימה אחת על המסך", tabs: ["היום", "יומן", "מטלות", "קורסים"],
    s4k: "החלטה 1", s4t: "משימה אחת, עם הסיבה", s4b: "לא רשימה. דבר אחד לעשות עכשיו, ושורה שמסבירה למה.",
    s5k: "החלטה 2", s5t: "מודל יכול לקרוא את המייל. הקוד מחליט.", s5steps: ["מגיע מייל", "מחלצים ממנו את התוכן", "הקוד בודק מול המערכת האמיתית", "מוחל, או שאני מאשרת"], s5b: "מייל הוא מידע, אף פעם לא הוראה.",
    s6k: "איך זה בוחר", s6t: "פונקציה אחת מדרגת הכול", s6steps: [["מעריכים מאמץ", "עבודה של 20% היא בערך 10 שעות"], ["מוצאים מתי להתחיל", "תאריך ההגשה פחות הימים שהמאמץ דורש"], ["מדרגים לפי מרווח", "בשוויון, המשקל בציון מכריע"], ["ממלאים את השעות הפנויות", "עד שעתיים לכל משימה"]],
    s7k: "מתחת למכסה", s7t: "קובץ לוגיקה אחד, בשני מקומות", s7b: `${FACTS.tests} בדיקות אוטומטיות רצות בכל שינוי.`,
    s8t: "מה נמדד ומה עדיין לא", m: "נמדד", nm: "עוד לא נמדד",
    mlist: [`${FACTS.tests} בדיקות אוטומטיות עוברות`, "בדיקת איכות אוטומטית על ההדגמה, 28.11: ביצועים 57 בנייד ו-88 במחשב, נגישות 93"],
    nmlist: ["הזמן עד שאני יודעת מה לעשות", "באיזה אחוז מהימים התוכנית בוצעה", "האם לסטודנטיות אחרות יש אותה בעיה"],
    status: "מצב: עוד לא בשימוש יומיומי.",
    s9t: "נסו את ההדגמה, ותגידו לי מה לא עובד.", s9b: "את סטודנטית שמנהלת כמה קורסים במקביל? אשמח ל-15 דקות: איך את מחליטה מה לעשות קודם?", s9c: "הדגמה חיה וקוד", s9note: "נתוני הדגמה. הממשק בעברית.",
    arch: { title: "איך זה מתחבר", browser: "הדפדפן", views: "מסכים ואירועים", logic: "פונקציות טהורות", cal: "ספריית היומן, בתוך הפרויקט", db: "Supabase", dbs: "מסד נתונים עם הרשאות לפי שורה", auth: "התחברות", gh: "GitHub Actions", wf: ["סנכרון הקורסים", "שינויים מהמייל", "סנכרון יומן"], src: ["פיד לוח השנה של מודל", "Gmail (IMAP)", "יומן גוגל, קריאה בלבד"], ai: "מודל שפה (אופציונלי)", same: "אותו קובץ לוגיקה", keyA: "מפתח ציבורי + אסימון משתמשת", keyB: "מפתח סודי, בצד השרת", hb: "פעימת חיים: האפליקציה מתריעה כשסנכרון מתאחר" },
    pri: { title: "איך נבנית התוכנית", ex: "דוגמה", exs: ["עבודה של 20%", "~10 שעות", "מתחילים 10 ימים לפני ההגשה", "מרווח 0 ימים: ראשונה", "שעתיים היום"], foot: "לכל פריט יש שורת הסבר אחת, כך שאפשר להסביר את הסדר." },
    ba: { before: "הגרסה הראשונה", after: "היום", b1: "8 לשוניות, הכול גלוי", a1: "4 לשוניות, משימה אחת" },
    screens: { title: "המסכים", items: ["היום", "מטלות", "בטלפון"] },
    scoreT: "כרטיס ציונים כן",
  },
};

// ---------- building blocks ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const logoSvg = (h = 80) => `<svg height="${h}" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#17151f" stroke="#3a3648" stroke-width="10"/>${COURSE.map((c, i) => `<rect x="${98 + i * 66}" y="${118 + i * 22}" width="52" height="${276 - i * 20}" rx="26" fill="${c}"/>`).join("")}</svg>`;
const bars = (w = 120) => `<div style="display:flex;gap:${w / 12}px;align-items:flex-end;height:${w * 0.5}px">${COURSE.map((c, i) => `<i style="display:block;width:${w / 7}px;height:${w * (0.5 - i * 0.05)}px;border-radius:99px;background:${c}"></i>`).join("")}</div>`;
const browser = (img, w, extra = "") => `<div style="width:${w}px;border-radius:18px;overflow:hidden;background:#fff;box-shadow:0 30px 80px rgba(0,0,0,.35),0 0 0 1px rgba(0,0,0,.08);${extra}">
  <div style="height:${Math.round(w * 0.028)}px;background:#ebe8e3;display:flex;align-items:center;gap:6px;padding:0 14px;direction:ltr">${["#ff5f57", "#febc2e", "#28c840"].map((c) => `<i style="width:${Math.round(w * 0.011)}px;height:${Math.round(w * 0.011)}px;border-radius:50%;background:${c}"></i>`).join("")}</div>
  <img src="${img}" style="display:block;width:100%"></div>`;
const phone = (img, w, extra = "") => `<div style="width:${w}px;border-radius:${w * 0.14}px;padding:${w * 0.03}px;background:#17151f;box-shadow:0 30px 80px rgba(0,0,0,.35);${extra}"><img src="${img}" style="display:block;width:100%;border-radius:${w * 0.11}px"></div>`;
const wrap = (l, w, h, bg, body, css = "") => `<!doctype html><html lang="${l}" dir="${T[l].dir}"><head><meta charset="utf-8"><style>
@font-face{font-family:"Rubik";font-weight:300 900;src:url(${url("fonts/rubik-hebrew.woff2")});unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F}
@font-face{font-family:"Rubik";font-weight:300 900;src:url(${url("fonts/rubik-latin.woff2")});unicode-range:U+0000-00FF,U+0131,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212}
@font-face{font-family:"Space Grotesk";font-weight:300 700;src:url(${url("fonts/space-grotesk-latin.woff2")});unicode-range:U+0000-00FF}
*{box-sizing:border-box;margin:0}body{font-family:${T[l].font};color:#f2eee8;-webkit-font-smoothing:antialiased}
.cv{width:${w}px;height:${h}px;background:${bg};position:relative;overflow:hidden}
.cv::before,.slide::before{content:"";position:absolute;top:0;left:0;right:0;height:10px;z-index:5;background:linear-gradient(90deg,#ff2d6f 0 20%,#6d5bd0 20% 40%,#1f9e8a 40% 60%,#f5a524 60% 80%,#2f54eb 80% 100%)}
.dark{color:#f2eee8}.k{font-weight:700;letter-spacing:${l === "en" ? ".14em" : "0"};color:#ff2d6f;text-transform:uppercase}
.pill{display:inline-block;border-radius:99px;padding:10px 22px;font-weight:600}
${css}</style></head><body>${body}</body></html>`;
const BG_D = "#0f0e14", BG_L = "#0f0e14";

const GREEN = "linear-gradient(160deg,#322a52,#1c1927)";
const focus = (css, inner) => `<div style="background:${GREEN};color:#fff;border:2px solid #3a3350;border-top:10px solid #ff2d6f;border-radius:44px;${css}">${inner}</div>`;
const card = (css, inner) => `<div style="background:#1c1927;border:1px solid #2e2a3c;border-radius:30px;${css}">${inner}</div>`;
const outline = (s, size) => `<span class="pill" style="font-size:${size}px;border:2px solid rgba(255,255,255,.7);color:#fff;padding:${size * 0.3}px ${size * 0.8}px">${esc(s)}</span>`;
const rail = (h, s, side = "left") => `<div style="position:absolute;top:0;bottom:0;${side}:0;width:${96 * s}px;background:#17151f;border-${side=="left"?"right":"left"}:1px solid #2e2a3c;display:flex;flex-direction:column;align-items:center;padding-top:${34 * s}px;gap:${20 * s}px">${logoSvg(54 * s)}${COURSE.map((c) => `<i style="display:block;width:${34 * s}px;height:${8 * s}px;border-radius:9px;background:${c}"></i>`).join("")}</div>`;

// ---------- single graphics ----------
function social(l, w, h) {
  const t = T[l], s = w / 1280, rtl = t.dir === "rtl";
  return wrap(l, w, h, BG_L, `<div class="cv" dir="ltr">
    ${rail(h, s, rtl ? "right" : "left")}
    <div style="position:absolute;left:${rtl ? 0 : 96 * s}px;right:${rtl ? 96 * s : 0}px;top:0;bottom:0;direction:${t.dir}">
      ${focus(`position:absolute;${rtl ? "right" : "left"}:${44 * s}px;top:${44 * s}px;bottom:${44 * s}px;width:${560 * s}px;padding:${44 * s}px;border-radius:${36 * s}px;display:flex;flex-direction:column`, `
        <div style="font-size:${22 * s}px;font-weight:700;letter-spacing:${rtl ? 0 : ".14em"};opacity:.85">${esc(t.kicker2)}</div>
        <div style="font-weight:800;font-size:${(rtl ? 70 : 62) * s}px;line-height:1.08;margin-top:${20 * s}px">${esc(t.q)}</div>
        <div style="font-size:${26 * s}px;opacity:.9;margin-top:${18 * s}px">${esc(t.tag)}</div>
        <div style="margin-top:auto;display:flex;gap:${10 * s}px;flex-wrap:wrap">${t.chips.map((c) => outline(c, 20 * s)).join("")}</div>`)}
      <div style="position:absolute;${rtl ? "left" : "right"}:${-120 * s}px;top:${70 * s}px;direction:ltr">${browser(SHOT("today"), 640 * s)}</div>
      <div style="position:absolute;${rtl ? "left" : "right"}:${330 * s}px;bottom:${-70 * s}px;direction:ltr">${phone(SHOT("mobile"), 210 * s)}</div>
    </div></div>`);
}

function beforeAfter(l) {
  const t = T[l];
  const tabs = (n, names) => Array.from({ length: n }, (_, i) => `<div style="height:62px;border-radius:14px;background:${names ? "#fff" : "#2a2735"};border:2px solid ${names ? COURSE[i] : "#3a3648"};display:flex;align-items:center;padding:0 22px;font-weight:700;font-size:28px;color:#f2eee8">${names ? esc(names[i]) : ""}</div>`).join("");
  return wrap(l, 1600, 900, BG_L, `<div class="cv" style="padding:70px 90px">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:70px;height:100%">
      ${card("padding:50px;display:flex;flex-direction:column", `
        <div class="k" style="font-size:24px">${esc(t.ba.before)}</div>
        <div style="font-size:96px;font-weight:800;line-height:1;margin:18px 0">${esc(t.s3before)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px">${tabs(8)}</div>
        <div style="margin-top:auto;font-size:30px;color:#a8a3b5">${esc(t.ba.b1)}</div>`)}
      ${focus("padding:50px;display:flex;flex-direction:column", `
        <div style="font-size:24px;font-weight:700;letter-spacing:${t.dir === "rtl" ? 0 : ".14em"};text-transform:uppercase;opacity:.85">${esc(t.ba.after)}</div>
        <div style="font-size:96px;font-weight:800;line-height:1;margin:18px 0">${esc(t.tabs.length + (l === "en" ? " tabs" : " לשוניות"))}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px">${t.tabs.map((x) => `<div style="height:62px;border-radius:14px;border:2px solid rgba(255,255,255,.7);display:flex;align-items:center;padding:0 22px;font-weight:700;font-size:28px">${esc(x)}</div>`).join("")}</div>
        <div style="margin-top:22px;border-radius:20px;background:#f2eee8;color:#17151f;padding:22px 28px;font-size:30px;font-weight:700">${esc(t.s4t)}</div>
        <div style="margin-top:auto;font-size:30px;opacity:.9">${esc(t.ba.a1)}</div>`)}
    </div></div>`);
}

function architecture(l) {
  const t = T[l], a = t.arch;
  const box = (x, y, w, h, stroke, dash) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="26" fill="#1c1927" stroke="${stroke}" stroke-width="3" ${dash ? 'stroke-dasharray="10 8"' : ""}/>`;
  const txt = (x, y, s, size = 28, w = 500, fill = "#f2eee8") => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${fill}" text-anchor="middle">${esc(s)}</text>`;
  const row = (x, y, w, s, c, size = 26) => `<rect x="${x}" y="${y}" width="${w}" height="64" rx="16" fill="#1c1927" stroke="${c}" stroke-width="3"/>${txt(x + w / 2, y + 41, s, size, 600)}`;
  const arrow = (x1, y1, x2, y2, c = "#f2eee8", dash, both) => `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${c}" stroke-width="4" fill="none" marker-end="url(#ar)" ${both ? 'marker-start="url(#al)"' : ""} ${dash ? 'stroke-dasharray="10 8"' : ""}/>`;
  const svg = `<svg width="1600" height="900" viewBox="0 0 1600 900" direction="ltr" style="font-family:${t.font}">
  <defs><marker id="ar" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="14" refY="8" orient="auto"><path d="M0 0L16 8L0 16z" fill="#f2eee8"/></marker><marker id="al" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="2" refY="8" orient="auto-start-reverse"><path d="M0 0L16 8L0 16z" fill="#f2eee8"/></marker></defs>
  ${txt(800, 78, a.title, 46, 800)}
  ${box(40, 130, 440, 560, COURSE[4])}${txt(260, 185, a.browser, 34, 800)}
  ${row(80, 225, 360, a.views, COURSE[1], 24)}${row(80, 315, 360, a.logic, COURSE[0], 24)}${row(80, 405, 360, a.cal, COURSE[3], 24)}${txt(260, 520, "PWA", 26, 600, "#a8a3b5")}
  ${box(580, 130, 440, 300, COURSE[2])}${txt(800, 185, a.db, 34, 800)}${row(620, 225, 360, a.dbs, COURSE[2], 21)}${row(620, 315, 360, a.auth, COURSE[2])}
  ${box(1120, 130, 440, 560, COURSE[0])}${txt(1340, 185, a.gh, 34, 800)}
  ${a.wf.map((s, i) => row(1160, 225 + i * 90, 360, s, COURSE[0])).join("")}${row(1160, 515, 360, "logic.js", COURSE[0])}
  ${box(1120, 750, 440, 70, "#9a96a6", true)}${txt(1340, 795, a.ai, 25, 600, "#a8a3b5")}
  ${arrow(480, 270, 580, 270, "#f2eee8", false, true)}${arrow(1120, 345, 1020, 345)}${arrow(1440, 690, 1440, 750, "#9a96a6", true)}
  <path d="M260 690 V725 H1240 V690" fill="none" stroke="#ff2d6f" stroke-width="4" stroke-dasharray="12 10"/>
  ${txt(740, 712, a.same, 26, 700, "#ff2d6f")}
  ${txt(800, 490, "↔  " + a.keyA, 22, 500, "#a8a3b5")}${txt(800, 530, "→  " + a.keyB, 22, 500, "#a8a3b5")}${txt(800, 590, a.hb, 22, 500, "#a8a3b5")}
  </svg>`;
  const srcs = `<div style="position:absolute;left:40px;right:660px;bottom:34px;display:flex;gap:14px;flex-wrap:wrap;justify-content:flex-start;direction:ltr">${a.src.map((s, i) => `<span class="pill" style="font-size:22px;padding:8px 18px;background:#1c1927;border:3px solid ${COURSE[3 - i % 2]}">${esc(s)}</span>`).join("")}</div>`;
  return wrap(l, 1600, 900, BG_L, `<div class="cv">${svg}${srcs}</div>`);
}

function prioritization(l) {
  const t = T[l], p = t.pri;
  return wrap(l, 1600, 900, BG_L, `<div class="cv" style="padding:60px 90px">
    <div style="font-size:50px;font-weight:800">${esc(p.title)}</div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:26px;margin-top:44px">${t.s6steps.map(([h, b], i) => `<div style="background:#1c1927;border-radius:28px;padding:34px 30px;border:1px solid #2e2a3c;border-top:10px solid ${COURSE[i]};height:330px">
      <div style="font-size:64px;font-weight:800;color:${COURSE[i]}">${i + 1}</div><div style="font-size:33px;font-weight:700;margin-top:6px;line-height:1.15">${esc(h)}</div><div style="font-size:25px;color:#a8a3b5;margin-top:14px;line-height:1.3">${esc(b)}</div></div>`).join("")}</div>
    <div style="margin-top:40px;background:#17151f;color:#f2eee8;border-radius:28px;padding:30px 36px;display:flex;align-items:center;gap:16px;flex-wrap:wrap">
      <span class="k" style="font-size:22px">${esc(p.ex)}</span>${p.exs.map((x, i) => `<span class="pill" style="font-size:25px;background:${COURSE[i % 5]}33;border:2px solid ${COURSE[i % 5]}">${esc(x)}</span>`).join("")}</div>
    <div style="margin-top:26px;font-size:28px;color:#a8a3b5">${esc(p.foot)}</div></div>`);
}

function screens(l) {
  const t = T[l];
  const lab = (s) => `<div style="margin-top:16px;font-size:30px;font-weight:700;text-align:center">${esc(s)}</div>`;
  return wrap(l, 1600, 900, "#2a2735", `<div class="cv" style="padding:50px 70px">
    <div style="font-size:48px;font-weight:800">${esc(t.screens.title)}</div>
    <div style="display:flex;gap:48px;align-items:flex-start;margin-top:36px;direction:ltr">
      <div style="width:560px">${browser(SHOT("today"), 560)}${lab(t.screens.items[0])}</div>
      <div style="width:560px">${browser(SHOT("tasks"), 560)}${lab(t.screens.items[1])}</div>
      <div style="width:300px;margin-top:-6px">${phone(SHOT("mobile"), 300)}${lab(t.screens.items[2])}</div></div></div>`);
}

function scorecard(l, w = 1200, h = 627) {
  const t = T[l], s = w / 1200;
  const list = (items, c, mark) => items.map((x) => `<div style="display:flex;gap:${14 * s}px;align-items:flex-start;margin-top:${16 * s}px;font-size:${25 * s}px;line-height:1.25"><b style="color:${c};font-size:${30 * s}px;line-height:1">${mark}</b><span>${esc(x)}</span></div>`).join("");
  return wrap(l, w, h, BG_L, `<div class="cv" style="padding:${48 * s}px ${60 * s}px">
    <div style="display:flex;align-items:center;gap:${16 * s}px">${logoSvg(54 * s)}<div style="font-size:${38 * s}px;font-weight:800">${esc(t.s8t)}</div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:${30 * s}px;margin-top:${28 * s}px">
      <div style="background:#1c1927;border-radius:${26 * s}px;padding:${28 * s}px;border-top:${10 * s}px solid #1f9e8a"><div class="k" style="font-size:${22 * s}px;color:#1f9e8a">${esc(t.m)}</div>${list(t.mlist, "#1f9e8a", "✓")}</div>
      <div style="background:#1c1927;border-radius:${26 * s}px;padding:${28 * s}px;border-top:${10 * s}px solid #f5a524"><div class="k" style="font-size:${22 * s}px;color:#d98c00">${esc(t.nm)}</div>${list(t.nmlist, "#d98c00", "?")}</div></div>
    <div style="margin-top:${24 * s}px;font-size:${24 * s}px;color:#a8a3b5;font-weight:600">${esc(t.status)}</div></div>`);
}

// ---------- carousel ----------
function slides(l) {
  const t = T[l], W = 1080, H = 1350, rtl = t.dir === "rtl", side = rtl ? "right" : "left", other = rtl ? "left" : "right";
  const S = (body, n, bare) => `<section class="slide" style="width:${W}px;height:${H}px;background:${BG_L};position:relative;overflow:hidden;page-break-after:always;padding:90px 80px">${body}
    <div style="position:absolute;bottom:44px;${other}:70px;font-size:26px;color:#9a96a6;font-family:'Space Grotesk';direction:ltr">${n}/9</div>
    ${bare ? "" : `<div style="position:absolute;bottom:34px;${side}:70px;display:flex;align-items:center;gap:12px;font:700 26px 'Space Grotesk';color:#a8a3b5">${logoSvg(40)}${t.name}</div>`}</section>`;
  const K = (s) => `<div class="k" style="font-size:30px;margin-bottom:14px">${esc(s)}</div>`;
  const H1 = (s, size = 76) => `<div style="font-size:${size}px;font-weight:800;line-height:1.08">${esc(s)}</div>`;
  const P = (s, c = "#a8a3b5", size = 38) => `<div style="font-size:${size}px;line-height:1.3;color:${c};margin-top:30px">${esc(s)}</div>`;
  const stripe = (i) => `border-${side}:14px solid ${COURSE[i % 5]}`;
  const out = [];
  out.push(S(`${focus("height:960px;padding:70px 64px;display:flex;flex-direction:column;border-radius:56px", `
      <div style="font-size:30px;font-weight:700;letter-spacing:${rtl ? 0 : ".14em"};opacity:.85">${esc(t.kicker2)}</div>
      <div style="font-weight:800;font-size:${rtl ? 128 : 116}px;line-height:1.04;margin-top:34px">${esc(t.q)}</div>
      <div style="font-size:44px;opacity:.92;margin-top:34px;line-height:1.25">${esc(t.s1sub)}</div>
      <div style="margin-top:auto;display:flex;gap:12px;flex-wrap:wrap">${t.chips.map((c) => outline(c, 30)).join("")}</div>`)}
    <div style="margin-top:44px;display:flex;align-items:center;gap:26px">${logoSvg(110)}<div><div style="font:700 52px 'Space Grotesk'">${t.name}</div><div style="font-size:30px;color:#a8a3b5;margin-top:4px">${esc(t.tag)}</div></div></div>`, 1, true));
  out.push(S(`${H1(t.s2t)}<div style="display:grid;grid-template-columns:1fr 1fr;gap:26px;margin-top:70px">${t.s2items.map((x, i) => card(`${stripe(i)};padding:46px 36px;font-size:46px;font-weight:700;height:220px`, esc(x))).join("")}</div>${P(t.s2b, "#f2eee8", 44)}`, 2));
  out.push(S(`${H1(t.s3t, 70)}
    ${card("margin-top:44px;padding:40px", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px">${Array.from({ length: 8 }, () => `<div style="height:92px;border-radius:14px;background:#2a2735;border:2px solid #3a3648"></div>`).join("")}</div><div style="font-size:150px;font-weight:800;margin-top:22px;line-height:1">${esc(t.s3before)}</div><div style="font-size:36px;color:#a8a3b5;margin-top:10px">${esc(t.s3b)}</div>`)}
    ${focus("margin-top:34px;padding:44px", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px">${t.tabs.map((x) => `<div style="border-radius:14px;border:2px solid rgba(255,255,255,.7);padding:30px 6px;text-align:center;font-weight:700;font-size:34px">${esc(x)}</div>`).join("")}</div><div style="font-size:56px;font-weight:800;margin-top:30px;line-height:1.15">${esc(t.s3after)}</div>`)}`, 3));
  out.push(S(`${K(t.s4k)}${H1(t.s4t, 74)}${P(t.s4b)}<div style="position:absolute;bottom:-170px;left:50%;transform:translateX(-50%);direction:ltr">${phone(SHOT("mobile"), 400)}</div>`, 4));
  out.push(S(`${K(t.s5k)}${H1(t.s5t, 66)}<div style="margin-top:50px;display:flex;flex-direction:column;gap:18px">${t.s5steps.map((x, i) => card(`${stripe(i)};padding:30px 34px;display:flex;align-items:center;gap:26px;font-size:40px;font-weight:600`, `<b style="color:${COURSE[i]};font-size:54px">${i + 1}</b>${esc(x)}`)).join("")}</div>${P(t.s5b, "#f2eee8", 40)}`, 5));
  out.push(S(`${K(t.s6k)}${H1(t.s6t, 70)}<div style="margin-top:50px;display:flex;flex-direction:column;gap:20px">${t.s6steps.map(([h, b], i) => card(`${stripe(i)};padding:28px 34px`, `<div style="font-size:40px;font-weight:800">${i + 1}. ${esc(h)}</div><div style="font-size:31px;color:#a8a3b5;margin-top:6px">${esc(b)}</div>`)).join("")}</div>`, 6));
  out.push(S(`${K(t.s7k)}${H1(t.s7t, 66)}<div style="margin-top:44px;direction:${t.dir};display:flex;flex-direction:column;gap:18px">
    ${card(`border-${side}:14px solid ${COURSE[4]};padding:26px 34px;font-size:36px`, l === "en" ? "<b>Browser</b> · app.js + logic.js" : "<b>הדפדפן</b> · המסכים והלוגיקה")}
    ${card(`border-${side}:14px solid ${COURSE[2]};padding:26px 34px;font-size:36px`, l === "en" ? "<b>Supabase</b> · Postgres + RLS" : "<b>מסד הנתונים</b> · הרשאות לפי שורה")}
    ${card(`border-${side}:14px solid ${COURSE[0]};padding:26px 34px;font-size:36px`, l === "en" ? "<b>GitHub Actions</b> · Moodle, email, calendar" : "<b>הרצה אוטומטית</b> · מודל, מייל, יומן")}</div>
    ${focus("margin-top:34px;padding:30px 36px;font-size:40px;font-weight:800;border-radius:30px;direction:${t.dir}", l === "en" ? "logic.js = the same file on both sides" : "אותו קובץ לוגיקה בשני הצדדים")}${P(t.s7b, "#f2eee8", 40)}`, 7));
  const item = (x, c, m) => `<div style="display:flex;gap:18px;font-size:34px;line-height:1.25;margin-top:20px"><b style="color:${c};font-size:40px">${m}</b><span>${esc(x)}</span></div>`;
  out.push(S(`${H1(t.s8t, 66)}${card("margin-top:44px;padding:34px;border-top:12px solid #1f9e8a", `<div class="k" style="font-size:26px;color:#1f9e8a">${esc(t.m)}</div>${t.mlist.map((x) => item(x, "#1f9e8a", "✓")).join("")}`)}${card("margin-top:26px;padding:34px;border-top:12px solid #f5a524", `<div class="k" style="font-size:26px;color:#d98c00">${esc(t.nm)}</div>${t.nmlist.map((x) => item(x, "#d98c00", "?")).join("")}`)}${P(t.status, "#f2eee8", 36)}`, 8));
  out.push(S(`${focus("height:1040px;padding:70px 64px;display:flex;flex-direction:column;border-radius:56px", `
      <div style="font-weight:800;font-size:${rtl ? 92 : 84}px;line-height:1.08">${esc(t.s9t)}</div>
      <div style="font-size:40px;opacity:.92;margin-top:34px;line-height:1.3">${esc(t.s9b)}</div>
      <div style="margin-top:auto;background:#f2eee8;color:#17151f;border-radius:28px;padding:30px 36px;direction:ltr;font-family:'Space Grotesk';font-size:34px;line-height:1.5"><div style="color:#a8a3b5;font-size:26px;font-family:Rubik;direction:${t.dir}">${esc(t.s9c)}</div>${FACTS.demo}<br>${FACTS.repo}</div>
      <div style="font-size:28px;opacity:.85;margin-top:22px">${esc(t.s9note)}</div>`)}`, 9));
  return wrap(l, W, H * 9, BG_L, out.join(""), `@page{size:${W}px ${H}px;margin:0}.slide{break-after:page}`);
}

// ---------- rendering ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl), pending = new Map();
  let id = 0;
  const ready = new Promise((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", () => rej(new Error("WebSocket"))); });
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data), p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
  return { ready, send: (method, params) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params: params || {} })); }), close: () => ws.close() };
}
const BROWSERS = [process.env.CHROME_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean);

async function main() {
  const browser = BROWSERS.find((p) => fs.existsSync(p));
  if (!browser) throw new Error("No browser found. Set CHROME_PATH.");
  const port = +process.env.GRAPHICS_PORT || 9361, profile = fs.mkdtempSync(path.join(os.tmpdir(), "gfx-")), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gfxh-"));
  const proc = spawn(browser, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 40 && !target; i++) { await wait(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* not up */ } }
  if (!target) { proc.kill(); throw new Error("Browser did not start"); }
  const cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready; await cdp.send("Page.enable");

  const open = async (html, w, h, name) => {
    const file = path.join(tmp, name + ".html");
    fs.writeFileSync(file, html);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: "file:///" + file.replace(/\\/g, "/") });
    await wait(700);
    await cdp.send("Runtime.evaluate", { expression: "document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>0))))", awaitPromise: true });
    await wait(300);
  };
  const png = async (l, name, html, w, h) => {
    await open(html, w, h, l + "-" + name);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
    const dir = path.join(OUT, l); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + ".png"), Buffer.from(data, "base64"));
    console.log("✓", l + "/" + name + ".png", `${w}×${h}`);
  };

  for (const l of ["en", "he"]) {
    await png(l, "github-social-preview", social(l, 1280, 640), 1280, 640);
    await png(l, "linkedin-cover", social(l, 1200, 627), 1200, 627);
    await png(l, "before-after", beforeAfter(l), 1600, 900);
    await png(l, "architecture", architecture(l), 1600, 900);
    await png(l, "prioritization", prioritization(l), 1600, 900);
    await png(l, "screens", screens(l), 1600, 900);
    await png(l, "scorecard", scorecard(l), 1200, 627);
    // carousel: one PNG per slide, and one PDF
    const html = slides(l), W = 1080, H = 1350;
    await open(html, W, H * 9, l + "-carousel");
    const dir = path.join(OUT, l, "carousel"); fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 9; i++) {
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: i * H, width: W, height: H, scale: 1 } });
      fs.writeFileSync(path.join(dir, `slide-${i + 1}.png`), Buffer.from(data, "base64"));
    }
    const pdf = await cdp.send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
    fs.writeFileSync(path.join(OUT, l, "carousel.pdf"), Buffer.from(pdf.data, "base64"));
    console.log("✓", l + "/carousel (9 slides + pdf)");
  }
  cdp.close(); proc.kill();
  await wait(500);
  for (const d of [profile, tmp]) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* temp */ }
}
main().catch((e) => { console.error("failed:", e.message); process.exit(1); });
