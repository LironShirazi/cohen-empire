"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { removeGalleryFile } from "@/lib/gallery-storage";
import { isVideoUrl } from "@/lib/media";
import type { GalleryPhotoRow } from "@/lib/data";
import { useConfirm } from "@/components/ui/confirm";
import { Icon } from "@/components/ui/icon";
import { canDeletePhoto } from "@/lib/gallery-actions";
import { useMediaActions } from "@/components/gallery/use-media-actions";
import { ManualSaveSheet } from "@/components/gallery/manual-save-sheet";

/**
 * תצוגה מוגדלת של תמונה מהגלריה, עם ניהול למי שרשאי.
 *
 * המסך מקבל `key={photo.id}` מההורה, ולכן מעבר לתמונה אחרת מרכיב אותו
 * מחדש והכותרת שבעריכה מתאפסת מעצמה — בלי אפקט שמסנכרן state ל-props.
 *
 * ⚠️ סדר המחיקה: קודם השורה, אחר-כך הקובץ. השורה היא מה שהמסך קורא,
 * ואם מחיקת הקובץ תיכשל (ב-Supabase: מנהל-על שמוחק פריט שמישהו אחר
 * העלה — מדיניות ה-Storage מרשה מחיקת קובץ רק לבעליו) נשאר קובץ יתום,
 * ולא תמונה שבורה על המסך. ב-R2 המחיקה עוברת בראוט אחרי שהשורה ירדה,
 * אז גם מנהל-על מוחק את הקובץ. זה החוב הידוע גם ב-chat-files.
 */
export function PhotoLightbox({
  albumName,
  photos,
  index,
  myUserId,
  isOwner,
  onNavigate,
  onClose,
  onChanged,
}: {
  albumName: string;
  photos: GalleryPhotoRow[];
  index: number;
  myUserId: string;
  isOwner: boolean;
  onNavigate: (index: number) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const photo = photos[index];
  const confirm = useConfirm();
  const [caption, setCaption] = useState(photo?.caption ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const media = useMediaActions(albumName, photos);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      // RTL: החץ שמאלה מוביל לתמונה הבאה ברשת, שמסודרת מימין לשמאל
      if (e.key === "ArrowLeft" && index < photos.length - 1)
        onNavigate(index + 1);
      if (e.key === "ArrowRight" && index > 0) onNavigate(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, photos.length, onClose, onNavigate]);

  // באייפון: התמונה הפתוחה נמשכת מראש, כדי ש"שמירה לתמונות" תפתח את
  // הגיליון מהלחיצה עצמה. סרטון לא — הוא עד 50MB, ונמשך רק בלחיצה
  const { prefetch } = media;
  const prefetchUrl = photo && !isVideoUrl(photo.url) ? photo.id : null;
  useEffect(() => {
    if (prefetchUrl && photo) prefetch([photo]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefetchUrl]);

  if (!photo) return null;
  // אותה הכרעה כמו במדיניות ה-UPDATE/DELETE (0013). מה שכאן הוא נימוס
  // — מי שינסה בכל זאת ייתקל ב-RLS
  const mine = canDeletePhoto(photo, myUserId, isOwner);
  const shownError = error ?? media.error;

  async function saveCaption() {
    setBusy(true);
    setError(null);
    const value = caption.trim();
    const { error: updateError } = await createClient()
      .from("gallery_photos")
      .update({ caption: value || null })
      .eq("id", photo.id);
    setBusy(false);
    if (updateError) return setError(updateError.message);
    onChanged();
  }

  async function remove() {
    const ok = await confirm({
      title: "מחיקה מהגלריה",
      message: "למחוק את התמונה מהגלריה? פעולה זו אינה הפיכה.",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();

    const { error: deleteError } = await supabase
      .from("gallery_photos")
      .delete()
      .eq("id", photo.id);
    if (deleteError) {
      setBusy(false);
      return setError(deleteError.message);
    }
    if (photo.storage_path) {
      await removeGalleryFile(photo.storage_path);
    }
    setBusy(false);
    onChanged();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-ink/92 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex items-center gap-3 text-white">
        <button
          onClick={onClose}
          aria-label="סגירה"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/15"
        >
          <Icon name="close" size={22} />
        </button>
        <span className="truncate text-sm opacity-80">
          {photo.uploader_name ? `העלה/תה ${photo.uploader_name}` : ""}
        </span>
        <span className="ms-auto text-sm opacity-80">
          {index + 1}/{photos.length}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 items-center gap-2 py-3">
        {/* RTL: הראשון בשורה יושב מימין, ולכן הוא זה שחוזר אחורה —
            והחץ מצביע לכיוון שאליו הוא באמת מזיז */}
        <button
          onClick={() => onNavigate(index + 1)}
          disabled={index >= photos.length - 1}
          aria-label="הבאה"
          className="min-h-12 min-w-10 rounded-card-sm bg-white/15 text-2xl text-white disabled:opacity-25"
        >
          ‹
        </button>
        {isVideoUrl(photo.url) ? (
          <video
            src={photo.url}
            controls
            playsInline
            className="mx-auto max-h-full min-h-0 flex-1"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo.url}
            alt={photo.caption ?? "תמונה מהאלבום"}
            className="mx-auto max-h-full min-h-0 flex-1 object-contain"
          />
        )}
        <button
          onClick={() => onNavigate(index - 1)}
          disabled={index <= 0}
          aria-label="הקודמת"
          className="min-h-12 min-w-10 rounded-card-sm bg-white/15 text-2xl text-white disabled:opacity-25"
        >
          ›
        </button>
      </div>

      <div className="flex flex-col gap-2 text-white">
        {editing ? (
          <>
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={140}
              placeholder="מה קורה בתמונה?"
              className="min-h-12 w-full rounded-card-sm border-2 border-white/30 bg-white/10 px-3 text-[17px] text-white placeholder:text-white/50"
            />
            <div className="flex gap-2">
              <Button
                className="flex-1"
                disabled={busy}
                onClick={() => void saveCaption()}
              >
                שמירה
              </Button>
              <Button
                variant="quiet"
                className="flex-1 text-white"
                disabled={busy}
                onClick={() => {
                  setCaption(photo.caption ?? "");
                  setEditing(false);
                }}
              >
                ביטול
              </Button>
            </div>
          </>
        ) : (
          <>
            {photo.caption ? (
              <p className="text-center text-lg">{photo.caption}</p>
            ) : null}
            {/* הורדה ושיתוף — לכל בן משפחה, לא רק למי שהעלה */}
            <div className="flex gap-2">
              <Button
                variant="quiet"
                className="flex-1 bg-white/15 text-white"
                disabled={busy || !!media.busy}
                onClick={() => void media.download([photo])}
              >
                <Icon name="download" />
                {media.busy ?? media.downloadLabel}
              </Button>
              {media.pendingShare ? (
                <Button
                  variant="accent"
                  className="flex-1"
                  onClick={() => void media.sharePending()}
                >
                  <Icon name="share" />
                  {media.pendingLabel}
                </Button>
              ) : (
                <Button
                  variant="quiet"
                  className="flex-1 bg-white/15 text-white"
                  disabled={busy || !!media.busy}
                  onClick={() => void media.share([photo])}
                >
                  <Icon name="share" />
                  שיתוף
                </Button>
              )}
            </div>
            {media.notice ? (
              <p className="text-center text-sm opacity-80">{media.notice}</p>
            ) : null}
            {mine ? (
              <div className="flex gap-2">
                <Button
                  variant="accent"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                >
                  <Icon name="edit" />
                  {photo.caption ? "עריכת הכותרת" : "הוספת כותרת"}
                </Button>
                <Button
                  variant="quiet"
                  className="flex-1 text-white"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  <Icon name="trash" />
                  מחיקה
                </Button>
              </div>
            ) : null}
          </>
        )}
        {shownError ? (
          <p className="rounded-card-sm bg-danger px-3 py-2 text-center text-sm font-bold">
            {shownError}
          </p>
        ) : null}
      </div>
      {media.manualSave ? (
        <ManualSaveSheet
          photos={media.manualSave}
          onClose={media.closeManualSave}
        />
      ) : null}
    </div>
  );
}
