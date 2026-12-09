import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { gapText, lastCompleteYear, lineLabel, loadBenchmarkCheck, METRICS, percentText, taxableYear } from "@/lib/audit/benchmark-check";
import { AUTHORITY_LABEL, auditDeadlineLabel, EVENT_LABEL, type AuthorityKind, type EventKind } from "@/lib/audit/case-deadlines";
import { loadRiskCheck, valueText } from "@/lib/audit/risk-check";
import { auditHistoryText, auditSignal, briefFromRow, isAuditHistory, type BriefSections } from "@/lib/clients/brief";
import { currentClientStatuses, months, statusLabel, taxpayerTypeLabel } from "@/lib/clients/labels";
import { TAX_TYPES, type TaxType } from "@/lib/clients/obligations";
import { accountText, matchText, type CoaMatchKind } from "@/lib/ledger/coa-rules";
import { notesTimeline, type NoteRow } from "@/lib/leads/notes";
import { BECOMES_LABEL, CONSENT_LABEL, SOURCE_LABEL, type ActionItem, type Becomes, type Consent, type MeetingSource } from "@/lib/meetings/minutes";
import { NOTE_KIND_LABEL } from "@/lib/notes/notes";
import { caseTitle } from "@/lib/registration/runner";
import { AD_HOC_JOBS, AGENCIES, CASE_KINDS, CERTIFICATES, UPDATE_CHANGES, type Agency, type CaseKind, type StepStatus } from "@/lib/registration/steps";
import type { ClientWikiIndexEntry, ClientWikiInput, WikiBooksMonth, WikiBooksTotals, WikiFiling, WikiMeeting, WikiRegistrationCase, WikiRiskRow } from "./client-wiki";

/**
 * Everything one client's section of the Client Wiki is built from (docs/SECOND-MEMORY.md
 * §5, build step 11). Reads with the caller's own session, so row-level security applies
 * (never the service key): the Owner sees every client, staff only the clients assigned
 * to them. Reuses the app's own loaders for the benchmark check and the Audit Risk Check.
 */

/** How many calendar years of books months the wiki carries (this year and last). */
export const BOOKS_YEARS = 2;

const STANDING_LABEL: Record<string, string> = { arap_update: "Monthly AR/AP update", bank_statement: "Monthly bank statements" };
const BOOK_STATUS: Record<string, string> = { open: "Open", locked: "Locked", lock_requested: "Lock requested", unlock_requested: "Unlock requested" };
const BIR_MAIL_KIND: Record<string, string> = {
  filing_confirmation: "Filing confirmation",
  esubmission_reply: "eSubmission reply",
  payment_confirmation: "Payment confirmation",
  notice: "Notice",
  other: "Other",
};
const NOTICE: Record<string, string> = { loa: "LOA", pan: "PAN", fan: "FAN", fld: "FLD", subpoena: "subpoena", informal_conference: "informal conference", tvn: "TVN", other_notice: "other" };
const PAYMENT_MODE: Record<string, string> = { firm_remits: "The firm remits", client_pays_direct: "The client pays directly" };
const BOOK_TYPE: Record<string, string> = { manual: "Manual books", loose_leaf: "Loose-leaf books" };
const ROLE: Record<string, string> = { preparer: "Preparer", reviewer: "Reviewer" };

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v));
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`Reading ${what}: ${r.error.message}`);
  return r.data as T;
}

/** The clients the caller can see that are being worked for (onboarding or active), for the whole vault. */
export async function loadClientWikiClients(supabase: SupabaseClient): Promise<(ClientWikiIndexEntry & { id: string })[]> {
  const rows = must(await supabase.from("clients").select("id, name, code, status").in("status", currentClientStatuses).order("name").order("code"), "the clients") as {
    id: string;
    name: string;
    code: string;
    status: string;
  }[];
  return rows.map((c) => ({ id: c.id, name: c.name, code: c.code, status: statusLabel[c.status] ?? c.status }));
}

/** Month totals from one month's trial balance (closing balances debit positive). */
export function booksTotals(rows: { type: string; debit: unknown; credit: unknown; closing: unknown }[]): WikiBooksTotals {
  let debits = 0, credits = 0, revenue = 0, costs = 0, assets = 0, liabilities = 0, equity = 0;
  for (const r of rows) {
    const d = num(r.debit), c = num(r.credit), close = num(r.closing);
    debits += d;
    credits += c;
    if (r.type === "revenue" || r.type === "other_income") revenue += c - d;
    else if (r.type === "cost" || r.type === "expense" || r.type === "income_tax") costs += d - c;
    else if (r.type === "asset") assets += close;
    else if (r.type === "liability") liabilities -= close;
    else if (r.type === "equity") equity -= close;
  }
  const r2 = (n: number) => Math.round(n * 100) / 100 + 0;
  return { debits: r2(debits), credits: r2(credits), revenue: r2(revenue), costsAndExpenses: r2(costs), netIncome: r2(revenue - costs), assets: r2(assets), liabilities: r2(liabilities), equity: r2(equity) };
}

interface RegistrationCaseRow {
  id: string;
  kind: CaseKind;
  details: { changes?: string[]; branch_name?: string; certificate?: string; purpose?: string; job?: string; description?: string } | null;
  period_year: number | null;
  effective_date: string | null;
  lgu: string | null;
  target_date: string | null;
  status: WikiRegistrationCase["status"];
  notes: string | null;
  opened_by: string | null;
  opened_at: string;
  closed_by: string | null;
  closed_at: string | null;
  cancel_reason: string | null;
}

interface RegistrationStepRow {
  id: string;
  case_id: string;
  code: string;
  agency: Agency;
  label: string;
  reference_label: string;
  sort_order: number;
  status: StepStatus;
  reference_no: string | null;
  done_on: string | null;
  government_fee: unknown;
  notes: string | null;
  status_changed_at: string;
}

/** What the case page's header adds to the kind (src/app/(platform)/app/registrations/[id]/page.tsx). */
function caseDetails(k: RegistrationCaseRow): string[] {
  const d = k.details ?? {};
  const out: string[] = [];
  if (k.kind === "closure" && k.effective_date) out.push(`Business closed on ${k.effective_date}`);
  if (k.kind === "bir_update" && k.effective_date) out.push(`Effective ${k.effective_date}`);
  if (k.kind === "bir_update" && d.changes?.length) out.push(`Changes: ${d.changes.map((c) => UPDATE_CHANGES[c as keyof typeof UPDATE_CHANGES] ?? c).join("; ")}`);
  if (k.kind === "certificate") out.push(`${CERTIFICATES[d.certificate as keyof typeof CERTIFICATES] ?? d.certificate ?? "Certificate"}${d.purpose ? ` (${d.purpose})` : ""}`);
  if (k.kind === "ad_hoc") out.push(`${AD_HOC_JOBS[d.job as keyof typeof AD_HOC_JOBS] ?? d.job ?? "Ad hoc job"}${d.description ? ` (${d.description})` : ""}`);
  if (k.lgu) out.push(`City / municipality: ${k.lgu}`);
  return out;
}

const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/**
 * What the loader reads besides the client's records. The Owner's download takes the
 * defaults; the connector (ai-load.ts) reads as the AI employee and passes its own:
 *
 *   - books: "totals" reads each month's status and trial balance totals; "months" only
 *     which months are in the books (cheaper, for searching many clients); "withheld"
 *     reads nothing of the books, and the builder leaves out the Books pages and the
 *     benchmark check (an AI employee at books access None, AI-WORKFORCE §6);
 *   - checks: whether to run the benchmark check and the Audit Risk Check;
 *   - functions: the database functions for the books month status and the trial
 *     balance (the AI employee's own, which check its books access).
 */
export interface ClientWikiLoadOptions {
  books: "totals" | "months" | "withheld";
  checks: boolean;
  functions: { monthStatus: string; trialBalance: string };
}

export const STAFF_LOAD: ClientWikiLoadOptions = { books: "totals", checks: true, functions: { monthStatus: "books_month_status", trialBalance: "trial_balance" } };

/** One client's ClientWikiInput. Throws when the caller cannot see the client. */
export async function loadClientWiki(supabase: SupabaseClient, clientId: string, today: string, options: ClientWikiLoadOptions = STAFF_LOAD): Promise<ClientWikiInput> {
  const withheld = options.books === "withheld";
  const checks = options.checks && !withheld;
  const client = must(
    await supabase
      .from("clients")
      .select("id, name, code, taxpayer_type, tin, rdo_code, registered_address, branch_id, status, fiscal_year_end_month, filing_channel, efps_group, book_type, payment_mode, submission_cutoff_day")
      .eq("id", clientId)
      .maybeSingle(),
    "the client",
  ) as Record<string, unknown> | null;
  if (!client) throw new Error("Client not found, or not one of yours.");
  const id = clientId;
  const fye = num(client.fiscal_year_end_month) || 12;
  const year = Number(today.slice(0, 4));
  const checkYear = lastCompleteYear(today, fye);

  const [
    registration, branch, contacts, team, staff, engagements, chosen, profile, brief, latestVersion, rules, obligations, filings, files, paymentMail, birMail,
    requests, meetings, timeline, cases, events, scripts, explanations, registrationCases, registrationFiles, secDeadlines, ...monthStatus
  ] = await Promise.all([
    supabase.from("client_registrations").select("registration_date, tax_types").eq("client_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    client.branch_id ? supabase.from("branches").select("name").eq("id", client.branch_id as string).maybeSingle() : Promise.resolve({ data: null, error: null }),
    supabase.from("client_users").select("full_name, position, is_primary").eq("client_id", id).order("is_primary", { ascending: false }).order("full_name"),
    supabase.from("staff_assignments").select("user_id, role").eq("client_id", id),
    supabase.from("staff_profiles").select("user_id, full_name"),
    supabase.from("engagements").select("id, service_line, monthly_retainer, start_date, end_date, status, notes, service_lines(name), engagement_services(description, monthly_fee, annual_fee)").eq("client_id", id).order("start_date"),
    supabase.from("client_industries").select("industries(name)").eq("client_id", id),
    supabase.from("client_internal_profiles").select("benchmark_line_id, audit_history, last_audited_year").eq("client_id", id).maybeSingle(),
    supabase.from("client_briefs").select("wants, business, working_with_us, coa_notes, tax_notes, watch_outs, decisions, version, updated_at, updated_by").eq("client_id", id).maybeSingle(),
    supabase.from("client_brief_versions").select("version, saved_by, saved_at").eq("client_id", id).order("version", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("coa_mapping_rules").select("id, match_kind, match_value, note, priority, ledger_accounts(code, name)").eq("client_id", id).eq("status", "active").order("priority").order("proposed_at"),
    supabase.from("obligations").select("form, frequency, start_date, end_date").eq("client_id", id).order("form").order("start_date"),
    supabase
      .from("filing_instances")
      .select("id, form, period_label, period_start, period_end, due_date, statutory_due_date, status, amendment_no, tax_due, filed_on, filing_reference, paid_on, payment_reference, catch_up")
      .eq("client_id", id)
      .order("period_end")
      .order("form"),
    supabase.from("filing_files").select("filing_instance_id, kind, file_name").eq("client_id", id).is("replaced_at", null),
    supabase.from("payment_mail").select("filing_instance_id, paid_on, payment_reference, bir_reference").eq("client_id", id).eq("status", "attached"),
    supabase.from("bir_mail").select("received_at, subject, kind, notice_type, filing_instance_id").eq("client_id", id).eq("status", "matched").order("received_at"),
    supabase.from("client_requests").select("id, subject, direction, status, due_date, created_at, closed_at, standing_kind, period").eq("client_id", id).order("created_at"),
    // Accepted minutes only; the builder checks the court flag again (Q87).
    supabase
      .from("meetings")
      .select("id, held_on, title, attendees, source, purpose, client_asked, decisions, new_information, documents_noted, action_items, recording_consent, status, court_flag, cleared_at, accepted_at")
      .eq("client_id", id)
      .eq("status", "accepted")
      .order("held_on"),
    supabase.from("client_notes_timeline").select("source, source_id, at, author, body, details").eq("client_id", id),
    supabase.from("audit_cases").select("id, taxable_year, authority_kind, authority_no, issued_on, received_on, taxes_covered, periods, status, notes").eq("client_id", id).order("taxable_year"),
    supabase.from("audit_case_events").select("case_id, kind, received_on, due_on, due_basis, done_on, notes").eq("client_id", id),
    supabase.from("call_scripts").select("status, prepared_at, body_md").eq("client_id", id).eq("kind", "kickoff").order("prepared_at", { ascending: false }).limit(1),
    supabase.from("audit_risk_explanations").select("signal_key, explanation, documents, prepared_at, accepted_at").eq("client_id", id).eq("taxable_year", checkYear),
    // Registration cases, and the names of the proof files on their steps (never the files).
    // An AI employee reads no step files (no policy: a row would open the stored file).
    supabase
      .from("registration_cases")
      .select("id, kind, details, period_year, effective_date, lgu, target_date, status, notes, opened_by, opened_at, closed_by, closed_at, cancel_reason")
      .eq("client_id", id)
      .order("opened_at"),
    supabase.from("registration_step_files").select("step_id, file_name").eq("client_id", id).order("created_at").order("file_name"),
    // SEC GIS and AFS due dates (Q100), computed by the app and stored; filed from the year's SEC filings case.
    supabase.from("sec_deadlines").select("year, kind, label, due_on, basis, flag, filed, filed_on, filed_reference").eq("client_id", id).order("due_on"),
    ...(withheld ? [] : Array.from({ length: BOOKS_YEARS }, (_, i) => supabase.rpc(options.functions.monthStatus, { p_client: id, p_year: year - BOOKS_YEARS + 1 + i }))),
  ]);

  const nameOf = new Map(((staff.data ?? []) as { user_id: string; full_name: string }[]).map((s) => [s.user_id, s.full_name]));

  // The steps of the client's registration cases (the steps carry no client of their own).
  const caseRows = (must(registrationCases, "registration cases") ?? []) as RegistrationCaseRow[];
  const stepRows = caseRows.length
    ? ((must(
        await supabase
          .from("registration_steps")
          .select("id, case_id, code, agency, label, reference_label, sort_order, status, reference_no, done_on, government_fee, notes, status_changed_at")
          .in("case_id", caseRows.map((k) => k.id))
          .order("sort_order"),
        "registration steps",
      ) ?? []) as RegistrationStepRow[])
    : [];
  const filesOfStep = new Map<string, string[]>();
  for (const f of (must(registrationFiles, "registration files") ?? []) as { step_id: string; file_name: string }[]) filesOfStep.set(f.step_id, [...(filesOfStep.get(f.step_id) ?? []), f.file_name]);
  const reg = registration.data as { registration_date: string | null; tax_types: TaxType[] | null } | null;
  const history = isAuditHistory(profile.data?.audit_history) ? profile.data.audit_history : "unknown";
  const lastYear = (profile.data?.last_audited_year as number | null) ?? null;

  // The benchmark line and the two checks (the app's own loaders; a client without books or returns gives a reason).
  const lineId = (profile.data?.benchmark_line_id as string | null) ?? null;
  const [lineRow, checked, risked] = await Promise.all([
    lineId ? supabase.from("benchmark_lines").select("row_no, psic, industry, gpr, it_rate, vat_rate, benchmark_sets(source, regions, as_of, verified)").eq("id", lineId).maybeSingle() : Promise.resolve({ data: null }),
    checks ? loadBenchmarkCheck(supabase, id, checkYear).then((c) => ({ c, e: null }), (e: Error) => ({ c: null, e: e.message })) : { c: null, e: null },
    checks ? loadRiskCheck(supabase, id, checkYear, today).then((c) => ({ c, e: null }), (e: Error) => ({ c: null, e: e.message })) : { c: null, e: null },
  ]);
  const line = lineRow.data as { row_no: number; psic: string | null; industry: string; gpr: unknown; it_rate: unknown; vat_rate: unknown; benchmark_sets: unknown } | null;
  const lineSet = line ? ([line.benchmark_sets].flat()[0] as { source: string; regions: string; as_of: string; verified: boolean } | undefined) : undefined;
  const yearLabel = taxableYear(checkYear, fye).label;

  // Books: the months of the last two calendar years the client keeps books with us (up to this month), and months a note is on.
  const statusRows = monthStatus.flatMap((r) => ((r.data ?? []) as { month: string; status: string; locked_at: string | null; in_books: boolean }[]));
  const thisMonth = today.slice(0, 7);
  const noteMonths = ((timeline.data ?? []) as NoteRow[]).flatMap((r) => {
    const a = (r.details as { anchor?: { type?: string; id?: string } } | null)?.anchor;
    return r.source === "note" && a?.type === "books_month" && typeof a.id === "string" ? [a.id] : [];
  });
  const inBooks = statusRows.filter((r) => r.in_books && r.month.slice(0, 7) <= thisMonth).map((r) => r.month.slice(0, 7));
  const bookMonths = withheld ? [] : [...new Set([...inBooks, ...noteMonths])].sort();
  const tbs = await Promise.all(
    bookMonths.map((ym) =>
      inBooks.includes(ym) && options.books === "totals"
        ? supabase.rpc(options.functions.trialBalance, { p_client: id, p_from: `${ym}-01`, p_to: monthEnd(ym) }).then((r) => {
            if (r.error) throw new Error(`Reading the trial balance for ${ym}: ${r.error.message}`);
            return booksTotals((r.data ?? []) as { type: string; debit: unknown; credit: unknown; closing: unknown }[]);
          })
        : Promise.resolve(null),
    ),
  );
  const books: WikiBooksMonth[] = bookMonths.map((ym, i) => {
    const s = statusRows.find((r) => r.month.slice(0, 7) === ym);
    return { month: ym, status: s ? (BOOK_STATUS[s.status] ?? s.status) : "Not loaded", lockedOn: s?.status === "locked" || s?.status === "unlock_requested" ? (s.locked_at ?? null) : null, totals: tbs[i] };
  });

  // Files and mail per return.
  const filesOf = new Map<string, { kind: string; name: string }[]>();
  for (const f of (files.data ?? []) as { filing_instance_id: string; kind: string; file_name: string }[]) filesOf.set(f.filing_instance_id, [...(filesOf.get(f.filing_instance_id) ?? []), { kind: f.kind, name: f.file_name }]);
  const payOf = new Map<string, WikiFiling["paymentMail"]>();
  for (const m of (paymentMail.data ?? []) as { filing_instance_id: string | null; paid_on: string | null; payment_reference: string | null; bir_reference: string | null }[]) {
    if (m.filing_instance_id) payOf.set(m.filing_instance_id, [...(payOf.get(m.filing_instance_id) ?? []), { paidOn: m.paid_on, paymentReference: m.payment_reference, birReference: m.bir_reference }]);
  }

  const entries = notesTimeline((must(timeline, "the notes") ?? []) as NoteRow[]);
  const explanationOf = new Map(((explanations.data ?? []) as { signal_key: string; explanation: string; documents: string; prepared_at: string | null; accepted_at: string | null }[]).map((e) => [e.signal_key, e]));
  const brow = brief.data as (Partial<BriefSections> & { version: number; updated_at: string; updated_by: string | null }) | null;
  const latest = latestVersion.data as { version: number; saved_by: string | null; saved_at: string } | null;
  const channel = client.filing_channel === "efps" ? `eFPS (group ${client.efps_group})` : "eBIRForms";
  const eventsOf = (caseId: string) => ((events.data ?? []) as { case_id: string; kind: EventKind; received_on: string | null; due_on: string | null; due_basis: string; done_on: string | null; notes: string }[]).filter((e) => e.case_id === caseId);

  return {
    generatedOn: today,
    ...(withheld ? { booksWithheld: true } : {}),
    client: {
      id,
      code: client.code as string,
      name: client.name as string,
      status: statusLabel[client.status as string] ?? (client.status as string),
      taxpayerType: taxpayerTypeLabel[client.taxpayer_type as string] ?? (client.taxpayer_type as string),
      tin: (client.tin as string | null) ?? null,
      rdoCode: (client.rdo_code as string | null) ?? null,
      address: (client.registered_address as string | null) ?? null,
      registeredOn: reg?.registration_date ?? null,
      taxTypes: (reg?.tax_types ?? []).map((t) => TAX_TYPES[t] ?? t),
      fiscalYearEnd: months[fye - 1],
      filingChannel: channel,
      bookType: BOOK_TYPE[client.book_type as string] ?? (client.book_type as string),
      paymentMode: PAYMENT_MODE[client.payment_mode as string] ?? (client.payment_mode as string),
      submissionCutoffDay: num(client.submission_cutoff_day),
      branch: ((branch.data as { name: string } | null)?.name as string | undefined) ?? null,
    },
    contacts: ((contacts.data ?? []) as { full_name: string; position: string | null; is_primary: boolean }[]).map((c) => ({ name: c.full_name, position: c.position, primary: c.is_primary })),
    team: ((team.data ?? []) as { user_id: string; role: string }[])
      .map((t) => ({ name: nameOf.get(t.user_id) ?? "Someone", role: ROLE[t.role] ?? t.role }))
      .sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)),
    engagements: ((must(engagements, "engagements") ?? []) as unknown as {
      service_line: string; monthly_retainer: unknown; start_date: string; end_date: string | null; status: string; notes: string | null;
      service_lines: { name: string } | { name: string }[] | null; engagement_services: { description: string; monthly_fee: unknown; annual_fee: unknown }[] | null;
    }[]).map((e) => ({
      service: [e.service_lines].flat()[0]?.name ?? e.service_line,
      status: e.status === "active" ? "active" : "ended",
      startDate: e.start_date,
      endDate: e.end_date,
      monthlyRetainer: num(e.monthly_retainer),
      notes: e.notes,
      services: (e.engagement_services ?? []).map((s) => ({ description: s.description, monthlyFee: num(s.monthly_fee), annualFee: num(s.annual_fee) })).sort((a, b) => a.description.localeCompare(b.description)),
    })),
    industries: ((chosen.data ?? []) as unknown as { industries: { name: string } | { name: string }[] | null }[]).flatMap((r) => [r.industries].flat().filter((x): x is { name: string } => Boolean(x)).map((x) => x.name)).sort(),
    benchmarkLine: line
      ? {
          label: lineLabel(line),
          gpr: numOrNull(line.gpr),
          itRate: numOrNull(line.it_rate),
          vatRate: numOrNull(line.vat_rate),
          source: lineSet ? `${lineSet.source}, ${lineSet.regions}, as of ${lineSet.as_of}` : null,
          verified: Boolean(lineSet?.verified),
        }
      : null,
    audit: { history: auditHistoryText(history, lastYear), signal: auditSignal({ history, lastAuditedYear: lastYear, registeredOn: reg?.registration_date ?? null, today }).text },
    brief: {
      sections: briefFromRow(brow),
      version: brow?.version ?? 0,
      savedAt: latest?.saved_at ?? (brow?.version ? brow.updated_at : null),
      savedBy: (latest?.saved_by && nameOf.get(latest.saved_by)) || (brow?.updated_by ? (nameOf.get(brow.updated_by) ?? null) : null),
    },
    coaRules: ((rules.data ?? []) as unknown as { match_kind: CoaMatchKind; match_value: string; note: string; priority: number; ledger_accounts: { code: string; name: string } | { code: string; name: string }[] | null }[]).map((r) => ({
      match: matchText(r),
      account: accountText([r.ledger_accounts].flat()[0] as never),
      note: r.note,
      priority: r.priority,
    })),
    benchmarkCheck: checked.c
      ? {
          yearLabel,
          metrics: METRICS.map((m) => {
            const x = checked.c!.metrics[m.key];
            return { label: m.label, actual: percentText(x.actual), benchmark: percentText(x.benchmark), gap: gapText(x.gap), rmoClass: x.rmoClassText, source: x.source, reason: x.reason };
          }),
        }
      : null,
    benchmarkCheckError: checked.e,
    riskCheck: risked.c
      ? {
          yearLabel,
          rows: risked.c.rows.map((r): WikiRiskRow => {
            const e = explanationOf.get(r.key);
            return {
              key: r.key,
              label: r.label,
              status: r.status,
              value: valueText(r.value, r.unit),
              reason: r.reason,
              source: r.source,
              amberText: r.amberText,
              redText: r.redText,
              explanation: e ? { text: e.explanation, documents: e.documents, accepted: e.accepted_at !== null, preparedOn: e.prepared_at, acceptedOn: e.accepted_at } : null,
            };
          }),
        }
      : null,
    riskCheckError: risked.e,
    obligations: ((must(obligations, "obligations") ?? []) as { form: string; frequency: string; start_date: string; end_date: string | null }[]).map((o) => ({ form: o.form, frequency: o.frequency, startDate: o.start_date, endDate: o.end_date })),
    filings: ((must(filings, "returns") ?? []) as Record<string, unknown>[]).map(
      (f): WikiFiling => ({
        id: f.id as string,
        form: f.form as string,
        periodLabel: f.period_label as string,
        periodStart: f.period_start as string,
        periodEnd: f.period_end as string,
        dueDate: f.due_date as string,
        statutoryDueDate: f.statutory_due_date as string,
        status: f.status as string,
        amendmentNo: num(f.amendment_no),
        taxDue: numOrNull(f.tax_due),
        filedOn: (f.filed_on as string | null) ?? null,
        filingReference: (f.filing_reference as string | null) ?? null,
        paidOn: (f.paid_on as string | null) ?? null,
        paymentReference: (f.payment_reference as string | null) ?? null,
        catchUp: f.catch_up === true,
        files: filesOf.get(f.id as string) ?? [],
        paymentMail: payOf.get(f.id as string) ?? [],
      }),
    ),
    birMail: ((birMail.data ?? []) as { received_at: string; subject: string; kind: string; notice_type: string | null; filing_instance_id: string | null }[]).map((m) => ({
      receivedAt: m.received_at,
      subject: m.subject,
      kind: m.kind === "notice" && m.notice_type ? `Notice (${NOTICE[m.notice_type] ?? m.notice_type})` : (BIR_MAIL_KIND[m.kind] ?? m.kind),
      filingId: m.filing_instance_id,
    })),
    books,
    requests: ((must(requests, "client requests") ?? []) as { id: string; subject: string; direction: "to_client" | "from_client"; status: "open" | "answered" | "closed"; due_date: string | null; created_at: string; closed_at: string | null; standing_kind: string | null; period: string | null }[]).map((r) => ({
      id: r.id,
      subject: r.subject,
      direction: r.direction,
      status: r.status,
      dueDate: r.due_date,
      createdAt: r.created_at,
      closedAt: r.closed_at,
      standing: r.standing_kind ? `${STANDING_LABEL[r.standing_kind] ?? r.standing_kind}${r.period ? ` for ${r.period.slice(0, 7)}` : ""}` : null,
    })),
    meetings: ((must(meetings, "meetings") ?? []) as Record<string, unknown>[]).map(
      (m): WikiMeeting => ({
        id: m.id as string,
        heldOn: m.held_on as string,
        title: m.title as string,
        attendees: (m.attendees as string) ?? "",
        source: SOURCE_LABEL[m.source as MeetingSource] ?? (m.source as string),
        purpose: (m.purpose as string) ?? "",
        clientAsked: (m.client_asked as string) ?? "",
        decisions: (m.decisions as string) ?? "",
        newInformation: (m.new_information as string) ?? "",
        documentsNoted: (m.documents_noted as string) ?? "",
        actionItems: ((m.action_items ?? []) as ActionItem[]).map((a) => ({ who: a.who ?? "", what: a.what ?? "", ...(a.due_on ? { dueOn: a.due_on } : {}), becomes: BECOMES_LABEL[a.becomes as Becomes] ?? String(a.becomes ?? "") })),
        recordingConsent: CONSENT_LABEL[m.recording_consent as Consent] ?? (m.recording_consent as string),
        status: m.status as WikiMeeting["status"],
        courtFlag: m.court_flag === true,
        cleared: m.cleared_at != null,
        acceptedAt: (m.accepted_at as string | null) ?? null,
      }),
    ),
    notes: entries
      .filter((e) => e.source === "note" && e.note && e.body)
      .map((e) => ({
        id: e.note!.id,
        at: e.at,
        author: e.author ? (nameOf.get(e.author) ?? null) : null,
        kind: NOTE_KIND_LABEL[e.note!.kind],
        pinned: e.note!.pinned,
        body: e.body!,
        anchor: e.note!.anchor,
      })),
    // Meetings are taken from the meetings themselves (above), never from the timeline.
    firstContact: entries
      .filter((e) => e.source === "inquiry" || e.source === "discovery_call" || e.source === "onboarding")
      .map((e) => ({ at: e.at, label: e.label, author: e.author ? (nameOf.get(e.author) ?? null) : null, body: e.body, answers: e.answers })),
    auditCases: ((must(cases, "audit cases") ?? []) as { id: string; taxable_year: number; authority_kind: AuthorityKind; authority_no: string; issued_on: string | null; received_on: string | null; taxes_covered: string[]; periods: string; status: "open" | "closed"; notes: string }[]).map((c) => ({
      id: c.id,
      year: c.taxable_year,
      authority: AUTHORITY_LABEL[c.authority_kind] ?? c.authority_kind,
      authorityNo: c.authority_no,
      issuedOn: c.issued_on,
      receivedOn: c.received_on,
      taxesCovered: c.taxes_covered ?? [],
      periods: c.periods,
      status: c.status,
      notes: c.notes,
      events: eventsOf(c.id).map((e) => ({ kind: EVENT_LABEL[e.kind] ?? e.kind, due: auditDeadlineLabel(e.kind, c.authority_kind), receivedOn: e.received_on, dueOn: e.due_on, dueBasis: e.due_basis, doneOn: e.done_on, notes: e.notes })),
    })),
    kickoffScripts: ((scripts.data ?? []) as { status: string; prepared_at: string; body_md: string }[]).map((s) => ({ status: s.status === "ready" ? "Ready" : "Draft", preparedAt: s.prepared_at, bodyMd: s.body_md })),
    // None when the reader may not see them (row-level security) or the client files no SEC reports.
    secDeadlines: ((secDeadlines.data ?? []) as { year: number; kind: "gis" | "afs"; label: string; due_on: string; basis: string | null; flag: string | null; filed: boolean; filed_on: string | null; filed_reference: string | null }[]).map((d) => ({
      year: d.year,
      kind: d.kind,
      label: d.label,
      dueOn: d.due_on,
      basis: d.basis,
      flag: d.flag,
      filed: d.filed,
      filedOn: d.filed_on,
      filedReference: d.filed_reference,
    })),
    registrations: caseRows.map((k) => ({
      id: k.id,
      kind: CASE_KINDS[k.kind] ?? k.kind,
      title: CASE_KINDS[k.kind] ? caseTitle(k.kind, k.period_year, k.details ?? {}) : k.kind,
      details: caseDetails(k),
      status: k.status,
      openedAt: k.opened_at,
      openedBy: k.opened_by ? (nameOf.get(k.opened_by) ?? null) : null,
      closedAt: k.closed_at,
      closedBy: k.closed_by ? (nameOf.get(k.closed_by) ?? null) : null,
      targetDate: k.target_date,
      notes: k.notes,
      cancelReason: k.cancel_reason,
      steps: stepRows
        .filter((s) => s.case_id === k.id)
        .map((s) => ({
          id: s.id,
          code: s.code,
          agency: AGENCIES[s.agency] ?? s.agency,
          label: s.label,
          referenceLabel: s.reference_label,
          sortOrder: s.sort_order,
          status: s.status,
          referenceNo: s.reference_no,
          doneOn: s.done_on,
          governmentFee: numOrNull(s.government_fee),
          notes: s.notes,
          statusChangedAt: s.status_changed_at,
          files: filesOfStep.get(s.id) ?? [],
        })),
    })),
  };
}
