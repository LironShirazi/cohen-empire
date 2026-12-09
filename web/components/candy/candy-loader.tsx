"use client";

import dynamic from "next/dynamic";
import { WalkingSpinner } from "@/components/ui/walking-spinner";

/**
 * ⚠️ הגבול של three.js. `ssr: false` עובד רק מתוך רכיב לקוח (Next 16,
 * docs/01-app/02-guides/lazy-loading.md), ולכן הוא כאן ולא ב-page.tsx.
 * three + R3F הם כמה מאות KB — הם נטענים רק כשנכנסים ל-/candy, ולא
 * מאטים את דף הבית שמחזיק את הכפתור.
 */
const CandyGame = dynamic(() => import("./candy-game"), {
  ssr: false,
  loading: () => (
    <div className="flex flex-1 items-center justify-center p-8">
      <WalkingSpinner label="סבא ממלא את השקית בסוכריות…" height={104} />
    </div>
  ),
});

export function CandyGameLoader(props: { signedIn: boolean; userId: string | null }) {
  return <CandyGame {...props} />;
}
