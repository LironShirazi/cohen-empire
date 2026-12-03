import type { GameState } from "@/lib/supabase/types";

/**
 * רמז, משימה ומיקום לא יוצאים לדפדפן לפני שהמירוץ live.
 *
 * `get_team_state` (0033) כבר מחזיר `not_started` בלי תחנה. הפונקציה
 * הזו היא קו שני: אם המיגרציה עוד לא הורצה, התשובה הישנה עדיין כוללת
 * את רמז תחנה 1, ואסור להעביר אותה לרכיב לקוח.
 */
export function concealStationUntilLive(state: GameState): GameState {
  if (state.race.status === "live") return state;
  if (state.race.status === "draft" || state.race.status === "open") {
    return {
      ...state,
      state: "not_started",
      station: null,
      proof_url: null,
    };
  }
  return { ...state, station: null, proof_url: null };
}
