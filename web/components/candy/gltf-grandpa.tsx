"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { createPortal, useFrame } from "@react-three/fiber";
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
import { HatModel } from "./hats";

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
 * סבא האמיתי מ-.glb (Rodin / Tripo / Meshy). נטען רק כשהקובץ קיים —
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
  ref,
  onReady,
}: {
  modelUrl: string;
  animationsUrl?: string;
  hat?: HatId;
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

  const fit = useMemo(() => fitOf(model.scene), [model.scene]);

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
      {/* הכובע הוא ילד של עצם הראש — זז עם כל הנהון וקפיצה. הכיפה בדגם עצמו */}
      {head && hat !== "kippah"
        ? createPortal(
            <group position={head.position} quaternion={head.quaternion} scale={head.scale}>
              <HatModel id={hat} />
            </group>,
            head.bone
          )
        : null}
    </group>
  );
}

type HeadAnchor = {
  bone: THREE.Bone;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
};
const heads = new WeakMap<THREE.Object3D, HeadAnchor | null>();

/**
 * איפה לשים כובע: קודקוד הראש, ברדיוס של הראש, **במרחב של עצם `Head`**.
 *
 * ⚠️ כמו ב-`handVertexOf`: בשלד של Rodin העצמות בחצי מקנה המידה של
 * הרשת, ולכן אי אפשר פשוט לשים את הכובע "מעל העצם". מודדים את
 * הורטקסים של הראש (משקל ≥ 0.5 לעצם הראש) **בתנוחת המנוחה**, בונים
 * מטריצה בעולם — קודקוד, זקוף, קנה מידה = חצי רוחב הראש — ומתרגמים
 * אותה למרחב המקומי של העצם (`boneWorld⁻¹ × hatWorld`). מאז הכובע
 * רוכב על העצם כמו הורטקסים עצמם. במטמון לפי סצנה, כמו `fitOf`.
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
  const bone = m.skeleton.bones[joint];
  scene.updateMatrixWorld(true);
  const idx = m.geometry.getAttribute("skinIndex");
  const w = m.geometry.getAttribute("skinWeight");
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < idx.count; i++) {
    let weight = 0;
    for (let k = 0; k < 4; k++) {
      const j = idx.getComponent(i, k);
      if (j === joint || j === headTop) weight += w.getComponent(i, k);
    }
    if (weight < 0.5) continue;
    m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
    box.expandByPoint(v);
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
  const local = bone.matrixWorld.clone().invert().multiply(hatWorld);
  const anchor: HeadAnchor = {
    bone,
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
  };
  local.decompose(anchor.position, anchor.quaternion, anchor.scale);
  heads.set(scene, anchor);
  return anchor;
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
function fitOf(scene: THREE.Object3D): Fit {
  const cached = fits.get(scene);
  if (cached) return cached;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const size = box.getSize(new THREE.Vector3());
  const s = size.y > 0 ? GRANDPA_HEIGHT / size.y : 1;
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

