"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { setPortalLockAction } from "./portal-lock-actions";

/** Owner: what the client portal holds while a bill is past due, one switch each (migration 20270210000001). */
export function PortalLockSwitches({ filedReturns, statements }: { filedReturns: boolean; statements: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (next: { filedReturns: boolean; statements: boolean }) =>
    start(async () => {
      const r = await setPortalLockAction(next.filedReturns, next.statements);
      setError(r.error ?? null);
    });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant={statements ? "secondary" : "primary"} size="sm" disabled={pending} onClick={() => save({ filedReturns, statements: !statements })}>
        {statements ? "Stop locking statements" : "Lock finished statements"}
      </Button>
      <Button variant={filedReturns ? "secondary" : "primary"} size="sm" disabled={pending} onClick={() => save({ filedReturns: !filedReturns, statements })}>
        {filedReturns ? "Stop locking filed returns" : "Lock filed returns"}
      </Button>
      {error && <span role="alert" className="text-body-regular text-text-error-primary">{error}</span>}
    </div>
  );
}
