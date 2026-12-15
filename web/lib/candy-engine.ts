/**
 * «בואו לזרוק סוכריות עם סבא» — לוגיקה טהורה של המשחק.
 *
 * בלי three ובלי React: קושי, ניקוד ומסלולי זריקה. הסצנה (components/
 * candy/candy-scene.tsx) קוראת לכאן בכל פריים ומחזיקה את המצב ב-ref,
 * כדי שלא יהיה רינדור React על כל פריים.
 *
 * ⚠️ התקרה ב-DB (0037, `candy_scores_rate`) היא 8 נקודות לשנייה.
 * מי שמשנה כאן את הניקוד או את קצב הזריקה חייב לוודא ששחקן מושלם
 * עדיין מתחתיה — אחרת תוצאה אמיתית תידחה בשמירה.
 */

import {
  CATCH_HALF_WIDTH,
  GRANDMA,
  LIVES,
  RARE,
  difficultyForLevel,
  levelAt,
  type Difficulty,
} from "./candy-config";
import type { LandingRole } from "./candy-fairness";

export { CATCH_HALF_WIDTH, type Difficulty };

/**
 * candy/gold — חייבים לתפוס (נפילה לדשא = לב פחות).
 * bad (ברוקולי) / bomb — לא תופסים (תפיסה = לב פחות).
 * heart (+לב) / slow (שעון האטה) — בונוס נדיר; לא חובה לתפוס.
 */
export type CandyKind = "candy" | "gold" | "bad" | "bomb" | "heart" | "slow";

export const POINTS: Record<CandyKind, number> = {
  candy: 1,
  gold: 3,
  bad: 0,
  bomb: 0,
  heart: 0,
  slow: 0,
};
/** ניקוד של פריט שנתפס — הפריט הרגיל של סבתא (מקרוד) שווה `GRANDMA.makroudPoints` */
export function pointsFor(kind: CandyKind, byGrandma: boolean) {
  return byGrandma && kind === "candy" ? GRANDMA.makroudPoints : POINTS[kind];
}
export const START_LIVES = LIVES.start;
export const MAX_LIVES = LIVES.max;

/** מה הסל צריך לעשות עם הפריט — בשביל מתכנן ההוגנות (candy-fairness.ts) */
export function roleOf(kind: CandyKind): LandingRole | null {
  if (kind === "candy" || kind === "gold") return "catch";
  if (kind === "bad" || kind === "bomb") return "avoid";
  return null;
}

// ── גאומטריה של העולם (יחידות three ≈ מטרים) ─────────────────────
/** איפה סבא עומד */
export const GRANDPA_POS = { x: 0, y: 0, z: -4.2 } as const;
/** סבא מוגדל מעט מעבר לגובה אמיתי — מרחוק בטלפון הוא נראה קטן מדי */
export const GRANDPA_SCALE = 1.35;
/**
 * איפה סבתא עומדת כשהיא מצטרפת: מימין לסבא (בצד השני של היד הזורקת שלו),
 * קצת לפניו, ופונה מעט פנימה. רחוק מאחורי הסל — לא חוסמת את מישור התפיסה.
 * נמדד בצילומי iPhone 15 Pro לאורך: שניהם בפריים.
 */
export const GRANDMA_POS = { x: 1.5, y: 0, z: -3.9 } as const;
export const GRANDMA_ROTATION_Y = -0.3;
/** נקודת השחרור — בערך היד הימנית של סבא בסוף התנופה */
export const RELEASE_POS = { x: 0.6, y: 2.45, z: -3.8 } as const;
/** מישור התפיסה: הסל זז לאורך x בגובה ובעומק האלה */
export const CATCH_Y = 0.55;
export const CATCH_Z = 1.6;
/**
 * משך התנופה של סבא עד שהסוכריה עוזבת את היד. גם הדמות המצוירת וגם
 * קליף ה-.glb מתוזמנים לפי זה (`GLB_THROW` ב-grandpa-config.ts).
 * 0.3 ולא קצר יותר: מתחת לזה קליף הזריקה האמיתי מואץ עד שהוא נראה כמו עווית.
 */
export const WINDUP = 0.3;

/**
 * סוף המשחק: סבא שמח (`happy`, לולאה) או עצוב (`sad`, לולאה) עד הסיבוב הבא.
 * שמח אם הניקוד לפחות `HAPPY_SCORE` (~40 שניות של משחק טוב, שלב 3), או
 * שזה שיא אישי חדש **במכשיר הזה** (localStorage, `recordLocalBest` ב-candy-scores.ts)
 * של לפחות `HAPPY_MIN_BEST` — כדי ש-1 או 2 נקודות במשחק הראשון לא ייחשבו הישג.
 */
export const HAPPY_SCORE = 30;
export const HAPPY_MIN_BEST = 5;

/** `prevBest` = השיא המקומי **לפני** המשחק הזה (0 אם אין) */
export function endingMood(score: number, prevBest: number): "happy" | "sad" {
  if (score >= HAPPY_SCORE) return "happy";
  return score >= HAPPY_MIN_BEST && score > prevBest ? "happy" : "sad";
}

/**
 * הקושי בזמן משחק `t` (שעון הסימולציה — שעון ההאטה מאט גם אותו).
 * מדרגה לכל שלב; כל המספרים ב-`DIFFICULTY` (candy-config.ts).
 */
export function difficultyAt(t: number): Difficulty {
  return difficultyForLevel(levelAt(t));
}

export type Throw = {
  kind: CandyKind;
  /** x היעד במישור התפיסה */
  targetX: number;
  flight: number;
  /** גובה הקשת מעל הקו הישר */
  arc: number;
  /** סיבוב בזמן המעוף — רק בשביל היופי */
  spin: number;
  /** נקודת השחרור — נקבעת ברגע היציאה מהיד. חסר = `RELEASE_POS` */
  from?: { x: number; y: number; z: number };
};

/** הגרלת סוג הפריט לזריקה. `lives` — לב מוגרל רק כשחסר לב */
export function rollKind(d: Difficulty, lives: number, rand: () => number = Math.random): CandyKind {
  const r = rand();
  if (r < d.badChance) {
    const bomb = d.level >= RARE.bombShare.fromLevel && rand() < RARE.bombShare.share;
    return bomb ? "bomb" : "bad";
  }
  let edge = d.badChance + d.goldChance;
  if (r < edge) return "gold";
  if (lives < MAX_LIVES && d.level >= RARE.heart.fromLevel) {
    edge += RARE.heart.chance;
    if (r < edge) return "heart";
  }
  if (d.level >= RARE.slow.fromLevel) {
    edge += RARE.slow.chance;
    if (r < edge) return "slow";
  }
  return "candy";
}

/**
 * הגרלת זריקה. `targetX` כאן הוא רק **המועדף** — הסצנה מעבירה אותו
 * דרך מתכנן ההוגנות (`pickFairTarget`), שעשוי להזיז אותו או לדחות.
 * `rand` מוזרק כדי שיהיה אפשר לבדוק בלי אקראיות.
 */
export function rollThrow(
  d: Difficulty,
  halfRange: number,
  lastTargetX: number,
  lives: number,
  rand: () => number = Math.random
): Throw {
  const kind = rollKind(d, lives, rand);

  // לא שתי זריקות רצופות לאותה נקודה, ולא קפיצה גדולה בשלבים הראשונים
  const reach = Math.min(halfRange * 2, d.reach);
  let x = lastTargetX + (rand() * 2 - 1) * reach;
  if (Math.abs(x - lastTargetX) < 0.35) x += x >= lastTargetX ? 0.5 : -0.5;
  x = Math.max(-halfRange, Math.min(halfRange, x));

  return {
    kind,
    targetX: x,
    flight: d.flight * (0.9 + rand() * 0.2),
    arc: 1.4 + rand() * 1.1,
    spin: (rand() * 2 - 1) * 9,
  };
}

/**
 * מיקום על המסלול. u = זמן מעוף מנורמל (0 = היד, 1 = מישור התפיסה).
 * אחרי 1 המסלול ממשיך — הפרבולה ממשיכה לרדת עד הדשא.
 */
export function pathAt(th: Throw, u: number, out: { x: number; y: number; z: number }) {
  const f = th.from ?? RELEASE_POS;
  out.x = f.x + (th.targetX - f.x) * u;
  out.y = f.y + (CATCH_Y - f.y) * u + 4 * th.arc * u * (1 - u);
  out.z = f.z + (CATCH_Z - f.z) * u;
  return out;
}

export function isCaught(candyX: number, basketX: number) {
  return Math.abs(candyX - basketX) <= CATCH_HALF_WIDTH;
}
