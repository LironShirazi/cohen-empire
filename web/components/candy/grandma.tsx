"use client";

import { Suspense, type Ref } from "react";
import { useGLTF } from "@react-three/drei";
import { GltfGrandpa } from "./gltf-grandpa";
import { GlbErrorBoundary } from "./grandpa";
import type { GrandpaHandle } from "./grandpa-config";

/**
 * סבתא «הבוס» — `public/models/grandma.glb` (Rodin, אותו שלד ואותם חמישה
 * קליפים כמו סבא, docs/candy-game.md). אותו רכיב בדיוק כמו סבא
 * (`GltfGrandpa`): אותו `play()`, אותו תזמון זריקה (`GLB_THROW`) ואותה יד
 * זורקת (ימין) — הסוכריה יוצאת מהיד שלה. בלי כובעים.
 *
 * ⚠️ בזמן הטעינה **לא מציירים כלום**, ואין לה דמות-גיבוי: אם הקובץ נכשל
 * היא פשוט לא מגיעה (`onStatus("fallback")`) — המשחק לא מחכה לה ולא נשבר.
 */
export const GRANDMA_MODEL_URL = "/models/grandma.glb";
/** סבתא קצת נמוכה מסבא (`GRANDPA_HEIGHT` = 1.8; הראש שלו מוגדל, אז 1.62 נראה זעיר לידו) */
export const GRANDMA_HEIGHT = 1.72;

// ההורדה מתחילה עם המודול (במקביל לסבא), כדי שתהיה מוכנה הרבה לפני ההופעה
if (typeof window !== "undefined") useGLTF.preload(GRANDMA_MODEL_URL, false, true);

export function Grandma({
  ref,
  onStatus,
}: {
  ref?: Ref<GrandpaHandle>;
  onStatus?: (status: "ready" | "fallback") => void;
}) {
  return (
    <GlbErrorBoundary
      fallback={null}
      label="grandma.glb failed to load — no grandma this time"
      onError={() => onStatus?.("fallback")}
    >
      <Suspense fallback={null}>
        <GltfGrandpa
          ref={ref}
          modelUrl={GRANDMA_MODEL_URL}
          height={GRANDMA_HEIGHT}
          onReady={() => onStatus?.("ready")}
        />
      </Suspense>
    </GlbErrorBoundary>
  );
}
