-- 0004: הפעלה אמינה של האוטומציות (ADR 0004).
-- Supabase pg_cron קורא כל 30 דקות ל-GitHub workflow_dispatch (which=auto).
-- ה-schedule של GitHub נשאר כגיבוי.
--
-- הקובץ לא מכיל סוד. את האסימון של GitHub שומרים פעם אחת ב-Vault, בשם github_actions_token
-- (ראי docs/RUNBOOK.he.md). בלי אסימון הפונקציה רק רושמת אזהרה ולא קורה כלום.
-- בטוח להרצה חוזרת: הפונקציה מוחלפת, והמשימה המתוזמנת נמחקת ונוצרת מחדש בשם קבוע.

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
