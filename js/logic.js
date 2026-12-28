/*
 * Student Copilot – pure logic (no DOM).
 * Works in the browser (window.Logic) and in Node (module.exports) for tests.
 */
(function (root) {
  "use strict";

  /**
   * @typedef {Object} Session A recurring class rule. Counts are derived from it, never stored.
   * @property {"lecture"|"tutorial"|"workshop"} type
   * @property {number} day 0 = Sunday
   * @property {string} start HH:MM
   * @property {string} end HH:MM
   * @property {string} [from] first date, YYYY-MM-DD
   * @property {string} [until] last date, YYYY-MM-DD
   * @property {number} [count] number of occurrences, instead of until
   * @property {string[]} [cancelled] dates removed from the rule
   * @property {Object[]} [extra] make-up sessions added on specific dates
   * @property {string} [location] building and room
   *
   * @typedef {Object} Semester
   * @property {string} start YYYY-MM-DD
   * @property {string} end YYYY-MM-DD
   * @property {string[]} [noStudyDates] days with no classes
   *
   * @typedef {Object} PlanItem One thing the student could work on.
   * @property {string} id
   * @property {string} title
   * @property {string} [courseId]
   * @property {string} date due date, YYYY-MM-DD
   * @property {number} [weight] share of the course grade, percent
   * @property {number} [hours] explicit effort estimate
   * @property {number} [effort] effort override, hours
   * @property {string} [kind] submission, exam, pace, review, custom...
   * @property {string} [project] שם הפרויקט שההגשה היא חלק ממנו
   * @property {string} [gradeItem] שם פריט הציון ב-Moodle, בדיוק, לשיוך ציון לחלק
   * @property {string} [sessionType] lecture or tutorial, for catch-up items
   * @property {string} [due] alias of date used by some sources
   * @property {string} [snoozeUntil] hidden from the plan until this date
   * @property {string} [reason] one-line explanation, set by buildPlan
   */

  const DAY_MS = 24 * 60 * 60 * 1000;
  const DAY_NAMES = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
  const SESSION_LABEL = { lecture: "הרצאה", tutorial: "תרגול", workshop: "מפגש" };

  // ---------- dates ----------
  function parseDate(s) {
    const [y, m, d] = String(s).split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function iso(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }
  function daysUntil(dateStr, now) {
    return Math.round((parseDate(dateStr).getTime() - startOfDay(now).getTime()) / DAY_MS);
  }
  function fmt(dateStr) {
    const d = parseDate(dateStr);
    return `${d.getDate()}.${d.getMonth() + 1}`;
  }
  function fmtLong(dateStr) {
    const d = parseDate(dateStr);
    return `יום ${DAY_NAMES[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`;
  }
  function withTime(dateStr, hhmm) {
    const d = parseDate(dateStr);
    const [h, m] = (hhmm || "23:59").split(":").map(Number);
    d.setHours(h, m, 0, 0);
    return d;
  }
  function startOfWeek(d) {
    return addDays(startOfDay(d), -d.getDay()); // Sunday
  }

  // ---------- sessions & pace ----------
  /** All occurrences of one recurring session (plus extras), sorted. */
  /** @param {Session} session @param {Semester} semester @param {string|Date} [untilDate] */
  function sessionOccurrences(session, semester, untilDate) {
    const out = [];
    const skip = new Set([...(semester.noStudyDates || []), ...(session.cancelled || [])]);
    if (session.day !== undefined && session.from) {
      let d = parseDate(session.from);
      while (d.getDay() !== session.day) d = addDays(d, 1);
      const end = session.until ? parseDate(session.until) : parseDate(semester.end);
      const limit = untilDate && untilDate < end ? untilDate : end;
      let count = 0;
      while (d <= limit) {
        const s = iso(d);
        if (!skip.has(s)) {
          out.push({ date: s, start: session.start, end: session.end, extra: false });
          count++;
          if (session.count && count >= session.count) break;
        }
        d = addDays(d, 7);
      }
    }
    for (const x of session.extra || []) {
      if (!untilDate || parseDate(x.date) <= untilDate) {
        out.push({ date: x.date, start: x.start || session.start, end: x.end || session.end, extra: true, note: x.note || "השלמה" });
      }
    }
    out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    return out;
  }

  /** Held sessions (ended before `now`) and the next one, per session type. */
  function coursePace(course, semester, now) {
    const result = {};
    for (const session of course.sessions || []) {
      const type = session.type;
      const all = sessionOccurrences(session, semester, null);
      if (!result[type]) result[type] = { held: [], upcoming: [], session };
      for (const o of all) {
        const ended = withTime(o.date, o.end) <= now;
        (ended ? result[type].held : result[type].upcoming).push({ ...o, location: session.location, recorded: session.recorded, online: session.online });
      }
    }
    for (const type of Object.keys(result)) {
      const r = result[type];
      r.held.sort((a, b) => a.date.localeCompare(b.date));
      r.upcoming.sort((a, b) => a.date.localeCompare(b.date));
      r.held.forEach((o, i) => (o.n = i + 1));
      r.upcoming.forEach((o, i) => (o.n = r.held.length + i + 1));
      r.next = r.upcoming[0] || null;
    }
    return result;
  }

  function seenKey(courseId, type, n) {
    return `${courseId}|${type}|${n}`;
  }

  /** Per-course pace status given the "seen" map. */
  function paceStatus(course, semester, now, seen) {
    const pace = coursePace(course, semester, now);
    const items = [];
    let behind = 0;
    for (const type of Object.keys(pace)) {
      for (const o of pace[type].held) {
        // סדנה בנוכחות נשארת בספירת "מפגשים שראית", אבל אין בה מה לצפות: לא "מאחור", לא דחוף ולא מוצעת
        const attendance = type === "workshop" && !o.recorded && !o.online;
        const key = seenKey(course.id, type, o.n);
        const isSeen = !!(seen && seen[key]);
        const age = -daysUntil(o.date, now);
        const nextTut = pace.tutorial && pace.tutorial.next;
        const blocksTutorial = type === "lecture" && nextTut && !isSeen && daysUntil(nextTut.date, now) <= 3;
        if (!isSeen && !attendance) behind++;
        items.push({
          key, type, n: o.n, date: o.date, seen: isSeen, age, extra: o.extra,
          label: `${SESSION_LABEL[type] || type} ${o.n}`,
          urgent: !attendance && !isSeen && (age > 7 || blocksTutorial),
          attendance,
          recorded: o.recorded,
        });
      }
    }
    return { pace, items, behind };
  }

  /** Sessions happening on a given day across all courses. */
  function sessionsOnDate(courses, semester, dateStr) {
    const d = parseDate(dateStr);
    const out = [];
    for (const c of courses) {
      for (const s of c.sessions || []) {
        const occ = sessionOccurrences(s, semester, d).filter((o) => o.date === dateStr);
        for (const o of occ) out.push({ course: c, session: s, ...o });
      }
    }
    return out.sort((a, b) => a.start.localeCompare(b.start));
  }

  /** Recurring + extra sessions inside a week, with cancellations marked. */
  function weekSessions(courses, semester, weekStart) {
    const out = [];
    const weekEnd = addDays(weekStart, 6);
    for (const c of courses) {
      for (const s of c.sessions || []) {
        const skip = new Set([...(semester.noStudyDates || []), ...(s.cancelled || [])]);
        if (s.day !== undefined && s.from) {
          const d = addDays(weekStart, s.day);
          const ds = iso(d);
          const inRange = d >= parseDate(s.from) && d <= parseDate(s.until || semester.end);
          if (inRange) {
            const occ = sessionOccurrences(s, semester, weekEnd);
            const happens = occ.some((o) => o.date === ds && !o.extra);
            const cancelled = skip.has(ds);
            if (happens || cancelled) out.push({ course: c, session: s, date: ds, day: s.day, start: s.start, end: s.end, cancelled, extra: false });
          }
        }
        for (const x of s.extra || []) {
          const d = parseDate(x.date);
          if (d >= weekStart && d <= weekEnd) {
            out.push({ course: c, session: s, date: x.date, day: d.getDay(), start: x.start || s.start, end: x.end || s.end, cancelled: false, extra: true, note: x.note });
          }
        }
      }
    }
    return out;
  }

  // ---------- grades ----------
  function num(v) {
    if (v === "" || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /**
   * Course grade from component grades.
   * Rules: if the exam is below `examMin` (default 56 when there is an exam), the course grade
   * is the exam grade. Components with `min` that are below it are flagged as failed conditions.
   */
  function courseGrade(course, g) {
    g = g || {};
    const comps = course.components || [];
    const bonus = num(g.bonus) || 0;
    if (!comps.length) {
      const f = num(g.final);
      return { grade: f, complete: f !== null, projected: f, failed: [], note: f === null ? "להזין ציון סופי" : "" };
    }
    let sum = 0, wEntered = 0, wTotal = 0;
    const failed = [];
    let exam = null;
    for (const c of comps) {
      wTotal += c.weight;
      const v = num(g.components && g.components[c.key]);
      if (c.type === "exam") exam = { comp: c, v };
      if (v === null) continue;
      sum += c.weight * v;
      wEntered += c.weight;
      if (c.min !== undefined && v < c.min) failed.push(`${c.name} מתחת ל-${c.min}`);
    }
    const complete = wEntered === wTotal && wTotal > 0;
    const examMin = course.examMin !== undefined ? course.examMin : exam ? 56 : null;
    let note = "";
    let grade = complete ? Math.min(100, sum / wTotal + bonus) : null;
    if (exam && exam.v !== null && examMin !== null && exam.v < examMin) {
      grade = exam.v;
      note = `מבחן מתחת ל-${examMin}: ציון הקורס = ציון המבחן`;
      failed.push(note);
    }
    const projected = wEntered ? Math.min(100, sum / wEntered + bonus) : null;
    return { grade, complete, projected, failed, note, wEntered, wTotal };
  }

  /** תמונת מצב של קורס: כמה מהציון כבר נקבע, כמה נקודות נצברו, וכמה מהמפגשים נראו. */
  function courseStatus(course, g, paceItems) {
    const comps = course.components || [];
    const total = comps.reduce((s, c) => s + (Number(c.weight) || 0), 0);
    // כשחסר משקל, סכום המשקלים הידועים קטן מ-100 ולא מייצג את כל הציון
    const whole = Math.max(100, total);
    let entered = 0, sum = 0;
    for (const c of comps) {
      const v = num(g && g.components && g.components[c.key]);
      if (v === null || !(Number(c.weight) > 0)) continue;
      entered += c.weight;
      sum += c.weight * v;
    }
    const items = paceItems || [];
    return {
      determined: total ? Math.round((entered / whole) * 100) : null,
      points: total && entered ? Math.round((sum / whole) * 10) / 10 : null,
      average: entered ? Math.round((sum / entered) * 10) / 10 : null,
      seen: items.filter((i) => i.seen).length,
      sessions: items.length,
    };
  }

  /** Exam grade needed for a target course grade. Missing non-exam components use `assume`. */
  function neededExam(course, g, target, assume) {
    g = g || {};
    const comps = course.components || [];
    const exam = comps.find((c) => c.type === "exam");
    if (!exam) return null;
    const bonus = num(g.bonus) || 0;
    let other = 0;
    const assumed = [];
    for (const c of comps) {
      if (c === exam) continue;
      let v = num(g.components && g.components[c.key]);
      if (v === null) { v = assume; assumed.push(c.name); }
      other += c.weight * v;
    }
    const wTotal = comps.reduce((s, c) => s + c.weight, 0);
    let x = ((target - bonus) * wTotal - other) / exam.weight;
    const examMin = course.examMin !== undefined ? course.examMin : 56;
    x = Math.max(x, examMin);
    return { needed: Math.ceil(x * 10) / 10, possible: x <= 100, assumed };
  }

  /** Credit-weighted averages. Uses final grade, or projected when `useProjected`. */
  function averages(courses, grades, previous, useProjected) {
    let pts = 0, cr = 0;
    const rows = [];
    for (const c of courses) {
      if (c.graded === false) continue;
      const r = courseGrade(c, grades[c.id]);
      const v = r.grade !== null ? r.grade : useProjected ? r.projected : null;
      rows.push({ course: c, ...r, used: v });
      if (v !== null) { pts += v * c.credits; cr += c.credits; }
    }
    const semester = cr ? pts / cr : null;
    const pc = num(previous && previous.credits), pa = num(previous && previous.average);
    let cumulative = null;
    if (pc && pa !== null) cumulative = (pa * pc + pts) / (pc + cr);
    else if (semester !== null) cumulative = semester;
    return { rows, semester, semesterCredits: cr, cumulative };
  }

  // ---------- priorities ----------
  const TIERS = [
    { id: "now", title: "היום / באיחור" },
    { id: "soon", title: "ב-3 הימים הקרובים" },
    { id: "week", title: "עד 10 ימים" },
    { id: "later", title: "בהמשך" },
  ];

  function examPrepDays(weight) {
    return Math.max(7, Math.round((weight || 50) * 0.25));
  }

  /**
   * Build a prioritized task list.
   * items: {id, date, time?, title, weight?, kind, courseId?, done?}
   */
  function prioritize(items, now) {
    const out = [];
    for (const it of items) {
      if (it.done) continue;
      const days = it.date ? daysUntil(it.date, now) : null;
      if (days !== null && days < -2 && it.kind !== "custom") continue; // long past deadlines drop off
      let tier;
      let flag = "";
      if (days === null) tier = "week";
      else if (days <= 0) { tier = "now"; if (days < 0) flag = "באיחור?"; }
      else if (days <= 3) tier = "soon";
      else if (days <= 10) tier = "week";
      else tier = "later";
      let prepStart = null;
      if (it.kind === "exam" && days !== null) {
        const pd = examPrepDays(it.weight);
        prepStart = iso(addDays(parseDate(it.date), -pd));
        if (tier === "later" && days <= pd) { tier = "week"; flag = "זמן להתחיל ללמוד"; }
      }
      const weight = it.weight || 0;
      const score = (days === null ? 5 : Math.max(days, 0)) - weight / 10;
      out.push({ ...it, days, tier, flag, prepStart, score });
    }
    out.sort((a, b) => a.score - b.score);
    return TIERS.map((t) => ({ ...t, items: out.filter((x) => x.tier === t.id) }));
  }

  // ---------- focus plan: one prioritization logic ----------
  // ---------- קצב אישי: כמה זמן באמת לוקח לה, לעומת ההערכה ----------
  const PACE_LIMITS = { min: 0.6, max: 1.8, minSamples: 3 };

  /**
   * מכפיל קצב לקורס מהיסטוריה של { estimated, actual } (שעות). בלי מספיק דגימות אין התאמה (null).
   * המכפיל = סך הזמן בפועל / סך ההערכות, חסום בין min ל-max.
   */
  function paceMultiplier(samples, limits) {
    const lim = Object.assign({}, PACE_LIMITS, limits || {});
    const ok = (samples || []).filter((x) => x && x.estimated > 0 && x.actual > 0);
    if (ok.length < lim.minSamples) return null;
    const ratio = ok.reduce((s, x) => s + x.actual, 0) / ok.reduce((s, x) => s + x.estimated, 0);
    return { mult: Math.round(Math.min(lim.max, Math.max(lim.min, ratio)) * 100) / 100, n: ok.length };
  }

  /** מכפילים לכל קורס מתוך דגימות { courseId, estimated, actual }. קורס בלי מספיק דגימות לא מופיע. */
  function paceMultipliers(samples, limits) {
    const by = {};
    for (const x of samples || []) if (x && x.courseId) (by[x.courseId] = by[x.courseId] || []).push(x);
    const out = {};
    for (const id of Object.keys(by)) { const m = paceMultiplier(by[id], limits); if (m) out[id] = m.mult; }
    return out;
  }

  /**
   * Hours of work for an item: an explicit `effort` always wins; otherwise a default by kind and grade weight,
   * scaled by the course's personal pace multiplier (`mults[courseId]`) when there is one.
   * @param {PlanItem} it @param {Object<string, number>} [mults] @returns {number}
   */
  function estimateEffort(it, mults) {
    if (it.effort) return it.effort;
    const w = it.weight || 0;
    let h;
    switch (it.kind) {
      case "exam": h = Math.max(10, Math.round(w * 0.4)); break;
      case "quiz": h = 4; break;
      case "submission": h = w >= 10 ? Math.round(w * 0.5) : 2; break;
      case "catchup": h = it.sessionType === "lecture" ? 1.5 : 1; break;
      case "review": h = 0.5; break;
      default: h = 1;
    }
    const m = mults && it.courseId && mults[it.courseId];
    return m && m !== 1 ? Math.max(0.5, Math.round(h * m * 2) / 2) : h;
  }

  const EFFORT_LOG_CAP = 60;

  /**
   * דגימת זמן מסימון "בוצע": { courseId, estimated, actual, date } או null כשאין קורס או מספרים תקינים.
   * actual חסר = בדיוק מה שתוכנן (בלי חיכוך). לא נוגע בסימון עצמו.
   * @param {{courseId?:string, hours?:number}} planItem @param {number|string|null|undefined} actual @param {string} date
   */
  function effortSample(planItem, actual, date) {
    const estimated = Number(planItem && planItem.hours);
    const a = Number(actual); // בלי תשובה (ריק) אין דגימה: לא מניחים שלקח בדיוק כמו שתוכנן
    if (!planItem || !planItem.courseId || !(estimated > 0) || !(a > 0) || a > 24) return null;
    return { courseId: planItem.courseId, estimated, actual: a, date };
  }

  /** ארבע תשובות בלחיצה לשאלה "כמה זמן לקח", סביב מה שתוכנן: חצי, כמו שתוכנן, פי 1.5 ופי 2. */
  function effortChoices(hours) {
    if (!(hours > 0)) return [];
    const round = (x) => (x < 1 ? Math.max(0.25, Math.round(x * 4) / 4) : Math.round(x * 2) / 2);
    return [...new Set([0.5, 1, 1.5, 2].map((m) => round(hours * m)).filter((h) => h <= 24))];
  }

  /** מוסיף דגימה ללוג ושומר רק את ה-cap האחרונות. לא משנה את המקור. */
  function addEffortSample(log, sample, cap) {
    if (!sample) return log || [];
    return (log || []).concat([sample]).slice(-(cap || EFFORT_LOG_CAP));
  }

  // ---------- חסר משקל ----------
  const noWeight = (w) => w === undefined || w === null || w === "" || Number.isNaN(Number(w));

  /** מועדים ומרכיבי ציון בלי משקל ידוע. משקל 0 מפורש נחשב ידוע. */
  function missingWeights(data) {
    const out = [];
    for (const d of (data && data.deadlines) || []) {
      if (d.moedB || !d.courseId || !noWeight(d.weight)) continue;
      out.push({ id: "weight|" + deadlineId(d), courseId: d.courseId, deadlineId: deadlineId(d), text: `חסר משקל: ${d.title}` });
    }
    for (const c of (data && data.courses) || []) {
      for (const k of c.components || []) {
        if (noWeight(k.weight)) out.push({ id: `weight|${c.id}|${k.key || k.name}`, courseId: c.id, text: `חסר משקל: ${k.name || k.key}` });
      }
    }
    return out;
  }

  /** נתונים עם openItems מורחב בפריטי "חסר משקל" (בלי לשנות את המקור, בלי כפילויות, בלי להמציא משקל). */
  function withMissingWeightItems(data) {
    const have = new Set((data.openItems || []).map((o) => o.id));
    const add = missingWeights(data).filter((o) => !have.has(o.id));
    // derived: נגזר מהנתונים, מוצג ברשימה אבל לא קופץ כשאלה
    return add.length ? Object.assign({}, data, { openItems: (data.openItems || []).concat(add.map((o) => Object.assign({ derived: true }, o))) }) : data;
  }

  // ---------- סטטוס למידה לקורס ----------
  /**
   * אות למידה לקורס, ממה שכבר נשמר: ביצוע משימות מהתוכנית היומית (log) וציונים שהוזנו.
   * opts: { log, isDone(id), courseOf(id), now, days, grades, minPlanned }
   * מחזיר null כשאין מספיק היסטוריה (פחות מ-minPlanned משימות מתוכננות לקורס ואין ציונים) – לא מציגים כלום.
   */
  function learningStatus(course, opts) {
    const o = Object.assign({ days: 14, minPlanned: 5 }, opts || {});
    const today = iso(o.now), from = iso(addDays(o.now, -o.days));
    let planned = 0, done = 0;
    for (const [d, ids] of Object.entries(o.log || {})) {
      if (d >= today || d < from) continue;
      for (const id of ids || []) {
        if (o.courseOf && o.courseOf(id) !== course.id) continue;
        planned++;
        if (o.isDone && o.isDone(id)) done++;
      }
    }
    const comps = course.components || [];
    const g = (o.grades && o.grades.components) || {};
    const entered = comps.filter((k) => g[k.key] !== undefined && g[k.key] !== "" && g[k.key] !== null && !Number.isNaN(Number(g[k.key])));
    const parts = [];
    let pct = null;
    if (planned >= o.minPlanned) {
      pct = Math.round((done / planned) * 100);
      parts.push(`${done} מתוך ${planned} משימות מהתוכנית בוצעו ב-${o.days} הימים האחרונים`);
    }
    if (entered.length) parts.push(`${entered.length} מתוך ${comps.length} ציונים הוזנו`);
    if (!parts.length) return null;
    return { planned, done, pct, gradesEntered: entered.length, gradesTotal: comps.length, text: parts.join(" · ") };
  }

  /**
   * Turn a list of items into a prioritized plan.
   * Each item: {id, title, kind, courseId, due ("YYYY-MM-DD"|null), weight, effort?, snoozeUntil?}
   * Logic: startBy = due − (effort / hoursPerDay) days. slack = days until startBy.
   *   slack ≤ 0  → "must"  (start today or you run out of time)   · due today/tomorrow is always "must"
   *   slack ≤ 3  → "should"
   *   else       → "later"
   * Sorting: smaller slack first; ties broken by grade weight.
   * Today's plan: fill `capacity` hours in order (must, then should, then pulling ahead), at most `maxChunk` hours per item per day.
   */
  /** The one place that orders work. @param {PlanItem[]} items @param {Date} now @param {Object} [opts] */
  function buildPlan(items, now, opts) {
    const o = Object.assign({ hoursPerDay: 3, capacity: 4, maxChunk: 2 }, opts || {});
    const today = iso(now);
    const list = [];
    for (const it of items) {
      const effort = estimateEffort(it, o.paceMult);
      const daysLeft = it.due ? daysUntil(it.due, now) : null;
      const needDays = Math.ceil(effort / o.hoursPerDay);
      const slack = daysLeft === null ? 30 : daysLeft - needDays;
      const snoozed = !!(it.snoozeUntil && it.snoozeUntil > today);
      let bucket = slack <= 0 ? "must" : slack <= 3 ? "should" : "later";
      if (daysLeft !== null && daysLeft <= 1) bucket = "must";
      if (it.kind === "review" && bucket === "must") bucket = "should";
      let reason;
      if (daysLeft === null) reason = "בלי תאריך";
      else if (daysLeft < 0) reason = `באיחור של ${-daysLeft} ימים`;
      else if (it.reason) reason = it.reason;
      else if (daysLeft <= 1) reason = daysLeft === 0 ? "עד היום" : "עד מחר";
      else if (effort > o.hoursPerDay) reason = `עוד ${daysLeft} ימים, ~${effort} שעות עבודה → ${slack <= 0 ? "להתחיל היום" : `להתחיל עד ${fmt(iso(addDays(now, slack)))}`}`;
      else reason = `עוד ${daysLeft} ימים`;
      list.push({ ...it, effort, daysLeft, slack, bucket, snoozed, reason, score: slack * 10 - (it.weight || 0) / 5 });
    }
    list.sort((a, b) => a.score - b.score);

    const todayPlan = [];
    let left = o.capacity;
    let overload = 0;
    for (const it of list) {
      // free hours left? pull ahead the next items too – but nothing more than ~10 days from its start date
      if (it.bucket === "later" && it.slack > 10) continue;
      if (it.snoozed) continue; // "לא היום" holds for urgent items too; they stay listed under the week
      // כבר עבדת על זה היום: ההמשך ישובץ בימים הבאים, אלא אם המועד הוא היום
      if (/** @type {any} */ (it).workedToday && !(it.daysLeft !== null && it.daysLeft <= 0)) continue;
      const chunk = Math.min(it.effort, o.maxChunk);
      const urgentNow = it.daysLeft !== null && it.daysLeft <= 1;
      if (left >= Math.min(chunk, 0.5)) {
        const h = Math.min(chunk, left);
        todayPlan.push({ ...it, hours: h });
        left -= h;
      } else if (urgentNow && it.kind !== "catchup" && it.kind !== "review") {
        // only real deadlines may exceed today's free hours; catch-ups wait for tomorrow
        todayPlan.push({ ...it, hours: chunk });
        overload += chunk;
      }
    }
    const inPlan = new Set(todayPlan.map((x) => x.id));
    const rest = list.filter((x) => !inPlan.has(x.id));
    return {
      today: orderWithinCourse(todayPlan),
      week: rest.filter((x) => x.bucket !== "later"),
      later: rest.filter((x) => x.bucket === "later"),
      capacity: o.capacity,
      planned: todayPlan.reduce((s, x) => s + x.hours, 0),
      overload,
    };
  }

  /** Position of an item inside its course's study sequence: lecture, practice, worksheet. Others: null. */
  function courseRank(it) {
    if (it.sessionType === "worksheet" || it.worksheet || /דף עבודה/.test(it.title || "")) return 2;
    if (it.sessionType === "lecture") return 0;
    if (it.sessionType === "tutorial") return 1;
    return null;
  }
  /**
   * Course rule: watch the lecture, then the practice, then a worksheet block right after the practice.
   * The plan's own order is kept; only the places held by one course's lecture/practice/worksheet items
   * are refilled in that sequence, and the worksheet is moved to sit directly after its practice.
   */
  function orderWithinCourse(plan) {
    let out = plan.slice();
    const ids = new Set(out.filter((x) => x.courseId && courseRank(x) !== null).map((x) => x.courseId));
    for (const cid of ids) {
      const idx = [];
      out.forEach((x, i) => { if (x.courseId === cid && courseRank(x) !== null) idx.push(i); });
      const sorted = idx.map((i, k) => ({ it: out[i], k })).sort((a, b) => courseRank(a.it) - courseRank(b.it) || a.k - b.k).map((x) => x.it);
      idx.forEach((i, k) => { out[i] = sorted[k]; });
      for (const w of out.filter((x) => x.courseId === cid && courseRank(x) === 2)) {
        const rest = out.filter((x) => x !== w);
        let at = -1;
        rest.forEach((x, i) => { if (x.courseId === cid && courseRank(x) === 1) at = i; });
        if (at < 0) continue;
        rest.splice(at + 1, 0, w);
        out = rest;
      }
    }
    return out;
  }

  /**
   * Total minutes covered by `intervals` inside [from, to], counting overlaps once.
   * Each interval is [startMinute, endMinute]. Two classes that overlap, or a class
   * that sits inside a calendar event, must not subtract the same minute twice.
   */
  function busyMinutes(intervals, from, to) {
    const clipped = intervals
      .map(([a, b]) => [Math.max(a, from), Math.min(b, to)])
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    let total = 0, start = null, end = null;
    for (const [a, b] of clipped) {
      if (end === null) { start = a; end = b; }
      else if (a > end) { total += end - start; start = a; end = b; }
      else if (b > end) { end = b; }
    }
    if (end !== null) total += end - start;
    return total;
  }

  /**
   * Free study hours left today: until dayEnd, minus remaining in-person sessions
   * and anything else already committed, capped.
   *
   * `busy` is an optional list of `{ start, end }` in "HH:MM" — external commitments
   * for today, such as a shift or an appointment read from the student's calendar.
   * Without it the result is the same as before: only classes are subtracted.
   */
  function freeHoursToday(sessions, now, dayEnd, cap, busy) {
    const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const nowMin = Math.max(now.getHours() * 60 + now.getMinutes(), 8 * 60);
    const end = toMin(dayEnd || "19:30");
    const taken = [];
    for (const s of sessions) {
      if (s.session && (s.session.recorded || s.session.online)) continue; // watched whenever
      taken.push([toMin(s.start), toMin(s.end)]);
    }
    for (const b of busy || []) taken.push([toMin(b.start), toMin(b.end)]);
    const free = Math.max(0, end - nowMin) - busyMinutes(taken, nowMin, end);
    return Math.max(0, Math.min(cap, Math.round((Math.max(0, free) / 60) * 2) / 2));
  }

  /** למה אין זמן פנוי היום: כמה נשאר עד סוף יום הלימודים, וכמה מזה תפוס בשיעורים וביומן. */
  function noFreeText(sessions, now, dayEnd, busy) {
    const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const end = toMin(dayEnd || "19:30"), from = Math.max(now.getHours() * 60 + now.getMinutes(), 8 * 60);
    if (from >= end) return "יום הלימודים הסתיים (" + (dayEnd || "19:30") + ").";
    const hrs = (m) => { const h = Math.round((m / 60) * 2) / 2; return (Number.isInteger(h) ? h : h.toFixed(1)) + " ש׳"; };
    const classes = sessions.filter((s) => !(s.session && (s.session.recorded || s.session.online))).map((s) => [toMin(s.start), toMin(s.end)]);
    const cal = (busy || []).map((b) => [toMin(b.start), toMin(b.end)]);
    const parts = [];
    const c = busyMinutes(classes, from, end), y = busyMinutes([...classes, ...cal], from, end) - c; // יומן = מה שלא כבר נספר כשיעור
    if (c) parts.push("שיעורים " + hrs(c));
    if (y) parts.push("תפוס ביומן " + hrs(y));
    return "עד " + (dayEnd || "19:30") + " נשארו " + hrs(end - from) + (parts.length ? ", ומתוכן " + parts.join(" ו") : "") + ", ולכן אין חלון פנוי.";
  }

  /** תווית דחיפות קצרה ובולטת לפי הימים שנשארו: באיחור, היום, מחר, עוד יומיים. אחרת null. */
  function dueBadge(daysLeft) {
    if (daysLeft === null || daysLeft === undefined || Number.isNaN(daysLeft)) return null;
    if (daysLeft < 0) return { text: daysLeft === -1 ? "באיחור של יום" : `באיחור של ${-daysLeft} ימים`, cls: "now" };
    if (daysLeft === 0) return { text: "היום", cls: "now" };
    if (daysLeft === 1) return { text: "מחר", cls: "soon" };
    if (daysLeft === 2) return { text: "עוד יומיים", cls: "soon" };
    return null;
  }

  // ---------- מדד: כמה מהתוכנית היומית בוצעה ----------
  /**
   * log: { "YYYY-MM-DD": [מזהי משימות שהיו בתוכנית של אותו בוקר] }.
   * isDone(id): האם המשימה הושלמה. נספרים רק ימים שעברו (לא היום), בחלון של `days` ימים אחורה.
   * מחזיר { days: כמה ימים נספרו, planned, done, pct } וב-pct הערך null כשאין עדיין נתונים.
   */
  function adherence(log, isDone, now, days) {
    const today = iso(now), from = iso(addDays(now, -(days || 14)));
    let n = 0, planned = 0, done = 0;
    for (const [d, ids] of Object.entries(log || {})) {
      if (d >= today || d < from || !ids || !ids.length) continue;
      n++; planned += ids.length; done += ids.filter(isDone).length;
    }
    return { days: n, planned, done, pct: planned ? Math.round((done / planned) * 100) : null };
  }

  // ---------- יומן Google: מאירועים לזמן תפוס (שלב 3, פונקציות טהורות) ----------
  const CAL_TZ = "Asia/Jerusalem";

  /** שעון קיר באזור הזמן: מחזיר { date: "YYYY-MM-DD", min: דקות מחצות }. מתחשב במעבר שעון חורף וקיץ. */
  function wallClock(dateTime, tz) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz || CAL_TZ, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(dateTime));
    const g = (t) => parts.find((p) => p.type === t).value;
    return { date: `${g("year")}-${g("month")}-${g("day")}`, min: Number(g("hour")) * 60 + Number(g("minute")) };
  }
  const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  /**
   * events: אירועים בצורת Google Calendar (start/end עם dateTime, status, transparency).
   * מחזיר קטעי זמן תפוס ליום אחד, בפורמט שמקבלת freeHoursToday: [{ start: "HH:MM", end: "HH:MM" }].
   * מדלגים על: אירוע שבוטל, אירוע שמסומן "פנוי", אירוע של יום שלם, ואירוע שהאפליקציה עצמה כתבה.
   */
  function calendarBusyForDay(events, dateIso, tz) {
    const out = [];
    for (const e of events || []) {
      if (e.status === "cancelled" || e.transparency === "transparent") continue;
      if (!e.start || !e.start.dateTime || !e.end || !e.end.dateTime) continue; // יום שלם
      if (e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.copilot) continue;
      const s = wallClock(e.start.dateTime, tz), f = wallClock(e.end.dateTime, tz);
      if (s.date > dateIso || f.date < dateIso) continue;
      const a = s.date < dateIso ? 0 : s.min;
      const b = f.date > dateIso ? 1440 : f.min;
      if (b > a) out.push({ start: hhmm(a), end: hhmm(b), ...(e.study ? { study: true } : {}), ...(e.title ? { title: e.title, courseId: e.courseId } : {}) });
    }
    return out.sort((x, y) => x.start.localeCompare(y.start));
  }

  // ---------- שעות בפועל: שיבוץ בלוקים לתוך חלונות פנויים ----------
  const hmMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

  /** חלונות פנויים [התחלה, סוף] בדקות: בין from ל-end, בלי הקטעים התפוסים. */
  function freeWindows(from, end, taken) {
    const busy = taken
      .map(([a, b]) => [Math.max(a, from), Math.min(b, end)])
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    const out = [];
    let cur = from;
    for (const [a, b] of busy) {
      if (a > cur) out.push([cur, a]);
      if (b > cur) cur = b;
    }
    if (cur < end) out.push([cur, end]);
    return out;
  }

  /**
   * מכבד את מה ששובץ ידנית (planned: {id: {date,start,end}}), בלי לשנות את הסדר של buildPlan:
   * מה ששובץ להיום נכנס לרשימת היום עם השעות שלה, ומה ששובץ ליום אחר לא מקבל שעה היום.
   */
  function applyPlanned(plan, planned, todayIso) {
    const p = planned || {};
    const elsewhere = (it) => p[it.id] && p[it.id].date > todayIso;
    const here = (it) => p[it.id] && p[it.id].date === todayIso;
    const fixed = (it) => (here(it) ? { ...it, fixedStart: p[it.id].start, fixedEnd: p[it.id].end, hours: (hmMin(p[it.id].end) - hmMin(p[it.id].start)) / 60 } : it);
    const today = [...plan.today.filter((it) => !elsewhere(it)), ...[...plan.week, ...plan.later].filter(here)].map(fixed);
    const inToday = new Set(today.map((it) => it.id));
    const week = [...plan.today.filter(elsewhere), ...plan.week.filter((it) => !inToday.has(it.id))];
    return { ...plan, today, week, later: plan.later.filter((it) => !inToday.has(it.id)), planned: today.reduce((s, it) => s + (it.hours || 0), 0) };
  }

  /**
   * נותן לכל פריט בתוכנית (בסדר שקבע buildPlan, בלי לשנות אותו) שעת התחלה וסיום בתוך חלון פנוי.
   * opts: { now, from ("HH:MM", ליום עתידי), dayEnd, sessions (כמו sessionsOnDate), busy ([{start,end}]), reserved ([{start,end}]) }.
   * תפוס: שיעור בקמפוס שלא בוטל (מוקלט או זום לא תופס), אירועי יומן, בלוקים שמורים. הכול בשעון קיר (בלי הזזת שעון).
   * הבלוק לא מפוצל ולא נדחס: אם אין חלון רציף בגודלו, או שהשלב הקודם באותו קורס לא שובץ, הפריט מסומן unscheduled.
   * בתוך קורס: הרצאה, אחריה תרגול, אחריו דף עבודה; אף אחד לא מתחיל לפני שהקודם נגמר.
   * מחזיר עותקים עם start/end ("HH:MM", התחלה מעוגלת ל-5 דקות) ו-unscheduled.
   */
  function assignSlots(items, opts) {
    const o = opts || {};
    const end = hmMin(o.dayEnd || "19:30");
    const nowMin = o.now ? o.now.getHours() * 60 + o.now.getMinutes() : 0;
    const from = o.from ? hmMin(o.from) : Math.max(Math.ceil(nowMin / 5) * 5, 8 * 60);
    const taken = [];
    for (const s of o.sessions || []) {
      if (s.cancelled) continue;
      if (s.session && (s.session.recorded || s.session.online)) continue;
      taken.push([hmMin(s.start), hmMin(s.end)]);
    }
    for (const b of [...(o.busy || []), ...(o.reserved || [])]) taken.push([hmMin(b.start), hmMin(b.end)]);
    for (const it of items) if (it.fixedStart) taken.push([hmMin(it.fixedStart), hmMin(it.fixedEnd)]);
    let windows = freeWindows(from, end, taken);
    const ends = {};   // קורס -> דרגה -> סוף הבלוק האחרון ששובץ
    const stuck = {};  // קורס -> הדרגה הנמוכה ביותר שלא שובצה
    return items.map((it) => {
      const rank = courseRank(it), cid = it.courseId;
      const seq = !!cid && rank !== null;
      let notBefore = from;
      if (it.fixedStart) {
        if (seq) { ends[cid] = ends[cid] || {}; ends[cid][rank] = Math.max(ends[cid][rank] || 0, hmMin(it.fixedEnd)); }
        return { ...it, start: it.fixedStart, end: it.fixedEnd, unscheduled: false };
      }
      if (seq) {
        if (stuck[cid] !== undefined && stuck[cid] < rank) return { ...it, unscheduled: true };
        for (const [r, e] of Object.entries(ends[cid] || {})) if (Number(r) < rank) notBefore = Math.max(notBefore, e);
      }
      const len = Math.round((it.hours || 0) * 60);
      let placed = null;
      for (let i = 0; i < windows.length && len > 0 && !placed; i++) {
        const [a, b] = windows[i];
        const st = Math.max(a, Math.ceil(notBefore / 5) * 5);
        if (st + len > b) continue;
        placed = [st, st + len];
        windows = [...windows.slice(0, i), ...(st > a ? [[a, st]] : []), ...(st + len < b ? [[st + len, b]] : []), ...windows.slice(i + 1)];
      }
      if (!placed) {
        if (seq && (stuck[cid] === undefined || rank < stuck[cid])) stuck[cid] = rank;
        return { ...it, unscheduled: true };
      }
      if (seq) { ends[cid] = ends[cid] || {}; ends[cid][rank] = Math.max(ends[cid][rank] || 0, placed[1]); }
      return { ...it, start: hhmm(placed[0]), end: hhmm(placed[1]), unscheduled: false };
    });
  }

  /** שורה מ-calendar_busy: כוכבית לפני שעת ההתחלה מסמנת בלוק לימוד (זמן שמיועד ללימוד, לא תפוס לתוכנית היומית). */
  function busyFromRow(r) {
    const study = String(r.start_time).startsWith("*");
    return { start: String(r.start_time).replace("*", ""), end: r.end_time, study, ...(r.title ? { title: r.title, courseId: r.course_id } : {}) };
  }

  // ---------- אירועי לימוד עם כותרת: רק של קורס מהנתונים, ובספק בלי כותרת ----------
  const SESSION_WORDS = { lecture: /הרצאה|צפייה|הקלטה/, tutorial: /תרגול/, workshop: /מפגש|סדנה/ };
  const NEVER_A_SESSION = /דף|תרגיל|עבודה|שיעורי בית|חזרה|מבחן|בוחן|בחינה|מועד|הגנה|פרוי?יקט|מצגת|פרזנטציה/;
  const STUDY_WORDS = /הרצאה|צפייה|הקלטה|תרגול|מפגש|מעבדה|שיעור|לימוד|תרגיל|דף עבודה|הגשת עבודה|חזרה|מבחן|בוחן|בחינה|הגנה|פרוי?יקט|מצגת|פרזנטציה/;
  const MOVED_WORDS = /הועבר|הוזז|נדחה|במקום/;
  // צפייה בהקלטה בזמן אחר מחליפה את המפגש של אותו שבוע, גם כשהוא בקמפוס
  const RECORDING_WORDS = /הקלטה|מוקלט|צפייה/;
  // "השלמה" היא על מפגש שכבר עבר: לא מורידה את המפגש הקרוב
  const MAKEUP_WORDS = /השלמה|להשלים/;

  /**
   * לאיזה קורס שייכת כותרת של אירוע. מספר קורס מספיק. שם (מלא או קצר) מספיק רק כשזו כל הכותרת
   * או כשיש בה גם מילת לימוד. שני קורסים או אף אחד: null, והכותרת לא נשמרת.
   */
  function courseOfTitle(title, courses) {
    const t = String(title || "").trim();
    const hit = (term) => !!term && new RegExp("(^|[^\\p{L}\\p{N}])" + String(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^\\p{L}\\p{N}])", "u").test(t);
    const named = (n) => hit(n) && (t === n || STUDY_WORDS.test(t.replace(n, "")));
    const found = (courses || []).filter((c) => hit(c.code) || named(c.name) || named(c.short));
    return found.length === 1 ? found[0].id : null;
  }

  const sessionKey = (s) => s.date + "|" + s.course.id + "|" + s.start;

  /**
   * אילו מפגשים קבועים בשבוע של dateStr מוחלפים באירוע מהיומן, כדי שלא יופיעו שניהם.
   * שיעור בקמפוס באותן שעות נשאר (עם החדר) והאירוע הוא שמוסתר, ראי shownTitled.
   * מוחלף: מפגש מוקלט או בזום באותן שעות, או (אם הכותרת אומרת הרצאה או תרגול) מפגש מוקלט/בזום, או אירוע שכתוב בו שהועבר.
   * דף עבודה, תרגיל ומבחן לא מחליפים כלום. מפגש בלי אירוע מתאים נשאר.
   */
  function replacedSessions(courses, semester, events, dateStr) {
    const first = addDays(parseDate(dateStr), -parseDate(dateStr).getDay());
    const week = [...Array(7).keys()].map((i) => iso(addDays(first, i)));
    const sessions = week.flatMap((d) => sessionsOnDate(courses, semester, d));
    const todo = (events || []).filter((e) => e.courseId && e.title && week.includes(e.date) && !NEVER_A_SESSION.test(e.title))
      .map((e) => ({ ...e, type: Object.keys(SESSION_WORDS).find((k) => SESSION_WORDS[k].test(e.title)) }))
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const used = new Set();
    const movedClasses = []; // אירועים שהחליפו שיעור בקמפוס: הם תופסים זמן בשעה החדשה
    const flexible = (s) => !!(s.session.recorded || s.session.online);
    const sameKind = (e, s) => s.course.id === e.courseId && (!e.type || s.session.type === e.type) && !used.has(sessionKey(s));
    const sameTime = (e, s) => s.date === e.date && Math.min(hmMin(e.end), hmMin(s.end)) - Math.max(hmMin(e.start), hmMin(s.start)) >= (hmMin(s.end) - hmMin(s.start)) / 2;
    const attending = new Set(); // שיעור בקמפוס שיש לו אירוע באותן שעות: היא שם, ושום אירוע אחר לא מחליף אותו
    const rest = todo.filter((e) => {
      const s = sessions.find((x) => sameKind(e, x) && sameTime(e, x));
      if (s) (flexible(s) ? used : attending).add(sessionKey(s));
      return !s;
    });
    for (const e of rest) {
      if (!e.type || MAKEUP_WORDS.test(e.title)) continue;
      const gap = (s) => Math.abs(parseDate(s.date).getTime() - parseDate(e.date).getTime());
      const s = sessions.filter((x) => sameKind(e, x) && !attending.has(sessionKey(x)) && (flexible(x) || MOVED_WORDS.test(e.title) || RECORDING_WORDS.test(e.title))).sort((a, b) => gap(a) - gap(b))[0];
      if (s) used.add(sessionKey(s));
      if (s && !flexible(s)) movedClasses.push(e);
    }
    return Object.assign(used, { movedClasses });
  }

  /** אירועים עם כותרת שמוצגים: בלי אלה שהם בעצם שיעור שכבר מוצג (אותו קורס, אותן שעות). */
  function shownTitled(events, sessions) {
    // כפילות = אותו קורס ואותן שעות (עד רבע שעה), או חפיפה של חצי מהשיעור באירוע שאורכו עד כפול ממנו. בלוק לימוד ארוך אינו כפילות
    const dup = (e) => sessions.some((s) => s.course.id === e.courseId && ((Math.abs(hmMin(e.start) - hmMin(s.start)) <= 15 && Math.abs(hmMin(e.end) - hmMin(s.end)) <= 15)
      || (hmMin(e.end) - hmMin(e.start) <= 2 * (hmMin(s.end) - hmMin(s.start)) && Math.min(hmMin(e.end), hmMin(s.end)) - Math.max(hmMin(e.start), hmMin(s.start)) >= (hmMin(s.end) - hmMin(s.start)) / 2)));
    return (events || []).filter((e) => NEVER_A_SESSION.test(e.title) || !dup(e));
  }

  /**
   * הצעות שיבוץ לשבוע הקרוב (ימים א׳ עד ה׳). הסדר מגיע מ-buildPlan בלבד; כאן רק מוצאים חלונות.
   * opts: now, days, dayEnd, perDay (שעות), sessionsOn(iso), busyOn(iso), planned { id: {date,start,end} }.
   * כל פריט מקבל לכל היותר בלוק אחד, ולא אחרי מועד ההגשה שלו. משימה שכבר שובצה לא מוצעת שוב.
   */
  function suggestWeek(list, opts) {
    const o = Object.assign({ days: 7, perDay: 4, dayEnd: "19:30", planned: {} }, opts || {});
    const today = iso(o.now);
    let queue = orderWithinCourse(list.filter((x) => !o.planned[x.id]));
    const out = [];
    for (let i = 0; i < o.days; i++) {
      const d = addDays(o.now, i), date = iso(d);
      if (d.getDay() > 4) continue; // שישי ושבת
      const sessions = (o.sessionsOn ? o.sessionsOn(date) : []).filter((s) => !s.cancelled);
      const busy = o.busyOn ? o.busyOn(date) : [];
      const approved = Object.entries(o.planned).filter(([, p]) => p.date === date).map(([id, p]) => ({ id, ...p }));
      // גם מפגש מוקלט או בזום תופס את השעה שלו: הוא מצויר ביומן, והצעה מעליו נראית כהתנגשות
      const taken = sessions.map((s) => [hmMin(s.start), hmMin(s.end)]);
      for (const b of [...busy, ...approved]) taken.push([hmMin(b.start), hmMin(b.end)]);
      const nowMin = o.now.getHours() * 60 + o.now.getMinutes();
      const from = date === today ? Math.max(Math.ceil(nowMin / 30) * 30, 9 * 60) : 9 * 60; // לא מציעים לפני 09:00
      let windows = freeWindows(from, hmMin(o.dayEnd), taken);
      let left = o.perDay * 60 - approved.reduce((s, p) => s + hmMin(p.end) - hmMin(p.start), 0);
      const items = [];
      for (const it of queue) {
        if (left < 30 || items.length >= 3) break;
        if (it.due && date > it.due && it.due >= today) continue;
        if (it.snoozed && date === today) continue;
        const at = windows.findIndex(([a, b]) => b - a >= 30);
        if (at < 0) break;
        const [a, b] = windows[at];
        const len = Math.floor(Math.min(Math.max(30, Math.round((it.effort || 1) * 2) * 30), 120, b - a, left) / 30) * 30;
        windows = [...windows.slice(0, at), ...(a + len < b ? [[a + len, b]] : []), ...windows.slice(at + 1)];
        left -= len;
        items.push({ ...it, start: hhmm(a), end: hhmm(a + len) });
      }
      const used = new Set(items.map((x) => x.id));
      if (!o.repeat) queue = queue.filter((x) => !used.has(x.id)); // repeat: חלופות לאותו פריט, אחת בכל יום
      out.push({ date, sessions, busy, approved, items });
    }
    return out;
  }

  /** קישור שפותח אירוע מוכן ביומן Google. האישור והשמירה נעשים שם, ולכן לאפליקציה לא נדרשת הרשאת כתיבה. */
  function gcalLink(date, start, end, title) {
    const stamp = (t) => date.replace(/-/g, "") + "T" + t.replace(":", "") + "00";
    return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: title, dates: stamp(start) + "/" + stamp(end), ctz: "Asia/Jerusalem" });
  }

  /**
   * שיעור מוקלט או בזום אפשר לצפות בו בכל שעה, ולכן אירוע ביומן שרק משקף אותו לא אמור לתפוס זמן.
   * מסירים קטע תפוס שחופף לפחות 70 אחוז משיעור כזה. שיעור בקמפוס כבר מופחת בנפרד, והאיחוד של
   * busyMinutes מונע ספירה כפולה.
   */
  function dropSessionEchoes(busy, sessions) {
    const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const flexible = (sessions || []).filter((s) => s.session && (s.session.recorded || s.session.online));
    return (busy || []).filter((b) => {
      const a = toMin(b.start), z = toMin(b.end);
      return !flexible.some((s) => {
        const sa = toMin(s.start), sz = toMin(s.end);
        const overlap = Math.min(z, sz) - Math.max(a, sa);
        return overlap > 0 && overlap / Math.min(z - a, sz - sa) >= 0.7;
      });
    });
  }

  /**
   * מה שמוצג בלו״ז: אירוע ביומן שהוא בעצם שיעור שכבר מוצג לא מוצג שוב מעליו.
   * "בעצם שיעור" = מתחיל וגם נגמר עד רבע שעה ממנו. אירוע שרק חופף (משמרת, תור לרופא) נשאר.
   */
  function shownBusy(busy, sessions) {
    const near = (a, b) => Math.abs(hmMin(a) - hmMin(b)) <= 15;
    return (busy || []).filter((b) => !(sessions || []).some((s) => near(b.start, s.start) && near(b.end, s.end)));
  }

  // ---------- כתיבת בלוקים ליומן ייעודי (שלב 3, כתיבה) ----------
  // הכול טהור: האפליקציה בונה את מה שיכתב ומציגה אותו, והאוטומציה משתמשת באותן פונקציות בדיוק.

  /** מפתח יציב לבלוק: תאריך + מזהה הפריט בתוכנית. אותו בלוק מקבל תמיד אותו מפתח. */
  const blockKey = (date, itemId) => `${date}|${itemId}`;

  /** hash של 53 ביט (cyrb53), כדי לא להסתמך על crypto שלא קיים באותו אופן בדפדפן ובאוטומציה. */
  function cyrb53(str, seed) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  /**
   * מזהה אירוע ב-Google לפי מפתח הבלוק. Google מקבל מזהה שנבחר על ידינו אם הוא מורכב מ-0-9 ומ-a-v
   * ואורכו 5 עד 1024 תווים. אותו מפתח = אותו מזהה, ולכן הכתיבה חוזרת על עצמה בלי כפילויות.
   */
  function blockEventId(key) {
    const hex = (n) => n.toString(16).padStart(14, "0");
    return "cp" + hex(cyrb53(key, 1)) + hex(cyrb53(key, 2));
  }

  /** כותבים לשבעת הימים הקרובים. */
  const WRITE_DAYS = 7;
  const writeWindow = (todayIso) => Array.from({ length: WRITE_DAYS }, (_, i) => iso(addDays(parseDate(todayIso), i)));

  /**
   * מפריטי התוכנית של יום אחד (אחרי assignSlots) לבלוקים שאפשר לכתוב. פריט בלי שעה לא נכנס.
   * label(courseId) מחזיר שם קצר של קורס. הכותרת היא מה שהיא תראה ביומן.
   */
  function plannedBlocks(planItems, dateIso, label) {
    return (planItems || []).filter((it) => it.start && it.end && !it.unscheduled).map((it) => {
      const course = label ? label(it.courseId) : "";
      return {
        key: blockKey(dateIso, it.id), date: dateIso, start: it.start, end: it.end,
        title: (course ? course + " · " : "") + it.title,
        courseId: it.courseId || null, itemId: it.id, sessionType: it.sessionType || null, sessionDate: it.sessionDate || null,
      };
    });
  }

  /** בלוק של הרצאה או תרגול שבוטלו כבר לא קיים. מוחקים אותו ולא מסמנים. */
  function dropCancelledBlocks(blocks, courses, semester) {
    const cancelled = new Set();
    for (const b of blocks) {
      if (!b.sessionDate || !b.courseId || !b.sessionType) continue;
      for (const s of weekSessions(courses, semester, startOfWeek(parseDate(b.sessionDate)))) {
        if (s.cancelled && s.date === b.sessionDate && s.course.id === b.courseId && s.session.type === b.sessionType) cancelled.add(b.key);
      }
    }
    return blocks.filter((b) => !cancelled.has(b.key));
  }

  /**
   * שיבוץ אוטומטי: הבלוקים של היום מהתוכנית, ושל ששת הימים הבאים מההצעות לשבוע.
   * week: התוצאה של suggestWeek. משימה שכבר משובצת היום לא משובצת שוב בהמשך השבוע.
   */
  function autoBlocks(todayBlocks, week, todayIso, label) {
    const win = new Set(writeWindow(todayIso));
    const taken = new Set(todayBlocks.map((b) => b.itemId));
    const later = (week || []).filter((d) => d.date > todayIso && win.has(d.date))
      .flatMap((d) => plannedBlocks(d.items.filter((i) => !taken.has(i.id)), d.date, label));
    return todayBlocks.concat(later);
  }

  /**
   * מה לשנות ב-accepted_blocks כדי שיתאים ל-desired. בלוק שכבר התחיל היום לא זז ולא נמחק,
   * ולא נוצר בלוק חדש בשעה שכבר עברה. ימים שעברו לא נוגעים בהם.
   * owned: מפתחות שהשיבוץ האוטומטי כתב. רק אותם מסירים; מה שאושר ידנית נשאר.
   */
  function autoBlockDiff(desired, accepted, todayIso, nowHHMM, owned) {
    const have = new Map((accepted || []).filter((r) => r.date >= todayIso).map((r) => [r.block_key, r]));
    const started = (date, start) => date === todayIso && start <= nowHHMM;
    const locked = new Set([...have.values()].filter((r) => started(r.date, r.start_time)).map((r) => r.block_key));
    const want = new Set(desired.map((b) => b.key));
    const upsert = desired.filter((b) => {
      if (locked.has(b.key) || started(b.date, b.start)) return false;
      const r = have.get(b.key);
      return !r || r.start_time !== b.start || r.end_time !== b.end || r.title !== b.title;
    });
    const mine = new Set(owned || []);
    const remove = [...have.keys()].filter((k) => mine.has(k) && !want.has(k) && !locked.has(k));
    return { upsert, remove };
  }

  /** כיבוי השיבוץ: מוחקים רק את מה שהשיבוץ כתב ועוד לא התחיל. */
  function autoOffKeys(accepted, owned, todayIso, nowHHMM) {
    const mine = new Set(owned || []);
    return (accepted || []).filter((r) => mine.has(r.block_key) && (r.date > todayIso || (r.date === todayIso && r.start_time > nowHHMM))).map((r) => r.block_key);
  }

  /** מה אמור להיות ביומן: הבלוקים שאושרו, בלי מבוטלים, רק בשבעת הימים הקרובים, בלי כפילויות. */
  function desiredBlocks(accepted, todayIso, courses, semester) {
    const win = new Set(writeWindow(todayIso));
    const seen = new Set();
    const inWindow = (accepted || []).filter((b) => win.has(b.date) && !seen.has(b.key) && seen.add(b.key));
    return dropCancelledBlocks(inWindow, courses, semester).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  }

  /** אסור לכתוב כשהסנכרון מהיומן ישן או נכשל: התוכנית נבנתה על זמינות לא עדכנית. */
  function canWriteBlocks(syncRows, now) {
    const cal = syncHealth(syncRows, now).items.find((i) => i.source === "5-calendar-sync");
    if (!cal) return { ok: false, reason: "סנכרון היומן עוד לא רץ" };
    if (cal.status !== "ok") return { ok: false, reason: "נתוני היומן ישנים או שהסנכרון נכשל" };
    return { ok: true, reason: "" };
  }

  /**
   * ההבדל בין מה שאמור להיות ביומן (desired) לבין מה שכבר נכתב (rows, שורות block_events) ומה שיש בפועל ב-Google (remote).
   * rows: [{ block_key, event_id, date, start_time, end_time, title, state: "ok"|"moved"|"removed" }]
   * remote: { [event_id]: { exists, ours, date, start, end } } – השעות בשעון קיר, אחרי wallClock.
   * מחזיר { create, update, remove, markMoved, markRemoved, dropRows, foreign, keep } – אף פעולה לא נוגעת באירוע שהאפליקציה לא יצרה.
   * בלוק שהוזז ב-Google נשאר במקומו (ורק נרשם כמוזז, והתוכנית מתכננת סביבו). בלוק שנמחק ב-Google לא נוצר מחדש.
   * שורות מלפני היום נשארות כמו שהן.
   */
  function diffBlockEvents(desired, rows, remote, todayIso) {
    const out = { create: [], update: [], remove: [], markMoved: [], markRemoved: [], dropRows: [], foreign: [], keep: [] };
    const want = new Map((desired || []).map((b) => [b.key, b]));
    const have = new Map();
    for (const r of rows || []) {
      if (r.date < todayIso) continue;
      have.set(r.block_key, r);
      const rem = (remote || {})[r.event_id];
      const b = want.get(r.block_key);
      if (!rem || !rem.exists) { // נמחק ב-Google על ידיה
        if (b && r.state !== "removed") out.markRemoved.push({ key: r.block_key, eventId: r.event_id });
        else if (b) out.keep.push(r.block_key);
        else out.dropRows.push({ key: r.block_key, eventId: r.event_id });
        continue;
      }
      if (!rem.ours) { out.foreign.push(r.event_id); out.dropRows.push({ key: r.block_key, eventId: r.event_id }); continue; }
      if (!b) { out.remove.push({ key: r.block_key, eventId: r.event_id }); continue; }
      const same = rem.date === r.date && rem.start === r.start_time && rem.end === r.end_time;
      if (!same) { // הוזז ב-Google
        out.markMoved.push({ key: r.block_key, eventId: r.event_id, date: rem.date, start: rem.start, end: rem.end, title: r.title });
        continue;
      }
      if (r.state === "moved") { out.keep.push(r.block_key); continue; }
      if (b.date !== r.date || b.start !== r.start_time || b.end !== r.end_time || b.title !== r.title) out.update.push({ ...b, eventId: r.event_id });
      else out.keep.push(r.block_key);
    }
    for (const b of want.values()) if (!have.has(b.key)) out.create.push({ ...b, eventId: blockEventId(b.key) });
    return out;
  }

  /** בלוקים שהוזזו ב-Google לאותו יום: האפליקציה מתכננת סביבם (reserved ב-assignSlots). */
  function movedReserved(rows, dateIso) {
    return (rows || []).filter((r) => r.state === "moved" && r.date === dateIso).map((r) => ({ start: r.start_time, end: r.end_time }));
  }

  /**
   * Catch-up queue from the pace tracker. Fresh items (≤7 days) are due before the next tutorial
   * (lectures) or within a week. Older backlog is spread out: `perDay` items per day, oldest first,
   * lecture before tutorial – so a big backlog becomes a steady plan instead of a wall of tasks.
   */
  function catchupItems(courses, semester, now, seen, perDay) {
    const fresh = [], backlog = [];
    for (const c of courses) {
      const p = paceStatus(c, semester, now, seen);
      const nextTut = p.pace.tutorial && p.pace.tutorial.next;
      for (const it of p.items.filter((x) => !x.seen && !x.attendance)) {
        const base = { id: "pace|" + it.key, paceKey: it.key, kind: "catchup", sessionType: it.type, courseId: c.id, title: `${it.label} (${fmt(it.date)})`, sessionDate: it.date };
        if (it.age <= 7) {
          const due = it.type === "lecture" && nextTut ? nextTut.date : iso(addDays(parseDate(it.date), 7));
          fresh.push({ ...base, due, reason: it.type === "lecture" && nextTut ? `לפני התרגול ב-${fmtLong(nextTut.date)}` : "מהשבוע האחרון" });
        } else backlog.push(base);
      }
    }
    backlog.sort((a, b) => a.sessionDate.localeCompare(b.sessionDate) || (a.sessionType === "lecture" ? -1 : 1));
    const n = perDay || 2;
    backlog.forEach((b, i) => {
      b.due = iso(addDays(now, Math.floor(i / n) + 1));
      b.reason = `השלמת פיגור · ${n} ביום (${i + 1} מתוך ${backlog.length})`;
    });
    return [...fresh, ...backlog];
  }

  // ---------- semester load heatmap ----------
  /** Weeks from semester start to end of exams, with a load score from deadlines/exams. */
  function weekLoad(deadlines, semester, now) {
    const first = startOfWeek(parseDate(semester.start));
    const lastDate = parseDate((semester.examPeriod && semester.examPeriod.end) || semester.end);
    const weeks = [];
    for (let ws = first, i = 1; ws <= lastDate; ws = addDays(ws, 7), i++) {
      const we = addDays(ws, 6);
      const items = deadlines.filter((d) => { const x = parseDate(d.date); return x >= ws && x <= we && !d.moedB; });
      const load = items.reduce((s, d) => s + (d.kind === "exam" ? Math.max(d.weight || 0, 40) : d.weight || 5), 0);
      const teaching = ws <= parseDate(semester.end);
      weeks.push({ n: i, start: iso(ws), end: iso(we), items, load, teaching, current: now >= ws && now <= addDays(we, 1) });
    }
    return weeks;
  }

  /** Teaching week number (1-based) or null outside the semester. */
  function semesterWeek(semester, now) {
    const first = startOfWeek(parseDate(semester.start));
    const n = Math.floor((startOfDay(now).getTime() - first.getTime()) / (7 * DAY_MS)) + 1;
    const total = Math.floor((startOfWeek(parseDate(semester.end)).getTime() - first.getTime()) / (7 * DAY_MS)) + 1;
    return { n: n >= 1 && n <= total ? n : null, total };
  }

  // ---------- spaced review ----------
  const REVIEW_STEPS = [
    { days: 1, label: "יום אחרי" },
    { days: 7, label: "שבוע אחרי" },
    { days: 28, label: "חודש אחרי" },
  ];
  /**
   * seen: {key: true | "YYYY-MM-DD"}; sessionDates: {key: "YYYY-MM-DD"}.
   * Reviews are scheduled only when the session was seen within 10 days of happening
   * (catching up on an old backlog does not flood the list).
   */
  function dueReviews(seen, sessionDates, reviewed, now) {
    const out = [];
    for (const [key, val] of Object.entries(seen || {})) {
      if (typeof val !== "string") continue;
      const sDate = sessionDates[key];
      if (!sDate || daysUntil(sDate, parseDate(val)) < -10) continue;
      for (let i = 0; i < REVIEW_STEPS.length; i++) {
        const step = REVIEW_STEPS[i];
        const rKey = `${key}|r${i}`;
        if (reviewed && reviewed[rKey]) continue;
        const due = iso(addDays(parseDate(val), step.days));
        if (daysUntil(due, now) <= 0) { out.push({ key, rKey, due, step: step.label }); break; }
        break; // later steps wait for the earlier one
      }
    }
    return out;
  }

  // ---------- week view lanes ----------
  /** Side-by-side lanes for overlapping events. Adds .lane and .lanes to each event. */
  function layoutLanes(events) {
    const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const evs = [...events].sort((a, b) => toMin(a.start) - toMin(b.start));
    let cluster = [], clusterEnd = -1;
    const flush = () => {
      const laneEnds = [];
      for (const e of cluster) {
        let lane = laneEnds.findIndex((end) => end <= toMin(e.start));
        if (lane === -1) { lane = laneEnds.length; laneEnds.push(0); }
        laneEnds[lane] = toMin(e.end);
        e.lane = lane;
      }
      for (const e of cluster) e.lanes = laneEnds.length;
      cluster = [];
    };
    for (const e of evs) {
      if (cluster.length && toMin(e.start) >= clusterEnd) flush();
      cluster.push(e);
      clusterEnd = Math.max(clusterEnd, toMin(e.end));
    }
    if (cluster.length) flush();
    return evs;
  }

  /** צבע בהיר מדי לטקסט לבן (ניגודיות נמוכה מ-3 מול לבן), למשל צהוב. מקבל "#rrggbb"; כל ערך אחר נחשב כהה. */
  function isLight(color) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(color || "").trim());
    if (!m) return false;
    const [r, g, b] = m.slice(1).map((h) => { const c = parseInt(h, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
  }

  /**
   * חזרות מרווחות כבויות: איפוס חד-פעמי, כי ברירת המחדל הישנה (דלוקות) נשמרה במצב של מי שכבר השתמשה.
   * אחרי האיפוס הבחירה שלה נשמרת. מחזיר true אם המצב השתנה.
   */
  function resetReviewsOnce(saved) {
    if (!saved || saved.reviewsReset) return false;
    saved.reviews = false;
    saved.reviewsReset = true;
    return true;
  }

  // ---------- מסך "מטלות": הגשות ומשימות אישיות ----------
  /** done = הוגשה, work = יש שעות שנשארו אחרי עבודה, new = לא התחילה. */
  function assignmentStatus(item, st) {
    const s = st || {};
    if ((s.done || {})[item.id]) return "done";
    return (((s.progress || {})[item.id] || {}).remaining || 0) > 0 ? "work" : "new";
  }

  /** late = התאריך עבר, urgent = היום ועד 7 ימים, next = 8 עד 14, later = 15 ימים והלאה, undated = בלי תאריך. */
  function assignmentGroup(item, todayIso) {
    if (!item.date) return "undated";
    const days = Math.round((Date.parse(item.date) - Date.parse(todayIso)) / 86400000);
    return days < 0 ? "late" : days <= 7 ? "urgent" : days <= 14 ? "next" : "later";
  }

  // פריטים מ-Moodle שאינם מטלות: פורום, תיבת ערעור, הודעת "פרסום" של תרגיל
  const NOT_ASSIGNMENT = /פורום|ערעור|פרסום|forum|appeal/i;
  // כותרת כללית של סעיף ב-Moodle ("תרגולים ועבודות בית") אינה משימה
  const SECTION_TITLE = /^(תרגולים|תרגילים|עבודות|מטלות|הגשות)( ו(תרגולים|תרגילים|עבודות|מטלות|הגשות))*( בית)?$|^תרגולים ועבודות בית$/;
  /** פריט שהגיע ממקור חיצוני (Moodle) ואינו משימה: פורום, ערעור, פרסום או כותרת סעיף. פריט מהקובץ שלה אינו נחשב. */
  // ב-Moodle הכותרת באה לפעמים עם קידומת: "שם הקורס - סמסטר א' - תשפ"ז: תרגולים ועבודות בית". בודקים גם את מה שאחרי ה-: האחרון
  const afterColon = (t) => cleanTitle(String(t || "").split(":").pop());
  const isNoise = (d) => !!(d && d.source && (NOT_ASSIGNMENT.test(d.title || "") || SECTION_TITLE.test(cleanTitle(d.title)) || SECTION_TITLE.test(afterColon(d.title))));

  /** אותה מטלה פעמיים מ-Moodle: אותו קורס ושם, במרחק של עד 3 ימים. נשארת המוקדמת. */
  function dropRepeats(list) {
    const kept = [];
    for (const x of list.slice().sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))) {
      const name = cleanTitle(x.title);
      const twin = x.source && x.date && kept.find((k) => k.source && k.date && k.courseId === x.courseId && cleanTitle(k.title) === name
        && Math.abs(Date.parse(k.date) - Date.parse(x.date)) <= 3 * 864e5);
      if (!twin) kept.push(x);
    }
    return kept;
  }

  /** כל הגשה ומשימה אישית פעם אחת, לפי תאריך. בוחנים, מבחנים ומועד ב' אינם מטלות. סדר תצוגה בלבד, לא תעדוף. */
  function assignments(deadlines, tasks, st, todayIso) {
    const list = [
      ...dropRepeats((deadlines || []).filter((d) => !d.moedB && d.kind !== "exam" && d.kind !== "quiz" && !isNoise(d))),
      ...(tasks || []).map((t) => ({ ...t, custom: true })),
    ];
    return list.map((x) => ({ ...x, status: assignmentStatus(x, st), group: assignmentGroup(x, todayIso) }))
      .sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")) || String(a.time || "").localeCompare(String(b.time || "")));
  }

  // ---------- מה שלא ביומן: היא לא הולכת אליו ----------
  /** התאריכים שהסנכרון האחרון באמת מכסה: מתחילת השבוע (שלו ושל היום) ועד 13 יום אחריו. null כשאין ריצה מוצלחת. */
  function calendarWindow(lastSuccess, now) {
    const last = lastSuccess ? new Date(lastSuccess) : null;
    if (!last || Number.isNaN(last.getTime())) return null;
    const sunday = (d) => iso(addDays(d, -d.getDay()));
    return { from: sunday(last > now ? last : now), to: iso(addDays(last, 13)) };
  }

  /**
   * המפגשים של תאריך שיש להם אירוע תואם ביומן: אותן שעות (עד רבע שעה), או אירוע של אותו קורס שחופף לפחות חצי.
   * אירוע של קורס אחר לא נחשב. מחוץ לחלון, או בלי חלון, כל המפגשים נשארים. זה לא משנה את מעקב הצפייה.
   */
  function attendedSessions(sessions, dateStr, events, window) {
    if (!window || dateStr < window.from || dateStr > window.to) return sessions;
    const today = (events || []).filter((e) => e.date === dateStr);
    const near = (a, b) => Math.abs(hmMin(a) - hmMin(b)) <= 15;
    return sessions.filter((s) => today.some((e) => {
      if (e.courseId && e.courseId !== s.course.id) return false;
      // אירוע עם כותרת שלא זוהה כקורס שלי: מחזיק את השיעור רק אם הכותרת מזכירה אותו
      if (e.title && !e.courseId && !normName(e.title).includes(normName(s.course.short || s.course.name))) return false;
      if (near(e.start, s.start) && near(e.end, s.end)) return true;
      return !!e.courseId && Math.min(hmMin(e.end), hmMin(s.end)) - Math.max(hmMin(e.start), hmMin(s.start)) >= (hmMin(s.end) - hmMin(s.start)) / 2;
    }));
  }

  // ---------- פרויקטים: כמה הגשות עם אותו שדה project ----------
  /** מפתח לציון פריט מיובא: קורס ושם פריט מנורמל. */
  const itemGradeKey = (courseId, name) => courseId + "|" + normName(name);

  /** ציוני פריטים מ-Moodle (קורס, שם פריט, ציון) לפי קורס חד-משמעי: { מפתח: ציון }. */
  function matchItemGrades(rows, courses) {
    const out = {};
    for (const r of rows || []) {
      const g = Number(r && r.grade);
      const c = (courses || []).filter((x) => normName(r && r.course).includes(normName(x.name)));
      if (c.length !== 1 || !normName(r.item) || r.grade === "" || !isFinite(g) || g < 0 || g > 100) continue;
      out[itemGradeKey(c[0].id, r.item)] = g;
    }
    return out;
  }

  /**
   * כרטיס לכל פרויקט. אחוז לחלק: הוגש 100, בעבודה לפי שעות שנעשו מתוך הערכה, אחרת 0.
   * אחוז כולל: ממוצע לפי משקל, ורק אם לכל החלקים יש משקל. ציון רק כשיש gradeItem שהתאים בדיוק לציון שיובא.
   */
  function projects(items, st, todayIso) {
    const s = st || {};
    const by = new Map();
    for (const d of items || []) if (d.project) by.set(d.courseId + "|" + d.project, [...(by.get(d.courseId + "|" + d.project) || []), d]);
    return [...by.values()].map((list) => {
      const parts = list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map((d) => {
        const done = !!(s.done || {})[d.id];
        const p = (s.progress || {})[d.id] || {};
        const total = (p.spent || 0) + (p.remaining || 0);
        const pct = done ? 100 : total > 0 ? Math.round(((p.spent || 0) / total) * 100) : 0;
        const g = d.gradeItem ? ((s.moodle || {}).items || {})[itemGradeKey(d.courseId, d.gradeItem)] : undefined;
        return { id: d.id, title: d.title, date: d.date, weight: Number(d.weight) > 0 ? Number(d.weight) : null, done, pct, status: done ? "done" : pct > 0 ? "work" : "new", days: d.date ? Math.round((Date.parse(d.date) - Date.parse(todayIso)) / 864e5) : null, grade: g === undefined ? null : g };
      });
      const weighted = parts.every((x) => x.weight);
      const sumW = parts.reduce((a, x) => a + (x.weight || 0), 0);
      const graded = parts.filter((x) => x.grade !== null && x.weight);
      const gW = graded.reduce((a, x) => a + x.weight, 0);
      return {
        name: list[0].project, courseId: list[0].courseId, parts,
        weight: weighted ? sumW : null,
        pct: weighted ? Math.round(parts.reduce((a, x) => a + x.pct * x.weight, 0) / sumW) : null,
        grade: gW ? Math.round((graded.reduce((a, x) => a + x.grade * x.weight, 0) / gW) * 10) / 10 : null,
        gradedWeight: gW,
      };
    }).sort((a, b) => String(a.parts[0].date).localeCompare(String(b.parts[0].date)));
  }

  // ---------- remote data (Supabase / automations) ----------
  /** Stable id for a deadline – the app stores "done" marks under it, reminders use it too. */
  function deadlineId(d) {
    return `dl|${d.idDate || d.date}|${d.courseId}|${d.title}`;
  }

  /** מפתח VAPID ציבורי (base64url) לבתים, כמו שהדפדפן דורש בהרשמה. */
  function vapidBytes(key) {
    const b64 = (key + "=".repeat((4 - (key.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }

  // ---------- נורי: מה הדמות אומרת במסך היום ----------
  /**
   * משפט אחד לבועה, או null כשאין מה לומר. התוכנית מגיעה בסדר של buildPlan ולא משתנה.
   * mood: "done" | "class" | "evening" | "open"
   */
  function nuriSay({ nowMin, doneAgoMin, classes, plan, later = [] }) {
    // plan = התוכנית להיום, later = בהמשך השבוע (רק כדי למצוא הגשה של מחר)
    const all = [...plan, ...later];
    if (doneAgoMin !== null && doneAgoMin < 10) return { mood: "done", text: "יאללה, זה מאחורייך. קחי רגע לנשום." };
    const cls = classes.find((c) => {
      const [h, m] = c.start.split(":").map(Number), wait = h * 60 + m - nowMin;
      return wait >= 10 && wait <= 60;
    });
    if (cls) {
      const building = /בניין [^,]+?(?=,| חדר|$)/.exec(cls.location || "");
      return { mood: "class", text: `עוד מעט שיעור${building ? " ב" + building[0] : ""}. יש לך זמן לקפה.` };
    }
    const urgent = all.some((it) => it.daysLeft !== null && it.daysLeft !== undefined && it.daysLeft <= 1);
    if (nowMin >= 19 * 60 + 30 && !urgent) return { mood: "evening", text: "זהו להיום. מה שנשאר יחכה למחר." };
    const tomorrow = all.find((it) => it.daysLeft === 1 && !["exam", "review", "catchup", "paceGroup", "pace"].includes(it.kind));
    if (tomorrow) return { mood: "open", text: `${tomorrow.title} להגשה מחר. מתחילים עכשיו :)` };
    return plan.length ? { mood: "open", text: `היום מתחילים עם: ${plan[0].title} :)` } : null;
  }

  // ---------- התראות דחיפה: רק מה שדחוף ----------
  const PUSH_MAX_PER_DAY = 2;
  const PUSH_QUIET = { from: "22:00", to: "07:00" };

  /** שעות שקט, כולל טווח שחוצה חצות. */
  function isQuiet(time, quiet) {
    const q = Object.assign({}, PUSH_QUIET, quiet);
    if (q.from === q.to) return false;
    return q.from < q.to ? time >= q.from && time < q.to : time >= q.from || time < q.to;
  }

  /** "תרגול בוטל מחר", ובהזזה מהיום למועד רחוק "התרגול של היום הוזז" (כדי שלא יישמע כמו שעה חדשה). */
  function classTitle(type, moved, toNew, when) {
    const label = SESSION_LABEL[type] || "שיעור";
    const verb = (moved ? "הוזז" : "בוטל") + (type === "lecture" ? "ה" : ""); // הרצאה: לשון נקבה
    return moved && !toNew ? `ה${label} של ${when} ${verb}` : `${label} ${verb} ${when}`;
  }

  /**
   * מה לשלוח עכשיו: הגשה בתוך 24 שעות שלא סומנה כבוצעה, ושיעור שבוטל או הוזז להיום או מחר.
   * עד 2 ביום, לא בשעות השקט, ופעם אחת לכל פריט. התוכן: כותרת ושורה קצרה בלבד.
   * now: שעון קיר מקומי { date: "YYYY-MM-DD", time: "HH:MM" }. sent: [{ key, day }].
   * prefs: { deadlines, classes, from, to } (חסר = דלוק, ושקט 22:00 עד 07:00).
   */
  function pushPlan({ data, changes, done, sent, now, prefs }) {
    const p = prefs || {};
    if (isQuiet(now.time, { ...(p.from ? { from: p.from } : {}), ...(p.to ? { to: p.to } : {}) })) return [];
    const sentKeys = new Set((sent || []).map((s) => s.key));
    const room = PUSH_MAX_PER_DAY - (sent || []).filter((s) => s.day === now.date).length;
    if (room <= 0) return [];
    const tomorrow = iso(addDays(parseDate(now.date), 1));
    const nowKey = now.date + " " + now.time;
    const byId = Object.fromEntries((data.courses || []).map((c) => [c.id, c]));
    const name = (id) => (byId[id] ? byId[id].short || byId[id].name : "");
    const when = (date) => (date === now.date ? "היום" : "מחר");
    const out = [];
    if (p.deadlines !== false) {
      for (const d of data.deadlines || []) {
        if (d.kind !== "submission" || d.moedB || isNoise(d)) continue;
        const time = d.time || "23:59";
        const at = d.date + " " + time;
        // בתוך 24 שעות: היום אחרי עכשיו, או מחר עד אותה שעה
        if (at <= nowKey || at > tomorrow + " " + now.time) continue;
        if ((done || {})[deadlineId(d)]) continue;
        out.push({ key: "push|" + deadlineId(d), at, title: `הגשה ${when(d.date)} ב-${time}`, body: name(d.courseId), url: "./?tab=tasks" });
      }
    }
    if (p.classes !== false) {
      for (const c of changes || []) {
        if (c.status !== "applied" || (c.change !== "cancelled" && c.change !== "moved")) continue;
        const soon = (x) => x === now.date || x === tomorrow;
        const moved = c.change === "moved";
        // בהזזה: המועד החדש (ושעתו) קובע רק אם הוא עצמו היום או מחר; אחרת מדובר במועד המקורי
        const toNew = moved && soon(c.new_date || c.date);
        const day = toNew ? c.new_date || c.date : c.date;
        if (!soon(day)) continue;
        const course = byId[c.course_id];
        const session = course && (course.sessions || []).find((s) => s.type === c.session_type);
        const start = (toNew ? c.start_time : null) || (session && session.start) || "";
        if (day === now.date && start && start <= now.time) continue; // כבר עבר
        out.push({ key: `push|ch|${c.course_id}|${c.session_type}|${c.date}|${c.change}`, at: day + " " + (start || "00:00"),
          title: classTitle(c.session_type, moved, toNew, when(day)), body: [name(c.course_id), start].filter(Boolean).join(" · "), url: "./?tab=schedule" });
      }
    }
    return out.filter((x) => !sentKeys.has(x.key)).sort((a, b) => a.at.localeCompare(b.at)).slice(0, room);
  }

  /** Next occurrence of a course session that starts after `after` (used for "the next lecture"). */
  function nextSessionAfter(course, type, semester, after) {
    for (const s of (course.sessions || []).filter((x) => x.type === type)) {
      const occ = sessionOccurrences({ ...s, cancelled: [] }, semester, null);
      const hit = occ.find((o) => withTime(o.date, o.start) > after);
      if (hit) return { ...hit, session: s };
    }
    return null;
  }

  /**
   * Merge what the automations wrote into the base semester data.
   * events: Moodle/email deadlines; changes: cancellations / make-ups / moves (status "applied" only).
   */
  const cleanTitle = (t) => String(t || "").replace(/['"׳״]/g, "").replace(/\s+/g, " ").trim();
  // כפילות ודאית: אותו קורס, תאריך וכותרת. מבחן: אחד לקורס ביום, גם כשהנוסח שונה
  const entryKeys = (courseId, date, title, kind) => [`${courseId}|${date}|${cleanTitle(title)}`, ...(kind === "exam" ? [`${courseId}|${date}|exam`] : [])];

  // אותה הגשה משני מקורות (הקובץ שלך ו-Moodle): אותה כותרת, או "תיבת הגשה" של אותו חלק בפרויקט
  function sameSubmission(mine, e) {
    if (mine.courseId !== e.course_id || (mine.kind || "submission") !== "submission" || (e.kind || "submission") !== "submission") return false;
    const gap = Math.abs(parseDate(mine.idDate || mine.date).getTime() - parseDate(e.date).getTime()) / 864e5;
    const clean = cleanTitle;
    // כותרת ממוספרת מזהה מטלה. כותרת בלי מספר יכולה לחזור כל שבוע, ולכן רק מועד כמעט זהה
    if (clean(mine.title) === clean(e.title)) return gap <= (/\d/.test(clean(e.title)) ? 14 : 2);
    const part = (t) => (clean(t).match(/חלק ([א-ד])(?![א-ת])/) || [])[1];
    // "תיבת הגשה - חלק ב" בלבד, או של הפרויקט. תיבה שנושאת שם של מטלה אחרת נשארת בנפרד
    const rest = clean(e.title).replace(/^תיבת הגש(ה|ת)/, "").replace(/חלק [א-ד](?![א-ת])/, "").replace(/פרויקט|[\d.\-–:()]/g, "").trim();
    return /^תיבת הגש/.test(clean(e.title)) && !rest && /פרויקט/.test(mine.title) && !!part(mine.title) && part(mine.title) === part(e.title) && gap <= 3;
  }

  function applyRemote(data, remote) {
    const out = JSON.parse(JSON.stringify(data));
    const events = (remote && remote.events) || [];
    const changes = (remote && remote.changes) || [];
    const have = new Set(out.deadlines.flatMap((d) => entryKeys(d.courseId, d.date, d.title, d.kind)));
    const manual = out.deadlines.slice();
    const claimed = new Set(); // רשומה שלך קולטת מועד אחד מכל מקור
    for (const e of events) {
      if (!e.date) continue;
      const twin = e.course_id && manual.find((d) => !claimed.has(`${deadlineId(d)}|${e.source}`) && sameSubmission(d, e));
      if (twin) {
        claimed.add(`${deadlineId(twin)}|${e.source}`);
        // מוצגת פעם אחת, במועד המוקדם מהשניים. המזהה נשאר לפי המועד שלך, כדי שהסימון לא יאבד
        // מועד מאוחר יותר ב-Moodle הוא הארכה, ולכן גם הוא מוצג
        const extended = e.source === "moodle" && e.date > twin.date && !twin.otherDate && cleanTitle(e.title) === cleanTitle(twin.title);
        if (e.date < twin.date || extended) {
          twin.idDate = twin.idDate || twin.date;
          twin.otherDate = twin.idDate;
          twin.date = e.date;
          twin.time = e.time || twin.time;
        }
        continue;
      }
      const keys = entryKeys(e.course_id || "", e.date, e.title, e.kind);
      if (e.course_id && keys.some((k) => have.has(k))) continue; // already listed
      keys.forEach((k) => have.add(k));
      out.deadlines.push({ date: e.date, time: e.time || undefined, courseId: e.course_id || null, title: e.title, weight: e.weight || undefined, kind: e.kind || "submission", source: e.source, url: e.url || undefined });
    }
    out.deadlines.sort((a, b) => a.date.localeCompare(b.date));
    for (const ch of changes) {
      if (ch.status && ch.status !== "applied") continue;
      const course = out.courses.find((c) => c.id === ch.course_id);
      const session = course && (course.sessions || []).find((s) => s.type === ch.session_type);
      if (!session) continue;
      const note = ch.note || (ch.change === "extra" ? "השלמה" : "הוזז");
      if (ch.change === "cancelled" || ch.change === "moved") {
        session.cancelled = [...new Set([...(session.cancelled || []), ch.date])];
      }
      const extraDate = ch.change === "extra" ? ch.date : ch.change === "moved" ? ch.new_date : null;
      if (extraDate && !(session.extra || []).some((x) => x.date === extraDate)) {
        session.extra = [...(session.extra || []), { date: extraDate, start: ch.start_time || session.start, end: ch.end_time || session.end, note }];
      }
      if (ch.location && ch.change !== "cancelled") session.extraLocation = ch.location;
    }
    return out;
  }

  // ---------- questions about open items ----------
  const QUESTION_LATER_DAYS = 7;

  /**
   * The open item to ask about today, or null. At most one a day: once one was answered or put off, nothing
   * else is asked until tomorrow. An item is asked about only when its course has a session or an open
   * deadline within the next 7 days. No ranking here: the first such item in the file.
   * @param {Object} data semester data (openItems, courses, semester, deadlines)
   * @param {{answers?:Object, later?:Object, day?:string}} [q] what was answered or put off
   * @param {Object} [done] her done marks
   */
  function pickQuestion(data, todayIso, q, done) {
    q = q || {};
    done = done || {};
    if (q.day === todayIso) return null;
    const end = iso(addDays(parseDate(todayIso), 7));
    const soon = new Set((data.deadlines || [])
      .filter((d) => d.date >= todayIso && d.date <= end && !done[deadlineId(d)])
      .map((d) => d.courseId));
    for (let i = 0; i <= 7; i++) {
      for (const s of sessionsOnDate(data.courses || [], data.semester, iso(addDays(parseDate(todayIso), i)))) soon.add(s.course.id);
    }
    return (data.openItems || []).find((o) => o && o.id && !o.derived && soon.has(o.courseId)
      && !done["open|" + o.id]
      && !(q.answers || {})[o.id]
      && !(((q.later || {})[o.id] || "") > todayIso)
      && !(o.urgentFrom && o.urgentFrom > todayIso)) || null;
  }

  /** The wording and answer buttons of a question (both optional on the item). */
  function questionOf(o) {
    const answers = (Array.isArray(o.answers) ? o.answers : []).filter((a) => typeof a === "string" && a.trim()).slice(0, 4);
    return { text: o.question || o.text || "", answers: answers.length ? answers : ["טופל"] };
  }

  function answerQuestion(q, id, answer, todayIso) {
    q = q || {};
    return { ...q, day: todayIso, answers: { ...q.answers, [id]: { answer, date: todayIso } } };
  }

  function postponeQuestion(q, id, todayIso) {
    q = q || {};
    return { ...q, day: todayIso, later: { ...q.later, [id]: iso(addDays(parseDate(todayIso), QUESTION_LATER_DAYS)) } };
  }

  // ---------- calendar export ----------
  function buildIcs(deadlines, courses) {
    const byId = Object.fromEntries(courses.map((c) => [c.id, c]));
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//student-copilot//HE", "CALSCALE:GREGORIAN"];
    for (const d of deadlines) {
      const c = byId[d.courseId];
      const day = d.date.replace(/-/g, "");
      const next = iso(addDays(parseDate(d.date), 1)).replace(/-/g, "");
      const prefix = d.kind === "exam" ? "📝" : "📌 הגשה:";
      const title = `${prefix} ${c ? c.short || c.name : ""} – ${d.title}`.replace(/[,;]/g, " ");
      lines.push("BEGIN:VEVENT", `UID:${day}-${d.courseId || "x"}-${Math.abs(hash(d.title))}@student-copilot`,
        `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${title}`,
        `DESCRIPTION:${(d.weight ? d.weight + "% · " : "") + (d.time ? "עד " + d.time : "")}`, "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }
  // ---------- בריאות הסנכרון ----------
  const SYNC_LABEL = { "1-moodle-sync": "סנכרון מודל", "2-email-changes": "סנכרון מייל", "5-calendar-sync": "סנכרון יומן", "6-calendar-write": "כתיבה ליומן", "7-push": "התראות דחיפה" };
  // Supabase מפעיל את האוטומציות כל 30 דקות (ADR 0004), וה-schedule של GitHub הוא גיבוי בלבד.
  // סנכרון מודל, מייל ויומן רצים רק בין 07:00 ל-22:59 שעון ישראל, ולכן הגיל שלהם נמדד ב"שעות פעילות":
  // הפער הלילי לא נספר. 3 שעות פעילות הן 6 הפעלות רצופות שלא הצליחו, כלומר הפעלה שנתקעה,
  // והגיבוי לבדו (ריצה כל 4-5 שעות) כבר מדליק אזהרה. תדריך ותזכורות רצים פעם ביום, ולכן 30 שעות רגילות.
  const SYNC_MAX_HOURS = { "1-moodle-sync": 3, "2-email-changes": 3, "5-calendar-sync": 3, "6-calendar-write": 12, "7-push": 3 };
  const ACTIVE_HOURS_SOURCES = ["1-moodle-sync", "2-email-changes", "5-calendar-sync", "7-push"];
  const ACTIVE_FROM = 7, ACTIVE_TO = 23; // [07:00, 23:00) בשעון ישראל

  /** שעות פעילות (07:00-22:59 בישראל) בין שני רגעים, בדיוק של 5 דקות. מעל 72 שעות מחזיר את הגיל הרגיל (ממילא ישן). */
  function activeHoursBetween(fromMs, toMs) {
    const raw = (toMs - fromMs) / 3600000;
    if (!(raw > 0)) return 0;
    if (raw > 72) return raw;
    const STEP = 5 * 60000;
    let n = 0;
    for (let t = fromMs; t < toMs; t += STEP) {
      const h = Math.floor(wallClock(t + Math.min(STEP, toMs - t) / 2).min / 60);
      if (h >= ACTIVE_FROM && h < ACTIVE_TO) n += Math.min(STEP, toMs - t);
    }
    return n / 3600000;
  }

  /** rows: שורות sync_state. מחזיר { status: none|ok|stale|failing, text, items } */
  function syncHealth(rows, now) {
    const items = [];
    for (const r of rows || []) {
      if (!SYNC_LABEL[r.source]) continue;
      const last = r.last_success ? new Date(r.last_success).getTime() : NaN;
      const age = isNaN(last) ? Infinity : (now.getTime() - last) / 3600000; // גיל אמיתי להצגה
      const judged = isNaN(last) ? Infinity : ACTIVE_HOURS_SOURCES.includes(r.source) ? activeHoursBetween(last, now.getTime()) : age;
      const status = r.failures > 0 ? "failing" : judged > SYNC_MAX_HOURS[r.source] ? "stale" : "ok";
      items.push({ source: r.source, label: SYNC_LABEL[r.source], status, ageHours: age, error: shortError(r.last_error) });
    }
    if (!items.length) return { status: "none", text: "", items };
    const bad = items.filter((i) => i.status !== "ok");
    const status = bad.some((i) => i.status === "failing") ? "failing" : bad.length ? "stale" : "ok";
    const when = (h) => (h === Infinity ? "אף פעם" : h < 1 ? "לפני פחות משעה" : h < 48 ? `לפני ${Math.round(h)} שעות` : `לפני ${Math.round(h / 24)} ימים`);
    const text = bad.length
      ? bad.map((i) => `${i.label}: ${i.status === "failing" ? "נכשל, ההצלחה האחרונה " : "לא רץ, ההצלחה האחרונה "}${when(i.ageHours)}`).join(" · ")
      : "כל האוטומציות רצו בזמן";
    return { status, text, items };
  }

  /** תווית גיל נתוני היומן ("נתוני יומן מעודכנים לפני 2 שעות"), או "" כשאין ריצה מוצלחת. */
  function calendarAgeText(rows, now) {
    const r = (rows || []).find((x) => x.source === "5-calendar-sync");
    if (!r || !r.last_success) return "";
    const mins = Math.max(0, Math.floor((new Date(now).getTime() - new Date(r.last_success).getTime()) / 60000));
    const when = mins < 1 ? "ממש עכשיו" : mins < 60 ? `לפני ${mins} דקות` : mins < 48 * 60 ? `לפני ${Math.round(mins / 60)} שעות` : `לפני ${Math.round(mins / 1440)} ימים`;
    return `נתוני יומן מעודכנים ${when}`;
  }

  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  // ---------- safe rendering (shared by the app, tested here) ----------
  // Text that came from outside (email, Moodle, the model) is escaped before it goes into innerHTML.
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }
  // A link is allowed only if it is http(s) or mailto. javascript: and data: become an empty string.
  function safeUrl(u) {
    const t = String(u == null ? "" : u).trim();
    return /^(https?:\/\/|mailto:)/i.test(t) ? t : "";
  }

  // ---------- tabular export (Excel / Power BI) ----------
  // Pure row builders. Reading the data file and writing the CSVs lives in tools/export-csv.js.

  /** 1-based semester week of a date, by whole weeks from the semester start. */
  function semesterWeekOf(semester, dateStr) {
    const d = startOfWeek(parseDate(dateStr));
    const first = startOfWeek(parseDate(semester.start));
    return Math.floor((d.getTime() - first.getTime()) / (7 * DAY_MS)) + 1;
  }

  function minutesOf(hhmm) {
    const [h, m] = String(hhmm || "0:0").split(":").map(Number);
    return h * 60 + m;
  }

  /**
   * Flat rows for analysis, one table per question:
   *   sessions   – every lecture/tutorial occurrence, held or upcoming
   *   deadlines  – every dated obligation
   *   components – the grade weights per course
   * `seen` is the watched map (`seenKey` format); without it the watched column is empty.
   */
  function exportRows(data, now, seen) {
    const semester = data.semester;
    const watched = seen || {};
    const sessions = [];
    const courseOf = {};
    for (const course of data.courses || []) {
      courseOf[course.id] = course;
      const pace = coursePace(course, semester, now);
      for (const type of Object.keys(pace)) {
        const add = (o, status) => {
          const mins = minutesOf(o.end) - minutesOf(o.start);
          const key = seenKey(course.id, type, o.n);
          sessions.push({
            date: o.date,
            weekday: DAY_NAMES[parseDate(o.date).getDay()],
            weekday_num: parseDate(o.date).getDay(),
            semester_week: semesterWeekOf(semester, o.date),
            course: course.name,
            course_code: course.code || "",
            type,
            occurrence: o.n,
            start: o.start,
            end: o.end,
            hours: Math.round((mins / 60) * 100) / 100,
            status,
            makeup: o.extra ? "yes" : "no",
            watched: status === "held" ? (watched[key] ? "yes" : "no") : "",
            location: o.location || "",
          });
        };
        pace[type].held.forEach((o) => add(o, "held"));
        pace[type].upcoming.forEach((o) => add(o, "upcoming"));
      }
    }
    sessions.sort((a, b) => (a.date + a.start + a.course).localeCompare(b.date + b.start + b.course));

    const deadlines = (data.deadlines || []).map((d) => ({
      date: d.date,
      time: d.time || "",
      semester_week: semesterWeekOf(semester, d.date),
      course: (courseOf[d.courseId] || {}).name || d.courseId || "",
      title: d.title || "",
      kind: d.kind || "",
      weight: d.weight == null ? "" : d.weight,
      second_sitting: d.moedB ? "yes" : "no",
    })).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

    const components = [];
    for (const course of data.courses || []) {
      for (const comp of course.components || []) {
        components.push({
          course: course.name,
          course_code: course.code || "",
          credits: course.credits == null ? "" : course.credits,
          component: comp.name || comp.key,
          type: comp.type || comp.key,
          weight: comp.weight == null ? "" : comp.weight,
        });
      }
    }

    return { sessions, deadlines, components };
  }

  /** Rows (objects with identical keys) to CSV text. Excel wants CRLF; the BOM is the writer's job. */
  function toCsv(rows) {
    if (!rows || !rows.length) return "";
    const cols = Object.keys(rows[0]);
    const cell = (v) => {
      const s = v == null ? "" : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
  }


  /**
   * התאמת שורות מדוח הציונים של Moodle (שם קורס + ציון) לקורסים של הסמסטר.
   * השם ב-Moodle כולל סמסטר, שנה ופרטים נוספים, לכן משווים שם מנורמל: הקורס מותאם רק אם שמו מוכל בשם ב-Moodle, ורק אם הוא מתאים לשורה אחת.
   * שורה בלי ציון מספרי מדולגת. כל התאמה חד-משמעית בלבד: ספק = לא מתאים.
   */
  function normName(s) {
    return String(s || "").replace(/סמסטר|סמ\s*\d|קב\s*\d|תש[א-ת"׳']+|\d{4}|[()\-–,.׳"']/g, " ").replace(/\s+/g, " ").trim();
  }

  /**
   * מטלות שהוגשו ב-Moodle (קורס + שם פריט) מול ההגשות שבאפליקציה. מחזיר רק התאמות חד-משמעיות:
   * הקורס מוכל בשם ב-Moodle, ושם הפריט שווה (אחרי נרמול) לכותרת של הגשה אחת בלבד באותו קורס.
   */
  function matchSubmitted(submitted, courses, deadlines) {
    const out = [];
    const seen = new Set();
    for (const s of submitted || []) {
      const c = (courses || []).filter((x) => normName(s.course).includes(normName(x.name)));
      if (c.length !== 1) continue;
      const item = normName(s.item);
      if (!item) continue;
      let hits = (deadlines || []).filter((d) => d.courseId === c[0].id && normName(d.title) === item);
      if (!hits.length) {
        // שם מטלה שמכיל תאריך ("תיבת הגשה חלק א - 26.11.26"): התאמה לפי תאריך, רק אם הוא יחיד באותו קורס
        const m = String(s.item).match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/);
        if (m) {
          const iso = `${+m[3] < 100 ? 2000 + +m[3] : +m[3]}-${String(+m[2]).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
          hits = (deadlines || []).filter((d) => d.courseId === c[0].id && d.date === iso);
        }
      }
      if (hits.length === 1 && !seen.has(hits[0].id)) { seen.add(hits[0].id); out.push({ id: hits[0].id, title: hits[0].title, courseName: c[0].name }); }
    }
    return out;
  }

  function matchMoodleGrades(rows, courses) {
    const norm = normName;
    const out = [];
    const used = new Set();
    for (const r of rows || []) {
      const g = Number(r && r.grade);
      if (!isFinite(g) || g < 0 || g > 100) continue;
      const n = norm(r.name);
      const hits = (courses || []).filter((c) => n.includes(norm(c.name)));
      if (hits.length === 1 && !used.has(hits[0].id)) { used.add(hits[0].id); out.push({ courseId: hits[0].id, courseName: hits[0].name, moodleName: String(r.name).slice(0, 80), grade: g }); }
    }
    return out;
  }

  // ---------- חלופות למפגש שהוחמץ, לפי קטלוג הקורסים ----------
  // הקטלוג מגיע מאתר חיצוני: בודקים כל שדה, ומה שלא תקין נזרק
  const catalogSemester = (start) => { const d = parseDate(start); return d.getMonth() >= 7 ? d.getFullYear() + 1 + "-1" : d.getFullYear() + "-2"; };

  function catalogMeetings(cat) {
    const out = [], TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
    const typeOf = (t) => (/^שעור|^שיעור|^הרצאה/.test(t) ? "lecture" : /^תרגיל|^תרגול/.test(t) ? "tutorial" : /^סדנה/.test(t) ? "workshop" : null);
    const walk = (g) => {
      const type = typeOf(String((g && g.type) || ""));
      for (const m of (g && Array.isArray(g.meetings) ? g.meetings : [])) {
        // בקטלוג 1 = יום ראשון, באפליקציה 0
        const day = Number(m && m.day) - 1;
        if (!type || !(day >= 0 && day <= 6) || !TIME.test(m.start) || !TIME.test(m.end)) continue;
        out.push({ type, group: Number(g.n) || 0, day, start: m.start.padStart(5, "0"), end: m.end.padStart(5, "0"), place: String(m.place || ""), lecturer: String(g.lecturer || "") });
      }
      for (const s of (g && Array.isArray(g.subs) ? g.subs : [])) walk(s);
    };
    ((cat && Array.isArray(cat.groups)) ? cat.groups : []).forEach(walk);
    return out;
  }

  // הקבוצות האחרות מאותו סוג בשבעת הימים הקרובים. שעה שזהה לשעה שלך לא מוצעת
  function makeupOptions(meetings, own, type, now, semester, takenOn) {
    const nowMin = now.getHours() * 60 + now.getMinutes(), today = iso(now);
    const mine = (own || []).filter((s) => s.type === type);
    const skip = new Set((semester && semester.noStudyDates) || []);
    const saturday = iso(addDays(now, 6 - now.getDay()));
    const out = [];
    for (const m of meetings) {
      if (m.type !== type || mine.some((s) => s.day === m.day && s.start.padStart(5, "0") === m.start)) continue;
      let date = iso(addDays(now, (m.day - now.getDay() + 7) % 7));
      if (date === today && hmMin(m.start) <= nowMin) date = iso(addDays(now, 7));
      if (skip.has(date) || (semester && semester.end && date > semester.end)) continue;
      // חפיפה לשיעור או לאירוע אחר שלך: מוצע עדיין, עם אזהרה ואחרי מה שפנוי
      const hit = (takenOn ? takenOn(date) : []).find((x) => hmMin(x.start) < hmMin(m.end) && hmMin(m.start) < hmMin(x.end));
      out.push({ ...m, date, thisWeek: date <= saturday, clash: hit ? hit.label || "אירוע אחר" : null });
    }
    return out.sort((a, b) => Number(!!a.clash) - Number(!!b.clash) || (a.date + a.start).localeCompare(b.date + b.start));
  }

  // חלונות פנויים לצפייה בהקלטה: אחד ביום, בימים א׳–ה׳
  function freeSlots(o, count) {
    const out = [], need = o.minutes, endOfDay = hmMin(o.dayEnd || "19:30");
    const hm = (v) => String(Math.floor(v / 60)).padStart(2, "0") + ":" + String(v % 60).padStart(2, "0");
    for (let i = 0; i < 7 && out.length < count; i++) {
      const d = addDays(o.now, i), date = iso(d);
      if (d.getDay() > 4) continue;
      let from = i ? 8 * 60 : Math.max(8 * 60, Math.ceil((o.now.getHours() * 60 + o.now.getMinutes()) / 30) * 30);
      const taken = o.takenOn(date).map((x) => [hmMin(x.start), hmMin(x.end)]).sort((a, b) => a[0] - b[0]);
      for (const [s, e] of taken) { if (s - from >= need) break; from = Math.max(from, e); }
      if (from + need <= endOfDay) out.push({ date, start: hm(from), end: hm(from + need) });
    }
    return out;
  }

  // ---------- שליפה מהירה: תשובה לשאלה מתוך הנתונים בלבד ----------
  // בלי מודל שפה ובלי רשת. מה שלא ידוע – נאמר שלא ידוע, ולא מנחשים.
  const plainText = (t) => String(t || "").toLowerCase().replace(/['"׳״]/g, "").replace(/[^0-9a-zא-ת.]+/g, " ").trim();
  // מילה בשאלה יכולה להגיע עם אות שימוש: "בכלכלה", "לאלגו", "וההגשה"
  const hasWord = (q, w) => q.split(" ").some((x) => x === w || x.replace(/^[ובלהשמכ]{1,2}/, "") === w);

  // "בפיזיקה" כשאין קורס כזה: עדיף לומר שלא נמצא מאשר לענות על קורס אחר
  const NOT_A_COURSE = /^(בית|בוחן|בחינה|בחינות|בקרוב|בקרובה|בקרובים|בשבוע|בקורס|בציון|ביום|ביומן|במבחן|בהגשה|בהגשות|בתרגיל|בעבודה|בפרויקט|בסמסטר|בחודש|בבית|בקמפוס|בזום|בממוצע|בהרצאה|בתרגול|בשיעור|בוטל|בוטלה|בבוקר|בערב|בסוף|בתחילת|באיזה|באיזו|בעוד|ביותר|בכלל|בכל|בדיוק|בבקשה|בחדר|בבניין|בניין|בראשון|בשני|בשלישי|ברביעי|בחמישי|בשישי|בפעם|בינתיים|ביחד|בערך)$/;
  // שם קורס נחשב רק אחרי "בקורס", או מיד אחרי מבחן/תרגיל/הרצאה וכדומה. "בהמשך" או "בהקדם" אינם קורס
  const AFTER_NOUN = /(?:^| )ו?[המל]?(?:מבחן|בחינה|בוחן|תרגיל|עבודה|פרויקט|הרצאה|תרגול|שיעור|ציון|ציונים)(?: בית)?(?: \d+)?(?: מועד [אב])?(?: שלי)? (?:ב|של )([א-ת]{3,})/;
  function namedCourse(q, deadlines) {
    const explicit = q.match(/(?:^| )(?:בקורס|של ה?קורס) ([א-ת]{2,})/);
    if (explicit) return explicit[1];
    const m = q.match(AFTER_NOUN);
    if (!m || /היום|מחר|השבוע/.test(q) || NOT_A_COURSE.test("ב" + m[1]) || /^ה?(סמסטר|שנה|תואר|מועד|קורס)/.test(m[1])) return null;
    return hasWord(plainText((deadlines || []).map((d) => d.title).join(" ")), m[1]) ? null : m[1];
  }

  function lookupCourse(q, courses) {
    const full = courses.find((c) => [c.name, c.short].some((n) => n && plainText(n).length > 1 && (" " + q + " ").includes(plainText(n))));
    if (full) return full;
    return courses.find((c) => plainText((c.name || "") + " " + (c.short || "")).split(" ").some((w) => w.length > 3 && hasWord(q, w))) || null;
  }

  function lookup(question, ctx) {
    const q = plainText(question);
    const now = ctx.now, today = iso(now);
    const courses = ctx.courses || [];
    let course = lookupCourse(q, courses);
    // קיצור של קורס קיים ("בסטט") נחשב כמו השם עצמו
    const named = course ? null : namedCourse(q, ctx.deadlines);
    if (named) course = courses.find((c) => plainText((c.name || "") + " " + (c.short || "")).split(" ").some((w) => w.startsWith(named))) || null;
    const nameOf = (id) => { const c = courses.find((x) => x.id === id); return c ? c.short || c.name : ""; };
    const list = course ? [course] : courses;
    const has = (re) => re.test(q);
    // rows ו-big הם אותה תשובה במבנה שהמסך יודע לעצב; lines הוא הנוסח המלא
    const reply = (title, lines, courseId, extra) => ({ title, lines: lines || [], courseId: courseId || (course && course.id) || null, ...extra });
    const relative = (date) => { const d = daysUntil(date, now); return d === 0 ? "היום" : d === 1 ? "מחר" : d < 0 ? "עבר לפני " + -d + " ימים" : "בעוד " + d + " ימים"; };
    const marks = (d) => [d.weight > 0 ? d.weight + "% מהציון" : "", ctx.done && ctx.done[d.id] ? "סומן שבוצע" : ctx.planned && ctx.planned[d.id] ? "שובץ ל-" + fmt(ctx.planned[d.id].date) + " " + ctx.planned[d.id].start : ""];
    const deadlineRow = (d) => ({ courseId: d.courseId, text: nameOf(d.courseId) + " · " + d.title, side: fmt(d.date), sub: [relative(d.date), ...marks(d)].filter(Boolean).join(" · ") });
    const sessionRow = (x) => ({ courseId: x.course.id, text: (x.course.short || x.course.name) + " · " + SESSION_LABEL[x.session.type], side: x.start, sub: x.session.location || "" });
    const when = (date) => { const d = daysUntil(date, now); return fmtLong(date) + " · " + (d === 0 ? "היום" : d === 1 ? "מחר" : d < 0 ? "עבר לפני " + -d + " ימים" : "בעוד " + d + " ימים"); };
    const deadlineLine = (d) => [d.title + (course ? "" : " (" + nameOf(d.courseId) + ")"), when(d.date), d.weight > 0 ? d.weight + "% מהציון" : "",
      ctx.done && ctx.done[d.id] ? "סומן שבוצע" : ctx.planned && ctx.planned[d.id] ? "שובץ ל-" + fmt(ctx.planned[d.id].date) + " " + ctx.planned[d.id].start : ""].filter(Boolean).join(" · ");
    if (!q) return reply("על מה לבדוק?");
    if (named && !course) return reply("לא מצאתי קורס בשם \"" + named + "\"", ["הקורסים שלך: " + courses.map((c) => c.short || c.name).join(", ")]);

    if (has(/ציון|ציונים|ממוצע|כמה (אני )?צרי|צרי(ך|כה) ב?ה?מבחן/)) {
      // ציון מחושב או "כמה צריך" מוסתרים בהחלטה: רק מה שהתקבל (Moodle) והציון הסופי שהוזן
      const lines = list.map((c) => {
        const g = (ctx.grades || {})[c.id] || {};
        const moodle = ctx.moodle && ctx.moodle[c.id];
        const parts = [moodle !== undefined && moodle !== null ? "ב-Moodle: " + moodle : "", g.final != null && g.final !== "" ? "ציון סופי: " + g.final : ""].filter(Boolean);
        return (course ? "" : (c.short || c.name) + ": ") + (parts.join(" · ") || "עוד לא התקבלו ציונים");
      });
      return reply(course ? "ציונים ב" + course.name : "ציונים", lines);
    }

    if (has(/להשלים|לא ראיתי|פספסתי|פיגור|מאחור/)) {
      const lines = list.map((c) => ({ c, open: paceStatus(c, ctx.semester, now, ctx.seen).items.filter((i) => !i.seen && !i.attendance) })).filter((x) => x.open.length)
        .map((x) => (course ? "" : (x.c.short || x.c.name) + ": ") + x.open.map((i) => i.label).join(", "));
      return reply(lines.length ? "מה שנשאר להשלים" : "אין מה להשלים, הכול מסומן כנצפה", lines);
    }

    const deadlineWords = has(/הגש|להגיש|תרגיל|עבודה|פרויקט|בוחן|מבחן|בחינה|מועד|דדליין/);
    const classWords = has(/איפה|חדר|בניין|הרצאה|תרגול|שיעור/) && !has(/תרגיל|הגש|להגיש/);

    if (classWords && !(has(/היום|מחר/) && !course)) {
      const type = has(/הרצאה/) ? "lecture" : has(/תרגול/) ? "tutorial" : null;
      const nowMin = now.getHours() * 60 + now.getMinutes();
      for (let i = 0; i < 21; i++) {
        const date = iso(addDays(now, i));
        const found = sessionsOnDate(list, ctx.semester, date).filter((x) => !/** @type {any} */ (x).cancelled && (!type || x.session.type === type) && (i > 0 || hmMin(x.end) > nowMin))
          .sort((a, b) => a.start.localeCompare(b.start))[0];
        if (found) return reply("המפגש הבא", [(found.course.short || found.course.name) + " · " + SESSION_LABEL[found.session.type], when(date) + " · " + found.start + "–" + found.end, found.session.location || "המקום לא ידוע"], found.course.id);
      }
      return reply("לא מצאתי מפגש כזה בשלושת השבועות הקרובים");
    }

    if (!deadlineWords && has(/היום|מחר|השבוע/)) {
      const days = has(/השבוע/) ? 7 : 1, from = has(/מחר/) && !has(/השבוע/) ? 1 : 0;
      const lines = [], rows = [];
      for (let i = from; i < from + days; i++) {
        const date = iso(addDays(now, i));
        if (days === 1) sessionsOnDate(list, ctx.semester, date).filter((x) => !/** @type {any} */ (x).cancelled).sort((a, b) => a.start.localeCompare(b.start))
          .forEach((x) => { lines.push(x.start + " " + (x.course.short || x.course.name) + " · " + SESSION_LABEL[x.session.type] + (x.session.location ? " · " + x.session.location : "")); rows.push(sessionRow(x)); });
        if (days === 1) (ctx.makeups || []).filter((m) => m.date === date && (!course || m.courseId === course.id)).forEach((m) => { lines.push(m.start + " " + m.title); rows.push({ courseId: m.courseId, text: m.title, side: m.start, sub: m.place || "" }); });
        (ctx.deadlines || []).filter((d) => d.date === date && !d.moedB && (!course || d.courseId === course.id)).forEach((d) => { lines.push(deadlineLine(d)); rows.push(deadlineRow(d)); });
      }
      const label = days === 7 ? "בשבוע הקרוב" : from ? "מחר" : "היום";
      return reply(lines.length ? label : label + " אין שיעורים או מועדים", lines, null, { rows });
    }

    if (deadlineWords || has(/מתי/)) {
      const exam = has(/מבחן|בחינה/), quiz = has(/בוחן/);
      let items = (ctx.deadlines || []).filter((d) => (!course || d.courseId === course.id) && (exam ? d.kind === "exam" : quiz ? d.kind === "quiz" : true) && (has(/מועד ב/) || !d.moedB));
      const num = (q.match(/(?:תרגיל|עבודה|בוחן|פרויקט)(?: בית)? (\d+)/) || [])[1];
      if (num) items = items.filter((d) => plainText(d.title).split(" ").includes(num));
      // שם הקורס כבר סינן. אם משאירים אותו כמילת חיפוש, נבחרת הגשה ישנה שהכותרת שלה כוללת אותו
      const courseWords = course ? plainText((course.name || "") + " " + (course.short || "")).split(" ") : [];
      const words = q.split(" ").filter((w) => w.length > 3 && !/^(מתי|ההגשה|הגשה|להגיש|תרגיל|מבחן|בוחן|בקורס|ה?קרוב|ה?קרובה|ה?באה)$/.test(w)
        && !courseWords.includes(w.replace(/^[בלה]/, "")) && !courseWords.includes(w));
      const named = items.filter((d) => words.some((w) => hasWord(plainText(d.title), w.replace(/^[בלה]/, ""))));
      if (named.length && !num && !exam && !quiz) items = named;
      items = items.slice().sort((a, b) => a.date.localeCompare(b.date));
      // "הבאה" או "הקרובה": רק מה שעוד פתוח. שאלה על מטלה מסוימת עונה עליה גם אם בוצעה או עברה
      const next = !num && has(/(^| )ה?(באה|הבא|קרוב|קרובה|קרובים|קרובות)( |$)/);
      const ahead = items.filter((d) => daysUntil(d.date, now) >= 0 && !(next && ctx.done && ctx.done[d.id]));
      const shown = (ahead.length || next ? ahead : items.slice(-1)).slice(0, num || exam ? 2 : 3);
      if (!shown.length) return reply("לא מצאתי מועד כזה בנתונים", ["אם הוא קיים, אפשר להוסיף אותו במסך המשימות."]);
      const one = shown.length === 1 ? shown[0] : null;
      return reply(one ? "מצאתי" : "המועדים הקרובים", shown.map(deadlineLine), one ? one.courseId : null, one
        ? { big: relative(one.date), head: nameOf(one.courseId) + " · " + one.title, foot: [fmtLong(one.date), ...marks(one)].filter(Boolean).join(" · ") }
        : { rows: shown.map(deadlineRow) });
    }

    return reply("לא הבנתי את השאלה", ["אפשר לשאול על מועדים, מפגשים, ציונים, מה יש היום או מה להשלים."]);
  }

  // ---------- סמסטר חדש: טיוטה, מה חסר, בנייה, איפוס ----------
  const ATTENDANCE = { class: "בכיתה", recorded: "מוקלט", zoom: "זום", none: "לא מגיעה", undecided: "עוד לא החלטתי" };
  /** מוקלט או לא מגיעה: מעדיפה צפייה בהקלטה. "עוד לא החלטתי" (וגם בכיתה/זום): ברירת מחדל ניטרלית, לא מניחה הקלטה. */
  const attendancePrefersRecording = (mode) => mode === "recorded" || mode === "none";

  /** מה חסר בקורס בטיוטה. input: number | date | text | none (אפשר רק "השאירי פתוח"). לא מנחשים: רק מציגים. */
  function draftMissing(course, deadlines) {
    const out = [], add = (key, text, input) => out.push({ id: course.id + "|" + key, courseId: course.id, key, text, input });
    if (!String(course.name || "").trim()) add("name", "שם הקורס", "text");
    if (!(Number(course.credits) > 0)) add("credits", "כמה נקודות זכות?", "number");
    const comps = course.components || [];
    if (!comps.length) add("components", "רכיבי הציון והמשקלים", "none");
    else {
      for (const k of comps) if (!(Number(k.weight) > 0)) add("w:" + k.key, "משקל: " + k.name, "number");
      const sum = comps.reduce((s, k) => s + (Number(k.weight) || 0), 0);
      if (comps.every((k) => Number(k.weight) > 0) && Math.round(sum) !== 100) add("sum", "המשקלים מסתכמים ב-" + sum + " ולא ב-100", "none");
    }
    if (!(course.sessions || []).length) add("sessions", "מתי נפגשים (יום ושעה)", "none");
    if (comps.some((k) => k.type === "exam") && !(deadlines || []).some((d) => d.courseId === course.id && d.kind === "exam")) add("examDate", "מועד המבחן", "date");
    return out;
  }

  /** answers[id] = { value } או { open: true }. הכול נענה או הושאר פתוח = אפשר לפתוח. */
  function draftReview(draft, answers) {
    answers = answers || {};
    const cards = ((draft && draft.courses) || []).map((course) => {
      const missing = draftMissing(course, draft.deadlines).map((m) => {
        const a = answers[m.id], has = a && a.value !== undefined && String(a.value).trim() !== "";
        return { ...m, status: has ? "answered" : a && a.open ? "open" : "todo", value: has ? a.value : "" };
      });
      const todo = missing.filter((m) => m.status === "todo").length;
      return { course, missing, todo, ready: todo === 0 };
    });
    const todo = cards.reduce((s, c) => s + c.todo, 0);
    return { cards, todo, readyCourses: cards.filter((c) => c.ready).length, ready: cards.length > 0 && todo === 0 };
  }

  const NS_COLORS = ["#2f6bff", "#00b368", "#e0457b", "#f59e0b", "#8b5cf6", "#00a9c7", "#ef6c3a", "#64748b"];
  /** בונה את נתוני הסמסטר מהטיוטה ומהתשובות. ערך שלא נענה לא נכנס: מה שהושאר פתוח הופך ל-openItems. */
  function buildSemester(draft, answers, now) {
    const review = draftReview(draft, answers);
    const deadlines = (draft.deadlines || []).map((d) => ({ ...d }));
    const openItems = [...(draft.openItems || [])];
    const courses = review.cards.map(({ course, missing }, i) => {
      const c = JSON.parse(JSON.stringify(course));
      c.id = c.id || "c" + (i + 1);
      c.color = c.color || NS_COLORS[i % NS_COLORS.length];
      c.short = c.short || c.name;
      for (const m of missing) {
        if (m.status === "open") { openItems.push({ id: "open|" + m.id, courseId: c.id, text: m.text, question: (c.name || c.id) + ": " + m.text + "?" }); continue; }
        if (m.status !== "answered") continue;
        if (m.key === "name") c.name = c.short = String(m.value).trim();
        else if (m.key === "credits") c.credits = Number(m.value);
        else if (m.key.startsWith("w:")) { const k = (c.components || []).find((x) => "w:" + x.key === m.key); if (k) k.weight = Number(m.value); }
        else if (m.key === "examDate") {
          const exam = (c.components || []).find((k) => k.type === "exam");
          deadlines.push({ date: m.value, time: null, courseId: c.id, title: "מבחן", weight: exam ? Number(exam.weight) || 0 : 0, kind: "exam" });
        }
      }
      return c;
    });
    return { student: draft.student || {}, updated: iso(now), semester: draft.semester, previous: null, courses, deadlines, undated: [], openItems, rules: draft.rules || [] };
  }

  /** מה מתאפס בפתיחת סמסטר. נשאר: פרופיל, צבעים, ערכת נושא, חיבורי ענן והגדרות. */
  function freshSemesterState() {
    return { seen: {}, done: {}, reviewed: {}, grades: {}, tasks: [], notes: {}, moodle: { at: null, grades: {} }, planned: {}, known: null, groups: {}, weights: {}, progress: {}, makeups: [], questions: {}, snooze: {}, preferRec: {}, attendance: {}, log: [], effortLog: [], draft: null };
  }

  // ---------- התראות: חמישה סוגים, זמן שנשאר ומיון (תצוגה בלבד; התעדוף נשאר ב-buildPlan) ----------
  const ALERT_TYPES = {
    approve: { label: "לאישור", group: "decide" },
    slot: { label: "הצעת שיבוץ", group: "decide" },
    newtask: { label: "מטלה חדשה", group: "info" },
    datechange: { label: "מועד השתנה", group: "info" },
    classchange: { label: "שינוי בשיעור", group: "info" },
    system: { label: "מערכת", group: "system" },
    mailcheck: { label: "מייל לבירור", group: "info" },
    other: { label: "עדכון", group: "info" },
  };
  const HIDDEN_INBOX = ["brief", "weekly", "reminder"]; // תדריכים ותזכורות לא מוצגים יותר, גם ישנים

  /** כמה זמן נשאר עד תאריך (ושעה). מחושב בכל פתיחה, לא נשמר בהתראה. tone: late | soon (עד שבוע) | later */
  function timeLeft(date, time, now) {
    const t = parseDate(date);
    const [h, m] = /^\d{1,2}:\d{2}$/.test(time || "") ? time.split(":").map(Number) : [23, 59];
    t.setHours(h, m, 0, 0);
    const mins = Math.round((t.getTime() - now.getTime()) / 60000), abs0 = Math.abs(mins), abs = abs0 >= 180 ? Math.round(abs0 / 60) * 60 : abs0; // מעגלים לשעה
    const d = Math.floor(abs / 1440), hh = Math.floor((abs % 1440) / 60), mm = abs % 60;
    const part = d ? (d === 1 ? "יום" : d === 2 && !hh ? "יומיים" : d + " ימים") + (hh && d !== 2 ? " ו-" + (hh === 1 ? "שעה" : hh + " שעות") : hh ? " ו-" + (hh === 1 ? "שעה" : hh + " שעות") : "")
      : hh ? (hh === 1 ? "שעה" : hh + " שעות") + (mm >= 1 && hh < 3 ? " ו-" + mm + " דקות" : "") : (mm <= 1 ? "דקה" : mm + " דקות");
    const tone = mins < 0 ? "late" : mins <= 7 * 1440 ? "soon" : "later";
    return { mins, tone, text: mins < 0 ? "באיחור של " + part : "עוד " + part };
  }

  /** "לפני שעה", "אתמול"... לפי הזמן שנוצרה ההתראה */
  function agoText(createdAt, now) {
    const mins = Math.max(0, Math.round((now.getTime() - new Date(createdAt).getTime()) / 60000));
    if (mins < 2) return "עכשיו";
    if (mins < 60) return "לפני " + mins + " דקות";
    const h = Math.floor(mins / 60);
    if (h < 24) return h === 1 ? "לפני שעה" : "לפני " + h + " שעות";
    const d = Math.floor(h / 24);
    return d === 1 ? "אתמול" : d === 2 ? "לפני יומיים" : "לפני " + d + " ימים";
  }

  /** מסווג שורת inbox לסוג התראה ומוסיף מועד אם אפשר למצוא אותו (באירוע או בשינוי לבדיקה). null = לא מוצג. */
  function alertModel(m, ctx) {
    if (!m || HIDDEN_INBOX.includes(m.kind)) return null;
    const key = String(m.dedupe_key || "");
    const events = (ctx && ctx.events) || [], review = (ctx && ctx.review) || [];
    let type = "other", due = null, time = null, courseId = null;
    if (m.kind === "review") {
      type = "approve";
      const r = review.find((x) => x.id === m.ref_id);
      if (r) { due = r.new_date || r.date; time = r.start_time || null; courseId = r.course_id; }
    } else if (key.startsWith("moodle-")) {
      type = "newtask";
      const e = events.find((x) => x.external_id === key.slice(7));
      if (e) { due = e.date; time = e.time || null; courseId = e.course_id; }
    } else if (key.startsWith("mail-dl-")) {
      type = "datechange";
      const mt = key.match(/^mail-dl-(.*)-(\d+)$/), e = mt && events.find((x) => x.external_id === mt[1] + "#" + mt[2]);
      if (e) { due = e.date; time = e.time || null; courseId = e.course_id; }
    } else if (key.startsWith("mail-ch-")) type = "classchange";
    else if (key.startsWith("mail-unknown-")) type = "mailcheck";
    else if (key.startsWith("syncfail|")) type = "system";
    // שורה אחרונה בגוף ההודעה: "שולח · נושא" (אם ידוע)
    let sender = "", subject = "";
    if (type === "mailcheck") {
      const last = String(m.body || "").trim().split("\n").pop() || "", at = last.indexOf(" · ");
      if (at > 0) { sender = last.slice(0, at).trim(); subject = last.slice(at + 3).trim(); }
    }
    return { sender, subject, id: "m" + m.id, msgId: m.id, refId: m.ref_id, type, group: ALERT_TYPES[type].group, label: ALERT_TYPES[type].label, title: m.title, body: type === "system" ? shortError(m.body) : m.body || "", courseId, due, time, created: m.created_at, read: !!m.read };
  }

  // שורה קצרה בעברית במקום טקסט שגיאה גולמי (כתובות, גוף תשובה, HTML). חוזרת על עצמה בלי נזק: מה שכבר קצר נשאר.
  const SHORT_ERRORS = ["אין הרשאה", "יותר מדי בקשות", "השרת לא ענה", "הבקשה נדחתה", "אין חיבור לשרת", "תקלה לא צפויה"];
  function shortError(err) {
    const s = String((err && err.message) || err || "").trim();
    if (!s) return "";
    if (SHORT_ERRORS.includes(s)) return s;
    if (/[א-ת]/.test(s) && !/https?:|<|HTTP\s*\d/i.test(s)) return s.slice(0, 200); // הודעה בעברית שכתבנו, בלי כתובת או HTML: נשארת (למשל הנחיה להתחבר מחדש)
    const m = s.match(/HTTP\s*(\d{3})/i);
    if (m) { const c = Number(m[1]); return c === 401 || c === 403 ? "אין הרשאה" : c === 429 ? "יותר מדי בקשות" : c >= 500 ? "השרת לא ענה" : "הבקשה נדחתה"; }
    if (/timeout|timed out|ETIMEDOUT|ECONN|ENOTFOUND|EAI_AGAIN|fetch failed|network/i.test(s)) return "אין חיבור לשרת";
    return "תקלה לא צפויה";
  }

  /** "מטלה חדשה" שהגיעה לפני 7 ימים ויותר ובלי מועד קרוב: עוברת לקיפול "בהמשך" כדי שהמסך לא יתחיל בעשרות כרטיסים. */
  function isOldAlert(a, now, days) {
    if (!a || a.type !== "newtask" || !a.created) return false;
    if (now.getTime() - new Date(a.created).getTime() < (days || 7) * 86400000) return false;
    // מועד קרוב או שכבר עבר חייב להישאר גלוי: מקפלים רק בלי מועד, או כשהמועד רחוק (7 ימים ומעלה)
    return !a.due || a.due >= iso(addDays(now, days || 7));
  }

  /** "דורש החלטה" מעל "לידיעה"; בכל קבוצה המועד הקרוב קודם (בלי מועד: בסוף, החדש קודם). "מערכת" נפרדת. */
  function sortAlerts(list) {
    const rank = { decide: 0, info: 1, system: 2 };
    const when = (a) => (a.due ? a.due + " " + (a.time || "23:59") : "9999");
    return [...list].sort((a, b) => (rank[a.group] ?? 1) - (rank[b.group] ?? 1) || (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : String(b.created || "").localeCompare(String(a.created || ""))));
  }

  const api = {
    escapeHtml, safeUrl, noFreeText, isOldAlert, shortError, ATTENDANCE, attendancePrefersRecording, draftMissing, draftReview, buildSemester, freshSemesterState, ALERT_TYPES, timeLeft, agoText, alertModel, sortAlerts,
    DAY_NAMES, SESSION_LABEL, TIERS,
    parseDate, iso, addDays, matchMoodleGrades, matchSubmitted, daysUntil, fmt, fmtLong, startOfWeek, withTime,
    sessionOccurrences, coursePace, paceStatus, seenKey, sessionsOnDate, weekSessions,
    courseGrade, courseStatus, neededExam, averages, prioritize, examPrepDays, buildIcs,
    weekLoad, semesterWeek, REVIEW_STEPS, dueReviews, layoutLanes,
    deadlineId, nextSessionAfter, applyRemote, isLight, resetReviewsOnce, assignmentStatus, assignmentGroup, assignments, isNoise, projects, matchItemGrades, itemGradeKey, calendarWindow, attendedSessions,
    nuriSay, estimateEffort, paceMultiplier, paceMultipliers, effortSample, effortChoices, addEffortSample, PACE_LIMITS, missingWeights, withMissingWeightItems, learningStatus, buildPlan, freeHoursToday, busyMinutes, catchupItems,
    syncHealth, activeHoursBetween, calendarAgeText, SYNC_LABEL, calendarBusyForDay, dropSessionEchoes, shownBusy, busyFromRow, courseOfTitle, replacedSessions, shownTitled, sessionKey, suggestWeek, gcalLink, pickQuestion, questionOf, answerQuestion, postponeQuestion, assignSlots, applyPlanned, freeWindows, blockKey, blockEventId, writeWindow, plannedBlocks, dropCancelledBlocks, desiredBlocks, canWriteBlocks, diffBlockEvents, movedReserved, wallClock, hhmm, adherence, dueBadge,
    exportRows, toCsv, semesterWeekOf, autoBlocks, autoBlockDiff, autoOffKeys, pushPlan, isQuiet, vapidBytes,
  };
  api.lookup = lookup;
  Object.assign(api, { hmMin, catalogSemester, catalogMeetings, makeupOptions, freeSlots });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== "undefined" ? window : globalThis);
