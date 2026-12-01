"use client";

import { isVideoUrl } from "@/lib/media";
import type { GalleryPhotoRow } from "@/lib/data";
import { Icon } from "@/components/ui/icon";

/**
 * שמירה ידנית לתמונות — כשהדפדפן באייפון לא יודע לשתף קבצים (כרום
 * לאייפון, הדפדפן שבתוך וואטסאפ/אינסטגרם). לחיצה ארוכה על `<img>`
 * מציעה "הוספה לתמונות" בכל דפדפן באייפון, ולכן מציגים את התמונות
 * עצמן בגודל מלא, אחת מתחת לשנייה.
 */
export function ManualSaveSheet({
  photos,
  onClose,
}: {
  photos: GalleryPhotoRow[];
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink/95 text-white">
      <div className="flex items-center gap-3 p-4">
        <button
          onClick={onClose}
          aria-label="סגירה"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/15"
        >
          <Icon name="close" size={22} />
        </button>
        <p className="text-[17px] font-bold leading-snug">
          לחיצה ארוכה על כל תמונה ← &quot;הוספה לתמונות&quot;
        </p>
      </div>
      <p className="px-4 pb-3 text-sm opacity-80">
        הדפדפן הזה לא מאפשר לשמור כמה תמונות בבת אחת. בספארי זה נשמר בלחיצה
        אחת.
      </p>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        {photos.map((photo) =>
          isVideoUrl(photo.url) ? (
            <a
              key={photo.id}
              href={photo.url}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-14 items-center justify-center gap-2 rounded-card-sm bg-white/15 font-bold"
            >
              <Icon name="video" />
              פתיחת הסרטון לשמירה
            </a>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={photo.id}
              src={photo.url}
              alt={photo.caption ?? "תמונה מהאלבום"}
              className="w-full rounded-card-sm"
            />
          )
        )}
      </div>
    </div>
  );
}
