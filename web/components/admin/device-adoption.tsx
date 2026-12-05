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
 * ⚠️ "מסך הבית" נרשם רק כשהאפליקציה **נפתחת** כמותקנת, ומיגרציה 0036
 * היא נקודת ההתחלה — מי שהתקין קודם יופיע אחרי הפתיחה הבאה. התראות
 * באייפון אפשריות רק מאפליקציה מותקנת, ולכן מנוי מאייפון נספר גם
 * כהתקנה.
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
  const installed = people.filter((p) => p.installed).length;
  const notified = people.filter((p) => p.notified).length;

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-h2">מסך הבית והתראות</h2>
        <span className="ms-auto text-small text-muted">
          מתוך {people.length} בני משפחה שהתחברו
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Summary icon="home" label="הוסיפו למסך הבית" value={installed} />
        <Summary icon="bell" label="הפעילו התראות" value={notified} />
      </div>

      <ul className="flex flex-col divide-y divide-line">
        {people.map((person) => (
          <li
            key={person.user_id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">
                {person.full_name ?? "ללא שם"}
              </p>
              <p className="text-small text-muted">{details(person)}</p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <Chip tone={person.installed ? "ok" : "muted"}>
                <Icon name={person.installed ? "check" : "minus"} size={16} />
                מסך הבית
              </Chip>
              <Chip tone={person.notified ? "ok" : "muted"}>
                <Icon name={person.notified ? "check" : "minus"} size={16} />
                התראות
              </Chip>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Summary({
  icon,
  label,
  value,
}: {
  icon: "home" | "bell";
  label: string;
  value: number;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl bg-bg-2 px-3.5 py-2.5">
      <Icon name={icon} size={24} className="shrink-0 text-brand" />
      <div className="flex flex-col">
        <span className="font-display text-[28px] leading-tight">
          {value.toLocaleString("he-IL")}
        </span>
        <span className="text-small text-muted">{label}</span>
      </div>
    </div>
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
  if (person.installs.length > 0) {
    parts.push(
      `מותקן: ${unique(person.installs.map((d) => platform(d.user_agent)))} · נפתח ${dayLabel(person.installs[0].last_seen)}`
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
  return parts.length > 0 ? parts.join(" · ") : "עוד לא התקין ולא הפעיל התראות";
}
