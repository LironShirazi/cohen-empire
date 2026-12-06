"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import {
  CLIP_ALIASES,
  GRANDPA_HEIGHT,
  GRANDPA_ROTATION_Y,
  type GrandpaAction,
  type GrandpaHandle,
} from "./grandpa-config";

/**
 * סבא האמיתי מ-.glb (Rodin / Tripo / Meshy). נטען רק כשהקובץ קיים —
 * ההחלטה ב-`Grandpa` (grandpa.tsx). מגדיר את אותו `play()` כמו הדמות
 * המצוירת, כך שהמשחק לא יודע מי עומד שם.
 *
 * הדגם מנורמל לגובה `GRANDPA_HEIGHT` והרגליים מונחות על y=0, כך שקנה
 * מידה של קובץ (סנטימטרים? מטרים?) לא משנה.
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
  const files = useGLTF(animationsUrl ? [modelUrl, animationsUrl] : [modelUrl]);
  const model = files[0];
  const clips = useMemo(() => files.flatMap((f) => f.animations), [files]);

  const group = useRef<THREE.Group>(null);
  const { actions, mixer } = useAnimations(clips, group);

  // נרמול גובה ומיקום פעם אחת
  const fit = useMemo(() => {
    const box = new THREE.Box3().setFromObject(model.scene);
    const size = box.getSize(new THREE.Vector3());
    const s = size.y > 0 ? GRANDPA_HEIGHT / size.y : 1;
    const center = box.getCenter(new THREE.Vector3());
    return { s, x: -center.x * s, y: -box.min.y * s, z: -center.z * s };
  }, [model.scene]);

  // קליפ לכל פעולה לפי השמות ב-CLIP_ALIASES
  const byAction = useMemo(() => {
    const names = Object.keys(actions);
    const find = (a: GrandpaAction) =>
      CLIP_ALIASES[a]
        .map((alias) => names.find((n) => n.toLowerCase().includes(alias)))
        .find(Boolean);
    const map: Partial<Record<GrandpaAction, THREE.AnimationAction>> = {};
    for (const a of Object.keys(CLIP_ALIASES) as GrandpaAction[]) {
      const n = find(a);
      if (n && actions[n]) map[a] = actions[n]!;
    }
    // בלי idle מפורש — הקליפ הראשון בלולאה עדיף על פסל
    if (!map.idle && names[0]) map.idle = actions[names[0]] ?? undefined;
    return map;
  }, [actions]);

  const current = useRef<THREE.AnimationAction | null>(null);

  useEffect(() => {
    const idle = byAction.idle;
    if (!idle) return;
    idle.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.2).play();
    current.current = idle;

    // פעולה חד-פעמית שנגמרה — חזרה ל-idle
    const onFinished = (e: { action: THREE.AnimationAction }) => {
      if (e.action === idle) return;
      idle.reset().fadeIn(0.25).play();
      e.action.fadeOut(0.25);
      current.current = idle;
    };
    mixer.addEventListener("finished", onFinished);
    return () => {
      mixer.removeEventListener("finished", onFinished);
      idle.fadeOut(0.2);
    };
  }, [byAction, mixer]);

  useImperativeHandle(ref, () => ({
    play(name) {
      const next = byAction[name];
      if (!next || next === current.current) return;
      const cur = current.current;
      // זריקה לא קוטעת שמחה או עצב שעוד מתנגנים
      if (name === "throw" && cur && cur !== byAction.idle && cur !== byAction.throw && cur.isRunning()) {
        return;
      }
      next.reset();
      if (name !== "idle") {
        next.setLoop(THREE.LoopOnce, 1);
        next.clampWhenFinished = true;
      }
      next.fadeIn(0.12).play();
      cur?.fadeOut(0.12);
      current.current = next;
    },
  }));

  return (
    <group ref={group} rotation={[0, GRANDPA_ROTATION_Y, 0]}>
      <primitive
        object={model.scene}
        scale={fit.s}
        position={[fit.x, fit.y, fit.z]}
      />
    </group>
  );
}
