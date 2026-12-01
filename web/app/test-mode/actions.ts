"use server";

import { redirect } from "next/navigation";
import { setTestModeCookie } from "@/lib/test-mode";

/** יציאה ממצב הבדיקה. החברות בקבוצת הבדיקה נשארת; המסכים פשוט חוזרים למירוץ האמיתי. */
export async function exitTestMode() {
  await setTestModeCookie(false);
  redirect("/");
}
