/**
 * כללי ההעלאה לגלריה, טהורים — הראוט והבדיקות חולקים אותם.
 *
 * הנתיב הוא מה שמבדיל בין הבתים, בלי עמודה חדשה: העלאה חדשה נשמרת
 * כ-`r2/{albumId}/{uuid}.ext`, וכל נתיב ישן (`{albumId}/{uuid}.ext`)
 * נשאר ב-Supabase. מחיקה פונה לפי הקידומת.
 *
 * ⚠️ התקרות כאן חייבות להישאר זהות ל-`GALLERY_IMAGE_MAX_BYTES`
 * ול-`STORAGE_MAX_BYTES`. הבדיקה בקובץ ה-test נועלת את זה.
 */

export const GALLERY_IMAGE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const GALLERY_VIDEO_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

/**
 * שנה שלמה, immutable — המפתח הוא uuid ולא נדרס. הדפדפן לא מושך
 * את אותה תמונה שוב בכל פתיחה של האלבום, וזה מה ששומר על מכסת
 * הקריאות החינמית של R2.
 */
export const GALLERY_CACHE_CONTROL = "public, max-age=31536000, immutable";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const R2_PATH = new RegExp(`^r2/${UUID}/${UUID}\\.[a-z0-9]{1,5}$`);

const IMAGE_EXT = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
  "bmp",
  "heic",
  "heif",
]);
const VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v", "ogv"]);

export function isR2GalleryPath(path: string) {
  return R2_PATH.test(path);
}

export function r2ObjectKey(albumId: string, objectId: string, extension: string) {
  return `r2/${albumId}/${objectId}.${extension}`;
}

export function supabaseObjectKey(albumId: string, objectId: string, extension: string) {
  return `${albumId}/${objectId}.${extension}`;
}

export type UploadDecision =
  | {
      ok: true;
      albumId: string;
      extension: string;
      contentType: string;
      size: number;
      kind: "image" | "video";
    }
  | { ok: false; status: number; error: string };

const CONTENT_TYPE = /^[\w.+-]+\/[\w.+-]+$/;

/**
 * מה מותר להעלות לגלריה. תמונה עד 10MB (אחרי ההקטנה בדפדפן),
 * סרטון עד 50MB. svg ו-html נדחים — ה-bucket ציבורי, וקובץ כזה
 * היה נפתח כדף.
 */
export function decideGalleryUpload(body: {
  albumId?: unknown;
  extension?: unknown;
  contentType?: unknown;
  size?: unknown;
}): UploadDecision {
  const albumId =
    typeof body.albumId === "string" ? body.albumId.trim().toLowerCase() : "";
  if (!new RegExp(`^${UUID}$`).test(albumId)) {
    return { ok: false, status: 400, error: "אלבום לא תקין" };
  }

  const extension =
    typeof body.extension === "string"
      ? body.extension.trim().toLowerCase().replace(/^\./, "")
      : "";
  const kind = IMAGE_EXT.has(extension)
    ? "image"
    : VIDEO_EXT.has(extension)
      ? "video"
      : null;
  if (!kind || !/^[a-z0-9]{1,5}$/.test(extension)) {
    return { ok: false, status: 400, error: "סוג קובץ לא נתמך" };
  }

  const size = body.size;
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) {
    return { ok: false, status: 400, error: "קובץ ריק" };
  }
  const max =
    kind === "image" ? GALLERY_IMAGE_UPLOAD_MAX_BYTES : GALLERY_VIDEO_UPLOAD_MAX_BYTES;
  if (size > max) {
    const mb = max / (1024 * 1024);
    return { ok: false, status: 413, error: `הקובץ גדול מדי (מעל ${mb}MB)` };
  }

  const contentType =
    typeof body.contentType === "string" && body.contentType.trim()
      ? body.contentType.trim().toLowerCase()
      : "application/octet-stream";
  if (!CONTENT_TYPE.test(contentType) || !contentTypeAllowed(kind, contentType)) {
    return { ok: false, status: 400, error: "סוג קובץ לא נתמך" };
  }

  return { ok: true, albumId, extension, contentType, size, kind };
}

function contentTypeAllowed(kind: "image" | "video", contentType: string) {
  // בנייד סרטון (ולפעמים HEIC) מגיע בלי MIME, והקליינט שולח את זה
  if (contentType === "application/octet-stream") return true;
  if (kind === "image") {
    return contentType.startsWith("image/") && contentType !== "image/svg+xml";
  }
  return contentType.startsWith("video/");
}
