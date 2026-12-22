"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { useFrame } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import {
  CLIP_ALIASES,
  GLB_RELEASE_BONES,
  GLB_THROW,
  GRANDPA_HEIGHT,
  GRANDPA_MODEL_URL,
  GRANDPA_ROTATION_Y,
  type GrandpaAction,
  type GrandpaHandle,
} from "./grandpa-config";
import { WINDUP } from "@/lib/candy-engine";
import type { HatId } from "@/lib/candy-config";
import { HAT_WALLS, HatModel } from "./hats";
import { tuckUnderHat, type HatWall } from "./hat-fit";

/** משך המעבר בין קליפים (crossfade) */
const FADE = 0.2;
const FADE_THROW = 0.12;

/**
 * ההורדה מתחילה ברגע שהמודול נטען — לפני שה-Canvas עלה ולפני בדיקת
 * קובץ האנימציות. אותו מפתח מטמון כמו `useGLTF(url, false, true)` למטה
 * (מערך באורך 1 ומחרוזת זהים ב-useLoader), ואותו מפענח meshopt.
 * הדפדפן עצמו כבר התחיל עוד קודם, מה-`preload` ב-app/candy/page.tsx.
 */
if (typeof window !== "undefined") useGLTF.preload(GRANDPA_MODEL_URL, false, true);

/**
 * סבא (או סבתא — grandma.tsx) האמיתי מ-.glb (Rodin / Tripo / Meshy). נטען רק כשהקובץ קיים —
 * ההחלטה ב-`Grandpa` (grandpa.tsx). מגדיר את אותו `play()` כמו הדמות
 * המצוירת, כך שהמשחק לא יודע מי עומד שם.
 *
 * הדגם מנורמל לגובה `GRANDPA_HEIGHT` והרגליים מונחות על y=0, כך שקנה
 * מידה של קובץ (סנטימטרים? מטרים?) לא משנה.
 *
 * ⚠️ דחיסה: meshopt (המפענח מגיע בתוך three-stdlib — בלי CDN). Draco
 * כבוי בכוונה: drei היה מושך את המפענח מ-gstatic. קובץ דחוס ב-Draco
 * ייכשל בטעינה ויחזור לדמות המצוירת — docs/candy-game.md.
 */
export function GltfGrandpa({
  modelUrl,
  animationsUrl,
  hat = "kippah",
  height = GRANDPA_HEIGHT,
  ref,
  onReady,
}: {
  modelUrl: string;
  animationsUrl?: string;
  hat?: HatId;
  /** הגובה בעולם — הדגם מנורמל אליו (סבתא נמוכה מסבא) */
  height?: number;
  ref?: Ref<GrandpaHandle>;
  /** נקרא אחרי שהדגם נטען והורכב — רק אז "מתחילים" נפתח */
  onReady?: () => void;
}) {
  const files = useGLTF(animationsUrl ? [modelUrl, animationsUrl] : [modelUrl], false, true);
  const model = files[0];

  // ⚠️ ref ולא תלות: הקורא מעביר פונקציה חדשה בכל רינדור
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  });
  useEffect(() => {
    readyRef.current?.();
  }, []);

  // הקליפים + עותק שני של הזריקה: זריקה שמגיעה לפני שהקודמת נגמרה
  // עוברת לעותק השני ב-crossfade, במקום לקפוץ להתחלה
  const clips = useMemo(() => {
    const all = files.flatMap((f) => f.animations);
    const names = all.map((c) => c.name);
    const throwName = findClip(names, "throw");
    const throwClip = all.find((c) => c.name === throwName);
    return throwClip ? [...all, Object.assign(throwClip.clone(), { name: "__throw_b" })] : all;
  }, [files]);

  const group = useRef<THREE.Group>(null);
  const { actions, mixer } = useAnimations(clips, group);

  const fit = useMemo(() => fitOf(model.scene, height), [model.scene, height]);

  // הגבול של SkinnedMesh מחושב פעם אחת בתנוחת המנוחה — בקפיצת השמחה
  // הוא כבר לא נכון, ו-frustum culling היה מעלים את סבא בקצה המסך
  useEffect(() => {
    model.scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
    });
  }, [model.scene]);

  const hand = useMemo(() => handVertexOf(model.scene), [model.scene]);
  const head = useMemo(() => headAnchorOf(model.scene), [model.scene]);


  /**
   * קליפ לכל פעולה. ⚠️ נבנה ב-effect ולא ברינדור: `actions` של drei יוצר
   * את ה-AnimationAction בגישה הראשונה, מול `group.current` של אותו רגע —
   * ברינדור הראשון ה-ref עוד ריק, והפעולה נקשרת לשום דבר (סבא קפוא).
   */
  const acts = useRef<Acts | null>(null);
  const current = useRef<THREE.AnimationAction | null>(null);
  const holding = useRef(false);

  // מעבר חלק מהקליף הנוכחי לבא
  const fadeTo = useRef((next: THREE.AnimationAction, fade: number) => {
    const cur = current.current;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.fadeIn(fade).play();
    if (cur && cur !== next) cur.fadeOut(fade);
    current.current = next;
  });

  useEffect(() => {
    const byAction = buildActs(actions);
    acts.current = byAction;
    const idle = byAction.map.idle;
    if (!idle) return;
    idle.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    current.current = idle;

    // celebrate / sad / happy שנגמרו — חזרה ל-idle (הזריקה חוזרת ב-useFrame)
    const onFinished = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== current.current || e.action === idle || holding.current) return;
      idle.reset();
      fadeTo.current(idle, FADE);
    };
    mixer.addEventListener("finished", onFinished);
    return () => {
      mixer.removeEventListener("finished", onFinished);
      mixer.stopAllAction();
      acts.current = null;
    };
  }, [actions, mixer]);

  // הכובע אחרי הגולגולת. ⚠️ אחרי ה-useFrame של useAnimations (נרשם קודם),
  // כך שהעצמות כבר בתנוחה של הפריים הזה
  const hatRef = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = group.current;
    const h = hatRef.current;
    if (!g || !h || !head) return;
    g.updateWorldMatrix(true, true);
    skullMatrix(head, h.matrix).premultiply(SCRATCH.copy(g.matrixWorld).invert()).multiply(head.hatInBind);
    h.matrixWorldNeedsUpdate = true;
  });

  // השיער שבולט מחוץ לכובע מקופל פנימה — לכל כובע לפי הדופן שלו
  useEffect(() => {
    const wall = hat === "kippah" ? undefined : HAT_WALLS[hat];
    if (!head || !wall) return;
    return putHatOn(head, wall);
  }, [head, hat]);

  // הזריקה לא מתנגנת עד הסוף: ב-`end` היד כבר למטה וחוזרים ל-idle
  useFrame(() => {
    const cur = current.current;
    const byAction = acts.current;
    const idle = byAction?.map.idle;
    if (!cur || !byAction || !idle || !byAction.throws.includes(cur)) return;
    if (cur.time >= GLB_THROW.end) {
      idle.reset();
      fadeTo.current(idle, FADE);
    }
  });

  useImperativeHandle(ref, () => ({
    play(name, options) {
      if (!acts.current) return;
      const { map, throws } = acts.current;
      const cur = current.current;
      const hold = !!options?.hold;

      if (name === "throw") {
        if (!throws.length) return;
        // זריקה לא קוטעת שמחה או עצב שעוד מתנגנים
        if (cur && !throws.includes(cur) && cur !== map.idle && (cur.isRunning() || holding.current)) {
          return;
        }
        // באמצע זריקה — העותק השני, כדי שיהיה crossfade ולא קפיצה
        const next = cur && throws.includes(cur) && throws.length > 1 ? throws.find((t) => t !== cur)! : throws[0];
        next.reset();
        next.setLoop(THREE.LoopOnce, 1);
        next.clampWhenFinished = true;
        // מתחילים ב-start ומאיצים, כך שהיד ב-release בדיוק אחרי WINDUP
        next.time = GLB_THROW.start;
        next.setEffectiveTimeScale((GLB_THROW.release - GLB_THROW.start) / WINDUP);
        holding.current = false;
        fadeTo.current(next, FADE_THROW);
        return;
      }

      // בלי קליף happy — שמחה בלולאה
      const next = map[name] ?? (name === "happy" ? map.celebrate : undefined);
      if (!next) return;
      if (next === cur) {
        // אותה פעולה — רק עדכון "להישאר בה"
        if (hold && name !== "idle") {
          next.setLoop(THREE.LoopRepeat, Infinity);
          next.clampWhenFinished = false;
          next.paused = false;
        }
        holding.current = hold;
        return;
      }
      next.reset();
      if (name === "idle" || hold) {
        next.setLoop(THREE.LoopRepeat, Infinity);
      } else {
        next.setLoop(THREE.LoopOnce, 1);
        next.clampWhenFinished = true;
      }
      holding.current = hold && name !== "idle";
      fadeTo.current(next, FADE);
    },

    releasePoint(out) {
      if (!hand) return false;
      const v = hand.mesh.getVertexPosition(hand.index, new THREE.Vector3());
      v.applyMatrix4(hand.mesh.matrixWorld);
      out.x = v.x;
      out.y = v.y;
      out.z = v.z;
      return true;
    },
  }));

  return (
    <group ref={group} rotation={[0, GRANDPA_ROTATION_Y, 0]}>
      <group scale={fit.s} position={[fit.x, fit.y, fit.z]}>
        <primitive object={model.scene} />
      </group>
      {/* הכובע זז עם הגולגולת כמו שהיא מצוירת, לא עם עצם הראש — ראו `skullMatrix`.
          המטריצה נכתבת ב-useFrame, ולכן matrixAutoUpdate כבוי. הכיפה בדגם עצמו */}
      {head && hat !== "kippah" ? (
        <group ref={hatRef} matrixAutoUpdate={false}>
          <HatModel id={hat} />
        </group>
      ) : null}
    </group>
  );
}

type HeadAnchor = {
  mesh: THREE.SkinnedMesh;
  /** העצמות שמזיזות את הגולגולת, במשקל הממוצע שלהן על הורטקסים שמתחת לכובע */
  joints: { index: number; weight: number }[];
  /** הכובע במרחב ה-bind של הרשת: `skullMatrix × hatInBind` = הכובע בעולם */
  hatInBind: THREE.Matrix4;
  /** ההפך: ממרחב הגיאומטריה למרחב הכובע */
  toHat: THREE.Matrix4;
  /** מיקומי הורטקסים המקוריים — כדי לחזור אליהם בהחלפת כובע */
  rest: Float32Array;
  /** הטקסטורה בלי הכיפה — נבנית בפעם הראשונה שחובשים כובע (`hairOnlyMap`) */
  hairMap?: THREE.Texture | null;
};

/**
 * מקפל את השיער לתוך הכובע ומחליף לטקסטורה בלי כיפה. מחזיר את הפעולה ההפוכה.
 * ⚠️ הרשת והחומר משותפים (המטמון של useGLTF) — סבא אחד על המסך בכל רגע.
 */
function putHatOn(a: HeadAnchor, wall: HatWall) {
  writePositions(a, tuckUnderHat(a.rest, a.toHat, wall));
  const material = a.mesh.material as THREE.MeshStandardMaterial;
  const original = material.map;
  const hair = hairOnlyMap(a);
  if (hair) material.map = hair;
  return () => {
    writePositions(a, a.rest);
    material.map = original;
  };
}

/** כותב מיקומים לרשת דרך `setXYZ` — המיקומים ב-.glb מכווצים (meshopt quantization) */
function writePositions(a: HeadAnchor, values: Float32Array) {
  const pos = a.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, values[i * 3], values[i * 3 + 1], values[i * 3 + 2]);
  pos.needsUpdate = true;
}
const heads = new WeakMap<THREE.Object3D, HeadAnchor | null>();
const SCRATCH = new THREE.Matrix4();
const SCRATCH_B = new THREE.Matrix4();

/**
 * המטריצה שהגולגולת **באמת** זזה בה: `Σ wᵢ · Boneᵢ · BoneInverseᵢ` — אותו
 * linear blend skinning שה-shader מפעיל על הורטקסים — ממרחב ה-bind לעולם.
 *
 * ⚠️⚠️ למה לא פשוט ילד של עצם `Head`: ב-rig האוטומטי של Rodin **כל הראש**
 * (שיער, קרחת, כיפה) צבוע ~0.69 ל-`Head` ו-~0.31 ל-`Spine2`, ול-`Neck` אין
 * משקל בכלל. כשסבא מטה את הראש העצם מסתובבת עד הסוף, אבל הגולגולת רק
 * ~שני שלישים מהדרך — כובע שרכב על העצם הסתובב יותר מהראש שמתחתיו, והשיער
 * מלפנים (או מאחור) יצא דרכו. נמדד: סטייה של עד 0.53 רדיוס ראש ב-celebrate,
 * 0.4 ב-throw וב-happy. עם המטריצה הזו — עד 0.04, כלומר מה שבתנוחת המנוחה.
 * המטריצה לא בדיוק קשיחה (LBS מכווץ קצת בסיבוב גדול) — בדיוק כמו הראש.
 */
function skullMatrix(a: HeadAnchor, out: THREE.Matrix4) {
  const { mesh, joints } = a;
  const e = out.elements;
  e.fill(0);
  for (const { index, weight } of joints) {
    const m = SCRATCH_B.multiplyMatrices(
      mesh.skeleton.bones[index].matrixWorld,
      mesh.skeleton.boneInverses[index]
    ).elements;
    for (let k = 0; k < 16; k++) e[k] += m[k] * weight;
  }
  return out.premultiply(mesh.bindMatrixInverse).premultiply(mesh.matrixWorld).multiply(mesh.bindMatrix);
}

/**
 * איפה לשים כובע: קודקוד הראש, ברדיוס של הראש.
 *
 * ⚠️ כמו ב-`handVertexOf`: בשלד של Rodin העצמות בחצי מקנה המידה של
 * הרשת, ולכן אי אפשר פשוט לשים את הכובע "מעל העצם". מודדים את
 * הורטקסים של הראש (משקל ≥ 0.5 לעצם הראש) **בתנוחת המנוחה**, ובונים
 * מטריצה בעולם — קודקוד, זקוף, קנה מידה = חצי רוחב הראש. משם הכובע
 * עובר למרחב ה-bind של הרשת (`skullMatrix⁻¹ × hatWorld`) ורוכב על אותו
 * שקלול עצמות כמו הורטקסים שמתחתיו. במטמון לפי סצנה, כמו `fitOf`.
 */
function headAnchorOf(scene: THREE.Object3D): HeadAnchor | null {
  if (heads.has(scene)) return heads.get(scene)!;
  let mesh: THREE.SkinnedMesh | null = null;
  scene.traverse((o) => {
    if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  const m = mesh as THREE.SkinnedMesh | null;
  const joint = m?.skeleton.bones.findIndex((b) => HEAD_BONE.test(b.name)) ?? -1;
  if (!m || joint < 0) {
    heads.set(scene, null);
    return null;
  }
  const headTop = m.skeleton.bones.findIndex((b) => /headtop/i.test(b.name));
  scene.updateMatrixWorld(true);
  const idx = m.geometry.getAttribute("skinIndex");
  const w = m.geometry.getAttribute("skinWeight");
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const inHead: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < idx.count; i++) {
    let weight = 0;
    for (let k = 0; k < 4; k++) {
      const j = idx.getComponent(i, k);
      if (j === joint || j === headTop) weight += w.getComponent(i, k);
    }
    if (weight < 0.5) continue;
    m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
    box.expandByPoint(v);
    inHead.push(i);
    ys.push(v.y);
  }
  if (box.isEmpty()) {
    heads.set(scene, null);
    return null;
  }
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  // רוחב ולא עומק: בעומק נכנסים האף והעורף
  const r = (size.x / 2) * HAT_FIT.radius;
  const top = new THREE.Vector3(center.x, box.max.y - r * HAT_FIT.sink, center.z + r * HAT_FIT.back);
  const hatWorld = new THREE.Matrix4().compose(top, new THREE.Quaternion(), new THREE.Vector3(r, r, r));

  // המשקלים הממוצעים של מה שמתחת לכובע — מהקודקוד ועד רדיוס מתחתיו
  const sums = new Map<number, number>();
  let n = 0;
  inHead.forEach((i, at) => {
    if (ys[at] < box.max.y - r) return;
    n++;
    for (let k = 0; k < 4; k++) {
      const j = idx.getComponent(i, k);
      sums.set(j, (sums.get(j) ?? 0) + w.getComponent(i, k));
    }
  });
  // משקלים זניחים (0.01 לכתף) בחוץ, והשאר מנורמל ל-1
  const kept = [...sums].map(([index, s]) => ({ index, weight: s / n })).filter((j) => j.weight >= 0.02);
  const total = kept.reduce((a, j) => a + j.weight, 0);
  const pos = m.geometry.getAttribute("position");
  const rest = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    rest[i * 3] = pos.getX(i);
    rest[i * 3 + 1] = pos.getY(i);
    rest[i * 3 + 2] = pos.getZ(i);
  }
  const anchor: HeadAnchor = {
    mesh: m,
    joints: kept.map((j) => ({ index: j.index, weight: j.weight / total })),
    hatInBind: new THREE.Matrix4(),
    toHat: new THREE.Matrix4(),
    rest,
  };
  anchor.hatInBind.copy(skullMatrix(anchor, new THREE.Matrix4()).invert().multiply(hatWorld));
  anchor.toHat.copy(anchor.hatInBind).invert();
  unifySkullWeights(anchor);
  heads.set(scene, anchor);
  return anchor;
}

/**
 * מעל `SKULL_FROM` (במרחב הכובע: קודקוד = 0, רדיוס ראש = 1) כל ורטקס מקבל
 * **בדיוק** את המשקלים של `skullMatrix`, ובין `SKULL_FADE` ל-`SKULL_FROM`
 * מעבר הדרגתי מהמשקלים המקוריים. ב-rig של Rodin המשקלים על הגולגולת
 * מפוזרים (0.65–0.71 לראש, ועוד 0.01 לכתף פה ושם) — הבדל שלא רואים,
 * אבל בסיבוב חזק הוא הזיז את השיער ב-0.05 רדיוס ביחס לכובע. עם משקלים
 * זהים השיער והכובע עוברים **אותה** מטריצה, והקיפול של `tuckUnderHat`
 * נשמר בכל פריים של כל קליף.
 */
const SKULL_FROM = -0.9;
const SKULL_FADE = -1.15;

function unifySkullWeights(a: HeadAnchor) {
  const g = a.mesh.geometry;
  const idx = g.getAttribute("skinIndex") as THREE.BufferAttribute;
  const w = g.getAttribute("skinWeight") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const mix = new Map<number, number>();
  for (let i = 0; i < idx.count; i++) {
    const y = v.fromArray(a.rest, i * 3).applyMatrix4(a.toHat).y;
    if (y < SKULL_FADE) continue;
    const t = Math.min(1, (y - SKULL_FADE) / (SKULL_FROM - SKULL_FADE));
    mix.clear();
    for (let k = 0; k < 4; k++) {
      const j = idx.getComponent(i, k);
      mix.set(j, (mix.get(j) ?? 0) + w.getComponent(i, k) * (1 - t));
    }
    for (const { index, weight } of a.joints) mix.set(index, (mix.get(index) ?? 0) + weight * t);
    const top = [...mix].filter(([, x]) => x > 0).sort((p, q) => q[1] - p[1]).slice(0, 4);
    const sum = top.reduce((s, [, x]) => s + x, 0);
    for (let k = 0; k < 4; k++) {
      idx.setComponent(i, k, top[k]?.[0] ?? 0);
      w.setComponent(i, k, top[k] ? top[k][1] / sum : 0);
    }
  }
  idx.needsUpdate = true;
  w.needsUpdate = true;
}

/**
 * הטקסטורה של סבא בלי הכיפה, לשימוש כשהוא חובש כובע.
 *
 * הכיפה היא **טקסטורה** על הקרקפת, לא רשת נפרדת, ומאחור היא יורדת נמוך
 * משפת רוב הכובעים (עד −0.52 במרחב הכובע; השפות ב-−0.3 עד −0.39) — בלי
 * זה נשאר סהר שחור בין השפה לשיער. הזזת הורטקסים שלה למעלה קיפלה את
 * הרשת לכיס כהה, אז צובעים אותה כשיער: מוצאים את האי שלה ב-UV (טקסלים
 * כהים מתחת לורטקסים בחלק העליון של הראש — הגבות נמוכות מ-−0.7), וממלאים
 * אותו בצבע השיער שמסביב ועליו סיבים מריבוע שיער אמיתי (`hairPatch`).
 * פעם אחת לסצנה, ורק בפעם הראשונה שיש כובע.
 */
function hairOnlyMap(a: HeadAnchor): THREE.Texture | null {
  if (a.hairMap !== undefined) return a.hairMap;
  a.hairMap = null;
  const map = (a.mesh.material as THREE.MeshStandardMaterial).map;
  const img = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const uv = a.mesh.geometry.getAttribute("uv");
  if (!map || !img?.width || !uv || typeof document === "undefined") return null;
  const W = img.width;
  const H = img.height;
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  let px: Uint8ClampedArray<ArrayBuffer>;
  try {
    ctx.drawImage(img, 0, 0);
    px = ctx.getImageData(0, 0, W, H).data;
  } catch {
    return null;
  }
  const lum = (o: number) => (px[o] + px[o + 1] + px[o + 2]) / 3;

  // האי של הכיפה ב-UV
  const seeds: number[] = [];
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  const v = new THREE.Vector3();
  for (let i = 0; i < uv.count; i++) {
    if (v.fromArray(a.rest, i * 3).applyMatrix4(a.toHat).y < -0.7) continue;
    const x = Math.min(W - 1, Math.max(0, Math.floor(uv.getX(i) * W)));
    const t = uv.getY(i);
    const y = Math.min(H - 1, Math.max(0, Math.floor((map.flipY ? 1 - t : t) * H)));
    if (lum((y * W + x) * 4) >= KIPPAH_DARK) continue;
    seeds.push(x, y);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  if (x1 < 0) return null;
  // חלון העבודה: האי ועוד שוליים — להרחבת המסכה ולטבעת שמסביבה
  const pad = Math.ceil(W / 48);
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad);
  y1 = Math.min(H - 1, y1 + pad);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  // המסכה: מילוי מהטקסלים הכהים של הכיפה דרך כל מה שכהה מספיק להיות היא
  // או השוליים המעורבבים שלה — רק מה שמחובר אליה, לא כל דבר כהה בחלון
  const mask = new Uint8Array(bw * bh);
  const stack: number[] = [];
  for (let k = 0; k < seeds.length; k += 2) stack.push((seeds[k + 1] - y0) * bw + (seeds[k] - x0));
  while (stack.length) {
    const c = stack.pop()!;
    if (mask[c]) continue;
    const cx = c % bw;
    const cy = (c - cx) / bw;
    if (lum(((cy + y0) * W + cx + x0) * 4) >= KIPPAH_EDGE) continue;
    mask[c] = 1;
    if (cx > 0) stack.push(c - 1);
    if (cx < bw - 1) stack.push(c + 1);
    if (cy > 0) stack.push(c - bw);
    if (cy < bh - 1) stack.push(c + bw);
  }
  const grow = (m: Uint8Array, passes: number) => {
    for (let pass = 0; pass < passes; pass++) {
      const g = m.slice();
      for (let y = 1; y < bh - 1; y++)
        for (let x = 1; x < bw - 1; x++) {
          const c = y * bw + x;
          if (m[c - 1] || m[c + 1] || m[c - bw] || m[c + bw]) g[c] = 1;
        }
      m = g;
    }
    return m;
  };
  // מורחבת — שלא יישאר קו מתאר כהה סביב המילוי
  const todo = grow(mask, Math.ceil(W / 256));

  // צבע השיער: הממוצע בטבעת שמסביב, רק טקסלים אפורים-בהירים (לא עור, לא חולצה כהה)
  const near = grow(todo, Math.ceil(W / 512));
  const ring = grow(near, Math.ceil(W / 170));
  const ref = [0, 0, 0];
  let n = 0;
  for (let c = 0; c < ring.length; c++) {
    if (!ring[c] || near[c]) continue;
    const cx = c % bw;
    const o = ((y0 + (c - cx) / bw) * W + x0 + cx) * 4;
    const hi = Math.max(px[o], px[o + 1], px[o + 2]);
    const lo = Math.min(px[o], px[o + 1], px[o + 2]);
    if (lum(o) < 110 || hi - lo > 0.15 * hi) continue;
    ref[0] += px[o];
    ref[1] += px[o + 1];
    ref[2] += px[o + 2];
    n++;
  }
  if (!n) return null;
  for (let k = 0; k < 3; k++) ref[k] /= n;

  const detail = hairPatch(px, W, H, ref, { x0, y0, bw, near });
  for (let c = 0; c < todo.length; c++) {
    if (!todo[c]) continue;
    const cx = c % bw;
    const cy = (c - cx) / bw;
    const o = ((cy + y0) * W + cx + x0) * 4;
    const d = detail ? ((cy % HAIR_TILE) * HAIR_TILE + (cx % HAIR_TILE)) * 3 : -1;
    for (let k = 0; k < 3; k++) px[o + k] = ref[k] + (detail ? detail[d + k] * HAIR_GAIN : 0);
  }
  ctx.putImageData(new ImageData(px, W, H), 0, 0);

  // אותן הגדרות כמו המקור (flipY, colorSpace, wrap...) — רק מקור תמונה חדש,
  // כי `clone()` חולק את ה-Source עם הטקסטורה המקורית
  const hair = map.clone();
  hair.source = new THREE.Source(canvas);
  hair.needsUpdate = true;
  a.hairMap = hair;
  return hair;
}
/** ממוצע RGB שמתחתיו טקסל של ורטקס עליון נחשב כיפה. השיער אפור-בהיר */
const KIPPAH_DARK = 55;
/** בתוך האי: עד כאן כהה מספיק כדי להיות כיפה או השוליים המעורבבים שלה */
const KIPPAH_EDGE = 120;

/** צלע הריבוע של דוגמת השיער שממלאת את מקום הכיפה (טקסלים, במפה של 2048) */
const HAIR_TILE = 128;
/** הריבוע שנמצא חלש מהשיער שמסביב (בגלל הטשטוש בעיקר) — מחזקים את הסיבים */
const HAIR_GAIN = 1.5;

/**
 * הסיבים בלבד (בלי הצבע) מריבוע שיער אמיתי ליד הכיפה, כאריח שחוזר בלי
 * תפרים. מוסיפים אותו לצבע הממוצע: מילוי אחיד נראה כמו כתם מרוח, ו"גידול"
 * מהשוליים פנימה יצא פסים ישרים עם עור ושוליים כהים מתוכם.
 *
 * הריבוע: הקרוב ביותר לכיפה שכל הטקסלים בו קרובים לצבע השיער ושאינו
 * נוגע במסכה. הסיבים = הריבוע פחות טשטוש שלו; האריח = שקלול סינוס בין
 * הריבוע לבין הריבוע מוזז בחצי, כך שהקצוות שלו נפגשים ברציפות.
 */
function hairPatch(
  px: Uint8ClampedArray,
  W: number,
  H: number,
  ref: number[],
  win: { x0: number; y0: number; bw: number; near: Uint8Array }
): Float32Array | null {
  const P = HAIR_TILE;
  // טבלת סכומים של "טקסל שיער" על כל המפה
  const S = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const wx = x - win.x0;
      const wy = y - win.y0;
      const inMask = wx >= 0 && wx < win.bw && wy >= 0 && wy * win.bw < win.near.length && win.near[wy * win.bw + wx];
      const ok =
        !inMask &&
        Math.abs(px[o] - ref[0]) < 60 &&
        Math.abs(px[o + 1] - ref[1]) < 60 &&
        Math.abs(px[o + 2] - ref[2]) < 60;
      row += ok ? 1 : 0;
      S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row;
    }
  }
  const cx = win.x0 + win.bw / 2;
  const cy = win.y0 + win.near.length / win.bw / 2;
  let best = Infinity;
  let bx = -1;
  let by = -1;
  for (let y = 0; y + P <= H; y += 8)
    for (let x = 0; x + P <= W; x += 8) {
      const sum = S[(y + P) * (W + 1) + x + P] - S[y * (W + 1) + x + P] - S[(y + P) * (W + 1) + x] + S[y * (W + 1) + x];
      if (sum < P * P) continue;
      const d = (x + P / 2 - cx) ** 2 + (y + P / 2 - cy) ** 2;
      if (d < best) [best, bx, by] = [d, x, y];
    }
  if (bx < 0) return null;

  // הסיבים: הריבוע פחות טשטוש תיבה (25 טקסלים, מחזורי) בשני הצירים
  const raw = new Float32Array(P * P * 3);
  for (let y = 0; y < P; y++)
    for (let x = 0; x < P; x++)
      for (let k = 0; k < 3; k++) raw[(y * P + x) * 3 + k] = px[((by + y) * W + bx + x) * 4 + k];
  const blur = raw.slice();
  const R = 12;
  for (const axis of [0, 1]) {
    const src = blur.slice();
    for (let y = 0; y < P; y++)
      for (let x = 0; x < P; x++)
        for (let k = 0; k < 3; k++) {
          let acc = 0;
          for (let t = -R; t <= R; t++) {
            const xx = axis ? x : (x + t + P) % P;
            const yy = axis ? (y + t + P) % P : y;
            acc += src[(yy * P + xx) * 3 + k];
          }
          blur[(y * P + x) * 3 + k] = acc / (2 * R + 1);
        }
  }
  const fine = raw.map((value, i) => value - blur[i]);
  const tile = new Float32Array(P * P * 3);
  const w1 = (i: number) => Math.sin((Math.PI * (i + 0.5)) / P) ** 2;
  for (let y = 0; y < P; y++)
    for (let x = 0; x < P; x++) {
      const w = w1(x) * w1(y);
      const o = ((y + P / 2) % P) * P + ((x + P / 2) % P);
      for (let k = 0; k < 3; k++) tile[(y * P + x) * 3 + k] = w * fine[(y * P + x) * 3 + k] + (1 - w) * fine[o * 3 + k];
    }
  return tile;
}

/** "Head" או "mixamorig:Head" — לא HeadTop_End */
const HEAD_BONE = /(^|[:|_])head$/i;

/**
 * כיוונון ההלבשה על הדגם הנוכחי: רדיוס הכובע ביחס לחצי רוחב הראש,
 * כמה להוריד מהקודקוד (ביחידות רדיוס) וכמה להזיז אחורה (+ = אל הפנים).
 * נמדד בצילומים — דגם אחר = לבדוק שוב.
 */
const HAT_FIT = { radius: 1, sink: 0.42, back: -0.08 };

type Acts = {
  map: Partial<Record<GrandpaAction, THREE.AnimationAction>>;
  /** הזריקה ועותק שני שלה (`__throw_b`) */
  throws: THREE.AnimationAction[];
};

function buildActs(actions: Record<string, THREE.AnimationAction | null>): Acts {
  const names = Object.keys(actions).filter((n) => n !== "__throw_b");
  const map: Acts["map"] = {};
  for (const a of Object.keys(CLIP_ALIASES) as GrandpaAction[]) {
    const n = findClip(names, a);
    if (n && actions[n]) map[a] = actions[n]!;
  }
  // בלי idle מפורש — הקליפ הראשון בלולאה עדיף על פסל
  if (!map.idle && names[0]) map.idle = actions[names[0]] ?? undefined;
  const throwB = map.throw ? actions.__throw_b : null;
  return { map, throws: [map.throw, throwB].filter(Boolean) as THREE.AnimationAction[] };
}

/**
 * הנקודה שממנה הסוכריה יוצאת: **ורטקס** על כף היד, לא מיקום העצם.
 * ⚠️ בשלד של Rodin העצמות בחצי מקנה המידה של הרשת (מטריצות ה-bind
 * מפצות), ולכן מיקום עולם של `RightHand` נמצא בערך באמצע הדרך לאגן —
 * לא איפה שרואים את היד. הורטקס עם המשקל הגבוה ביותר לעצם, אחרי skinning,
 * הוא בדיוק היד שעל המסך.
 */
function handVertexOf(scene: THREE.Object3D) {
  let mesh: THREE.SkinnedMesh | null = null;
  scene.traverse((o) => {
    if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  const m = mesh as THREE.SkinnedMesh | null;
  if (!m) return null;
  const bones = m.skeleton.bones.map((b) => b.name);
  const joint = GLB_RELEASE_BONES.map((n) => bones.indexOf(n)).find((i) => i >= 0);
  if (joint === undefined) return null;
  const idx = m.geometry.getAttribute("skinIndex");
  const w = m.geometry.getAttribute("skinWeight");
  let best = -1;
  let bestW = 0;
  for (let i = 0; i < idx.count; i++) {
    for (let k = 0; k < 4; k++) {
      if (idx.getComponent(i, k) === joint && w.getComponent(i, k) > bestW) {
        bestW = w.getComponent(i, k);
        best = i;
      }
    }
  }
  return best >= 0 ? { mesh: m, index: best } : null;
}

type Fit = { s: number; x: number; y: number; z: number };
const fits = new WeakMap<THREE.Object3D, Fit>();

/**
 * נרמול גובה ומיקום — פעם אחת לכל סצנה. ⚠️ במטמון לפי הסצנה: היא נשמרת
 * במטמון של useGLTF, ובהרכבה חוזרת היא כבר מחוברת לעולם — מדידה שנייה
 * הייתה כוללת את קנה המידה של סבא. ⚠️ updateMatrixWorld לפני המדידה:
 * הגבול של SkinnedMesh (precise) מחושב מהעצמות, ובטעינה הטריה המטריצות
 * שלהן עוד לא חושבו.
 */
function fitOf(scene: THREE.Object3D, height: number): Fit {
  const cached = fits.get(scene);
  if (cached) return cached;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const size = box.getSize(new THREE.Vector3());
  const s = size.y > 0 ? height / size.y : 1;
  const center = box.getCenter(new THREE.Vector3());
  const fit = { s, x: -center.x * s, y: -box.min.y * s, z: -center.z * s };
  fits.set(scene, fit);
  return fit;
}

/** שם הקליף הראשון שמתאים לאחד הכינויים של הפעולה (CLIP_ALIASES) */
function findClip(names: string[], action: GrandpaAction) {
  return CLIP_ALIASES[action]
    .map((alias) => names.find((n) => n.toLowerCase().includes(alias)))
    .find(Boolean);
}

