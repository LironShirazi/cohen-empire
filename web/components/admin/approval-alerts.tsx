"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/ui/icon";
import { startNavProgress } from "@/components/ui/navigation-progress";

type TeamChip = { id: string; name: string; color: string };

type ProgressRow = {
  team_id: string;
  station_id: string;
  approval_requested_at: string | null;
  completed_at: string | null;
};

const TOAST_MS = 6000;

/**
 * באנר למנהל התורן כשקבוצה מבקשת אישור. אותו מראה כמו באנר
 * האזכורים, בלי Push. לחיצה פותחת את התור ב-`/live`.
 * Realtime על `team_progress`; RLS כבר מגביל למנהל של המירוץ.
 */
export function ApprovalAlerts({
  raceId,
  teams,
}: {
  raceId: string;
  teams: TeamChip[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [toast, setToast] = useState<{ teamName: string; key: string } | null>(
    null,
  );
  const seen = useRef(new Set<string>());
  const names = useRef(new Map(teams.map((team) => [team.id, team.name])));

  useEffect(() => {
    names.current = new Map(teams.map((team) => [team.id, team.name]));
  }, [teams]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`approvals-${raceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "team_progress" },
        (payload) => {
          router.refresh();
          const row = payload.new as ProgressRow;
          if (
            !row?.team_id ||
            !names.current.has(row.team_id) ||
            !row.approval_requested_at ||
            row.completed_at
          ) {
            return;
          }
          const key = `${row.team_id}:${row.station_id}:${row.approval_requested_at}`;
          if (seen.current.has(key)) return;
          seen.current.add(key);
          setToast({
            key,
            teamName: names.current.get(row.team_id) ?? "קבוצה",
          });
        },
      )
      .subscribe();

    const poll = setInterval(() => router.refresh(), 8000);

    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [raceId, router]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  const href = `/admin/${raceId}/live#approvals`;
  const onLive = pathname?.endsWith("/live") ?? false;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-3">
      <button
        type="button"
        onClick={() => {
          setToast(null);
          if (onLive) {
            document.getElementById("approvals")?.scrollIntoView({
              behavior: "smooth",
              block: "start",
            });
            return;
          }
          startNavProgress(href);
          router.push(href);
        }}
        className="notification-toast pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-card bg-navy px-4 py-3 text-right text-white shadow-navy"
      >
        <span className="flex size-9 flex-none items-center justify-center rounded-full bg-yellow text-navy">
          <Icon name="check" size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-extrabold">
            {toast.teamName} מחכה לאישור
          </span>
          <span className="block truncate text-sm text-white/80">
            סיימו משימה. לחיצה פותחת את התור.
          </span>
        </span>
      </button>
    </div>
  );
}
