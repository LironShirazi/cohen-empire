"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  CATCH_Y,
  CATCH_Z,
  GRANDMA_POS,
  GRANDMA_ROTATION_Y,
  GRANDPA_POS,
  GRANDPA_SCALE,
  MAX_LIVES,
  POINTS,
  endingMood,
  pointsFor,
  START_LIVES,
  WINDUP,
  difficultyAt,
  isCaught,
  pathAt,
  roleOf,
  rollThrow,
  type CandyKind,
  type Throw,
} from "@/lib/candy-engine";
import {
  BASKET_MAX_SPEED,
  DIFFICULTY,
  FAIRNESS,
  GRANDMA,
  SLOW_TIME,
  hatsUnlockedBetween,
  type HatId,
} from "@/lib/candy-config";
import { pickFairTarget, targetCandidates, type Landing } from "@/lib/candy-fairness";
import { recordLocalBest } from "@/lib/candy-scores";
import {
  bossIntervalFactor,
  bossPresent,
  freshBoss,
  nextThrower,
  stepBoss,
  type Boss,
  type Thrower,
} from "@/lib/candy-boss";
import { Grandma } from "./grandma";
import { Grandpa, type GrandpaStatus } from "./grandpa";
import { makroudGeometry, makroudMaterials } from "./makroud";
import type { GrandpaHandle } from "./grandpa-config";
import { WorldBackdrop } from "./worlds";

/**
 * הסצנה: חצר של בית סבא, סבא זורק, הסל תופס.
 *
 * ⚠️ כל מצב המשחק ב-ref ומתעדכן ב-useFrame. React מקבל עדכון רק כשמשהו
 * שמוצג ב-HUD באמת השתנה (ניקוד, לבבות, שלב) — לא 60 פעם בשנייה.
 *
 * ביצועים בטלפון: שתי InstancedMesh לכל הזריקות (קריאת ציור אחת לכל
 * סוג, מה שלא יהיה מספר הסוכריות), שני אורות, בלי צללים אמיתיים —
 * עיגול שקוף מתחת לסבא ולסל.
 */

export type Phase = "ready" | "playing" | "paused" | "over";

export type Hud = {
  score: number;
  lives: number;
  level: number;
  caught: number;
  /** שעון ההאטה פועל */
  slow: boolean;
  /** סבתא על המסך (נכנסת או זורקת) — בשביל הטוסט «סבתא הצטרפה!» */
  grandma: boolean;
  /** מונה המקרודים של סבתא שנתפסו — בשביל ה-"+2" הקטן */
  bonus: number;
};

export const HUD0: Hud = {
  score: 0,
  lives: START_LIVES,
  level: 1,
  caught: 0,
  slow: false,
  grandma: false,
  bonus: 0,
};

export type GameResult = { score: number; caught: number; durationMs: number };

/** קלט מה-DOM: אצבע/עכבר (NDC של x, או null) ומקשים */
export type InputState = { pointerX: number | null; left: boolean; right: boolean };

const MAX_CANDIES = 40;
/** המקרודים של סבתא — הפריט הרגיל שלה (סוג "candy" שהיא זרקה) */
const MAX_MAKROUD = 16;
const MAX_BAD = 12;
const MAX_RARE = 4;
/** הפרש בין שתי הזריקות בזריקה כפולה (שניות) */
const DOUBLE_GAP = 0.18;
// ⚠️ בלי צהוב ובלי כתום: הם התבלבלו עם סוכריית הזהב (3 נקודות)
const CANDY_COLORS = ["#e4002b", "#2e86de", "#1fa363", "#ff7ab6", "#a259ff"];
/** סוכריית זהב: מתכת מבריקה + הילה זוהרת — שלא יהיה ספק מה היא שווה */
const MAX_GOLD = 8;
const GOLD_SCALE = 1.45;
const WHITE = new THREE.Color("#ffffff");

type Item = {
  kind: CandyKind;
  th: Throw;
  age: number;
  /** זמן הנחיתה במישור הסל, בשעון הסימולציה — בשביל מתכנן ההוגנות */
  landAt: number;
  color: THREE.Color;
  /** מי זרק — הפריט הרגיל של סבתא הוא מקרוד, ושווה יותר (`pointsFor`) */
  by: Thrower;
  /** הוכרע במישור התפיסה (נתפס/פוספס) */
  resolved: boolean;
  dead: boolean;
};

type Game = {
  /** זמן אמיתי מתחילת המשחק — המשך שנשמר בלוח */
  t: number;
  /** שעון הסימולציה: זריקות, מעוף וקושי. שעון ההאטה מאט רק אותו */
  sim: number;
  /** עד מתי (זמן אמיתי) שעון ההאטה פועל */
  slowUntil: number;
  /** מה שה-HUD יודע על ההאטה — כדי לעדכן רק כשמשתנה */
  slowShown: boolean;
  nextThrow: number;
  lastTargetX: number;
  pending: { at: number; th: Throw; landAt: number; by: Thrower }[];
  items: Item[];
  score: number;
  caught: number;
  lives: number;
  streak: number;
  level: number;
  over: boolean;
  basketX: number;
  bounce: number;
  /** סבתא — מתי מגיעה/זורקת/הולכת (שעון הסימולציה, lib/candy-boss.ts) */
  boss: Boss;
  /** מקרודים של סבתא שנתפסו (ל-HUD) */
  bonus: number;
  /**
   * מה רואים ממנה — בזמן **אמיתי** (draw), כדי שהכניסה והיציאה ייראו
   * אותו דבר גם בהילוך איטי וגם אחרי סוף המשחק (אז tick כבר לא רץ).
   */
  show: { mode: "hidden" | "in" | "on" | "out"; age: number };
};

function freshGame(): Game {
  return {
    t: 0,
    sim: 0,
    slowUntil: 0,
    slowShown: false,
    nextThrow: DIFFICULTY.firstThrow,
    lastTargetX: 0,
    pending: [],
    items: [],
    score: 0,
    caught: 0,
    lives: START_LIVES,
    streak: 0,
    level: 1,
    over: false,
    basketX: 0,
    bounce: 0,
    boss: freshBoss(GRANDMA),
    bonus: 0,
    show: { mode: "hidden", age: 0 },
  };
}

export function CandyScene({
  runId,
  phase,
  input,
  hat,
  world,
  totalBefore,
  onHud,
  onOver,
  onGrandpa,
  grandpaLoading,
}: {
  runId: number;
  phase: Phase;
  input: RefObject<InputState>;
  hat: HatId;
  /** אינדקס ב-`WORLDS` — התפאורה בלבד; המשחק עצמו לא יודע מזה */
  world: number;
  /** סך הנקודות לפני המשחק הזה — כדי לחגוג כובע חדש ברגע שנפתח */
  totalBefore: RefObject<number>;
  onHud: (hud: Hud) => void;
  onOver: (result: GameResult) => void;
  /** סבא מוכן (או נפל לגיבוי) — עד אז המשחק לא מתחיל */
  onGrandpa: (status: GrandpaStatus) => void;
  /** ה-.glb עוד בדרך — תווית קטנה במקום הריק של סבא */
  grandpaLoading: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const game = useRef<Game>(freshGame());
  const grandpa = useRef<GrandpaHandle>(null);
  const grandma = useRef<GrandpaHandle>(null);
  const grandmaGroup = useRef<THREE.Group>(null);
  /** הדגם של סבתא על המסך. נכשל / עוד יורד — היא פשוט לא מגיעה */
  const grandmaReady = useRef(false);
  const basket = useRef<THREE.Group>(null);
  const candyMesh = useRef<THREE.InstancedMesh>(null);
  const makroudMesh = useRef<THREE.InstancedMesh>(null);
  const badMesh = useRef<THREE.InstancedMesh>(null);
  const bombMesh = useRef<THREE.InstancedMesh>(null);
  const heartMesh = useRef<THREE.InstancedMesh>(null);
  const slowMesh = useRef<THREE.InstancedMesh>(null);
  const goldMesh = useRef<THREE.InstancedMesh>(null);
  const haloMesh = useRef<THREE.InstancedMesh>(null);
  const gl = useThree((s) => s.gl);

  // המצלמה מביטה מעט מעל הדשא, באמצע בין סבא לסל
  useLayoutEffect(() => {
    camera.lookAt(0, 1.2, -1.2);
  }, [camera]);

  // חצי רוחב העולם במישור התפיסה — טלפון לאורך רואה ~1.3 מ' לכל צד
  const halfW = useMemo(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const dist = cam.position.distanceTo(new THREE.Vector3(0, CATCH_Y, CATCH_Z));
    const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist;
    return halfH * (size.width / Math.max(1, size.height));
  }, [camera, size.width, size.height]);
  const halfRange = Math.max(0.6, Math.min(halfW - 0.5, 3.2));

  // משחק חדש
  useEffect(() => {
    game.current = freshGame();
    grandpa.current?.play("idle");
    grandma.current?.play("idle");
    onHud(HUD0);
  }, [runId, onHud]);

  const geo = useMemo(
    () => ({
      candy: candyGeometry(),
      makroud: makroudGeometry(),
      bad: broccoliGeometry(),
      bomb: bombGeometry(),
      heart: heartGeometry(),
      slow: clockGeometry(),
    }),
    []
  );
  const mats = useMemo(
    () => ({
      candy: new THREE.MeshLambertMaterial({ color: "#ffffff" }),
      makroud: makroudMaterials(),
      bad: new THREE.MeshLambertMaterial({ vertexColors: true }),
      rare: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#202020" }),
      gold: new THREE.MeshStandardMaterial({
        color: "#ffcf3f",
        metalness: 1,
        roughness: 0.2,
        emissive: "#ffa000",
        emissiveIntensity: 0.45,
      }),
      halo: new THREE.MeshBasicMaterial({
        map: haloTexture(),
        color: "#ffd84a",
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    }),
    []
  );
  const haloGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);

  // מתכת בלי סביבה להשתקף בה יוצאת חומה-כהה. סביבה קטנה לחומר הזהב
  // בלבד (לא scene.environment — זה היה משנה גם את סבא ואת החצר)
  useEffect(() => attachShine(gl, mats.gold, 1.6), [gl, mats.gold]);
  // הברק הלח של ממרח התמרים — אותה סביבה, חלשה (הבצק מחוספס ולא מושפע)
  useEffect(() => attachShine(gl, mats.makroud[0], 0.08), [gl, mats.makroud]);

  const tmp = useMemo(
    () => ({ p: { x: 0, y: 0, z: 0 }, o: new THREE.Object3D() }),
    []
  );

  useFrame((_, rawDt) => {
    const g = game.current;
    const dt = Math.min(rawDt, 0.05);
    if (phase === "playing" && !g.over) {
      tick(g, dt, input.current, {
        halfW,
        halfRange,
        tmp,
        grandpa: grandpa.current,
        grandma: grandma.current,
        grandmaReady: grandmaReady.current,
        totalBefore: totalBefore.current,
        onHud,
        onOver,
      });
    }
    // סבתא נכנסת/יוצאת בזמן אמיתי **לא מקוצץ** (עד 0.25): ה-mixer של
    // האנימציה מתקדם ב-delta המלא, ובמכשיר שמגמגם הכיווץ היה מתחיל באמצע הקפיצה
    if (grandmaGroup.current) drawGrandma(g, phase === "paused" ? 0 : Math.min(rawDt, 0.25), grandmaGroup.current);
    draw(
      g,
      dt,
      tmp,
      basket.current,
      {
        candy: candyMesh.current,
        makroud: makroudMesh.current,
        bad: badMesh.current,
        bomb: bombMesh.current,
        heart: heartMesh.current,
        slow: slowMesh.current,
        gold: goldMesh.current,
        halo: haloMesh.current,
      },
      camera
    );
  });

  // instanceColor נוצר רק בקריאה הראשונה ל-setColorAt; יוצרים מראש
  // כדי שהחומר יקומפל פעם אחת עם צבעי מופעים
  useLayoutEffect(() => {
    const m = candyMesh.current;
    if (!m) return;
    const white = new THREE.Color("#ffffff");
    for (let i = 0; i < MAX_CANDIES; i++) m.setColorAt(i, white);
    m.count = 0;
  }, []);

  return (
    <>
      <hemisphereLight args={["#fff6e0", "#5d8a3a", 1.5]} />
      <directionalLight position={[3, 6, 5]} intensity={1.6} />

      <WorldBackdrop index={world} />

      <group position={[GRANDPA_POS.x, GRANDPA_POS.y, GRANDPA_POS.z]} scale={GRANDPA_SCALE}>
        <BlobShadow radius={0.55} />
        <Grandpa ref={grandpa} hat={hat} onStatus={onGrandpa} />
        {grandpaLoading ? <GrandpaLoadingLabel /> : null}
      </group>

      {/* סבתא — מוסתרת עד שהיא מגיעה; המיקום והקנה נקבעים ב-draw */}
      <group
        ref={grandmaGroup}
        position={[GRANDMA_POS.x, GRANDMA_POS.y, GRANDMA_POS.z]}
        rotation={[0, GRANDMA_ROTATION_Y, 0]}
        scale={GRANDPA_SCALE}
        visible={false}
      >
        <BlobShadow radius={0.45} />
        <Grandma
          ref={grandma}
          onStatus={(st) => {
            grandmaReady.current = st === "ready";
          }}
        />
      </group>

      <group ref={basket} position={[0, CATCH_Y - 0.2, CATCH_Z]}>
        <Basket />
      </group>

      <instancedMesh ref={candyMesh} args={[geo.candy, mats.candy, MAX_CANDIES]} frustumCulled={false} />
      <instancedMesh
        ref={makroudMesh}
        args={[geo.makroud, mats.makroud, MAX_MAKROUD]}
        frustumCulled={false}
      />
      <instancedMesh ref={badMesh} args={[geo.bad, mats.bad, MAX_BAD]} frustumCulled={false} />
      <instancedMesh ref={bombMesh} args={[geo.bomb, mats.bad, MAX_RARE]} frustumCulled={false} />
      <instancedMesh ref={heartMesh} args={[geo.heart, mats.rare, MAX_RARE]} frustumCulled={false} />
      <instancedMesh ref={slowMesh} args={[geo.slow, mats.rare, MAX_RARE]} frustumCulled={false} />
      <instancedMesh ref={goldMesh} args={[geo.candy, mats.gold, MAX_GOLD]} frustumCulled={false} />
      <instancedMesh
        ref={haloMesh}
        args={[haloGeo, mats.halo, MAX_GOLD]}
        frustumCulled={false}
        renderOrder={2}
      />
    </>
  );
}

type Meshes = Record<
  "candy" | "makroud" | "bad" | "bomb" | "heart" | "slow" | "gold" | "halo",
  THREE.InstancedMesh | null
>;

type Tmp = { p: { x: number; y: number; z: number }; o: THREE.Object3D };

/** כל מה שבאוויר (או עוד ביד של סבא) ושהסל צריך לתפוס או לעקוף */
function landingsOf(g: Game): Landing[] {
  const out: Landing[] = [];
  for (const p of g.pending) {
    const role = roleOf(p.th.kind);
    if (role) out.push({ t: p.landAt, x: p.th.targetX, role });
  }
  for (const it of g.items) {
    const role = roleOf(it.kind);
    if (role && !it.resolved) out.push({ t: it.landAt, x: it.th.targetX, role });
  }
  return out;
}

/**
 * זריקה (או כפולה) עם יעד הוגן. מחזיר false אם לראשונה לא נמצא יעד —
 * ואז היא נדחית קצת. השנייה בכפולה פשוט מוותרת.
 */
function throwNow(
  g: Game,
  ctx: { halfRange: number; grandpa: GrandpaHandle | null; grandma: GrandpaHandle | null }
) {
  const d = difficultyAt(g.sim);
  // ציר זריקות אחד: כשסבתא שם הזריקות מתחלפות ביניהם — לא מוכפלות
  const by = nextThrower(g.boss);
  const count = Math.random() < d.doubleChance ? 2 : 1;
  const bounds = { min: -ctx.halfRange - 0.2, max: ctx.halfRange + 0.2 };
  let thrown = 0;
  for (let k = 0; k < count; k++) {
    const th = rollThrow(d, ctx.halfRange, g.lastTargetX, g.lives);
    const at = g.sim + WINDUP + k * DOUBLE_GAP;
    const landAt = at + th.flight;
    const role = roleOf(th.kind);
    if (role) {
      const cands = targetCandidates(th.targetX, ctx.halfRange, FAIRNESS.attempts);
      const x = pickFairTarget(cands, role, landAt, landingsOf(g), g.basketX, g.sim, FAIRNESS, bounds);
      if (x === null) break;
      th.targetX = x;
    }
    g.pending.push({ at, th, landAt, by });
    g.lastTargetX = th.targetX;
    thrown++;
  }
  if (thrown) (by === "grandma" ? ctx.grandma : ctx.grandpa)?.play("throw");
  return thrown > 0;
}

/** צעד אחד של המשחק — מחוץ לרכיב, כי הוא משנה את המצב במקום */
function tick(
  g: Game,
  dt: number,
  inp: InputState,
  ctx: {
    halfW: number;
    halfRange: number;
    tmp: Tmp;
    grandpa: GrandpaHandle | null;
    grandma: GrandpaHandle | null;
    grandmaReady: boolean;
    totalBefore: number;
    onHud: (hud: Hud) => void;
    onOver: (result: GameResult) => void;
  }
) {
  // ── הסל (זמן אמיתי — שעון ההאטה לא מאט אותו) ──
  const maxStep = BASKET_MAX_SPEED * dt;
  if (inp.left || inp.right) {
    g.basketX += ((inp.right ? 1 : 0) - (inp.left ? 1 : 0)) * maxStep;
  } else if (inp.pointerX !== null) {
    const target = inp.pointerX * ctx.halfW;
    const step = (target - g.basketX) * (1 - Math.exp(-28 * dt));
    g.basketX += THREE.MathUtils.clamp(step, -maxStep, maxStep);
  }
  g.basketX = THREE.MathUtils.clamp(g.basketX, -ctx.halfRange - 0.2, ctx.halfRange + 0.2);

  // ── שעונים ──
  g.t += dt;
  const slow = g.t < g.slowUntil;
  const simDt = slow ? dt * SLOW_TIME.rate : dt;
  g.sim += simDt;
  let hudDirty = false;

  // ── סבתא: מגיעה, זורקת, הולכת ──
  const busy = g.pending.some((p) => p.by === "grandma");
  const changed = stepBoss(g.boss, g.sim, GRANDMA, { ready: ctx.grandmaReady, busy });
  if (changed) {
    hudDirty = true;
    if (changed === "enter") {
      g.show = { mode: "in", age: 0 };
      ctx.grandma?.play("happy");
    } else if (changed === "active") {
      ctx.grandma?.play("idle");
    } else if (changed === "exit") {
      g.show = { mode: "out", age: 0 };
      ctx.grandma?.play("celebrate");
    }
  }

  // ── זריקות ──
  if (g.sim >= g.nextThrow) {
    const d = difficultyAt(g.sim);
    if (d.level !== g.level) {
      g.level = d.level;
      hudDirty = true;
    }
    g.nextThrow = throwNow(g, ctx)
      ? g.sim + d.interval * bossIntervalFactor(g.boss, GRANDMA) * (0.85 + Math.random() * 0.3)
      : g.sim + FAIRNESS.retryDelay;
  }

  for (let i = g.pending.length - 1; i >= 0; i--) {
    const p = g.pending[i];
    if (g.sim < p.at) continue;
    g.pending.splice(i, 1);
    // היד האמיתית של סבא (.glb), אם הוא יודע איפה היא; אחרת RELEASE_POS
    const from = { x: 0, y: 0, z: 0 };
    const hand = p.by === "grandma" ? ctx.grandma : ctx.grandpa;
    if (hand?.releasePoint?.(from)) p.th.from = from;
    else if (p.by === "grandma") p.th.from = GRANDMA_FALLBACK_RELEASE;
    const color =
      p.th.kind === "candy" && p.by !== "grandma"
        ? new THREE.Color(CANDY_COLORS[Math.floor(Math.random() * CANDY_COLORS.length)])
        : WHITE; // לשאר (ולמקרוד) יש חומר/צבעים משלהם
    g.items.push({
      kind: p.th.kind,
      th: p.th,
      // מה שכבר עבר מאז רגע השחרור (הלולאה למטה מוסיפה את הפריים הזה)
      age: Math.max(0, g.sim - p.at - simDt),
      landAt: p.landAt,
      by: p.by,
      color,
      resolved: false,
      dead: false,
    });
  }

  // ── מעוף, תפיסה, פספוס ──
  for (const it of g.items) {
    it.age += simDt;
    const u = it.age / it.th.flight;
    pathAt(it.th, u, ctx.tmp.p);
    if (!it.resolved && u >= 1) {
      it.resolved = true;
      if (isCaught(ctx.tmp.p.x, g.basketX)) {
        it.dead = true;
        g.bounce = 1;
        hudDirty = true;
        catchItem(g, it, ctx);
      }
    }
    // נפל לדשא — רק סוכריה שחייבים לתפוס עולה לב
    if (!it.dead && it.resolved && ctx.tmp.p.y <= 0.08) {
      it.dead = true;
      if (roleOf(it.kind) === "catch") {
        loseLife(g, ctx.grandpa);
        hudDirty = true;
      }
    }
  }
  g.items = g.items.filter((it) => !it.dead);

  const slowNow = g.t < g.slowUntil;
  if (slowNow !== g.slowShown) {
    g.slowShown = slowNow;
    hudDirty = true;
  }

  if (hudDirty) {
    ctx.onHud({
      score: g.score,
      lives: g.lives,
      level: g.level,
      caught: g.caught,
      slow: slowNow,
      grandma: bossPresent(g.boss),
      bonus: g.bonus,
    });
  }
  if (g.lives <= 0 && !g.over) {
    g.over = true;
    // סוף המשחק: כובע חדש = סבא שמח תמיד. אחרת לפי התוצאה / שיא אישי
    const prevBest = recordLocalBest(g.score);
    const newHat = hatsUnlockedBetween(ctx.totalBefore, ctx.totalBefore + g.score).length > 0;
    const mood = newHat ? "happy" : endingMood(g.score, prevBest);
    ctx.grandpa?.play(mood, { hold: true });
    // סבתא שעוד על המסך נשארת ליד סבא, באותו מצב רוח, עד הסיבוב הבא
    if (g.show.mode === "in" || g.show.mode === "on") ctx.grandma?.play(mood, { hold: true });
    g.items = [];
    g.pending = [];
    ctx.onOver({ score: g.score, caught: g.caught, durationMs: Math.round(g.t * 1000) });
  }
}

function catchItem(
  g: Game,
  it: Item,
  ctx: { grandpa: GrandpaHandle | null; totalBefore: number }
) {
  const kind = it.kind;
  switch (kind) {
    case "bad":
    case "bomb":
      loseLife(g, ctx.grandpa);
      return;
    case "heart":
      g.lives = Math.min(MAX_LIVES, g.lives + 1);
      ctx.grandpa?.play("celebrate");
      return;
    case "slow":
      g.slowUntil = g.t + SLOW_TIME.seconds;
      return;
    default: {
      const before = g.score;
      const pts = pointsFor(kind, it.by === "grandma");
      g.score += pts;
      if (pts > POINTS[kind]) g.bonus += 1;
      g.caught += 1;
      g.streak += 1;
      const hat =
        hatsUnlockedBetween(ctx.totalBefore + before, ctx.totalBefore + g.score).length > 0;
      if (kind === "gold" || hat || g.streak % 10 === 0) ctx.grandpa?.play("celebrate");
    }
  }
}

/** כתיבת המצב לסל ולמופעים */
function draw(
  g: Game,
  dt: number,
  tmp: Tmp,
  basket: THREE.Group | null,
  m: Meshes,
  camera: THREE.Camera
) {
  if (basket) {
    g.bounce = Math.max(0, g.bounce - dt * 5);
    basket.position.x = g.basketX;
    const s = 1 + Math.sin(g.bounce * Math.PI) * 0.12;
    basket.scale.set(s, 2 - s, s);
  }

  const n = { candy: 0, makroud: 0, bad: 0, bomb: 0, heart: 0, slow: 0, gold: 0 };
  const cap = {
    candy: MAX_CANDIES,
    makroud: MAX_MAKROUD,
    bad: MAX_BAD,
    bomb: MAX_RARE,
    heart: MAX_RARE,
    slow: MAX_RARE,
    gold: MAX_GOLD,
  };
  const o = tmp.o;
  for (const it of g.items) {
    pathAt(it.th, it.age / it.th.flight, tmp.p);
    o.position.set(tmp.p.x, tmp.p.y, tmp.p.z);
    // הפריט הרגיל של סבתא הוא מקרוד — אותו מסלול, אותו ניקוד, רק הצורה
    const k = it.kind === "candy" && it.by === "grandma" ? "makroud" : it.kind;
    if (k === "makroud") {
      // מסתובב במישור של פני החתך ומתנדנד מעט — הספירלה פונה לשחקן כמעט תמיד
      o.rotation.set(-0.3 + Math.sin(it.age * 3.1) * 0.4, Math.sin(it.age * 2.3) * 0.5, it.age * it.th.spin * 0.5);
      o.scale.setScalar(1);
    } else if (it.kind === "heart" || it.kind === "slow") {
      // לב ושעון פונים למצלמה ומתנדנדים — שיהיה ברור מה הם
      o.rotation.set(0, Math.sin(it.age * 4) * 0.5, Math.sin(it.age * 3) * 0.15);
      o.scale.setScalar(1 + Math.sin(it.age * 10) * 0.08);
    } else {
      o.rotation.set(it.age * it.th.spin * 0.4, it.age * it.th.spin, 0);
      o.scale.setScalar(it.kind === "gold" ? GOLD_SCALE : 1);
    }
    o.updateMatrix();
    if (n[k] >= cap[k]) continue;
    if (k === "gold") {
      m.gold?.setMatrixAt(n.gold, o.matrix);
      // הילה: מול המצלמה תמיד, פועמת ומסתובבת לאט — הקרניים "מנצנצות"
      const pulse = 1 + Math.sin(it.age * 9) * 0.12;
      o.quaternion.copy(camera.quaternion);
      o.rotateZ(it.age * 1.6);
      o.scale.setScalar(1.05 * pulse);
      o.updateMatrix();
      m.halo?.setMatrixAt(n.gold, o.matrix);
    } else {
      m[k]?.setMatrixAt(n[k], o.matrix);
      if (k === "candy") m.candy?.setColorAt(n.candy, it.color);
    }
    n[k]++;
  }
  for (const k of ["candy", "makroud", "bad", "bomb", "heart", "slow", "gold"] as const) {
    const mesh = m[k];
    if (!mesh) continue;
    mesh.count = n[k];
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  if (m.halo) {
    m.halo.count = n.gold;
    m.halo.instanceMatrix.needsUpdate = true;
  }
}

/** הכניסה: מחליקה מהצד ו"קופצת" לגודל מלא */
const GRANDMA_IN = 0.6;
/** היציאה: קופצת משמחה (celebrate), ובסוף הקפיצה מתכווצת החוצה */
const GRANDMA_OUT = { shrinkAt: 1.55, shrink: 0.4 };
/** אם אין לה יד (לא אמור לקרות — היא מגיעה רק כשהדגם מוכן) */
const GRANDMA_FALLBACK_RELEASE = {
  x: GRANDMA_POS.x - 0.45,
  y: 2.2,
  z: GRANDMA_POS.z + 0.4,
} as const;

function drawGrandma(g: Game, dt: number, grp: THREE.Group) {
  const sh = g.show;
  sh.age += dt;
  let k = 1;
  let slide = 0;
  if (sh.mode === "in") {
    const u = Math.min(1, sh.age / GRANDMA_IN);
    k = 0.35 + 0.65 * easeOutBack(u);
    slide = (1 - easeOutCubic(u)) * 1.3;
    if (u >= 1) sh.mode = "on";
  } else if (sh.mode === "out") {
    const u = (sh.age - GRANDMA_OUT.shrinkAt) / GRANDMA_OUT.shrink;
    if (u >= 1) sh.mode = "hidden";
    else if (u > 0) {
      k = 1 - easeInCubic(u) * 0.99;
      slide = easeInCubic(u) * 0.9;
    }
  }
  grp.visible = sh.mode !== "hidden";
  if (!grp.visible) return;
  grp.position.x = GRANDMA_POS.x + slide;
  grp.scale.setScalar(GRANDPA_SCALE * k);
}

const easeOutCubic = (u: number) => 1 - (1 - u) ** 3;
const easeInCubic = (u: number) => u ** 3;
function easeOutBack(u: number) {
  const c = 1.7;
  return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
}

/** סביבה קטנה להשתקפות של מתכת (וברק הממרח במקרוד). מחוץ לרכיב — היא משנה את החומר במקום */
function attachShine(gl: THREE.WebGLRenderer, mat: THREE.MeshStandardMaterial, intensity: number) {
  const pmrem = new THREE.PMREMGenerator(gl);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  mat.envMap = env;
  mat.envMapIntensity = intensity;
  mat.needsUpdate = true;
  room.dispose();
  pmrem.dispose();
  return () => env.dispose();
}

/** הילת הזהב: זוהר רך במרכז + ארבע קרני כוכב. מצויר פעם אחת על canvas */
function haloTexture() {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  const r = S / 2;
  const glow = x.createRadialGradient(r, r, 0, r, r, r);
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.18, "rgba(255,236,150,0.95)");
  glow.addColorStop(0.45, "rgba(255,190,40,0.45)");
  glow.addColorStop(1, "rgba(255,160,0,0)");
  x.fillStyle = glow;
  x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = "lighter";
  for (let i = 0; i < 4; i++) {
    x.save();
    x.translate(r, r);
    x.rotate((i * Math.PI) / 4);
    const ray = x.createLinearGradient(-r, 0, r, 0);
    ray.addColorStop(0, "rgba(255,230,140,0)");
    ray.addColorStop(0.5, i % 2 ? "rgba(255,240,180,0.55)" : "rgba(255,250,220,0.9)");
    ray.addColorStop(1, "rgba(255,230,140,0)");
    x.fillStyle = ray;
    x.beginPath();
    x.moveTo(-r, 0);
    x.lineTo(0, i % 2 ? -2 : -3.5);
    x.lineTo(r, 0);
    x.lineTo(0, i % 2 ? 2 : 3.5);
    x.closePath();
    x.fill();
    x.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loseLife(g: Game, grandpa: GrandpaHandle | null) {
  g.lives = Math.max(0, g.lives - 1);
  g.streak = 0;
  grandpa?.play("sad");
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(60);
    } catch {
      // לא נתמך — לא נורא
    }
  }
}

// ── גאומטריות ממוזגות: מופע = קריאת ציור אחת ─────────────────────

/** סוכריה עטופה: כדור ושני "פפיונים" של נייר */
function candyGeometry() {
  const ball = new THREE.SphereGeometry(0.13, 14, 10);
  const wrapA = new THREE.ConeGeometry(0.085, 0.13, 8);
  wrapA.rotateZ(Math.PI / 2);
  wrapA.translate(0.19, 0, 0);
  const wrapB = new THREE.ConeGeometry(0.085, 0.13, 8);
  wrapB.rotateZ(-Math.PI / 2);
  wrapB.translate(-0.19, 0, 0);
  const merged = mergeGeometries([ball, wrapA, wrapB])!;
  [ball, wrapA, wrapB].forEach((g) => g.dispose());
  return merged;
}

/** ברוקולי — מה שסבא "מתבלבל" וזורק. לא לתפוס! */
function broccoliGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return g;
  };
  const stalk = new THREE.CylinderGeometry(0.05, 0.07, 0.2, 8);
  stalk.translate(0, -0.1, 0);
  parts.push(paint(stalk, "#9ccc65"));
  for (const [x, y, z, r] of [
    [0, 0.07, 0, 0.11],
    [0.09, 0.03, 0.02, 0.085],
    [-0.09, 0.03, -0.02, 0.085],
    [0.02, 0.04, 0.09, 0.08],
    [-0.02, 0.04, -0.09, 0.08],
  ]) {
    const s = new THREE.IcosahedronGeometry(r, 1);
    s.translate(x, y, z);
    // אחידות בין הגאומטריות לפני המיזוג
    parts.push(paint(s.index ? s.toNonIndexed() : s, "#2e7d32"));
  }
  const nonIndexed = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  return mergeGeometries(nonIndexed)!;
}

function paint(g: THREE.BufferGeometry, hex: string) {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  // uv לא בכל הגאומטריות — mergeGeometries דורש אותן תכונות בכולן
  geo.deleteAttribute("uv");
  return geo;
}

/** פצצה: כדור שחור, פתיל ונצנוץ — לא תופסים! */
function bombGeometry() {
  const ball = new THREE.SphereGeometry(0.17, 14, 10);
  const cap = new THREE.CylinderGeometry(0.06, 0.07, 0.06, 8);
  cap.translate(0, 0.18, 0);
  const fuse = new THREE.CylinderGeometry(0.018, 0.018, 0.12, 5);
  fuse.rotateZ(-0.5);
  fuse.translate(0.03, 0.25, 0);
  const spark = new THREE.IcosahedronGeometry(0.05, 0);
  spark.translate(0.065, 0.31, 0);
  const shine = new THREE.SphereGeometry(0.04, 6, 4);
  shine.translate(-0.07, 0.07, 0.12);
  return mergeGeometries([
    paint(ball, "#22242b"),
    paint(cap, "#5b5f6b"),
    paint(fuse, "#c08a4a"),
    paint(spark, "#ffcc00"),
    paint(shine, "#6c7080"),
  ])!;
}

/** לב: +לב אחד (עד התקרה). פונה למצלמה */
function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.17);
  s.bezierCurveTo(-0.05, -0.12, -0.2, -0.04, -0.2, 0.06);
  s.bezierCurveTo(-0.2, 0.15, -0.12, 0.2, -0.06, 0.2);
  s.bezierCurveTo(-0.02, 0.2, 0, 0.17, 0, 0.14);
  s.bezierCurveTo(0, 0.17, 0.02, 0.2, 0.06, 0.2);
  s.bezierCurveTo(0.12, 0.2, 0.2, 0.15, 0.2, 0.06);
  s.bezierCurveTo(0.2, -0.04, 0.05, -0.12, 0, -0.17);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 3,
    curveSegments: 10,
  });
  g.translate(0, 0, -0.035);
  g.scale(1.25, 1.25, 1.25);
  return mergeGeometries([paint(g, "#ff2d55")])!;
}

/** שעון האטה: שעון מעורר כחול — הכל לאט לכמה שניות */
function clockGeometry() {
  const body = new THREE.CylinderGeometry(0.19, 0.19, 0.08, 20);
  body.rotateX(Math.PI / 2);
  const face = new THREE.CircleGeometry(0.15, 20);
  face.translate(0, 0, 0.041);
  const back = new THREE.CircleGeometry(0.15, 20);
  back.rotateY(Math.PI);
  back.translate(0, 0, -0.041);
  const hour = new THREE.BoxGeometry(0.02, 0.08, 0.01);
  hour.translate(0, 0.04, 0.047);
  const minute = new THREE.BoxGeometry(0.11, 0.018, 0.01);
  minute.translate(0.05, 0, 0.047);
  const bells = [-1, 1].map((side) => {
    const b = new THREE.SphereGeometry(0.07, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    b.rotateZ(side * -0.6);
    b.translate(side * 0.13, 0.17, 0);
    return paint(b, "#ffd400");
  });
  return mergeGeometries([
    paint(body, "#2e86de"),
    paint(face, "#ffffff"),
    paint(back, "#ffffff"),
    paint(hour, "#1d1d22"),
    paint(minute, "#1d1d22"),
    ...bells,
  ])!;
}

// ── תפאורה ─────────────────────────────────────────────────────

function BlobShadow({ radius }: { radius: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
      <circleGeometry args={[radius, 24]} />
      <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
    </mesh>
  );
}

function Basket() {
  return (
    <group>
      <mesh position={[0, 0, 0]}>
        <cylinderGeometry args={[0.46, 0.34, 0.36, 18, 1, true]} />
        <meshLambertMaterial color="#c68642" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.18, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.34, 18]} />
        <meshLambertMaterial color="#8d5524" />
      </mesh>
      <mesh position={[0, 0.18, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.46, 0.04, 6, 24]} />
        <meshLambertMaterial color="#8d5524" />
      </mesh>
      {/* פס אדום — הצבע של המירוץ */}
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.415, 0.395, 0.07, 18, 1, true]} />
        <meshLambertMaterial color="#e4002b" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -CATCH_Y + 0.21, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.45, 20]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.16} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * "טוען את סבא…" במקום שבו סבא יעמוד. ⚠️ לא דמות — סבא-הפרימיטיבים
 * הוא גיבוי לשגיאה בלבד (grandpa.tsx). `zIndexRange` נמוך כדי שמסך
 * הפתיחה (שבא אחרי הקנבס ב-DOM) יכסה את התווית ולא להפך.
 */
function GrandpaLoadingLabel() {
  return (
    // ⚠️ `left: 0`: בלי מיקום מפורש העטיפה נצמדת בעמוד RTL לקצה הימני
    // (ה-static position), וה-`center` של drei מזיז אותה חצי רוחב שמאלה
    <Html
      position={[0, 1.15, 0]}
      center
      zIndexRange={[1, 0]}
      pointerEvents="none"
      style={{ left: 0 }}
    >
      <div
        role="status"
        dir="rtl"
        className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-surface/85 px-3 py-1 text-xs font-bold text-ink shadow-card backdrop-blur-sm"
      >
        <span
          aria-hidden
          className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
        טוען את סבא…
      </div>
    </Html>
  );
}
