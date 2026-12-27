# Student Copilot: technical details

The short version is in the [README](../README.md).

## Install it

The app is a PWA. On Chrome or Edge, open it and choose **Install** from the address bar or the ⋮ menu; on iOS, Safari → Share → Add to Home Screen. Once installed it opens without browser chrome and keeps working offline — the service worker caches the shell and the semester data, while Supabase requests always go to the network so a stale deadline is never shown.

## What it does

- **Today.** One "now" task, a timeline of the day with classes solid and suggested work time dashed, and everything else collapsed. "I made progress, not done" keeps the task and schedules only the time you say is left.
- **Pace tracker.** Counts the lectures and tutorials that actually took place (minus cancellations, plus make-ups) and tracks which ones were watched.
- **Calendar.** Classes, busy time and study blocks in a day, week or list view, with suggested study slots drawn dashed. Drag or resize a suggestion, then approve it by saving the prefilled event in Google Calendar. The next three submissions, each with a schedule button, and `.ics` export sit below.
- **Alerts.** A bell with a count: a new task arrives with a suggested slot (take it, ask for another time, or dismiss it), followed by schedule changes awaiting approval and other updates.
- **Sign-in.** With cloud sync configured and no personal data on the device yet, a dedicated screen offers password or emailed code, with a way into the demo.
- **Grades** *(hidden in the current build)*. Weighted course grades with pass rules, credit-weighted semester and cumulative averages, and the exam grade needed to hit a target.
- **Courses.** A card per course with what is left to watch and the next submission, filtered by "to catch up" or "due this week".
- **Course dashboard.** Progress rings, the next thing to do, and tabs for submissions, grades, conditions and catch-up, with a what-if exam grade and your group members.
- **Missed a class?** Offers other group times for the same course in the next seven days, or a free window to watch the recording. Group times come from [bgu-schedule](https://github.com/Plan-Schedule/bgu-schedule), a schedule planner by BGU students (a third-party project; its repository has no licence file). Only the course number is requested, and the demo does not call it.
- **Quick question** *(hidden in the current build)*. A chat-style screen that answers about deadlines, classes, grades and what to catch up on. It is a rule-based lookup over your own data in the browser, not an AI model, and nothing is sent out.
- **Automations.** Moodle sync, email-driven schedule changes (with job ads and promotions filtered out), and calendar sync. Alerts are built into the app (five notification types) instead of separate brief and reminder messages.
- **No postpone button.** A task stays until it is scheduled, done or dismissed as irrelevant.
- **Installable.** A progressive web app: installs to the home screen, runs full-screen, and works offline from a cached app shell.

## What is measured, and what is not

| Measured | Not measured yet |
| --- | --- |
| 219 automated tests pass (22 Dec 2026) | Time until the student knows what to do (target: under 10 s) |
| Lighthouse on the demo, 28 Nov: performance 57 mobile, 88 desktop; accessibility 93 ([details](QUALITY.md)) | Share of days the plan was completed (the data is collected) |
| Line coverage of logic and automations ([details](QUALITY.md)) | Whether other students have the same problem: no interviews recorded |

## How prioritization works

Every kind of work (submissions, exams, catching up on lectures, spaced reviews, custom tasks) goes through one function, [`buildPlan`](../js/logic.js):

1. **Estimate effort** in hours from the item's type and its weight in the grade (a 20% project is about 10 hours; a missed lecture is 1.5).
2. **Derive a start-by date**: the due date minus the days that effort needs at the student's daily capacity.
3. **Rank by slack**, the days left until the start-by date. Ties go to the item worth more of the grade.
4. **Fill today's plan** up to the free hours left today (after in-person classes, until the day's end time), capped at two hours per item so large projects spread across days. Only a real deadline due today or tomorrow may exceed capacity, and the UI flags the overload.
5. **Spread backlog**: old unwatched lectures are queued two per day, oldest first, lecture before tutorial, so a large backlog becomes a steady plan instead of a wall of red.

Each item carries a one-line reason ("10 days left, ~10 hours of work, start today"), so the ordering is explainable rather than a black box.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[app.js<br/>views and events]
    FC[FullCalendar<br/>bundled]
    UI --> FC
    L[logic.js<br/>pure functions]
    UI --> L
  end
  subgraph Supabase
    DB[(Postgres + RLS)]
    Auth[Auth<br/>password or emailed code]
  end
  subgraph GH[GitHub Actions, scheduled]
    W1[Moodle sync]
    W2[Email changes]
    W5[Calendar sync]
  end
  UI <-->|publishable key + user JWT| DB
  UI --> Auth
  W1 & W2 & W5 -->|secret key| DB
  W1 & W2 & W5 -->|heartbeat| Sync[(sync_state)]
  Sync -. late or failing .-> UI
  Moodle[Moodle iCal feed] --> W1
  Mail[IMAP inbox] --> W2
  W2 <-.->|optional| Claude[Claude API]
  L -. same code runs in .-> GH
```

More diagrams (data model, automation run, email decision flow, planner, CI/CD): [docs/DIAGRAMS.md](DIAGRAMS.md). The design decisions and their trade-offs are in [docs/ARCHITECTURE.md](ARCHITECTURE.md). The short version:

- **One logic module, two runtimes.** `js/logic.js` is pure (no DOM, no I/O). The browser loads it directly, and a small build script bundles the same file into the n8n Code nodes, so the automations and the app can never disagree about priorities.
- **Workflows are generated, not hand-edited.** `automations/build.js` produces the n8n JSON from tested source in `automations/lib/`. The test suite executes the generated workflow code against a fake Supabase, Moodle and Claude.
- **Extraction is separate from the decision.** An email is first turned into a structured description, by code rules when no API key is configured (the current deployment) or by Claude with a JSON schema. Deterministic code then resolves which class instance is meant, checks it against the real timetable, and either applies the change or queues it for the student's approval.
- **Works with no backend.** Without Supabase configured, the app runs entirely from a local data file and `localStorage`.

## Automations

| Workflow | Trigger | What it does |
| --- | --- | --- |
| Moodle sync | every 30 min, 07:00-22:00 | Reads the Moodle iCal feed, matches each event to a course by its course number, upserts deadlines and alerts on new ones |
| Email changes | every 30 min, 07:00-22:00 (IMAP) | Extracts cancellations, make-ups, moves and new deadlines; applies confident ones, queues uncertain ones for approval |
| Calendar sync *(needs a Google token)* | every 30 min, 07:00-22:00 | Reads busy hours only (never titles) from Google Calendar, read-only; the plan then subtracts them from free time. Setup: [docs/CALENDAR_SETUP.he.md](CALENDAR_SETUP.he.md) |

Automatic runs are triggered every 30 minutes by Supabase pg_cron, with a GitHub schedule as backup; a repeated run does not create duplicate messages. The email workflow needs a Gmail app password and skips quietly without one. It is configured in the current deployment.

Safety rules for the email workflow: email content is treated as data, never as instructions; a change for a different tutorial group is ignored; an ambiguous course, an unknown group or a date that does not fall on a real class goes to manual review; the workflow never sends email.

## Security and privacy

- Personal data (`data/my-semester.js`), the Supabase config and automation secrets are git-ignored. The repository ships demo data only.
- Every table has row-level security keyed to `auth.uid()`, so the schema is already multi-tenant.
- The browser holds only the publishable key. The secret key lives in the automation environment.
- Secrets are read from environment variables at run time and are never written into workflow files.

## Tests

```bash
npm test
```

219 tests (113 logic, 72 automations, 4 migrations, 30 UI smoke), no packages to install, run in CI on every push. They cover session counting against a known timetable, grade rules, the planner, iCal parsing in the real Moodle format, email interpretation rules, and end-to-end execution of the generated workflows in a simulated n8n runtime.

The UI smoke tests (`npm run test:ui`, about 10 seconds) open the demo in a headless Chrome or Edge over the DevTools protocol, with the date and time pinned (`?today=` and `?now=`). They check: no console errors, one task plus today's plan, tab switching, that "done" and "seen" are saved in localStorage and never reach the cloud, that an empty semester does not break the page, that grades and settings are saved, and that nothing scrolls sideways at 375px. A failed test saves a screenshot to `test-results/` (CI uploads it as an artifact). Personal data, cloud settings and the network are mocked, so the result is the same on every machine. Set `CHROME_PATH` if no browser is found; locally the test skips without one, in CI it fails.

## Run it

```bash
npm start
```


Then open `http://localhost:5180/?demo=1` for the demo. To use your own semester, copy `data/sample-semester.js` to `data/my-semester.js` and rename `SAMPLE_DATA` to `SEMESTER_DATA`. Cloud sync and automations are optional: see [automations/README.md](../automations/README.md) (Hebrew).

A Hebrew user guide is in [docs/USER_GUIDE.he.md](USER_GUIDE.he.md).

## Project structure

```
index.html              single page
css/style.css           theme (RTL, light and dark)
js/logic.js             pure logic: pace, grades, planner, calendar, merge
js/app.js               views and event handling
vendor/fullcalendar/    the calendar library, bundled (MIT)
data/sample-semester.js demo data
automations/lib/        Moodle, email, calendar, Supabase helper
automations/build.js    generates automations/workflows/*.json
automations/run-local.js run one automation without n8n
supabase/schema.sql     tables and RLS policies
tests/                  logic, automation and UI smoke tests
tools/serve.js          dependency-free static server
tools/shots.js          reproducible documentation screenshots (DevTools protocol)
tools/icons.js          generates the app icons from one SVG
sw.js                   service worker: offline app shell
manifest.webmanifest    PWA manifest
icons/                  generated app icons
docs/                   architecture, user guide, screenshots
```

## Tech

Vanilla JavaScript, HTML and CSS · FullCalendar · Supabase (Postgres, Auth, RLS) · n8n · optional Claude API (structured outputs) · Node.js test runner scripts · GitHub Actions

## Roadmap

- Multi-student onboarding: Google sign-in, a shared course catalog keyed by course number, syllabus upload with automatic extraction of grade components.
- Calendar: busy time is already read into the daily plan. Writing approved blocks to a dedicated calendar exists and is off by default. Design and the Google scope constraints: [docs/CALENDAR_WRITE_BACK.md](CALENDAR_WRITE_BACK.md).
- Per-exam topic checklists.
