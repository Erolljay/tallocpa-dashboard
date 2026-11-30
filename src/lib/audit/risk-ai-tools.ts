/**
 * Connector tools on the Audit Risk Check and audit cases (docs/SECOND-MEMORY.md §12.2,
 * §12.3, §13.1; build step 10). Client data, so never Marketing; read only; they start
 * ungranted. The risk check's figures derive from the books, so it needs Summary or Full
 * books access to the client, like benchmark_check (public.audit_risk_figures and
 * public.benchmark_check_figures refuse anyone else).
 */
import { z } from "zod";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { CLIENT_DATA_EMPLOYEES, defineTool } from "@/lib/mcp/tool";
import { lastCompleteYear, lineLabel, taxableYear, type BenchmarkFigures } from "./benchmark-check";
import { AUTHORITY_LABEL, EVENT_LABEL, type AuthorityKind, type EventKind } from "./case-deadlines";
import { computeRiskCheck, countStatuses, riskInputFromFigures, STATUS_LABEL, valueText, type AuditRiskFigures } from "./risk-check";
import type { ThresholdRow } from "./thresholds";

const rate = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

export const auditRiskCheck = defineTool({
  name: "audit_risk_check",
  title: "Audit Risk Check",
  description:
    "One of your clients' Audit Risk Check for a taxable year: each BIR audit-risk signal (benchmark gap, sales and VAT drop, input VAT ÷ output VAT, income tax ÷ gross sales, assets up in a loss year, years never audited, 2307s above declared sales) computed by the app with its value, green / amber / red / no data against the firm's thresholds, the rule card, where the figures came from and why; and the explanations staff prepared. 'No data' means the app could not compute it: never estimate it. Needs Summary or Full books access. A risk signal, never a target: never suggest changing sales, costs or entries to avoid one; a gap means asking the client for the reason and the support.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    year: z.number().int().min(2001).max(2100).optional().describe("The taxable year (the year it ends in); defaults to the last year that is over"),
  }),
  employees: CLIENT_DATA_EMPLOYEES,
  effect: "read",
  async run({ db, today, noteClient }, { client, year }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows: c } = await db.query<{ fiscal_year_end_month: number }>(`select fiscal_year_end_month from public.clients where id = $1`, [found.id]);
    const fye = c[0]?.fiscal_year_end_month ?? 12;
    const y = year ?? lastCompleteYear(today, fye);
    const { rows: f } = await db.query<{ cur: BenchmarkFigures; prior: BenchmarkFigures; extra: AuditRiskFigures }>(
      `select public.benchmark_check_figures($1, $2) as cur, public.benchmark_check_figures($1, $2 - 1) as prior, public.audit_risk_figures($1, $2) as extra`,
      [found.id, y],
    );
    const { rows: thresholds } = await db.query<ThresholdRow>(
      `select key, label, direction, amber::float8 as amber, red::float8 as red, amber_inclusive, red_inclusive, unit, rule_key, notes from public.audit_risk_thresholds`,
    );
    const { rows: lines } = await db.query<{ row_no: number; psic: string | null; industry: string; gpr: string | null; it_rate: string | null; vat_rate: string | null; verified: boolean }>(
      `select l.row_no, l.psic, l.industry, l.gpr::text, l.it_rate::text, l.vat_rate::text, s.verified
       from public.client_internal_profiles p
       join public.benchmark_lines l on l.id = p.benchmark_line_id
       join public.benchmark_sets s on s.id = l.set_id
       where p.client_id = $1`,
      [found.id],
    );
    const l = lines[0];
    const benchmark = l ? { label: lineLabel(l), setVerified: l.verified, gpr: rate(l.gpr), itRate: rate(l.it_rate), vatRate: rate(l.vat_rate) } : null;
    const rows = computeRiskCheck(riskInputFromFigures(f[0].cur, f[0].prior, f[0].extra, benchmark, today), thresholds);
    const { rows: explanations } = await db.query<{ signal_key: string; explanation: string; documents: string; prepared_at: string; accepted: boolean }>(
      `select signal_key, explanation, documents, prepared_at::text, accepted_at is not null as accepted
       from public.audit_risk_explanations where client_id = $1 and taxable_year = $2`,
      [found.id, y],
    );
    const period = taxableYear(y, fye);
    return {
      client: { code: found.code, name: found.name },
      year: y,
      period: { start: period.start, end: period.end, label: period.label },
      counts: countStatuses(rows),
      signals: rows.map((r) => ({
        key: r.key,
        signal: r.label,
        status: STATUS_LABEL[r.status],
        value: valueText(r.value, r.unit),
        amber: r.amberText,
        red: r.redText,
        rule: r.ruleKey,
        reason: r.reason,
        source: r.source,
        explanation: explanations.find((e) => e.signal_key === r.key) ?? null,
      })),
      house_rule: "A risk signal, never a target. A gap means asking the client for the reason and the support, and recording it; never suggest changing figures to avoid a signal.",
    };
  },
});

export const auditCases = defineTool({
  name: "audit_cases",
  title: "Audit cases",
  description:
    "One of your clients' BIR audit cases: each authority (eLA, TVN, Mission Order) with its taxable year, taxes and periods covered and status, and each notice on it (records request, First Notice, Second and Final Notice, subpoena, NoD, PAN, FAN, FLD, FDDA) with the date received, the due date and how it was found (computed from an approved rule card, or entered from the notice), and whether it is answered. Read only: only staff record and answer notices.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    open_only: z.boolean().default(false).describe("Only open cases"),
  }),
  employees: CLIENT_DATA_EMPLOYEES,
  effect: "read",
  async run({ db, today, noteClient }, { client, open_only }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows: cases } = await db.query<{ id: string; taxable_year: number; authority_kind: AuthorityKind; authority_no: string; issued_on: string | null; received_on: string | null; taxes_covered: string[]; periods: string; status: string; notes: string }>(
      `select id, taxable_year, authority_kind, authority_no, issued_on::text, received_on::text, taxes_covered, periods, status, notes
       from public.audit_cases where client_id = $1 and ($2::boolean is false or status = 'open')
       order by taxable_year desc, received_on desc nulls last`,
      [found.id, open_only],
    );
    const { rows: events } = await db.query<{ case_id: string; kind: EventKind; received_on: string | null; due_on: string | null; due_basis: string; due_rule_key: string | null; manual_due: boolean; done_on: string | null; notes: string }>(
      `select case_id, kind, received_on::text, due_on::text, due_basis, due_rule_key, manual_due, done_on::text, notes
       from public.audit_case_events where client_id = $1 order by received_on nulls last, created_at`,
      [found.id],
    );
    return {
      client: { code: found.code, name: found.name },
      today,
      cases: cases.map((a) => ({
        taxable_year: a.taxable_year,
        authority: AUTHORITY_LABEL[a.authority_kind] ?? a.authority_kind,
        authority_no: a.authority_no,
        issued_on: a.issued_on,
        received_on: a.received_on,
        taxes_covered: a.taxes_covered,
        periods: a.periods,
        status: a.status,
        notes: a.notes,
        notices: events
          .filter((e) => e.case_id === a.id)
          .map((e) => ({
            kind: EVENT_LABEL[e.kind] ?? e.kind,
            received_on: e.received_on,
            due_on: e.due_on,
            due: e.manual_due ? "from the notice (entered by staff)" : `computed from ${e.due_rule_key}`,
            due_basis: e.due_basis,
            answered_on: e.done_on,
            overdue: Boolean(e.due_on && !e.done_on && e.due_on < today && a.status === "open"),
            notes: e.notes,
          })),
      })),
    };
  },
});
