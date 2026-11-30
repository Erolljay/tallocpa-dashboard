import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { taxableYear } from "@/lib/audit/benchmark-check";
import { STATUS_LABEL, STATUS_TONE, valueText, type RiskCheck } from "@/lib/audit/risk-check";
import { AcceptExplanationButton, ExplanationForm } from "./audit-forms";

export interface ExplanationRow {
  id: string;
  signal_key: string;
  explanation: string;
  documents: string;
  prepared_by: string | null;
  prepared_at: string;
  accepted_by: string | null;
  accepted_at: string | null;
}

const fmtStamp = (t: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(t));

/**
 * "Audit readiness" on the Client Brief (docs/SECOND-MEMORY.md §8, §12.2): the Audit Risk
 * Check for the year chosen above (the benchmark check's year), each signal with its colour,
 * value, threshold, rule card, source and reason; and on amber or red, the explanation and
 * the documents to prepare, accepted by the Owner or the client's reviewer. Internal.
 */
export function AuditReadinessPanel({
  clientId,
  check,
  error,
  fiscalYearEndMonth,
  explanations,
  nameOf,
  canWork,
  canAccept,
}: {
  clientId: string;
  check: RiskCheck | null;
  error: string | null;
  fiscalYearEndMonth: number;
  explanations: ExplanationRow[];
  nameOf: Map<string, string>;
  canWork: boolean;
  canAccept: boolean;
}) {
  const label = check ? taxableYear(check.year, fiscalYearEndMonth).label : "";
  return (
    <section id="audit-readiness" className="xl:col-span-2">
      <Card
        title={check ? `Audit readiness · ${label}` : "Audit readiness"}
        actions={
          check ? (
            <div className="flex flex-wrap gap-2">
              {check.counts.red > 0 && <Badge tone="blocked">{check.counts.red} red</Badge>}
              {check.counts.amber > 0 && <Badge tone="waiting">{check.counts.amber} amber</Badge>}
              {check.counts.no_data > 0 && <Badge tone="neutral">{check.counts.no_data} no data</Badge>}
              {check.counts.red + check.counts.amber + check.counts.no_data === 0 && <Badge tone="done">All green</Badge>}
            </div>
          ) : undefined
        }
      >
        {error ? (
          <p className="text-body-regular text-text-error-primary">{error}</p>
        ) : check ? (
          <>
            <p className="mb-4 text-body-regular text-text-secondary">
              The BIR&apos;s own audit-selection signals, computed by the app for the year chosen above. Choose another year with the benchmark check&apos;s year.
              No data means the app could not compute it: it is never shown as green.
            </p>
            <ul className="flex flex-col divide-y divide-separator-border">
              {check.rows.map((r) => {
                const ex = explanations.find((e) => e.signal_key === r.key);
                const needs = r.status === "amber" || r.status === "red";
                return (
                  <li key={r.key} className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[14rem_1fr]">
                    <div className="flex flex-col items-start gap-1.5">
                      <h3 className="text-body-medium text-text-primary">{r.label}</h3>
                      <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                    </div>
                    <div className="min-w-0">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                        <div>
                          <dt className="text-caption-1-medium text-text-tertiary">Value</dt>
                          <dd className="text-headline-medium tabular-nums text-text-primary">{valueText(r.value, r.unit)}</dd>
                        </div>
                        <div>
                          <dt className="text-caption-1-medium text-text-tertiary">Amber</dt>
                          <dd className="text-body-regular text-text-primary">{r.amberText}</dd>
                        </div>
                        <div>
                          <dt className="text-caption-1-medium text-text-tertiary">Red</dt>
                          <dd className="text-body-regular text-text-primary">{r.redText}</dd>
                        </div>
                        <div>
                          <dt className="text-caption-1-medium text-text-tertiary">Rule</dt>
                          <dd className="text-body-regular">
                            {r.ruleKey ? (
                              <Link href={`/app/settings/audit-rules/${r.ruleKey}`} className="rounded-md text-button-ghost-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                                {r.ruleKey.toUpperCase()}
                              </Link>
                            ) : (
                              "—"
                            )}
                          </dd>
                        </div>
                      </dl>
                      <p className="mt-2 text-body-regular text-text-secondary">{r.reason}</p>
                      {r.source && <p className="mt-1 text-caption-1-regular text-text-tertiary">{r.source}</p>}

                      {ex && (
                        <div className="mt-3 rounded-xl border border-border-button-default bg-background-secondary-default px-4 py-3">
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <p className="text-body-medium text-text-primary">Explanation</p>
                            {ex.accepted_at ? (
                              <Badge tone="done">Accepted{ex.accepted_by && nameOf.get(ex.accepted_by) ? ` by ${nameOf.get(ex.accepted_by)}` : ""}</Badge>
                            ) : (
                              <Badge tone="waiting">Waiting for acceptance</Badge>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap break-words text-body-regular text-text-primary">{ex.explanation}</p>
                          {ex.documents && (
                            <>
                              <p className="mt-2 text-caption-1-semibold text-text-secondary">Documents to prepare</p>
                              <p className="whitespace-pre-wrap break-words text-body-regular text-text-primary">{ex.documents}</p>
                            </>
                          )}
                          <p className="mt-2 text-caption-1-regular text-text-tertiary">
                            Prepared by {(ex.prepared_by && nameOf.get(ex.prepared_by)) || "someone"}, {fmtStamp(ex.prepared_at)}
                            {ex.accepted_at ? ` · accepted ${fmtStamp(ex.accepted_at)}` : ""}
                          </p>
                          {canAccept && !ex.accepted_at && (
                            <div className="mt-2">
                              <AcceptExplanationButton clientId={clientId} id={ex.id} />
                            </div>
                          )}
                        </div>
                      )}
                      {canWork && (needs || ex) && (
                        <details className="mt-3">
                          <summary className="cursor-pointer rounded-md text-body-medium text-button-ghost-foreground outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                            {ex ? "Change the explanation" : "Write the explanation and the documents to prepare"}
                          </summary>
                          <div className="mt-3">
                            <ExplanationForm clientId={clientId} year={check.year} signal={r.key} explanation={ex?.explanation ?? ""} documents={ex?.documents ?? ""} />
                          </div>
                        </details>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        <p className="mt-4 text-caption-1-regular text-text-secondary">
          A risk signal, never a target. Never change sales, costs or entries to avoid one; ask the client for the reason and the support, and record it here.
          Thresholds are set by the Owner in <Link href="/app/settings/audit-rules" className="underline">BIR audit rules</Link>.
        </p>
      </Card>
    </section>
  );
}
