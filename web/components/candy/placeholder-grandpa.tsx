"use client";

import { useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  ACTION_SECONDS,
  type GrandpaAction,
  type GrandpaHandle,
} from "./grandpa-config";
import { WINDUP } from "@/lib/candy-engine";
import type { HatId } from "@/lib/candy-config";
import { HatModel } from "./hats";

/**
 * סבא מפרימיטיבים — עד שיגיע ה-.glb האמיתי (grandpa-config.ts).
 *
 * כובע טמבל, משקפיים, שפם לבן ושקית סוכריות ביד שמאל. כל האנימציות
 * פרוצדורליות ב-useFrame, בלי state של React: `play()` רק רושם מה
 * לנגן ומתי זה התחיל.
 *
 * הזרוע הזורקת היא זו שב-+X (מימין במסך), מול `RELEASE_POS`.
 */

const C = {
  skin: "#f0c6a0",
  hair: "#f4f1ea",
  shirt: "#dbe8f5",
  vest: "#9a5b2e",
  pants: "#3b4256",
  shoe: "#4a2c17",
  hat: "#2e6fb8",
  glasses: "#1a1206",
  bag: "#e4002b",
  bagTop: "#ffd400",
};

/** רדיוס הראש של הדמות המצוירת — הכובעים (hats.tsx) בנויים ביחידות שלו */
const HEAD_R = 0.23;

export function PlaceholderGrandpa({ ref, hat = "kippah" }: { ref?: Ref<GrandpaHandle>; hat?: HatId }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const action = useRef<{ name: GrandpaAction; start: number; hold?: boolean }>({
    name: "idle",
    start: 0,
  });
  const clock = useRef(0);

  useImperativeHandle(ref, () => ({
    play(name, options) {
      // זריקה לא קוטעת שמחה או עצב — הן הרגע הרגשי, והזריקה הבאה תגיע
      const cur = action.current;
      const busy =
        cur.name !== "idle" &&
        cur.name !== "throw" &&
        clock.current - cur.start < ACTION_SECONDS[cur.name];
      if (name === "throw" && busy) return;
      action.current = { name, start: clock.current, hold: options?.hold };
    },
  }));

  // חומרים פעם אחת — לא בכל רינדור
  const mats = useMemo(() => {
    // DoubleSide לכובע ולווסט: הם גלילים פתוחים, ומלמטה רואים את הפנים
    const m = (color: string) =>
      new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
    return Object.fromEntries(
      Object.entries(C).map(([k, v]) => [k, m(v)])
    ) as Record<keyof typeof C, THREE.MeshLambertMaterial>;
  }, []);

  useFrame((_, dt) => {
    clock.current += Math.min(dt, 0.05);
    const t = clock.current;
    const a = action.current;
    let local = t - a.start;
    if (a.name !== "idle" && !a.hold && local > ACTION_SECONDS[a.name]) {
      action.current = { name: "idle", start: t };
      local = 0;
    }
    const name = action.current.name;
    if (!root.current || !body.current || !head.current || !armR.current || !armL.current) return;

    // ברירת מחדל: נשימה ונדנוד קל
    const breathe = Math.sin(t * 2.2);
    let rootY = 0;
    let bodyRotX = 0;
    let bodyRotY = Math.sin(t * 0.7) * 0.06;
    let headRotX = Math.sin(t * 1.1) * 0.04;
    let headRotY = Math.sin(t * 0.6) * 0.15;
    let rX = 0.08 + breathe * 0.04;
    let rZ = 0.12;
    let lX = -0.25;
    let lZ = -0.15;

    if (name === "throw") {
      const p = local / ACTION_SECONDS.throw;
      const wind = WINDUP / ACTION_SECONDS.throw;
      if (p < wind) {
        // תנופה לאחור ולמעלה
        const k = easeOut(p / wind);
        rX = 0.08 + k * 2.5;
        bodyRotY = -0.25 * k;
      } else {
        // הצלפה קדימה ואז חזרה רכה
        const k = (p - wind) / (1 - wind);
        const snap = k < 0.35 ? easeOut(k / 0.35) : 1;
        const back = k < 0.35 ? 0 : easeInOut((k - 0.35) / 0.65);
        rX = 2.58 - snap * 3.6 + back * 1.1;
        bodyRotY = -0.25 + snap * 0.45 - back * 0.2;
        bodyRotX = 0.12 * snap * (1 - back);
      }
      rZ = 0.2;
    } else if (name === "celebrate") {
      const wave = Math.sin(local * 14);
      rootY = Math.abs(Math.sin(local * 7)) * 0.18;
      rZ = 2.5 + wave * 0.25;
      lZ = -2.5 - wave * 0.25;
      rX = 0;
      lX = 0;
      headRotX = -0.15;
      headRotY = 0;
    } else if (name === "happy") {
      // שמחה רגועה (סוף משחק טוב): נדנוד, ראש מוטה, ידיים קצת פתוחות
      const sway = Math.sin(local * 4);
      bodyRotY = sway * 0.12;
      rootY = Math.abs(Math.sin(local * 4)) * 0.04;
      headRotX = -0.12;
      headRotY = sway * 0.15;
      rZ = 0.7 + sway * 0.1;
      lZ = -0.7 + sway * 0.1;
      rX = 0;
      lX = 0;
    } else if (name === "sad") {
      headRotX = 0.38;
      headRotY = Math.sin(local * 9) * 0.25 * Math.max(0, 1 - local / ACTION_SECONDS.sad);
      bodyRotX = 0.12;
      rX = -0.1;
      rZ = 0.02;
      lZ = -0.02;
      rootY = -0.03;
    }

    root.current.position.y = rootY;
    body.current.rotation.set(bodyRotX, bodyRotY, 0);
    body.current.scale.y = 1 + breathe * 0.008;
    head.current.rotation.set(headRotX, headRotY, 0);
    armR.current.rotation.set(-rX, 0, rZ);
    armL.current.rotation.set(lX, 0, lZ);
  });

  return (
    <group ref={root}>
      {/* רגליים */}
      {[-0.13, 0.13].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh material={mats.pants} position={[0, 0.42, 0]}>
            <cylinderGeometry args={[0.1, 0.09, 0.8, 10]} />
          </mesh>
          <mesh material={mats.shoe} position={[0, 0.05, 0.05]}>
            <boxGeometry args={[0.17, 0.1, 0.3]} />
          </mesh>
        </group>
      ))}

      <group ref={body} position={[0, 0.82, 0]}>
        {/* חולצה + וסט + כרס */}
        <mesh material={mats.shirt} position={[0, 0.38, 0]}>
          <capsuleGeometry args={[0.3, 0.42, 4, 12]} />
        </mesh>
        <mesh material={mats.vest} position={[0, 0.32, 0.02]} scale={[1.04, 1, 1.02]}>
          <cylinderGeometry args={[0.31, 0.32, 0.5, 14, 1, true]} />
        </mesh>
        <mesh material={mats.vest} position={[0, 0.2, 0.12]} scale={[1, 0.9, 0.8]}>
          <sphereGeometry args={[0.27, 14, 10]} />
        </mesh>

        {/* זרוע זורקת (+X). הציר בכתף, הזרוע תלויה כלפי מטה */}
        <group ref={armR} position={[0.36, 0.68, 0]}>
          <mesh material={mats.shirt} position={[0, -0.27, 0]}>
            <capsuleGeometry args={[0.075, 0.4, 4, 8]} />
          </mesh>
          <mesh material={mats.skin} position={[0, -0.56, 0]}>
            <sphereGeometry args={[0.08, 10, 8]} />
          </mesh>
        </group>

        {/* זרוע שמאל + שקית הסוכריות */}
        <group ref={armL} position={[-0.36, 0.68, 0]}>
          <mesh material={mats.shirt} position={[0, -0.27, 0]}>
            <capsuleGeometry args={[0.075, 0.4, 4, 8]} />
          </mesh>
          <mesh material={mats.skin} position={[0, -0.56, 0]}>
            <sphereGeometry args={[0.08, 10, 8]} />
          </mesh>
          <mesh material={mats.bag} position={[0, -0.72, 0.06]}>
            <boxGeometry args={[0.24, 0.26, 0.16]} />
          </mesh>
          <mesh material={mats.bagTop} position={[0, -0.57, 0.06]}>
            <boxGeometry args={[0.25, 0.05, 0.17]} />
          </mesh>
        </group>

        {/* ראש */}
        <group ref={head} position={[0, 0.92, 0]}>
          <mesh material={mats.skin}>
            <sphereGeometry args={[0.23, 18, 14]} />
          </mesh>
          {/* אף */}
          <mesh material={mats.skin} position={[0, -0.01, 0.23]}>
            <sphereGeometry args={[0.05, 10, 8]} />
          </mesh>
          {/* אוזניים */}
          {[-0.23, 0.23].map((x) => (
            <mesh key={x} material={mats.skin} position={[x, 0, 0]} scale={[0.5, 1, 0.8]}>
              <sphereGeometry args={[0.06, 8, 6]} />
            </mesh>
          ))}
          {/* שיער לבן בצדדים ומאחור */}
          <mesh material={mats.hair} position={[0, 0.02, -0.03]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.2, 0.055, 8, 20, Math.PI * 1.25]} />
          </mesh>
          {/* שפם */}
          <mesh material={mats.hair} position={[0, -0.08, 0.21]} rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.03, 0.14, 4, 8]} />
          </mesh>
          {/* משקפיים */}
          {[-0.085, 0.085].map((x) => (
            <mesh key={x} material={mats.glasses} position={[x, 0.05, 0.215]}>
              <torusGeometry args={[0.055, 0.012, 6, 16]} />
            </mesh>
          ))}
          {[-0.085, 0.085].map((x) => (
            <mesh key={`e${x}`} material={mats.glasses} position={[x, 0.05, 0.205]}>
              <sphereGeometry args={[0.018, 6, 6]} />
            </mesh>
          ))}
          <mesh material={mats.glasses} position={[0, 0.06, 0.225]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.008, 0.008, 0.06, 4]} />
          </mesh>
          {/* כובע טמבל — "הכיפה" של הדמות המצוירת; כובע שנבחר מחליף אותו */}
          {hat === "kippah" ? (
            <>
              <mesh material={mats.hat} position={[0, 0.17, 0]}>
                <coneGeometry args={[0.27, 0.32, 16, 1, true]} />
              </mesh>
              <mesh material={mats.hat} position={[0, 0.31, 0]}>
                <sphereGeometry args={[0.045, 8, 6]} />
              </mesh>
            </>
          ) : (
            <group position={[0, HEAD_R, 0]} scale={HEAD_R}>
              <HatModel id={hat} />
            </group>
          )}
        </group>
      </group>
    </group>
  );
}

function easeOut(x: number) {
  return 1 - (1 - x) * (1 - x);
}
function easeInOut(x: number) {
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}
