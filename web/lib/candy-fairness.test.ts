import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  catchableSuffix,
  isFeasible,
  pickFairTarget,
  targetCandidates,
  type Landing,
} from "./candy-fairness.ts";
import {
  BASKET_MAX_SPEED,
  CATCH_HALF_WIDTH,
  DIFFICULTY,
  FAIRNESS,
  HATS,
  WORLDS,
  WORLD_EVERY,
  difficultyForLevel,
  hatsUnlockedBetween,
  levelAt,
  maxSpeedLevel,
  normalizeHatId,
  worldAt,
} from "./candy-config.ts";

const P = FAIRNESS;
const catchAt = (t: number, x: number): Landing => ({ t, x, role: "catch" });
const avoidAt = (t: number, x: number): Landing => ({ t, x, role: "avoid" });

/** מחולל אקראי עם זרע — שהבדיקה תהיה זהה בכל הרצה */
function seeded(seed: number) {
  // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 2 ** 32;
  };
}

describe("isFeasible — האם אפשר לתפוס הכל", () => {
  it("הבאג המקורי: שתי סוכריות יחד משני צדי המסך — בלתי אפשרי", () => {
    assert.equal(isFeasible([catchAt(1, -1.2), catchAt(1.05, 1.2)], 0, 0, P), false);
  });

  it("אותן שתיים עם מספיק זמן ביניהן — אפשרי", () => {
    assert.equal(isFeasible([catchAt(1, -1.2), catchAt(1.8, 1.2)], 0, 0, P), true);
  });

  it("שתיים יחד וקרובות — נכנסות לסל אחד", () => {
    assert.equal(isFeasible([catchAt(1, 0.2), catchAt(1.02, 0.6)], 0, 0, P), true);
  });

  it("נחיתה מוקדמת מדי רחוק מהסל — בלתי אפשרית", () => {
    // 0.2 ש' עם זמן תגובה 0.15: הסל זז רק 0.25 מ'
    assert.equal(isFeasible([catchAt(0.2, 1.5)], 0, 0, P), false);
    assert.equal(isFeasible([catchAt(0.2, 0.4)], 0, 0, P), true);
  });

  it("שרשרת: כל זוג סמוך אפשרי, אבל השרשרת כולה לא", () => {
    // הזוגות נבדקים כל אחד מול נקודת הסל — המודל עוקב אחרי כל המסלול
    const chain = [catchAt(0.5, 1.0), catchAt(0.8, -0.4), catchAt(1.1, 1.0)];
    assert.equal(isFeasible(chain, 0.6, 0, P), false);
  });

  it("פריט רע בדיוק על סוכריה שחייבים לתפוס — בלתי אפשרי", () => {
    assert.equal(isFeasible([catchAt(1, 0.5), avoidAt(1, 0.5)], 0.5, 0, P), false);
  });

  it("פריט רע ליד הסוכריה, אבל רחוק מספיק — אפשרי", () => {
    const gap = P.window + P.avoid + 0.01;
    assert.equal(isFeasible([catchAt(1, 0), avoidAt(1, gap)], 0, 0, P), true);
  });

  it("פריט רע לבד תמיד אפשר לעקוף (יש לאן לזוז)", () => {
    assert.equal(isFeasible([avoidAt(1, 0)], 0, 0, P), true);
  });

  it("פריט רע שנוחת על הסל בלי זמן לזוז — בלתי אפשרי", () => {
    assert.equal(isFeasible([avoidAt(0.05, 0)], 0, 0, P), false);
  });

  it("גבולות המסך נאכפים", () => {
    const b = { min: -1, max: 1 };
    assert.equal(isFeasible([catchAt(3, 1.6)], 0, 0, P, b), false);
    assert.equal(isFeasible([catchAt(3, 1.2)], 0, 0, P, b), true);
  });
});

describe("pickFairTarget — הספאונר", () => {
  it("נחיתה שכבר אבודה לא עוצרת את הזריקות הבאות", () => {
    // הסל עומד מתחת לברוקולי שנוחת עוד רגע — הוא כבר הפסיד אותו
    const inFlight = [avoidAt(0.05, 0), catchAt(1.2, 0.8)];
    assert.equal(isFeasible(inFlight, 0, 0, P), false);
    assert.deepEqual(catchableSuffix(inFlight, 0, 0, P), [inFlight[1]]);
    const x = pickFairTarget([0.9], "catch", 1.5, inFlight, 0, 0, P);
    assert.equal(x, 0.9);
  });

  it("זריקה כפולה לצד השני מוזזת ליעד הוגן", () => {
    const inFlight = [catchAt(1.0, -1.2)];
    // ההגרלה רצתה את הצד השני של המסך, 0.18 ש' אחרי
    const cands = targetCandidates(1.2, 1.3, P.attempts, seeded(1));
    const x = pickFairTarget(cands, "catch", 1.18, inFlight, -1.2, 0, P);
    assert.notEqual(x, null);
    assert.ok(Math.abs(x! - -1.2) <= 2 * P.window + 1e-9, `x=${x}`);
  });

  it("אף מועמד לא הוגן — null (הזריקה נדחית)", () => {
    const inFlight = [catchAt(1, -1.2)];
    assert.equal(pickFairTarget([1.0, 1.2], "catch", 1.05, inFlight, -1.2, 0, P), null);
  });

  it("פריט רע לא נוחת איפה שהסל חייב להיות", () => {
    const inFlight = [catchAt(1, 0.3)];
    const cands = targetCandidates(0.3, 1.3, P.attempts, seeded(3));
    const x = pickFairTarget(cands, "avoid", 1, inFlight, 0.3, 0, P);
    assert.notEqual(x, null);
    assert.ok(Math.abs(x! - 0.3) > P.avoid - P.window, `x=${x}`);
  });

  it("סימולציה: 40 משחקים בכל הרמות — כל סט שבאוויר תמיד ניתן לתפיסה", () => {
    for (let game = 0; game < 40; game++) {
      const rand = seeded(100 + game);
      const halfRange = 0.8 + rand() * 2.4; // טלפון צר עד מחשב רחב
      const bounds = { min: -halfRange - 0.2, max: halfRange + 0.2 };
      let inFlight: Landing[] = [];
      let basket = 0;
      let lastX = 0;
      let next = DIFFICULTY.firstThrow;
      let accepted = 0;
      let deferred = 0;
      let caught = 0;
      let missed = 0;
      for (let t = 0; t < 240; t += 1 / 30) {
        for (const l of inFlight) {
          if (l.t > t || l.role !== "catch") continue;
          if (Math.abs(l.x - basket) <= CATCH_HALF_WIDTH) caught++;
          else missed++;
        }
        inFlight = inFlight.filter((l) => l.t > t);
        // השחקן הולך לנחיתה הקרובה שחייבים לתפוס, במהירות התכנון
        const target = inFlight.filter((l) => l.role === "catch").sort((a, b) => a.t - b.t)[0];
        if (target) {
          const step = BASKET_MAX_SPEED / 30;
          basket += Math.max(-step, Math.min(step, target.x - basket));
        }
        if (t < next) continue;
        const d = difficultyForLevel(levelAt(t));
        const throws = rand() < d.doubleChance ? 2 : 1;
        let ok = true;
        for (let k = 0; k < throws; k++) {
          const role = rand() < d.badChance ? "avoid" : "catch";
          const land = t + 0.3 + k * 0.18 + d.flight * (0.9 + rand() * 0.2);
          const pref = Math.max(-halfRange, Math.min(halfRange, lastX + (rand() * 2 - 1) * d.reach));
          const cands = targetCandidates(pref, halfRange, P.attempts, rand);
          const x = pickFairTarget(cands, role, land, inFlight, basket, t, P, bounds);
          if (x === null) {
            // השנייה בכפולה פשוט מוותרת; זריקה רגילה נדחית
            if (k === 0) ok = false;
            break;
          }
          inFlight.push({ t: land, x, role });
          lastX = x;
          accepted++;
          // מה שהשחקן עוד לא הפסיד, יחד עם החדשה — תמיד ניתן לתפיסה
          assert.ok(
            isFeasible(catchableSuffix(inFlight, basket, t, P, bounds), basket, t, P, bounds),
            `game ${game} t=${t.toFixed(2)}`
          );
        }
        if (!ok) deferred++;
        next = t + (ok ? d.interval * (0.85 + rand() * 0.3) : P.retryDelay);
      }
      assert.ok(accepted > 100, `game ${game}: only ${accepted} throws`);
      // הדחייה היא חריג, לא אורח חיים — אחרת הקושי היה נבלע
      if (process.env.FAIR_STATS) console.log(game, halfRange.toFixed(2), accepted, deferred, missed, caught);
      // בוט נאיבי (הולך לסוכריה הקרובה, בלי תכנון קדימה) תופס כמעט הכל
      assert.ok(missed <= 3, `game ${game}: bot missed ${missed}`);
      assert.ok(deferred < accepted * 0.05, `game ${game}: ${deferred} deferred of ${accepted}`);
    }
  });
});

describe("עקומת הקושי", () => {
  it("מדרגות: קבוע בתוך שלב, עולה בין שלבים, ונעצר ברצפה", () => {
    assert.equal(levelAt(0), 1);
    assert.equal(levelAt(DIFFICULTY.levelSeconds - 0.01), 1);
    assert.equal(levelAt(DIFFICULTY.levelSeconds), 2);
    let prev = difficultyForLevel(1);
    for (let l = 2; l <= 30; l++) {
      const d = difficultyForLevel(l);
      assert.ok(d.interval <= prev.interval && d.flight <= prev.flight, `level ${l}`);
      assert.ok(d.interval >= DIFFICULTY.interval.min && d.flight >= DIFFICULTY.flight.min);
      prev = d;
    }
  });

  it("פתיחה קלה: ב-20 השניות הראשונות אין ברוקולי ואין כפולות, ומעוף מעל 2 שניות", () => {
    const d = difficultyForLevel(1);
    assert.equal(d.badChance, 0);
    assert.equal(d.doubleChance, 0);
    assert.ok(d.flight >= 2);
    assert.equal(difficultyForLevel(levelAt(19.9)).badChance, 0);
  });

  it("המהירות המלאה מגיעה אחרי שתי דקות — לא לפני 1:50 ולא אחרי 2:00", () => {
    const top = (t: number) => {
      const d = difficultyForLevel(levelAt(t));
      return d.interval === DIFFICULTY.interval.min && d.flight === DIFFICULTY.flight.min;
    };
    assert.equal(top(110), false);
    assert.equal(top(119.9), false);
    assert.equal(top(120), true);
    // השלב של המהירות המלאה — אחריו אין טוסט "סבא מאיץ"
    assert.equal(maxSpeedLevel(), 13);
    assert.equal(levelAt(120), maxSpeedLevel());
    // התקרות של ה"רע" והכפולות — גם הן עד אז
    const d = difficultyForLevel(levelAt(120));
    assert.equal(d.badChance, DIFFICULTY.badChance.max);
    assert.equal(d.doubleChance, DIFFICULTY.doubleChance.max);
  });

  it("התקדמות אחידה: אף מדרגה לא מקצרת את המרווח ביותר מ-10%", () => {
    for (let l = 2; l <= 13; l++) {
      const a = difficultyForLevel(l - 1).interval;
      const b = difficultyForLevel(l).interval;
      assert.ok(b / a >= 0.9, `level ${l}: ${a.toFixed(3)} → ${b.toFixed(3)}`);
    }
  });

  it("מתחת לתקרת 8 נקודות לשנייה גם לשחקן מושלם", () => {
    const d = difficultyForLevel(99);
    const perThrow = (1 + d.doubleChance) * (1 + 2 * d.goldChance);
    assert.ok(perThrow / (d.interval * 0.85) < 8);
  });
});

describe("עולמות וכובעים", () => {
  it(`עולם חדש כל ${WORLD_EVERY} סוכריות, ואחרי האחרון חוזרים לראשון`, () => {
    assert.deepEqual(worldAt(0), { index: 0, lap: 1 });
    assert.equal(worldAt(WORLD_EVERY - 1).index, 0);
    assert.equal(worldAt(WORLD_EVERY).index, 1);
    assert.deepEqual(worldAt(WORLD_EVERY * WORLDS.length), { index: 0, lap: 2 });
  });

  it("כובעים: ספים עולים, והמעבר מחזיר רק את מה שנפתח עכשיו", () => {
    for (let i = 1; i < HATS.length; i++) assert.ok(HATS[i].at > HATS[i - 1].at);
    assert.equal(HATS[0].at, 0);
    assert.deepEqual(hatsUnlockedBetween(90, 120).map((h) => h.id), ["party"]);
    assert.deepEqual(hatsUnlockedBetween(100, 120), []);
    // הסומבררו במקום כובע הקש — אותו סף (600)
    assert.deepEqual(HATS.map((h) => [h.id, h.at]), [
      ["kippah", 0], ["party", 100], ["chef", 300], ["sombrero", 600],
      ["fedora", 1000], ["papakha", 1500], ["crown", 2000],
    ]);
    assert.deepEqual(hatsUnlockedBetween(250, 700).map((h) => h.id), ["chef", "sombrero"]);
    assert.deepEqual(hatsUnlockedBetween(599, 1000).map((h) => h.id), ["sombrero", "fedora"]);
    // הכובע מגיאורגיה — בין המגבעת לכתר
    assert.deepEqual(hatsUnlockedBetween(1400, 1600).map((h) => h.id), ["papakha"]);
    assert.equal(HATS.find((h) => h.id === "papakha")?.name, "הכובע מגיאורגיה");
    assert.deepEqual(hatsUnlockedBetween(900, 2100).map((h) => h.id), ["fedora", "papakha", "crown"]);
  });

  it("כובע קש שנשמר במכשיר הופך לסומבררו", () => {
    assert.equal(normalizeHatId("straw"), "sombrero");
    assert.equal(normalizeHatId("sombrero"), "sombrero");
    assert.equal(normalizeHatId("crown"), "crown");
    assert.equal(normalizeHatId("nope"), null);
    assert.equal(normalizeHatId(null), null);
  });

  it("שישה עולמות: המכולת של סבא ואחריה «היפר כהן»", () => {
    assert.deepEqual(WORLDS.map((w) => w.id), ["home", "shul", "grocery", "hyper", "field", "barn"]);
    assert.deepEqual(WORLDS.map((w) => w.name), [
      "הבית של סבא", "בית הכנסת", "המכולת של סבא", "היפר כהן", "השדה", "הרפת",
    ]);
    // כל 25 סוכריות עולם הבא; אחרי הרפת (150) — סיבוב 2 בבית
    assert.deepEqual(worldAt(WORLD_EVERY * 3), { index: 3, lap: 1 });
    assert.deepEqual(worldAt(WORLD_EVERY * 6 - 1), { index: 5, lap: 1 });
    assert.deepEqual(worldAt(WORLD_EVERY * 6), { index: 0, lap: 2 });
    assert.deepEqual(worldAt(WORLD_EVERY * 9), { index: 3, lap: 2 });
  });

  it("חלון התפיסה של המתכנן צר מהסל האמיתי", () => {
    assert.ok(FAIRNESS.window < CATCH_HALF_WIDTH);
  });
});
