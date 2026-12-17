-- 0006: titles for calendar events that belong to a course (all other events stay untitled)

alter table public.calendar_busy add column if not exists title text;
alter table public.calendar_busy add column if not exists course_id text;
