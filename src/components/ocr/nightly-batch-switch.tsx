"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { setNightlyBatchAction } from "@/lib/ocr/settings-actions";

/** Owner: switch the night's OCR batch on or off (migration 20270112000002). */
export function NightlyBatchSwitch({ on }: { on: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant={on ? "secondary" : "primary"}
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await setNightlyBatchAction(!on);
            setError(r.error ?? null);
          })
        }
      >
        {pending ? "Saving…" : on ? "Read everything at once instead" : "Use the nightly batch"}
      </Button>
      {error && <span role="alert" className="text-body-regular text-text-error-primary">{error}</span>}
    </div>
  );
}
