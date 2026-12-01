"use client";

import { useActionState } from "react";
import { createTestRaceAction, type AdminFormState } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/page";
import { Icon } from "@/components/ui/icon";

export function CreateTestRaceForm() {
  const [state, action, pending] = useActionState(
    createTestRaceAction,
    {} as AdminFormState,
  );

  return (
    <form action={action} className="flex flex-col gap-3">
      <Field
        label="שם למירוץ הבדיקה"
        name="name"
        defaultValue="מירוץ בדיקה"
        required
      />
      <p className="text-sm text-muted">
        נפתח כטיוטה נפרדת, עם שנה משלו מ-9000 ומעלה. דף הבית ממשיך
        להציג את המירוץ האמיתי, והיכל התהילה לא מתעדכן מכאן.
      </p>
      <FormError>{state.error}</FormError>
      <Button variant="secondary" size="lg" type="submit" disabled={pending}>
        {pending ? null : <Icon name="flag" size={22} />}
        {pending ? "יוצרים…" : "יצירת מירוץ בדיקה"}
      </Button>
    </form>
  );
}
