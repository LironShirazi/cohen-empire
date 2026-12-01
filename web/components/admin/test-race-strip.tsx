/**
 * תווית על מסכי הניהול של מירוץ בדיקה. לא תלויה בעוגייה: המנהל
 * יוצר את המירוץ ורואה אותו גם לפני שהצטרף אליו כמשתתף.
 */
export function TestRaceStrip() {
  return (
    <div className="bg-yellow px-4 py-2.5 text-center text-sm font-extrabold text-ink">
      מירוץ בדיקה — לא מופיע בדף הבית, לא נכנס להיכל התהילה, והגעה לתחנה לא בודקת מיקום.
    </div>
  );
}
