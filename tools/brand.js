/*
 * Brand book and brand elements.
 *
 *   node tools/brand.js     writes docs/brand/brand-book.pdf, docs/brand/pages/*.png, docs/brand/elements/*
 *
 * One source of truth for the visual language (colours, fonts, components) used by tools/graphics.js.
 * Rendered with a headless Chrome or Edge over the DevTools protocol, like tools/shots.js.
 */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "docs", "brand");
const url = (p) => "file:///" + encodeURI(path.join(ROOT, p).replace(/\\/g, "/"));

const COURSE = [["Pink", "#ff2d6f"], ["Green", "#00b368"], ["Cyan", "#00a9c7"], ["Yellow", "#ffc400"], ["Blue", "#3b5bff"]];
const C = { night: "#121019", ink: "#17151f", card: "#1c1927", line: "#2e2a3c", line2: "#3a3648", cream: "#f2eee8", mute: "#a8a3b5", panelA: "#322a52", panelB: "#1c1927", focus: "#00b368" };

// ---------- brand elements (SVG strings) ----------
const mark = (size = 512, bg = true) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${bg ? `<rect width="512" height="512" rx="112" fill="${C.ink}" stroke="${C.line2}" stroke-width="10"/>` : ""}${COURSE.map(([, c], i) => `<rect x="${98 + i * 66}" y="${118 + i * 22}" width="52" height="${276 - i * 20}" rx="26" fill="${c}"/>`).join("")}</svg>`;
const topStrip = (w = 1200, h = 10) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 5 1" preserveAspectRatio="none">${COURSE.map(([, c], i) => `<rect x="${i}" width="1" height="1" fill="${c}"/>`).join("")}</svg>`;
const dividerDots = (w = 600) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="24" viewBox="0 0 ${w} 24"><line x1="0" y1="12" x2="${w / 2 - 90}" y2="12" stroke="${C.line2}" stroke-width="2"/><line x1="${w / 2 + 90}" y1="12" x2="${w}" y2="12" stroke="${C.line2}" stroke-width="2"/>${COURSE.map(([, c], i) => `<circle cx="${w / 2 - 64 + i * 32}" cy="12" r="8" fill="${c}"/>`).join("")}</svg>`;
const pattern = (w = 1200, h = 400) => { let r = ""; for (let x = 0; x < w; x += 60) for (let y = 0; y < h; y += 150) { const i = (x / 60 + y / 150) % 5; r += `<rect x="${x + 10}" y="${y + 20}" width="14" height="${60 + ((x / 60 * 7 + y) % 4) * 18}" rx="7" fill="${COURSE[i][1]}" opacity=".9"/>`; } return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${C.night}"/>${r}</svg>`; };
const wordmark = () => `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200" viewBox="0 0 900 200"><g transform="translate(10,10) scale(.355)">${mark(512).replace(/<\/?svg[^>]*>/g, "")}</g><text x="220" y="118" font-family="Rubik, Space Grotesk, sans-serif" font-weight="700" font-size="84" fill="${C.cream}">Student Copilot</text></svg>`;
const badge = (txt, c) => `<span style="display:inline-block;border:2px solid ${c};color:${c};border-radius:99px;padding:6px 18px;font-weight:700;font-size:22px">${txt}</span>`;

// ---------- brand book pages (Hebrew, 1600x900) ----------
const font = (f) => url("fonts/" + f);
const page = (n, title, body, kicker) => `<section class="pg"><div class="strip"></div>
  ${kicker ? `<div class="kick">${kicker}</div>` : ""}<h2>${title}</h2>${body}
  <div class="foot"><span>${mark(34)}</span><b>Student Copilot</b><em>${n}</em></div><div class="foot2">תיק מותג</div></section>`;
const sw = ([name, hex], role) => `<div class="sw"><div style="background:${hex}"></div><b>${name}</b><code>${hex}</code><p>${role}</p></div>`;
const card = (css, inner) => `<div class="card" style="${css}">${inner}</div>`;
const roles = ["קורס ראשון, דגש ראשי", "קורס שני, גם צבע ״מוכן״", "קורס שלישי", "קורס רביעי, אזהרה", "קורס חמישי"];

const pages = [
  `<section class="pg cover"><div class="strip"></div><div class="coverIn">${mark(190)}<h1>Student Copilot</h1><p>תיק מותג: שפה עיצובית ואלמנטים</p><div class="bars">${COURSE.map(([, c], i) => `<i style="background:${c};height:${90 - i * 12}px"></i>`).join("")}</div></div></section>`,
  page(2, "העיקרון", `<div class="two"><div><p class="lead">המותג אומר דבר אחד: <b>מה עושים עכשיו?</b></p><ul><li>פחות זה יותר: משימה אחת, סיבה אחת, מסך שקט.</li><li>כל קורס הוא צבע אחד שחוזר בכל מקום.</li><li>כנות: מה שלא נמדד כתוב כ"עוד לא נמדד".</li><li>כהה ושקט, עם צבע רק איפה שיש משמעות.</li></ul></div>${card("padding:36px", `<div class="kick" style="margin:0">עכשיו</div><div style="font-size:58px;font-weight:800;line-height:1.1;margin:12px 0">מה עושים עכשיו?</div><div style="color:${C.mute};font-size:26px">מרכז שליטה לסמסטר</div>`)}</div>`),
  page(3, "לוגו", `<div class="three">${card("padding:30px;text-align:center", `<div style="margin:10px 0 18px">${mark(200)}</div><b>הסמל</b><p>חמישה פסים בצבעי הקורסים, בגבהים יורדים, על ריבוע כהה מעוגל.</p>`)}${card("padding:30px;text-align:center", `<div style="padding:50px 0 40px"><img src="${"data:image/svg+xml;utf8," + encodeURIComponent(wordmark())}" width="330"></div><b>סמל ושם</b><p>השם בגופן הראשי, במשקל 700. הסמל משמאל לשם, גם בעברית.</p>`)}${card("padding:30px", `<div style="display:flex;gap:20px;align-items:flex-end;margin:22px 0 28px">${[96, 64, 40, 24].map((s) => mark(s)).join("")}</div><b>גודל מינימלי: 24 פיקסלים</b><p>מרווח מסביב: חצי מגובה הסמל לפחות. לא מותחים, לא מסובבים, לא משנים צבעים.</p>`)}</div>`),
  page(4, "צבעים", `<div class="sws">${COURSE.map((c, i) => sw(c, roles[i])).join("")}</div><div class="sws" style="margin-top:26px">${[["Night", C.night, "רקע ראשי"], ["Ink", C.ink, "סמל, סרגל ניווט"], ["Card", C.card, "כרטיסים"], ["Cream", C.cream, "טקסט ראשי"], ["Mute", C.mute, "טקסט משני"]].map(([n, h, r]) => sw([n, h], r)).join("")}</div><p class="note">הירוק <code>${C.focus}</code> הוא גם צבע "מוכן" באפליקציה. בתוצרי שיווק הפאנל "עכשיו" סגול כהה עם פס ורוד עליון.</p>`),
  page(5, "טיפוגרפיה", `<div class="two"><div><div style="font:800 96px Rubik;line-height:1">Aa אב</div><p><span class="tag">Rubik</span><br>הגופן הראשי, בעברית ובלטינית. כותרות 800, גוף 400, הדגשות 600.</p><div style="font:700 64px 'Space Grotesk';margin-top:28px">0123 17:11</div><p><span class="tag">Space Grotesk</span><br>לשם המוצר, למספרים, לשעות ולכתובות.</p></div><div class="scale">${[["כותרת ראשית", 72, 800], ["כותרת משנה", 44, 700], ["גוף טקסט", 30, 400], ["תווית קטנה", 28, 700]].map(([t, s, w]) => `<div style="font-size:${s}px;font-weight:${w}">${t}<small>${s}px · ${w}</small></div>`).join("")}</div></div>`),
  page(6, "רכיבים", `<div class="comp">
    ${card("padding:26px;border-radius:28px;background:linear-gradient(160deg," + C.panelA + "," + C.panelB + ");border:2px solid #3a3350;border-top:10px solid #ff2d6f", `<div style="font-size:24px;opacity:.85">עכשיו</div><div style="font-size:40px;font-weight:800;margin-top:6px">פאנל מיקוד</div><p>משימה אחת. רקע סגול כהה, פס ורוד.</p>`)}
    ${card(`padding:26px;border-top:10px solid ${COURSE[2][1]}`, `<div style="font-size:30px;font-weight:700">כרטיס</div><p>רקע ${C.card}, מסגרת דקה, פינה עגולה 30. פס עליון בצבע הקורס.</p>`)}
    ${card("padding:26px", `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">${COURSE.map(([n, c]) => badge(n, c)).join("")}</div><b>תגית</b><p>מסגרת בצבע הקורס, טקסט באותו צבע, מעגל מלא.</p>`)}
    ${card("padding:26px", `<div style="display:flex;gap:14px;margin-bottom:16px"><span class="btn1">ראיתי</span><span class="btn2">התקדמתי, לא סיימתי</span></div><b>כפתורים</b><p>ראשי מלא בקרם, משני עם מסגרת בלבד.</p>`)}
  </div>`),
  page(7, "אלמנטים", `<div class="el">
    ${card("padding:22px;grid-column:span 2", `<img src="data:image/svg+xml;utf8,${encodeURIComponent(pattern(700, 190))}" style="width:100%;border-radius:14px"><b>תבנית פסים</b><p>לרקע של שערים וכיסויים. קבוע: צבעים מהפלטה בלבד.</p>`)}
    ${card("padding:22px", `<div style="padding:36px 0"><img src="data:image/svg+xml;utf8,${encodeURIComponent(topStrip(300, 10))}" style="width:100%;height:10px;display:block"></div><b>פס עליון</b><p>חמישה צבעים, עשר פיקסלים, בראש כל תוצר.</p>`)}
    ${card("padding:22px", `<div style="padding:26px 0"><img src="data:image/svg+xml;utf8,${encodeURIComponent(dividerDots(300))}" width="100%"></div><b>מפריד</b><p>חמש נקודות בין קטעים.</p>`)}
  </div>`),
  page(8, "פריסה ותוצרים", `<div class="lay">
    ${card("padding:22px", `<div class="mini" style="aspect-ratio:1280/640"><div class="strip" style="height:6px"></div><div class="pan" style="left:8%;top:14%;width:42%;height:72%"></div><div class="ph" style="right:6%;top:18%;width:34%;height:70%"></div></div><b>תמונת שיתוף</b><p>1280x640. פאנל מיקוד מימין, צילום מסך משמאל.</p>`)}
    ${card("padding:22px", `<div class="mini" style="aspect-ratio:4/5;max-height:300px;margin:auto"><div class="strip" style="height:6px"></div><div class="pan" style="left:8%;top:10%;width:84%;height:62%"></div></div><b>שקופית קרוסלה</b><p>1080x1350. כותרת עד שלוש שורות, תפרים של 80 פיקסלים, מונה ולוגו בתחתית.</p>`)}
    ${card("padding:22px", `<div class="mini" style="aspect-ratio:16/9"><div class="strip" style="height:6px"></div><div class="pan" style="left:6%;top:16%;width:26%;height:60%"></div><div class="pan" style="left:37%;top:16%;width:26%;height:60%"></div><div class="pan" style="left:68%;top:16%;width:26%;height:60%"></div></div><b>תרשים</b><p>1600x900. שלושה עמודות, צבע קבוע לכל צד.</p>`)}
  </div>`),
  page(9, "קול ותוכן", `<div class="two"><div><ul><li>עברית בלשון נקבה כשמדברים בשם היוצרת. קצר וישיר.</li><li>עברית ואנגלית לא באותה שורה. שם המוצר ומונחים טכניים הם יוצאי דופן.</li><li>עובדות בלבד. מספר שלא נמדד לא מופיע.</li><li>כל תוצר מציג בעיה, החלטה ומה נמדד.</li></ul></div>${card("padding:30px", `<b>כן</b><p>"219 בדיקות אוטומטיות עוברות."</p><b>כן</b><p>"עוד לא בשימוש יומיומי."</p><b style="color:#ff2d6f">לא</b><p>"משנה את חיי הסטודנטים."</p><b style="color:#ff2d6f">לא</b><p>"מאות משתמשים."</p>`)}</div>`),
  page(10, "מה לא עושים", `<div class="three">
    ${card("padding:26px", `<div style="display:flex;gap:10px;align-items:center;margin:14px 0">${[0, 1, 2].map((i) => `<i style="width:46px;height:46px;border-radius:12px;background:${["#00b368", "#ffd400", "#ff7a00"][i]}"></i>`).join("")}</div><b>לא צבעים מחוץ לפלטה</b><p>גם הירוק רק בתוך האפליקציה.</p>`)}
    ${card("padding:26px", `<div style="display:flex;align-items:center;gap:12px;margin:14px 0"><div style="transform:scaleX(1.7) rotate(-8deg)">${mark(60)}</div></div><b>לא מעוותים את הלוגו</b><p>לא מותחים, לא מסובבים, לא מוסיפים צל.</p>`)}
    ${card("padding:26px", `<div style="background:#fff;color:#111;border-radius:12px;padding:14px 18px;margin:14px 0;font-size:22px">רקע לבן וטקסט שחור</div><b>לא תוצרים בהירים</b><p>התוצרים כהים, כך הוחלט.</p>`)}
  </div>`),
];

// ---------- more elements ----------
const ICONS = {
  today: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  tasks: '<path d="M4 7l2 2 3-3M4 17l2 2 3-3M12 8h8M12 18h8"/>',
  courses: '<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="10" rx="2"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4"/>',
  arrow: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  spark: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
};
const icon = (n, c = C.cream, s = 44) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;
const ring = (p, c, s = 150, label = "") => { const r = 54, L = 2 * Math.PI * r; return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 140 140"><circle cx="70" cy="70" r="${r}" fill="none" stroke="${C.line2}" stroke-width="14"/><circle cx="70" cy="70" r="${r}" fill="none" stroke="${c}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${L * p} ${L}" transform="rotate(-90 70 70)"/><text x="70" y="82" text-anchor="middle" font-family="Space Grotesk" font-weight="700" font-size="34" fill="${C.cream}">${label}</text></svg>`; };
const highlight = (txt, c = "#ff2d6f") => `<span style="background:linear-gradient(transparent 62%,${c}55 62%);padding:0 4px">${txt}</span>`;
const tile = (num, label, c) => `<div style="background:${C.card};border:1px solid ${C.line};border-top:10px solid ${c};border-radius:30px;padding:26px 30px"><div style="font:800 80px 'Space Grotesk';line-height:1">${num}</div><div style="color:${C.mute};font-size:26px;margin-top:8px">${label}</div></div>`;
const timeline = () => `<div style="display:flex;align-items:center;gap:0;direction:ltr;margin:24px 0">${COURSE.map(([, c], i) => `<div style="width:30px;height:30px;border-radius:50%;border:6px solid ${c};background:${i < 2 ? c : "transparent"}"></div>${i < 4 ? `<div style="flex:1;height:4px;background:${C.line2}"></div>` : ""}`).join("")}</div>`;
const quoteCard = (q, who) => `<div style="background:linear-gradient(160deg,${C.panelA},${C.panelB});border:2px solid #3a3350;border-top:10px solid #ff2d6f;border-radius:36px;padding:44px"><div style="font:800 110px 'Space Grotesk';color:#ff2d6f;line-height:.6">"</div><div style="font-size:44px;font-weight:700;line-height:1.2;margin-top:10px">${q}</div><div style="color:${C.mute};font-size:26px;margin-top:20px">${who}</div></div>`;
const chipStatus = (t, c) => `<span style="display:inline-flex;align-items:center;gap:10px;background:${c}22;color:${c};border-radius:99px;padding:8px 20px;font-weight:700;font-size:24px"><i style="width:12px;height:12px;border-radius:50%;background:${c}"></i>${t}</span>`;

pages.push(
  page(11, "אייקונים ותגיות", `<div class="three">
    ${card("padding:28px", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:22px;margin:6px 0 22px">${Object.keys(ICONS).map((n, i) => icon(n, COURSE[i % 5][1], 54)).join("")}</div><b>סט אייקונים</b><p>קו בעובי 2, פינות מעוגלות, צבע אחד לכל אייקון.</p>`)}
    ${card("padding:28px", `<div style="display:flex;flex-direction:column;gap:14px;margin:6px 0 22px">${chipStatus("נמדד", "#00b368")}${chipStatus("עוד לא נמדד", "#ffc400")}${chipStatus("דחוף", "#ff2d6f")}</div><b>תגיות מצב</b><p>נקודה, צבע ומילה. מצב אחד בכל תגית.</p>`)}
    ${card("padding:28px", `<div style="display:flex;gap:18px;margin:6px 0 22px">${ring(0.7, COURSE[0][1], 110, "5/7")}${ring(0.35, COURSE[2][1], 110, "34%")}</div><b>טבעות התקדמות</b><p>חוט עגול בצבע הקורס. המספר בתוכו.</p>`)}
  </div>`),
  page(12, "מרכיבי תוכן", `<div class="three">
    ${card("padding:28px", `<div style="font-size:44px;font-weight:800">מה עושים ${highlight("עכשיו")}?</div><b style="display:block;margin-top:26px">הדגשה</b><p>קו סימון בחצי התחתון של המילה, בצבע ורוד שקוף.</p>`)}
    ${card("padding:28px", `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px">${tile("219", "בדיקות", COURSE[2][1])}${tile("4", "לשוניות", COURSE[0][1])}</div><b>משבצת מספר</b><p>מספר גדול, תווית קטנה, פס עליון בצבע.</p>`)}
    ${card("padding:28px", `${timeline()}<b>ציר התקדמות</b><p>חמש נקודות בצבעי הקורסים. מלאה: בוצע.</p><div style="margin-top:14px">${icon("arrow", C.cream, 44)}</div><p>חץ: קו בעובי 2, ראש פתוח.</p>`)}
  </div><div style="margin-top:14px;font-size:22px">${quoteCard("שאלה אחת. משימה אחת. סיבה אחת.", "Student Copilot")}</div>`),
);

const extraFiles = {
  "icons.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="${Object.keys(ICONS).length * 64}" height="64" viewBox="0 0 ${Object.keys(ICONS).length * 24} 24" fill="none" stroke="${C.cream}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="100%" height="100%" fill="${C.night}" stroke="none"/>${Object.keys(ICONS).map((n, i) => `<g transform="translate(${i * 24},0)">${ICONS[n]}</g>`).join("")}</svg>`,
  "progress-ring.svg": ring(0.7, COURSE[0][1], 280, "5/7"),
  "timeline.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="40" viewBox="0 0 600 40"><line x1="20" y1="20" x2="580" y2="20" stroke="${C.line2}" stroke-width="4"/>${COURSE.map(([, c], i) => `<circle cx="${20 + i * 140}" cy="20" r="14" fill="${i < 2 ? c : C.night}" stroke="${c}" stroke-width="6"/>`).join("")}</svg>`,
};

const CSS = `
@font-face{font-family:"Rubik";font-weight:300 900;src:url(${font("rubik-hebrew.woff2")});unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F}
@font-face{font-family:"Rubik";font-weight:300 900;src:url(${font("rubik-latin.woff2")});unicode-range:U+0000-00FF,U+0131,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212}
@font-face{font-family:"Space Grotesk";font-weight:300 700;src:url(${font("space-grotesk-latin.woff2")});unicode-range:U+0000-00FF}
@page{size:1600px 900px;margin:0}
*{box-sizing:border-box;margin:0}html,body{background:${C.night}}
body{font-family:Rubik,sans-serif;color:${C.cream};direction:rtl;-webkit-font-smoothing:antialiased}
.pg{width:1600px;height:900px;position:relative;overflow:hidden;padding:80px 90px 90px;background:${C.night};page-break-after:always;break-after:page}
.strip{position:absolute;top:0;left:0;right:0;height:10px;background:linear-gradient(90deg,#ff2d6f 0 20%,#00b368 20% 40%,#00b368 40% 60%,#ffc400 60% 80%,#3b5bff 80% 100%)}
h2{font-size:64px;font-weight:800;margin-bottom:34px}.kick{color:#ff2d6f;font-weight:700;font-size:24px;margin-bottom:8px}
p{color:${C.mute};font-size:24px;line-height:1.35;margin-top:8px}b{font-size:28px}
.lead{font-size:40px;color:${C.cream};line-height:1.25;margin-bottom:24px}.lead b{font-size:inherit;color:#ff2d6f}
ul{padding-right:28px;font-size:30px;line-height:1.5;color:${C.cream}}li{margin-bottom:10px}
.card{background:${C.card};border:1px solid ${C.line};border-radius:30px;direction:rtl}
.two{display:grid;grid-template-columns:1fr 1fr;gap:50px;align-items:start}.three{display:grid;grid-template-columns:repeat(3,1fr);gap:30px}
.sws{display:grid;grid-template-columns:repeat(5,1fr);gap:22px}.sw div{height:120px;border-radius:22px;border:1px solid ${C.line2};margin-bottom:12px}
.sw b{display:block;font-size:26px}.sw code{direction:ltr;display:inline-block;font:600 22px "Space Grotesk";color:${C.mute}}.sw p{font-size:20px}
.note{margin-top:26px}code{font-family:"Space Grotesk"}
.scale div{border-bottom:1px solid ${C.line};padding:12px 0;display:flex;justify-content:space-between;align-items:baseline}.scale small{font:500 20px "Space Grotesk";color:${C.mute};direction:ltr}
.comp{display:grid;grid-template-columns:1fr 1fr;gap:26px}.btn1{background:${C.cream};color:${C.ink};border-radius:16px;padding:12px 26px;font-weight:700;font-size:24px}.btn2{border:2px solid ${C.cream};border-radius:16px;padding:10px 24px;font-weight:600;font-size:24px}
.el{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:26px}.lay{display:grid;grid-template-columns:repeat(3,1fr);gap:26px}
.mini{position:relative;background:${C.night};border:1px solid ${C.line2};border-radius:12px;overflow:hidden;margin-bottom:16px;width:100%}.pan{position:absolute;border-radius:10px;background:linear-gradient(160deg,${C.panelA},${C.panelB});border-top:4px solid #ff2d6f}.ph{position:absolute;border-radius:12px;background:#f7f5f2}
.foot{position:absolute;bottom:30px;left:90px;right:90px;display:flex;align-items:center;gap:12px;color:${C.mute};font-size:22px;direction:ltr}.foot b{font:700 22px "Space Grotesk";color:${C.mute}}.foot i{font-style:normal;margin-left:6px}.foot em{margin-left:auto;font:500 22px "Space Grotesk";font-style:normal}
.foot2{position:absolute;bottom:30px;left:50%;transform:translateX(-50%);color:#a8a3b5;font-size:24px}.tag{display:inline-block;font:700 26px 'Space Grotesk';color:#ff2d6f;margin-top:10px}.cover{display:flex;align-items:center;justify-content:center}.coverIn{text-align:center}.coverIn h1{font:800 120px "Space Grotesk";margin:36px 0 6px}.coverIn p{font-size:38px;color:${C.mute}}
.bars{display:flex;gap:16px;align-items:flex-end;justify-content:center;margin-top:60px;height:100px}.bars i{display:block;width:22px;border-radius:99px}
`;
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>Student Copilot, תיק מותג</title><style>${CSS}</style></head><body>${pages.join("")}</body></html>`;

// ---------- rendering ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl), pending = new Map();
  let id = 0;
  const ready = new Promise((res, rej) => { ws.addEventListener("open", () => res()); ws.addEventListener("error", () => rej(new Error("WebSocket"))); });
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data), p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
  return { ready, send: (method, params) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params: params || {} })); }) };
}
const BROWSERS = [process.env.CHROME_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"];

async function main() {
  fs.mkdirSync(path.join(OUT, "elements"), { recursive: true });
  fs.mkdirSync(path.join(OUT, "pages"), { recursive: true });
  const E = path.join(OUT, "elements");
  fs.writeFileSync(path.join(E, "logo-mark.svg"), mark(512));
  fs.writeFileSync(path.join(E, "logo-bars-only.svg"), mark(512, false));
  fs.writeFileSync(path.join(E, "wordmark.svg"), wordmark());
  fs.writeFileSync(path.join(E, "top-strip.svg"), topStrip());
  fs.writeFileSync(path.join(E, "divider.svg"), dividerDots());
  fs.writeFileSync(path.join(E, "pattern.svg"), pattern());
  for (const [f, c] of Object.entries(extraFiles)) fs.writeFileSync(path.join(E, f), c);
  fs.writeFileSync(path.join(OUT, "tokens.css"), `:root{\n${COURSE.map(([n, c]) => `  --course-${n.toLowerCase()}: ${c};`).join("\n")}\n${Object.entries(C).map(([k, v]) => `  --${k}: ${v};`).join("\n")}\n  --font: Rubik, sans-serif;\n  --font-num: "Space Grotesk", sans-serif;\n  --radius-card: 30px;\n  --radius-pill: 99px;\n}\n`);

  const browser = BROWSERS.find((p) => p && fs.existsSync(p));
  if (!browser) throw new Error("No browser found. Set CHROME_PATH.");
  const port = +process.env.BRAND_PORT || 9362, profile = fs.mkdtempSync(path.join(os.tmpdir(), "brand-")), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "brandh-"));
  const proc = spawn(browser, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 40 && !target; i++) { await wait(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* not up */ } }
  if (!target) { proc.kill(); throw new Error("Browser did not start"); }
  const cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready; await cdp.send("Page.enable");
  const open = async (h, w, ht, name) => {
    const file = path.join(tmp, name + ".html"); fs.writeFileSync(file, h);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: ht, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: "file:///" + file.replace(/\\/g, "/") });
    await wait(800);
    await cdp.send("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true }); await wait(300);
  };
  try {
    // PNG per page
    await open(html, 1600, 900 * pages.length, "book");
    for (let i = 0; i < pages.length; i++) {
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: i * 900, width: 1600, height: 900, scale: 1 } });
      fs.writeFileSync(path.join(OUT, "pages", `page-${String(i + 1).padStart(2, "0")}.png`), Buffer.from(data, "base64"));
    }
    console.log("✓ pages", pages.length);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    const pdf = await cdp.send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
    fs.writeFileSync(path.join(OUT, "brand-book.pdf"), Buffer.from(pdf.data, "base64"));
    console.log("✓ brand-book.pdf");
    // profile picture and avatar PNGs
    for (const [name, size] of [["logo-mark-512", 512], ["profile-picture-400", 400]]) {
      await open(`<!doctype html><body style="margin:0;background:${C.night}">${mark(size)}</body>`, size, size, name);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
      fs.writeFileSync(path.join(E, name + ".png"), Buffer.from(data, "base64"));
    }
    const tpl = async (name, w, h, body) => {
      await open('<!doctype html><style>' + CSS + '</style><body style="margin:0;background:' + C.night + ';width:' + w + 'px;height:' + h + 'px;position:relative;overflow:hidden"><div class="strip"></div>' + body + '</body>', w, h, name);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
      fs.writeFileSync(path.join(E, name + ".png"), Buffer.from(data, "base64"));
    };
    await tpl("linkedin-profile-banner", 1584, 396, '<div style="position:absolute;inset:0;direction:rtl;display:flex;align-items:center;justify-content:flex-start;padding:0 90px;gap:40px">' + mark(150) + '<div style="text-align:right"><div style="font:800 64px Rubik">מה עושים עכשיו?</div><div style="font-size:30px;color:' + C.mute + ';margin-top:8px">מרכז שליטה לסמסטר</div></div></div>');
    await tpl("template-stat-1080", 1080, 1080, '<div style="position:absolute;inset:80px;direction:rtl;display:flex;flex-direction:column;justify-content:center"><div style="font:800 300px Space Grotesk;line-height:1">219</div><div style="font-size:60px;font-weight:700;margin-top:10px">בדיקות אוטומטיות עוברות</div><div style="font-size:34px;color:' + C.mute + ';margin-top:16px">נמדד. כל השאר עוד לא.</div></div>');
    await tpl("template-quote-1080", 1080, 1080, '<div style="position:absolute;inset:80px;direction:rtl;display:flex;align-items:center">' + quoteCard("שאלה אחת. משימה אחת. סיבה אחת.", "") + '</div>');
    console.log("✓ elements");
  } finally { proc.kill(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
