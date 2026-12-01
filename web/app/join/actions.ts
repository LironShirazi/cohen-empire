"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setTestModeCookie } from "@/lib/test-mode";

export type JoinFormState = { error?: string };

/**
 * שלב א' — קוד המשחק. רק מוודאים שיש מירוץ פתוח עם הקוד הזה;
 * ההצטרפות עצמה נעשית ב-join_race בשרת.
 */
export async function verifyGameCode(
  _prev: JoinFormState,
  formData: FormData
): Promise<JoinFormState> {
  const gameCode = String(formData.get("game_code") ?? "").trim();
  if (!/^\d{6}$/.test(gameCode)) {
    return { error: "קוד המשחק הוא 6 ספרות" };
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "צריך להתחבר קודם" };

  // is_test נוסף ב-0031. לפני שהמיגרציה חלה העמודה לא קיימת, והשאילתה
  // נכשלת — נופלים לצורה הישנה כדי שקוד של מירוץ אמיתי ימשיך לעבוד.
  let race: { id: string; is_test?: boolean } | null = null;
  const withFlag = await supabase
    .from("races")
    .select("id, is_test")
    .eq("game_code", gameCode)
    .in("status", ["open", "live"])
    .maybeSingle();
  if (withFlag.error) {
    const plain = await supabase
      .from("races")
      .select("id")
      .eq("game_code", gameCode)
      .in("status", ["open", "live"])
      .maybeSingle();
    race = plain.data;
  } else {
    race = withFlag.data;
  }

  if (!race) return { error: "לא נמצא משחק פתוח עם הקוד הזה" };

  await setTestModeCookie(race.is_test === true);
  redirect(`/join/team?code=${gameCode}`);
}

/** שלב ב' — קוד הקבוצה. יוצר בקשת הצטרפות שממתינה לאישור המנהל. */
export async function joinTeam(
  _prev: JoinFormState,
  formData: FormData
): Promise<JoinFormState> {
  const gameCode = String(formData.get("game_code") ?? "").trim();
  const teamCode = String(formData.get("team_code") ?? "").trim();
  if (!teamCode) return { error: "צריך להזין קוד קבוצה" };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "צריך להתחבר קודם" };

  const { error } = await supabase.rpc("join_race", {
    p_game_code: gameCode,
    p_team_code: teamCode,
  });

  if (error) return { error: error.message };

  const { data: race } = await supabase
    .from("races")
    .select("is_test")
    .eq("game_code", gameCode)
    .maybeSingle();
  if (race) await setTestModeCookie(race.is_test === true);

  redirect("/waiting");
}

/**
 * ביטול בקשה ממתינה — למי שהזין קוד קבוצה שגוי. השרת מוחק רק בקשה
 * של הקורא ורק במצב `pending` (0027); בקשה שאושרה בינתיים מחזירה
 * שגיאה, והמסך יתרענן ל-/team.
 *
 * חוזרים ישר לקוד הקבוצה עם קוד המשחק שכבר הוזן — הטעות הייתה במספר
 * הקבוצה, לא במשחק.
 */
export async function cancelJoinRequest(
  requestId: string,
  gameCode: string
): Promise<JoinFormState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_join_request", {
    p_request_id: requestId,
  });
  if (error) return { error: error.message };

  redirect(`/join/team?code=${encodeURIComponent(gameCode)}`);
}
