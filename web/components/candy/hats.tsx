"use client";

import { useMemo } from "react";
import * as THREE from "three";
import type { HatId } from "@/lib/candy-config";
import type { HatWall } from "./hat-fit";
import { PapakhaHat, PAPAKHA_WALL } from "./papakha";
import { SombreroHat, SOMBRERO_WALL } from "./sombrero";

/**
 * הכובעים של סבא — פרימיטיבים בלבד, בלי קבצים להוריד.
 *
 * יחידות: **רדיוס ראש = 1**, והראשית היא **קודקוד הראש** (y למעלה,
 * +z אל הפנים). מי שמלביש (gltf-grandpa / placeholder-grandpa) ממקם את
 * הקבוצה בקודקוד ומקנה לרדיוס הראש שלו — כך אותו כובע יושב על שני הסבים.
 * הכובע יורד ~0.35 מתחת לקודקוד, כדי שיחבוש את הראש ולא ירחף מעליו.
 *
 * `kippah` לא מצויר כאן — הכיפה היא חלק מהדגם עצמו.
 */
export function HatModel({ id }: { id: HatId }) {
  const m = useHatMaterials();
  switch (id) {
    case "party":
      return (
        <group position={PARTY.position} rotation={PARTY.rotation}>
          <mesh material={m.party} position={[0, 0.72, 0]}>
            <coneGeometry args={[0.86, 1.5, 24, 1, true]} />
          </mesh>
          {[0.22, 0.62, 1.0].map((y) => {
            const r = 0.86 * (1 - y / 1.5);
            return (
              <mesh key={y} material={m.partyStripe} position={[0, y, 0]}>
                <cylinderGeometry args={[r - 0.05, r + 0.005, 0.14, 24, 1, true]} />
              </mesh>
            );
          })}
          <mesh material={m.partyStripe} position={[0, 1.52, 0]}>
            <sphereGeometry args={[0.19, 12, 10]} />
          </mesh>
        </group>
      );
    case "chef":
      return (
        <group position={CHEF.position} scale={CHEF.scale}>
          <mesh material={m.white} position={[0, 0.38, 0]}>
            <cylinderGeometry args={[0.86, 0.8, 0.76, 24, 1, true]} />
          </mesh>
          <mesh material={m.cream} position={[0, 0.08, 0]}>
            <cylinderGeometry args={[0.83, 0.83, 0.18, 24, 1, true]} />
          </mesh>
          {/* הפוף: טבעת כדורים וכדור באמצע */}
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i / 6) * Math.PI * 2;
            return (
              <mesh key={i} material={m.white} position={[Math.cos(a) * 0.55, 0.95, Math.sin(a) * 0.55]}>
                <sphereGeometry args={[0.46, 14, 10]} />
              </mesh>
            );
          })}
          <mesh material={m.white} position={[0, 1.1, 0]}>
            <sphereGeometry args={[0.6, 16, 12]} />
          </mesh>
        </group>
      );
    case "sombrero":
      return <SombreroHat />;
    case "fedora":
      return (
        <group position={FEDORA.position} rotation={FEDORA.rotation}>
          <mesh material={m.felt}>
            <cylinderGeometry args={[1.32, 1.32, 0.06, 32]} />
          </mesh>
          <mesh material={m.felt} position={[0, 0.42, 0]}>
            <cylinderGeometry args={[0.7, 0.86, 0.84, 24]} />
          </mesh>
          {/* השקע בראש המגבעת */}
          <mesh material={m.feltDark} position={[0, 0.845, 0]} scale={[1, 0.18, 0.6]}>
            <sphereGeometry args={[0.55, 16, 8]} />
          </mesh>
          <mesh material={m.ribbon} position={[0, 0.13, 0]}>
            <cylinderGeometry args={[0.84, 0.865, 0.2, 24, 1, true]} />
          </mesh>
        </group>
      );
    case "papakha":
      return <PapakhaHat />;
    case "crown":
      return (
        <group position={CROWN.position} scale={CROWN.scale}>
          {/* כיפת קטיפה בתוך הכתר — שלא תציץ הכיפה של הדגם בין השיניים */}
          <mesh material={m.velvet} position={[0, 0.2, 0]} scale={[1, 0.75, 1]}>
            <sphereGeometry args={[0.8, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
          <mesh material={m.gold} position={[0, 0.25, 0]}>
            <cylinderGeometry args={[0.84, 0.8, 0.5, 24, 1, true]} />
          </mesh>
          {Array.from({ length: 7 }, (_, i) => {
            const a = (i / 7) * Math.PI * 2 + Math.PI / 2;
            const x = Math.cos(a) * 0.83;
            const z = Math.sin(a) * 0.83;
            return (
              <group key={i} position={[x, 0.68, z]}>
                <mesh material={m.gold}>
                  <coneGeometry args={[0.2, 0.42, 4]} />
                </mesh>
                <mesh material={m.gold} position={[0, 0.25, 0]}>
                  <sphereGeometry args={[0.08, 8, 6]} />
                </mesh>
              </group>
            );
          })}
          {/* אבני חן — אדום (המירוץ) באמצע, כחול משני הצדדים */}
          {[
            [0, m.ruby],
            [0.6, m.sapphire],
            [-0.6, m.sapphire],
          ].map(([a, mat]) => (
            <mesh
              key={String(a)}
              material={mat as THREE.Material}
              position={[Math.sin(a as number) * 0.85, 0.27, Math.cos(a as number) * 0.85]}
            >
              <sphereGeometry args={[0.12, 10, 8]} />
            </mesh>
          ))}
        </group>
      );
    default:
      return null;
  }
}

// ── מה כל כובע מכסה (hat-fit.ts) ─────────────────────────────────
// הטרנספורמציה כאן היא זו שב-JSX למעלה. משנים כובע — מעדכנים גם את הדופן.

/** חרוט פתוח: רדיוס 0.86 בבסיס, גובה 1.5 */
const PARTY: HatWall = {
  position: [0, -0.36, -0.05],
  rotation: [0, 0, 0.08],
  wall: [
    [0.86, -0.03],
    [0, 1.47],
  ],
};
/**
 * הראש בגובה השפה ארוך מקדימה לאחור (0.9 לפנים, 1.13 לעורף) ורק 0.9 לצדדים.
 * כובע עגול ברדיוס 0.8 בלי שוליים משאיר בעורף 0.33 לאסוף, וזה נראה כמדף
 * שיער מרוח מעבר לשפה כשסבא מרכין ראש. לכן הטבח והכתר סגלגלים כמו כובע
 * אמיתי: עמוקים יותר ומוזזים לאחור — מלפנים ומהצדדים אותו גודל בדיוק.
 */
const OVAL: Pick<HatWall, "scale"> = { scale: [1, 1, 1.14] };
const OVAL_BACK = -0.1;

/** הגליל (0.8 → 0.86), ומעליו הפוף סוגר */
const CHEF: HatWall = {
  position: [0, -0.38, OVAL_BACK],
  rotation: [0, 0, 0],
  ...OVAL,
  wall: [
    [0.8, -0.01],
    [0.86, 0.76],
    [0.86, 1.0],
  ],
};
/** הכתר (0.86 → 0.7) — סגור למעלה. השוליים לא נחשבים: מתחתם רואים */
const FEDORA: HatWall = {
  position: [0, -0.34, 0],
  rotation: [-0.06, 0, 0.1],
  wall: [
    [0.86, 0],
    [0.7, 0.84],
  ],
};
/** כיפת הקטיפה בתוך הכתר: חצי כדור 0.8 בגובה 0.2, מכווץ ל-0.75 */
const velvet = (y: number): [number, number] => [0.8 * Math.sqrt(Math.max(0, 1 - ((y - 0.2) / 0.6) ** 2)), y];
/** הטבעת עד 0.5, ומעליה — בין השיניים — רק כיפת הקטיפה */
const CROWN: HatWall = {
  position: [0, -0.3, OVAL_BACK],
  rotation: [0, 0, 0],
  ...OVAL,
  wall: [[0.8, 0], [0.84, 0.49], velvet(0.5), velvet(0.6), velvet(0.7), velvet(0.75), [0, 0.8]],
};

export const HAT_WALLS: Partial<Record<HatId, HatWall>> = {
  party: PARTY,
  chef: CHEF,
  sombrero: SOMBRERO_WALL,
  fedora: FEDORA,
  papakha: PAPAKHA_WALL,
  crown: CROWN,
};

/** חומרים פעם אחת לכל המופעים — לא בכל רינדור */
let shared: ReturnType<typeof makeMaterials> | null = null;

function makeMaterials() {
  const l = (color: string, side: THREE.Side = THREE.DoubleSide) =>
    new THREE.MeshLambertMaterial({ color, side });
  return {
    party: l("#ff4f9a"),
    partyStripe: l("#ffd400"),
    white: l("#ffffff"),
    cream: l("#eee6d6"),
    band: l("#e4002b"),
    felt: l("#4b4f5c"),
    feltDark: l("#3a3d47"),
    ribbon: l("#1d1d22"),
    velvet: l("#9e1030"),
    gold: new THREE.MeshStandardMaterial({
      color: "#ffc93c",
      metalness: 0.55,
      roughness: 0.3,
      emissive: "#a86b00",
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    }),
    ruby: new THREE.MeshStandardMaterial({ color: "#e4002b", roughness: 0.2, emissive: "#600010" }),
    sapphire: new THREE.MeshStandardMaterial({ color: "#2e6fde", roughness: 0.2, emissive: "#0a2266" }),
  };
}

function useHatMaterials() {
  return useMemo(() => (shared ??= makeMaterials()), []);
}
