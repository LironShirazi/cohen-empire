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

/**
 * סבא — רכיב מתחלף. אם `public/models/grandpa.glb` קיים, הוא נטען;
 * אחרת (או אם הטעינה נכשלה) — הדמות מפרימיטיבים. ההחלפה לא דורשת
 * שינוי קוד: docs/candy-game.md.
 */
export function Grandpa({ ref, hat = "kippah" }: { ref?: Ref<GrandpaHandle>; hat?: HatId }) {
  const files = useModelFiles();
  const placeholder = <PlaceholderGrandpa ref={ref} hat={hat} />;

  if (!files?.model) return placeholder;

  return (
    <GlbErrorBoundary fallback={placeholder}>
      <Suspense fallback={placeholder}>
        <GltfGrandpa
          ref={ref}
          hat={hat}
          modelUrl={GRANDPA_MODEL_URL}
          animationsUrl={files.animations ? GRANDPA_ANIMATIONS_URL : undefined}
        />
      </Suspense>
    </GlbErrorBoundary>
  );
}

/**
 * האם הקבצים קיימים — בקשת HEAD. ⚠️ קובץ חסר ב-`next dev` (וב-Vercel)
 * מחזיר את עמוד ה-404 של האפליקציה כ-HTML, ולכן בודקים גם את הסוג.
 */
async function exists(url: string) {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store" });
    return res.ok && !(res.headers.get("content-type") ?? "").includes("text/html");
  } catch {
    return false;
  }
}

function useModelFiles() {
  const [files, setFiles] = useState<{ model: boolean; animations: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([exists(GRANDPA_MODEL_URL), exists(GRANDPA_ANIMATIONS_URL)]).then(
      ([model, animations]) => {
        if (alive) setFiles({ model, animations });
      }
    );
    return () => {
      alive = false;
    };
  }, []);
  return files;
}

class GlbErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("grandpa.glb failed to load — using the placeholder", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
