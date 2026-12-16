"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { CandyScene, HUD0, type GameResult, type Hud, type InputState, type Phase } from "./candy-scene";
import { CandyLeaderboard } from "./candy-leaderboard";
import { HatPicker } from "./hat-picker";
import { HatIcon } from "./hat-icon";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { MAX_LIVES, START_LIVES } from "@/lib/candy-engine";
import {
  GRANDMA,
  HATS,
  WORLDS,
  WORLD_EVERY,
  hatsUnlockedBetween,
  maxSpeedLevel,
  worldAt,
  type HatId,
} from "@/lib/candy-config";
import { readLocalTotal, readSelectedHat, writeLocalTotal, writeSelectedHat } from "@/lib/candy-hats";
import {
  CANDY_BOARD_MAX,
  fetchCandyLeaderboard,
  fetchMyTotalPoints,
  saveCandyScore,
  stashPendingScore,
  takePendingScore,
  type LeaderboardState,
  type SaveResult,
} from "@/lib/candy-scores";

/** אחרי השלב הזה המהירות כבר לא עולה — אין טוסט "סבא מאיץ" */
const MAX_SPEED_LEVEL = maxSpeedLevel();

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

/**
 * מעבר עולם: התפאורה דוהה לחדשה בתוך הקנבס (`WorldBackdrop`, ~1.25 ש'),
 * השמיים זורמים איתה (`.candy-sky-out`), ושם העולם עולה כתווית קטנה
 * מתחת לניקוד — בלי הבזק ובלי כרטיס מעל האזור שבו הסוכריות נופלות.
 */
const SKY_FADE_MS = 1300;
const WORLD_NOTE_MS = 2200;
/** כמה זמן מסך (פתיחה/הפסקה/סיום) נשאר על המסך בזמן שהוא דוהה החוצה */
const OVERLAY_OUT_MS = 240;
const TOAST_MS = 1800;

type OverlayPhase = "ready" | "paused" | "over";
const isOverlayPhase = (p: Phase): p is OverlayPhase => p === "ready" || p === "paused" || p === "over";

export default function CandyGame({
  signedIn,
  userId,
}: {
  signedIn: boolean;
  userId: string | null;
}) {
  const [phase, setPhase] = useState<Phase>("ready");
  /**
   * סבא עוד יורד (1.7MB). עד שהוא על המסך אי אפשר להתחיל — אחרת הוא
   * מופיע באמצע משחק. ⚠️ גם כשהטעינה נכשלה זה `true`: אז עומד שם
   * סבא-הפרימיטיבים, והמשחק עובד איתו (grandpa.tsx).
   */
  const [grandpaReady, setGrandpaReady] = useState(false);
  const onGrandpa = useCallback(() => setGrandpaReady(true), []);
  const [runId, setRunId] = useState(0);
  const [hud, setHud] = useState<Hud>(HUD0);
  const hudRef = useRef<Hud>(HUD0);
  // נטען רק בדפדפן (ssr:false), ולכן מותר לקרוא localStorage כבר באתחול
  const [total, setTotal] = useState(() => readLocalTotal());
  const [hat, setHat] = useState<HatId>(() => readSelectedHat(readLocalTotal()));
  const [newHats, setNewHats] = useState<HatId[]>([]);
  const totalBefore = useRef(0);
  const [world, setWorld] = useState(0);
  /** השמיים של העולם הקודם, דוהים מעל החדשים. המפתח מפעיל מחדש את האנימציה */
  const [skyFrom, setSkyFrom] = useState<{ index: number; key: number } | null>(null);
  const [worldBanner, setWorldBanner] = useState<{ name: string; lap: number; key: number } | null>(null);
  // מסך שנסגר דוהה החוצה במקום להיעלם — "התאמת state לשינוי prop" בזמן רינדור
  const [prevPhase, setPrevPhase] = useState<Phase>(phase);
  const [leaving, setLeaving] = useState<OverlayPhase | null>(null);
  if (phase !== prevPhase) {
    setPrevPhase(phase);
    setLeaving(isOverlayPhase(prevPhase) ? prevPhase : null);
  }
  /** השלב שבו נגמר המשחק — ה-HUD מתאפס כבר כשמסך הסיום עוד דוהה */
  const [overLevel, setOverLevel] = useState(1);
  const timers = useRef<number[]>([]);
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
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), TOAST_MS);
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

  // סך הנקודות מהלוח (למחובר). המקסימום עם המכשיר — לא סכום (candy-hats.ts)
  useEffect(() => {
    if (!signedIn || !userId) return;
    let alive = true;
    fetchMyTotalPoints(userId).then((server) => {
      if (!alive || server === null) return;
      const merged = Math.max(readLocalTotal(), server);
      writeLocalTotal(merged);
      setTotal(merged);
    });
    return () => {
      alive = false;
    };
  }, [signedIn, userId]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(null), OVERLAY_OUT_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  /** מעבר עולם: התפאורה והשמיים דוהים לחדש; `note` — התווית עם השם */
  const goWorld = useCallback(
    (from: number, to: number, note: { lap: number } | null) => {
      if (from === to) return;
      const key = Date.now();
      setWorld(to);
      setSkyFrom({ index: from, key });
      later(SKY_FADE_MS, () => setSkyFrom((s) => (s?.key === key ? null : s)));
      if (note) {
        setWorldBanner({ name: WORLDS[to].name, lap: note.lap, key });
        later(WORLD_NOTE_MS, () => setWorldBanner((b) => (b?.key === key ? null : b)));
      }
    },
    [later]
  );

  const onHud = useCallback(
    (next: Hud) => {
      const prev = hudRef.current;
      hudRef.current = next;
      setHud(next);
      if (next.grandma && !prev.grandma) flash("סבתא הצטרפה!");
      if (next.level > prev.level && next.level > 1 && next.level <= MAX_SPEED_LEVEL) {
        flash(levelToast(next.level));
      }
      const base = totalBefore.current;
      const opened = hatsUnlockedBetween(base + prev.score, base + next.score);
      if (opened.length) flash(`כובע חדש נפתח: ${opened[opened.length - 1].name}!`);

      // עולם חדש: דהייה רכה לתפאורה החדשה, ותווית קטנה עם השם
      const w = worldAt(next.caught);
      const was = worldAt(prev.caught).index;
      if (next.caught > prev.caught && w.index !== was) goWorld(was, w.index, { lap: w.lap });
    },
    [flash, goWorld]
  );

  const pickHat = useCallback((id: HatId) => {
    setHat(id);
    writeSelectedHat(id);
  }, []);

  const onOver = useCallback(
    async (r: GameResult) => {
      setResult(r);
      setOverLevel(hudRef.current.level);
      setPhase("over");
      // כובעים: הסך גדל בתוצאה הזו (גם לאורח, גם אם השמירה בלוח תיכשל)
      const before = totalBefore.current;
      const after = before + r.score;
      writeLocalTotal(after);
      setTotal(after);
      const opened = hatsUnlockedBetween(before, after).map((h) => h.id);
      setNewHats(opened);
      if (opened.length) {
        // סבא חובש מיד את החדש — ושמח (candy-scene.tsx)
        const id = opened[opened.length - 1];
        setHat(id);
        writeSelectedHat(id);
      }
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
    if (!grandpaReady) return;
    input.current.pointerX = null;
    totalBefore.current = total;
    hudRef.current = HUD0;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setWorldBanner(null);
    setSkyFrom(null);
    // חוזרים הביתה בדהייה, מתחת למסך הסיום שדוהה החוצה — לא בחיתוך.
    // `result`/`newHats`/`save` נשארים עד הסיום הבא (onOver קובע את שלושתם),
    // כדי שמסך הסיום לא יתרוקן בזמן שהוא דוהה
    goWorld(world, 0, null);
    setRunId((n) => n + 1);
    setPhase("playing");
  }, [total, grandpaReady, goWorld, world]);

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

  const worldNow = useRef(world);
  useEffect(() => {
    worldNow.current = world;
  }, [world]);

  // כלי צילום: `/candy?debug` חושף את `window.__candyDebug`. תצוגה בלבד, המשחק לא יודע מזה:
  // `world(i)` — מעבר עולם (דהייה + תווית) בלי לתפוס 25 סוכריות;
  // `toast(level)` — טוסט "שלב N" בדיוק כמו בעליית שלב (אותו `flash`);
  // `state()` — הניקוד, הסוכריות שנתפסו, השלב והעולם (המוצג ולפי הסוכריות)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("debug")) return;
    const w = window as unknown as {
      __candyDebug?: {
        world: (i: number) => void;
        toast: (level?: number) => void;
        state: () => { score: number; caught: number; level: number; world: number; worldByCaught: number; lap: number };
      };
    };
    w.__candyDebug = {
      world: (i: number) => {
        const to = ((i % WORLDS.length) + WORLDS.length) % WORLDS.length;
        goWorld(worldNow.current, to, { lap: Math.floor(Math.max(0, i) / WORLDS.length) + 1 });
      },
      toast: (level = hudRef.current.level + 1) => flash(levelToast(level)),
      state: () => {
        const h = hudRef.current;
        const byCaught = worldAt(h.caught);
        return {
          score: h.score,
          caught: h.caught,
          level: h.level,
          world: worldNow.current,
          worldByCaught: byCaught.index,
          lap: byCaught.lap,
        };
      },
    };
    return () => {
      delete w.__candyDebug;
    };
  }, [goWorld, flash]);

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
      style={{ background: skyOf(world) }}
      onPointerDown={track}
      onPointerMove={track}
    >
      {/* השמיים של העולם הקודם דוהים מעל החדשים (מאחורי הקנבס השקוף) */}
      {skyFrom ? (
        <div
          key={skyFrom.key}
          className="candy-sky-out pointer-events-none absolute inset-0"
          style={{ background: skyOf(skyFrom.index), animationDuration: `${SKY_FADE_MS}ms` }}
        />
      ) : null}
      <Canvas
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        camera={{ position: [0, 3.1, 7.6], fov: 50, near: 0.1, far: 60 }}
        className="!absolute inset-0"
      >
        <CandyScene
          runId={runId}
          phase={phase}
          input={input}
          hat={hat}
          world={world}
          totalBefore={totalBefore}
          onHud={onHud}
          onOver={onOver}
          onGrandpa={onGrandpa}
          grandpaLoading={!grandpaReady}
        />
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
          <div className="candy-soft-in flex flex-col items-center">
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
            {/* מקרוד של סבתא — "+2" קטן שעולה ונעלם ליד הניקוד */}
            {hud.bonus > 0 && phase === "playing" ? (
              <span
                key={hud.bonus}
                className="candy-bonus mt-0.5 font-display text-lg leading-none text-brand"
                dir="ltr"
                aria-hidden
              >
                +{GRANDMA.makroudPoints}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center gap-1.5">
          {phase !== "ready" ? (
            <span className="candy-soft-in flex gap-0.5 rounded-full bg-surface/85 px-2 py-1.5 shadow-card" aria-label={`${hud.lives} לבבות`}>
              {Array.from({ length: Math.min(MAX_LIVES, Math.max(START_LIVES, hud.lives)) }, (_, i) => (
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

      {/* תוויות: שם העולם החדש והטוסטים — קטנות, מתחת לניקוד, ונעלמות לבד */}
      <div className="pointer-events-none absolute inset-x-0 top-[calc(max(12px,env(safe-area-inset-top))+76px)] flex flex-col items-center gap-1.5 px-6">
        {worldBanner && phase !== "ready" ? (
          <p
            key={worldBanner.key}
            className="candy-note flex items-baseline gap-1.5 rounded-full bg-navy/70 px-3.5 py-1 text-white shadow-card backdrop-blur-sm"
            style={{ animationDuration: `${WORLD_NOTE_MS}ms` }}
          >
            <span className="text-xs font-bold text-on-navy-muted">
              {worldBanner.lap > 1 && worldBanner.name === WORLDS[0].name ? `סיבוב ${worldBanner.lap} ·` : ""}
            </span>
            <span className="font-display text-[17px] leading-tight text-gold-lite">{worldBanner.name}</span>
          </p>
        ) : null}
        {toast ? (
          <p
            key={toast}
            className="candy-note w-fit rounded-full bg-yellow/95 px-3.5 py-1 font-display text-base text-ink shadow-card"
            style={{ animationDuration: `${TOAST_MS}ms` }}
          >
            {toast}
          </p>
        ) : null}
      </div>

      {phase === "playing" && hud.slow ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-[max(56px,calc(env(safe-area-inset-bottom)+44px))] mx-auto flex w-fit items-center gap-1 rounded-full bg-[#2e86de] px-3 py-1 text-sm font-bold text-white shadow-card">
          <Icon name="clock" size={18} />
          הילוך איטי
        </p>
      ) : null}

      {phase === "playing" && hud.score === 0 && hud.lives === START_LIVES ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-[max(20px,env(safe-area-inset-bottom))] text-center text-sm font-bold text-ink/70">
          גררו את הסל ימינה ושמאלה
        </p>
      ) : null}

      {/* ── מסכים ── */}
      {phase === "ready" || leaving === "ready" ? (
        <Overlay sheet leaving={phase !== "ready"}>
          <p className="goldtext font-display text-[26px] leading-tight">בואו לזרוק סוכריות עם סבא</p>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-start text-[13px] leading-snug text-on-navy-muted">
            <Rule icon="candy">תפסו את הסוכריות</Rule>
            <Rule icon="crown">
              <span className="font-bold text-gold-lite">זהב</span> = 3 נקודות
            </Rule>
            <Rule icon="warning">ברוקולי ופצצה — לא!</Rule>
            <Rule icon="heart">לב = עוד חיים</Rule>
            <Rule icon="clock">שעון = הילוך איטי</Rule>
            {/* לפי מספר הסוכריות שנתפסו (`worldAt(caught)`), לא לפי הניקוד — זהב (3)
                ומקרוד (2) מקדמים את הניקוד מהר יותר, ולכן "25" נראה בניקוד כמו יותר */}
            <Rule icon="flag" className="col-span-2">
              עולם חדש כל {WORLD_EVERY} סוכריות — לא לפי הניקוד
            </Rule>
          </ul>
          <p className="mt-1.5 text-xs text-on-navy-muted opacity-80">
            סוכריה שנופלת לדשא — לב פחות · גוררים באצבע · במחשב: חצים או A / D
          </p>
          <Button
            variant="accent"
            size="lg"
            className="mt-3 w-full"
            onClick={start}
            disabled={!grandpaReady}
            aria-busy={!grandpaReady}
          >
            {grandpaReady ? (
              <>
                <Icon name="play" size={22} />
                יאללה, מתחילים!
              </>
            ) : (
              <>
                <span
                  aria-hidden
                  className="size-5 animate-spin rounded-full border-[2.5px] border-current border-t-transparent"
                />
                טוען את סבא…
              </>
            )}
          </Button>
          <HatPicker total={total} selected={hat} onSelect={pickHat} />
          <CandyLeaderboard state={board} myId={userId} />
          {!signedIn ? (
            <p className="mt-2 text-xs text-on-navy-muted opacity-80">
              משחקים גם בלי להתחבר · כדי להיכנס ללוח השיאים צריך להתחבר
            </p>
          ) : null}
        </Overlay>
      ) : null}

      {phase === "paused" || leaving === "paused" ? (
        <Overlay leaving={phase !== "paused"}>
          <p className="goldtext font-display text-[34px]">הפסקה</p>
          <p className="text-on-navy-muted">סבא מחכה עם השקית</p>
          <Button variant="accent" size="lg" className="mt-4 w-full" onClick={togglePause}>
            <Icon name="play" size={22} />
            ממשיכים
          </Button>
        </Overlay>
      ) : null}

      {(phase === "over" || leaving === "over") && result ? (
        <Overlay sheet leaving={phase !== "over"}>
          {newHats.length ? <HatUnlocked id={newHats[newHats.length - 1]} /> : null}
          <p className="font-display text-xl text-on-navy-muted">נגמרו הלבבות!</p>
          <p className="goldtext font-display text-[64px] leading-none" dir="ltr">
            {result.score}
          </p>
          <p className="mt-1 text-sm text-on-navy-muted">
            תפסתם {result.caught} סוכריות · הגעתם לשלב {overLevel}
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
          <HatPicker total={total} selected={hat} onSelect={pickHat} fresh={newHats} />
          <CandyLeaderboard state={board} myId={userId} />
        </Overlay>
      ) : null}
    </div>
  );
}

/**
 * `sheet` — כרטיס בחצי התחתון (פתיחה וסיום), כדי שסבא והכובע שלו
 * יישארו גלויים מעליו. ההפסקה נשארת במרכז.
 * נכנס בדהייה ועלייה קלה (`.candy-overlay`/`.candy-card`), ויוצא בדהייה
 * קצרה — בלי קפיצה של מסך כהה על המשחק.
 */
function skyOf(index: number) {
  const w = WORLDS[index] ?? WORLDS[0];
  // השמיים של העולם (candy-config.ts ← WORLDS)
  return `linear-gradient(180deg, ${w.sky[0]} 0%, ${w.sky[1]} 70%)`;
}

function Overlay({
  children,
  sheet = false,
  leaving = false,
}: {
  children: React.ReactNode;
  sheet?: boolean;
  /** דוהה החוצה (OVERLAY_OUT_MS) — כבר לא לחיץ, המשחק רץ מתחתיו */
  leaving?: boolean;
}) {
  return (
    <div
      className={`candy-overlay absolute inset-0 flex justify-center px-4 ${leaving ? "candy-overlay-out pointer-events-none" : ""} ${
        sheet
          ? "items-end bg-gradient-to-b from-transparent via-navy/10 to-navy/45 pb-[max(12px,env(safe-area-inset-bottom))] pt-20"
          : "items-center bg-navy/35 py-20"
      }`}
    >
      <div
        className={`candy-card cosmic w-full max-w-sm touch-pan-y overflow-y-auto rounded-[26px] px-5 text-center shadow-navy ${
          sheet ? "max-h-[50dvh] py-5" : "max-h-full py-6"
        }`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

/** כובע חדש בסוף משחק — סבא כבר חובש אותו (ושמח, candy-scene.tsx) */
function HatUnlocked({ id }: { id: HatId }) {
  const hat = HATS.find((h) => h.id === id);
  if (!hat) return null;
  return (
    <div className="mb-3 flex items-center gap-3 rounded-2xl border-2 border-yellow/70 bg-yellow/12 px-3 py-2 text-start">
      <span className="candy-unlock shrink-0 rounded-full bg-white/10 p-1.5">
        <HatIcon id={id} size={48} />
      </span>
      <span>
        <span className="block font-display text-[22px] leading-tight text-gold-lite">
          כובע חדש: {hat.name}!
        </span>
        <span className="block text-sm text-on-navy-muted">
          צברתם {hat.at} נקודות, וסבא כבר חובש אותו
        </span>
      </span>
    </div>
  );
}

function levelToast(level: number) {
  return `שלב ${level} — סבא מאיץ!`;
}

function Rule({
  icon,
  className = "",
  children,
}: {
  icon: "candy" | "heart" | "warning" | "crown" | "clock" | "flag";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <li className={`flex items-center gap-1.5 ${className}`}>
      <Icon name={icon} size={18} className="shrink-0 text-gold-lite" />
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
