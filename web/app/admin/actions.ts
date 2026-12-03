"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getUser } from "@/lib/data";
import { pushChatNotifications } from "@/lib/push-server";
import { createClient } from "@/lib/supabase/server";
import type { FinishResult, Race, RaceStatus } from "@/lib/supabase/types";

export type AdminFormState = { error?: string };

/**
 * כל הפעולות כאן נשענות על הרשאה בצד השרת:
 * או פונקציית RPC שבודקת is_race_admin, או RLS על הטבלה עצמה.
 * שום בדיקה כאן היא לא ההגנה — היא רק כדי להחזיר שגיאה יפה בעברית.
 */

export async function createRaceAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const year = Number(formData.get("year"));
  const name = String(formData.get("name") ?? "").trim();
  const startsAt = String(formData.get("starts_at") ?? "");
  const lat = formData.get("start_lat");
  const lng = formData.get("start_lng");

  if (!Number.isInteger(year)) return { error: "שנה לא תקינה" };
  if (!name) return { error: "צריך שם למירוץ" };
  if (!startsAt) return { error: "צריך תאריך ושעת זינוק" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_race", {
    p_year: year,
    p_name: name,
    p_starts_at: new Date(startsAt).toISOString(),
    p_start_lat: lat ? Number(lat) : null,
    p_start_lng: lng ? Number(lng) : null,
  });

  if (error) return { error: error.message };

  redirect(`/admin/${(data as Race).id}`);
}

/**
 * מירוץ בדיקה. השנה נקבעת בשרת (9000+) והסטטוס נפתח כטיוטה,
 * כמו מירוץ אמיתי — כדי שהחזרה תעבור את אותם כפתורים.
 */
export async function createTestRaceAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const name = String(formData.get("name") ?? "").trim() || "מירוץ בדיקה";
  const startsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_race", {
    p_year: 9000,
    p_name: name,
    p_starts_at: startsAt,
    p_start_lat: null,
    p_start_lng: null,
    p_is_test: true,
  });

  if (error) {
    const missing =
      error.message.includes("schema cache") ||
      error.message.includes("Could not find the function") ||
      error.message.includes("PGRST202");
    return {
      error: missing
        ? "מירוץ בדיקה עדיין לא הופעל בבסיס הנתונים. צריך להחיל את מיגרציה 0031."
        : error.message,
    };
  }

  redirect(`/admin/${(data as Race).id}`);
}

export async function setRaceStatusAction(raceId: string, status: RaceStatus) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_race_status", {
    p_race_id: raceId,
    p_status: status,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/**
 * מד המרחק — דלוק/כבוי לכל המירוץ (0016).
 *
 * ⚠️ עובר ב-RPC ולא ב-UPDATE ישיר, כמו כל שינוי מצב משחק (CLAUDE.md
 * §5): כשהמתג כבוי `get_team_state` מפסיקה להחזיר את קואורדינטות
 * התחנה, ולכן מי שיכול לשנות אותו יכול לחשוף אותן.
 */
export async function setShowDistanceAction(raceId: string, value: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_race_show_distance", {
    p_race_id: raceId,
    p_value: value,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/** מינוי מנהל תורן נוסף למירוץ (docs/01-requirements.md §2) */
export async function addRaceAdminAction(raceId: string, userId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_race_admin", {
    p_race_id: raceId,
    p_user_id: userId,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

export async function decideJoinRequestAction(
  requestId: string,
  approve: boolean,
) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_join_request", {
    p_request_id: requestId,
    p_approve: approve,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

// ── קבוצות ───────────────────────────────────────────────────

export async function saveTeamAction(
  raceId: string,
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const color = String(formData.get("color") ?? "").trim();
  const animal = String(formData.get("animal") ?? "").trim();
  const joinCode = String(formData.get("join_code") ?? "").trim();

  if (!name) return { error: "צריך שם לקבוצה" };
  if (!/^\d{1,2}$/.test(joinCode))
    return { error: "קוד קבוצה הוא ספרה או שתיים" };
  // הבורר ב-TeamEditor שולח hidden input, ולכן זו לא הגבלה על המשתמש
  // אלא על מה שנשמר: הצבע מגיע משדה טקסט חופשי שכל מנהל תורן יכול
  // לכתוב אליו ישירות, והוא נצרך אחר כך במפה החיה
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return { error: "צבע הקבוצה לא תקין" };

  const supabase = await createClient();
  const values = {
    race_id: raceId,
    name,
    color,
    animal: animal || null,
    join_code: joinCode,
  };

  const { error } = id
    ? await supabase.from("teams").update(values).eq("id", id)
    : await supabase.from("teams").insert(values);

  if (error) {
    return {
      error:
        error.code === "23505"
          ? "קוד הקבוצה כבר תפוס במירוץ הזה"
          : error.message,
    };
  }

  refresh();
  return {};
}

export async function deleteTeamAction(teamId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("teams").delete().eq("id", teamId);
  if (error) return { error: error.message };
  refresh();
  return {};
}

/**
 * משתתף ידני — ילד קטן או מי שבלי טלפון (docs/01 §3.4).
 * `user_id` נשאר null, וזה מה שמבדיל אותו מחבר רשום: הוא נספר בהרכב
 * הקבוצה, אבל אין לו מסך, אין לו צ'אט ואי אפשר לאזכר אותו.
 */
export async function addManualMemberAction(
  teamId: string,
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const displayName = String(formData.get("display_name") ?? "").trim();
  const birthYearRaw = String(formData.get("birth_year") ?? "").trim();

  if (!displayName) return { error: "צריך שם למשתתף" };

  const birthYear = birthYearRaw ? Number(birthYearRaw) : null;
  if (
    birthYear !== null &&
    (!Number.isInteger(birthYear) ||
      birthYear < 1900 ||
      birthYear > new Date().getFullYear())
  ) {
    return { error: "שנת לידה לא תקינה" };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("team_members").insert({
    team_id: teamId,
    user_id: null,
    display_name: displayName,
    birth_year: birthYear,
  });

  if (error) return { error: error.message };
  refresh();
  return {};
}

/**
 * הוצאה מההרכב — משתתף ידני או רשום. RPC ולא מחיקה ישירה, כי למשתתף
 * רשום צריך למחוק גם את בקשת ההצטרפות המאושרת שלו, אחרת `join_race`
 * לא תיתן לו לבקש מחדש (0009, 0027).
 */
export async function removeMemberAction(memberId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_remove_member", {
    p_member_id: memberId,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

// ── תחנות ────────────────────────────────────────────────────

export async function saveStationAction(
  raceId: string,
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const clue = String(formData.get("clue") ?? "").trim();
  const taskText = String(formData.get("task_text") ?? "").trim();
  const taskMedia = String(formData.get("task_media") ?? "").trim();
  const backstory = String(formData.get("backstory") ?? "").trim();
  const lat = Number(formData.get("lat"));
  const lng = Number(formData.get("lng"));
  const radius = Number(formData.get("radius_m"));
  const completionType = String(
    formData.get("completion_type") ?? "admin_approve",
  );
  const secretCode = String(formData.get("secret_code") ?? "").trim();

  if (!name) return { error: "צריך שם לתחנה" };
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { error: "צריך לבחור מיקום על המפה" };
  }
  if (!Number.isFinite(radius) || radius < 10) {
    return { error: "רדיוס הנעילה חייב להיות לפחות 10 מטר" };
  }
  if (completionType === "secret_code" && !secretCode) {
    return { error: "תחנה עם קוד סודי חייבת קוד" };
  }

  const supabase = await createClient();
  const values = {
    race_id: raceId,
    name,
    backstory: backstory || null,
    clue: clue || null,
    // jsonb {text, media} לפי docs/03 — null רק אם אין לא טקסט ולא מדיה
    task_content:
      taskText || taskMedia
        ? { text: taskText, media: taskMedia || null }
        : null,
    lat,
    lng,
    radius_m: Math.round(radius),
    completion_type: completionType,
    secret_code: completionType === "secret_code" ? secretCode : null,
  };

  const { error } = id
    ? await supabase.from("stations").update(values).eq("id", id)
    : await supabase.from("stations").insert(values);

  if (error) return { error: error.message };

  refresh();
  return {};
}

export async function deleteStationAction(stationId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("stations")
    .delete()
    .eq("id", stationId);
  if (error) return { error: error.message };
  refresh();
  return {};
}

/** סדר תחנות: זהה לכולם או אקראי לכל קבוצה (docs/01 §4) */
export async function assignStationOrderAction(
  raceId: string,
  mode: "same" | "random",
) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_station_order", {
    p_race_id: raceId,
    p_mode: mode,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

export async function setTeamStationOrderAction(
  teamId: string,
  stationIds: string[],
) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_team_station_order", {
    p_team_id: teamId,
    p_station_ids: stationIds,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

// ── ניהול חי ─────────────────────────────────────────────────

export async function adminOpenStationAction(
  teamId: string,
  stationId: string,
) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_open_station", {
    p_team_id: teamId,
    p_station_id: stationId,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

export async function adminDecideStationAction(
  teamId: string,
  stationId: string,
  approve: boolean,
  reason?: string,
) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_station", {
    p_team_id: teamId,
    p_station_id: stationId,
    p_approve: approve,
    p_reason: reason?.trim() ? reason.trim() : null,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/** סגירת התחנה הנוכחית בלי תנאי השלמה (0035). */
export async function adminSkipStationAction(teamId: string, stationId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_skip_station", {
    p_team_id: teamId,
    p_station_id: stationId,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/**
 * הודעת רוחב (docs/04 §4). `teamId = null` = כל הקבוצות במירוץ.
 * ההודעה נכנסת לצ'אט של כל קבוצת יעד ומייצרת התראה לחברים —
 * הכל בתוך ה-RPC, כי הוא היחיד שרשאי לכתוב `notifications`.
 */
export async function broadcastAction(
  raceId: string,
  body: string,
  teamId: string | null,
): Promise<{ error?: string; teams?: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_broadcast", {
    p_race_id: raceId,
    p_body: body,
    p_team_id: teamId,
  });
  if (error) return { error: error.message };
  // Push לחברי הקבוצות (CLAUDE.md §23) — אחרי התגובה, כדי שהמנהל לא
  // יחכה לשירותי ה-Push. ה-RPC כבר אימת שהוא מנהל; השליחה מחפשת רק
  // התראות מהודעות שהוא עצמו שלח
  const user = await getUser();
  if (user) after(() => pushChatNotifications(user.id).catch((e) => console.error("push broadcast", e)));
  refresh();
  return { teams: data as number };
}

/**
 * הכרזת הזוכים — **בלי לסגור את המירוץ** (docs/02 §3.11).
 *
 * זו הפעולה שהמנהל עושה כשהקבוצה הראשונה חוזרת לבית סבא. כל מי
 * שעוד בשטח ממשיך לרוץ בדיוק כמו קודם, ואפילו לא יודע שההכרעה
 * נפלה — `get_race_results` ו-`get_team_state` מסננים לפי מי ששואל.
 */
export async function declareWinnerAction(
  raceId: string,
): Promise<{ error?: string; winner?: FinishResult["winner"] }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("declare_winner", {
    p_race_id: raceId,
  });
  if (error) return { error: error.message };
  refresh();
  return { winner: (data as FinishResult).winner };
}

/**
 * סגירת המירוץ — **נועלת את המשחק לכל מי שעוד בשטח**: גם
 * `arrive_at_station` וגם `complete_station` דורשים `status = 'live'`.
 * לכן זה כפתור נפרד מההכרזה, ולוחצים עליו רק כשכולם חזרו.
 * מי שלא הכריז קודם — הפונקציה מכריזה בשבילו.
 */
export async function finishRaceAction(
  raceId: string,
): Promise<{ error?: string; winner?: FinishResult["winner"] }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finish_race", {
    p_race_id: raceId,
  });
  if (error) return { error: error.message };
  refresh();
  return { winner: (data as FinishResult).winner };
}

export async function archiveRaceAction(raceId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("archive_race", { p_race_id: raceId });
  if (error) return { error: error.message };
  refresh();
  return {};
}

// ── כלים של מנהל-על (0019) ───────────────────────────────────

/**
 * שינוי סטטוס בכל כיוון — **כולל הוצאה מארכיון**.
 *
 * ⚠️ לא כפילות של `setRaceStatusAction`: זו עוברת ב-`set_race_status`
 * (0002) שמסרבת לארכב ומסתמכת על `is_race_admin`, כלומר היא לא יכולה
 * לגעת במירוץ מארכב בכלל. ה-RPC כאן הוא `is_owner()` בלבד, וזו הדרך
 * היחידה לתקן ארכוב בטעות (docs/02 §3.14).
 */
export async function ownerSetRaceStatusAction(
  raceId: string,
  status: RaceStatus,
) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("owner_set_race_status", {
    p_race_id: raceId,
    p_status: status,
  });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/**
 * מחיקת מירוץ — למירוץ שנוצר בטעות או לבדיקה.
 *
 * כל מה שתלוי בו נמחק ב-cascade, ושורת היכל התהילה של אותה שנה
 * דווקא **שורדת** (`on delete set null`) — ראו 0019. אחרי המחיקה
 * אין לאן לחזור במסך הזה, ולכן ניווט לרשימת המירוצים.
 */
export async function ownerDeleteRaceAction(raceId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("owner_delete_race", {
    p_race_id: raceId,
  });
  if (error) return { error: error.message };
  redirect("/admin");
}
