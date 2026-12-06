import { createClient } from "@/lib/supabase/client";
import { isR2GalleryPath } from "@/lib/gallery-keys";

/**
 * איפה קובץ של הגלריה עולה, ואיך מוחקים אותו — מהדפדפן.
 *
 * ההחלטה היא של `/api/gallery/upload`: כש-R2 מוגדר הקובץ עולה
 * ב-PUT חתום, ואחרת ל-bucket `gallery` כמו קודם. שורות ישנות
 * נשארות ב-Supabase; המחיקה מזהה אותן לפי הנתיב (בלי קידומת `r2/`).
 */

export type UploadedFile = {
  provider: "r2" | "supabase";
  path: string;
  url: string;
};

async function errorOf(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);
  const message = body && typeof body.error === "string" ? body.error : fallback;
  return new Error(message);
}

function isR2UploadUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".r2.cloudflarestorage.com");
  } catch {
    return false;
  }
}

export async function uploadGalleryFile(
  albumId: string,
  blob: Blob,
  extension: string
): Promise<UploadedFile> {
  const contentType = blob.type || "application/octet-stream";
  const response = await fetch("/api/gallery/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ albumId, extension, contentType, size: blob.size }),
  });
  if (!response.ok) throw await errorOf(response, "ההעלאה נכשלה");
  const plan = await response.json();

  if (plan?.provider === "r2") {
    if (
      typeof plan.path !== "string" ||
      typeof plan.publicUrl !== "string" ||
      !plan.publicUrl.startsWith("https://") ||
      typeof plan.uploadUrl !== "string" ||
      !isR2UploadUrl(plan.uploadUrl) ||
      !plan.headers ||
      typeof plan.headers !== "object"
    ) {
      throw new Error("ההעלאה נכשלה");
    }
    // ה-headers חייבים להיות מה שנחתם. Content-Length הדפדפן מוסיף
    // לבד לפי הגוף, והוא חלק מהחתימה — אסור לשלוח גודל אחר
    const put = await fetch(plan.uploadUrl, {
      method: "PUT",
      headers: plan.headers,
      body: blob,
    });
    if (!put.ok) throw new Error("ההעלאה נכשלה — ננסה שוב?");
    return { provider: "r2", path: plan.path, url: plan.publicUrl };
  }

  if (plan?.provider !== "supabase" || typeof plan.path !== "string") {
    throw new Error("ההעלאה נכשלה");
  }
  const supabase = createClient();
  const { error } = await supabase.storage.from("gallery").upload(plan.path, blob, {
    upsert: false,
    contentType,
  });
  if (error) throw error;
  const { data } = supabase.storage.from("gallery").getPublicUrl(plan.path);
  return { provider: "supabase", path: plan.path, url: data.publicUrl };
}

async function deleteR2Quietly(path: string) {
  try {
    const response = await fetch("/api/gallery/upload", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    });
    if (!response.ok && response.status !== 404) {
      console.error("R2 gallery delete failed", response.status);
    }
  } catch (err) {
    // כישלון כאן משאיר לכל היותר קובץ יתום — השורה כבר נמחקה
    console.error("R2 gallery delete failed", err);
  }
}

/**
 * מוחק קבצים אחרי שהשורות שלהם נמחקו. נתיב `r2/…` הולך ל-R2,
 * וכל השאר ל-bucket של Supabase. כישלון ב-R2 לא נזרק: השורה היא
 * מה שהמסך קורא, ולכל היותר נשאר קובץ יתום (אותו חוב של §9).
 */
export async function removeGalleryFiles(paths: string[]) {
  const unique = [...new Set(paths.filter((path) => path.length > 0))];
  const r2 = unique.filter(isR2GalleryPath);
  const supabasePaths = unique.filter((path) => !isR2GalleryPath(path));
  const tasks: Promise<unknown>[] = r2.map(deleteR2Quietly);
  if (supabasePaths.length > 0) {
    tasks.push(createClient().storage.from("gallery").remove(supabasePaths));
  }
  await Promise.all(tasks);
}

export async function removeGalleryFile(path: string) {
  await removeGalleryFiles([path]);
}
