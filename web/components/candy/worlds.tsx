"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { WORLDS, type WorldId } from "@/lib/candy-config";

/**
 * העולמות של המשחק (בסגנון Icy Tower: עולם חדש כל `WORLD_EVERY` סוכריות).
 *
 * כולם פרימיטיבים בלבד — בלי טקסטורות להוריד, חוץ משלט אחד שמצויר
 * על canvas. רק העולם הנוכחי מורכב, כך שמספר קריאות הציור לא גדל.
 * הקרקע והשביל באותו מקום בכל העולמות: המשחק עצמו לא זז, רק התפאורה.
 * השמיים הם רקע CSS מאחורי הקנבס (`WORLDS[].sky`, candy-game.tsx).
 */
export function WorldBackdrop({ index }: { index: number }) {
  const w = WORLDS[index] ?? WORLDS[0];
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -4]}>
        <planeGeometry args={[40, 30]} />
        <meshLambertMaterial color={w.ground} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, -1.5]}>
        <planeGeometry args={[1.6, 8]} />
        <meshLambertMaterial color={PATH[w.id]} />
      </mesh>
      {w.id === "home" ? <Home /> : null}
      {w.id === "shul" ? <Shul /> : null}
      {w.id === "grocery" ? <Grocery /> : null}
      {w.id === "field" ? <Field /> : null}
      {w.id === "barn" ? <Barn /> : null}
    </group>
  );
}

const PATH: Record<WorldId, string> = {
  home: "#e8d5a9",
  shul: "#efe6d2",
  grocery: "#d6d1c6",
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
      </group>
      <Tree x={-3.6} z={-5.5} />
      <Tree x={3.8} z={-6} s={1.2} />
      <Tree x={-2.6} z={-2.2} s={0.7} />
      {/* דגלי ישראל — יום העצמאות */}
      {[-2.2, 2.2].map((x) => (
        <group key={x} position={[x, 0, -6.6]}>
          <mesh position={[0, 1.2, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 2.4, 6]} />
            <L color="#d9d9d9" />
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

function useSignTexture(text: string) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 112;
    const x = c.getContext("2d")!;
    x.fillStyle = "#0b2a5b";
    x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = "#ffd400";
    x.lineWidth = 8;
    x.strokeRect(6, 6, c.width - 12, c.height - 12);
    x.fillStyle = "#ffd400";
    x.font = "bold 60px 'Secular One', 'Rubik', Arial, sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.direction = "rtl";
    x.fillText(text, c.width / 2, c.height / 2 + 4);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [text]);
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
  const sign = useSignTexture("המכולת של סבא");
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

// ── 4. השדה ─────────────────────────────────────────────────────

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

// ── 5. הרפת ─────────────────────────────────────────────────────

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
