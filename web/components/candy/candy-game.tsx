"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { CandyScene, type GameResult, type Hud, type InputState, type Phase } from "./candy-scene";
import { CandyLeaderboard } from "./candy-leaderboard";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { START_LIVES } from "@/lib/candy-engine";
import {
  CANDY_BOARD_MAX,
  fetchCandyLeaderboard,
  saveCandyScore,
  stashPendingScore,
  takePendingScore,
  type LeaderboardState,
  type SaveResult,
} from "@/lib/candy-scores";

/**
 * «בואו לזרוק סוכריות עם סבא» — המעטפת: קנבס, HUD ומסכי פתיחה/סיום.
 *
 * נטען רק דרך `CandyGameLoader` (next/dynamic, ssr:false) — three.js
 * לא נכנס לשום bundle אחר של האפליקציה.
 *
 * אורחים משחקים בחופשיות; **שמירה בלוח דורשת התחברות** (השם בלוח הוא
 * השם מהפרופיל, docs/candy-game.md). אורח שמתחבר מיד אחרי סיבוב —
 * התוצאה האחרונה ממתינה לו ב-sessionStorage ונשמרת כשהוא חוזר.
 */

type SaveState = SaveResult | "idle" | "saving" | "guest";

export default function CandyGame({
  signedIn,
  userId,
}: {
  signedIn: boolean;
  userId: string | null;
}) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [runId, setRunId] = useState(0);
  const [hud, setHud] = useState<Hud>({ score: 0, lives: START_LIVES, level: 1, caught: 0 });
  const [result, setResult] = useState<GameResult | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [board, setBoard] = useState<LeaderboardState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const input = useRef<InputState>({ pointerX: null, left: false, right: false });
  const stage = useRef<HTMLDivElement>(null);

  const loadBoard = useCallback(async () => {
    setBoard(await fetchCandyLeaderboard(CANDY_BOARD_MAX));
  }, []);

  const flash = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 1800);
  }, []);

  // הלוח, ותוצאה של אורח שהתחבר בינתיים
  useEffect(() => {
    let alive = true;
    (async () => {
      if (signedIn) {
        const pending = takePendingScore();
        if (pending && pending.score > 0) {
          const r = await saveCandyScore(pending);
          if (alive && r === "saved") flash(`התוצאה הקודמת (${pending.score}) נשמרה בלוח!`);
        }
      }
      if (alive) await loadBoard();
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, loadBoard, flash]);

  const onHud = useCallback(
    (next: Hud) => {
      setHud((prev) => {
        if (next.level > prev.level && next.level > 1) {
          flash(`שלב ${next.level} — סבא מאיץ!`);
        }
        return next;
      });
    },
    [flash]
  );

  const onOver = useCallback(
    async (r: GameResult) => {
      setResult(r);
      setPhase("over");
      if (r.score <= 0) {
        setSave("idle");
        return;
      }
      const payload = { score: r.score, caught: r.caught, duration_ms: r.durationMs };
      if (!signedIn) {
        stashPendingScore({ ...payload, at: Date.now() });
        setSave("guest");
        return;
      }
      setSave("saving");
      const s = await saveCandyScore(payload);
      setSave(s);
      if (s === "saved") loadBoard();
    },
    [signedIn, loadBoard]
  );

  const start = useCallback(() => {
    input.current.pointerX = null;
    setResult(null);
    setSave("idle");
    setRunId((n) => n + 1);
    setPhase("playing");
  }, []);

  const togglePause = useCallback(() => {
    setPhase((p) => (p === "playing" ? "paused" : p === "paused" ? "playing" : p));
  }, []);

  // מקלדת: חצים / A-D, רווח להתחלה, Esc/P להפסקה
  useEffect(() => {
    const set = (e: KeyboardEvent, down: boolean) => {
      const k = e.code;
      if (k === "ArrowLeft" || k === "KeyA") {
        input.current.left = down;
        input.current.pointerX = null;
        e.preventDefault();
      } else if (k === "ArrowRight" || k === "KeyD") {
        input.current.right = down;
        input.current.pointerX = null;
        e.preventDefault();
      } else if (down && (k === "Escape" || k === "KeyP")) {
        togglePause();
      } else if (down && (k === "Space" || k === "Enter") && (phase === "ready" || phase === "over")) {
        // לא כשהפוקוס על כפתור — שם Enter כבר לוחץ עליו
        if ((e.target as HTMLElement)?.tagName === "BUTTON") return;
        e.preventDefault();
        start();
      }
    };
    const down = (e: KeyboardEvent) => set(e, true);
    const up = (e: KeyboardEvent) => set(e, false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [phase, start, togglePause]);

  // יציאה מהלשונית / נעילת מסך — הפסקה אוטומטית
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) setPhase((p) => (p === "playing" ? "paused" : p));
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  // אצבע/עכבר: הסל עוקב אחרי ה-x של המצביע בכל המסך
  const track = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" && e.buttons === 0 && e.type === "pointermove") return;
    const rect = stage.current?.getBoundingClientRect();
    if (!rect) return;
    input.current.pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  };

  return (
    <div
      ref={stage}
      className="fixed inset-0 z-0 touch-none overflow-hidden select-none"
      style={{
        background:
          "linear-gradient(180deg, color-mix(in srgb, var(--sky) 50%, white) 0%, var(--yellow-soft) 70%)",
      }}
      onPointerDown={track}
      onPointerMove={track}
    >
      <Canvas
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        camera={{ position: [0, 3.1, 7.6], fov: 50, near: 0.1, far: 60 }}
        className="!absolute inset-0"
      >
        <CandyScene runId={runId} phase={phase} input={input} onHud={onHud} onOver={onOver} />
      </Canvas>

      {/* ── HUD ── */}
      {/* z-10: מעל השכבה הכהה של המסכים, כדי ש"יציאה" תישאר לחיצה גם בסוף משחק */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]">
        <Link
          href="/"
          className="pointer-events-auto inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-surface/85 px-3.5 text-sm font-bold text-ink shadow-card backdrop-blur-sm"
        >
          <Icon name="back" size={16} />
          יציאה
        </Link>

        {phase !== "ready" ? (
          <div className="flex flex-col items-center">
            <span
              key={hud.score}
              className="hex-badge bg-navy px-6 py-1 font-display text-[30px] leading-none text-gold-lite tabular-nums candy-pop"
              dir="ltr"
              aria-label={`ניקוד ${hud.score}`}
            >
              {hud.score}
            </span>
            <span className="mt-1 rounded-full bg-surface/80 px-2.5 text-xs font-bold text-ink">
              שלב {hud.level}
            </span>
          </div>
        ) : null}

        <div className="flex items-center gap-1.5">
          {phase !== "ready" ? (
            <span className="flex gap-0.5 rounded-full bg-surface/85 px-2 py-1.5 shadow-card" aria-label={`${hud.lives} לבבות`}>
              {Array.from({ length: START_LIVES }, (_, i) => (
                <Icon
                  key={i}
                  name="heart"
                  size={20}
                  className={i < hud.lives ? "text-brand" : "text-line"}
                />
              ))}
            </span>
          ) : null}
          {phase === "playing" || phase === "paused" ? (
            <button
              type="button"
              onClick={togglePause}
              className="pointer-events-auto inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-surface/85 text-ink shadow-card"
              aria-label={phase === "paused" ? "המשך" : "הפסקה"}
            >
              <Icon name={phase === "paused" ? "play" : "pause"} size={20} />
            </button>
          ) : null}
        </div>
      </div>

      {toast ? (
        <p className="pointer-events-none absolute inset-x-0 top-28 mx-auto w-fit rounded-full bg-yellow px-4 py-1.5 font-display text-lg text-ink shadow-card candy-pop">
          {toast}
        </p>
      ) : null}

      {phase === "playing" && hud.score === 0 && hud.lives === START_LIVES ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-[max(20px,env(safe-area-inset-bottom))] text-center text-sm font-bold text-ink/70">
          גררו את הסל ימינה ושמאלה
        </p>
      ) : null}

      {/* ── מסכים ── */}
      {phase === "ready" ? (
        <Overlay>
          <p className="goldtext font-display text-[34px] leading-tight">
            בואו לזרוק סוכריות
            <br />
            עם סבא
          </p>
          <ul className="mt-3 space-y-1.5 text-start text-[15px] text-on-navy-muted">
            <Rule icon="candy">תפסו בסל את הסוכריות שסבא זורק</Rule>
            <Rule icon="heart">סוכריה שנופלת לדשא — לב אחד פחות</Rule>
            <Rule icon="warning">ברוקולי? לא תופסים!</Rule>
            <Rule icon="crown">
              <span className="font-bold text-gold-lite">סוכריית זהב זוהרת</span> = 3 נקודות
            </Rule>
          </ul>
          <p className="mt-2 text-xs text-on-navy-muted opacity-80">
            גוררים באצבע · במחשב: חצים או A / D
          </p>
          <Button variant="accent" size="lg" className="mt-4 w-full" onClick={start}>
            <Icon name="play" size={22} />
            יאללה, מתחילים!
          </Button>
          <CandyLeaderboard state={board} myId={userId} />
          {!signedIn ? (
            <p className="mt-2 text-xs text-on-navy-muted opacity-80">
              משחקים גם בלי להתחבר · כדי להיכנס ללוח השיאים צריך להתחבר
            </p>
          ) : null}
        </Overlay>
      ) : null}

      {phase === "paused" ? (
        <Overlay>
          <p className="goldtext font-display text-[34px]">הפסקה</p>
          <p className="text-on-navy-muted">סבא מחכה עם השקית</p>
          <Button variant="accent" size="lg" className="mt-4 w-full" onClick={togglePause}>
            <Icon name="play" size={22} />
            ממשיכים
          </Button>
        </Overlay>
      ) : null}

      {phase === "over" && result ? (
        <Overlay>
          <p className="font-display text-xl text-on-navy-muted">נגמרו הלבבות!</p>
          <p className="goldtext font-display text-[64px] leading-none" dir="ltr">
            {result.score}
          </p>
          <p className="mt-1 text-sm text-on-navy-muted">
            תפסתם {result.caught} סוכריות · הגעתם לשלב {hud.level}
          </p>
          <SaveNote state={save} score={result.score} />
          <Button variant="accent" size="lg" className="mt-4 w-full" onClick={start}>
            <Icon name="reset" size={22} />
            עוד סיבוב
          </Button>
          <Link
            href="/"
            className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-full border-2 border-white/25 px-4 text-[17px] font-bold text-on-navy-muted active:bg-white/10"
          >
            <Icon name="back" size={20} />
            חזרה למסך הבית
          </Link>
          <CandyLeaderboard state={board} myId={userId} />
        </Overlay>
      ) : null}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-navy/35 px-4 py-20">
      <div
        className="cosmic max-h-full w-full max-w-sm touch-pan-y overflow-y-auto rounded-[26px] px-5 py-6 text-center shadow-navy"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function Rule({ icon, children }: { icon: "candy" | "heart" | "warning" | "crown"; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <Icon name={icon} size={20} className="text-gold-lite" />
      {children}
    </li>
  );
}

function SaveNote({ state, score }: { state: SaveState; score: number }) {
  if (state === "guest") {
    return (
      <div className="mt-3 rounded-2xl bg-white/8 p-3">
        <p className="text-sm text-on-navy-muted">
          שיחקתם כאורחים. התחברו ונכניס את ה-{score} שלכם ללוח השיאים:
        </p>
        <GoogleSignInButton next="/candy" variant="navy" size="md" className="mt-2 w-full" />
      </div>
    );
  }
  const text: Partial<Record<SaveState, string>> = {
    saving: "שומרים בלוח…",
    saved: "נשמר בלוח השיאים!",
    soon: "לוח השיאים נפתח בקרוב — התוצאה לא נשמרה הפעם",
    "too-fast": "רגע, רגע — אפשר לשמור תוצאה פעם בכמה שניות",
    error: "לא הצלחנו לשמור את התוצאה",
  };
  const t = text[state];
  return t ? (
    <p className={`mt-2 text-sm font-bold ${state === "saved" ? "text-gold-lite" : "text-on-navy-muted"}`}>
      {state === "saved" ? <Icon name="check" size={18} className="me-1 inline align-[-3px]" /> : null}
      {t}
    </p>
  ) : null;
}
