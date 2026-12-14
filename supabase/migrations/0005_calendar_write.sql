-- 0004: writing planned blocks to a dedicated Google calendar (off by default)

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

do $$
declare t text;
begin
  foreach t in array array['accepted_blocks', 'block_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
