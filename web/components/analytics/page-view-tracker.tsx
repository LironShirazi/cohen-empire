"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  installedFromBrowser,
  isStandalone,
  rememberInstalled,
  reportInstall,
  visitorId,
} from "@/lib/install";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// נרשם פעם אחת לסשן — אחרי שהשרת אישר שיש משתמש מחובר (0036)
let installReported = false;
// זיהוי מהדפדפן (אנדרואיד, 0038) — בדיקה אחת לסשן, ורישום עד שמצליח
let browserInstallReported = false;
let browserInstallChecked: Promise<boolean> | null = null;

/**
 * רושם כל כניסה למסך ב-`page_views` (0020) — המקור של `/admin/stats`.
 *
 * ⚠️ **מזהי uuid בנתיב הופכים ל-`[id]`.** בלי זה "המסכים הנצפים" היו
 * מתפצלים לשורה לכל מירוץ ולכל אלבום, ואף מסך לא היה מגיע לראש הרשימה.
 *
 * ⚠️ **שגיאה נבלעת.** אנליטיקה שנכשלה לא שווה מסך שבור — ובמיוחד לא
 * באמצע מירוץ. גם `user_id` לא נשלח מכאן: השרת לוקח אותו מהסשן.
 */
export function PageViewTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!isSupabaseConfigured || !pathname) return;
    const path = pathname.replace(UUID, "[id]");
    createClient()
      .rpc("log_page_view", { p_path: path, p_visitor_id: visitorId() })
      .then(
        () => undefined,
        () => undefined
      );

    // ⚠️ "הוסיף למסך הבית" נמדד קודם כל מתוך האפליקציה המותקנת עצמה —
    // ב-iOS אין שום דרך אחרת. כל עוד המשתמש לא מחובר השרת מחזיר false,
    // ונסה שוב במעבר המסך הבא (למשל אחרי ההתחברות)
    if (isStandalone()) {
      if (!installReported) {
        void reportInstall(true).then(
          (ok) => {
            if (ok) installReported = true;
          },
          () => undefined
        );
      }
      return;
    }

    // אנדרואיד מהדפדפן: הותקן אבל נכנסו מכרום (או `appinstalled` שנורה
    // לפני ההתחברות). נרשם כ"הותקן, לא נפתח מהאייקון" — 0038
    if (!browserInstallReported) {
      browserInstallChecked ??= installedFromBrowser();
      void browserInstallChecked.then(async (installed) => {
        if (!installed || browserInstallReported) return;
        if (await reportInstall(false).catch(() => false)) browserInstallReported = true;
      });
    }
  }, [pathname]);

  // ההתקנה עצמה (אנדרואיד/מחשב — ב-iOS האירוע לא קיים). נורה גם
  // כשמתקינים מתפריט הדפדפן ולא מהכפתור שלנו, ולכן כאן ולא בגיליון
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const onInstalled = () => {
      rememberInstalled();
      browserInstallChecked = Promise.resolve(true);
      void reportInstall(false).then(
        (ok) => {
          if (ok) browserInstallReported = true;
        },
        () => undefined
      );
    };
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, []);

  return null;
}
