import {
  deletePresignedUrl,
  publicObjectUrl,
  putPresignedUrl,
  readR2Config as readR2ConfigFrom,
  type R2Config,
} from "./r2-sign";

/**
 * Cloudflare R2 — יעד ההעלאות החדשות של הגלריה.
 * צד שרת בלבד. אסור לייבא את הקובץ הזה מקומפוננטת לקוח:
 * המפתחות נקראים מכאן, וחבילת לקוח הייתה צורבת אותם.
 *
 * בלי כל חמשת המשתנים הגלריה נשארת על Supabase, כמו היום.
 */

export function readR2Config() {
  return readR2ConfigFrom(process.env);
}

export function presignGalleryPut(
  config: R2Config,
  key: string,
  size: number,
  headers: Record<string, string>
) {
  return putPresignedUrl(config, { key, size, headers });
}

export function galleryPublicUrl(config: R2Config, key: string) {
  return publicObjectUrl(config.publicBase, key);
}

/** 404 = הקובץ כבר לא שם, וזו בדיוק התוצאה שרצינו */
export async function deleteGalleryObject(config: R2Config, key: string) {
  const response = await fetch(deletePresignedUrl(config, key), { method: "DELETE" });
  if (!response.ok && response.status !== 404) {
    throw new Error(`R2 delete failed: ${response.status}`);
  }
}
