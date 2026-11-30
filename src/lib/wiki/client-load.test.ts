/**
 * loadClientWiki against a recording stand-in for the caller's Supabase session: every
 * client table is read for this client only, the rows become the builder's input, and
 * the result builds a vault whose links resolve.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit/benchmark-check", async (orig) => ({ ...(await orig<object>()), loadBenchmarkCheck: vi.fn(async () => { throw new Error("No books for the year."); }) }));
vi.mock("@/lib/audit/risk-check", async (orig) => ({ ...(await orig<object>()), loadRiskCheck: vi.fn(async () => ({ year: 2025, counts: {}, rows: [{ key: "income_tax_ratio", label: "Income tax ÷ gross sales", value: 1.5, unit: "pct", status: "red", reason: "Below 2%.", source: "1702-RT", ruleKey: null, amberText: "Off", redText: "below 2%" }] })) }));

const { booksTotals, loadClientWiki } = await import("./client-load");
const { buildClientWiki } = await import("./client-wiki");
const { linkTarget, wikilinkTargets } = await import("./markdown");
const { CLIENT_WIKI_FUNCTIONS, CLIENT_WIKI_TABLES } = await import("./client-sources");

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FILING = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const TABLES: Record<string, Record<string, unknown>[]> = {
  clients: [{ id: ID, name: "Delta Corp", code: "C-0002", taxpayer_type: "corporation", tin: "123-456-789-000", rdo_code: "074", registered_address: "Iloilo", branch_id: null, status: "active", fiscal_year_end_month: 12, filing_channel: "efps", efps_group: "A", book_type: "loose_leaf", payment_mode: "firm_remits", submission_cutoff_day: 5 }],
  client_registrations: [{ registration_date: "2015-01-05", tax_types: ["income_tax", "vat"] }],
  client_users: [{ full_name: "Maria Cruz", position: "President", is_primary: true }],
  staff_assignments: [{ user_id: "u1", role: "preparer" }],
  staff_profiles: [{ user_id: "u1", full_name: "Ana Preparer" }],
  engagements: [{ id: "e1", service_line: "bookkeeping", monthly_retainer: "5000.00", start_date: "2026-01-01", end_date: null, status: "active", notes: null, service_lines: { name: "Bookkeeping" }, engagement_services: [{ description: "Monthly books", monthly_fee: "5000", annual_fee: "0" }] }],
  client_industries: [{ industries: { name: "Retail" } }],
  client_internal_profiles: [{ benchmark_line_id: null, audit_history: "never_audited", last_audited_year: null }],
  client_briefs: [{ wants: "Clean books.", business: "", working_with_us: "", coa_notes: "", tax_notes: "", watch_outs: "", decisions: "", version: 1, updated_at: "2026-11-20T00:00:00Z", updated_by: "u1" }],
  client_brief_versions: [{ version: 1, saved_by: "u1", saved_at: "2026-11-20T00:00:00Z" }],
  coa_mapping_rules: [{ id: "r1", match_kind: "party", match_value: "Globe Telecom", note: "Phone.", priority: 10, ledger_accounts: { code: "6150", name: "Communication" } }],
  obligations: [{ form: "2550Q", frequency: "quarterly", start_date: "2015-01-05", end_date: null }],
  filing_instances: [{ id: FILING, form: "2550Q", period_label: "2026-Q3", period_start: "2026-07-01", period_end: "2026-09-30", due_date: "2026-10-26", statutory_due_date: "2026-10-25", status: "filed", amendment_no: 0, tax_due: "1000.00", filed_on: "2026-10-20", filing_reference: "REF", paid_on: "2026-10-20", payment_reference: "PAY", catch_up: false }],
  filing_files: [{ filing_instance_id: FILING, kind: "payment_proof", file_name: "proof.pdf" }],
  payment_mail: [],
  bir_mail: [{ received_at: "2026-10-20T03:00:00Z", subject: "Confirmation", kind: "filing_confirmation", notice_type: null, filing_instance_id: FILING }],
  client_requests: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", subject: "Bank statements", direction: "to_client", status: "open", due_date: null, created_at: "2026-11-01T00:00:00Z", closed_at: null, standing_kind: "bank_statement", period: "2026-10-01" }],
  meetings: [{ id: "m1", held_on: "2026-11-20", title: "Kickoff", attendees: "", source: "staff_minutes", purpose: "Start.", client_asked: "", decisions: "", new_information: "", documents_noted: "", action_items: [], recording_consent: "not_recorded", status: "accepted", court_flag: false, cleared_at: null, accepted_at: "2026-11-21T00:00:00Z" }],
  client_notes_timeline: [
    { source: "note", source_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", at: "2026-11-03T00:00:00Z", author: "u1", body: "September note.", details: { kind: "habit", pinned: true, anchor: { type: "books_month", id: "2026-09" } } },
    { source: "meeting", source_id: "m-flagged", at: "2026-11-04T00:00:00Z", author: "u1", body: "TIMELINE-MEETING", details: { title: "x" } },
    { source: "onboarding", source_id: "kickoff", at: "2026-02-01T00:00:00Z", author: "u1", body: "Kickoff held.", details: { item: "kickoff" } },
  ],
  audit_cases: [],
  audit_case_events: [],
  call_scripts: [],
  audit_risk_explanations: [{ signal_key: "income_tax_ratio", explanation: "Low margin year.", documents: "", prepared_at: "2026-11-10T00:00:00Z", accepted_at: null }],
};

const RPC: Record<string, (args: Record<string, unknown>) => unknown> = {
  books_month_status: ({ p_year }) => Array.from({ length: 12 }, (_, i) => ({ month: `${p_year}-${String(i + 1).padStart(2, "0")}-01`, status: i === 8 ? "locked" : "open", locked_at: i === 8 ? "2026-10-15T00:00:00Z" : null, in_books: p_year === 2026 && i >= 8 })),
  trial_balance: () => [
    { type: "asset", debit: "100", credit: "0", closing: "1100" },
    { type: "liability", debit: "0", credit: "0", closing: "-300" },
    { type: "equity", debit: "0", credit: "0", closing: "-700" },
    { type: "revenue", debit: "0", credit: "250", closing: "-250" },
    { type: "expense", debit: "150", credit: "0", closing: "150" },
  ],
};

/** A stand-in for the session client: records each read's table and filters, answers from TABLES. */
function fakeSession() {
  const reads: { table: string; filters: [string, string, unknown][] }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const read = { table, filters: [] as [string, string, unknown][] };
    reads.push(read);
    let single = false;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "limit"]) q[m] = () => q;
    for (const op of ["eq", "in", "is"]) q[op] = (col: string, v: unknown) => (read.filters.push([op, col, v]), q);
    q.maybeSingle = () => ((single = true), q);
    q.then = (ok: (v: unknown) => unknown) => {
      const rows = TABLES[table];
      if (!rows) return Promise.resolve({ data: null, error: { message: `no table ${table}` } }).then(ok);
      return Promise.resolve({ data: single ? (rows[0] ?? null) : rows, error: null }).then(ok);
    };
    return q;
  };
  const rpc = (fn: string, args: Record<string, unknown>) => (rpcs.push({ fn, args }), Promise.resolve({ data: RPC[fn]?.(args) ?? null, error: RPC[fn] ? null : { message: `no rpc ${fn}` } }));
  return { db: { from, rpc } as unknown as SupabaseClient, reads, rpcs };
}

describe("loadClientWiki", () => {
  it("reads only this client's rows, with the caller's session", async () => {
    const { db, reads, rpcs } = fakeSession();
    await loadClientWiki(db, ID, "2026-11-30");
    // Every client table is filtered to the client (staff names are the only firm-wide read).
    for (const r of reads.filter((x) => x.table !== "staff_profiles")) {
      expect(r.filters.some(([op, col, v]) => op === "eq" && (col === "client_id" || (r.table === "clients" && col === "id")) && v === ID), r.table).toBe(true);
    }
    for (const r of rpcs) expect(r.args.p_client).toBe(ID);
    // Exactly the declared client sources, besides the client row, staff names and firm reference.
    expect([...new Set(reads.map((r) => r.table))].filter((t) => !["clients", "staff_profiles"].includes(t)).sort()).toEqual([...CLIENT_WIKI_TABLES].sort());
    expect([...new Set(rpcs.map((r) => r.fn))].sort()).toEqual([...CLIENT_WIKI_FUNCTIONS].sort());
    // The books months of this year and last, then one trial balance per month kept with us (Sep–Nov 2026).
    expect(rpcs.filter((r) => r.fn === "books_month_status").map((r) => r.args.p_year)).toEqual([2025, 2026]);
    expect(rpcs.filter((r) => r.fn === "trial_balance").map((r) => r.args.p_from)).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"]);
    // Meetings are read accepted only.
    expect(reads.find((r) => r.table === "meetings")!.filters).toContainEqual(["eq", "status", "accepted"]);
  });

  it("turns the rows into the builder's input", async () => {
    const input = await loadClientWiki(fakeSession().db, ID, "2026-11-30");
    expect(input.client).toMatchObject({ name: "Delta Corp", taxpayerType: "Corporation", filingChannel: "eFPS (group A)", taxTypes: ["Income Tax", "Value-Added Tax"], fiscalYearEnd: "December" });
    expect(input.team).toEqual([{ name: "Ana Preparer", role: "Preparer" }]);
    expect(input.industries).toEqual(["Retail"]);
    expect(input.coaRules).toEqual([{ match: "Supplier or customer is “Globe Telecom”", account: "6150 Communication", note: "Phone.", priority: 10 }]);
    expect(input.books.map((b) => [b.month, b.status])).toEqual([["2026-09", "Locked"], ["2026-10", "Open"], ["2026-11", "Open"]]);
    expect(input.books[0].totals).toEqual({ debits: 250, credits: 250, revenue: 250, costsAndExpenses: 150, netIncome: 100, assets: 1100, liabilities: 300, equity: 700 });
    expect(input.notes).toEqual([expect.objectContaining({ body: "September note.", kind: "Habit", pinned: true, author: "Ana Preparer", anchor: { type: "books_month", id: "2026-09" } })]);
    expect(input.firstContact.map((e) => e.body)).toEqual(["Kickoff held."]);
    expect(input.benchmarkCheckError).toBe("No books for the year.");
    expect(input.riskCheck!.rows[0]).toMatchObject({ status: "red", value: "1.50%", explanation: { text: "Low margin year.", accepted: false } });
    expect(input.requests[0].standing).toBe("Monthly bank statements for 2026-10");

    const pages = buildClientWiki(input);
    const all = pages.map((p) => p.markdown).join("\n");
    // A meeting reaches the wiki only from the meetings table, never from the timeline.
    expect(all).not.toContain("TIMELINE-MEETING");
    const targets = new Set([...pages.map((p) => linkTarget(p.path)), "Home", "Clients/Clients"]);
    for (const p of pages) for (const t of wikilinkTargets(p.markdown)) expect(targets.has(t), `${p.path} → ${t}`).toBe(true);
  });

  it("refuses a client the session cannot see", async () => {
    const { db } = fakeSession();
    const saved = TABLES.clients;
    TABLES.clients = [];
    await expect(loadClientWiki(db, ID, "2026-11-30")).rejects.toThrow("not one of yours");
    TABLES.clients = saved;
  });

  it("totals a month from its trial balance", () => {
    expect(booksTotals([])).toEqual({ debits: 0, credits: 0, revenue: 0, costsAndExpenses: 0, netIncome: 0, assets: 0, liabilities: 0, equity: 0 });
    expect(booksTotals([{ type: "other_income", debit: 0, credit: "10.10", closing: "-10.10" }, { type: "income_tax", debit: "0.10", credit: 0, closing: "0.10" }]).netIncome).toBe(10);
  });
});
