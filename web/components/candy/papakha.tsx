"use client";

import { useMemo } from "react";
import * as THREE from "three";
import type { HatWall } from "./hat-fit";

/**
 * «הכובע מגיאורגיה» — הפפאחה מהתמונה המשפחתית: פרווה קצרה ופרועה בחום-שזוף,
 * גליל רחב מהראש שמתעגל למעלה לגג כמעט שטוח, ויושב נמוך — עד מעל הגבות.
 *
 * **פרוות שכבות (shell fur) בקריאת ציור אחת.** הגוף הוא Lathe עם פרופיל
 * "כרית" ותזוזה רועשת (גושים גדולים). `InstancedMesh` מצייר אותו `SHELLS`
 * פעמים, וכל עותק מנופח עוד קצת לאורך הנורמל (ונשמט מעט מטה — פרווה כבדה).
 * טקסטורה קטנה (DataTexture, בלי canvas) מחזיקה בערוץ האלפא את "גובה הסיב":
 * ציציות מתולתלות עם סיבים דקים. כל שכבה זורקת את הפיקסלים שהסיב שם נמוך
 * ממנה — וכך הציציות בולטות, השורשים כהים והקצוות זהובים, כמו בתמונה.
 * השכבה הראשונה אטומה: היא מסתירה את הכיפה של הדגם.
 *
 * יחידות כמו בשאר הכובעים (hats.tsx): רדיוס ראש = 1, ראשית בקודקוד.
 * דטרמיניסטי (PRNG עם זרע) ונבנה פעם אחת למודול.
 */
export function PapakhaHat() {
  const p = useMemo(() => (built ??= build()), []);
  return (
    <group position={PAPAKHA_WALL.position} rotation={PAPAKHA_WALL.rotation}>
      {/* כל העותקים במטריצת יחידה (ברירת המחדל) — הניפוח כולו בשיידר, ולכן גם
          בלי frustum culling: הספירה התוחמת לא יודעת על הפרווה */}
      <instancedMesh args={[p.geometry, p.material, SHELLS]} frustumCulled={false} />
    </group>
  );
}

// ── כיוונונים ─────────────────────────────────────────────────────

/** הפרופיל (רדיוס, גובה) מהשפה התחתונה, דרך הדופן הבולטת, אל הגג */
const PROFILE: [number, number][] = [
  [0.92, -0.62],
  [1.07, -0.64],
  [1.11, -0.5],
  [1.14, -0.25],
  [1.18, 0.02],
  [1.2, 0.22],
  [1.18, 0.38],
  [1.1, 0.5],
  [0.95, 0.58],
  [0.65, 0.63],
  [0.32, 0.65],
  [0, 0.65],
];

/** הדופן (hat-fit.ts) — מהשפה החיצונית למעלה; השפה הפנימית 0.92 כבר מתחתיה */
export const PAPAKHA_WALL: HatWall = {
  position: [0, 0, 0.02],
  rotation: [-0.05, 0, 0],
  wall: PROFILE.slice(1),
};

const SHELLS = 12;
/** אורך הסיב ביחידות רדיוס ראש */
const FUR = 0.11;
/**
 * שורש → קצה, בחום-שזוף חם (בסיס ~#8b6a45). הגוון הקודם (#3d2e1e→#ad9470)
 * יצא זית-אפרפר על המסך, כי הטקסטורה מכפילה אותו עוד בגוון ירקרק.
 */
const ROOT = new THREE.Color("#5a4029");
const TIP = new THREE.Color("#b98d55");
/** אור עצמי חלש — שהשפה התחתונה (שפונה לקרקע) לא תיפול לפס שחור */
const AMBIENT_LIFT = 0.14;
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

/** רעש חלק ומחזורי מטבעו (סכום סינוסים על המיקום) — אין תפר ב-Lathe */
function lumps(x: number, y: number, z: number) {
  return (
    Math.sin(x * 5.1 + y * 3.3 + 0.7) * Math.sin(z * 4.7 - y * 2.9 + 1.3) * 0.55 +
    Math.sin(x * 9.3 - z * 7.1 + y * 6.2) * 0.3 +
    Math.sin(z * 12.7 + x * 3.9 - y * 10.1 + 2.1) * 0.15
  );
}

function build() {
  const rand = rng(1948);

  const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getSpacedPoints(26).map((v) => new THREE.Vector2(Math.max(0, v.x), v.y));
  pts[pts.length - 1].x = 0;
  const geometry = new THREE.LatheGeometry(pts, 48);
  const pos = geometry.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const radial = Math.hypot(v.x, v.z);
    if (radial < 1e-4) continue;
    // גושים בעיקר בדופן ובשוליים העליונים; השפה התחתונה כמעט חלקה
    const d = lumps(v.x, v.y, v.z) * 0.05 * THREE.MathUtils.smoothstep(v.y, -0.64, -0.45);
    v.x += (v.x / radial) * d;
    v.z += (v.z / radial) * d;
    v.y += d * 0.6 * THREE.MathUtils.smoothstep(v.y, 0.3, 0.65);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  // ב-Lathe התפר הוא שני טורי ורטקסים נפרדים עם נורמלים שונים — והשכבות
  // נפתחות שם לסדק. ממצעים את שני הטורים, ומסובבים את התפר לעורף.
  const nrm = geometry.getAttribute("normal");
  const rows = pts.length;
  const n = new THREE.Vector3();
  const m = new THREE.Vector3();
  for (let j = 0; j < rows; j++) {
    const last = 48 * rows + j;
    n.fromBufferAttribute(nrm, j).add(m.fromBufferAttribute(nrm, last)).normalize();
    nrm.setXYZ(j, n.x, n.y, n.z);
    nrm.setXYZ(last, n.x, n.y, n.z);
  }
  geometry.rotateY(Math.PI);

  const tex = furTexture(rand);
  const material = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.8,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.furLen = { value: FUR };
    shader.uniforms.furRoot = { value: ROOT };
    shader.uniforms.furTip = { value: TIP };
    shader.uniforms.furLift = { value: AMBIENT_LIFT };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float furLen;
varying float vShell;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vShell = float(gl_InstanceID) / ${SHELLS - 1}.0;
transformed += objectNormal * vShell * furLen;
transformed.y -= vShell * vShell * furLen * 0.3;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec3 furRoot;
uniform vec3 furTip;
uniform float furLift;
varying float vShell;`
      )
      .replace(
        "#include <map_fragment>",
        `vec4 fur = texture2D(map, vMapUv);
if (vShell > 0.0 && fur.a < vShell * 0.92 + 0.04) discard;
diffuseColor.rgb = mix(furRoot, furTip, pow(vShell, 0.8)) * (0.5 + fur.rgb * 0.6);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * furLift;`
      );
  };

  return { geometry, material };
}

let built: ReturnType<typeof build> | null = null;

/**
 * 128×128, חוזרת על עצמה. RGB = גוון לכל ציצית (מוכפל בצבע השכבה),
 * A = גובה הסיב: ציציות מעוגלות על רשת מקופצת, ובתוכן סיבים דקים אקראיים.
 */
function furTexture(rand: () => number) {
  const cells = 6;
  const cs = TEX / cells;
  const clumps: { x: number; y: number; r: number; tone: number; tall: number }[] = [];
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      for (let k = 0; k < 3; k++) {
        clumps.push({
          x: (cx + rand()) * cs,
          y: (cy + rand()) * cs,
          r: cs * (0.7 + rand() * 0.5),
          tone: 0.4 + rand() * 0.6,
          tall: 0.7 + rand() * 0.3,
        });
      }
    }
  }
  const data = new Uint8Array(TEX * TEX * 4);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      let best = 0;
      let tone = 0.6;
      for (const c of clumps) {
        // מרחק מחזורי — הטקסטורה בלי תפרים
        let dx = Math.abs(x - c.x);
        let dy = Math.abs(y - c.y);
        if (dx > TEX / 2) dx = TEX - dx;
        if (dy > TEX / 2) dy = TEX - dy;
        const d = Math.hypot(dx, dy * 1.25) / c.r;
        if (d >= 1) continue;
        const h = Math.pow(1 - d, 0.55) * c.tall;
        if (h > best) {
          best = h;
          tone = c.tone;
        }
      }
      const strand = rand();
      const h = best * (0.45 + 0.55 * strand);
      const i = (y * TEX + x) * 4;
      const t = tone * (0.85 + strand * 0.3);
      data[i] = Math.min(255, t * 255);
      data[i + 1] = Math.min(255, t * 0.95 * 255);
      data[i + 2] = Math.min(255, t * 0.86 * 255);
      data[i + 3] = Math.min(255, h * 255);
    }
  }
  const tex = new THREE.DataTexture(data, TEX, TEX, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 3);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
