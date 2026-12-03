"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { completeAction } from "@/app/team/actions";
import { CompleteStation } from "@/components/game/complete-station";
import { BlindArrival } from "@/components/game/blind-arrival";
import { DistanceMeter } from "@/components/game/distance-meter";
import { TestArrival } from "@/components/game/test-arrival";
import { StationReveal } from "@/components/game/station-reveal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { WalkingSpinner } from "@/components/ui/walking-spinner";
import { isVideoUrl } from "@/lib/media";
import type { CompletionType, GameState } from "@/lib/supabase/types";
import { Icon, IconTile, FinishFlag, LiveDot, TeamGlyph } from "@/components/ui/icon";

/**
 * תחנת «מספיק להגיע» שנשארה פתוחה אחרי ההגעה (לפני 0034, או אחרי
 * «פתח ידנית» ישן). complete_station סוגר את התחנה הנוכחית בלבד,
 * פעם אחת — קריאה שנייה הייתה סוגרת את הבאה.
 */
function AutoAdvance({
  teamId,
  stationId,
}: {
  teamId: string;
  stationId: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const guard = `auto-advance:${teamId}:${stationId}`;

  const go = useCallback(() => {
    // Strict Mode מפעיל את האפקט פעמיים. בלי השומר הקריאה השנייה
    // כבר רואה את התחנה הבאה וסוגרת גם אותה.
    if (sessionStorage.getItem(guard) === "1") return;
    sessionStorage.setItem(guard, "1");
    startTransition(async () => {
      const result = await completeAction(teamId, null, null);
      if (!result.ok) {
        sessionStorage.removeItem(guard);
        setError(result.error ?? "משהו השתבש");
      }
    });
  }, [guard, teamId]);

  useEffect(() => {
    go();
  }, [go]);

  return (
    <Card className="flex flex-col items-center gap-3 text-center">
      <WalkingSpinner
        label={error ? "לא הצלחנו להתקדם" : "הגעתם — עוברים לתחנה הבאה…"}
        height={88}
      />
      {error ? (
        <>
          <p className="text-sm font-bold text-brand">{error}</p>
          <Button
            onClick={() => {
              setError(null);
              go();
            }}
          >
            נסו שוב
          </Button>
        </>
      ) : null}
    </Card>
  );
}

const completionNote: Record<CompletionType, string> = {
  admin_approve: "אופן ההשלמה: אישור המנהל התורן",
  secret_code: "אופן ההשלמה: הקוד הסודי שמחכה בתחנה",
  photo_upload: "אופן ההשלמה: צילום והעלאת תמונה",
  auto: "אופן ההשלמה: מספיק להגיע לתחנה",
};

export function PlayScreen({ state }: { state: GameState }) {
  const router = useRouter();
  const { station, team } = state;

  // המנהל עשוי לפתוח משימה ידנית, לאשר אותה, או להוציא את המירוץ
  // לדרך — בלי הרענון הקבוצה תישאר תקועה על מסך ישן
  useEffect(() => {
    const waiting =
      state.state === "not_started" ||
      state.state === "no_stations" ||
      state.race.status === "draft" ||
      state.race.status === "open";
    const fast =
      state.state === "awaiting_approval" || state.state === "task";
    if (!waiting && !fast && state.state !== "clue") {
      return;
    }
    // אישור ודחייה צריכים להופיע תוך שניות. Realtime מקצר את זה
    // עוד; הרענון כאן הוא רשת ביטחון אם הערוץ נופל.
    const timer = setInterval(() => router.refresh(), fast ? 4000 : 12000);
    return () => clearInterval(timer);
  }, [state.state, state.race.status, router]);

  // ⚠️ לפני live אין רמז, גם אם השרת הישן החזיר תחנה. 0033 מחזיר
  // `not_started`; הבדיקה על הסטטוס שומרת על אותו מסך אם המיגרציה
  // עוד לא הורצה והתחנה עדיין באה בתשובה.
  if (
    state.state === "not_started" ||
    state.race.status === "draft" ||
    state.race.status === "open"
  ) {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        <IconTile name="flag" size={72} className="bg-bg-2 text-muted" />
        <h2 className="font-display text-h2">המירוץ עוד בהכנות</h2>
        <p className="text-muted">
          הרמזים נפתחים רק כשהמנהל מוציא את כולם לדרך. תכף מתחילים!
        </p>
      </Card>
    );
  }

  if (state.state === "no_stations") {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        <IconTile name="sliders" size={72} className="bg-bg-2 text-muted" />
        <h2 className="font-display text-h2">המירוץ עוד בהכנות</h2>
        <p className="text-muted">
          המנהל התורן עדיין מסדר את התחנות. תכף מתחילים!
        </p>
      </Card>
    );
  }

  // המירוץ נסגר בזמן שהקבוצה עוד באמצע המסלול. השרת כבר דוחה גם
  // הגעה וגם השלמה (שניהם דורשים `status = 'live'`), אז מסך רמז עם
  // כפתור מת הוא הדבר הכי מבלבל שאפשר להראות כאן.
  const raceClosed =
    state.race.status === "finished" || state.race.status === "archived";

  if (raceClosed && state.state !== "finished") {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        <FinishFlag size={76} />
        <h2 className="font-display text-h1">המירוץ נסגר</h2>
        <p className="text-muted">
          המנהל סגר את המירוץ. חבל שלא הספקתם את כל התחנות — אבל
          ההליכה נחשבת, וגם הסיפורים בדרך.
        </p>
        <Link href="/winners" className="w-full">
          <Button variant="accent" size="lg" className="w-full">
            <Icon name="trophy" size={24} />
            למסך הזוכים
          </Button>
        </Link>
      </Card>
    );
  }

  if (state.state === "finished") {
    // ⚠️ `winner_declared` מגיע מהשרת כבר מסונן (0015): הוא `true` רק
    // אם הקבוצה הזו סיימה או שהמירוץ נסגר. לא לגזור אותו מהסטטוס.
    const announced = state.race.winner_declared;

    return (
      <Card className="flex flex-col items-center gap-3 border-ok text-center">
        <FinishFlag size={76} />
        <h2 className="font-display text-h1">סיימתם את כל התחנות!</h2>
        {announced ? (
          <>
            <p className="text-lg font-bold">המירוץ נגמר</p>
            <Link href="/winners" className="w-full">
              <Button variant="accent" size="lg" className="w-full">
                <Icon name="trophy" size={24} />
            למסך הזוכים
              </Button>
            </Link>
          </>
        ) : (
          <>
            <p className="flex items-center gap-2 text-lg font-bold">
              <Icon name="home" size={22} className="text-brand" />
              חזרו לבית סבא!
            </p>
            <p className="text-muted">
              נתראה בקו הסיום — שם מכריזים על הזוכים.
            </p>
          </>
        )}
      </Card>
    );
  }

  if (!station) return null;

  const teamStrip = (
    <div className="flex items-center gap-2.5">
      <span
        className="flex size-11 flex-none items-center justify-center rounded-2xl text-2xl"
        style={{ background: `color-mix(in srgb, ${team.color} 15%, #fff)` }}
      >
        <TeamGlyph team={team} />
      </span>
      <b className="text-xl">{team.name}</b>
    </div>
  );

  if (state.state === "awaiting_approval") {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        <Chip tone="yellow">
          <LiveDot pulse />
          ממתינים לאישור המנהל
        </Chip>
        <h2 className="font-display text-h2">{station.name}</h2>
        <WalkingSpinner label="המנהל בודק את המשימה…" height={88} />
        <p className="text-sm text-muted">ברגע שיאשר — הרמז הבא ייפתח לבד.</p>
      </Card>
    );
  }

  if (state.state === "clue") {
    return (
      <>
        {/* מעטפת הדגל — סקיצה 1i */}
        <StationReveal
          key={`clue:${station.id}`}
          stationId={station.id}
          position={station.position}
          phase="clue"
          title="תחנה חדשה נפתחה!"
          body={station.clue ?? "אין רמז לתחנה הזו"}
          cta="יצאנו לדרך!"
        />

        {/* מסך הרמז — סקיצה 1f */}
        <div className="flex flex-col gap-3.5">
          {teamStrip}

          <Card className="flex flex-col gap-3">
            <Chip className="self-start">
              <Icon name="lock" size={16} />
              בדרך לתחנה {station.position}
            </Chip>
            <h2 className="font-display text-h2">הרמז</h2>
            <p className="text-[19px] leading-relaxed">
              {station.clue ?? "אין רמז לתחנה הזו"}
            </p>
          </Card>

          {/* ⚠️ בודקים את הקואורדינטות עצמן ולא רק את `show_distance`:
              כשהמתג כבוי השרת מחזיר אותן `null` (0016), ואין דרך
              להציג מד בלי יעד. הכפתור הידני נשאר — הוא הדרך היחידה
              לבקש מהשרת לבדוק הגעה כשאין חץ. */}
          {state.race.is_test ? (
            <TestArrival teamId={team.id} />
          ) : station.lat !== null && station.lng !== null && station.radius_m !== null ? (
            <DistanceMeter
              teamId={team.id}
              lat={station.lat}
              lng={station.lng}
              radiusM={station.radius_m}
            />
          ) : (
            <BlindArrival teamId={team.id} />
          )}

          {state.race.is_test ? null : (
            <p className="rounded-card-sm border border-line bg-bg-2 px-3.5 py-3 text-center text-sm text-muted">
              <Icon name="hidden" size={16} className="me-1 inline align-[-3px]" />
              המשימה תיחשף רק כשתגיעו פיזית לנקודה
            </p>
          )}
        </div>
      </>
    );
  }

  // auto: ההגעה עצמה סוגרת את התחנה (0034). אם המיגרציה עוד לא
  // הורצה, השרת עדיין מחזיר task בלי תוכן — לא מציגים מעטפת
  // «הגעתם!» ולא תיבת תשובה ריקה, ומשלימים מכאן פעם אחת.
  if (station.completion_type === "auto") {
    return <AutoAdvance teamId={team.id} stationId={station.id} />;
  }

  // state === "task" — הגעתם, המשימה נחשפה (סקיצה 1h)
  return (
    <>
      <StationReveal
        key={`task:${station.id}`}
        stationId={station.id}
        position={station.position}
        phase="task"
        title="הגעתם!"
        body={station.name ?? "המשימה נפתחה"}
        cta="לפתיחת המשימה"
      />

      <div className="flex flex-col gap-3.5">
        {typeof state.rejection_reason === "string" ? (
          <Card className="border-brand bg-brand/10 text-center">
            <p className="font-display text-h2">המנהל ביקש לנסות שוב</p>
            {state.rejection_reason ? (
              <p className="mt-1 text-lg leading-relaxed">
                {state.rejection_reason}
              </p>
            ) : (
              <p className="mt-1 text-muted">אפשר לשלוח את המשימה מחדש.</p>
            )}
          </Card>
        ) : null}
        {/* כותרת הדגל הצהוב עם סמל סבא וסבתא */}
        <div className="flag relative overflow-hidden rounded-card px-5 pt-6 pb-5 text-center">
          <div className="absolute inset-x-[-10px] top-[86px] h-6 bg-ink" />
          <Image
            src="/brand/emblem.png"
            alt="סבא וסבתא — סמל האימפריה"
            width={96}
            height={96}
            className="relative z-[2] mx-auto rounded-full border-4 border-ink bg-yellow"
          />
          <p className="mt-2.5 font-display text-2xl text-ink">
            תחנה {station.position} · {station.name}
          </p>
          <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-1.5 text-sm font-extrabold text-yellow">
            <Icon name="check" size={16} />
            הגעתם! המשימה נפתחה
          </span>
        </div>

        <Card className="flex flex-col gap-2.5">
          {station.backstory ? (
            <>
              <h2 className="font-display text-h2">סיפור המקום</h2>
              <p className="leading-relaxed text-muted">{station.backstory}</p>
            </>
          ) : null}

          {/* טקסט ומדיה שניהם רשות, אבל תחנה בלי שום משימה לא צריכה
              כותרת "המשימה" מרחפת מעל כלום */}
          {station.task_content?.text || station.task_content?.media ? (
            <h2 className="mt-1.5 font-display text-h2">המשימה</h2>
          ) : null}

          {station.task_content?.text ? (
            <p className="text-lg leading-relaxed">{station.task_content.text}</p>
          ) : null}

          {/* התמונה/הסרטון של המשימה — מגיעים מהשרת רק אחרי אימות הגעה,
              יחד עם שאר task_content */}
          {station.task_content?.media ? (
            <div className="mt-1 overflow-hidden rounded-card-sm border-2 border-line bg-bg-2">
              {isVideoUrl(station.task_content.media) ? (
                <video
                  src={station.task_content.media}
                  controls
                  playsInline
                  className="w-full"
                />
              ) : (
                // next/image לא מכיר את דומיין ה-Storage, ואת המדיה
                // מעלה המנהל — עדיף img רגיל על פני הגדרת דומיין חיצוני
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={station.task_content.media}
                  alt="מדיה שצורפה למשימה"
                  className="w-full"
                />
              )}
            </div>
          ) : null}
        </Card>

        <p className="flex items-start gap-2 rounded-card-sm border border-line bg-bg-2 px-3.5 py-3 text-sm text-muted">
          <Icon name="check" size={18} className="text-ok" />
          {completionNote[station.completion_type]}
        </p>

        <CompleteStation
          teamId={team.id}
          stationId={station.id}
          completionType={station.completion_type}
        />
      </div>
    </>
  );
}
