"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isStandalone } from "@/lib/push";

const VISITOR_KEY = "ce-visitor-id";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// גיבוי למצב פרטי שבו localStorage זורק — מזהה לאורך הביקור בלבד
let memoryVisitorId: string | null = null;

// נרשם פעם אחת לסשן — אחרי שהשרת אישר שיש משתמש מחובר (0036)
let installReported = false;

function visitorId(): string {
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

    // ⚠️ "הוסיף למסך הבית" נמדד מתוך האפליקציה המותקנת עצמה — אין
    // אירוע התקנה אמין (ב-iOS אין בכלל). כל עוד המשתמש לא מחובר השרת
    // מחזיר false, ונסה שוב במעבר המסך הבא (למשל אחרי ההתחברות)
    if (!installReported && isStandalone()) {
      createClient()
        .rpc("mark_app_installed", {
          p_visitor_id: visitorId(),
          p_user_agent: navigator.userAgent,
        })
        .then(
          ({ data }) => {
            if (data === true) installReported = true;
          },
          () => undefined
        );
    }
  }, [pathname]);

  return null;
}
