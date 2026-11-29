"use client";

import { useState, useTransition } from "react";
import { Button, Select } from "@/components/ui";
import { setInstantUntilDayAction, setNightlyBatchAction } from "@/lib/ocr/settings-actions";
import { dayOrdinal } from "@/lib/ocr/timing";

/** Owner: switch the night's OCR batch on or off, and set the cutoff days read at once (migration 20270112000002). */
export function NightlyBatchSwitch({ on, instantUntilDay }: { on: boolean; instantUntilDay: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {on && (
        <div className="flex items-center gap-2">
          <label htmlFor="ocr_instant_day" className="text-body-regular text-text-secondary">Read at once from the 1st to the</label>
          <Select
            id="ocr_instant_day"
            className="w-auto"
            disabled={pending}
            defaultValue={String(instantUntilDay)}
            onChange={(e) =>
              start(async () => {
                const r = await setInstantUntilDayAction(Number(e.target.value));
                setError(r.error ?? null);
              })
            }
          >
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{dayOrdinal(d)}</option>)}
          </Select>
        </div>
      )}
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
