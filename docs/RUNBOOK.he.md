# מדריך תפעול – האוטומציות

מה עושים כשהאוטומציות לא רצות. האוטומציות רצות ב-GitHub Actions (ADR 0001).

## איך אני יודעת שיש בעיה

1. **באפליקציה:** בכרטיס "עדכונים מהאוטומציות" מופיעה שורת אזהרה כשאוטומציה לא רצה בזמן או נכשלה. כשהכול תקין לא מופיע כלום.
2. **בתיבת ההודעות:** התראה "האוטומציה נכשלה", אחת ביום לכל אוטומציה.
3. **במייל מ-GitHub:** ריצה שנכשלה שולחת התראה. כדאי לוודא ב-GitHub ← Settings ← Notifications שהתראות Actions פתוחות.

כמה זמן נחשב "לא בזמן": סנכרון מודל, מייל ויומן 3 שעות פעילות (07:00-23:00, הפער הלילי לא נספר), תדריך בוקר ותזכורות 30 שעות.

## הגדרה חד-פעמית

להריץ ב-Supabase ← SQL Editor את הקובץ `supabase/schema.sql` מחדש. הוא בטוח להרצה חוזרת, ומוסיף את הטבלה `sync_state`. עד שזה נעשה האפליקציה פשוט לא מציגה חיווי.

## הפעלה כל 30 דקות (Supabase)

ה-schedule של GitHub לא אמין, ולכן Supabase קורא ל-GitHub כל 30 דקות (ADR 0004). ה-schedule נשאר כגיבוי.

**הגדרה חד-פעמית:**

1. ב-GitHub: Settings ← Developer settings ← Personal access tokens ← Fine-grained tokens ← Generate new token. Repository access: Only select repositories, ורק הריפו הזה. Permissions ← Repository ← **Actions: Read and write** (שום דבר אחר). תוקף: שנה.
2. ב-Supabase ← SQL Editor, להריץ את `supabase/migrations/0004_trigger_automations.sql` (או את `schema.sql` מחדש). אם יש הודעה על הרחבה, ב-Database ← Extensions להפעיל את `pg_cron` ואת `pg_net`.
3. לשמור את האסימון ב-Vault, ב-SQL Editor. להחליף את הטקסט בתוך המירכאות באסימון האמיתי, ולא להדביק אותו בצ׳אט, בקובץ או ב-commit:

```sql
select vault.create_secret('הדביקי כאן את האסימון', 'github_actions_token');
```

**בדיקה:**

```sql
select public.trigger_automations();
select status_code, content from net._http_response order by created desc limit 3;
select jobname, schedule, active from cron.job where jobname = 'trigger-automations';
```

התוצאה התקינה היא `status_code` 204, וריצה חדשה ב-GitHub ← Actions ← automations. 401 או 403 = האסימון שגוי או חסרה הרשאה. 404 = שם הריפו שגוי או שהאסימון לא מגיע לריפו. היסטוריית ההפעלות נמצאת ב-`cron.job_run_details`.

**ביטול והחלפה:** לבטל את האסימון ב-GitHub (Developer settings ← Tokens ← Delete). ההפעלה מ-Supabase תפסיק והגיבוי של GitHub ימשיך. להחלפה:

```sql
select vault.update_secret(id, 'האסימון החדש') from vault.secrets where name = 'github_actions_token';
```

להפסקה זמנית: `select cron.unschedule('trigger-automations');`. להפעלה מחדש להריץ שוב את ה-migration.

**חלופה (B):** אם את מעדיפה לא לשמור אסימון ב-Supabase, אפשר שירות cron חיצוני חינמי שעושה POST ל-`https://api.github.com/repos/aradyaacovi/student-copilot/actions/workflows/automations.yml/dispatches` עם אותו אסימון, הכותרות `Authorization: Bearer …` ו-`Accept: application/vnd.github+json`, והגוף `{"ref":"main","inputs":{"which":"auto"}}`.

## תרחישים

| מה רואים | סיבה סבירה | מה עושים |
| --- | --- | --- |
| "חסרות הגדרות: …" | סוד חסר ב-GitHub | Settings ← Secrets and variables ← Actions. להוסיף את השם שמופיע |
| "הערך נראה שגוי" | סוד שהודבק לא נכון | להדביק מחדש. רווחים ומירכאות מנוקים אוטומטית, כתובת חייבת להתחיל ב-https:// |
| סנכרון מודל נכשל ב-HTTP 4xx | קישור היומן של מודל פג או הוחלף | במודל: יומן ← ייצוא ← להעתיק קישור חדש ולעדכן את `MOODLE_ICS_URL` |
| כשל ב-HTTP 401 מול Supabase | מפתח השירות הוחלף | לעדכן את `SUPABASE_SERVICE_KEY` |
| אזהרת "לא רץ" בכמה אוטומציות | האסימון של GitHub פג או בוטל, וההפעלה מ-Supabase לא מגיעה (401 בבדיקה למעלה) | ליצור אסימון חדש ולעדכן ב-Vault. בינתיים הגיבוי של GitHub רץ |
| אין ריצות בכלל | GitHub משבית workflow מתוזמן אחרי 60 ימים בלי פעילות בריפו | Actions ← automations ← Enable workflow, ולהריץ ידנית |
| סנכרון מייל: "ההתחברות לג׳ימייל נכשלה" | סיסמת האפליקציה בוטלה, או האימות הדו-שלבי כבוי | ליצור סיסמת אפליקציה חדשה ב-Google ולעדכן את `GMAIL_APP_PASSWORD` |
| סנכרון יומן: "האישור של Google פג" | האסימון פג (תוקף שבוע במצב בדיקה) או בוטל | `node tools/google-auth.js` ואז לעדכן את `GOOGLE_REFRESH_TOKEN` ב-GitHub. ראי docs/CALENDAR_SETUP.he.md |
| ריצה מתעכבת בשעה או שעתיים | עומס אצל GitHub | לא צריך לעשות כלום. הודעות לא נכפלות |

## הרצה ידנית

ב-GitHub: Actions ← automations ← Run workflow, ובוחרים מה להריץ. `auto` מריץ מה שמתאים לשעה, כמו ההפעלה האוטומטית.

מהמחשב, אחרי מילוי `automations/.env`:

```powershell
node automations/run-local.js 1-moodle-sync
```

## תרגיל כשל

כדי לוודא שהתראות עובדות בלי לשנות סוד אמיתי: Actions ← automations ← Run workflow, לבחור `2-email-changes` ולסמן `drill`. הריצה תיכשל בכוונה, ובאפליקציה תופיע התראה אחת. אחר כך להריץ שוב בלי `drill` כדי לאפס את החיווי, ולמחוק את ההתראה מתיבת ההודעות.

## אחרי תקלה

לכתוב עמוד קצר בלי האשמה: מה קרה, למה, ומה משתנה. אם זה חוזר, להוסיף שורה לטבלה למעלה.
