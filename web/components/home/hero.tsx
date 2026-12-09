import type { ReactNode } from "react";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { Chip } from "@/components/ui/chip";
import type { Race } from "@/lib/supabase/types";
import { Icon, LiveDot } from "@/components/ui/icon";

/**
 * ההיירו הקוסמי של דף הבית — סקיצה 1a.
 *
 * זה המסך הראשון שבן משפחה רואה, והוא היה עד עכשיו כותרת אדומה על
 * נייר: כל שפת המותג (זהב על שמי חלל) הופיעה רק עמוק בתוך המשחק.
 *
 * הפינות התחתונות מעוגלות והעליונות לא — ההיירו "יוצא" מראש המסך
 * ונקטע בתחתית, ולכן הוא נדבק לקצה העליון בלי מרווח.
 *
 * ⚠️ **הרקע מלא רוחב, התוכן לא.** במסך מחשב שמי החלל חייבים להימשך
 * מקצה לקצה — זו כל הנוכחות של המותג — אבל הכיתוב, הספירה והכפתור
 * נשארים בעמודה מרוכזת. כפתור בגובה 60px שנמתח על 1400px נראה
 * כמו באנר פרסומת, לא כמו "כניסה למשחק".
 */
export function HomeHero({
  race,
  action,
  stories,
}: {
  race: (Pick<Race, "year" | "name" | "starts_at" | "status"> & {
    is_test?: boolean;
  }) | null;
  action: ReactNode;
  /**
   * פס הסטוריז (סבב 6) — בראש הכחול, מעל הלוגו, כמו באינסטגרם. הוא
   * מושך את עצמו למעלה לתוך הריפוד העליון במקום להוסיף גובה, כדי
   * שהספירה לאחור לא תידחף מתחת לקו המסך.
   */
  stories?: ReactNode;
}) {
  return (
    <header className="cosmic rounded-b-[30px] px-5 pt-14 pb-7 text-center shadow-navy md:pt-20 md:pb-11">
      <div className="mx-auto w-full max-w-lg md:max-w-2xl">
        {stories}

        <Chip tone="yellow">
          <Icon name="flag" size={18} />
          {race?.is_test ? "מירוץ בדיקה" : "יום העצמאות · בית הגדי"}
        </Chip>

        <p className="goldtext mt-3.5 font-display text-[46px] leading-none md:text-[68px]">
          המירוץ
          <br />
          למיליון
        </p>

        {race?.is_test ? (
          <p className="hex-badge mt-3 inline-block bg-brand px-5 py-1 font-display text-lg text-white">
            בדיקה
          </p>
        ) : race ? (
          // התג המשושה מ-brand.html. `dir="ltr"` כי זו שנה ולא טקסט
          <p
            dir="ltr"
            className="hex-badge mt-3 inline-block bg-brand px-5 py-1 font-display text-lg text-white"
          >
            {race.year}
          </p>
        ) : null}

        <div className="mt-5">
          {race?.starts_at ? (
            <Countdown target={race.starts_at} />
          ) : (
            <p className="text-on-navy-muted">
              עוד לא נקבע תאריך למירוץ הבא — תכף מעדכנים.
            </p>
          )}
        </div>

        {/* משחק הסוכריות — חץ שיוצא מהשעון (docs/candy-game.md). פתוח
            לכולם, גם בלי מירוץ ובלי התחברות, ולכן מחוץ לתנאי של השעון.
            ה-3D עצמו נטען רק ב-/candy — כאן זה קישור בלבד */}
        <Link
          href="/candy"
          className="candy-arrow-link mx-auto flex w-fit flex-col items-center"
        >
          <span aria-hidden className="h-3.5 w-0.5 rounded-full bg-gold-lite/70" />
          <span className="candy-arrow-nudge">
            <span className="candy-arrow inline-flex min-h-11 items-center gap-1.5 bg-gold-lite text-[15px] font-extrabold text-ink">
              <Icon name="candy" size={20} />
              בואו לזרוק סוכריות עם סבא
            </span>
          </span>
        </Link>

        {race?.status === "live" ? (
          <p className="mt-3 flex items-center justify-center gap-2 text-sm font-bold text-on-navy-muted">
            <LiveDot color="var(--ok)" pulse />
            {race.name} — רץ עכשיו
          </p>
        ) : null}

        {/* הכפתור מוגבל ברוחב במחשב — ראו הערת ההיירו למעלה */}
        <div className="mx-auto mt-5.5 w-full md:max-w-sm">{action}</div>
      </div>
    </header>
  );
}
