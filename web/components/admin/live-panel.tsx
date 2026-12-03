"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  adminDecideStationAction,
  adminOpenStationAction,
  adminSkipStationAction,
} from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { useConfirm } from "@/components/ui/confirm";
import { TextareaField } from "@/components/ui/field";
import { FormError } from "@/components/ui/page";
import type { ApprovalRow, TeamPosition } from "@/lib/data";
import { Icon } from "@/components/ui/icon";

function rowKey(row: ApprovalRow) {
  return `${row.team_id}:${row.station_id}:${row.approval_requested_at}`;
}

/**
 * תמונת הוכחה. `next/image` על כתובת מ-Storage צייר `<img>` שה-src
 * שלו בלי `.jpg` והממוזערת יצאה ריקה — הקישור ו-`proof_url` עצמם
 * תקינים. `<img>` רגיל שם את הכתובת כמו שהיא, כמו מדיית המשימה.
 * לחיצה פותחת את הקובץ בגודל מלא.
 */
function ProofPhoto({
  url,
  alt,
  linkClassName,
  imgClassName,
}: {
  url: string;
  alt: string;
  linkClassName: string;
  imgClassName: string;
}) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className={linkClassName}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={alt} className={imgClassName} />
    </a>
  );
}

export function LivePanel({
  approvals,
  positions,
}: {
  approvals: ApprovalRow[];
  positions: TeamPosition[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const visible = approvals.filter((row) => !hidden.has(rowKey(row)));

  function run(
    fn: () => Promise<{ error?: string }>,
    done?: () => void,
    undo?: () => void,
  ) {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (result.error) {
        setError(result.error);
        undo?.();
        return;
      }
      done?.();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card id="approvals" className="flex scroll-mt-4 flex-col gap-3">
        <h2 className="font-display text-h2">
          תור אישורי משימות
          {visible.length > 0 ? (
            <span className="ms-2 rounded-full bg-brand px-2.5 py-0.5 text-sm text-white">
              {visible.length}
            </span>
          ) : null}
        </h2>

        {visible.length === 0 ? (
          <p className="text-sm text-muted">אין משימות שממתינות לאישור.</p>
        ) : null}

        {visible.map((row) => {
          const key = rowKey(row);
          const open = rejecting === key;
          return (
            <div
              key={key}
              className="flex flex-col gap-2 rounded-card-sm border border-line p-3"
            >
              <div className="flex items-center gap-2">
                <span
                  className="size-3 flex-none rounded-full"
                  style={{ background: row.team.color }}
                />
                <span className="font-bold">{row.team.name}</span>
                <span className="text-sm text-muted">· {row.station.name}</span>
              </div>

              {row.proof_url ? (
                <ProofPhoto
                  url={row.proof_url}
                  alt={`הוכחה מ${row.team.name}`}
                  linkClassName="block"
                  imgClassName="h-40 w-full rounded-card-sm object-cover"
                />
              ) : null}

              {open ? (
                <div className="flex flex-col gap-2">
                  <TextareaField
                    label="הערה לקבוצה (רשות)"
                    value={reason}
                    maxLength={200}
                    placeholder="למשל: התמונה חשוכה, נסו שוב"
                    onChange={(event) => setReason(event.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button
                      className="min-h-11 flex-[2] text-base"
                      disabled={pending}
                      onClick={() => {
                        setHidden((prev) => new Set(prev).add(key));
                        setRejecting(null);
                        const note = reason;
                        run(
                          () =>
                            adminDecideStationAction(
                              row.team_id,
                              row.station_id,
                              false,
                              note,
                            ),
                          () =>
                            setNotice(
                              `ביקשנו מ${row.team.name} לנסות שוב`,
                            ),
                          () =>
                            setHidden((prev) => {
                              const next = new Set(prev);
                              next.delete(key);
                              return next;
                            }),
                        );
                      }}
                    >
                      לבקש לנסות שוב
                    </Button>
                    <Button
                      variant="secondary"
                      className="min-h-11 flex-1 px-3 text-base"
                      disabled={pending}
                      onClick={() => {
                        setRejecting(null);
                        setReason("");
                      }}
                    >
                      ביטול
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button
                    className="min-h-11 flex-[2] text-base"
                    disabled={pending}
                    onClick={() => {
                      setHidden((prev) => new Set(prev).add(key));
                      run(
                        () =>
                          adminDecideStationAction(
                            row.team_id,
                            row.station_id,
                            true,
                          ),
                        () => setNotice(`אישרנו את ${row.team.name}`),
                        () =>
                          setHidden((prev) => {
                            const next = new Set(prev);
                            next.delete(key);
                            return next;
                          }),
                      );
                    }}
                  >
                    <Icon name="check" size={18} />
                    אישור
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-h-11 flex-1 px-3 text-base"
                    disabled={pending}
                    onClick={() => {
                      setRejecting(key);
                      setReason("");
                    }}
                  >
                    עוד לא
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-display text-h2">איפה כל קבוצה</h2>
        <p className="text-sm text-muted">
          «פתח ידנית» רק מסמן שהגיעו ופותח את המשימה, בלי GPS. «העבר
          לתחנה הבאה» סוגר את התחנה הנוכחית — גם בלי קוד, תמונה או אישור —
          ואי אפשר לבטל.
        </p>

        {notice ? (
          <p className="rounded-card-sm bg-ok/15 px-3.5 py-2.5 text-sm font-bold">
            {notice}
          </p>
        ) : null}

        {positions.map((row) => {
          const station = row.station;
          const openKey = `${row.team.id}:${station?.id ?? ""}`;
          const arrived = row.arrived || opened.has(openKey);
          return (
            <div
              key={row.team.id}
              className="flex flex-wrap items-center gap-2 rounded-card-sm border border-line p-3"
            >
              <span
                className="size-3 flex-none rounded-full"
                style={{ background: row.team.color }}
              />
              <div className="me-auto min-w-0">
                <p className="font-bold">{row.team.name}</p>
                <p className="text-sm text-muted">
                  {station
                    ? `תחנה ${row.position} · ${station.name}`
                    : "סיימו הכל"}
                </p>
              </div>

              {row.proofUrl ? (
                <ProofPhoto
                  url={row.proofUrl}
                  alt={`תמונה אחרונה של ${row.team.name}`}
                  linkClassName="block size-14 shrink-0 overflow-hidden rounded-xl border-2 border-line"
                  imgClassName="size-full object-cover"
                />
              ) : null}

              {station ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {arrived ? <Chip tone="ok">בתחנה</Chip> : null}
                  {arrived ? null : (
                    <Button
                      variant="quiet"
                      className="min-h-10 px-3 text-sm"
                      disabled={pending}
                      onClick={async () => {
                        const ok = await confirm({
                          title: "פתיחה ידנית",
                          message: `לסמן את ${row.team.name} כאילו הגיעו לתחנה «${station.name}»? זה פותח להם את המשימה בלי GPS. זה לא מסיים את התחנה — הם עדיין צריכים להשלים אותה.`,
                          confirmLabel: "כן, לפתוח",
                        });
                        if (!ok) return;
                        run(
                          () => adminOpenStationAction(row.team.id, station.id),
                          () => {
                            setOpened((prev) => new Set(prev).add(openKey));
                            setNotice(
                              `פתחנו את המשימה ל${row.team.name}. הם עדיין צריכים לסיים אותה.`,
                            );
                          },
                        );
                      }}
                    >
                      <Icon name="bolt" size={18} />
                      פתח ידנית
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    className="min-h-10 px-3 text-sm"
                    disabled={pending}
                    onClick={async () => {
                      const ok = await confirm({
                        title: "העברה לתחנה הבאה",
                        message: `לסיים לקבוצת ${row.team.name} את התחנה «${station.name}» ולהעביר אותם הלאה? זה סוגר את התחנה הנוכחית גם בלי הגעה, קוד, תמונה או אישור. אי אפשר לבטל.`,
                        confirmLabel: "כן, להעביר",
                      });
                      if (!ok) return;
                      run(
                        () => adminSkipStationAction(row.team.id, station.id),
                        () =>
                          setNotice(
                            `העברנו את ${row.team.name} הלאה מ«${station.name}»`,
                          ),
                      );
                    }}
                  >
                    העבר לתחנה הבאה
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </Card>

      <FormError>{error}</FormError>
    </div>
  );
}
