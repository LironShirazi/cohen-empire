"use client";

import { RankBadge } from "@/components/ui/icon";
import type { LeaderboardState } from "@/lib/candy-scores";

/**
 * לוח השיאים בתוך המשחק — התוצאה הטובה של כל שחקן (0037).
 * הרשימה המלאה — גם במסך הפתיחה וגם בסוף סיבוב (עד התקרה של השרת).
 * בלי המיגרציה (או בלי Supabase) מוצג "בקרוב" ולא שגיאה.
 */
export function CandyLeaderboard({
  state,
  myId,
}: {
  state: LeaderboardState | null;
  myId: string | null;
}) {
  return (
    <section className="mt-5 text-start">
      <h2 className="mb-2 text-center font-display text-lg text-gold-lite">לוח השיאים</h2>
      {state === null ? (
        <p className="text-center text-sm text-on-navy-muted">טוענים…</p>
      ) : state.status === "soon" ? (
        <p className="rounded-2xl bg-white/8 p-3 text-center text-sm text-on-navy-muted">
          לוח השיאים נפתח בקרוב. בינתיים — מתאמנים!
        </p>
      ) : state.status === "error" ? (
        <p className="rounded-2xl bg-white/8 p-3 text-center text-sm text-on-navy-muted">
          הלוח לא נטען כרגע. נסו שוב אחר כך.
        </p>
      ) : state.rows.length === 0 ? (
        <p className="rounded-2xl bg-white/8 p-3 text-center text-sm text-on-navy-muted">
          עוד אין שיאים — הראשון שתופס, נכנס ללוח!
        </p>
      ) : (
        <ol className="space-y-1.5">
          {state.rows.map((row, i) => (
            <li
              key={row.user_id}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 ${
                row.user_id === myId ? "bg-yellow/90 text-ink" : "bg-white/8 text-white"
              }`}
            >
              <RankBadge rank={i + 1} size={28} />
              <span className="min-w-0 flex-1 truncate font-bold">{row.player_name}</span>
              <span className="font-display text-lg tabular-nums" dir="ltr">
                {row.score}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
