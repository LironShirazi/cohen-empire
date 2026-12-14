/**
 * סבתא «הבוס» — מתי היא מגיעה, מתי היא זורקת ומתי הולכת. לוגיקה טהורה.
 *
 * ⚠️ בלי import (כמו candy-config.ts ו-candy-fairness.ts) — הבדיקות רצות
 * ב-`node --test` עם הסרת טיפוסים בלבד. ההגדרות (`GRANDMA`) מגיעות מבחוץ.
 *
 * הכל בשעון הסימולציה (`Game.sim`): שעון ההאטה מאט גם אותה.
 * away → enter → active → exit → away. רק ב-`active` היא זורקת.
 */

export type BossConfig = {
  firstAt: { min: number; max: number };
  gap: { min: number; max: number };
  stay: number;
  enter: number;
  exit: number;
  intervalFactor: number;
  retry: number;
};

export type BossPhase = "away" | "enter" | "active" | "exit";

export type Boss = {
  phase: BossPhase;
  /** מתי (sim) התחיל השלב הנוכחי */
  since: number;
  /** מתי (sim) ההופעה הבאה */
  next: number;
  /** כמה פעמים הגיעה במשחק הזה */
  visits: number;
  /** מונה הזריקות בזמן שהיא שם — לסירוגין */
  turn: number;
};

export type Thrower = "grandpa" | "grandma";

const between = (r: { min: number; max: number }, rand: () => number) =>
  r.min + rand() * (r.max - r.min);

export function freshBoss(cfg: BossConfig, rand: () => number = Math.random): Boss {
  return { phase: "away", since: 0, next: between(cfg.firstAt, rand), visits: 0, turn: 0 };
}

/**
 * צעד אחד. מחזיר את השלב החדש אם השתנה (אחרת null).
 * `ready` — הדגם שלה על המסך (בלעדיו היא לא מגיעה; מנסים שוב אחרי `retry`).
 * `busy` — יש לה זריקה ביד שעוד לא יצאה; לא הולכים באמצע תנופה.
 */
export function stepBoss(
  b: Boss,
  sim: number,
  cfg: BossConfig,
  opts: { ready: boolean; busy: boolean },
  rand: () => number = Math.random
): BossPhase | null {
  switch (b.phase) {
    case "away":
      if (sim < b.next) return null;
      if (!opts.ready) {
        b.next = sim + cfg.retry;
        return null;
      }
      b.phase = "enter";
      b.since = sim;
      b.visits++;
      b.turn = 0;
      // מתחילת ההופעה הזו לתחילת הבאה
      b.next = sim + between(cfg.gap, rand);
      return "enter";
    case "enter":
      if (sim < b.since + cfg.enter) return null;
      b.phase = "active";
      b.since = sim;
      return "active";
    case "active":
      if (sim < b.since + cfg.stay || opts.busy) return null;
      b.phase = "exit";
      b.since = sim;
      return "exit";
    case "exit":
      if (sim < b.since + cfg.exit) return null;
      b.phase = "away";
      b.since = sim;
      // הופעה שהתארכה (busy) לא מתחילה את הבאה לפני הזמן המינימלי מסופה
      b.next = Math.max(b.next, sim + 1);
      return "away";
  }
}

/** מי זורק עכשיו: כשהיא שם — לסירוגין, החל ממנה */
export function nextThrower(b: Boss): Thrower {
  if (b.phase !== "active") return "grandpa";
  return b.turn++ % 2 === 0 ? "grandma" : "grandpa";
}

/** מכפיל המרווח בין זריקות — רק כשהיא זורקת */
export function bossIntervalFactor(b: Boss, cfg: BossConfig) {
  return b.phase === "active" ? cfg.intervalFactor : 1;
}

/** היא על המסך (נכנסת או זורקת) — לטוסט «סבתא הצטרפה!» */
export function bossPresent(b: Boss) {
  return b.phase === "enter" || b.phase === "active";
}
