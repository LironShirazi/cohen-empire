import { redirect } from "next/navigation";
import { LocationReporter } from "@/components/game/location-reporter";
import { ProgressWatcher } from "@/components/game/progress-watcher";
import { FinishScreen } from "@/components/game/finish-screen";
import { PlayScreen } from "@/components/game/play-screen";
import { WinnerWatcher } from "@/components/game/winner-watcher";
import { Card } from "@/components/ui/card";
import { PageHeader, PageShell } from "@/components/ui/page";
import { getMyMembership, getUser } from "@/lib/data";
import { concealStationUntilLive } from "@/lib/game-state";
import { createClient } from "@/lib/supabase/server";
import type { GameState } from "@/lib/supabase/types";

export default async function PlayPage(props: PageProps<"/team/play">) {
  const { back } = await props.searchParams;
  const user = await getUser();
  const membership = user ? await getMyMembership() : null;

  // חבר מאושר נשאר כאן — גם ברענון וגם בהקלדת הכתובת.
  // אם הבקשה הראשונה לא רואה סשן, /join שולח חברים ל-/team ומאבד
  // את המסך. ?next=play מחזיר לכאן; ?back=1 שובר לולאה אם החברות
  // עדיין לא נראית.
  if (!user || !membership) {
    redirect(back === "1" ? "/join" : "/join?next=play");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_team_state", {
    p_team_id: membership.team.id,
  });

  const state = error ? null : concealStationUntilLive(data as GameState);
  // מדווחים מיקום רק כשהמירוץ באמת רץ — לא בזמן ההכנות, לא אחרי
  // שסיימו הכל ולא לפני שיש תחנות
  const tracking =
    membership.race.status === "live" &&
    state !== null &&
    state.state !== "finished" &&
    state.state !== "no_stations" &&
    state.state !== "not_started";

  const raceOpen =
    membership.race.status !== "finished" && membership.race.status !== "archived";

  // ⚠️ מסך הסיום הוא **מסך מלא** ולא כרטיס בתוך PageShell (סקיצה 2g):
  // הוא צהוב מקצה לקצה. לכן הוא יוצא כאן מהמעטפת ולא בתוך PlayScreen.
  if (state?.state === "finished" && raceOpen) {
    return (
      <>
        <FinishScreen
          announced={state.race.winner_declared}
          home={
            membership.race.start_lat !== null &&
            membership.race.start_lng !== null
              ? {
                  lat: membership.race.start_lat,
                  lng: membership.race.start_lng,
                }
              : null
          }
        />
        {membership.race.status === "live" ? (
          <WinnerWatcher raceId={membership.race.id} teamDone />
        ) : null}
      </>
    );
  }

  return (
    <PageShell>
      <PageHeader title="מהלך המשחק" icon="navigate" back="/team" backLabel="לקבוצה" />

      {state === null ? (
        <Card className="text-center">
          <p className="font-bold text-brand">לא הצלחנו לטעון את מצב המשחק</p>
          <p className="mt-1 text-sm text-muted">{error?.message}</p>
        </Card>
      ) : (
        <PlayScreen state={state} />
      )}

      {tracking ? (
        <div className="mt-4">
          <LocationReporter teamId={membership.team.id} />
        </div>
      ) : null}

      {/* הקבוצה שסיימה מוקפצת לזוכים ברגע ההכרזה; מי שעוד בשטח
          נשאר בדיוק במקום שבו הוא נמצא (docs/02 §3.11) */}
      {membership.race.status === "live" ? (
        <>
          <ProgressWatcher teamId={membership.team.id} />
          <WinnerWatcher
            raceId={membership.race.id}
            teamDone={state?.state === "finished"}
          />
        </>
      ) : null}
    </PageShell>
  );
}
