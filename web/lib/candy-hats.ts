"use client";

import { isHatUnlocked, normalizeHatId, type HatId } from "@/lib/candy-config";

/**
 * הכובעים — מה שנשמר במכשיר (localStorage). הספים עצמם ב-candy-config.ts.
 *
 * `ce-candy-total` — סך הנקודות שנצברו **במכשיר** (גם כאורח). למחובר
 * הסך הוא המקסימום בין זה לבין הסכום בלוח (`fetchMyTotalPoints`): לא
 * מחברים את שניהם, כי משחק שנשמר בלוח נספר כבר גם כאן.
 * `ce-candy-hat` — הכובע שנבחר.
 */

const TOTAL_KEY = "ce-candy-total";
const HAT_KEY = "ce-candy-hat";

export function readLocalTotal(): number {
  try {
    return Math.max(0, Math.floor(Number(localStorage.getItem(TOTAL_KEY)) || 0));
  } catch {
    return 0;
  }
}

export function writeLocalTotal(total: number) {
  try {
    localStorage.setItem(TOTAL_KEY, String(Math.max(0, Math.floor(total))));
  } catch {
    // אחסון חסום — הכובעים פשוט לא יישמרו בין ביקורים
  }
}

/** הכובע שנבחר — רק אם הוא עדיין פתוח (אחרת הכיפה) */
export function readSelectedHat(total: number): HatId {
  try {
    // `straw` (כובע הקש שהוחלף) חוזר כסומבררו
    const id = normalizeHatId(localStorage.getItem(HAT_KEY));
    if (id && isHatUnlocked(id, total)) return id;
  } catch {
    // ממשיכים לברירת המחדל
  }
  return "kippah";
}

export function writeSelectedHat(id: HatId) {
  try {
    localStorage.setItem(HAT_KEY, id);
  } catch {
    // לא נורא
  }
}
