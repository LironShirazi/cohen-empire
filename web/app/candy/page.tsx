import type { Metadata } from "next";
import { preload } from "react-dom";
import { CandyGameLoader } from "@/components/candy/candy-loader";
import { getUser } from "@/lib/data";
import { GRANDPA_MODEL_URL } from "@/components/candy/grandpa-config";

export const metadata: Metadata = {
  title: "בואו לזרוק סוכריות עם סבא — אימפריית כהן",
};

/**
 * משחק הסוכריות — פתוח לכולם, גם בלי התחברות (docs/candy-game.md).
 * כל ה-3D נטען בקליינט בלבד, דרך `CandyGameLoader`.
 */
export default async function CandyPage() {
  // <link rel="preload" as="fetch" crossorigin> ב-<head>: סבא (1.7MB) יורד
  // במקביל ל-three.js ולא אחריו. `crossOrigin` חובה — FileLoader של three
  // מושך ב-fetch (מצב cors), ובלי התאמה הדפדפן זורק את ה-preload ומוריד שוב.
  preload(GRANDPA_MODEL_URL, { as: "fetch", crossOrigin: "anonymous" });
  const user = await getUser();
  return (
    <main className="flex flex-1 flex-col">
      <CandyGameLoader signedIn={!!user} userId={user?.id ?? null} />
    </main>
  );
}
