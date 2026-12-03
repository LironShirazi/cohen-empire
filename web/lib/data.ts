import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { readTestModeCookie, type TestMode } from "@/lib/test-mode";
import type { Mentionable } from "@/lib/mentions";
import type {
  AppStats,
  DeviceAdoption,
  ChatMessage,
  GalleryAlbum,
  GalleryPhoto,
  HallOfFameRow,
  JoinRequest,
  LeaderboardRow,
  NotificationType,
  Profile,
  Quote,
  Race,
  RaceResultRow,
  Station,
  Team,
  MemberLocation,
  TeamLocation,
  TeamMember,
} from "@/lib/supabase/types";

/** מירוץ כפי שדף הבית רואה אותו — בלי קוד משחק (view ציבורי) */
export type PublicRace = Pick<
  Race,
  "id" | "year" | "name" | "starts_at" | "status"
> & { is_test?: boolean };

/**
 * המשתמש המחובר — פעם אחת לבקשה.
 *
 * `auth.getUser()` הוא סבב רשת לשרת ה-Auth של Supabase. כל פונקציה
 * כאן קראה לו בעצמה, ומסך כמו `/team` שילם שלושה-ארבעה סבבים ברצף
 * לפני שהתחיל לרנדר — זה היה רוב ההמתנה במעבר בין מסכים. `cache()`
 * של React מחזיק את התוצאה לאורך רינדור אחד בשרת בלבד, ולכן אין כאן
 * סיכון לדליפה בין משתמשים או בין בקשות.
 */
export const getUser = cache(async () => {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

export const getProfile = cache(async (): Promise<Profile | null> => {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  return data as Profile | null;
});

/**
 * המירוץ שדף הבית מציג: קודם אחד שכבר רץ או פתוח להצטרפות,
 * אחרת הקרוב ביותר שעוד לא היה.
 */
export async function getFeaturedRace(): Promise<PublicRace | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();

  const { data: liveOrOpen } = await supabase
    .from("public_races")
    .select("id, year, name, starts_at, status")
    .in("status", ["live", "open"])
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (liveOrOpen) return liveOrOpen as PublicRace;

  const { data: upcoming } = await supabase
    .from("public_races")
    .select("id, year, name, starts_at, status")
    .gt("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (upcoming) return upcoming as PublicRace;

  const { data: latest } = await supabase
    .from("public_races")
    .select("id, year, name, starts_at, status")
    .order("year", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (latest as PublicRace) ?? null;
}

/**
 * המירוץ שדף הבית מצייר. במצב בדיקה, אם יש מירוץ בדיקה פתוח או רץ,
 * הוא מחליף את הספירה — ורק אז. בלי מירוץ בדיקה נשאר המירוץ האמיתי,
 * והפס הצהוב הוא מה שאומר שהמצב דלוק.
 */
export async function getHomeRace(): Promise<PublicRace | null> {
  if ((await getTestModeState()) === "on") {
    const active = await getActiveRace();
    if (active?.is_test) {
      return {
        id: active.id,
        year: active.year,
        name: active.name,
        starts_at: active.starts_at,
        status: active.status,
        is_test: true,
      };
    }
  }
  return getFeaturedRace();
}

/** המירוץ הפעיל שאפשר להצטרף אליו או לשחק בו */
export async function getActiveRace(): Promise<Race | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("*")
    .in("status", ["live", "open"])
    .order("starts_at", { ascending: true });
  const rows = (data ?? []) as Race[];
  const wantTest = (await getTestModeState()) === "on";
  return rows.find((row) => (row.is_test === true) === wantTest) ?? null;
}

export type Membership = { team: Team; race: Race };

type TeamWithRace = Team & { race: Race };

/**
 * כל הקבוצות של המשתמש, עם המירוץ שלהן. `cache` כדי שמסך שקורא גם
 * לחברות וגם למצב הבדיקה לא ישלם על זה פעמיים באותה בקשה.
 */
const loadMyTeamRaces = cache(async (): Promise<TeamWithRace[]> => {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return [];

  // שתי שאילתות במקום סינון על משאב מקונן — צורת הסינון של PostgREST
  // על embed מקונן שברירית, וכאן מדובר בכמה שורות בודדות ממילא.
  const { data: memberships } = await supabase
    .from("team_members")
    .select("team_id")
    .eq("user_id", user.id);

  const teamIds = (memberships ?? []).map((row) => row.team_id as string);
  if (teamIds.length === 0) return [];

  // מאז 0015 יש שני קשרים בין teams ל-races: teams.race_id (המירוץ של
  // הקבוצה) ו-races.winner_team_id (האלופים). בלי `!teams_race_id_fkey`
  // PostgREST מחזיר PGRST201, ואף משתתף מאושר לא נמצא חבר בשום קבוצה.
  const { data, error } = await supabase
    .from("teams")
    .select("*, race:races!teams_race_id_fkey(*)")
    .in("id", teamIds);
  if (error) console.error("getMyMembership", error);

  return (data ?? []) as unknown as TeamWithRace[];
});

/**
 * עוגיית הבדיקה, אלא אם המשתמש חבר במירוץ אמיתי שכבר רץ — אז הבדיקה
 * מושעית כדי שיום המירוץ לא ייפתח על קבוצת החזרות.
 */
export const getTestModeState = cache(async (): Promise<TestMode> => {
  if (!(await readTestModeCookie())) return "off";
  const rows = await loadMyTeamRaces();
  const realLive = rows.some(
    (row) => row.race && row.race.is_test !== true && row.race.status === "live",
  );
  return realLive ? "suspended" : "on";
});

/** הקבוצה שאני חבר מאושר בה במירוץ הפעיל */
export async function getMyMembership(): Promise<Membership | null> {
  const rows = await loadMyTeamRaces();
  const wantTest = (await getTestModeState()) === "on";

  // מסורת של 20+ שנה — לאותו אדם יהיו קבוצות בכמה מירוצים. תמיד
  // מחזירים את זה שרלוונטי עכשיו: קודם מירוץ שרץ, אחר כך אחד שפתוח
  // להצטרפות, ורק אז האחרון שהסתיים. מירוץ בדיקה נכנס לכאן רק כשמצב
  // הבדיקה דלוק, כדי שחברות בשניהם לא תערבב ביניהם.
  const rank: Record<string, number> = { live: 0, open: 1, finished: 2 };
  const playable = rows
    .filter(
      (row) =>
        row.race &&
        (row.race.is_test === true) === wantTest &&
        row.race.status in rank,
    )
    .sort(
      (a, b) =>
        rank[a.race.status] - rank[b.race.status] || b.race.year - a.race.year,
    )[0];

  if (!playable) return null;

  const { race, ...team } = playable;
  return { team: team as Team, race };
}

export async function getMyJoinRequest(): Promise<
  (JoinRequest & { team: Team; race: Race }) | null
> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("join_requests")
    .select("*, team:teams(*), race:races(*)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  const wantTest = (await getTestModeState()) === "on";
  const rows = (data ?? []) as (JoinRequest & { team: Team; race: Race })[];
  return rows.find((row) => (row.race?.is_test === true) === wantTest) ?? null;
}

/**
 * האם המשתמש הנוכחי הוא מנהל-על.
 *
 * ⚠️ **תשובה למסך בלבד.** האכיפה היא `public.is_owner()` בשרת (0002),
 * ומאז 0018 היא גם מה שהופך מנהל-על למנהל תורן של כל מירוץ. כאן זה
 * רק כדי לצייר את המסך הנכון — מי שיעקוף ייתקל ב-RLS.
 */
const amOwner = cache(async (): Promise<boolean> => {
  if (!isSupabaseConfigured) return false;
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return false;
  const { data } = await supabase
    .from("profiles")
    .select("is_owner")
    .eq("id", user.id)
    .maybeSingle();
  return (data as { is_owner: boolean } | null)?.is_owner === true;
});

/**
 * המירוצים שאני מנהל: מה שמוניתי אליו כתורן — **ולמנהל-על, הכל**.
 *
 * מאז 0018 מנהל-על הוא מנהל תורן של כל מירוץ בשרת (`is_race_admin`),
 * ולכן רשימה שמסתמכת על `race_admins` בלבד הייתה מסתירה ממנו מירוצים
 * שהוא בפועל רשאי לנהל — ומראה לו "אתם לא מנהלים של אף מירוץ".
 */
export async function getMyAdminRaces(): Promise<Race[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return [];

  if (await amOwner()) {
    const { data } = await supabase
      .from("races")
      .select("*")
      .order("year", { ascending: false });
    return (data ?? []) as Race[];
  }

  const { data } = await supabase
    .from("race_admins")
    .select("race:races(*)")
    .eq("user_id", user.id);

  return ((data ?? []) as unknown as { race: Race }[])
    .map((row) => row.race)
    .filter(Boolean)
    .sort((a, b) => b.year - a.year);
}

/** המנהלים התורנים של המירוץ + כל הפרופילים, לבורר המינוי */
export async function getRaceAdminProfiles(raceId: string): Promise<Profile[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("race_admins")
    .select("profile:profiles(*)")
    .eq("race_id", raceId);

  return ((data ?? []) as unknown as { profile: Profile }[])
    .map((row) => row.profile)
    .filter(Boolean);
}

export async function getAllProfiles(): Promise<Profile[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .order("full_name");
  return (data ?? []) as Profile[];
}

/**
 * האם מותר לי לנהל את המירוץ הזה — השער של כל מסכי `/admin/[raceId]`.
 *
 * שני מקורות, כמו ב-`public.is_race_admin` (0018): מינוי כמנהל תורן,
 * או היותי מנהל-על. השאילתות רצות במקביל כי רובן חוזרות ריקות.
 */
export async function isRaceAdmin(raceId: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return false;

  const [duty, owner] = await Promise.all([
    supabase
      .from("race_admins")
      .select("race_id")
      .eq("race_id", raceId)
      .eq("user_id", user.id)
      .maybeSingle(),
    amOwner(),
  ]);
  return Boolean(duty.data) || owner;
}

export type TeamWithMembers = Team & { members: TeamMember[] };

export async function getRaceTeams(raceId: string): Promise<TeamWithMembers[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("teams")
    .select("*, members:team_members(*)")
    .eq("race_id", raceId)
    .order("join_code");
  return (data ?? []) as TeamWithMembers[];
}

export async function getLeaderboard(raceId: string): Promise<LeaderboardRow[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_leaderboard", { p_race_id: raceId });
  return (data ?? []) as LeaderboardRow[];
}

/**
 * התוצאות המלאות של מירוץ שהסתיים — מזינות את מסך הזוכים (0015).
 *
 * ⚠️ **לא תחליף ל-`getLeaderboard`.** ה-RPC מסרב לרוץ על מירוץ
 * שאינו `finished`/`archived` וזורק שגיאה, כי ספירת המשימות והזמנים
 * הם בדיוק מה ש-docs/02 §3.3 מסתיר כל עוד המירוץ רץ. אם המסך הזה
 * ייקרא בטעות על מירוץ חי — תחזור רשימה ריקה, לא נתונים חלקיים.
 */
export async function getRaceResults(
  raceId: string
): Promise<RaceResultRow[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_race_results", {
    p_race_id: raceId,
  });
  if (error) {
    console.error("get_race_results", error.message);
    return [];
  }
  return (data ?? []) as RaceResultRow[];
}

/**
 * האם הקבוצה סיימה את כל התחנות שלה.
 *
 * זה התנאי שקובע מי רשאי לראות תוצאות בזמן שהמירוץ עוד רץ
 * (docs/02 §3.11). כאן זה רק כדי לצייר את המסך הנכון — האכיפה עצמה
 * היא בשרת, בתוך `get_race_results` ו-`get_team_state`.
 */
export async function hasFinishedRoute(teamId: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const supabase = await createClient();
  const { data } = await supabase.rpc("has_finished_route", {
    p_team_id: teamId,
  });
  return data === true;
}

/**
 * המירוץ שמסך הזוכים חוגג: קודם כל **שלי**, אם מותר לי לראות אותו.
 *
 * ⚠️ "מותר לי" הוא לא רק "יש אלופים": כל עוד המירוץ רץ, רק קבוצה
 * שסיימה את המסלול שלה מגיעה לכאן (docs/02 §3.11). קבוצה שעוד בשטח
 * תיפול לענף הבא ותראה את המירוץ הקודם — לא את זה שהיא באמצעו.
 *
 * אחרת: האחרון שהסתיים אי-פעם, כדי שהקישור לא יוביל לשום מקום אחרי
 * הארכוב. `archived` נכלל בכוונה — הארכוב נועל עריכה, לא זיכרון.
 */
export async function getWinnersRace(): Promise<Race | null> {
  if (!isSupabaseConfigured) return null;

  const membership = await getMyMembership();
  if (membership) {
    const { race, team } = membership;
    if (race.status === "finished") return race;
    if (race.winner_declared_at && (await hasFinishedRoute(team.id))) {
      return race;
    }
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("*")
    .in("status", ["finished", "archived"])
    .order("year", { ascending: false })
    .limit(20);
  const wantTest = (await getTestModeState()) === "on";
  const rows = (data ?? []) as Race[];
  // שנת בדיקה היא 9000+, ואם ניקח פשוט את השנה הגבוהה היא תסתיר
  // מירוץ אמיתי שכבר נגמר.
  return rows.find((row) => (row.is_test === true) === wantTest) ?? null;
}

export async function getRace(raceId: string): Promise<Race | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("races")
    .select("*")
    .eq("id", raceId)
    .maybeSingle();
  return data as Race | null;
}

export async function getRaceStations(raceId: string): Promise<Station[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("stations")
    .select("*")
    .eq("race_id", raceId)
    .order("created_at");
  return (data ?? []) as Station[];
}

export type TeamOrder = {
  team: Team;
  stations: { id: string; name: string; position: number }[];
};

/** סדר התחנות של כל קבוצה — לתצוגה ולעריכה ידנית במסך הניהול */
export async function getTeamStationOrders(raceId: string): Promise<TeamOrder[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const teams = await getRaceTeams(raceId);
  if (teams.length === 0) return [];

  const { data } = await supabase
    .from("team_stations")
    .select("team_id, position, station:stations(id, name)")
    .in(
      "team_id",
      teams.map((team) => team.id)
    )
    .order("position");

  const rows = (data ?? []) as unknown as {
    team_id: string;
    position: number;
    station: { id: string; name: string };
  }[];

  return teams.map((team) => ({
    team,
    stations: rows
      .filter((row) => row.team_id === team.id)
      .map((row) => ({
        id: row.station.id,
        name: row.station.name,
        position: row.position,
      })),
  }));
}

export type PendingRequest = JoinRequest & {
  team: Pick<Team, "id" | "name" | "color" | "animal">;
  profile: Pick<Profile, "id" | "full_name" | "avatar_url"> | null;
};

export async function getPendingRequests(
  raceId: string
): Promise<PendingRequest[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  // ל-join_requests יש שני מפתחות זרים ל-profiles (user_id ו-decided_by).
  // בלי `!join_requests_user_id_fkey` PostgREST לא יודע איזה מהם לצרף,
  // מחזיר שגיאה (PGRST201) — והתור נראה ריק לכל מנהל.
  const { data, error } = await supabase
    .from("join_requests")
    .select(
      "*, team:teams(id, name, color, animal), profile:profiles!join_requests_user_id_fkey(id, full_name, avatar_url)"
    )
    .eq("race_id", raceId)
    .eq("status", "pending")
    .order("created_at");
  if (error) console.error("getPendingRequests", error);
  return (data ?? []) as unknown as PendingRequest[];
}

/** תור אישורי המשימות של המנהל — קבוצות שסימנו "סיימנו" וממתינות */
export type ApprovalRow = {
  team_id: string;
  station_id: string;
  approval_requested_at: string;
  proof_url: string | null;
  team: Pick<Team, "id" | "name" | "color" | "animal">;
  station: Pick<Station, "id" | "name">;
};

export async function getApprovalQueue(raceId: string): Promise<ApprovalRow[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const teams = await getRaceTeams(raceId);
  const teamIds = teams.map((team) => team.id);
  if (teamIds.length === 0) return [];

  const { data } = await supabase
    .from("team_progress")
    .select(
      "team_id, station_id, approval_requested_at, proof_url, team:teams(id, name, color, animal), station:stations(id, name)"
    )
    .in("team_id", teamIds)
    .is("completed_at", null)
    .not("approval_requested_at", "is", null)
    .order("approval_requested_at");

  return (data ?? []) as unknown as ApprovalRow[];
}

/** באיזו תחנה כל קבוצה נמצאת עכשיו — למנהל מותר לראות הכל */
export type TeamPosition = {
  team: TeamWithMembers;
  station: Pick<Station, "id" | "name"> | null;
  position: number | null;
  arrived: boolean;
  /** התמונה האחרונה שצורפה, מכל סוג השלמה — לא רק מתור האישורים */
  proofUrl: string | null;
};

export async function getTeamPositions(raceId: string): Promise<TeamPosition[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const teams = await getRaceTeams(raceId);
  if (teams.length === 0) return [];

  const { data: order } = await supabase
    .from("team_stations")
    .select("team_id, station_id, position, station:stations(id, name)")
    .in(
      "team_id",
      teams.map((team) => team.id)
    )
    .order("position");

  const { data: progress } = await supabase
    .from("team_progress")
    .select(
      "team_id, station_id, arrived_at, completed_at, approval_requested_at, proof_url"
    )
    .in(
      "team_id",
      teams.map((team) => team.id)
    );

  type OrderRow = {
    team_id: string;
    station_id: string;
    position: number;
    station: Pick<Station, "id" | "name">;
  };
  const orderRows = (order ?? []) as unknown as OrderRow[];
  const progressRows = (progress ?? []) as unknown as {
    team_id: string;
    station_id: string;
    arrived_at: string | null;
    completed_at: string | null;
    approval_requested_at: string | null;
    proof_url: string | null;
  }[];

  return teams.map((team) => {
    const mine = orderRows.filter((row) => row.team_id === team.id);
    const current = mine.find(
      (row) =>
        !progressRows.some(
          (p) =>
            p.team_id === team.id &&
            p.station_id === row.station_id &&
            p.completed_at
        )
    );
    const arrived = Boolean(
      current &&
        progressRows.find(
          (p) => p.team_id === team.id && p.station_id === current.station_id
        )?.arrived_at
    );

    return {
      team,
      station: current?.station ?? null,
      position: current?.position ?? null,
      arrived,
      proofUrl: latestProofUrl(
        progressRows.filter((row) => row.team_id === team.id)
      ),
    };
  });
}

/** התמונה האחרונה שצורפה — photo_upload נסגר מיד ולא נכנס לתור האישורים */
function latestProofUrl(
  rows: {
    proof_url: string | null;
    completed_at: string | null;
    approval_requested_at: string | null;
    arrived_at: string | null;
  }[]
): string | null {
  let bestUrl: string | null = null;
  let bestAt = "";
  for (const row of rows) {
    const url = row.proof_url?.trim();
    if (!url) continue;
    const at = row.completed_at ?? row.approval_requested_at ?? row.arrived_at ?? "";
    if (bestUrl === null || at >= bestAt) {
      bestUrl = url;
      bestAt = at;
    }
  }
  return bestUrl;
}

/**
 * הודעות הצ'אט של הקבוצה. ה-RLS (0005) הוא זה שמחליט מי רואה — אם
 * מישהו זר יקרא, הוא פשוט יקבל רשימה ריקה.
 * הטעינה מוגבלת ל-LATEST_MESSAGES האחרונות ומוחזרת בסדר כרונולוגי,
 * כי המסך נפתח בתחתית.
 */
const LATEST_MESSAGES = 200;

export async function getTeamMessages(teamId: string): Promise<ChatMessage[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("messages")
    .select(
      "*, sender:profiles(id, full_name, avatar_url)"
    )
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .limit(LATEST_MESSAGES);

  return ((data ?? []) as unknown as ChatMessage[]).reverse();
}

/**
 * מזהי מי שההודעות שלו מסומנות 📣 בצ'אט: המנהלים התורנים של המירוץ
 * **וגם מנהלי-העל**, שמאז 0018 רשאים לשלוח הודעת רוחב בכל מירוץ.
 * בלעדיהם הודעת רוחב של מנהל-על הייתה נראית כהודעה של משתתף מזדמן.
 */
export async function getRaceAdminIds(raceId: string): Promise<string[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();

  const [duty, owners] = await Promise.all([
    supabase.from("race_admins").select("user_id").eq("race_id", raceId),
    supabase.from("profiles").select("id").eq("is_owner", true),
  ]);

  const ids = new Set(
    ((duty.data ?? []) as { user_id: string }[]).map((row) => row.user_id)
  );
  for (const row of (owners.data ?? []) as { id: string }[]) ids.add(row.id);
  return [...ids];
}

/**
 * מי אפשר לאזכר בצ'אט של הקבוצה (docs/01 §5.1, docs/04 §3): חברי
 * הקבוצה **הרשומים** + המנהלים התורנים של המירוץ.
 *
 * משתתף ידני (`user_id is null`) לא מופיע — אין למי לשלוח התראה.
 * זו בדיוק אותה רשימה שהטריגר ב-0006 מוכן ליצור עבורה התראה, כך
 * שהבורר לא יכול להציע אזכור שיישלח לחלל.
 */
export async function getMentionables(
  teamId: string,
  raceId: string
): Promise<Mentionable[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();

  const [members, admins, owners] = await Promise.all([
    supabase
      .from("team_members")
      .select("user_id, profile:profiles(id, full_name, avatar_url)")
      .eq("team_id", teamId)
      .not("user_id", "is", null),
    supabase
      .from("race_admins")
      .select("user_id, profile:profiles(id, full_name, avatar_url)")
      .eq("race_id", raceId),
    // מנהל-על הוא מנהל תורן של כל מירוץ (0018), ולכן גם נמען אזכור
    // חוקי בכל צ'אט — הטריגר מוכן ליצור לו התראה
    supabase
      .from("profiles")
      .select("id, full_name, avatar_url")
      .eq("is_owner", true),
  ]);

  type Row = {
    profile: Pick<Profile, "id" | "full_name" | "avatar_url"> | null;
  };

  const byId = new Map<string, Mentionable>();

  function add(rows: Row[] | null, isAdmin: boolean) {
    for (const row of rows ?? []) {
      // בלי שם אין מה להכניס להודעה — הטוקן הוא השם עצמו
      if (!row.profile?.full_name) continue;
      const existing = byId.get(row.profile.id);
      if (existing) {
        // מנהל שהוא גם חבר בקבוצה — הכתר מנצח
        existing.is_admin ||= isAdmin;
        continue;
      }
      byId.set(row.profile.id, {
        id: row.profile.id,
        full_name: row.profile.full_name,
        avatar_url: row.profile.avatar_url,
        is_admin: isAdmin,
      });
    }
  }

  add(members.data as unknown as Row[] | null, false);
  add(admins.data as unknown as Row[] | null, true);
  // כאן השורה **היא** הפרופיל (בשתי הקודמות הוא embed), ולכן עטיפה
  add(
    ((owners.data ?? []) as unknown as Row["profile"][]).map((profile) => ({
      profile,
    })),
    true
  );

  return [...byId.values()].sort((a, b) => {
    if (a.is_admin !== b.is_admin) return a.is_admin ? 1 : -1;
    return a.full_name.localeCompare(b.full_name, "he");
  });
}

/**
 * המיקום האחרון של כל שחקן בכל קבוצה, לתצוגה במפה של המנהל
 * (docs/04 §4). ה-RLS (0008, 0032) מחזיר שורות רק למנהל התורן של
 * המירוץ — למשתתף תמיד תחזור רשימה ריקה, וזה מכוון.
 *
 * כל שורה היא שחקן (0032). אם המיגרציה עוד לא הוחלה — נופלים לשורה
 * אחת לקבוצה מ-`team_locations`, משויכת למי שדיווח אחרון.
 */
export type PlayerOnMap = {
  team: Pick<Team, "id" | "name" | "color" | "animal">;
  player: { id: string | null; name: string };
  location: Pick<MemberLocation, "lat" | "lng" | "accuracy_m" | "updated_at">;
};

export async function getPlayerLocations(
  raceId: string
): Promise<PlayerOnMap[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();

  const teams = await getRaceTeams(raceId);
  if (teams.length === 0) return [];
  const teamIds = teams.map((team) => team.id);
  const byTeam = new Map(teams.map((team) => [team.id, team]));

  type MemberRow = MemberLocation & {
    profile: { full_name: string | null } | null;
  };
  const members = await supabase
    .from("member_locations")
    .select("*, profile:profiles(full_name)")
    .in("team_id", teamIds);

  if (!members.error) {
    return ((members.data ?? []) as unknown as MemberRow[]).flatMap((row) => {
      const team = byTeam.get(row.team_id);
      if (!team) return [];
      return [
        {
          team,
          player: {
            id: row.user_id,
            name: row.profile?.full_name?.trim() || "שחקן/ית",
          },
          location: row,
        },
      ];
    });
  }

  console.error("member_locations:", members.error.message);

  const { data, error } = await supabase
    .from("team_locations")
    .select("*")
    .in("team_id", teamIds);
  if (error) console.error("team_locations:", error.message);
  const rows = (data ?? []) as TeamLocation[];

  const reporterIds = [
    ...new Set(rows.flatMap((row) => (row.reported_by ? [row.reported_by] : []))),
  ];
  const names = new Map<string, string>();
  if (reporterIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", reporterIds);
    for (const profile of (profiles ?? []) as Pick<Profile, "id" | "full_name">[]) {
      if (profile.full_name?.trim()) names.set(profile.id, profile.full_name.trim());
    }
  }

  return rows.flatMap((row) => {
    const team = byTeam.get(row.team_id);
    if (!team) return [];
    return [
      {
        team,
        player: {
          id: row.reported_by,
          name: (row.reported_by && names.get(row.reported_by)) || "שחקן/ית",
        },
        location: row,
      },
    ];
  });
}

/** התראה שטרם נקראה — מזינה את הבאדג' ואת הגלילה לפתיחת הצ'אט */
export type UnreadNotification = {
  id: string;
  type: NotificationType;
  team_id: string;
  message_id: string;
};

/**
 * ההתראות שלי שעדיין לא נקראו — אזכור (@) והודעת רוחב (📣). שתיהן
 * מצביעות על הודעה בצ'אט, ולכן שתיהן נקראות באותה פתיחה.
 *
 * בלי `teamId` — כל המירוצים והקבוצות, מה שהמנהל התורן צריך (הוא
 * מקבל אזכורים מכל צ'אטי המירוץ, docs/01 §5.1).
 */
export async function getUnreadNotifications(
  teamId?: string
): Promise<UnreadNotification[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();

  let query = supabase
    .from("notifications")
    .select("id, type, team_id, message_id")
    .is("read_at", null)
    .not("message_id", "is", null)
    .order("created_at");

  if (teamId) query = query.eq("team_id", teamId);

  const { data } = await query;
  return (data ?? []) as UnreadNotification[];
}

/** פריט מדיה + שם מי שהעלה, כפי שהמסך מציג אותו */
export type GalleryPhotoRow = GalleryPhoto & {
  uploader_name: string | null;
};

/** אלבום כפי שהוא נראה ברשימה: כמה מדיה יש בו ומה התמונה שעל הכריכה */
export type GalleryAlbumSummary = GalleryAlbum & {
  creator_name: string | null;
  count: number;
  cover_url: string | null;
};

/**
 * כל האלבומים, החדש-שעודכן למעלה (מיגרציה 0013).
 *
 * הכריכה והספירה מגיעות בשאילתה אחת עם האלבומים ומחושבות כאן. אם
 * הגלריה תגדל עד שזה יכאב, הנקודה לשנות בה היא view שמחזיר את
 * הספירה ואת הפריט האחרון בלבד — לא עוד round-trip מהמסך.
 */
export async function getAlbums(): Promise<GalleryAlbumSummary[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();

  const { data } = await supabase
    .from("gallery_albums")
    .select("*, creator:profiles(full_name), photos:gallery_photos(url, created_at)")
    .order("updated_at", { ascending: false });

  return ((data ?? []) as (GalleryAlbum & {
    creator: { full_name: string | null } | null;
    photos: { url: string; created_at: string }[];
  })[]).map(({ creator, photos, ...album }) => {
    const newest = [...photos].sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    )[0];
    return {
      ...album,
      creator_name: creator?.full_name ?? null,
      count: photos.length,
      cover_url: newest?.url ?? null,
    };
  });
}

export async function getAlbum(albumId: string): Promise<GalleryAlbum | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("gallery_albums")
    .select("*")
    .eq("id", albumId)
    .maybeSingle();
  return (data as GalleryAlbum | null) ?? null;
}

/** המדיה שבאלבום — החדש למעלה */
export async function getAlbumPhotos(
  albumId: string
): Promise<GalleryPhotoRow[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();

  const { data } = await supabase
    .from("gallery_photos")
    .select("*, uploader:profiles(full_name)")
    .eq("album_id", albumId)
    .order("created_at", { ascending: false });

  return ((data ?? []) as (GalleryPhoto & {
    uploader: { full_name: string | null } | null;
  })[]).map(({ uploader, ...photo }) => ({
    ...photo,
    uploader_name: uploader?.full_name ?? null,
  }));
}

// עבר ל-`lib/race-status.ts` (רכיבי לקוח לא יכולים לייבא מכאן),
// ומיוצא מחדש כדי שהקוראים בצד השרת לא ישתנו
export { raceStatusLabel } from "@/lib/race-status";

/**
 * משפט אקראי של סבא או סבתא, או `null` כשעוד לא הוזנו משפטים.
 *
 * ⚠️ **ההגרלה כאן ולא בקומפוננטה של הלקוח.** `Math.random()` ברינדור
 * לקוח מייצר hydration mismatch — השרת והדפדפן יגרילו משפטים שונים.
 * שני המסכים שמציגים ציטוט הם דינמיים ממילא (שניהם קוראים `getUser()`),
 * ולכן הגרלה בשרת נותנת משפט אחר בכל כניסה בלי שום עלות.
 *
 * ⚠️ **`null` הוא מצב תקין ולא שגיאה.** המשפטים נאספים מהמשפחה לאורך
 * זמן, והאפליקציה תרוץ שבועות עם טבלה ריקה. מי שקורא לפונקציה הזו
 * חייב פשוט לא לרנדר כלום — ראו `QuoteCard`.
 *
 * מושכים את כל השורות ובוחרים כאן, כי PostgREST לא יודע
 * `order by random()`. הטבלה היא עשרות משפטים קצרים לכל היותר; אם
 * אי-פעם תגדל, הנקודה לשנות בה היא RPC שמחזיר שורה אחת.
 */
export async function getRandomQuote(): Promise<Quote | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("quotes").select("*");

  const quotes = (data ?? []) as Quote[];
  if (quotes.length === 0) return null;
  return quotes[Math.floor(Math.random() * quotes.length)];
}

/** כל המשפטים, החדש למעלה — למסך הניהול של מנהל-על */
export async function getQuotes(): Promise<Quote[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotes")
    .select("*")
    .order("created_at", { ascending: false });
  return (data ?? []) as Quote[];
}

/**
 * היכל התהילה — כל השנים, החדשה למעלה (docs/04 §1).
 *
 * שני מקורות באותה טבלה: שורות שנוצרו ע"י `finish_race` בסיום מירוץ,
 * ושורות שמנהל-על הזין מהזיכרון עבור השנים שקדמו לאפליקציה.
 */
export async function getHallOfFame(): Promise<HallOfFameRow[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("hall_of_fame")
    .select("*")
    .order("year", { ascending: false });
  return (data ?? []) as HallOfFameRow[];
}

/**
 * הסטטיסטיקה של `/admin/stats` (0020). ה-RPC עצמה זורקת למי שאינו
 * מנהל-על — כאן זה הופך ל-null והמסך מציג הודעת שגיאה.
 */
/** מי הוסיף למסך הבית ולמי פועלות התראות (0036) — `null` עד שהמיגרציה רצה */
export async function getDeviceAdoption(): Promise<DeviceAdoption | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_device_adoption");
  if (error) {
    console.error("get_device_adoption", error.message);
    return null;
  }
  return data as DeviceAdoption;
}

export async function getAppStats(
  days: number,
  includeOwners: boolean
): Promise<AppStats | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_app_stats", {
    p_days: days,
    p_include_owners: includeOwners,
  });
  if (error) {
    console.error("get_app_stats", error.message);
    return null;
  }
  return data as AppStats;
}
