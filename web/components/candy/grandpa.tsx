"use client";

import { Component, Suspense, useEffect, useState, type ReactNode, type Ref } from "react";
import { GltfGrandpa } from "./gltf-grandpa";
import { PlaceholderGrandpa } from "./placeholder-grandpa";
import type { HatId } from "@/lib/candy-config";
import {
  GRANDPA_ANIMATIONS_URL,
  GRANDPA_MODEL_URL,
  type GrandpaHandle,
} from "./grandpa-config";

/** "ready" — סבא מה-.glb על המסך; "fallback" — הטעינה נכשלה וסבא-הפרימיטיבים במקומו */
export type GrandpaStatus = "ready" | "fallback";

/**
 * סבא — `public/models/grandpa.glb`. ⚠️ בזמן הטעינה **לא מציירים כלום**
 * (`Suspense` עם `null`), ולא את סבא-הפרימיטיבים: הוא הופיע לכמה שניות
 * ואז הוחלף, וזה נראה כמו באג. הדמות המצוירת היא גיבוי לשגיאה בלבד —
 * קובץ חסר, דחוס ב-Draco או רשת שנפלה (docs/candy-game.md).
 *
 * `onStatus` מודיע למשחק מתי אפשר להתחיל — המשחק חוסם את "מתחילים"
 * עד אז, כדי שסבא לא יצוץ באמצע זריקה.
 */
export function Grandpa({
  ref,
  hat = "kippah",
  onStatus,
}: {
  ref?: Ref<GrandpaHandle>;
  hat?: HatId;
  onStatus?: (status: GrandpaStatus) => void;
}) {
  const animations = useAnimationsFile();

  return (
    <GlbErrorBoundary
      fallback={<PlaceholderGrandpa ref={ref} hat={hat} />}
      onError={() => onStatus?.("fallback")}
    >
      <Suspense fallback={null}>
        {animations === null ? null : (
          <GltfGrandpa
            ref={ref}
            hat={hat}
            modelUrl={GRANDPA_MODEL_URL}
            animationsUrl={animations ? GRANDPA_ANIMATIONS_URL : undefined}
            onReady={() => onStatus?.("ready")}
          />
        )}
      </Suspense>
    </GlbErrorBoundary>
  );
}

/**
 * האם יש קובץ אנימציות נפרד — בקשת HEAD. רצה במקביל להורדת הדגם (שכבר
 * התחילה ב-preload), ולכן לא מעכבת אותו. ⚠️ קובץ חסר ב-`next dev`
 * (וב-Vercel) מחזיר את עמוד ה-404 של האפליקציה כ-HTML, ולכן בודקים גם
 * את הסוג. את הדגם עצמו לא בודקים: קובץ חסר נכשל בטעינה ונופל לגיבוי.
 */
async function exists(url: string) {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store" });
    return res.ok && !(res.headers.get("content-type") ?? "").includes("text/html");
  } catch {
    return false;
  }
}

function useAnimationsFile() {
  const [found, setFound] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    exists(GRANDPA_ANIMATIONS_URL).then((ok) => {
      if (alive) setFound(ok);
    });
    return () => {
      alive = false;
    };
  }, []);
  return found;
}

export class GlbErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode; onError: () => void; label?: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(this.props.label ?? "grandpa.glb failed to load — using the placeholder", error);
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
