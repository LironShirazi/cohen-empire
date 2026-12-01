import { exitTestMode } from "@/app/test-mode/actions";
import { getTestModeState } from "@/lib/data";

/**
 * פס צהוב קבוע כל עוד העוגייה דולקת. ביום מירוץ אמיתי שרץ, והמשתמש
 * חבר בו, המצב מושעה: המסכים מראים את המירוץ האמיתי והפס אומר זאת.
 */
export async function TestModeBanner() {
  const mode = await getTestModeState();
  if (mode === "off") return null;

  const suspended = mode === "suspended";

  return (
    <div className="sticky top-0 z-50 bg-yellow px-4 py-2.5 text-ink shadow-card">
      <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-1 text-center sm:flex-row sm:justify-between sm:text-start">
        <p className="text-sm font-extrabold">
          {suspended
            ? "המירוץ האמיתי רץ עכשיו, אז מצב הבדיקה מושעה והמסכים מציגים אותו."
            : "מצב בדיקה — זה לא המירוץ האמיתי, והוא לא נכתב להיכל התהילה."}
        </p>
        <form action={exitTestMode}>
          <button
            type="submit"
            className="min-h-11 cursor-pointer rounded-full bg-ink px-4 text-sm font-extrabold text-yellow"
          >
            יציאה ממצב בדיקה
          </button>
        </form>
      </div>
    </div>
  );
}
