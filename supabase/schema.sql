-- Student Copilot – Supabase schema
-- להריץ פעם אחת: Supabase ← SQL Editor ← להדביק הכול ← Run.
-- כל טבלה שייכת למשתמש (user_id). RLS מבטיח שכל סטודנט רואה רק את שלו – מוכן לגרסה לכמה סטודנטים.
-- האוטומציות ב-n8n משתמשות במפתח service_role (עוקף RLS) ומציינות user_id במפורש.

-- 1. נתוני הסמסטר (אותו מבנה כמו data/my-semester.js)
create table if not exists public.semester_data (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2. מה שסימנת באפליקציה (ראיתי / בוצע / ציונים / סיכומים)
create table if not exists public.user_state (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. הגשות ומבחנים שהאוטומציות מצאו (מודל, מייל)
create table if not exists public.events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  source text not null check (source in ('moodle', 'email', 'manual')),
  external_id text not null,
  course_id text,
  kind text not null default 'submission' check (kind in ('submission', 'exam', 'quiz', 'other')),
  title text not null,
  date date not null,
  time text,
  weight numeric,
  url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source, external_id)
);

-- 4. ביטולים, השלמות והזזות של שיעורים
create table if not exists public.schedule_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  course_id text not null,
  session_type text not null check (session_type in ('lecture', 'tutorial', 'workshop')),
  change text not null check (change in ('cancelled', 'extra', 'moved')),
  date date not null,          -- המופע שבוטל/הוזז, או תאריך ההשלמה
  new_date date,               -- להזזה
  start_time text,
  end_time text,
  location text,
  note text,
  source_ref text not null,    -- מזהה המייל
  confidence text not null default 'high' check (confidence in ('high', 'low')),
  status text not null default 'applied' check (status in ('applied', 'needs_review', 'rejected')),
  created_at timestamptz not null default now(),
  unique (user_id, source_ref, course_id, session_type, change, date)
);

-- 5. הודעות לאפליקציה: תדריכים, תזכורות, התראות
create table if not exists public.inbox (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('brief', 'weekly', 'reminder', 'alert', 'review')),
  title text not null,
  body text not null default '',
  ref_id bigint,               -- למשל schedule_changes.id לאישור
  dedupe_key text not null,
  read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

-- 6. דופק הסנכרון: מתי כל אוטומציה רצה בהצלחה לאחרונה, כדי שהאפליקציה תוכל להזהיר כשהיא שותקת
create table if not exists public.sync_state (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  source text not null,        -- שם ה-workflow, למשל 1-moodle-sync
  last_attempt timestamptz,
  last_success timestamptz,
  last_error text,
  failures int not null default 0,
  primary key (user_id, source)
);

-- 7. זמן תפוס מהיומן (שעות בלבד, בלי כותרות). נכתב על ידי workflow 5-calendar-sync
create table if not exists public.calendar_busy (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  date date not null,
  start_time text not null,    -- HH:MM בשעון ישראל. כוכבית בהתחלה = בלוק לימוד
  end_time text not null,
  title text,                  -- רק לאירוע לימוד של קורס (0006). כל אירוע אחר נשאר בלי כותרת
  course_id text,
  primary key (user_id, date, start_time, end_time)
);

-- 9. בלוקים שאושרו באפליקציה. רק מה שנמצא כאן נכתב ליומן. האפליקציה כותבת, האוטומציה קוראת
create table if not exists public.accepted_blocks (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  block_key text not null,       -- תאריך|מזהה הפריט, יציב
  date date not null,
  start_time text not null,      -- HH:MM בשעון ישראל
  end_time text not null,
  title text not null,
  course_id text,
  session_type text,             -- כדי למחוק בלוק של שיעור שבוטל
  session_date date,
  accepted_at timestamptz not null default now(),
  primary key (user_id, block_key)
);

-- 10. מה נכתב בפועל: מפתח הבלוק מול מזהה האירוע ב-Google. נכתב רק על ידי workflow 6-calendar-write
create table if not exists public.block_events (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  block_key text not null,
  event_id text not null,        -- נגזר ממפתח הבלוק, ולכן אותו בלוק לא נכתב פעמיים
  date date not null,
  start_time text not null,      -- מה שנכתב, או המקום החדש אם היא הזיזה אותו ב-Google
  end_time text not null,
  title text not null,
  state text not null default 'ok' check (state in ('ok', 'moved', 'removed')),
  updated_at timestamptz not null default now(),
  primary key (user_id, block_key)
);

-- 11. מכשירים שביקשו התראות דחיפה (migration 0007)
create table if not exists public.push_subscriptions (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  prefs jsonb not null default '{}'::jsonb,
  sent jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);

-- RLS: כל משתמש רואה ומשנה רק את השורות שלו
do $$
declare t text;
begin
  foreach t in array array['semester_data', 'user_state', 'events', 'schedule_changes', 'inbox', 'sync_state', 'calendar_busy', 'accepted_blocks', 'block_events', 'push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

create index if not exists inbox_user_created on public.inbox (user_id, created_at desc);
create index if not exists events_user_date on public.events (user_id, date);

-- 8. הפעלת האוטומציות כל 30 דקות (migration 0004, ADR 0004).
-- הסוד לא כאן: האסימון של GitHub נשמר ב-Vault בשם github_actions_token (docs/RUNBOOK.he.md).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.trigger_automations()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  tok text;
  req bigint;
begin
  select decrypted_secret into tok
    from vault.decrypted_secrets
    where name = 'github_actions_token'
    limit 1;
  if tok is null then
    raise warning 'trigger_automations: github_actions_token is missing in Vault';
    return null;
  end if;

  select net.http_post(
    url := 'https://api.github.com/repos/aradyaacovi/student-copilot/actions/workflows/automations.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || tok,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'student-copilot-supabase',
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('which', 'auto'))
  ) into req;
  return req;
end;
$$;

-- רק ה-cron (בעל הטבלאות) מריץ אותה, לא משתמשי האפליקציה.
revoke all on function public.trigger_automations() from public, anon, authenticated;

-- כל 30 דקות בין 04:00 ל-20:59 UTC (בערך 06:00-23:59 בישראל). ה-workflow עצמו מחליט לפי שעון ישראל מה לרוץ.
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'trigger-automations';
  perform cron.schedule('trigger-automations', '*/30 4-20 * * *', 'select public.trigger_automations()');
end $$;
