"use client";

import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { CandyLeaderboardRow } from "@/lib/supabase/types";

/**
 * לוח השיאים של משחק הסוכריות — צד הדפדפן (0037).
 *
 * ⚠️ המשחק עלה לפני שהמיגרציה הוחלה, ולכן כל קריאה כאן מחזירה מצב
 * ולא זורקת: טבלה/פונקציה חסרה = `"soon"` והמשחק ממשיך כרגיל.
 */

export type LeaderboardState =
  | { status: "ok"; rows: CandyLeaderboardRow[] }
  | { status: "soon" }
  | { status: "error" };

export type SaveResult = "saved" | "soon" | "too-fast" | "error";

export type PendingScore = {
  score: number;
  caught: number;
  duration_ms: number;
  /** Date.now() בסוף המשחק — תוצאה ישנה מדי לא נשמרת אחרי התחברות */
  at: number;
};

const PENDING_KEY = "ce-candy-pending";
const PENDING_TTL_MS = 15 * 60 * 1000;

// PGRST202 = פונקציה לא קיימת, PGRST205/42P01 = טבלה לא קיימת
function isMissing(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    error.code === "42883" ||
    /does not exist|could not find/i.test(error.message ?? "")
  );
}

/** התקרה של `get_candy_leaderboard` ב-0037 — מעבר לה השרת חותך בעצמו. */
export const CANDY_BOARD_MAX = 50;

export async function fetchCandyLeaderboard(limit = CANDY_BOARD_MAX): Promise<LeaderboardState> {
  if (!isSupabaseConfigured) return { status: "soon" };
  try {
    const { data, error } = await createClient().rpc("get_candy_leaderboard", {
      p_limit: limit,
    });
    if (error) {
      if (!isMissing(error)) console.error("candy leaderboard", error);
      return isMissing(error) ? { status: "soon" } : { status: "error" };
    }
    return { status: "ok", rows: (data ?? []) as CandyLeaderboardRow[] };
  } catch (e) {
    console.error("candy leaderboard", e);
    return { status: "error" };
  }
}

/**
 * שמירת תוצאה של המשתמש המחובר. `user_id` נלקח מהסשן (ברירת מחדל
 * `auth.uid()` ב-DB) והשם מהפרופיל בטריגר — לא שולחים אותם.
 */
export async function saveCandyScore(s: Omit<PendingScore, "at">): Promise<SaveResult> {
  if (!isSupabaseConfigured) return "soon";
  try {
    const { error } = await createClient().from("candy_scores").insert({
      score: s.score,
      caught: s.caught,
      duration_ms: s.duration_ms,
    });
    if (!error) return "saved";
    if (isMissing(error)) return "soon";
    if (/too many submissions|overlapping game/.test(error.message ?? "")) return "too-fast";
    console.error("candy save", error);
    return "error";
  } catch (e) {
    console.error("candy save", e);
    return "error";
  }
}

// ── תוצאה של אורח שממתינה להתחברות ──────────────────────────────
// אורח משחק בחופשיות; אם הוא מתחבר מיד אחרי המשחק, התוצאה האחרונה
// נשמרת בשבילו. sessionStorage — שורדת את ההפניה ל-Google באותה לשונית.

export function stashPendingScore(p: PendingScore) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    // מצב פרטי / אחסון חסום — פשוט לא נשמור
  }
}

export function takePendingScore(): PendingScore | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingScore;
    if (typeof p.score !== "number" || Date.now() - p.at > PENDING_TTL_MS) return null;
    return p;
  } catch {
    return null;
  }
}

// ── שיא אישי מקומי (רק להחלטה אם סבא שמח בסוף המשחק) ────────────────
// לא לוח השיאים ולא חשבון: localStorage של המכשיר, גם לאורחים.

const LOCAL_BEST_KEY = "ce-candy-best";

/** שומר את `score` אם הוא שיא, ומחזיר את השיא **הקודם** (0 אם אין / אחסון חסום) */
export function recordLocalBest(score: number): number {
  try {
    const prev = Math.max(0, Number(localStorage.getItem(LOCAL_BEST_KEY)) || 0);
    if (score > prev) localStorage.setItem(LOCAL_BEST_KEY, String(score));
    return prev;
  } catch {
    return 0;
  }
}

// ── סך הנקודות (פותח כובעים) ─────────────────────────────────────

const TOTAL_PAGE = 1000;
const TOTAL_MAX_PAGES = 20;

/**
 * סך כל הנקודות של המשתמש בלוח. ה-select פתוח לכולם (0037), ולכן מסננים
 * לפי `user_id` שלו. PostgREST מחזיר עד 1000 שורות — מדפדפים.
 * `null` = אין לוח (מיגרציה חסרה / שגיאה) — אז נשענים על המכשיר בלבד.
 */
export async function fetchMyTotalPoints(userId: string): Promise<number | null> {
  if (!isSupabaseConfigured) return null;
  try {
    let total = 0;
    for (let page = 0; page < TOTAL_MAX_PAGES; page++) {
      const from = page * TOTAL_PAGE;
      const { data, error } = await createClient()
        .from("candy_scores")
        .select("score")
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .range(from, from + TOTAL_PAGE - 1);
      if (error) {
        if (!isMissing(error)) console.error("candy total", error);
        return null;
      }
      const rows = (data ?? []) as { score: number }[];
      for (const r of rows) total += Math.max(0, Number(r.score) || 0);
      if (rows.length < TOTAL_PAGE) break;
    }
    return total;
  } catch (e) {
    console.error("candy total", e);
    return null;
  }
}
