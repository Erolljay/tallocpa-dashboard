"use client";

import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { setEmailFinderEnabledAction } from "@/lib/email-finder/actions";

/** Staff: switch the expense finder on or off for a client. */
export function EmailFinderSwitch({ clientId, on }: { clientId: string; on: boolean }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant={on ? "secondary" : "primary"} size="sm" disabled={pending} onClick={() => start(async () => setError((await setEmailFinderEnabledAction(clientId, !on)).error))}>
        {pending ? "Saving…" : on ? "Turn off email finder" : "Turn on email finder"}
      </Button>
      {error && <Notice tone="blocked">{error}</Notice>}
    </div>
  );
}
