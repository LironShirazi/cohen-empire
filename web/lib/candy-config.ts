/**
 * «בואו לזרוק סוכריות עם סבא» — כל הכיוונונים במקום אחד.
 *
 * ⚠️ קובץ טהור **בלי שום import**: הבדיקות (`candy-fairness.test.ts`) רצות
 * ב-`node --test` עם הסרת טיפוסים בלבד, שלא יודע לפתור ייבוא בלי סיומת.
 *
 * ⚠️ התקרה ב-DB (0037, `candy_scores_rate`) היא 8 נקודות לשנייה בממוצע
 * על כל המשחק. בקצב המהיר ביותר כאן (זריקה כל ~0.55 ש', עד 30% כפולות,
 * 8% זהב) שחקן מושלם צובר ~3 לשנייה. מי שמשנה קצב/ניקוד — לוודא שוב.
 *
 * המסמך: docs/candy-game.md («עקומת הקושי», «הוגנות», «עולמות», «כובעים»).
 */

// ── קושי ──────────────────────────────────────────────────────────

/**
 * הקושי עולה **במדרגות**: שלב חדש כל `levelSeconds` שניות משחק, ובכל
 * שלב הזריקות תכופות ומהירות קצת יותר (כפל ב-`factor`) עד הרצפה (`min`).
 * הרצפה של שניהם (המהירות המלאה) מגיעה בשלב 13 — **אחרי שתי דקות בדיוק**
 * (12 מדרגות × 10 ש'). שלב 1 רגוע בכוונה — הזריקה הראשונה נוחתת אחרי
 * ~3.5 שניות, כל סוכריה עפה יותר משתי שניות, ואין ברוקולי עד שנייה 20.
 */
export const DIFFICULTY = {
  levelSeconds: 10,
  /** הזריקה הראשונה — שנייה של "להתמקם" */
  firstThrow: 1.0,
  /** שניות בין זריקה לזריקה (±15% אקראי). 1.6 × 0.914¹² < 0.55 — רצפה בשלב 13 */
  interval: { start: 1.6, factor: 0.914, min: 0.55 },
  /** שניות מעוף מהיד ועד הסל (±10% אקראי). 2.2 × 0.936¹² < 1.0 — רצפה בשלב 13 */
  flight: { start: 2.2, factor: 0.936, min: 1.0 },
  /** כמה רחוק (מ') יכול היעד לקפוץ מהיעד הקודם */
  reach: { start: 1.1, perLevel: 0.35 },
  /** ברוקולי/פצצה — מהשלב השלישי (20 ש'), לאט; תקרה בשלב 9 */
  badChance: { fromLevel: 3, start: 0.05, perLevel: 0.025, max: 0.2 },
  /** זריקה כפולה (שתי סוכריות כמעט יחד) — מהשלב החמישי (40 ש'); תקרה בשלב 13 */
  doubleChance: { fromLevel: 5, start: 0.06, perLevel: 0.03, max: 0.3 },
  goldChance: 0.08,
} as const;

export type Difficulty = {
  level: number;
  interval: number;
  flight: number;
  reach: number;
  badChance: number;
  doubleChance: number;
  goldChance: number;
};

/**
 * השלב שבו גם המרווח וגם המעוף כבר ברצפה — המהירות המלאה (13, ב-2:00).
 * אחריו "סבא מאיץ" כבר לא נכון, והטוסט לא מוצג.
 */
export function maxSpeedLevel() {
  const D = DIFFICULTY;
  const steps = (c: { start: number; factor: number; min: number }) =>
    Math.ceil(Math.log(c.min / c.start) / Math.log(c.factor));
  return Math.max(steps(D.interval), steps(D.flight)) + 1;
}

export function levelAt(t: number) {
  return Math.floor(Math.max(0, t) / DIFFICULTY.levelSeconds) + 1;
}

/** הקושי של שלב — מדרגה אחת לכל שלב, בלי שיפוע בתוך השלב */
export function difficultyForLevel(level: number): Difficulty {
  const D = DIFFICULTY;
  const n = Math.max(0, level - 1);
  const ramp = (c: { fromLevel: number; start: number; perLevel: number; max: number }) =>
    level < c.fromLevel ? 0 : Math.min(c.max, c.start + (level - c.fromLevel) * c.perLevel);
  return {
    level,
    interval: Math.max(D.interval.min, D.interval.start * D.interval.factor ** n),
    flight: Math.max(D.flight.min, D.flight.start * D.flight.factor ** n),
    reach: D.reach.start + n * D.reach.perLevel,
    badChance: ramp(D.badChance),
    doubleChance: ramp(D.doubleChance),
    goldChance: D.goldChance,
  };
}

// ── פריטים נדירים ────────────────────────────────────────────────

export const LIVES = { start: 3, max: 5 } as const;

/**
 * סיכוי לזריקה (אחרי ההגרלה של ברוקולי/זהב). לב רק כשחסר לב;
 * פצצה היא "רע" נדיר יותר מהברוקולי, מאותו כלל בדיוק (תפיסה = לב פחות).
 */
export const RARE = {
  heart: { chance: 0.03, fromLevel: 2 },
  slow: { chance: 0.02, fromLevel: 5 },
  /** מתוך הזריקות ה"רעות" — כמה מהן פצצה במקום ברוקולי (מ-60 ש') */
  bombShare: { fromLevel: 7, share: 0.35 },
} as const;

/** שעון ההאטה: כל העולם (זריקות ומעוף) רץ בקצב הזה, הסל לא */
export const SLOW_TIME = { seconds: 6, rate: 0.55 } as const;

// ── הוגנות ────────────────────────────────────────────────────────

/**
 * הסל לא זז מהר מזה (מ'/ש') — גם באצבע וגם במקלדת. הקצב האמיתי,
 * והמתכנן (`FAIRNESS.speed`) מניח פחות ממנו כדי להשאיר מרווח לאדם.
 */
export const BASKET_MAX_SPEED = 8;

/** חצי רוחב פתח הסל + רדיוס סוכריה — סובלנות התפיסה */
export const CATCH_HALF_WIDTH = 0.5;

export const FAIRNESS = {
  /** מהירות הסל שהמתכנן מניח (מ'/ש') — ~60% מהמקסימום */
  speed: 5,
  /** זמן תגובה: בזמן הזה אחרי נחיתה (או מעכשיו) הסל לא נחשב כזז */
  reaction: 0.15,
  /** הסל צריך להיות עד המרחק הזה ממרכז הסוכריה (מתוך 0.5 האמיתי) */
  window: 0.32,
  /** פריט רע: הסל חייב להיות רחוק ממנו לפחות כך ברגע הנחיתה שלו */
  avoid: CATCH_HALF_WIDTH + 0.12,
  /** ניסיונות ליעד הוגן לפני שהזריקה נדחית */
  attempts: 16,
  /** זריקה שלא נמצא לה יעד הוגן נדחית בכך (שניות) */
  retryDelay: 0.2,
} as const;

// ── סבתא («בוס») ────────────────────────────────────────────────

/**
 * סבתא מצטרפת לסבא לזמן קצר, בזמנים אקראיים — לא בלוח זמנים קבוע.
 * הזמנים בשעון הסימולציה (שעון ההאטה מאט גם אותה). הלוגיקה ב-`lib/candy-boss.ts`.
 *
 * ⚠️ היא **לא מכפילה** את הזריקות: יש ציר זריקות אחד, ובזמן שהיא שם הזריקות
 * מתחלפות סבא↔סבתא, והמרווח המשותף מתקצר רק ב-`intervalFactor`. כל זריקה
 * (של שניהם) עוברת באותו מתכנן הוגנות מול כל מה שבאוויר.
 */
export const GRANDMA = {
  /** ההופעה הראשונה — לא לפני 40 שניות משחק */
  firstAt: { min: 40, max: 60 },
  /** מתחילת הופעה לתחילת הבאה (שניות, אקראי בטווח) */
  gap: { min: 45, max: 90 },
  /** כמה זמן היא זורקת */
  stay: 15,
  /** כניסה (מחליקה פנימה ושמחה) — עוד לא זורקת */
  enter: 1.4,
  /** יציאה (קופצת משמחה ונעלמת) */
  exit: 2.2,
  /** המרווח בין זריקות כשהיא שם, ביחס לרגיל (< 1 = קצת יותר זריקות בסך הכל) */
  intervalFactor: 0.9,
  /** הפריט הרגיל שלה — מַקְרוּד במקום סוכריה (`makroud.ts`) — שווה כך (זהב נשאר 3) */
  makroudPoints: 2,
  /** אם הדגם שלה עוד לא נטען כשהגיע הזמן — לנסות שוב אחרי כך */
  retry: 5,
} as const;

// ── עולמות ────────────────────────────────────────────────────────

/** עולם חדש כל כך הרבה סוכריות שנתפסו במשחק */
export const WORLD_EVERY = 25;

export type WorldId = "home" | "shul" | "grocery" | "hyper" | "field" | "barn";

/**
 * הסדר של העולמות. אחרי הרפת חוזרים הביתה (לולאה) — סבא חוזר הביתה
 * מהסיבוב, והבאנר אומר "סיבוב 2".
 * `sky` הוא הרקע (CSS) מאחורי הקנבס, `ground` צבע הקרקע.
 */
export const WORLDS: { id: WorldId; name: string; sky: [string, string]; ground: string }[] = [
  { id: "home", name: "הבית של סבא", sky: ["#bfe0f7", "#fff3c4"], ground: "#8cc152" },
  { id: "shul", name: "בית הכנסת", sky: ["#f9d9a8", "#fff1d6"], ground: "#d9ccb0" },
  { id: "grocery", name: "המכולת של סבא", sky: ["#a8d8f0", "#fde7c8"], ground: "#b7b2a6" },
  // הסופר שסבא היה עושה בו קניות — במיתוג שלו, ירוק וצהוב
  { id: "hyper", name: "היפר כהן", sky: ["#b6e3f4", "#fbf6c8"], ground: "#9a9d97" },
  { id: "field", name: "השדה", sky: ["#8fd0ff", "#f2f7c4"], ground: "#9fc35a" },
  { id: "barn", name: "הרפת", sky: ["#ffc9a0", "#ffeec9"], ground: "#b9a060" },
];

export function worldAt(caught: number) {
  const n = Math.floor(Math.max(0, caught) / WORLD_EVERY);
  return { index: n % WORLDS.length, lap: Math.floor(n / WORLDS.length) + 1 };
}

// ── כובעים ────────────────────────────────────────────────────────

export type HatId = "kippah" | "party" | "chef" | "sombrero" | "fedora" | "papakha" | "crown";

/**
 * נפתחים לפי **סך הנקודות** בכל המשחקים של השחקן (לוח השיאים למחובר,
 * localStorage לאורח — `lib/candy-hats.ts`). הכיפה היא של הדגם עצמו.
 */
export const HATS: { id: HatId; name: string; at: number }[] = [
  { id: "kippah", name: "כיפה", at: 0 },
  { id: "party", name: "כובע מסיבה", at: 100 },
  { id: "chef", name: "כובע שף", at: 300 },
  // הסומבררו החליף את כובע הקש — אותו מקום ואותו סף
  { id: "sombrero", name: "סומבררו", at: 600 },
  { id: "fedora", name: "מגבעת", at: 1000 },
  // הפפאחה של סבא האמיתי — מהתמונה המשפחתית
  { id: "papakha", name: "הכובע מגיאורגיה", at: 1500 },
  { id: "crown", name: "כתר", at: 2000 },
];

/**
 * מזהים ישנים שנשמרו במכשיר (`ce-candy-hat`) — לכובע שתפס את מקומם.
 * כובע הקש (600) הוחלף בסומבררו באותו סף, אז מי שבחר בו נשאר עם כובע.
 */
const LEGACY_HATS: Record<string, HatId> = { straw: "sombrero" };

/** מזהה כובע מהאחסון — מוכר, ממופה מגרסה ישנה, או null */
export function normalizeHatId(id: string | null | undefined): HatId | null {
  if (!id) return null;
  const mapped = LEGACY_HATS[id] ?? id;
  return HATS.some((h) => h.id === mapped) ? (mapped as HatId) : null;
}

export function isHatUnlocked(id: HatId, total: number) {
  return total >= (HATS.find((h) => h.id === id)?.at ?? Infinity);
}

/** הכובעים שנפתחו בדיוק במעבר מ-`before` ל-`after` נקודות */
export function hatsUnlockedBetween(before: number, after: number) {
  return HATS.filter((h) => h.at > before && h.at <= after);
}
