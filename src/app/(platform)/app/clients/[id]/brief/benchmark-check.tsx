import { Badge, Button, Card, Select } from "@/components/ui";
import { gapText, METRICS, percentText, taxableYear, type BenchmarkCheck } from "@/lib/audit/benchmark-check";

/**
 * The benchmark check on the Client Brief (docs/SECOND-MEMORY.md §11.3, build step 8): the
 * client's GPR, income tax ÷ gross sales and VAT ÷ gross sales for a taxable year, computed
 * by the app, beside the benchmark line, with the gap and RMO 5-2012's class as text. The
 * Audit Risk Check (step 10) gives the colours; this panel gives none.
 */
export function BenchmarkCheckPanel({
  clientId,
  check,
  error,
  years,
  fiscalYearEndMonth,
}: {
  clientId: string;
  check: BenchmarkCheck | null;
  error: string | null;
  years: number[];
  fiscalYearEndMonth: number;
}) {
  const year = check?.year ?? years[0];
  const period = taxableYear(year, fiscalYearEndMonth);
  return (
    <Card
      title="Benchmark check"
      className="xl:col-span-2"
      actions={check?.benchmark && !check.benchmark.setVerified ? <Badge tone="waiting">Unverified benchmark</Badge> : undefined}
    >
      <form method="get" action={`/app/clients/${clientId}/brief`} className="mb-4 flex flex-wrap items-end gap-2">
        <label htmlFor="benchmark-year" className="flex flex-col gap-1 text-caption-1-medium text-text-secondary">
          Taxable year
          <Select id="benchmark-year" name="year" defaultValue={String(year)} className="w-56">
            {years.map((y) => (
              <option key={y} value={y}>{taxableYear(y, fiscalYearEndMonth).label}</option>
            ))}
          </Select>
        </label>
        <Button type="submit" variant="secondary">Show</Button>
        <p className="ms-auto text-caption-1-regular text-text-tertiary tabular-nums">
          {period.start} to {period.end}
        </p>
      </form>

      {error ? (
        <p className="text-body-regular text-text-error-primary">{error}</p>
      ) : check ? (
        <>
          <p className="mb-3 text-body-regular text-text-secondary">
            {check.benchmark ? <>Against <span className="text-text-primary">{check.benchmark.label}</span>.</> : "No benchmark line chosen yet: the rates are shown without a gap."}
          </p>
          <ul className="flex flex-col divide-y divide-separator-border">
            {METRICS.map((m) => {
              const r = check.metrics[m.key];
              return (
                <li key={m.key} className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[12rem_1fr]">
                  <div>
                    <h3 className="text-body-medium text-text-primary">{m.label}</h3>
                    <p className="text-caption-1-regular text-text-tertiary">{m.formula}</p>
                  </div>
                  <div className="min-w-0">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                      <div>
                        <dt className="text-caption-1-medium text-text-tertiary">Client</dt>
                        <dd className="text-headline-medium tabular-nums text-text-primary">{percentText(r.actual)}</dd>
                      </div>
                      <div>
                        <dt className="text-caption-1-medium text-text-tertiary">Benchmark</dt>
                        <dd className="text-headline-medium tabular-nums text-text-primary">{percentText(r.benchmark)}</dd>
                      </div>
                      <div>
                        <dt className="text-caption-1-medium text-text-tertiary">Gap</dt>
                        <dd className="text-body-medium tabular-nums text-text-primary">{gapText(r.gap)}</dd>
                      </div>
                      <div>
                        <dt className="text-caption-1-medium text-text-tertiary">RMO 5-2012</dt>
                        <dd className="text-body-regular text-text-primary">{r.rmoClassText ?? "—"}</dd>
                      </div>
                    </dl>
                    {r.reason && <p className="mt-2 text-body-regular text-text-secondary">{r.reason}</p>}
                    {r.sources.length > 0 && (
                      <ul className="mt-2 flex flex-col gap-0.5 text-caption-1-regular text-text-tertiary">
                        {r.sources.map((s) => (
                          <li key={s.figure}>
                            <span className="text-text-secondary">{s.figure}:</span> {s.source}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      <p className="mt-4 text-caption-1-regular text-text-secondary">
        Metro Manila (Revenue Regions 5–8) rates from 2012, before TRAIN and CREATE: a reference only for Iloilo clients. The income tax rate is the least reliable.
        A benchmark only: a risk indicator, never a target. Never adjust the client&apos;s figures to meet it; ask the client for the reason and the support.
        Figures come from returns the Owner approved or that are filed, else from the books for a whole year.
      </p>
    </Card>
  );
}
