"use client";

import { useState, useTransition } from "react";
import { arriveAction } from "@/app/team/actions";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

/**
 * הגעה בלי GPS — נראית רק כש-`get_team_state` החזיר `race.is_test`.
 * השרת מוותר על המרחק רק אם גם שורת המירוץ היא בדיקה בשנה 9000+.
 * שליחת 0,0 למירוץ אמיתי נדחית כמו כל נקודה מחוץ לרדיוס.
 */
export function TestArrival({ teamId }: { teamId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function check() {
    startTransition(async () => {
      const result = await arriveAction(teamId, 0, 0, null);
      if (result.error) setError(result.error);
      else setError(null);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-card-sm bg-yellow-soft px-3.5 py-3 text-sm font-bold">
        מירוץ בדיקה — אין צורך להיות בנקודה. הלחיצה מסמנת הגעה בלי בדיקת מיקום.
      </div>

      <Button size="lg" disabled={pending} onClick={check}>
        {pending ? null : <Icon name="pin" size={24} />}
        {pending ? "מסמנים…" : "סמנו הגעה (בדיקה)"}
      </Button>

      {error ? (
        <p className="rounded-card-sm bg-yellow-soft px-3.5 py-2.5 text-sm font-bold">
          {error}
        </p>
      ) : null}
    </div>
  );
}
