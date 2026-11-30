import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { rateText } from "@/lib/clients/brief";
import { supabaseServer } from "@/lib/supabase/server";
import { CorrectLineForm, VerifySetForm, type LineFigures } from "./forms";

export default function BenchmarksPage() {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/settings" className="text-button-ghost-foreground hover:underline">Settings</Link>
      </p>
      <PageHeader
        title="BIR benchmarks"
        description="The BIR industry benchmark rates a client's benchmark line is chosen from, with the scan they were typed from. A second person checks every row against the scan; the Owner corrects any figure, then marks the set as checked. A risk indicator, never a target."
      />
      <Suspense fallback={<Skeleton rows={8} />}>
        <Benchmarks />
      </Suspense>
    </>
  );
}

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
const fmtStamp = (t: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(t));

interface SetRow {
  id: string;
  source: string;
  title: string;
  regions: string;
  as_of: string;
  verified: boolean;
  verified_by: string | null;
  verified_at: string | null;
  notes: string | null;
}

interface LineRow extends LineFigures {
  set_id: string;
  row_no: number;
  scan_page: number | null;
  psic: string | null;
  industry: string;
  taxpayer_kind: string | null;
  note: string | null;
  corrected_by: string | null;
  corrected_at: string | null;
  correction_reason: string | null;
}

async function Benchmarks() {
  await requireOwner();
  const supabase = await supabaseServer();
  const [{ data: sets }, { data: lines }, { data: chosen }] = await Promise.all([
    supabase.from("benchmark_sets").select("id, source, title, regions, as_of, verified, verified_by, verified_at, notes").order("as_of", { ascending: false }),
    supabase
      .from("benchmark_lines")
      .select("id, set_id, row_no, scan_page, psic, industry, taxpayer_kind, respondents, model_pct, gpr, it_rate, vat_rate, confidence, note, corrected_by, corrected_at, correction_reason")
      .order("row_no"),
    supabase.from("client_internal_profiles").select("benchmark_line_id").not("benchmark_line_id", "is", null),
  ]);
  const people = [...new Set([...(sets ?? []).map((s) => s.verified_by), ...(lines ?? []).map((l) => l.corrected_by)].filter((v): v is string => Boolean(v)))];
  const { data: staff } = people.length ? await supabase.from("staff_profiles").select("user_id, full_name").in("user_id", people) : { data: [] };
  const nameOf = new Map(((staff ?? []) as { user_id: string; full_name: string }[]).map((s) => [s.user_id, s.full_name]));
  const clientsOn = (id: string) => (chosen ?? []).filter((c) => c.benchmark_line_id === id).length;

  return (
    <div className="space-y-6">
      {((sets ?? []) as SetRow[]).map((set) => {
        const rows = ((lines ?? []) as LineRow[]).filter((l) => l.set_id === set.id);
        const low = rows.filter((l) => l.confidence === "low").length;
        return (
          <div key={set.id} className="space-y-6">
            <Card title={`${set.source}: ${set.title}`} actions={set.verified ? <Badge tone="done">Checked against the scan</Badge> : <Badge tone="waiting">Unverified benchmark</Badge>}>
              <p className="text-body-regular text-text-secondary">
                {set.regions}, as of {fmtDate(set.as_of)}. {rows.length} lines; {low} low confidence.
              </p>
              {set.notes && <p className="mt-2 text-caption-1-regular text-text-tertiary">{set.notes}</p>}
              <p className="mt-2 text-caption-1-regular text-text-secondary">
                Limits: Metro Manila rates from 2012, before TRAIN and CREATE; the income tax rate is the least reliable. A benchmark only: never adjust a client&apos;s figures to meet it.
              </p>
              <div className="mt-4">
                {set.verified ? (
                  <p className="text-body-regular text-text-primary">
                    Marked as checked by {(set.verified_by && nameOf.get(set.verified_by)) || "the Owner"}
                    {set.verified_at ? ` on ${fmtStamp(set.verified_at)}` : ""}. Its lines are no longer corrected here.
                  </p>
                ) : (
                  <VerifySetForm setId={set.id} />
                )}
              </div>
            </Card>

            <Card title="Lines">
              <ul className="flex flex-col divide-y divide-separator-border">
                {rows.map((l) => (
                  <li key={l.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-body-medium text-text-primary">
                        <span className="tabular-nums text-text-tertiary">{l.row_no}.</span>
                        {l.industry}
                        {l.confidence === "low" && <Badge tone="waiting">Low confidence</Badge>}
                        {l.corrected_at && <Badge tone="progress">Corrected</Badge>}
                      </p>
                      <p className="text-caption-1-regular text-text-tertiary">
                        {l.psic ? `PSIC ${l.psic}` : "No PSIC"} · scan page {l.scan_page ?? "—"} · {clientsOn(l.id)} client{clientsOn(l.id) === 1 ? "" : "s"}
                      </p>
                    </div>
                    <dl className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1 sm:grid-cols-5">
                      {([["Respondents", l.respondents == null ? "—" : String(l.respondents)], ["Model", rateText(l.model_pct)], ["GPR", rateText(l.gpr)], ["IT rate", rateText(l.it_rate)], ["VAT rate", rateText(l.vat_rate)]] as const).map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-caption-1-medium text-text-tertiary">{label}</dt>
                          <dd className="text-body-regular tabular-nums text-text-primary">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {l.note && <p className="mt-1 text-caption-1-regular text-text-secondary">{l.note}</p>}
                    {l.corrected_at && (
                      <p className="mt-1 whitespace-pre-wrap text-caption-1-regular text-text-secondary">
                        Corrected by {(l.corrected_by && nameOf.get(l.corrected_by)) || "the Owner"} on {fmtStamp(l.corrected_at)}: {l.correction_reason}
                      </p>
                    )}
                    {!set.verified && (
                      <details className="mt-2">
                        <summary className="cursor-pointer rounded-md text-body-regular text-button-ghost-foreground outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Correct this line</summary>
                        <CorrectLineForm line={l} />
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        );
      })}
      {(sets ?? []).length === 0 && <Card><p className="text-body-regular text-text-secondary">No benchmark sets yet.</p></Card>}
    </div>
  );
}
