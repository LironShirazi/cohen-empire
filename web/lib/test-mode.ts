import { cookies } from "next/headers";

/** עוגייה של המכשיר. לא מרשה לכתוב למירוץ אמיתי — רק בוחרת איזה מירוץ המסך מציג. */
export const TEST_MODE_COOKIE = "ce-test-race";

export type TestMode = "off" | "on" | "suspended";

export async function readTestModeCookie(): Promise<boolean> {
  const jar = await cookies();
  return jar.get(TEST_MODE_COOKIE)?.value === "1";
}

export async function setTestModeCookie(on: boolean) {
  const jar = await cookies();
  if (on) {
    jar.set(TEST_MODE_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return;
  }
  jar.delete(TEST_MODE_COOKIE);
}
