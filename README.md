# Student Copilot

<a href="https://aradyaacovi.github.io/student-copilot/?demo=1&today=2026-11-17&now=09:40"><img src="docs/cover.png" width="100%" alt="Student Copilot: what should I work on right now?"></a>

A semester is scattered between the course site, email, the calendar and memory. A long task list says what you have to do, but not what to do now. Student Copilot shows one task, the reason for it, and a plan that fits the hours left today.

<a href="https://aradyaacovi.github.io/student-copilot/?demo=1&today=2026-11-17&now=09:40"><img src="docs/button-try.png" height="40" alt="Try it in the browser"></a>

The demo is in Hebrew, runs on made-up data and saves nothing.

[![tests](https://github.com/aradyaacovi/student-copilot/actions/workflows/test.yml/badge.svg)](https://github.com/aradyaacovi/student-copilot/actions/workflows/test.yml)

## My part

I defined the product, the rules that set the order of tasks, and the safety limits, and built it around my own semester of seven courses. Claude Code wrote the code under my direction, and automated tests check it.

## What it does

**One task now.** The colored panel shows what to do and stays on screen in every tab. The rest of the day is a short timeline.

![The Today screen: one task, today's classes and suggested work time](docs/screenshots/today.png)

**Nuri, a small helper.** A lightbulb character on the Today screen says one short thing: what is due tomorrow, that a class is coming up, or well done. The bubble can be closed.

**A plan you can question.** Every task gets an effort estimate and a date to start by, and comes with a one-line reason such as "10 days left, about 10 hours of work, start today".

**It keeps itself up to date.** It reads new deadlines from Moodle and schedule changes from email. When a change is unclear, it asks before touching the timetable.

| Calendar and deadlines | Course page | Phone |
| --- | --- | --- |
| ![Calendar with classes and suggested study time](docs/screenshots/schedule.png) | ![Course page with progress](docs/screenshots/course.png) | ![The app on a phone](docs/screenshots/mobile.png) |

## Three decisions I made

| Decision | What I gave up |
|---|---|
| One screen, one task. The first version had eight tabs and was overwhelming | People who like to see everything have to open more sections |
| One function sets the order everywhere, and explains it | Effort estimates are fixed rules and do not learn |
| Unclear email changes wait for approval | I have to approve some changes by hand |

## Where it stands

The demo works. For now, it is a personal tool, and I am still improving the version with my own data. The [case study](docs/portfolio/CASE_STUDY.en.md) covers this in more detail, including two failures and what I changed after them.

## How it is built

Plain JavaScript with no framework, Supabase for data and sign-in, and scheduled GitHub Actions for the Moodle, email and calendar updates. Personal data stays out of this repository, and every database table is limited to its owner.

## Run it

```bash
npm start
```

Then open http://localhost:5180/?demo=1. To run the tests, use `npm test`.

## Read more

- [Technical details](docs/TECHNICAL.md): features, architecture, automations and tests
- [Security and privacy](docs/PRIVACY.md)
- [Diagrams](docs/DIAGRAMS.md)

[MIT license](LICENSE)
