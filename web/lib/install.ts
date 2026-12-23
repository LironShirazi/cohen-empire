/**
 * הוספה למסך הבית — זיהוי הפלטפורמה ורישום ההתקנה (0036, 0038).
 *
 * ⚠️ **iOS ואנדרואיד שונים מהיסוד:**
 * - iOS: אין API להתקנה ואין אירוע "הותקן". הדרך היחידה לדעת היא
 *   שהאפליקציה **נפתחה** מהאייקון (`isStandalone`). ו-Push שם עובד
 *   רק מתוך האפליקציה המותקנת.
 * - אנדרואיד: Push עובד גם מכרום בלי התקנה, ולכן "הפעיל התראות" לא
 *   אומר "התקין". מנגד הדפדפן כן יודע: `appinstalled` נורה ברגע
 *   ההתקנה, ו-`getInstalledRelatedApps()` עונה מתוך כרום אם כבר מותקן
 *   (דרך `related_applications` ב-manifest). שני אלה נרשמים עם
 *   `opened = false` — "הותקן, עוד לא נפתח מהאייקון".
 */
import { createClient } from "@/lib/supabase/client";

const VISITOR_KEY = "ce-visitor-id";
/** `appinstalled` נורה גם כשהמשתמש עוד לא מחובר — שומרים עד שאפשר לרשום */
const PENDING_KEY = "ce-app-installed";

// גיבוי למצב פרטי שבו localStorage זורק — מזהה לאורך הביקור בלבד
let memoryVisitorId: string | null = null;

export function visitorId(): string {
  try {
    const stored = localStorage.getItem(VISITOR_KEY);
    if (stored) return stored;
    const id = crypto.randomUUID();
    localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    memoryVisitorId ??= crypto.randomUUID();
    return memoryVisitorId;
  }
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    // אנדרואיד: התקנה יכולה להיפתח גם כ-fullscreen/minimal-ui
    ["standalone", "fullscreen", "minimal-ui"].some(
      (mode) => window.matchMedia(`(display-mode: ${mode})`).matches
    ) ||
    // iOS Safari — לפני שתמך ב-display-mode
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * איפה המשתמש נמצא, ברזולוציה שהמדריך צריך: כל אחד מאלה מוסיף למסך
 * הבית מתפריט אחר, ובדפדפן בתוך אפליקציה (וואטסאפ, פייסבוק) אי אפשר
 * בכלל — צריך קודם לצאת לדפדפן.
 */
export type InstallPlatform =
  | "ios-safari"
  | "ios-other" // כרום/פיירפוקס באייפון — מ-iOS 16.4 גם שם יש "הוספה למסך הבית"
  | "android-chrome"
  | "android-samsung"
  | "android-other"
  | "in-app" // דפדפן פנימי של וואטסאפ/פייסבוק/אינסטגרם
  | "desktop";

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  // iPadOS 13+ מזדהה כ-Macintosh; מזהים לפי מגע
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function installPlatform(): InstallPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent;
  const ios = isIosDevice();
  const android = /Android/i.test(ua);
  // WebView של אנדרואיד מסומן `; wv)`; באייפון הדפדפנים הפנימיים מזדהים בשמם
  if (/FBAN|FBAV|Instagram|WhatsApp|Line\//.test(ua) || (android && /; wv\)/.test(ua))) {
    return "in-app";
  }
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? "ios-other" : "ios-safari";
  if (android) {
    if (/SamsungBrowser/.test(ua)) return "android-samsung";
    if (/Chrome\//.test(ua) && !/Firefox|OPR|EdgA|YaBrowser/.test(ua)) return "android-chrome";
    return "android-other";
  }
  return "desktop";
}

type RelatedApp = { platform: string; url?: string };

/**
 * האם האפליקציה כבר מותקנת, גם כשנכנסו מהדפדפן. כרום באנדרואיד בלבד —
 * בשאר המקרים אין API, ו-`false` פירושו "לא ידוע", לא "לא מותקן".
 */
export async function installedFromBrowser(): Promise<boolean> {
  if (isStandalone()) return true;
  try {
    if (localStorage.getItem(PENDING_KEY) === "1") return true;
  } catch {
    // בלי אחסון — ממשיכים לשאול את הדפדפן
  }
  const nav = navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<RelatedApp[]>;
  };
  if (!nav.getInstalledRelatedApps) return false;
  try {
    const apps = await nav.getInstalledRelatedApps();
    return apps.some((app) => app.platform === "webapp");
  } catch {
    return false;
  }
}

/** נקרא מ-`appinstalled` — לפני שידוע אם יש משתמש מחובר */
export function rememberInstalled() {
  try {
    localStorage.setItem(PENDING_KEY, "1");
  } catch {
    // בלי אחסון — הרישום יקרה רק אם יחזרו מהאייקון
  }
}

/**
 * רושם את המכשיר הזה ב-`app_installs`. `true` = נרשם (יש משתמש מחובר).
 *
 * ⚠️ `opened` נשלח **רק כשהוא false**: קריאה בלי הפרמטר עובדת גם לפני
 * 0038, וכך פתיחה מהאייקון ממשיכה להירשם גם אם המיגרציה עוד לא רצה.
 * בלי 0038 זיהוי מהדפדפן פשוט נכשל — עדיף מלרשום אותו כ"נפתח".
 */
export async function reportInstall(opened: boolean): Promise<boolean> {
  const args: Record<string, unknown> = {
    p_visitor_id: visitorId(),
    p_user_agent: navigator.userAgent,
  };
  if (!opened) args.p_opened = false;
  const { data, error } = await createClient().rpc("mark_app_installed", args);
  return !error && data === true;
}
