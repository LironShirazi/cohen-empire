"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * ההתקדמות של הקבוצה — אישור, דחייה או דילוג של המנהל.
 * Realtime על `team_progress` (כבר בפרסום מ-0002); RLS מראה רק
 * את השורות של הקבוצה. אם הערוץ נופל, הרענון במסך המשחק קצר יותר.
 */
export function ProgressWatcher({ teamId }: { teamId: string }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`team-progress-${teamId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "team_progress",
          filter: `team_id=eq.${teamId}`,
        },
        () => router.refresh(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [teamId, router]);

  return null;
}
