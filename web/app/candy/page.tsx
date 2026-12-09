import type { Metadata } from "next";
import { CandyGameLoader } from "@/components/candy/candy-loader";
import { getUser } from "@/lib/data";

export const metadata: Metadata = {
  title: "בואו לזרוק סוכריות עם סבא — אימפריית כהן",
};

/**
 * משחק הסוכריות — פתוח לכולם, גם בלי התחברות (docs/candy-game.md).
 * כל ה-3D נטען בקליינט בלבד, דרך `CandyGameLoader`.
 */
export default async function CandyPage() {
  const user = await getUser();
  return (
    <main className="flex flex-1 flex-col">
      <CandyGameLoader signedIn={!!user} userId={user?.id ?? null} />
    </main>
  );
}
