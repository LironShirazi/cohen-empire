import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icon";
import type { DeviceAdoption } from "@/lib/supabase/types";

/**
 * מי הוסיף את האפליקציה למסך הבית ולמי פועלות התראות (0036).
 *
 * רכיב שרת, כמו שאר `/admin/stats`. לא תלוי בטווח הימים: זה מצב
 * נוכחי, לא כניסות — מי שהתקין לפני שנה עדיין מותקן.
 *
 * ⚠️ "מסך הבית" נרשם כשהאפליקציה **נפתחת** כמותקנת (0036), ובאנדרואיד
 * גם ברגע ההתקנה או כשכרום מזהה שהיא מותקנת (0038, `opened = false`).
 * מי שהתקין לפני כן יופיע אחרי הכניסה הבאה. התראות באייפון אפשריות רק
 * מאפליקציה מותקנת, ולכן מנוי מאייפון נספר גם כהתקנה — **ובאנדרואיד
 * לא**: שם התראות עובדות מכרום בלי התקנה, ו"התראות בלי מסך הבית" הוא
 * מצב תקין ולא באג במדידה.
 */
export function DeviceAdoptionCard({ rows }: { rows: DeviceAdoption | null }) {
  if (!rows) {
    return (
      <Card className="text-center text-muted">
        לא הצלחנו לטעון מי התקין ומי הפעיל התראות. אם המיגרציה 0036 עוד לא
        הורצה — זה הזמן.
      </Card>
    );
  }

  const people = rows.map((r) => ({
    ...r,
    installed: r.installs.length > 0 || r.push.some((d) => isIos(d.user_agent)),
    notified: r.push.length > 0,
  }));
  const installed = people.filter((p) => p.installed);
  const missing = people.filter((p) => !p.installed);
  const notified = people.filter((p) => p.notified).length;

  // על אילו מכשירים — "אנדרואיד 3 · אייפון 5". אדם נספר פעם אחת לכל פלטפורמה
  const byPlatform = new Map<string, number>();
  for (const person of installed) {
    const kinds = new Set([
      ...person.installs.map((d) => platform(d.user_agent)),
      ...person.push.filter((d) => isIos(d.user_agent)).map((d) => platform(d.user_agent)),
    ]);
    for (const kind of kinds) byPlatform.set(kind, (byPlatform.get(kind) ?? 0) + 1);
  }
  const platformLine = [...byPlatform]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => `${kind} ${count.toLocaleString("he-IL")}`)
    .join(" · ");

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="font-display text-h2">מסך הבית והתראות</h2>
        <span className="text-small text-muted">
          מתוך {people.length} בני משפחה שהתחברו · {notified} הפעילו התראות
        </span>
      </div>

      {platformLine ? (
        <p className="-mt-1 text-small text-muted">על מסך הבית: {platformLine}</p>
      ) : null}

      <PeopleGroup
        icon="home"
        title="הוסיפו למסך הבית"
        people={installed}
        empty="עוד אף אחד לא פתח את האפליקציה מהאייקון במסך הבית."
      />
      <PeopleGroup
        icon="minus"
        title="עוד לא הוסיפו"
        people={missing}
        empty="כולם כבר הוסיפו."
      />
      <p className="text-small text-muted">
        באנדרואיד התראות עובדות גם מהדפדפן בלי התקנה, ולכן אפשר לראות שם
        &quot;התראות&quot; גם אצל מי שלא הוסיף למסך הבית.
      </p>
    </Card>
  );
}

type Person = DeviceAdoption[number] & { installed: boolean; notified: boolean };

/**
 * רשימה מקופלת — `<details>` ולא state: הכרטיס נשאר רכיב שרת בלי JS,
 * והפתיחה עובדת גם לפני ה-hydration. החץ מסתובב לפי `group-open`.
 *
 * ⚠️ **השמות לא נחתכים** (`break-words` ולא `truncate`). בשורה יש רק
 * תג אחד — "התראות"; מצב מסך הבית כבר אומר הרשימה עצמה — כדי שלשם
 * יישאר מקום גם בטלפון צר.
 */
function PeopleGroup({
  icon,
  title,
  people,
  empty,
}: {
  icon: "home" | "minus";
  title: string;
  people: Person[];
  empty: string;
}) {
  return (
    <details className="group rounded-card-sm border border-line">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3.5 py-3 [&::-webkit-details-marker]:hidden">
        <Icon name={icon} size={24} className="shrink-0 text-brand" />
        <span className="flex-1 font-bold">{title}</span>
        <span className="font-display text-xl">
          {people.length.toLocaleString("he-IL")}
        </span>
        <Icon
          name="down"
          size={20}
          className="shrink-0 text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      {people.length === 0 ? (
        <p className="border-t border-line px-3.5 py-3 text-small text-muted">
          {empty}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-t border-line px-3.5">
          {people.map((person) => (
            <li key={person.user_id} className="flex items-start gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="break-words font-bold">
                  {person.full_name ?? "ללא שם"}
                </p>
                <p className="text-small text-muted">{details(person)}</p>
              </div>
              <Chip
                tone={person.notified ? "ok" : "muted"}
                className="shrink-0 whitespace-nowrap"
              >
                <Icon name={person.notified ? "bell" : "minus"} size={16} />
                {person.notified ? "התראות" : "בלי התראות"}
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function isIos(ua: string | null) {
  return !!ua && /iPhone|iPad|iPod/.test(ua);
}

// מספיק לזהות "על מה" — לא דגם ולא גרסה
function platform(ua: string | null): string {
  if (!ua) return "מכשיר";
  if (/iPhone|iPod/.test(ua)) return "אייפון";
  if (/iPad/.test(ua)) return "אייפד";
  if (/Android/.test(ua)) return "אנדרואיד";
  return "מחשב";
}

// "2026-10-29T15:45:09" ← "29.10"
function dayLabel(ts: string) {
  const [, month, date] = ts.slice(0, 10).split("-");
  return `${Number(date)}.${Number(month)}`;
}

function unique(list: string[]) {
  return [...new Set(list)].join(", ");
}

function details(person: DeviceAdoption[number]): string {
  const parts: string[] = [];
  // `opened` חסר לפני 0038 — אז כל התקנה היא פתיחה
  const opened = person.installs.filter((d) => d.opened !== false);
  const notOpened = person.installs.filter((d) => d.opened === false);
  if (opened.length > 0) {
    parts.push(
      `מותקן: ${unique(opened.map((d) => platform(d.user_agent)))} · נפתח ${dayLabel(opened[0].last_seen)}`
    );
  }
  if (notOpened.length > 0) {
    parts.push(
      `הותקן ב${unique(notOpened.map((d) => platform(d.user_agent)))} · עוד לא נפתח מהאייקון`
    );
  }
  if (person.push.length > 0) {
    const what = [
      person.push.some((d) => d.stories) ? "סטוריז" : null,
      person.push.some((d) => d.mentions) ? "אזכורים" : null,
    ]
      .filter(Boolean)
      .join(" ו");
    parts.push(
      `התראות: ${unique(person.push.map((d) => platform(d.user_agent)))}${what ? ` (${what})` : ""}`
    );
  }
  if (
    person.installs.length === 0 &&
    person.push.length > 0 &&
    person.push.every((d) => platform(d.user_agent) !== "אייפון")
  ) {
    parts.push("מהדפדפן, בלי התקנה");
  }
  return parts.length > 0 ? parts.join(" · ") : "עוד לא התקין ולא הפעיל התראות";
}
