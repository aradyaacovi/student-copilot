# חיבור יומן Google

הקוד לקריאת היומן מוכן והוא **כבוי**, עד שתשלימי את ההגדרה הזו. ההרשאה היא לקריאה בלבד, ולא נשלחים אל המערכת כותרות, מיקומים או משתתפים: רק שעות.

## העיקרון

```
את מאשרת פעם אחת ל-Google  ──>  מתקבל "אסימון רענון"  ──>  נשמר כסוד ב-GitHub
                                                                  │
כל שעה: GitHub קורא את היומן שלך ──> שומר רק שעות תפוס ב-Supabase ──> האפליקציה מחשבת שעות פנויות
```

## מה צריך להכין (פעם אחת, כ-15 דקות)

### 1. ליצור פרויקט ב-Google Cloud
1. להיכנס ל-[console.cloud.google.com](https://console.cloud.google.com) עם חשבון ה-Google של היומן.
2. למעלה: בחירת פרויקט ← **פרויקט חדש**, שם: `student-copilot`.

### 2. להפעיל את Calendar API
1. תפריט ← **APIs & Services** ← **Library**.
2. לחפש **Google Calendar API** ← **Enable**.

### 3. מסך הסכמה
1. **APIs & Services** ← **OAuth consent screen** (או Google Auth Platform).
2. סוג: **External**. שם האפליקציה: `student-copilot`. מייל תמיכה: המייל שלך.
3. להוסיף את עצמך כ-**Test user**.
4. ללחוץ **Publish app**, כדי לעבור ל-**In production** (החלטה ב-ADR 0002). במצב **Testing** האישור פג אחרי 7 ימים. כשהאפליקציה היא רק שלך זה אפשרי בלי אימות, ו-Google תציג אזהרה "האפליקציה לא מאומתת" שאפשר להמשיך אחריה.

**חשוב:** לעשות את זה לפני ההתחברות. אסימון שהונפק במצב Testing פג אחרי 7 ימים גם אם פרסמת אחר כך.

### 4. ליצור מפתחות
1. **Credentials** ← **Create credentials** ← **OAuth client ID**.
2. סוג: **Desktop app**. שם: `student-copilot`.
3. לשמור את שני הערכים: **Client ID** ו-**Client secret**.

## להכניס את המפתחות לפרויקט

הסודות לא עוברים בשיחה. הפקודה פותחת דף מקומי, ואת מדביקה בו את הערך. מריצים כל פקודה בנפרד:

```powershell
node tools/set-secret.js GOOGLE_CLIENT_ID
```

```powershell
node tools/set-secret.js GOOGLE_CLIENT_SECRET
```

אם `GOOGLE_CLIENT_ID` עוד לא קיים בקובץ `automations/.env`, להוסיף אליו שורה ריקה `GOOGLE_CLIENT_ID=` ו-`GOOGLE_CLIENT_SECRET=` ידנית לפני כן.

## להתחבר

```powershell
node tools/google-auth.js
```

ייפתח דפדפן. לבחור את החשבון, ולאשר "ראיית אירועים ביומן" (קריאה בלבד). בסוף הטרמינל יציג `GOOGLE_REFRESH_TOKEN נשמר`. האסימון לא מוצג ולא מועבר לשום מקום, והוא נכתב ל-`automations/.env`.

## להעביר ל-GitHub

ב-GitHub: **Settings** ← **Secrets and variables** ← **Actions** ← **New repository secret**, שלוש פעמים, עם הערכים מ-`automations/.env`:

| שם | מאיפה |
| --- | --- |
| `GOOGLE_CLIENT_ID` | מהקובץ |
| `GOOGLE_CLIENT_SECRET` | מהקובץ |
| `GOOGLE_REFRESH_TOKEN` | מהקובץ |

ברגע שקיים `GOOGLE_REFRESH_TOKEN`, הסנכרון מתחיל לרוץ כל שעה, בין 07:00 ל-22:00.

## להפעיל בצד Supabase

להריץ מחדש את `supabase/schema.sql` ב-SQL Editor. הוא בטוח להרצה חוזרת, ומוסיף את הטבלה `calendar_busy`.

## לבדוק

1. ב-GitHub: Actions ← automations ← **Run workflow** ← `5-calendar-sync`.
2. ב-SQL Editor: `select * from public.calendar_busy order by date;`. אמורות להופיע שעות של האירועים שלך ב-14 הימים הקרובים.
3. באפליקציה: כשיש אירוע היום, "פנויות היום" יורד בהתאם.

## האישור פג? כך מחדשים

איך יודעים: בלשונית **היום** מופיעה אזהרה על **סנכרון יומן**, ובמסך ההתראות (הפעמון) יש התראה. שאר האוטומציות ממשיכות לרוץ, והתוכנית חוזרת לחשב בלי היומן.

1. להיכנס ל-[מסך ההסכמה](https://console.cloud.google.com/auth/audience) ולבחור את הפרויקט `student-copilot`.
2. לבדוק את **Publishing status**. אם כתוב **Testing**, ללחוץ **Publish app** ולאשר.
3. להתחבר מחדש, מתיקיית הפרויקט:

```powershell
node tools/google-auth.js
```

4. בדפדפן שנפתח: לבחור את חשבון היומן. אם מופיעה אזהרה, ללחוץ **Advanced** ואז **Go to student-copilot**, ולאשר.
5. להעתיק את הערך החדש של `GOOGLE_REFRESH_TOKEN` מהקובץ `automations/.env` לסוד באותו שם ב-GitHub: **Settings** ← **Secrets and variables** ← **Actions** ← העיפרון ליד השם ← **Update secret**.
6. ב-GitHub: **Actions** ← **automations** ← **Run workflow** ← `5-calendar-sync`. ריצה ירוקה אומרת שהכול תקין.

## מה קורה כשמשהו משתבש

| מצב | מה האפליקציה עושה |
| --- | --- |
| הסנכרון נכשל או ישן מ-3 שעות פעילות | מתעלמת מהיומן וחוזרת להנחה הקודמת, ומציגה אזהרה |
| האישור של Google פג | הסנכרון נכשל בהודעה "האישור פג", ומופיעה אזהרה באפליקציה. ראי "האישור פג? כך מחדשים" |
| אירוע של יום שלם | לא נספר |
| אירוע שמסומן "פנוי" או בוטל | לא נספר |
| אירוע שמשקף הרצאה מוקלטת או זום | לא נספר, כי אפשר לצפות בה בכל שעה |

## כותרות לאירועי לימוד (פעם אחת)

כדי שאירועים של קורסים יופיעו באפליקציה עם השם שלהם:

1. לפתוח את הפרויקט ב-[Supabase](https://supabase.com/dashboard) ולבחור `SQL Editor`.
2. להעתיק את כל הקובץ `supabase/migrations/0006_calendar_study_titles.sql`, להדביק וללחוץ `Run`.
3. ב-GitHub: לשונית `Actions`, הריצה של האוטומציות, `Run workflow`.
4. לרענן את האפליקציה.

כל אירוע שאינו של קורס נשאר "תפוס", בלי כותרת. בלי שלב 2 הסנכרון ממשיך לעבוד עם שעות בלבד.

## ביטול

למחוק את הסוד `GOOGLE_REFRESH_TOKEN` ב-GitHub והסנכרון נעצר. כדי למחוק גם את מה שכבר נשמר, להריץ ב-Supabase (`SQL Editor`): `delete from calendar_busy;`. אפשר גם לבטל את ההרשאה ב-[myaccount.google.com/permissions](https://myaccount.google.com/permissions).
