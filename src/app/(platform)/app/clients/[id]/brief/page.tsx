import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AnchorButton, Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import type { Branch } from "@/lib/branches";
import {
  auditHistoryText,
  auditSignal,
  BRIEF_SECTIONS,
  benchmarkLineLabel,
  briefFromRow,
  isAuditHistory,
  rateText,
  type BenchmarkLine,
  type BriefSections,
} from "@/lib/clients/brief";
import { lastCompleteYear, loadBenchmarkCheck, type BenchmarkCheck } from "@/lib/audit/benchmark-check";
import { loadRiskCheck, type RiskCheck } from "@/lib/audit/risk-check";
import { currentClientStatuses, statusLabel, statusTone, taxpayerTypeLabel } from "@/lib/clients/labels";
import { TAX_TYPES, type TaxType } from "@/lib/clients/obligations";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientTabs } from "../client-tabs";
import { AuditReadinessPanel, type ExplanationRow } from "./audit-readiness";
import { BenchmarkCheckPanel } from "./benchmark-check";
import { BriefDraftDecision } from "./draft-forms";
import { BriefForm, ClassificationForm, type IndustryOption } from "./forms";
import { loadMappingRules } from "../books/accounts/mapping-rules";
import { BriefCoaRules } from "./coa-rules";

export default function ClientBriefPage(props: PageProps<"/app/clients/[id]/brief">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <ClientBrief params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
const fmtStamp = (t: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(t));

interface BenchmarkSet {
  id: string;
  source: string;
  title: string;
  regions: string;
  as_of: string;
  verified: boolean;
}

/**
 * The Client Brief (docs/SECOND-MEMORY.md §8): what the app knows about the client on
 * top, the staff-written sections below. Internal: staff only, never the portal.
 */
async function ClientBrief({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/brief">, "params" | "searchParams">) {
  const { id } = await params;
  const q = await searchParams;
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();

  const { data: client } = await supabase.from("clients").select("id, name, code, taxpayer_type, tin, rdo_code, registered_address, branch_id, status, fiscal_year_end_month").eq("id", id).maybeSingle();
  if (!client) notFound();

  const [registration, obligations, team, branches, chosen, profile, industries, lines, sets, suggestions, brief, versions] = await Promise.all([
    supabase.from("client_registrations").select("registration_date, tax_types").eq("client_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("obligations").select("form, frequency").eq("client_id", id).is("end_date", null).order("form"),
    supabase.from("staff_assignments").select("user_id, role, staff_profiles(full_name)").eq("client_id", id),
    supabase.from("branches").select("id, code, name, address, active"),
    supabase.from("client_industries").select("industry_id").eq("client_id", id),
    supabase.from("client_internal_profiles").select("benchmark_line_id, audit_history, last_audited_year, updated_at").eq("client_id", id).maybeSingle(),
    supabase.from("industries").select("id, name, active").order("sort_order").order("name"),
    supabase.from("benchmark_lines").select("id, set_id, row_no, psic, industry, taxpayer_kind, gpr, it_rate, vat_rate, confidence").order("row_no"),
    supabase.from("benchmark_sets").select("id, source, title, regions, as_of, verified"),
    supabase.from("industry_benchmark_lines").select("industry_id, line_id"),
    supabase.from("client_briefs").select("*").eq("client_id", id).maybeSingle(),
    supabase.from("client_brief_versions").select("version, sections, saved_by, saved_at, drafted_by").eq("client_id", id).order("version", { ascending: false }).limit(20),
  ]);

  const teamRows = (team.data ?? []) as unknown as { user_id: string; role: string; staff_profiles: { full_name: string } | null }[];
  const canWork = isOwner || teamRows.some((a) => a.user_id === me.userId);
  const allIndustries = (industries.data ?? []) as IndustryOption[];
  const chosenIds = (chosen.data ?? []).map((r) => r.industry_id as string);
  const chosenIndustries = allIndustries.filter((i) => chosenIds.includes(i.id));
  const allLines = (lines.data ?? []) as (BenchmarkLine & { set_id: string })[];
  const line = allLines.find((l) => l.id === profile.data?.benchmark_line_id) ?? null;
  const set = line ? ((sets.data ?? []) as BenchmarkSet[]).find((s) => s.id === line.set_id) ?? null : null;
  const history = isAuditHistory(profile.data?.audit_history) ? profile.data.audit_history : "unknown";
  const lastYear = (profile.data?.last_audited_year as number | null) ?? null;
  const registeredOn = (registration.data?.registration_date as string | null) ?? null;
  const signal = auditSignal({ history, lastAuditedYear: lastYear, registeredOn, today: manilaToday() });
  const taxTypes = ((registration.data?.tax_types ?? []) as TaxType[]).map((t) => TAX_TYPES[t] ?? t);
  const branch = ((branches.data ?? []) as Branch[]).find((b) => b.id === client.branch_id);
  const sections = briefFromRow(brief.data as Partial<BriefSections> | null);
  const version = (brief.data?.version as number | undefined) ?? 0;
  const draftWaiting = brief.data?.draft_status === "awaiting_acceptance";
  const draft = draftWaiting ? briefDraft(brief.data?.draft) : null;
  const draftBy = draftWaiting ? ((brief.data?.draft_by as string | null) ?? null) : null;
  const { data: drafter } = draftBy ? await supabase.from("ai_employees").select("name").eq("user_id", draftBy).maybeSingle() : { data: null };

  // The benchmark check and the Audit Risk Check: the last complete taxable year by default, or the one asked for.
  const fye = (client.fiscal_year_end_month as number | null) ?? 12;
  const defaultYear = lastCompleteYear(manilaToday(), fye);
  const years = Array.from({ length: 6 }, (_, i) => defaultYear - i);
  const asked = Number(typeof q.year === "string" ? q.year : NaN);
  const checkYear = years.includes(asked) ? asked : defaultYear;
  const [checked, risked, { data: explanationData }, coaRules] = await Promise.all([
    loadBenchmarkCheck(supabase, id, checkYear).then((c) => ({ c, e: null }), (e: Error) => ({ c: null, e: e.message })),
    loadRiskCheck(supabase, id, checkYear).then((c) => ({ c, e: null }), (e: Error) => ({ c: null, e: e.message })),
    supabase.from("audit_risk_explanations").select("id, signal_key, explanation, documents, prepared_by, prepared_at, accepted_by, accepted_at").eq("client_id", id).eq("taxable_year", checkYear),
    loadMappingRules(supabase, id, true),
  ]);
  const coaRulesView = <BriefCoaRules clientId={id} rules={coaRules} />;
  const check: BenchmarkCheck | null = checked.c;
  const checkError: string | null = checked.e;
  const risk: RiskCheck | null = risked.c;
  const explanations = (explanationData ?? []) as ExplanationRow[];
  const canAccept = isOwner || teamRows.some((a) => a.user_id === me.userId && a.role === "reviewer");

  const versionRows = (versions.data ?? []) as { version: number; sections: Partial<BriefSections>; saved_by: string | null; saved_at: string; drafted_by: string | null }[];
  const savers = [...new Set([...versionRows.map((v) => v.saved_by), ...explanations.flatMap((e) => [e.prepared_by, e.accepted_by])].filter((v): v is string => Boolean(v)))];
  const { data: saverRows } = savers.length ? await supabase.from("staff_profiles").select("user_id, full_name").in("user_id", savers) : { data: [] };
  const nameOf = new Map(((saverRows ?? []) as { user_id: string; full_name: string }[]).map((s) => [s.user_id, s.full_name]));
  const latest = versionRows[0];

  return (
    <>
      <PageHeader
        title={client.name}
        description={<span className="tabular-nums">{client.code} · Client Brief: what every person and AI employee reads before working on this client. Internal; never shown in the portal.</span>}
        actions={
          <>
            {isOwner && currentClientStatuses.includes(client.status) && (
              <AnchorButton href={`/app/settings/client-wiki?client=${id}`} download variant="secondary" size="sm" title="This client's section of your Client Wiki, as an Obsidian vault. Contains client data: keep it on your own device.">
                Download Client Wiki
              </AnchorButton>
            )}
            <Badge tone={statusTone[client.status as keyof typeof statusTone]}>{statusLabel[client.status]}</Badge>
          </>
        }
      />
      <ClientTabs clientId={id} active="brief" work={canWork} />

      <h2 className="mb-3 text-title-3-semibold text-text-primary">From the app</h2>
      <div className="mb-8 grid gap-6 xl:grid-cols-2">
        <Card title="Profile">
          <dl className="grid grid-cols-[9rem_1fr] gap-x-4 gap-y-2 text-body-regular">
            <dt className="text-text-tertiary">Taxpayer</dt><dd className="min-w-0 text-text-primary">{taxpayerTypeLabel[client.taxpayer_type]}</dd>
            <dt className="text-text-tertiary">TIN</dt><dd className="min-w-0 tabular-nums text-text-primary"><bdi dir="ltr">{client.tin || "—"}</bdi></dd>
            <dt className="text-text-tertiary">RDO</dt><dd className="min-w-0 text-text-primary">{client.rdo_code || "—"}</dd>
            <dt className="text-text-tertiary">Address</dt><dd className="min-w-0 break-words text-text-primary">{client.registered_address || "—"}</dd>
            <dt className="text-text-tertiary">Registered</dt><dd className="min-w-0 text-text-primary">{registeredOn ? fmtDate(registeredOn) : "—"}</dd>
            <dt className="text-text-tertiary">Branch</dt><dd className="min-w-0 text-text-primary">{branch?.name ?? "—"}</dd>
            <dt className="text-text-tertiary">Industry</dt>
            <dd className="min-w-0 text-text-primary">
              {chosenIndustries.length ? (
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  {chosenIndustries.map((i) => (
                    <Link key={i.id} href={`/app/settings/industries/${i.id}/playbook`} className="text-button-ghost-foreground hover:underline" title={`${i.name} playbook`}>
                      {i.name} playbook
                    </Link>
                  ))}
                </span>
              ) : (
                <Badge tone="neutral">Not yet classified</Badge>
              )}
            </dd>
          </dl>
        </Card>

        <Card title="BIR benchmark" actions={line && set && !set.verified ? <Badge tone="waiting">Unverified benchmark</Badge> : undefined}>
          {line ? (
            <>
              <p className="mb-3 text-body-medium text-text-primary">{benchmarkLineLabel(line)}</p>
              <dl className="mb-3 grid grid-cols-3 gap-4">
                {([["GPR", line.gpr], ["Income tax ÷ sales", line.it_rate], ["VAT ÷ sales", line.vat_rate]] as const).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-caption-1-medium text-text-tertiary">{label}</dt>
                    <dd className="text-headline-medium tabular-nums text-text-primary">{rateText(value)}</dd>
                  </div>
                ))}
              </dl>
              {set && <p className="text-caption-1-regular text-text-secondary">{set.source}, {set.regions}, as of {fmtDate(set.as_of)}.{line.confidence === "low" ? " This row was hard to read on the scan." : ""}</p>}
              <p className="mt-2 text-caption-1-regular text-text-secondary">
                {set && !set.verified ? "Not yet checked against the scan by a second person. " : ""}A risk indicator, never a target: never adjust the client&apos;s figures to meet it. Metro Manila rates from 2012; the income tax rate is the least reliable.
              </p>
            </>
          ) : (
            <p className="text-body-regular text-text-secondary">No benchmark line chosen yet.</p>
          )}
        </Card>

        <Card title="Tax types and filings">
          <p className="mb-3 text-body-regular text-text-primary">{taxTypes.join(", ") || "No tax types recorded."}</p>
          {(obligations.data ?? []).length > 0 && (
            <p className="text-body-regular text-text-secondary">Files {(obligations.data ?? []).map((o) => o.form).join(", ")}.</p>
          )}
          <p className="mt-3 text-caption-1-regular text-text-tertiary">From the COR. <Link href={`/app/clients/${id}`} className="underline">Overview</Link> has the full registration.</p>
        </Card>

        <Card title="Team and audit history">
          <ul className="mb-4 divide-y divide-separator-border text-body-regular">
            {teamRows.length === 0 && <li className="py-2 text-text-secondary">Nobody is assigned yet.</li>}
            {teamRows.map((a) => (
              <li key={`${a.user_id}-${a.role}`} className="flex items-center justify-between gap-4 py-2">
                <span className="text-text-primary">{a.staff_profiles?.full_name}</span>
                <span className="text-text-secondary">{a.role === "preparer" ? "Preparer" : "Reviewer"}</span>
              </li>
            ))}
          </ul>
          <p className="text-body-medium text-text-primary">{auditHistoryText(history, lastYear)}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={signal.tone}>{signal.tone === "waiting" ? "Check" : signal.tone === "done" ? "OK" : "Unknown"}</Badge>
            <span className="text-body-regular text-text-secondary">{signal.text}</span>
          </div>
        </Card>

        <BenchmarkCheckPanel clientId={id} check={check} error={checkError} years={years} fiscalYearEndMonth={fye} />

        <AuditReadinessPanel
          clientId={id}
          check={risk}
          error={risked.e}
          fiscalYearEndMonth={fye}
          explanations={explanations}
          nameOf={nameOf}
          canWork={canWork}
          canAccept={canAccept}
        />

        {canWork && (
          <Card title="Industry, benchmark line and audit history" className="xl:col-span-2">
            <ClassificationForm
              clientId={id}
              industries={allIndustries}
              chosen={chosenIds}
              lines={allLines}
              suggestions={(suggestions.data ?? []) as { industry_id: string; line_id: string }[]}
              lineId={line?.id ?? null}
              history={history}
              year={lastYear}
            />
          </Card>
        )}
      </div>

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-title-3-semibold text-text-primary">Written by the team</h2>
        <p className="text-caption-1-regular text-text-secondary">
          {latest ? `Version ${latest.version}, saved by ${(latest.saved_by && nameOf.get(latest.saved_by)) || "someone"} on ${fmtStamp(latest.saved_at)}` : "Not written yet"}
        </p>
      </div>
      {draft && (
        <Card title="AI draft awaiting acceptance" className="mb-6" actions={<Badge tone="waiting">Draft</Badge>}>
          <p className="mb-1 text-body-regular text-text-secondary">
            Proposed by {(drafter as { name: string } | null)?.name ?? "an AI employee"}
            {brief.data?.draft_at ? ` on ${fmtStamp(brief.data.draft_at as string)}` : ""}. Only the sections it would change are shown; the others stay as they are.
          </p>
          {brief.data?.draft_note && <p className="mb-1 whitespace-pre-wrap text-body-regular text-text-primary">{brief.data.draft_note as string}</p>}
          {typeof brief.data?.draft_base_version === "number" && brief.data.draft_base_version < version && (
            <p className="mb-1 text-body-regular text-text-error-primary">
              The brief was saved again after this draft was written (version {brief.data.draft_base_version} then, {version} now). Accepting replaces the sections shown.
            </p>
          )}
          <div className="mt-4 flex flex-col gap-5">
            {BRIEF_SECTIONS.filter((s) => draft[s.key] !== undefined).map((s) => (
              <section key={s.key}>
                <h3 className="mb-2 text-body-medium text-text-primary">{s.title}{draft[s.key] === sections[s.key] ? <span className="text-text-tertiary"> · no change</span> : null}</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="min-w-0 rounded-xl border border-separator-border p-3">
                    <p className="mb-1 text-caption-1-semibold text-text-secondary">Now</p>
                    <p className="whitespace-pre-wrap break-words text-body-regular text-text-primary">{sections[s.key] || "—"}</p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-accent-300 bg-background-secondary-default p-3">
                    <p className="mb-1 text-caption-1-semibold text-text-secondary">Proposed</p>
                    <p className="whitespace-pre-wrap break-words text-body-regular text-text-primary">{draft[s.key] || "—"}</p>
                  </div>
                </div>
              </section>
            ))}
          </div>
          <div className="mt-5">
            {canWork ? (
              <BriefDraftDecision clientId={id} />
            ) : (
              <p className="text-body-regular text-text-secondary">The Owner or staff assigned to this client accept or reject it.</p>
            )}
          </div>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <Card>
          {canWork ? (
            <BriefForm clientId={id} version={version} sections={sections} coaRules={coaRulesView} />
          ) : (
            <BriefSectionsView sections={sections} coaRules={coaRulesView} />
          )}
        </Card>
        <Card title="Earlier versions">
          {versionRows.length === 0 ? (
            <p className="text-body-regular text-text-secondary">Each save is kept here.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-separator-border">
              {versionRows.map((v) => (
                <li key={v.version} className="py-2 first:pt-0 last:pb-0">
                  <details>
                    <summary className="cursor-pointer rounded-md text-body-regular text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                      Version {v.version} <span className="text-text-secondary">· {(v.saved_by && nameOf.get(v.saved_by)) || "someone"}, {fmtStamp(v.saved_at)}{v.drafted_by ? ", from an AI draft" : ""}</span>
                    </summary>
                    <div className="mt-2">
                      <BriefSectionsView sections={briefFromRow(v.sections)} compact />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

/** The sections an AI draft proposes (keys left out stay as they are). */
function briefDraft(v: unknown): Partial<BriefSections> | null {
  if (!v || typeof v !== "object") return null;
  const out: Partial<BriefSections> = {};
  for (const s of BRIEF_SECTIONS) {
    const t = (v as Record<string, unknown>)[s.key];
    if (typeof t === "string") out[s.key] = t;
  }
  return out;
}

function BriefSectionsView({ sections, compact = false, coaRules }: { sections: BriefSections; compact?: boolean; coaRules?: ReactNode }) {
  return (
    <div className={compact ? "flex flex-col gap-3" : "flex flex-col gap-5"}>
      {BRIEF_SECTIONS.map((s) => (
        <section key={s.key}>
          <h3 className={compact ? "text-caption-1-semibold text-text-secondary" : "text-body-medium text-text-primary"}>{s.title}</h3>
          <p className={compact ? "whitespace-pre-wrap break-words text-caption-1-regular text-text-primary" : "mt-1 whitespace-pre-wrap break-words text-body-regular text-text-secondary"}>
            {sections[s.key] || "—"}
          </p>
          {s.key === "coa_notes" && coaRules && <div className="mt-2">{coaRules}</div>}
        </section>
      ))}
    </div>
  );
}
