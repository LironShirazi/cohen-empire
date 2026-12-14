/**
 * הוגנות הזריקות — האם סל אחד יכול לתפוס את כל מה שחייבים לתפוס.
 *
 * הבאג שזה סוגר: שתי סוכריות נפלו כמעט יחד משני צדי המסך, ואין סל
 * שמגיע לשתיהן. מעכשיו כל יעד של זריקה נבחר כך שקבוצת הפריטים
 * שבאוויר (ושעוד לא עזבו את היד) **תמיד** ניתנת לתפיסה מהמקום של הסל
 * עכשיו, במהירות שהמתכנן מניח.
 *
 * המודל: לכל נחיתה יש זמן ו-x. הולכים לפי סדר הזמן ומחזיקים את **כל
 * המקומות שהסל יכול להיות בהם** — איחוד של קטעים. בין שני אירועים
 * כל קטע מתרחב ב-`speed × (Δt − reaction)`; בנחיתה שחייבים לתפוס
 * חותכים לחלון סביב ה-x שלה; בנחיתה של פריט רע מוציאים ממנו את הסביבה
 * שלו (הסל חייב להיות *לא* שם). נשאר משהו בסוף = אפשר לתפוס הכל.
 * זה מדויק למודל הזה, ולכן גם שרשרת של כמה נחיתות נבדקת כמו שצריך —
 * לא רק זוגות.
 *
 * ⚠️ בלי import (ראו candy-config.ts) — הפרמטרים מגיעים מבחוץ.
 */

export type LandingRole = "catch" | "avoid";

export type Landing = {
  /** זמן הנחיתה במישור הסל (שעון הסימולציה) */
  t: number;
  x: number;
  role: LandingRole;
};

export type FairParams = {
  /** מהירות הסל (מ'/ש') שמניחים */
  speed: number;
  /** זמן תגובה לפני שהסל "זז" */
  reaction: number;
  /** הסל במרחק עד כך מ-x של פריט שחייבים לתפוס */
  window: number;
  /** הסל במרחק לפחות כך מ-x של פריט רע */
  avoid: number;
};

type Span = [number, number];

const EPS = 1e-9;

function merge(spans: Span[]): Span[] {
  spans.sort((a, b) => a[0] - b[0]);
  const out: Span[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + EPS) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/**
 * האם סל שנמצא ב-`basketX` בזמן `now` יכול לתפוס כל `catch` ולהתחמק מכל
 * `avoid`. `bounds` — גבולות התנועה של הסל (רשות).
 */
export function isFeasible(
  landings: Landing[],
  basketX: number,
  now: number,
  p: FairParams,
  bounds?: { min: number; max: number }
): boolean {
  const events = [...landings].sort((a, b) => a.t - b.t);
  let spans: Span[] = [[basketX, basketX]];
  let t = now;
  // זמן תגובה: מעכשיו, ושוב אחרי כל תפיסה. התחמקות לא "עולה" תגובה
  let react = p.reaction;
  for (const e of events) {
    const dt = Math.max(0, e.t - t);
    const move = p.speed * Math.max(0, dt - react);
    react = Math.max(0, react - dt);
    t = Math.max(t, e.t);
    if (move > 0) {
      spans = merge(spans.map(([a, b]) => [a - move, b + move] as Span));
      if (bounds) {
        spans = spans
          .map(([a, b]) => [Math.max(a, bounds.min), Math.min(b, bounds.max)] as Span)
          .filter(([a, b]) => a <= b + EPS);
      }
    }
    if (e.role === "catch") {
      const lo = e.x - p.window;
      const hi = e.x + p.window;
      spans = spans
        .map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)] as Span)
        .filter(([a, b]) => a <= b + EPS);
    } else {
      const lo = e.x - p.avoid;
      const hi = e.x + p.avoid;
      const next: Span[] = [];
      for (const [a, b] of spans) {
        if (a < lo) next.push([a, Math.min(b, lo)]);
        if (b > hi) next.push([Math.max(a, hi), b]);
      }
      spans = next;
    }
    if (!spans.length) return false;
    if (e.role === "catch") react = p.reaction;
  }
  return true;
}

/**
 * בחירת יעד הוגן לזריקה חדשה. מנסה את `candidates` לפי הסדר ומחזיר את
 * הראשון שאיתו הכל עדיין ניתן לתפיסה — או `null`, ואז הזריקה נדחית.
 * פריט שלא צריך לתפוס ולא צריך להתחמק ממנו (לב, שעון) לא עובר כאן.
 */
export function pickFairTarget(
  candidates: number[],
  role: LandingRole,
  landAt: number,
  inFlight: Landing[],
  basketX: number,
  now: number,
  p: FairParams,
  bounds?: { min: number; max: number }
): number | null {
  const base = catchableSuffix(inFlight, basketX, now, p, bounds);
  for (const x of candidates) {
    if (isFeasible([...base, { t: landAt, x, role }], basketX, now, p, bounds)) return x;
  }
  return null;
}

/**
 * מה שבאוויר, בלי הנחיתות הקרובות שכבר אבודות. שחקן שעומד מתחת לברוקולי
 * שנוחת עוד רגע, או שאיחר לסוכריה, כבר הפסיד אותן — זה לא סיבה לעצור
 * את כל הזריקות הבאות. מורידים מההתחלה עד שהשאר ניתן לתפיסה, והזריקה
 * החדשה נבדקת מולו.
 */
export function catchableSuffix(
  inFlight: Landing[],
  basketX: number,
  now: number,
  p: FairParams,
  bounds?: { min: number; max: number }
): Landing[] {
  const sorted = [...inFlight].sort((a, b) => a.t - b.t);
  let i = 0;
  while (i < sorted.length && !isFeasible(sorted.slice(i), basketX, now, p, bounds)) i++;
  return sorted.slice(i);
}

/**
 * מועמדים ליעד: קודם המועדף (מה שההגרלה בחרה), אחר כך אקראיים בטווח,
 * ובסוף רשת קבועה — כדי שאם יש יעד הוגן כלשהו, הוא יימצא.
 */
export function targetCandidates(
  preferred: number,
  halfRange: number,
  attempts: number,
  rand: () => number = Math.random
): number[] {
  const out = [preferred];
  for (let i = 0; i < attempts; i++) out.push((rand() * 2 - 1) * halfRange);
  const steps = 12;
  for (let i = 0; i <= steps; i++) out.push(-halfRange + (2 * halfRange * i) / steps);
  return out;
}
