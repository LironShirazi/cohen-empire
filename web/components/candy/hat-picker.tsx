"use client";

import { HATS, isHatUnlocked, type HatId } from "@/lib/candy-config";
import { Icon } from "@/components/ui/icon";
import { HatIcon } from "./hat-icon";

/**
 * בורר הכובעים — במסך הפתיחה ובסוף משחק. כובע נעול מראה כמה נקודות
 * צריך בסך הכל; הבחירה נשמרת במכשיר (lib/candy-hats.ts) ומוצגת מיד על
 * סבא שמאחורי הכרטיס.
 */
export function HatPicker({
  total,
  selected,
  onSelect,
  fresh = [],
}: {
  total: number;
  selected: HatId;
  onSelect: (id: HatId) => void;
  /** כובעים שנפתחו עכשיו — מקבלים תג "חדש!" */
  fresh?: HatId[];
}) {
  const next = HATS.find((h) => !isHatUnlocked(h.id, total));
  return (
    <section className="mt-4 text-start" aria-label="הכובעים של סבא">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg text-gold-lite">הכובעים של סבא</h2>
        <span className="text-xs text-on-navy-muted tabular-nums">
          צברתם <b className="text-white">{total}</b> נקודות
        </span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {HATS.map((h) => {
          const open = isHatUnlocked(h.id, total);
          const on = open && selected === h.id;
          return (
            <button
              key={h.id}
              type="button"
              disabled={!open}
              onClick={() => onSelect(h.id)}
              aria-pressed={on}
              aria-label={open ? h.name : `${h.name} — נפתח ב-${h.at} נקודות`}
              className={`relative flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 px-0.5 py-2 text-[12px] font-bold transition-colors disabled:cursor-default ${
                on
                  ? "border-yellow bg-yellow/15 text-white"
                  : open
                    ? "border-white/15 bg-white/8 text-on-navy-muted active:bg-white/15"
                    : "border-white/8 bg-black/15 text-on-navy-muted/70"
              }`}
            >
              <span className={open ? "" : "opacity-35 grayscale"}>
                <HatIcon id={h.id} size={38} />
              </span>
              <span className="text-balance leading-tight">{h.name}</span>
              {!open ? (
                <span className="flex items-center gap-0.5 text-[11px] font-normal tabular-nums">
                  <Icon name="lock" size={12} />
                  {h.at}
                </span>
              ) : null}
              {fresh.includes(h.id) ? (
                <span className="absolute -top-2 start-1 rounded-full bg-brand px-1.5 text-[11px] text-white">
                  חדש!
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {next ? (
        <p className="mt-2 text-center text-xs text-on-navy-muted">
          עוד <b className="text-white tabular-nums">{next.at - total}</b> נקודות ל{next.name}
        </p>
      ) : (
        <p className="mt-2 text-center text-xs text-gold-lite">פתחתם את כל הכובעים!</p>
      )}
    </section>
  );
}
