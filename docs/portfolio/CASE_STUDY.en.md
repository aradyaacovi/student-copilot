# Case study: what should I work on right now, and why

Draft. Accurate as of 14 December 2026. Anything that has not happened is marked "not measured yet".

## At a glance

| | |
| --- | --- |
| What | A browser app that pulls a semester together and returns one task plus a plan for today |
| For whom | One student: me |
| My role | Product definition, prioritization rules, safety boundaries, managing delivery |
| How the code was written | With Claude Code as the implementation tool |
| Status | Live demo on sample data, Hebrew interface. Not yet working well enough for my daily use |

## Problem

Semester information is scattered across the course site, calendar, email and memory. A long task list answers "what do I have", not "what should I do now".

This is my own problem. Whether other students share it has not been tested yet.

## Four decisions

| Decision | What I rejected | What it costs |
| --- | --- | --- |
| One screen, one task | The first version: eight tabs, overwhelming | People who like seeing everything must open collapsed sections |
| One function sets the order, with a one-line reason | Separate ranking per screen and per automation | Effort estimates are fixed, not learned |
| The model reads emails, code decides, doubt goes to approval | Changing the timetable automatically | I have to approve by hand |
| A planning layer, not a platform | Lecture summaries, jobs, CV tools | Fewer reasons to open the app |

## Two real failures

**A public log exposed email subjects.** The first real run printed content. It now prints counts only, and an automated test enforces that.

**The scheduled sync skipped a whole day.** On 30 November the data was 17 hours old and the app warned about it. I decided on a second trigger and recorded the decision. On 14 December, after the calendar authorization was renewed, runs from that trigger succeeded. A stable schedule has not been proven yet.

## Measured

| What | Result | When |
| --- | --- | --- |
| Automated tests passing | 110 | 14 Dec |
| Demo performance, mobile and desktop | 57 and 88 out of 100 | 28 Nov |
| Demo accessibility | 93 out of 100 | 28 Nov |

## Not measured yet

| Metric | Target |
| --- | --- |
| Time until I know what to do | Under 10 seconds |
| Days on which the plan was completed | 70 percent or more |
| Late submissions | Zero |
| Wrong email changes applied | Zero |
| Conversations with students | Three to five. None recorded |

## What I would do differently

Talk to students before building, and measure from day one.

## Next step

First fix what keeps me from using it daily. Then three conversations and a short test: open the app and time how long it takes to answer "what do I do now?"

## Links

- [Live demo, pinned date](https://aradyaacovi.github.io/student-copilot/?demo=1&today=2026-11-17&now=09:40)
- [Code and documentation](https://github.com/aradyaacovi/student-copilot)
