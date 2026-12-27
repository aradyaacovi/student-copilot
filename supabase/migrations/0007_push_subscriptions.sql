-- 0007: one row per device that asked for push notifications
-- prefs: which of the two kinds, and quiet hours. sent: what was already pushed (no repeats, 2 per day).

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

do $$
declare t text;
begin
  foreach t in array array['push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
