"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui";
import { claimCertificateAction, type TrainingState } from "../actions";

export function ClaimCertificate() {
  const [state, action, pending] = useActionState(async () => claimCertificateAction(), {} as TrainingState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={pending}>{pending ? "Preparing…" : "Get my certificate"}</Button>
      {state.error && <span role="alert" className="text-body-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}
