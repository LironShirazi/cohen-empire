import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bossIntervalFactor,
  bossPresent,
  freshBoss,
  nextThrower,
  stepBoss,
  type Boss,
  type BossPhase,
  type Thrower,
} from "./candy-boss.ts";
import {
  BASKET_MAX_SPEED,
  CATCH_HALF_WIDTH,
  DIFFICULTY,
  FAIRNESS,
  GRANDMA,
  difficultyForLevel,
  levelAt,
} from "./candy-config.ts";
import { catchableSuffix, isFeasible, pickFairTarget, targetCandidates, type Landing } from "./candy-fairness.ts";

const P = FAIRNESS;
const DT = 1 / 30;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** מריץ את הלוח של סבתא ומחזיר את כל המעברים (שלב, זמן) */
function run(seed: number, seconds: number, ready = () => true) {
  const rand = seeded(seed);
  const b = freshBoss(GRANDMA, rand);
  const events: { phase: BossPhase; t: number }[] = [];
  for (let t = 0; t < seconds; t += DT) {
    const ch = stepBoss(b, t, GRANDMA, { ready: ready(), busy: false }, rand);
    if (ch) events.push({ phase: ch, t });
  }
  return events;
}

describe("סבתא — מתי היא מגיעה", () => {
  it("ההופעה הראשונה לא לפני 40 שניות, ובטווח שהוגדר", () => {
    assert.ok(GRANDMA.firstAt.min >= 40);
    for (let seed = 1; seed <= 200; seed++) {
      const first = run(seed, 120).find((e) => e.phase === "enter");
      assert.ok(first, `seed ${seed}: never came`);
      assert.ok(first.t >= GRANDMA.firstAt.min, `seed ${seed}: ${first.t}`);
      assert.ok(first.t <= GRANDMA.firstAt.max + DT, `seed ${seed}: ${first.t}`);
    }
  });

  it("בין הופעה להופעה 45–90 שניות, אקראי (לא לוח קבוע)", () => {
    const gaps: number[] = [];
    for (let seed = 1; seed <= 100; seed++) {
      const enters = run(seed, 900).filter((e) => e.phase === "enter").map((e) => e.t);
      assert.ok(enters.length >= 8, `seed ${seed}: ${enters.length}`);
      for (let i = 1; i < enters.length; i++) gaps.push(enters[i] - enters[i - 1]);
    }
    for (const g of gaps) {
      assert.ok(g >= GRANDMA.gap.min - DT && g <= GRANDMA.gap.max + 2 * DT, `gap ${g}`);
    }
    // מפוזר על כל הטווח — לא אותו מרווח שוב ושוב
    const lo = gaps.filter((g) => g < 60).length;
    const hi = gaps.filter((g) => g > 75).length;
    assert.ok(lo > gaps.length * 0.2 && hi > gaps.length * 0.2, `lo ${lo} hi ${hi} of ${gaps.length}`);
  });

  it("מחזור מלא: כניסה → זורקת ~15 ש' → יציאה → נעלמת, לפני ההופעה הבאה", () => {
    const ev = run(7, 400);
    for (let i = 0; i + 3 < ev.length; i += 4) {
      const [enter, active, exit, away] = ev.slice(i, i + 4);
      assert.deepEqual([enter.phase, active.phase, exit.phase, away.phase], ["enter", "active", "exit", "away"]);
      assert.ok(Math.abs(active.t - enter.t - GRANDMA.enter) <= DT * 1.5);
      assert.ok(Math.abs(exit.t - active.t - GRANDMA.stay) <= DT * 1.5, `stay ${exit.t - active.t}`);
      assert.ok(Math.abs(away.t - exit.t - GRANDMA.exit) <= DT * 1.5);
      const nextEnter = ev[i + 4];
      if (nextEnter) assert.ok(nextEnter.t > away.t);
    }
    assert.ok(GRANDMA.gap.min > GRANDMA.enter + GRANDMA.stay + GRANDMA.exit);
  });

  it("לא הולכת באמצע זריקה (busy), והולכת מיד אחריה", () => {
    const b: Boss = { phase: "active", since: 0, next: 999, visits: 1, turn: 0 };
    assert.equal(stepBoss(b, GRANDMA.stay + 1, GRANDMA, { ready: true, busy: true }), null);
    assert.equal(stepBoss(b, GRANDMA.stay + 1.2, GRANDMA, { ready: true, busy: false }), "exit");
  });

  it("הדגם לא נטען — היא לא מגיעה, ומנסים שוב מאוחר יותר", () => {
    assert.equal(run(3, 600, () => false).length, 0);
    const b = freshBoss(GRANDMA, () => 0);
    assert.equal(stepBoss(b, b.next, GRANDMA, { ready: false, busy: false }), null);
    assert.equal(b.next, GRANDMA.firstAt.min + GRANDMA.retry);
    assert.equal(stepBoss(b, b.next, GRANDMA, { ready: true, busy: false }), "enter");
  });

  it("משחק חדש = לוח חדש: היא לא שם", () => {
    const b = freshBoss(GRANDMA, seeded(1));
    assert.equal(b.phase, "away");
    assert.equal(bossPresent(b), false);
    assert.equal(b.visits, 0);
  });

  it("זורקת רק כשהיא active, לסירוגין עם סבא; המרווח המשותף לא מתקצר יותר מ-intervalFactor", () => {
    const b: Boss = { phase: "enter", since: 0, next: 999, visits: 1, turn: 0 };
    assert.equal(nextThrower(b), "grandpa");
    assert.equal(bossIntervalFactor(b, GRANDMA), 1);
    b.phase = "active";
    const seq = Array.from({ length: 6 }, () => nextThrower(b));
    assert.deepEqual(seq, ["grandma", "grandpa", "grandma", "grandpa", "grandma", "grandpa"]);
    assert.ok(bossIntervalFactor(b, GRANDMA) >= 0.85 && bossIntervalFactor(b, GRANDMA) <= 1);
  });
});

describe("סבתא — הוגנות עם שני זורקים", () => {
  it("סימולציה: 30 משחקים × 4 דקות עם סבתא — כל מה שבאוויר (משניהם) תמיד ניתן לתפיסה", () => {
    let grandmaThrows = 0;
    for (let game = 0; game < 30; game++) {
      const rand = seeded(500 + game);
      const halfRange = 0.8 + rand() * 2.4;
      const bounds = { min: -halfRange - 0.2, max: halfRange + 0.2 };
      const boss = freshBoss(GRANDMA, rand);
      let inFlight: (Landing & { by: Thrower; release: number })[] = [];
      let basket = 0;
      let lastX = 0;
      let next = DIFFICULTY.firstThrow;
      let accepted = 0;
      let deferred = 0;
      let missed = 0;
      for (let t = 0; t < 240; t += DT) {
        for (const l of inFlight) {
          if (l.t > t || l.role !== "catch") continue;
          if (Math.abs(l.x - basket) > CATCH_HALF_WIDTH) missed++;
        }
        inFlight = inFlight.filter((l) => l.t > t);
        const busy = inFlight.some((l) => l.by === "grandma" && l.release > t);
        stepBoss(boss, t, GRANDMA, { ready: true, busy }, rand);
        const target = inFlight.filter((l) => l.role === "catch").sort((a, b) => a.t - b.t)[0];
        if (target) {
          const step = BASKET_MAX_SPEED * DT;
          basket += Math.max(-step, Math.min(step, target.x - basket));
        }
        if (t < next) continue;
        const d = difficultyForLevel(levelAt(t));
        const by = nextThrower(boss);
        const throws = rand() < d.doubleChance ? 2 : 1;
        let ok = true;
        for (let k = 0; k < throws; k++) {
          const role = rand() < d.badChance ? "avoid" : "catch";
          const release = t + 0.3 + k * 0.18;
          const land = release + d.flight * (0.9 + rand() * 0.2);
          const pref = Math.max(-halfRange, Math.min(halfRange, lastX + (rand() * 2 - 1) * d.reach));
          const cands = targetCandidates(pref, halfRange, P.attempts, rand);
          // המתכנן רואה את כל מה שבאוויר — של סבא ושל סבתא יחד
          const x = pickFairTarget(cands, role, land, inFlight, basket, t, P, bounds);
          if (x === null) {
            if (k === 0) ok = false;
            break;
          }
          inFlight.push({ t: land, x, role, by, release });
          if (by === "grandma") grandmaThrows++;
          lastX = x;
          accepted++;
          assert.ok(
            isFeasible(catchableSuffix(inFlight, basket, t, P, bounds), basket, t, P, bounds),
            `game ${game} t=${t.toFixed(2)}`
          );
        }
        if (!ok) deferred++;
        next = t + (ok ? d.interval * bossIntervalFactor(boss, GRANDMA) * (0.85 + rand() * 0.3) : P.retryDelay);
      }
      assert.ok(boss.visits >= 2, `game ${game}: visits ${boss.visits}`);
      assert.ok(missed <= 3, `game ${game}: bot missed ${missed}`);
      assert.ok(deferred < accepted * 0.05, `game ${game}: ${deferred} deferred of ${accepted}`);
    }
    assert.ok(grandmaThrows > 300, `grandma threw ${grandmaThrows}`);
  });

  it("שתי סוכריות יחד משני הזורקים משני צדי המסך — המתכנן מזיז את השנייה", () => {
    const fromGrandpa: Landing = { t: 1.0, x: -1.2, role: "catch" };
    const x = pickFairTarget([1.2, ...targetCandidates(1.2, 1.3, P.attempts, seeded(9))], "catch", 1.05, [fromGrandpa], -1.2, 0, P);
    assert.notEqual(x, null);
    assert.ok(Math.abs(x! + 1.2) <= 2 * P.window + 1e-9, `x=${x}`);
  });

  it("מתחת לתקרת 8 נקודות לשנייה גם כשסבתא זורקת (סוכריה שלה שווה יותר)", () => {
    const d = difficultyForLevel(99);
    // חצי מהזריקות שלה: סוכריה רגילה ב-candyPoints במקום 1
    const avgCandy = (1 + GRANDMA.candyPoints) / 2;
    const perThrow = (1 + d.doubleChance) * ((1 - d.goldChance) * avgCandy + 3 * d.goldChance);
    const rate = perThrow / (d.interval * 0.85 * GRANDMA.intervalFactor);
    assert.ok(rate < 8, `rate ${rate.toFixed(2)}`);
  });
});
