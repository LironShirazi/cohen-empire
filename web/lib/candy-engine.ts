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

export type CandyKind = "candy" | "gold" | "bad";

export const POINTS: Record<CandyKind, number> = { candy: 1, gold: 3, bad: 0 };
export const START_LIVES = 3;
/** רמת קושי חדשה כל כך הרבה שניות — מוצג במסך כ"שלב" */
export const LEVEL_SECONDS = 15;

// ── גאומטריה של העולם (יחידות three ≈ מטרים) ─────────────────────
/** איפה סבא עומד */
export const GRANDPA_POS = { x: 0, y: 0, z: -4.2 } as const;
/** סבא מוגדל מעט מעבר לגובה אמיתי — מרחוק בטלפון הוא נראה קטן מדי */
export const GRANDPA_SCALE = 1.35;
/** נקודת השחרור — בערך היד הימנית של סבא בסוף התנופה */
export const RELEASE_POS = { x: 0.6, y: 2.45, z: -3.8 } as const;
/** מישור התפיסה: הסל זז לאורך x בגובה ובעומק האלה */
export const CATCH_Y = 0.55;
export const CATCH_Z = 1.6;
/** חצי רוחב פתח הסל + רדיוס סוכריה — סובלנות התפיסה */
export const CATCH_HALF_WIDTH = 0.5;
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

export type Difficulty = {
  /** שניות בין זריקה לזריקה */
  interval: number;
  /** שניות מעוף מהיד ועד מישור התפיסה */
  flight: number;
  /** סיכוי שהזריקה היא ברוקולי (לא לתפוס!) */
  badChance: number;
  goldChance: number;
  /** סיכוי לזריקה כפולה */
  doubleChance: number;
  level: number;
};

/**
 * הקושי עולה ברציפות עם הזמן — לא בקפיצות — כדי שלא יהיה "קיר".
 * ה"שלב" הוא רק תווית שמראה לשחקן שמשהו השתנה.
 */
export function difficultyAt(t: number): Difficulty {
  return {
    interval: Math.max(0.45, 1.3 - 0.016 * t),
    flight: Math.max(0.95, 1.85 - 0.013 * t),
    badChance: t < 12 ? 0 : Math.min(0.28, 0.07 + (t - 12) * 0.004),
    goldChance: 0.08,
    doubleChance: t < 35 ? 0 : Math.min(0.35, (t - 35) * 0.01),
    level: Math.floor(t / LEVEL_SECONDS) + 1,
  };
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

/** הגרלת זריקה. `rand` מוזרק כדי שיהיה אפשר לבדוק בלי אקראיות */
export function rollThrow(
  d: Difficulty,
  halfRange: number,
  lastTargetX: number,
  rand: () => number = Math.random
): Throw {
  const r = rand();
  const kind: CandyKind =
    r < d.badChance ? "bad" : r < d.badChance + d.goldChance ? "gold" : "candy";

  // לא שתי זריקות רצופות לאותה נקודה, ולא קפיצה בלתי אפשרית בתחילת
  // המשחק: בשלבים הראשונים היעד קרוב יחסית ליעד הקודם
  const reach = Math.min(halfRange * 2, 1.2 + d.level * 0.5);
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
