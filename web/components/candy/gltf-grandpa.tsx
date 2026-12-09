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
  GRANDPA_ROTATION_Y,
  type GrandpaAction,
  type GrandpaHandle,
} from "./grandpa-config";
import { WINDUP } from "@/lib/candy-engine";

/** משך המעבר בין קליפים (crossfade) */
const FADE = 0.2;
const FADE_THROW = 0.12;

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
  ref,
}: {
  modelUrl: string;
  animationsUrl?: string;
  ref?: Ref<GrandpaHandle>;
}) {
  const files = useGLTF(animationsUrl ? [modelUrl, animationsUrl] : [modelUrl], false, true);
  const model = files[0];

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
    </group>
  );
}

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
