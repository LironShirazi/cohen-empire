"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { WORLDS, type WorldId } from "@/lib/candy-config";

/**
 * העולמות של המשחק (בסגנון Icy Tower: עולם חדש כל `WORLD_EVERY` סוכריות).
 *
 * כולם פרימיטיבים בלבד — בלי טקסטורות להוריד. השלטים והדגלים מצוירים
 * על canvas. רק העולם הנוכחי מורכב (חוץ מ-~1.2 ש׳ של מעבר), כך שמספר קריאות הציור לא גדל.
 * הקרקע והשביל באותו מקום בכל העולמות: המשחק עצמו לא זז, רק התפאורה.
 * השמיים הם רקע CSS מאחורי הקנבס (`WORLDS[].sky`, candy-game.tsx).
 * במעבר מורכבים לרגע שני עולמות: הישן דוהה ואז החדש עולה (`Fade`),
 * וצבע הקרקע זורם ביניהם — בלי הבזק, בלי קפיצת מצלמה.
 */
export function WorldBackdrop({ index }: { index: number }) {
  // הקרקע והשביל: רשת אחת לכל המשחק, והצבע זורם לעולם החדש (`lerpTo`).
  // שני מישורים חופפים היו מהבהבים (z-fighting) בזמן המעבר.
  const [ground] = useState(() => new THREE.MeshLambertMaterial({ color: worldOf(index).ground }));
  const [path] = useState(() => new THREE.MeshLambertMaterial({ color: PATH[worldOf(index).id] }));
  // עולם קודם שעוד נעלם — "התאמת state לשינוי prop" בזמן רינדור, בלי effect
  const [shown, setShown] = useState({ cur: index, prev: null as number | null, key: 0 });
  if (shown.cur !== index) setShown({ cur: index, prev: shown.cur, key: shown.key + 1 });
  const [timing] = useState(transitionTiming);

  useFrame((_, dt) => {
    const w = worldOf(shown.cur);
    const k = 1 - Math.exp(-Math.min(dt, 0.1) / timing.colorTau);
    lerpTo(ground, w.ground, k);
    lerpTo(path, PATH[w.id], k);
  });

  const onGone = useCallback(
    (key: number) => setShown((s) => (s.key === key ? { ...s, prev: null } : s)),
    []
  );

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -4]} material={ground}>
        <planeGeometry args={[40, 30]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, -1.5]} material={path}>
        <planeGeometry args={[1.6, 8]} />
      </mesh>
      {shown.prev !== null ? (
        <Fade key={`out-${shown.key}`} mode="out" timing={timing} onDone={() => onGone(shown.key)}>
          <Props index={shown.prev} />
        </Fade>
      ) : null}
      <Fade key={`in-${shown.key}`} mode={shown.key === 0 ? "still" : "in"} timing={timing}>
        <Props index={shown.cur} />
      </Fade>
    </group>
  );
}

function worldOf(index: number) {
  return WORLDS[index] ?? WORLDS[0];
}

function Props({ index }: { index: number }) {
  const id = worldOf(index).id;
  if (id === "home") return <Home />;
  if (id === "shul") return <Shul />;
  if (id === "grocery") return <Grocery />;
  if (id === "hyper") return <Hyper />;
  if (id === "field") return <Field />;
  return <Barn />;
}

/**
 * מעבר עולם (שניות): התפאורה הישנה דוהה, ואז החדשה עולה — **ברצף ולא
 * יחד**, כי שני בניינים חצי-שקופים זה מול זה נראים כמו כתם. הצבע של
 * הקרקע והשמיים (CSS, candy-game.tsx) זורם לאורך כל המעבר.
 * ב-`prefers-reduced-motion` אותו דבר, רק קצר.
 */
export const WORLD_FADE = { outEnd: 0.55, inStart: 0.45, inEnd: 1.25, colorTau: 0.3 };

function transitionTiming() {
  const reduce =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const f = reduce ? 0.4 : 1;
  return {
    outEnd: WORLD_FADE.outEnd * f,
    inStart: WORLD_FADE.inStart * f,
    inEnd: WORLD_FADE.inEnd * f,
    colorTau: WORLD_FADE.colorTau * f,
  };
}

type Timing = ReturnType<typeof transitionTiming>;

const TARGET = new THREE.Color();
// מחוץ לרכיב: ה-React Compiler (lint) אוסר לשנות בתוך הרכיב ערך מ-useState
function lerpTo(m: THREE.MeshLambertMaterial, hex: string, k: number) {
  m.color.lerp(TARGET.set(hex), k);
}

type FadeMat = { m: THREE.Material; opacity: number; transparent: boolean };

/**
 * עמעום של קבוצת רשתות שלמה דרך `opacity` של החומרים — בלי post-processing
 * ובלי שכבת מסך, כך שהסוכריות וסבא לא מושפעים כלל. בזמן המעבר החומרים
 * שקופים; בסוף הכניסה הם חוזרים בדיוק למה שהיו (אטומים).
 */
function Fade({
  mode,
  timing,
  onDone,
  children,
}: {
  mode: "in" | "out" | "still";
  timing: Timing;
  onDone?: () => void;
  children: React.ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const state = useRef<{ t: number; mats: FadeMat[] | null; done: boolean }>({
    t: 0,
    mats: null,
    done: mode === "still",
  });
  useFrame((_, dt) => {
    const s = state.current;
    const g = group.current;
    if (s.done || !g) return;
    s.t += Math.min(dt, 0.1);
    const a =
      mode === "out"
        ? 1 - smooth(s.t / timing.outEnd)
        : smooth((s.t - timing.inStart) / (timing.inEnd - timing.inStart));
    if (!s.mats) s.mats = collectMaterials(g);
    applyFade(g, s.mats, a);
    const finished = mode === "out" ? a <= 0 : a >= 1;
    if (finished) {
      s.done = true;
      if (mode === "in") restore(s.mats);
      onDone?.();
    }
  });
  return <group ref={group}>{children}</group>;
}

function smooth(x: number) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function collectMaterials(g: THREE.Object3D): FadeMat[] {
  const out: FadeMat[] = [];
  const seen = new Set<THREE.Material>();
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      out.push({ m: mat, opacity: mat.opacity, transparent: mat.transparent });
      mat.transparent = true;
      mat.needsUpdate = true;
    }
  });
  return out;
}

function applyFade(g: THREE.Object3D, mats: FadeMat[], a: number) {
  g.visible = a > 0.001;
  for (const f of mats) f.m.opacity = f.opacity * a;
}

function restore(mats: FadeMat[]) {
  for (const f of mats) {
    f.m.opacity = f.opacity;
    f.m.transparent = f.transparent;
    f.m.needsUpdate = true;
  }
}

const PATH: Record<WorldId, string> = {
  home: "#e8d5a9",
  shul: "#efe6d2",
  grocery: "#d6d1c6",
  hyper: "#c4c7c0",
  field: "#c9a46a",
  barn: "#c4a26a",
};

const L = ({ color }: { color: string }) => <meshLambertMaterial color={color} />;

function Tree({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh position={[0, 0.6, 0]}>
        <cylinderGeometry args={[0.12, 0.16, 1.2, 6]} />
        <L color="#7a4a26" />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <icosahedronGeometry args={[0.85, 0]} />
        <meshLambertMaterial color="#4c9a2a" flatShading />
      </mesh>
    </group>
  );
}

function Cypress({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.08, 0.1, 0.4, 6]} />
        <L color="#6b4423" />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <coneGeometry args={[0.42, 2.8, 8]} />
        <meshLambertMaterial color="#2f6b2a" flatShading />
      </mesh>
    </group>
  );
}

function HayBale({ x, z, r = 0 }: { x: number; z: number; r?: number }) {
  return (
    <mesh position={[x, 0.38, z]} rotation={[0, r, Math.PI / 2]}>
      <cylinderGeometry args={[0.38, 0.38, 0.75, 14]} />
      <L color="#e6c35c" />
    </mesh>
  );
}

// ── 1. הבית של סבא ──────────────────────────────────────────────

function Home() {
  const flag = useFlagTexture();
  const plaque = usePlaqueTexture();
  return (
    <group>
      <group position={[0, 0, -8]}>
        <mesh position={[0, 1.3, 0]}>
          <boxGeometry args={[5.2, 2.6, 2.4]} />
          <L color="#fcf8ef" />
        </mesh>
        <mesh position={[0, 3.25, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[3.9, 1.4, 4]} />
          <L color="#c0392b" />
        </mesh>
        <mesh position={[0, 0.8, 1.21]}>
          <planeGeometry args={[0.9, 1.6]} />
          <L color="#7a4a26" />
        </mesh>
        {[-1.6, 1.6].map((x) => (
          <mesh key={x} position={[x, 1.5, 1.21]}>
            <planeGeometry args={[0.9, 0.8]} />
            <L color="#9fd3f2" />
          </mesh>
        ))}
        {/* שלט הכתובת — מתחת לחלון הימני: ליד הדלת סבא מסתיר אותו */}
        <mesh position={[1.6, 0.72, 1.215]}>
          <planeGeometry args={[0.84, 0.315]} />
          <meshLambertMaterial map={plaque} transparent />
        </mesh>
      </group>
      <Tree x={-4.5} z={-8.8} s={1.1} />
      <Tree x={3.8} z={-6} s={1.2} />
      <Tree x={-2.6} z={-2.2} s={0.7} />
      {/* דגלי ישראל — יום העצמאות */}
      {[-2.2, 2.2].map((x) => (
        <group key={x} position={[x, 0, -6.6]}>
          <mesh position={[0, 1.2, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 2.4, 6]} />
            <L color="#d9d9d9" />
          </mesh>
          <mesh position={[x < 0 ? 0.42 : -0.42, 2.1, 0]}>
            <planeGeometry args={[0.8, 0.58]} />
            <meshLambertMaterial map={flag} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
      <BasketballHoop />
    </group>
  );
}

/**
 * דגל ישראל על canvas — פסים ומגן דוד בפרופורציות של חוק הדגל
 * (160×220: פס בגובה 25 במרחק 15 מהשוליים). מגן דוד סימטרי, ולכן
 * הצד האחורי של `DoubleSide` (שמוצג הפוך) נראה זהה.
 */
function useFlagTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 352;
    c.height = 256;
    const x = c.getContext("2d")!;
    const u = c.height / 160;
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = BLUE;
    x.fillRect(0, 15 * u, c.width, 25 * u);
    x.fillRect(0, c.height - 40 * u, c.width, 25 * u);
    // שני משולשים שווי-צלעות, מתאר בלבד
    const cx = c.width / 2;
    const cy = c.height / 2;
    const r = 31 * u;
    x.strokeStyle = BLUE;
    x.lineWidth = 5.5 * u;
    x.lineJoin = "miter";
    for (const turn of [-Math.PI / 2, Math.PI / 2]) {
      x.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = turn + (i * 2 * Math.PI) / 3;
        x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
      x.closePath();
      x.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
}

const BLUE = "#0038b8";

/**
 * שלט הכתובת — אריח קרמיקה קטן ליד הדלת, כמו בבתים בארץ.
 * "בית הגדי" ו-"71" מצוירים **בשתי קריאות נפרדות**: המספר בקצה השמאלי,
 * כמו שנקרא "בית הגדי 71" מימין לשמאל, בלי לסמוך על `ctx.direction`
 * (תמיכה חלקית בספארי ישן). הפונט של מערכת העיצוב מגיע מ-next/font
 * בשם מוצפן, ולכן נקרא מ-`--font-secular` ומצויר מחדש כשהוא נטען.
 */
function usePlaqueTexture() {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 192;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
  useEffect(() => {
    let alive = true;
    const family = displayFont();
    const paint = () => {
      if (alive) paintPlaque(tex, family);
    };
    paint();
    // רק המשפחה הראשונה: ה-"Fallback" של next/font הוא local() שנכשל
    // במכשיר בלי הפונט — ואז הבטחה על כל הרשימה נדחית
    document.fonts
      ?.load(`64px ${family.split(",")[0]}`, "בית הגדי 71")
      .catch(() => {})
      .then(paint);
    return () => {
      alive = false;
    };
  }, [tex]);
  return tex;
}

function displayFont() {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--font-secular").trim();
  return `${v ? `${v}, ` : ""}'Secular One', 'Rubik', Arial, sans-serif`;
}

// מחוץ לרכיב: ה-React Compiler (lint) אוסר לשנות בתוך hook ערך מ-useMemo
function paintPlaque(t: THREE.CanvasTexture, family: string) {
  drawPlaque(t.image as HTMLCanvasElement, family);
  t.needsUpdate = true;
}

function drawPlaque(c: HTMLCanvasElement, family: string) {
  const x = c.getContext("2d")!;
  const w = c.width;
  const h = c.height;
  x.clearRect(0, 0, w, h);
  // אריח שמנת עם מסגרת כחולה כפולה
  x.fillStyle = "#fbf5e6";
  x.beginPath();
  x.roundRect(4, 4, w - 8, h - 8, 34);
  x.fill();
  x.strokeStyle = BLUE;
  x.lineWidth = 9;
  x.beginPath();
  x.roundRect(16, 16, w - 32, h - 32, 24);
  x.stroke();
  x.lineWidth = 2.5;
  x.beginPath();
  x.roundRect(30, 30, w - 60, h - 60, 14);
  x.stroke();
  // קישוט: עלה קטן בכל צד
  x.fillStyle = "#c9a227";
  for (const px of [52, w - 52]) {
    x.beginPath();
    x.ellipse(px, h / 2, 6, 12, 0, 0, Math.PI * 2);
    x.fill();
  }
  x.fillStyle = BLUE;
  x.textBaseline = "middle";
  x.font = `96px ${family}`;
  // המספר משמאל, השם מימין — "בית הגדי 71" בקריאה מימין לשמאל
  const num = "71";
  const gap = 24;
  const numW = x.measureText(num).width;
  const nameW = x.measureText("בית הגדי").width;
  const left = (w - (numW + gap + nameW)) / 2;
  x.textAlign = "left";
  x.direction = "ltr";
  x.fillText(num, left, h / 2 + 6);
  x.textAlign = "right";
  x.direction = "rtl";
  x.fillText("בית הגדי", left + numW + gap + nameW, h / 2 + 6);
}

/**
 * סל כדורסל בחצר — שמאל הרקע, מאחורי הדגל ורחוק מקו הזריקה
 * (הסוכריות עפות מסבא ב-z=-4.2 קדימה, אף פעם לא אחורה).
 */
function BasketballHoop() {
  return (
    <group position={[-2.95, 0, -6.1]} rotation={[0, 0.45, 0]}>
      <mesh position={[0, 1.45, 0]}>
        <cylinderGeometry args={[0.06, 0.07, 2.9, 8]} />
        <L color="#3a4250" />
      </mesh>
      {/* זרוע */}
      <mesh position={[0, 2.75, 0.16]}>
        <boxGeometry args={[0.07, 0.07, 0.32]} />
        <L color="#3a4250" />
      </mesh>
      {/* לוח */}
      <mesh position={[0, 2.85, 0.34]}>
        <boxGeometry args={[0.95, 0.62, 0.04]} />
        <L color="#ffffff" />
      </mesh>
      <mesh position={[0, 2.75, 0.362]}>
        <planeGeometry args={[0.36, 0.26]} />
        <L color="#e4002b" />
      </mesh>
      <mesh position={[0, 2.75, 0.364]}>
        <planeGeometry args={[0.3, 0.2]} />
        <L color="#ffffff" />
      </mesh>
      {/* טבעת ורשת */}
      <mesh position={[0, 2.6, 0.58]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.2, 0.018, 6, 20]} />
        <L color="#ff6a13" />
      </mesh>
      <mesh position={[0, 2.44, 0.58]}>
        <cylinderGeometry args={[0.2, 0.13, 0.32, 10, 2, true]} />
        <meshBasicMaterial color="#ffffff" wireframe transparent opacity={0.85} />
      </mesh>
      <mesh position={[0.32, 0.14, 0.4]}>
        <sphereGeometry args={[0.14, 12, 10]} />
        <L color="#e8742c" />
      </mesh>
    </group>
  );
}

// ── 2. בית הכנסת ────────────────────────────────────────────────

function ArchWindow({ x, y, w, h, color = "#7fb2e0" }: { x: number; y: number; w: number; h: number; color?: string }) {
  return (
    <group position={[x, y, 1.26]}>
      <mesh>
        <planeGeometry args={[w, h]} />
        <L color={color} />
      </mesh>
      <mesh position={[0, h / 2, 0]}>
        <circleGeometry args={[w / 2, 16, 0, Math.PI]} />
        <L color={color} />
      </mesh>
    </group>
  );
}

function Shul() {
  return (
    <group>
      <group position={[0, 0, -8.5]}>
        {/* אבן ירושלמית */}
        <mesh position={[0, 1.6, 0]}>
          <boxGeometry args={[5.8, 3.2, 2.5]} />
          <L color="#ecdcb8" />
        </mesh>
        <mesh position={[0, 3.3, 0]}>
          <boxGeometry args={[6.1, 0.22, 2.7]} />
          <L color="#d8c49a" />
        </mesh>
        {/* כיפה */}
        <mesh position={[0, 3.4, 0]}>
          <sphereGeometry args={[1.25, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <L color="#3fa7b5" />
        </mesh>
        <mesh position={[0, 4.75, 0]}>
          <cylinderGeometry args={[0.04, 0.04, 0.3, 6]} />
          <L color="#c9a227" />
        </mesh>
        {/* דלת קשת וחלונות קשת */}
        <ArchWindow x={0} y={0.75} w={1.1} h={1.5} color="#7a4a26" />
        {[-1.9, 1.9].map((x) => (
          <ArchWindow key={x} x={x} y={1.6} w={0.75} h={0.9} />
        ))}
        {/* מגן דוד מעל הדלת */}
        <group position={[0, 2.62, 1.27]}>
          <mesh>
            <circleGeometry args={[0.42, 24]} />
            <L color="#ffffff" />
          </mesh>
          {[0, Math.PI].map((r) => (
            <mesh key={r} position={[0, 0, 0.005]} rotation={[0, 0, r + Math.PI / 2]}>
              <ringGeometry args={[0.2, 0.29, 3]} />
              <L color="#0038b8" />
            </mesh>
          ))}
        </group>
      </group>
      {/* מדרגות */}
      {[0, 1].map((i) => (
        <mesh key={i} position={[0, 0.08 + i * 0.12, -7.05 - i * 0.2]}>
          <boxGeometry args={[2.2 - i * 0.4, 0.16, 0.45]} />
          <L color="#d8c49a" />
        </mesh>
      ))}
      <Cypress x={-3.7} z={-6.5} s={1.1} />
      <Cypress x={3.9} z={-7} s={1.25} />
      <Cypress x={-3} z={-3} s={0.75} />
      <Cypress x={3.2} z={-2.6} s={0.7} />
    </group>
  );
}

// ── 3. המכולת של סבא ────────────────────────────────────────────

type SignStyle = { w: number; h: number; bg: string; ink: string; frame: string; size: number };

const GROCERY_SIGN: SignStyle = { w: 512, h: 112, bg: "#0b2a5b", ink: "#ffd400", frame: "#ffd400", size: 74 };

/**
 * שלט על canvas (rtl). כמו שלט הכתובת בבית: הפונט נקרא מ-`--font-secular`
 * ומצויר מחדש כשהוא נטען — בלי זה הציור הראשון יוצא לפעמים ב-Arial.
 * הגודל יורד עד שהטקסט נכנס בשלט, כך ששם ארוך לא נחתך בקצוות.
 */
function useSignTexture(text: string, style: SignStyle) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = style.w;
    c.height = style.h;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [style.w, style.h]);
  useEffect(() => {
    let alive = true;
    const family = displayFont();
    const paint = () => {
      if (alive) paintSign(tex, text, style, family);
    };
    paint();
    document.fonts
      ?.load(`bold ${style.size}px ${family.split(",")[0]}`, text)
      .catch(() => {})
      .then(paint);
    return () => {
      alive = false;
    };
  }, [tex, text, style]);
  return tex;
}

// מחוץ לרכיב: ה-React Compiler (lint) אוסר לשנות בתוך hook ערך מ-useMemo
function paintSign(t: THREE.CanvasTexture, text: string, s: SignStyle, family: string) {
  const c = t.image as HTMLCanvasElement;
  const x = c.getContext("2d")!;
  x.fillStyle = s.bg;
  x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = s.frame;
  x.lineWidth = 8;
  x.strokeRect(6, 6, c.width - 12, c.height - 12);
  x.fillStyle = s.ink;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.direction = "rtl";
  let size = s.size;
  x.font = `bold ${size}px ${family}`;
  while (size > 30 && x.measureText(text).width > c.width - 56) {
    size -= 2;
    x.font = `bold ${size}px ${family}`;
  }
  x.fillText(text, c.width / 2, c.height / 2 + 4);
  t.needsUpdate = true;
}

function Crate({ x, z, fruit }: { x: number; z: number; fruit: string }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.22, 0]}>
        <boxGeometry args={[0.8, 0.44, 0.55]} />
        <L color="#a86b3c" />
      </mesh>
      {[-0.22, 0, 0.22].map((fx) =>
        [-0.12, 0.12].map((fz) => (
          <mesh key={`${fx}${fz}`} position={[fx, 0.5, fz]}>
            <sphereGeometry args={[0.13, 10, 8]} />
            <L color={fruit} />
          </mesh>
        ))
      )}
    </group>
  );
}

function Grocery() {
  const sign = useSignTexture("המכולת של סבא", GROCERY_SIGN);
  const stripes = 8;
  return (
    <group>
      <group position={[0, 0, -8.2]}>
        <mesh position={[0, 1.45, 0]}>
          <boxGeometry args={[5.6, 2.9, 2.4]} />
          <L color="#f4e7cc" />
        </mesh>
        <mesh position={[0, 3.0, 0]}>
          <boxGeometry args={[5.8, 0.2, 2.6]} />
          <L color="#b8865b" />
        </mesh>
        <mesh position={[0, 3.55, 0.93]}>
          <boxGeometry args={[4.35, 1.05, 0.1]} />
          <L color="#b8865b" />
        </mesh>
        {/* שלט — על הגג, מעל הראש של סבא */}
        <mesh position={[0, 3.55, 1.0]}>
          <planeGeometry args={[4.2, 0.92]} />
          <meshBasicMaterial map={sign} toneMapped={false} />
        </mesh>
        {/* סוכך מפוספס */}
        <group position={[0, 2.35, 1.55]} rotation={[0.45, 0, 0]}>
          {Array.from({ length: stripes }, (_, i) => (
            <mesh key={i} position={[-2.45 + (i + 0.5) * (4.9 / stripes), 0, 0]}>
              <boxGeometry args={[4.9 / stripes, 0.05, 0.8]} />
              <L color={i % 2 ? "#ffffff" : "#e4002b"} />
            </mesh>
          ))}
        </group>
        {/* חלון ראווה ודלת */}
        {[-1.6, 1.6].map((x) => (
          <mesh key={x} position={[x, 1.0, 1.21]}>
            <planeGeometry args={[1.5, 1.1]} />
            <L color="#a9d6f0" />
          </mesh>
        ))}
        <mesh position={[0, 0.85, 1.21]}>
          <planeGeometry args={[0.95, 1.7]} />
          <L color="#2e6b4a" />
        </mesh>
      </group>
      <Crate x={-2.5} z={-6.2} fruit="#ff8c1a" />
      <Crate x={-1.6} z={-6.3} fruit="#d81e2c" />
      <Crate x={2.4} z={-6.2} fruit="#9bd13b" />
      <Crate x={3.4} z={-5.6} fruit="#ffd400" />
      {/* פנס רחוב */}
      <group position={[-3.7, 0, -4.5]}>
        <mesh position={[0, 1.4, 0]}>
          <cylinderGeometry args={[0.05, 0.07, 2.8, 8]} />
          <L color="#33363f" />
        </mesh>
        <mesh position={[0, 2.9, 0]}>
          <sphereGeometry args={[0.2, 12, 10]} />
          <meshBasicMaterial color="#fff3b0" />
        </mesh>
      </group>
      <Tree x={4} z={-3.6} s={0.8} />
    </group>
  );
}

// ── 4. היפר כהן ─────────────────────────────────────────────────

/** המיתוג של הסופר: ירוק וצהוב */
const HYPER_GREEN = "#13893f";
const HYPER_GREEN_DARK = "#0c6a30";
const HYPER_YELLOW = "#ffd21f";

const HYPER_SIGN: SignStyle = { w: 640, h: 128, bg: HYPER_GREEN, ink: HYPER_YELLOW, frame: HYPER_YELLOW, size: 100 };

/**
 * הסופר שסבא היה עושה בו קניות: בניין רחב ונמוך עם חזית זכוכית, חגורה
 * ירוקה ושלט צהוב-על-ירוק, סוכך כניסה, עגלות קניות וחניה מסומנת.
 * הבניין באותו עומק כמו שאר העולמות (מאחורי סבא), והעגלות והחניה בצדדים
 * ונמוכות — לא נכנסים לקשת של הסוכריות ולא מסתירים אותן.
 */
function Hyper() {
  const sign = useSignTexture("היפר כהן", HYPER_SIGN);
  const panes = [-2.3, -1.55, 1.55, 2.3];
  return (
    <group>
      <group position={[0, 0, -8.6]}>
        {/* קירות לבנים, פס ירוק למטה, גג ירוק */}
        <mesh position={[0, 1.3, 0]}>
          <boxGeometry args={[5.6, 2.6, 2.4]} />
          <L color="#f6f4ec" />
        </mesh>
        <mesh position={[0, 0.15, 1.21]}>
          <planeGeometry args={[5.6, 0.3]} />
          <L color={HYPER_GREEN_DARK} />
        </mesh>
        <mesh position={[0, 2.68, 0]}>
          <boxGeometry args={[5.8, 0.16, 2.6]} />
          <L color={HYPER_GREEN_DARK} />
        </mesh>
        {/* החגורה הירוקה בראש החזית, עם פס צהוב מתחתיה */}
        <mesh position={[0, 2.35, 1.27]}>
          <boxGeometry args={[5.8, 0.5, 0.12]} />
          <L color={HYPER_GREEN} />
        </mesh>
        <mesh position={[0, 2.07, 1.34]}>
          <boxGeometry args={[5.8, 0.07, 0.02]} />
          <L color={HYPER_YELLOW} />
        </mesh>
        {/* השלט על הגג, כמו במכולת — מעל הראש של סבא */}
        <mesh position={[0, 3.3, 0.9]}>
          <boxGeometry args={[4.4, 1.0, 0.1]} />
          <L color={HYPER_YELLOW} />
        </mesh>
        <mesh position={[0, 3.3, 0.96]}>
          <planeGeometry args={[4.24, 0.86]} />
          <meshBasicMaterial map={sign} toneMapped={false} />
        </mesh>
        {/* חזית זכוכית */}
        {panes.map((x) => (
          <mesh key={x} position={[x, 1.1, 1.21]}>
            <planeGeometry args={[0.66, 1.4]} />
            <L color="#a9d9ef" />
          </mesh>
        ))}
        {/* דלתות אוטומטיות במסגרת צהובה */}
        <mesh position={[0, 0.9, 1.205]}>
          <planeGeometry args={[1.6, 1.8]} />
          <L color={HYPER_YELLOW} />
        </mesh>
        {[-0.37, 0.37].map((x) => (
          <mesh key={x} position={[x, 0.84, 1.21]}>
            <planeGeometry args={[0.68, 1.6]} />
            <L color="#7fb8d6" />
          </mesh>
        ))}
        {/* סוכך הכניסה: גג ירוק עם שפה צהובה על שני עמודים */}
        <mesh position={[0, 1.92, 1.75]}>
          <boxGeometry args={[2.1, 0.08, 1.1]} />
          <L color={HYPER_GREEN} />
        </mesh>
        <mesh position={[0, 1.92, 2.31]}>
          <boxGeometry args={[2.1, 0.14, 0.04]} />
          <L color={HYPER_YELLOW} />
        </mesh>
        {[-0.95, 0.95].map((x) => (
          <mesh key={x} position={[x, 0.94, 2.2]}>
            <cylinderGeometry args={[0.045, 0.045, 1.88, 8]} />
            <L color="#e9ebe6" />
          </mesh>
        ))}
      </group>
      {/* חניה: קווים לבנים בשני הצדדים, רחוק מהשביל */}
      {[-1, 1].map((side) =>
        [0, 1, 2].map((i) => (
          <mesh key={`${side}${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[side * (2.3 + i * 0.95), 0.01, -5.4]}>
            <planeGeometry args={[0.07, 1.7]} />
            <meshBasicMaterial color="#f4f4ef" />
          </mesh>
        ))
      )}
      <Cart x={-2.35} z={-5.4} r={0.5} />
      <Cart x={-2.9} z={-6.0} r={0.35} />
      <Cart x={2.6} z={-5.1} r={-0.6} />
      {/* עמוד המותג: ירוק עם עיגול צהוב */}
      <group position={[3.55, 0, -7.0]}>
        <mesh position={[0, 1.6, 0]}>
          <boxGeometry args={[0.5, 3.2, 0.3]} />
          <L color={HYPER_GREEN} />
        </mesh>
        <mesh position={[0, 2.7, 0.16]}>
          <circleGeometry args={[0.2, 20]} />
          <L color={HYPER_YELLOW} />
        </mesh>
        <mesh position={[0, 2.1, 0.16]}>
          <planeGeometry args={[0.36, 0.08]} />
          <L color={HYPER_YELLOW} />
        </mesh>
      </group>
      <Tree x={-3.9} z={-7.4} s={0.85} />
    </group>
  );
}

/** עגלת קניות: סל רשת, ידית ירוקה, ארבעה גלגלים */
function Cart({ x, z, r }: { x: number; z: number; r: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, r, 0]}>
      <mesh position={[0, 0.62, 0]}>
        <boxGeometry args={[0.62, 0.4, 0.42]} />
        <meshBasicMaterial color="#8d939a" wireframe />
      </mesh>
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[0.6, 0.03, 0.4]} />
        <L color="#a7adb3" />
      </mesh>
      <mesh position={[0.34, 0.84, 0]}>
        <boxGeometry args={[0.05, 0.05, 0.46]} />
        <L color={HYPER_GREEN} />
      </mesh>
      {[-0.24, 0.24].map((wx) =>
        [-0.15, 0.15].map((wz) => (
          <mesh key={`${wx}${wz}`} position={[wx, 0.06, wz]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.06, 0.06, 0.04, 10]} />
            <L color="#2a2a2e" />
          </mesh>
        ))
      )}
      {[-0.24, 0.24].map((wx) => (
        <mesh key={wx} position={[wx, 0.26, 0]}>
          <boxGeometry args={[0.03, 0.36, 0.3]} />
          <L color="#a7adb3" />
        </mesh>
      ))}
    </group>
  );
}

// ── 5. השדה ─────────────────────────────────────────────────────

function Field() {
  return (
    <group>
      {/* תלמים: חום וירוק לסירוגין, מאחורי סבא */}
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[0, 0.04, -6.2 - i * 0.9]}>
          <boxGeometry args={[16, 0.1 + (i % 2) * 0.12, 0.42]} />
          <L color={i % 2 ? "#5b9b2f" : "#8a5a33"} />
        </mesh>
      ))}
      {/* גבעות באופק */}
      {[
        [-7, -17, 5],
        [0, -19, 6],
        [8, -17, 5.5],
      ].map(([x, z, r]) => (
        <mesh key={x} position={[x, -r * 0.55, z]} scale={[1.6, 1, 1]}>
          <sphereGeometry args={[r, 20, 12]} />
          <meshLambertMaterial color="#79b04a" flatShading />
        </mesh>
      ))}
      <Tractor />
      <HayBale x={-3.2} z={-4.6} r={0.4} />
      <HayBale x={-2.6} z={-5.6} r={-0.2} />
      <HayBale x={-3.7} z={-6.2} r={0.1} />
      {/* דחליל */}
      <group position={[2.9, 0, -3.2]}>
        <mesh position={[0, 0.9, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 1.8, 6]} />
          <L color="#7a4a26" />
        </mesh>
        <mesh position={[0, 1.35, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.04, 0.04, 1.2, 6]} />
          <L color="#7a4a26" />
        </mesh>
        <mesh position={[0, 1.25, 0]}>
          <boxGeometry args={[0.5, 0.55, 0.22]} />
          <L color="#3c6fb5" />
        </mesh>
        <mesh position={[0, 1.78, 0]}>
          <sphereGeometry args={[0.17, 10, 8]} />
          <L color="#e8c26a" />
        </mesh>
        <mesh position={[0, 1.93, 0]}>
          <cylinderGeometry args={[0.32, 0.32, 0.03, 16]} />
          <L color="#d4a94c" />
        </mesh>
      </group>
    </group>
  );
}

function Tractor() {
  return (
    <group position={[3.2, 0, -7.2]} rotation={[0, -0.5, 0]}>
      <mesh position={[0, 0.75, 0]}>
        <boxGeometry args={[1.5, 0.6, 0.9]} />
        <L color="#d6262b" />
      </mesh>
      <mesh position={[-0.35, 1.35, 0]}>
        <boxGeometry args={[0.7, 0.75, 0.85]} />
        <L color="#d6262b" />
      </mesh>
      <mesh position={[-0.35, 1.38, 0.43]}>
        <planeGeometry args={[0.5, 0.45]} />
        <L color="#a9d6f0" />
      </mesh>
      <mesh position={[0.45, 1.3, 0.15]}>
        <cylinderGeometry args={[0.05, 0.05, 0.5, 6]} />
        <L color="#33363f" />
      </mesh>
      {[
        [-0.45, 0.5, 0.55],
        [0.55, 0.32, 0.36],
      ].map(([x, r, w]) =>
        [-0.5, 0.5].map((z) => (
          <mesh key={`${x}${z}`} position={[x, r, z]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[r, r, w * 0.5, 16]} />
            <L color="#2a2a2e" />
          </mesh>
        ))
      )}
    </group>
  );
}

// ── 6. הרפת ─────────────────────────────────────────────────────

function Barn() {
  const roof = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-2.6, 0);
    s.lineTo(0, 1.5);
    s.lineTo(2.6, 0);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 2.8, bevelEnabled: false });
    g.translate(0, 0, -1.4);
    return g;
  }, []);
  return (
    <group>
      <group position={[0, 0, -8.6]}>
        <mesh position={[0, 1.35, 0]}>
          <boxGeometry args={[4.8, 2.7, 2.6]} />
          <L color="#b3302c" />
        </mesh>
        <mesh geometry={roof} position={[0, 2.7, 0]}>
          <L color="#5b3a29" />
        </mesh>
        {/* דלת עם איקס לבן */}
        <mesh position={[0, 0.95, 1.31]}>
          <planeGeometry args={[1.5, 1.9]} />
          <L color="#8e2421" />
        </mesh>
        {[0.9, -0.9].map((r) => (
          <mesh key={r} position={[0, 0.95, 1.33]} rotation={[0, 0, r]}>
            <planeGeometry args={[0.12, 2.3]} />
            <L color="#ffffff" />
          </mesh>
        ))}
        <mesh position={[0, 2.95, 1.42]}>
          <circleGeometry args={[0.32, 16]} />
          <L color="#ffffff" />
        </mesh>
      </group>
      {/* גדר */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 3.1, 0, -5.2]}>
          {[-1.2, -0.4, 0.4, 1.2].map((x) => (
            <mesh key={x} position={[x, 0.45, 0]}>
              <boxGeometry args={[0.1, 0.9, 0.1]} />
              <L color="#f2ead8" />
            </mesh>
          ))}
          {[0.35, 0.7].map((y) => (
            <mesh key={y} position={[0, y, 0]}>
              <boxGeometry args={[2.6, 0.08, 0.05]} />
              <L color="#f2ead8" />
            </mesh>
          ))}
        </group>
      ))}
      <Cow x={-3.2} z={-6.6} r={0.5} />
      <Cow x={3.4} z={-7.2} r={-0.7} />
      <HayBale x={-2.2} z={-7.6} r={0.2} />
      <HayBale x={2.2} z={-3.4} r={0.6} />
    </group>
  );
}

function Cow({ x, z, r }: { x: number; z: number; r: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, r, 0]}>
      <mesh position={[0, 0.85, 0]}>
        <boxGeometry args={[1.2, 0.6, 0.6]} />
        <L color="#ffffff" />
      </mesh>
      {[
        [0.2, 1.0, 0.3],
        [-0.3, 0.8, 0.3],
        [-0.1, 0.95, -0.3],
      ].map(([sx, sy, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx, sy, sz]} scale={[1, 0.8, 0.15]}>
          <sphereGeometry args={[0.18, 8, 6]} />
          <L color="#1d1d22" />
        </mesh>
      ))}
      <mesh position={[0.72, 1.02, 0]}>
        <boxGeometry args={[0.36, 0.38, 0.4]} />
        <L color="#ffffff" />
      </mesh>
      <mesh position={[0.92, 0.94, 0]}>
        <boxGeometry args={[0.12, 0.2, 0.34]} />
        <L color="#f3a6b5" />
      </mesh>
      {[-0.1, 0.1].map((hz) => (
        <mesh key={hz} position={[0.7, 1.27, hz * 1.6]}>
          <coneGeometry args={[0.04, 0.14, 6]} />
          <L color="#e8dcc0" />
        </mesh>
      ))}
      {[
        [-0.45, -0.2],
        [-0.45, 0.2],
        [0.45, -0.2],
        [0.45, 0.2],
      ].map(([lx, lz]) => (
        <mesh key={`${lx}${lz}`} position={[lx, 0.28, lz]}>
          <cylinderGeometry args={[0.06, 0.06, 0.56, 6]} />
          <L color="#ffffff" />
        </mesh>
      ))}
    </group>
  );
}
