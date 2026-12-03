"use client";

import { useRef, useState, useTransition } from "react";
import { completeAction } from "@/app/team/actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/page";
import { createClient } from "@/lib/supabase/client";
import type { CompletionType } from "@/lib/supabase/types";
import { Icon } from "@/components/ui/icon";

/**
 * סימון השלמה — הכפתור משתנה לפי סוג התחנה, אבל מי שקובע אם התחנה
 * באמת הושלמה זה complete_station בשרת: הוא קורא את completion_type
 * מהתחנה ומתעלם ממה שהקליינט טוען.
 */
export function CompleteStation({
  teamId,
  stationId,
  completionType,
}: {
  teamId: string;
  stationId: string;
  completionType: CompletionType;
}) {
  const [error, setError] = useState<string | null>(null);
  const [secretCode, setSecretCode] = useState("");
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  // ה-state מתעדכן רק אחרי הרינדור. בלי ref לחיצה על «סיימנו» באותו
  // רגע שבו נבחר קובץ מספיקה לשלוח בלי התמונה.
  const uploadingRef = useRef(false);

  function submit(code: string | null, proofUrl: string | null) {
    if (uploadingRef.current) return;
    setError(null);
    startTransition(async () => {
      const result = await completeAction(teamId, code, proofUrl);
      if (!result.ok) setError(result.error ?? "משהו השתבש");
    });
  }

  async function uploadFile(file: File): Promise<string | null> {
    if (uploadingRef.current) return null;
    setError(null);
    uploadingRef.current = true;
    setUploading(true);
    try {
      const supabase = createClient();
      const extension = file.name.split(".").pop() ?? "jpg";
      // התיקייה היא מזהה הקבוצה — מדיניות ה-Storage מוודאת שאי אפשר
      // להעלות לתיקייה של קבוצה אחרת
      const path = `${teamId}/${stationId}-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("proofs")
        .upload(path, file, { upsert: false });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("proofs").getPublicUrl(path);
      return data.publicUrl;
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "ההעלאה נכשלה — ננסה שוב?"
      );
      return null;
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  const busy = pending || uploading;

  if (completionType === "secret_code") {
    return (
      <div className="flex flex-col gap-3">
        <Field
          label="הקוד הסודי שבתחנה"
          value={secretCode}
          onChange={(event) => setSecretCode(event.target.value)}
          placeholder="מה כתוב בפתק?"
          autoComplete="off"
        />
        <FormError>{error}</FormError>
        <Button
          size="lg"
          disabled={busy || secretCode.trim() === ""}
          onClick={() => submit(secretCode, null)}
        >
          {busy ? null : <Icon name="key" size={24} />}
          {busy ? "בודקים…" : "שולחים את הקוד"}
        </Button>
      </div>
    );
  }

  if (completionType === "photo_upload") {
    return (
      <div className="flex flex-col gap-3">
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || uploadingRef.current) return;
            const url = await uploadFile(file);
            // השליחה רק אחרי שההעלאה נגמרה. כישלון משאיר שגיאה
            // והכפתור חוזר — בלי complete_station באמצע.
            if (url) submit(null, url);
          }}
        />
        <FormError>{error}</FormError>
        <Button size="lg" disabled={busy} onClick={() => fileInput.current?.click()}>
          {busy ? null : <Icon name="camera" size={24} />}
          {busy ? "מעלים…" : "צלמו והעלו תמונה"}
        </Button>
      </div>
    );
  }

  if (completionType === "admin_approve") {
    return (
      <div className="flex flex-col gap-3">
        {/* תמונה היא רשות כאן — היא נכנסת לתור האישורים של המנהל
            יחד עם הבקשה (docs/04-screens-ux.md §4) */}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || uploadingRef.current) return;
            const url = await uploadFile(file);
            if (url) setProofUrl(url);
          }}
        />

        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          {uploading ? null : (
            <Icon name={proofUrl ? "check" : "camera"} size={22} />
          )}
          {uploading
            ? "מעלים…"
            : proofUrl
              ? "התמונה צורפה — להחלפה"
              : "צירוף תמונה (רשות)"}
        </Button>

        <FormError>{error}</FormError>
        <Button
          size="lg"
          disabled={busy}
          onClick={() => {
            if (uploadingRef.current) return;
            submit(null, proofUrl);
          }}
        >
          {uploading
            ? "מעלים את התמונה…"
            : pending
              ? "שולחים…"
              : "סיימנו! בקשו אישור מהמנהל"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError>{error}</FormError>
      <Button size="lg" disabled={busy} onClick={() => submit(null, null)}>
        {busy ? null : <Icon name="check" size={24} />}
        {busy ? "רגע…" : "סיימנו את המשימה"}
      </Button>
    </div>
  );
}
