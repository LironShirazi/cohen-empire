"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  CATCH_Y,
  CATCH_Z,
  GRANDPA_POS,
  GRANDPA_SCALE,
  POINTS,
  endingMood,
  START_LIVES,
  WINDUP,
  difficultyAt,
  isCaught,
  pathAt,
  rollThrow,
  type Throw,
} from "@/lib/candy-engine";
import { recordLocalBest } from "@/lib/candy-scores";
import { Grandpa } from "./grandpa";
import type { GrandpaHandle } from "./grandpa-config";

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

export type Hud = { score: number; lives: number; level: number; caught: number };

export type GameResult = { score: number; caught: number; durationMs: number };

/** קלט מה-DOM: אצבע/עכבר (NDC של x, או null) ומקשים */
export type InputState = { pointerX: number | null; left: boolean; right: boolean };

const MAX_CANDIES = 40;
const MAX_BAD = 12;
const CANDY_COLORS = ["#e4002b", "#ffd400", "#2e86de", "#1fa363", "#ff7ab6", "#a259ff", "#ff8c1a"];
const GOLD = new THREE.Color("#ffc61a");
const BASKET_SPEED = 7;

type Item = {
  kind: Throw["kind"];
  th: Throw;
  age: number;
  color: THREE.Color;
  /** הוכרע במישור התפיסה (נתפס/פוספס) */
  resolved: boolean;
  dead: boolean;
};

type Game = {
  t: number;
  nextThrow: number;
  lastTargetX: number;
  pending: { at: number; th: Throw }[];
  items: Item[];
  score: number;
  caught: number;
  lives: number;
  streak: number;
  level: number;
  over: boolean;
  basketX: number;
  bounce: number;
};

function freshGame(): Game {
  return {
    t: 0,
    nextThrow: 0.8,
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
  };
}

export function CandyScene({
  runId,
  phase,
  input,
  onHud,
  onOver,
}: {
  runId: number;
  phase: Phase;
  input: RefObject<InputState>;
  onHud: (hud: Hud) => void;
  onOver: (result: GameResult) => void;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const game = useRef<Game>(freshGame());
  const grandpa = useRef<GrandpaHandle>(null);
  const basket = useRef<THREE.Group>(null);
  const candyMesh = useRef<THREE.InstancedMesh>(null);
  const badMesh = useRef<THREE.InstancedMesh>(null);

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
    onHud({ score: 0, lives: START_LIVES, level: 1, caught: 0 });
  }, [runId, onHud]);

  const geo = useMemo(() => ({ candy: candyGeometry(), bad: broccoliGeometry() }), []);
  const mats = useMemo(
    () => ({
      candy: new THREE.MeshLambertMaterial({ color: "#ffffff" }),
      bad: new THREE.MeshLambertMaterial({ vertexColors: true }),
    }),
    []
  );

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
        onHud,
        onOver,
      });
    }
    draw(g, dt, tmp, basket.current, candyMesh.current, badMesh.current);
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

      <Yard />

      <group position={[GRANDPA_POS.x, GRANDPA_POS.y, GRANDPA_POS.z]} scale={GRANDPA_SCALE}>
        <BlobShadow radius={0.55} />
        <Grandpa ref={grandpa} />
      </group>

      <group ref={basket} position={[0, CATCH_Y - 0.2, CATCH_Z]}>
        <Basket />
      </group>

      <instancedMesh
        ref={candyMesh}
        args={[geo.candy, mats.candy, MAX_CANDIES]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={badMesh}
        args={[geo.bad, mats.bad, MAX_BAD]}
        frustumCulled={false}
      />
    </>
  );
}


type Tmp = { p: { x: number; y: number; z: number }; o: THREE.Object3D };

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
    onHud: (hud: Hud) => void;
    onOver: (result: GameResult) => void;
  }
) {
  // ── הסל ──
  if (inp.left || inp.right) {
    g.basketX += ((inp.right ? 1 : 0) - (inp.left ? 1 : 0)) * BASKET_SPEED * dt;
  } else if (inp.pointerX !== null) {
    const target = inp.pointerX * ctx.halfW;
    g.basketX += (target - g.basketX) * (1 - Math.exp(-28 * dt));
  }
  g.basketX = THREE.MathUtils.clamp(g.basketX, -ctx.halfRange - 0.2, ctx.halfRange + 0.2);

  // ── זריקות ──
  g.t += dt;
  let hudDirty = false;
  if (g.t >= g.nextThrow) {
    const d = difficultyAt(g.t);
    if (d.level !== g.level) {
      g.level = d.level;
      hudDirty = true;
    }
    ctx.grandpa?.play("throw");
    const first = rollThrow(d, ctx.halfRange, g.lastTargetX);
    g.pending.push({ at: g.t + WINDUP, th: first });
    g.lastTargetX = first.targetX;
    if (Math.random() < d.doubleChance) {
      const second = rollThrow(d, ctx.halfRange, -first.targetX * 0.5);
      g.pending.push({ at: g.t + WINDUP + 0.18, th: second });
    }
    g.nextThrow = g.t + d.interval * (0.85 + Math.random() * 0.3);
  }

  for (let i = g.pending.length - 1; i >= 0; i--) {
    const p = g.pending[i];
    if (g.t < p.at) continue;
    g.pending.splice(i, 1);
    // היד האמיתית של סבא (.glb), אם הוא יודע איפה היא; אחרת RELEASE_POS
    const from = { x: 0, y: 0, z: 0 };
    if (ctx.grandpa?.releasePoint?.(from)) p.th.from = from;
    const color =
      p.th.kind === "gold"
        ? GOLD
        : new THREE.Color(CANDY_COLORS[Math.floor(Math.random() * CANDY_COLORS.length)]);
    g.items.push({ kind: p.th.kind, th: p.th, age: 0, color, resolved: false, dead: false });
  }

  // ── מעוף, תפיסה, פספוס ──
  for (const it of g.items) {
    it.age += dt;
    const u = it.age / it.th.flight;
    pathAt(it.th, u, ctx.tmp.p);
    if (!it.resolved && u >= 1) {
      it.resolved = true;
      if (isCaught(ctx.tmp.p.x, g.basketX)) {
        it.dead = true;
        g.bounce = 1;
        hudDirty = true;
        if (it.kind === "bad") {
          loseLife(g, ctx.grandpa);
        } else {
          g.score += POINTS[it.kind];
          g.caught += 1;
          g.streak += 1;
          if (it.kind === "gold" || g.streak % 10 === 0) ctx.grandpa?.play("celebrate");
        }
      }
    }
    // נפל לדשא
    if (!it.dead && it.resolved && ctx.tmp.p.y <= 0.08) {
      it.dead = true;
      if (it.kind !== "bad") {
        loseLife(g, ctx.grandpa);
        hudDirty = true;
      }
    }
  }
  g.items = g.items.filter((it) => !it.dead);

  if (hudDirty) {
    ctx.onHud({ score: g.score, lives: g.lives, level: g.level, caught: g.caught });
  }
  if (g.lives <= 0 && !g.over) {
    g.over = true;
    // סוף המשחק: סבא נשאר שמח (תוצאה טובה / שיא אישי) או עצוב עד הסיבוב הבא
    ctx.grandpa?.play(endingMood(g.score, recordLocalBest(g.score)), { hold: true });
    g.items = [];
    g.pending = [];
    ctx.onOver({ score: g.score, caught: g.caught, durationMs: Math.round(g.t * 1000) });
  }
}

/** כתיבת המצב לסל ולמופעים */
function draw(
  g: Game,
  dt: number,
  tmp: Tmp,
  basket: THREE.Group | null,
  candyMesh: THREE.InstancedMesh | null,
  badMesh: THREE.InstancedMesh | null
) {
  if (basket) {
    g.bounce = Math.max(0, g.bounce - dt * 5);
    basket.position.x = g.basketX;
    const s = 1 + Math.sin(g.bounce * Math.PI) * 0.12;
    basket.scale.set(s, 2 - s, s);
  }

  let nc = 0;
  let nb = 0;
  const o = tmp.o;
  for (const it of g.items) {
    pathAt(it.th, it.age / it.th.flight, tmp.p);
    o.position.set(tmp.p.x, tmp.p.y, tmp.p.z);
    o.rotation.set(it.age * it.th.spin * 0.4, it.age * it.th.spin, 0);
    o.scale.setScalar(it.kind === "gold" ? 1.3 : 1);
    o.updateMatrix();
    if (it.kind === "bad") {
      if (nb < MAX_BAD) badMesh?.setMatrixAt(nb++, o.matrix);
    } else if (nc < MAX_CANDIES) {
      candyMesh?.setMatrixAt(nc, o.matrix);
      candyMesh?.setColorAt(nc, it.color);
      nc++;
    }
  }
  if (candyMesh) {
    candyMesh.count = nc;
    candyMesh.instanceMatrix.needsUpdate = true;
    if (candyMesh.instanceColor) candyMesh.instanceColor.needsUpdate = true;
  }
  if (badMesh) {
    badMesh.count = nb;
    badMesh.instanceMatrix.needsUpdate = true;
  }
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

/** חצר בית סבא: דשא, שביל, הבית, שני עצים ודגלים */
function Yard() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -4]}>
        <planeGeometry args={[40, 30]} />
        <meshLambertMaterial color="#8cc152" />
      </mesh>
      {/* השביל מהבית אל השחקן */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, -1.5]}>
        <planeGeometry args={[1.6, 8]} />
        <meshLambertMaterial color="#e8d5a9" />
      </mesh>

      {/* הבית */}
      <group position={[0, 0, -8]}>
        <mesh position={[0, 1.3, 0]}>
          <boxGeometry args={[5.2, 2.6, 2.4]} />
          <meshLambertMaterial color="#fcf8ef" />
        </mesh>
        <mesh position={[0, 3.25, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[3.9, 1.4, 4]} />
          <meshLambertMaterial color="#c0392b" />
        </mesh>
        <mesh position={[0, 0.8, 1.21]}>
          <planeGeometry args={[0.9, 1.6]} />
          <meshLambertMaterial color="#7a4a26" />
        </mesh>
        {[-1.6, 1.6].map((x) => (
          <mesh key={x} position={[x, 1.5, 1.21]}>
            <planeGeometry args={[0.9, 0.8]} />
            <meshLambertMaterial color="#9fd3f2" />
          </mesh>
        ))}
      </group>

      {/* עצים */}
      {[
        [-3.6, -5.5, 1],
        [3.8, -6, 1.2],
        [-2.6, -2.2, 0.7],
      ].map(([x, z, s]) => (
        <group key={`${x}`} position={[x, 0, z]} scale={s}>
          <mesh position={[0, 0.6, 0]}>
            <cylinderGeometry args={[0.12, 0.16, 1.2, 6]} />
            <meshLambertMaterial color="#7a4a26" />
          </mesh>
          <mesh position={[0, 1.6, 0]}>
            <icosahedronGeometry args={[0.85, 0]} />
            <meshLambertMaterial color="#4c9a2a" flatShading />
          </mesh>
        </group>
      ))}

      {/* דגלי ישראל — יום העצמאות */}
      {[-2.2, 2.2].map((x) => (
        <group key={x} position={[x, 0, -6.6]}>
          <mesh position={[0, 1.2, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 2.4, 6]} />
            <meshLambertMaterial color="#d9d9d9" />
          </mesh>
          <group position={[x < 0 ? 0.42 : -0.42, 2.1, 0]}>
            <mesh>
              <planeGeometry args={[0.8, 0.56]} />
              <meshLambertMaterial color="#ffffff" side={THREE.DoubleSide} />
            </mesh>
            {[0.2, -0.2].map((y) => (
              <mesh key={y} position={[0, y, 0.002]}>
                <planeGeometry args={[0.8, 0.07]} />
                <meshLambertMaterial color="#0038b8" side={THREE.DoubleSide} />
              </mesh>
            ))}
          </group>
        </group>
      ))}
    </group>
  );
}
