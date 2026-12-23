"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import {
  installedFromBrowser,
  installPlatform,
  isStandalone,
  type InstallPlatform,
} from "@/lib/install";
import {
  currentPrefs,
  pushSupport,
  setPushPrefs,
  syncPushSubscription,
  type PushPrefs,
  type PushSupport,
} from "@/lib/push";

/** האירוע של כרום/אנדרואיד — לא בטיפוסי ה-DOM הסטנדרטיים */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** לחיצה ראשונה מכבה את הפעימה — פעם אחת לכל מכשיר */
const SEEN_KEY = "app-settings-seen";

function readSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true; // בלי אחסון (גלישה פרטית) — לא מפעמים בכל טעינה
  }
}

/**
 * "התראות" — עיגול נעוץ בקצה השמאלי של פס הסטוריז (CLAUDE.md §23).
 * לחיצה פותחת גיליון עם מתג ההתראות וההוספה למסך הבית.
 *
 * ⚠️ העיגול **מחוץ לאזור הגלילה** של הפס — כפריט אחרון ברשימה הוא היה
 * נדחק מחוץ למסך ברגע שיש כמה סטוריז. והוא בכוונה לא נראה כמו סטורי
 * של מישהו: פעמון במקום תמונה, טבעת מקווקוות במקום צבעונית.
 *
 * אנדרואיד: `beforeinstallprompt` נתפס וההתקנה נפתחת בלחיצה; בלעדיו —
 * צעדים לפי הדפדפן (כרום / סמסונג). התראות שם עובדות גם בלי התקנה.
 * iOS: אין API להתקנה — צעדים. וגם: **Push שם עובד רק מאפליקציה
 * שהותקנה**, ולכן בספארי רגיל אין מתג אלא הסבר — בקשת הרשאה שם לא
 * הייתה עושה כלום. בדפדפן של וואטסאפ/פייסבוק אין התקנה בכלל — קודם
 * יוצאים לדפדפן. המדריך עצמו ב-`InstallSteps`.
 */
export function AppSettingsButton() {
  const [ready, setReady] = useState(false);
  const [installed, setInstalled] = useState(false);
  // אנדרואיד: מותקן, אבל נכנסו מהדפדפן ולא מהאייקון
  const [installedElsewhere, setInstalledElsewhere] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>("desktop");
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [support, setSupport] = useState<PushSupport>("unsupported");
  // `null` = למכשיר אין מנוי (שני המתגים כבויים)
  const [prefs, setPrefs] = useState<PushPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(true);

  const refresh = useCallback(async () => {
    const saved = await currentPrefs().catch(() => null);
    setInstalled(isStandalone());
    setInstalledElsewhere(await installedFromBrowser().catch(() => false));
    setPlatform(installPlatform());
    setSupport(pushSupport());
    setPrefs(saved);
    setSeen(readSeen());
    setReady(true);
  }, []);

  useEffect(() => {
    // לא סינכרוני: המצב נקרא מ-API של הדפדפן שלא קיים בשרת
    const first = setTimeout(() => void refresh(), 0);
    // מכשיר שכבר אישר התראות: מחברים אותו למשתמש המחובר עכשיו
    void syncPushSubscription().catch(() => {});

    const onPrompt = (e: Event) => {
      e.preventDefault(); // שומרים לכפתור שלנו במקום באנר הדפדפן
      setInstallEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      void refresh();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      clearTimeout(first);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [refresh]);

  const openSheet = () => {
    setOpen(true);
    if (!seen) {
      setSeen(true);
      try {
        localStorage.setItem(SEEN_KEY, "1");
      } catch {
        // בלי אחסון — הפעימה פשוט תחזור בטעינה הבאה
      }
    }
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    // האירוע חד-פעמי: אחרי שנוצל (אושר או נדחה) צריך לחכות לאירוע חדש
    setInstallEvent(null);
    if (outcome === "accepted") void refresh();
  };

  /**
   * מתג אחד. במכשיר בלי מנוי הדלקה של כל אחד מהם מדליקה **גם את
   * האזכורים** — זו ברירת המחדל שביקשו (0029); לכבות אותם אפשר מיד אחר-כך.
   */
  const toggle = async (key: keyof PushPrefs) => {
    const next: PushPrefs = prefs
      ? { ...prefs, [key]: !prefs[key] }
      : { stories: key === "stories", mentions: true };
    setBusy(true);
    setError(null);
    try {
      // ⚠️ ישירות מהלחיצה — ב-iOS בקשת הרשאה שלא ממחווה נדחית בשקט
      const result = await setPushPrefs(next, prefs !== null);
      if (result === "denied") setError("ההתראות לא אושרו. אפשר לשנות בהגדרות הדפדפן.");
    } catch (e) {
      console.error("push toggle", e);
      setError("לא הצלחנו לשמור. נסו שוב בעוד רגע.");
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  if (!ready) return null;

  const canNotify = support !== "unsupported";
  // מותקן ובלי Push (למשל בלי מפתחות VAPID) — אין מה להציע
  if (installed && !canNotify) return null;

  // מה שהעיגול אומר במבט: הכל מסודר / חסום / יש מה לעשות
  const status: "ok" | "blocked" | "todo" = prefs
    ? "ok"
    : support === "denied"
      ? "blocked"
      : "todo";

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-label="התראות והוספה למסך הבית"
        className="flex w-[68px] flex-none cursor-pointer flex-col items-center gap-1"
      >
        <span className="relative block">
          {!seen && status === "todo" ? (
            <span
              aria-hidden
              className="absolute inset-0 rounded-full bg-yellow/50 motion-safe:animate-ping"
            />
          ) : null}
          <span className="relative flex size-16 items-center justify-center rounded-full border-2 border-dashed border-yellow/80 p-[3px]">
            <span className="flex size-full items-center justify-center rounded-full bg-yellow text-ink">
              <Icon name="bell" size={26} />
            </span>
          </span>
          {status === "todo" ? (
            <span
              aria-hidden
              className="absolute top-0.5 left-0.5 size-[15px] rounded-full border-[2.5px] border-navy bg-brand"
            />
          ) : (
            <span
              aria-hidden
              className={`absolute bottom-0 left-0 flex size-[23px] items-center justify-center rounded-full border-[2.5px] border-navy text-white ${
                status === "ok" ? "bg-ok" : "bg-muted"
              }`}
            >
              <Icon name={status === "ok" ? "check" : "minus"} size={13} />
            </span>
          )}
        </span>
        <span className="text-[11.5px] font-bold whitespace-nowrap text-white">התראות</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} label="התראות ומסך הבית">
        <h2 className="font-display text-h2">התראות ומסך הבית</h2>

        {/* ── התראות ── */}
        <section className="mt-4 flex items-start gap-3">
          <span className="grid size-11 flex-none place-items-center rounded-full bg-brand-soft text-brand">
            <Icon name="bell" size={24} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">התראות על סטוריז</p>
            <p className="text-small text-muted">
              {support === "denied"
                ? "ההתראות חסומות בהגדרות הדפדפן — צריך לאשר אותן שם."
                : support === "needs-install"
                  ? "ב-iPhone התראות עובדות רק אחרי הוספה למסך הבית (למטה)."
                  : support === "unsupported"
                    ? "הדפדפן הזה לא תומך בהתראות."
                    : "כשמישהו מהמשפחה מעלה סטורי."}
            </p>
          </div>
          {support === "ready" ? (
            <Switch
              label="התראות על סטוריז"
              checked={!!prefs?.stories}
              disabled={busy}
              onChange={() => toggle("stories")}
            />
          ) : null}
        </section>

        {support === "ready" ? (
          <section className="mt-4 flex items-start gap-3">
            <span className="grid size-11 flex-none place-items-center rounded-full bg-brand-soft text-brand">
              <Icon name="megaphone" size={24} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">אזכורים והודעות מהמנהל</p>
              <p className="text-small text-muted">כשמזכירים אותך בצ&apos;אט, או כשהמנהל שולח הודעה לכולם.</p>
            </div>
            <Switch
              label="אזכורים והודעות מהמנהל"
              checked={!!prefs?.mentions}
              disabled={busy}
              onChange={() => toggle("mentions")}
            />
          </section>
        ) : null}
        {error ? <p className="mt-2 text-small font-bold text-danger">{error}</p> : null}

        <div aria-hidden className="my-4 h-px bg-line" />

        {/* ── מסך הבית ── */}
        <section className="flex items-start gap-3">
          <span className="grid size-11 flex-none place-items-center rounded-full bg-brand-soft text-brand">
            <Icon name="home" size={24} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">האפליקציה על מסך הבית</p>
            {installed ? (
              <p className="flex items-center gap-1 text-small font-bold text-ok">
                <Icon name="check" size={16} />
                כבר על מסך הבית
              </p>
            ) : installedElsewhere ? (
              <p className="text-small text-muted">
                <span className="font-bold text-ok">כבר מותקנת.</span> בפעם הבאה
                פתחו מהאייקון במסך הבית ולא מהדפדפן.
              </p>
            ) : (
              <p className="text-small text-muted">
                {platform.startsWith("android")
                  ? "פתיחה במסך מלא, בלחיצה אחת. ההתראות עובדות גם בלי זה."
                  : "פתיחה במסך מלא, בלחיצה אחת"}
              </p>
            )}
          </div>
        </section>

        {!installed && !installedElsewhere && installEvent ? (
          <Button size="lg" className="mt-4 w-full" onClick={install}>
            <Icon name="download" size={24} />
            הוספה למסך הבית
          </Button>
        ) : null}

        {!installed && !installedElsewhere && !installEvent ? (
          <InstallSteps platform={platform} />
        ) : null}

        <Button variant="quiet" className="mt-5 w-full" onClick={() => setOpen(false)}>
          סגירה
        </Button>
      </Sheet>
    </>
  );
}

/** שם התפריט במילים + הסמל שלו, כמו שהוא נראה על המסך */
function Glyph({ children }: { children: ReactNode }) {
  return (
    <span className="mx-0.5 inline-grid min-w-6 place-items-center rounded-md bg-bg-2 px-1.5 font-extrabold text-ink">
      {children}
    </span>
  );
}

/**
 * הצעדים להוספה למסך הבית — לכל דפדפן התפריט שלו. כל עוד אפשר, השמות
 * הם כמו שהם מופיעים בממשק בעברית, כדי שמה שכתוב כאן ייראה על המסך.
 *
 * ⚠️ באנדרואיד **"התקנה" ולא "קיצור דרך"**: קיצור דרך פותח את הדפדפן
 * ולא אפליקציה — לא מסך מלא, ולא נספר בסטטיסטיקות.
 */
function InstallSteps({ platform }: { platform: InstallPlatform }) {
  const steps: ReactNode[] = (() => {
    switch (platform) {
      case "ios-safari":
        return [
          <>
            לוחצים על כפתור השיתוף{" "}
            <Icon name="shareIos" size={20} className="inline-block align-text-bottom text-brand" />{" "}
            בסרגל של ספארי (למטה, או למעלה באייפד).
          </>,
          <>גוללים מעט ובוחרים &quot;הוספה למסך הבית&quot;, ואז &quot;הוספה&quot;.</>,
          <>פותחים מהאייקון החדש, ומתחברים בו פעם אחת.</>,
          <>רק משם אפשר להדליק התראות באייפון.</>,
        ];
      case "ios-other":
        return [
          <>
            לוחצים על כפתור השיתוף{" "}
            <Icon name="shareIos" size={20} className="inline-block align-text-bottom text-brand" />{" "}
            בשורת הכתובת (בכרום — בצד הכתובת למעלה).
          </>,
          <>בוחרים &quot;הוספה למסך הבית&quot;. לא מופיע? פותחים את הקישור בספארי ומשם.</>,
          <>פותחים מהאייקון החדש, ומתחברים בו פעם אחת.</>,
          <>רק משם אפשר להדליק התראות באייפון.</>,
        ];
      case "android-chrome":
        return [
          <>
            לוחצים על שלוש הנקודות <Glyph>⋮</Glyph> בפינה העליונה של כרום.
          </>,
          <>בוחרים &quot;הוספה למסך הבית&quot; (או &quot;התקנת אפליקציה&quot;).</>,
          <>
            אם נפתח חלון עם שתי אפשרויות — בוחרים <b>&quot;התקנה&quot;</b>{" "}ולא
            &quot;יצירת קיצור דרך&quot;.
          </>,
          <>מעכשיו פותחים מהאייקון במסך הבית.</>,
        ];
      case "android-samsung":
        return [
          <>
            לוחצים על התפריט <Glyph>☰</Glyph> בסרגל התחתון של הדפדפן.
          </>,
          <>בוחרים &quot;הוספת דף אל&quot;, ואז &quot;מסך הבית&quot;.</>,
          <>מעכשיו פותחים מהאייקון במסך הבית.</>,
        ];
      case "android-other":
        return [
          <>
            הכי פשוט מכרום: פותחים את הקישור בכרום ולוחצים <Glyph>⋮</Glyph> ←
            &quot;הוספה למסך הבית&quot; ← &quot;התקנה&quot;.
          </>,
          <>בדפדפן אחר — מחפשים בתפריט שלו &quot;הוספה למסך הבית&quot; או &quot;התקנה&quot;.</>,
          <>מעכשיו פותחים מהאייקון במסך הבית.</>,
        ];
      case "in-app":
        return [
          <>
            הקישור נפתח בתוך אפליקציה אחרת (וואטסאפ, פייסבוק), ומשם אי אפשר
            להוסיף למסך הבית.
          </>,
          <>
            לוחצים על התפריט <Glyph>⋮</Glyph> או <Glyph>···</Glyph> ובוחרים
            &quot;פתיחה בדפדפן&quot; (באייפון: &quot;פתיחה בספארי&quot;).
          </>,
          <>שם פותחים שוב את &quot;התראות&quot; וממשיכים לפי ההוראות.</>,
        ];
      case "desktop":
        return [
          <>
            בכרום או באדג׳: לוחצים על סמל ההתקנה בקצה שורת הכתובת, או
            בתפריט <Glyph>⋮</Glyph> ← &quot;התקנה&quot;.
          </>,
          <>האפליקציה תיפתח בחלון משלה ותופיע עם שאר התוכנות.</>,
        ];
    }
  })();

  return (
    <ol className="mt-3 flex list-decimal flex-col gap-2 ps-5 text-[17px]">
      {steps.map((step, i) => (
        <li key={i}>{step}</li>
      ))}
    </ol>
  );
}

/** מתג הפעלה/כיבוי. ב-RTL "דלוק" = הידית בצד שמאל, כמו במתגים של iOS בעברית */
function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className={`relative mt-1 h-8 w-[52px] flex-none cursor-pointer rounded-full transition-colors disabled:opacity-60 ${
        checked ? "bg-ok" : "bg-muted/40"
      }`}
    >
      <span
        aria-hidden
        className={`absolute top-1 size-6 rounded-full bg-white shadow-card transition-[right] ${
          checked ? "right-[24px]" : "right-1"
        }`}
      />
    </button>
  );
}
