"use client";

import { useMemo } from "react";
import * as THREE from "three";
import type { HatWall } from "./hat-fit";

/**
 * «סומבררו» — כובע קש רחב: כתר גבוה ומעוגל, שוליים רחבים שמתקפלים
 * למעלה בקצה, וקש קלוע בטבעות (כמו קליעה אמיתית שנתפרת בספירלה).
 *
 * גוף אחד: Lathe מפרופיל (כתר → שוליים → שפה מקופלת), עם UV שנפרש מחדש
 * לפי אורך הקשת — כדי שהקליעה תהיה באותו גודל על הכתר ועל השוליים.
 * הקש הוא DataTexture קטנה (בלי canvas, בלי קבצים): שורות של קליעת
 * "אדרה" (herringbone) עם חריץ כהה ביניהן וגוון אקראי לכל סיב.
 * הסרט סביב הכתר והגליל בקצה השוליים — פסים צבעוניים חגיגיים.
 *
 * יחידות כמו בשאר הכובעים (hats.tsx): רדיוס ראש = 1, ראשית בקודקוד.
 * דטרמיניסטי ונבנה פעם אחת למודול.
 */
export function SombreroHat() {
  const s = useMemo(() => (built ??= build()), []);
  return (
    <group position={SOMBRERO_WALL.position} rotation={SOMBRERO_WALL.rotation}>
      <mesh geometry={s.body} material={s.straw} />
      <mesh geometry={s.band} material={s.bandMat} position={[0, BAND_Y, 0]} />
      <mesh geometry={s.rim} material={s.rimMat} position={[0, RIM_Y, 0]} rotation={[Math.PI / 2, 0, 0]} />
    </group>
  );
}

// ── כיוונונים ─────────────────────────────────────────────────────

/** הכתר: מהקודקוד, דרך הכתפיים המעוגלות, עד בסיס הכתר (רדיוס, גובה) */
const CROWN: [number, number][] = [
  [0, 1.62],
  [0.34, 1.58],
  [0.6, 1.42],
  [0.76, 1.12],
  [0.83, 0.72],
  [0.87, 0.34],
  [0.92, 0.04],
];
/** השוליים: מבסיס הכתר החוצה, שקע קל ואז קיפול למעלה בקצה */
const BRIM: [number, number][] = [
  [0.92, 0.04],
  [1.2, -0.04],
  [1.55, -0.04],
  [1.85, 0.03],
  [2.05, 0.14],
  [2.18, 0.3],
  [2.22, 0.42],
];
/** הכתר מבפנים (hat-fit.ts) — מהבסיס לקודקוד. השוליים לא: מתחתם רואים */
export const SOMBRERO_WALL: HatWall = {
  position: [0, -0.4, -0.02],
  rotation: [-0.1, 0, 0.05],
  wall: [...CROWN].reverse(),
};
const RIM_Y = 0.42;
/** מרכז הסרט — מעל הקיפול של השוליים, אחרת מלפנים הוא מוסתר */
const BAND_Y = 0.55;
const RIM_R = 2.2;

/** זהב קש: בהיר / בסיס / חריץ */
const STRAW_LIGHT = [0.96, 0.82, 0.5];
const STRAW_BASE = [0.86, 0.66, 0.32];
const STRAW_DARK = [0.55, 0.38, 0.16];
/** הסרט: אדום המירוץ, ירוק, צהוב, לבן */
const BAND_COLORS = ["#e4002b", "#1f9e55", "#ffd400", "#ffffff", "#2e6fde"];
const TEX = 128;

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build() {
  const rand = rng(1910);
  const v2 = (p: [number, number][]) => p.map(([r, y]) => new THREE.Vector2(r, y));
  // הכתר חלק (spline), השוליים חלקים, והפינה ביניהם נשארת חדה כמו בכובע אמיתי
  const crown = new THREE.SplineCurve(v2(CROWN)).getSpacedPoints(20);
  const brim = new THREE.SplineCurve(v2(BRIM)).getSpacedPoints(16);
  const pts = [...crown, ...brim.slice(1)];
  pts[0].x = 0;
  const SEG = 64;
  const body = new THREE.LatheGeometry(pts, SEG);

  // UV לאורך הקשת ולא לפי מספר הנקודה
  const len = [0];
  for (let j = 1; j < pts.length; j++) len.push(len[j - 1] + pts[j].distanceTo(pts[j - 1]));
  const total = len[len.length - 1];
  const uv = body.getAttribute("uv");
  for (let i = 0; i <= SEG; i++) {
    for (let j = 0; j < pts.length; j++) uv.setY(i * pts.length + j, len[j] / total);
  }
  // התפר לעורף (כמו בפפאחה)
  body.rotateY(Math.PI);

  const tex = strawTexture(rand);
  tex.repeat.set(36, Math.round(total / 0.36));
  const straw = new THREE.MeshStandardMaterial({
    map: tex,
    // הצד התחתון של השוליים פונה לקרקע ויצא זית-כהה; הרמה חלשה מאותה טקסטורה
    emissiveMap: tex,
    emissive: "#ffe2b0",
    emissiveIntensity: 0.2,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  const bandTex = bandTexture();
  bandTex.repeat.set(10, 1);
  const bandMat = new THREE.MeshStandardMaterial({ map: bandTex, roughness: 0.7, side: THREE.DoubleSide });
  // הסרט מעט מחוץ לכתר לכל גובהו (הכתר צר כלפי מעלה)
  const band = new THREE.CylinderGeometry(0.865, 0.895, 0.32, 48, 1, true);
  // הקצה המקופל: גליל קש עבה בצבע הסרט
  const rim = new THREE.TorusGeometry(RIM_R, 0.055, 8, 96);
  const rimMat = new THREE.MeshStandardMaterial({ color: BAND_COLORS[0], roughness: 0.7 });

  return { body, straw, band, bandMat, rim, rimMat };
}

let built: ReturnType<typeof build> | null = null;

/**
 * 128×128, חוזרת על עצמה. 4 שורות קליעה; בכל שורה סיבים אלכסוניים
 * שכיוונם מתחלף (אדרה), חריץ כהה בין השורות ובין הסיבים, וגוון לכל סיב.
 */
function strawTexture(rand: () => number) {
  const rows = 4;
  const rh = TEX / rows;
  const strands = 16;
  const sw = TEX / strands;
  const tone = Array.from({ length: rows * strands * 2 }, () => 0.82 + rand() * 0.3);
  const data = new Uint8Array(TEX * TEX * 4);
  for (let y = 0; y < TEX; y++) {
    const row = Math.floor(y / rh);
    const fy = (y % rh) / rh; // 0..1 בתוך השורה
    const half = fy < 0.5 ? 0 : 1;
    for (let x = 0; x < TEX; x++) {
      // סיב אלכסוני: מוזז לפי הגובה בתוך השורה, בכיוון שמתחלף בין החצאים
      const slant = (half ? 1 - fy : fy) * sw * 1.2;
      const sx = (((x + (row % 2) * sw * 0.5 + slant) % TEX) + TEX) % TEX;
      const k = Math.floor(sx / sw);
      const fx = (sx % sw) / sw;
      // הסיב מעוגל: בהיר באמצע, כהה בקצוות
      const across = Math.sin(fx * Math.PI);
      const groove = Math.min(1, Math.sin(fy * Math.PI) * 3.2); // חריץ בין השורות
      const mid = 1 - 0.35 * Math.exp(-((fy - 0.5) ** 2) / 0.002); // התפר באמצע השורה
      const g = tone[(row * strands + k) * 2 + half] * (0.55 + 0.45 * across) * groove * mid;
      const grain = 0.94 + rand() * 0.12;
      const i = (y * TEX + x) * 4;
      for (let c = 0; c < 3; c++) {
        const base = g > 0.75 ? lerp(STRAW_BASE[c], STRAW_LIGHT[c], (g - 0.75) / 0.35) : lerp(STRAW_DARK[c], STRAW_BASE[c], g / 0.75);
        data[i + c] = Math.min(255, Math.max(0, base * grain * 255));
      }
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, TEX, TEX, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** 64×32: פסים לרוחב הסרט, ובאמצע זיגזג לבן על אדום */
function bandTexture() {
  const W = 64;
  const H = 32;
  const cols = BAND_COLORS.map((c) => new THREE.Color(c).convertLinearToSRGB());
  const pick = (y: number) => {
    if (y < 5 || y >= H - 5) return cols[1];
    if (y < 8 || y >= H - 8) return cols[2];
    return cols[0];
  };
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = pick(y);
      // זיגזג: משולשים לבנים במרכז הסרט
      const zig = Math.abs(((x / W) * 4) % 1 - 0.5) * 2; // 0..1
      const zy = 10 + zig * 12;
      if (y >= 8 && y < H - 8 && Math.abs(y - zy) < 1.6) c = cols[3];
      // נקודות כחולות בין הזיגזגים
      if (Math.hypot(((x / W) * 4) % 1 - 0.5, (y - 21) / 8) < 0.09) c = cols[4];
      const i = (y * W + x) * 4;
      data[i] = c.r * 255;
      data[i + 1] = c.g * 255;
      data[i + 2] = c.b * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * Math.min(1, Math.max(0, t));
}
