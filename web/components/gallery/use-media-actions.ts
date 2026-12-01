"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import type { GalleryPhotoRow } from "@/lib/data";
import {
  downloadFiles,
  fetchPhotoFile,
  isIOS,
  saveViaShareSheet,
  shareFilesNow,
  type SaveResult,
  type ShareResult,
} from "@/lib/gallery-actions";

/**
 * הורדה ושיתוף — אותה התנהגות בתצוגה המוגדלת ובבחירה המרובה.
 *
 * ⚠️ `navigator.share` דורש שהלחיצה תהיה "טרייה", וספארי מאבד אותה
 * כשמחכים לרשת. לכן באייפון הקבצים נמשכים **מראש** (`prefetch` — מה
 * שנבחר, או התמונה הפתוחה), וכשלוחצים הם כבר בזיכרון והגיליון נפתח
 * מהלחיצה עצמה. אם בכל זאת לא — `pendingShare` מציג כפתור שני.
 *
 * `manualSave` — הדפדפן לא יודע לשתף קבצים בכלל (כרום לאייפון, דפדפן
 * בתוך אפליקציה): מסך עם התמונות עצמן ללחיצה ארוכה.
 */
export function useMediaActions(
  albumName: string,
  allPhotos: GalleryPhotoRow[]
) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [manualSave, setManualSave] = useState<GalleryPhotoRow[] | null>(null);
  const [pendingShare, setPendingShare] = useState<{
    files: File[];
    photos: GalleryPhotoRow[];
    save: boolean;
  } | null>(null);
  // נקרא מה-userAgent, ולכן רק בדפדפן — בשרת "הורדה", בלי hydration mismatch
  const saveToPhotos = useSyncExternalStore(
    () => () => {},
    isIOS,
    () => false
  );

  // קבצים שכבר נמשכו, לפי מזהה הפריט — ובקשות שעוד בדרך
  const cache = useRef(new Map<string, Promise<File>>());

  function fileFor(photo: GalleryPhotoRow) {
    let pending = cache.current.get(photo.id);
    if (!pending) {
      pending = fetchPhotoFile(photo, albumName, allPhotos);
      // כישלון לא נשמר — הלחיצה הבאה תנסה שוב
      pending.catch(() => cache.current.delete(photo.id));
      cache.current.set(photo.id, pending);
    }
    return pending;
  }

  /** משיכה ברקע — רק באייפון, שם היא מה שמשאיר את הלחיצה "טרייה" */
  function prefetch(photos: GalleryPhotoRow[]) {
    if (!saveToPhotos) return;
    for (const photo of photos) fileFor(photo).catch(() => {});
  }

  async function load(photos: GalleryPhotoRow[], verb: string) {
    setError(null);
    setNotice(null);
    setPendingShare(null);
    let done = 0;
    const many = photos.length > 1;
    // קבצים שכבר בזיכרון לא מציגים "מכין" בכלל
    const timer = setTimeout(
      () => setBusy(many ? `${verb} ${done}/${photos.length}...` : `${verb}...`),
      150
    );
    try {
      return await Promise.all(
        photos.map((p) =>
          fileFor(p).then((file) => {
            done++;
            if (many) setBusy((b) => (b ? `${verb} ${done}/${photos.length}...` : b));
            return file;
          })
        )
      );
    } finally {
      clearTimeout(timer);
    }
  }

  function report(
    result: ShareResult | SaveResult,
    files: File[],
    photos: GalleryPhotoRow[],
    save: boolean
  ) {
    if (result === "needs-tap") setPendingShare({ files, photos, save });
    if (result === "copied") setNotice("הקישורים הועתקו — אפשר להדביק בוואטסאפ");
    if (result === "unsupported") setManualSave(photos);
  }

  async function download(photos: GalleryPhotoRow[]) {
    if (photos.length === 0) return false;
    try {
      const files = await load(photos, saveToPhotos ? "מכין" : "מוריד");
      setBusy(null);
      // באייפון: גיליון השיתוף, שם "שמירת N תמונות" שומר ישר לגלריה
      if (saveToPhotos) {
        const result = await saveViaShareSheet(files);
        report(result, files, photos, true);
        return result === "shared";
      }
      await downloadFiles(files);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "ההורדה נכשלה — ננסה שוב?");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function share(photos: GalleryPhotoRow[]) {
    if (photos.length === 0) return false;
    try {
      const files = await load(photos, "מכין");
      setBusy(null);
      const result = await shareFilesNow(files, photos);
      report(result, files, photos, false);
      return result === "shared";
    } catch (err) {
      setError(err instanceof Error ? err.message : "השיתוף נכשל — ננסה שוב?");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function sharePending() {
    if (!pendingShare) return false;
    const { files, photos, save } = pendingShare;
    setPendingShare(null);
    try {
      const result = save
        ? await saveViaShareSheet(files)
        : await shareFilesNow(files, photos);
      report(result, files, photos, save);
      return result === "shared";
    } catch (err) {
      setError(err instanceof Error ? err.message : "השיתוף נכשל — ננסה שוב?");
      return false;
    }
  }

  return {
    busy,
    error,
    notice,
    pendingShare: !!pendingShare,
    /** מה הכפתור השני אומר: "לשמירה" אחרי הורדה, "לשיתוף" אחרי שיתוף */
    pendingLabel: pendingShare?.save ? "מוכן — לשמירה" : "מוכן — לשיתוף",
    /** באייפון ההורדה שומרת לתמונות, וזה מה שהכפתור אומר */
    downloadLabel: saveToPhotos ? "שמירה לתמונות" : "הורדה",
    manualSave,
    closeManualSave: () => setManualSave(null),
    prefetch,
    download,
    share,
    sharePending,
    setError,
  };
}
