/**
 * Second Memory, step 10 (migration 20270116000003_audit_risk_and_cases.sql;
 * docs/SECOND-MEMORY.md §12.2, §12.3):
 *
 *   - audit_risk_figures: books assets and net income, 2307s received, audit history and
 *     registration date, for staff who can see the client and AI employees at Summary or
 *     Full books access; computed by src/lib/audit/risk-check.ts, also through the
 *     audit_risk_check connector tool;
 *   - audit cases, their notices and the risk explanations: read by staff who can see the
 *     client and by the client's AI employees (never Marketing, portal or anon), written
 *     only through functions by the Owner or assigned staff; explanations accepted by the
 *     Owner or the client's reviewer;
 *   - a computed due date only from an approved rule card; the second-eLA warning;
 *   - the deadlines reach the Chief of Staff's schedule and upcoming_filings.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BenchmarkFigures } from "../../src/lib/audit/benchmark-check";
import { computeEventDue } from "../../src/lib/audit/case-deadlines";
import { auditCases, auditRiskCheck } from "../../src/lib/audit/risk-ai-tools";
import { computeRiskCheck, riskInputFromFigures, type AuditRiskFigures } from "../../src/lib/audit/risk-check";
import type { ThresholdRow } from "../../src/lib/audit/thresholds";
import { upcomingFilings } from "../../src/lib/filings/ai-tools";
import { templatePayload } from "../../src/lib/ledger/coa";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "audit_risk_and_cases_test";
const TODAY = "2026-11-30";

const OWNER = "00000000-0000-0000-0000-00000000f201";
const PREPARER = "00000000-0000-0000-0000-00000000f202";
const REVIEWER = "00000000-0000-0000-0000-00000000f203";
const OTHER = "00000000-0000-0000-0000-00000000f204";
const CONTACT = "00000000-0000-0000-0000-00000000f205";
const STRANGER = "00000000-0000-0000-0000-00000000f206";
const CLERK = "00000000-0000-0000-0000-00000000f2a1";
const UNASSIGNED_AI = "00000000-0000-0000-0000-00000000f2a2";
const MARKETER = "00000000-0000-0000-0000-00000000f2a3";
const CHIEF = "00000000-0000-0000-0000-00000000f2a4";
const ANON = "anon";

const TABLES = ["audit_cases", "audit_case_events", "audit_risk_explanations", "audit_deadlines"];
const APPROVED = new Set(["rmo-22-2026", "rmo-01-2026", "rmo-06-2026", "rmc-14-2026", "rmo-05-2012"]);

describe.skipIf(!url)("the Audit Risk Check, and audit cases with deadlines", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let jaro: string;
  let molo: string;
  let caseId: string;

  async function as(user: string, sql: string, params: unknown[] = []) {
    await db.query("begin");
    if (user === ANON) await db.query("set local role anon");
    else {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
    }
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  async function attempt(user: string, sql: string, params: unknown[] = []) {
    await db.query("begin");
    if (user === ANON) await db.query("set local role anon");
    else {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
    }
    try {
      return { rows: (await db.query(sql, params)).rows, error: null as string | null };
    } catch (e) {
      return { rows: [] as Record<string, unknown>[], error: (e as Error).message };
    } finally {
      await db.query("rollback");
    }
  }
  const count = async (user: string, rel: string) => {
    const r = await attempt(user, `select count(*)::int as n from public.${rel}`);
    return r.error ? 0 : (r.rows[0].n as number);
  };
  const conn: Connector = { connect: async () => Object.assign(db, { release() {} }) };
  const tool = <I, O>(t: { run: (ctx: never, input: I) => Promise<O> }, ai: string, input: I) =>
    asAi(conn, ai, true, (q) => t.run({ db: q, caller: { userId: ai } as AiCaller, today: TODAY, noteClient() {} } as never, input));

  /** Opens an eLA case as `user`, with the due date computed by the code. */
  const openCase = (user: string, client: string, year: number, received: string, kind = "eLA") => {
    const due = computeEventDue({ kind: "authority", authorityKind: kind as "eLA", receivedOn: received }, new Set(), APPROVED);
    return as(
      user,
      `select public.open_audit_case($1, $2, $3, 'eLA-2026-0001', $4, $4, array['Income tax', 'VAT'], 'January to December', '', $5, $6, $7, $8) as r`,
      [client, year, kind, received, due.manual ? null : due.dueOn, due.manual ? "" : due.dueBasis, due.manual ? null : due.ruleKey, due.manual],
    ).then((r) => r.rows[0].r as { case_id: string; warning: string | null });
  };

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    for (const f of readdirSync(path.join(root, "migrations")).sort()) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, REVIEWER, OTHER, CONTACT, STRANGER, CLERK, UNASSIGNED_AI, MARKETER, CHIEF]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $5, 'Owner', 'owner'), ($2, $5, 'Preparer', 'staff'), ($3, $5, 'Reviewer', 'reviewer'), ($4, $5, 'Other', 'staff')`,
      [OWNER, PREPARER, REVIEWER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9981', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9982', 'Molo Builders', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer'), ($4, $2, 'preparer')`, [jaro, PREPARER, REVIEWER, molo]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Hardware')`, [jaro, CONTACT]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values
         ($1, $4, 'pre_review_assistant', 'Pre-Review Assistant', 'compliance', 'both', 'summary', true),
         ($2, $4, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'summary', true),
         ($3, $4, 'chief_of_staff', 'Chief of Staff', 'managing_partner', 'cowork', 'summary', true)`,
      [CLERK, UNASSIGNED_AI, CHIEF, brand],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true)`,
      [MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $3), ($2, $3)`, [CLERK, CHIEF, jaro]);

    // Jaro: registered in 2018, never audited; books from 1 January 2024.
    await db.query(`insert into public.client_registrations (client_id, registration_date) values ($1, '2018-03-01')`, [jaro]);
    await as(PREPARER, `select public.set_client_classification($1, '{}'::uuid[], null, 'never_audited', null)`, [jaro]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2024-01-01', $2)`, [jaro, JSON.stringify(templatePayload("stock_corporation"))]);
    const acct = async (key: string) => (await db.query(`select id from public.ledger_accounts where client_id = $1 and template_key = $2`, [jaro, key])).rows[0].id as string;
    const cash = (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = 'asset' and control is null order by code limit 1`, [jaro])).rows[0].id as string;
    const capital = (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = 'equity' and control is null order by code limit 1`, [jaro])).rows[0].id as string;
    const expense = (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = 'expense' and control is null order by code limit 1`, [jaro])).rows[0].id as string;
    const post = (date: string, debit: string, credit: string, amount: string) =>
      as(PREPARER, `select public.post_journal_entry($1, $2, 'Test', null, $3)`, [jaro, date, JSON.stringify([{ account_id: debit, debit: amount, credit: "0" }, { account_id: credit, debit: "0", credit: amount }])]);
    // 2024: capital 100,000 and sales 200,000 (assets 300,000 at 31 Dec 2024).
    await post("2024-01-10", cash, capital, "100000");
    await post("2024-06-10", cash, await acct("sales"), "200000");
    // 2025: sales 100,000 (a 50% drop), new capital 200,000, expenses 150,000: a net loss of 50,000; assets up from 300,000 to 450,000 (+50%, not above 50%).
    await post("2025-02-10", cash, await acct("sales"), "100000");
    await post("2025-03-10", cash, capital, "200000");
    await post("2025-04-10", expense, cash, "150000");
    // A 2307 received in 2025: ₱2,000 withheld at WC160 (2%), no income payment read → ₱100,000.
    const d = (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'portal', 'bir_2307_received', '2025-05-01', '2025-05-01', 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received') returning id`,
      [jaro, CONTACT],
    )).rows[0].id;
    await db.query(`insert into public.register_lines (client_id, document_id, kind, source, month, line_date, atc, withholding, total) values ($1, $2, 'cwt_received', 'portal', '2025-05-01', '2025-05-01', 'WC160', 2000, 0)`, [jaro, d]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the Audit Risk Check's figures", () => {
    const figs = async (user: string, client: string, year: number) => {
      const r = await attempt(user, `select public.benchmark_check_figures($1, $2) as cur, public.benchmark_check_figures($1, $2 - 1) as prior, public.audit_risk_figures($1, $2) as extra`, [client, year]);
      if (r.error) throw new Error(r.error);
      return r.rows[0] as { cur: BenchmarkFigures; prior: BenchmarkFigures; extra: AuditRiskFigures };
    };

    it("gives the books' assets and net income, the 2307s received, the audit history and the registration date", async () => {
      const { extra } = await figs(PREPARER, jaro, 2025);
      expect(extra).toMatchObject({ year_start: "2025-01-01", year_end: "2025-12-31", audit_history: "never_audited", last_audited_year: null, registered_on: "2018-03-01" });
      expect(extra.books).toMatchObject({ books_start: "2024-01-01", assets_start: 300000, assets_end: 450000, net_income: -50000 });
      expect(extra.cwt).toEqual([{ atc: "WC160", total: 0, withholding: 2000, lines: 1 }]);
    });

    it("turns them into the signals, with no_data where the app has nothing", async () => {
      const { rows: thresholds } = await db.query<ThresholdRow>(`select key, label, direction, amber::float8 as amber, red::float8 as red, amber_inclusive, red_inclusive, unit, rule_key, notes from public.audit_risk_thresholds`);
      const f = await figs(OWNER, jaro, 2025);
      const rows = computeRiskCheck(riskInputFromFigures(f.cur, f.prior, f.extra, null, TODAY), thresholds);
      const by = Object.fromEntries(rows.map((r) => [r.key, r]));
      expect(by.sales_drop).toMatchObject({ status: "red", value: 50 });
      expect(by.asset_growth_with_loss).toMatchObject({ status: "green", value: 50 });
      expect(by.years_never_audited).toMatchObject({ status: "red" });
      expect(by.third_party_gap).toMatchObject({ status: "green", value: 0 });
      expect(by.benchmark_gap).toMatchObject({ status: "no_data", reason: expect.stringMatching(/No benchmark line/) });
      expect(by.vat_drop).toMatchObject({ status: "green", reason: expect.stringMatching(/Not applicable/) });
    });

    it("refuses staff not on the client, portal users, and AI employees without books access", async () => {
      await expect(figs(OTHER, jaro, 2025)).rejects.toThrow(/Client not found/);
      for (const who of [CONTACT, STRANGER, MARKETER, UNASSIGNED_AI]) await expect(figs(who, jaro, 2025), who).rejects.toThrow(/No books access/);
      await expect(figs(CLERK, jaro, 2025)).resolves.toBeTruthy();
      expect((await attempt(ANON, `select public.audit_risk_figures($1, 2025)`, [jaro])).error).toMatch(/permission denied/);
    });

    it("the audit_risk_check tool: read only, not for Marketing, Summary or Full books access to its own client", async () => {
      expect(auditRiskCheck.effect).toBe("read");
      expect(auditRiskCheck.employees).not.toContain("marketing_team");
      const r = (await tool(auditRiskCheck, CLERK, { client: "TC-9981" })) as { year: number; signals: { key: string; status: string }[] };
      expect(r.year).toBe(2025);
      expect(r.signals.find((s) => s.key === "sales_drop")?.status).toBe("Red");
      await expect(tool(auditRiskCheck, CLERK, { client: "TC-9982" })).rejects.toThrow(/No client/);
      await expect(tool(auditRiskCheck, UNASSIGNED_AI, { client: "TC-9981" })).rejects.toThrow(/No client/);
    });
  });

  describe("audit cases", () => {
    it("the Owner or assigned staff open a case through the function, with its computed records deadline", async () => {
      const r = await openCase(PREPARER, jaro, 2024, "2026-11-04");
      expect(r.warning).toBeNull();
      caseId = r.case_id;
      const e = (await db.query(`select kind, received_on::text, due_on::text, due_rule_key, manual_due, due_basis from public.audit_case_events where case_id = $1`, [caseId])).rows[0];
      expect(e).toMatchObject({ kind: "authority", received_on: "2026-11-04", due_on: "2026-11-16", due_rule_key: "rmo-22-2026", manual_due: false });
      expect(e.due_basis).toMatch(/Saturday or Sunday; moved to the next working day, 2026-11-16/);
    });

    it("warns, without blocking, on a second open eLA for the same client and year (RMO 1-2026 Sec. IV)", async () => {
      const r = await openCase(OWNER, jaro, 2024, "2026-11-20");
      expect(r.warning).toMatch(/RMO 1-2026 Sec\. IV/);
      expect(r.warning).toMatch(/RMO 22-2026 IV\(1\)\(b\)/);
      expect((await openCase(OWNER, jaro, 2023, "2026-11-20")).warning).toBeNull();
      expect((await db.query(`select count(*)::int as n from public.audit_cases where client_id = $1 and taxable_year = 2024`, [jaro])).rows[0].n).toBe(2);
    });

    it("adds notices: computed only from an approved card, otherwise from the notice", async () => {
      const add = (user: string, kind: string, received: string | null, due: string | null, basis: string, rule: string | null, manual: boolean) =>
        as(user, `select public.add_audit_case_event($1, $2, $3, $4, $5, $6, $7, 'note') as id`, [caseId, kind, received, due, basis, rule, manual]);
      const pan = computeEventDue({ kind: "pan", authorityKind: "eLA", receivedOn: "2026-11-25" }, new Set(), APPROVED);
      if (pan.manual) throw new Error("PAN should compute");
      await add(PREPARER, "pan", "2026-11-25", pan.dueOn, pan.dueBasis, pan.ruleKey, false);
      // NoD: from the notice.
      await add(PREPARER, "nod", "2026-11-26", "2026-12-01", "From the notice", null, true);
      // The RR 12-99 card is on hold: no computed date from it.
      await expect(add(PREPARER, "nod", "2026-11-26", "2026-12-26", "30 days", "rr-12-1999-due-process", false)).rejects.toThrow(/only from rule cards the Owner approved/);
      await expect(add(PREPARER, "pan", "2026-11-25", null, "", "rmo-22-2026", false)).rejects.toThrow(/needs the date received/);
      await expect(add(PREPARER, "nod", "2026-11-26", "2026-11-20", "", null, true)).rejects.toThrow(/before the date received/);
      await expect(add(PREPARER, "nod", "2026-11-26", "2026-12-01", "", "rmo-22-2026", true)).rejects.toThrow(/names no rule card/);
      // A computed date the code did not make still needs an approved rule and a basis.
      await expect(add(PREPARER, "pan", "2026-11-25", "2026-12-10", " ", "rmo-22-2026", false)).rejects.toThrow(/needs the date received/);
    });

    it("refuses writes from staff not on the client, portal users, AI employees and Marketing", async () => {
      for (const who of [OTHER, CONTACT, STRANGER, CLERK, MARKETER, CHIEF]) {
        await expect(openCase(who, jaro, 2022, "2026-11-04"), who).rejects.toThrow();
        await expect(as(who, `select public.set_audit_case_status($1, 'closed')`, [caseId]), who).rejects.toThrow();
        await expect(as(who, `select public.save_audit_risk_explanation($1, 2025, 'sales_drop', 'x', '')`, [jaro]), who).rejects.toThrow();
      }
      for (const who of [OTHER]) await expect(openCase(who, jaro, 2022, "2026-11-04")).rejects.toThrow(/Client not found/);
    });

    it("nobody writes the tables directly", async () => {
      for (const who of [OWNER, PREPARER, CLERK, CHIEF]) {
        for (const t of ["audit_cases", "audit_case_events", "audit_risk_explanations"]) {
          expect((await attempt(who, `update public.${t} set updated_at = now() returning 1`)).rows, `${who} ${t}`).toHaveLength(0);
          expect((await attempt(who, `delete from public.${t} returning 1`)).rows, `${who} ${t}`).toHaveLength(0);
        }
        expect((await attempt(who, `insert into public.audit_cases (client_id, taxable_year, authority_kind) values ($1, 2020, 'eLA')`, [jaro])).error, who).toMatch(/row-level security/);
      }
    });

    it("marks a notice answered and closes the case; a closed case takes no new notice", async () => {
      const ev = (await db.query(`select id from public.audit_case_events where case_id = $1 and kind = 'nod'`, [caseId])).rows[0].id;
      await as(PREPARER, `select public.set_audit_case_event_done($1, '2026-11-28')`, [ev]);
      expect((await db.query(`select done_on::text from public.audit_case_events where id = $1`, [ev])).rows[0].done_on).toBe("2026-11-28");
      await expect(as(PREPARER, `select public.set_audit_case_event_done($1, '2099-01-01')`, [ev])).rejects.toThrow(/future/);
      const other = (await openCase(OWNER, molo, 2024, "2026-11-02")).case_id;
      await as(PREPARER, `select public.set_audit_case_status($1, 'closed', 'Termination letter received')`, [other]);
      await expect(as(PREPARER, `select public.add_audit_case_event($1, 'other', null, null, '', null, true)`, [other])).rejects.toThrow(/closed/);
      expect((await db.query(`select count(*)::int as n from public.audit_deadlines where case_id = $1`, [other])).rows[0].n).toBe(0);
      const log = (await db.query(`select count(*)::int as n from public.audit_log where table_name = 'audit_cases' and row_pk = $1`, [other])).rows[0].n;
      expect(log).toBe(2);
    });
  });

  describe("explanations", () => {
    let id: string;
    it("assigned staff prepare; the Owner or the client's reviewer accepts; a change needs accepting again", async () => {
      id = (await as(PREPARER, `select public.save_audit_risk_explanation($1, 2025, 'sales_drop', 'A big customer moved to Cebu in 2025.', 'Customer letter; 2024 and 2025 sales ledgers') as id`, [jaro])).rows[0].id;
      await expect(as(PREPARER, `select public.accept_audit_risk_explanation($1)`, [id])).rejects.toThrow(/Only the Owner or the client's reviewer/);
      await expect(as(OTHER, `select public.accept_audit_risk_explanation($1)`, [id])).rejects.toThrow(/not found/);
      await as(REVIEWER, `select public.accept_audit_risk_explanation($1)`, [id]);
      expect((await db.query(`select accepted_by from public.audit_risk_explanations where id = $1`, [id])).rows[0].accepted_by).toBe(REVIEWER);
      await expect(as(OWNER, `select public.accept_audit_risk_explanation($1)`, [id])).rejects.toThrow(/already accepted/);
      // Saving the same text keeps the acceptance; a change clears it.
      await as(PREPARER, `select public.save_audit_risk_explanation($1, 2025, 'sales_drop', 'A big customer moved to Cebu in 2025.', 'Customer letter; 2024 and 2025 sales ledgers')`, [jaro]);
      expect((await db.query(`select accepted_at is not null as a from public.audit_risk_explanations where id = $1`, [id])).rows[0].a).toBe(true);
      await as(PREPARER, `select public.save_audit_risk_explanation($1, 2025, 'sales_drop', 'A big customer moved to Cebu in March 2025.', 'Customer letter')`, [jaro]);
      expect((await db.query(`select accepted_at is null as open from public.audit_risk_explanations where id = $1`, [id])).rows[0].open).toBe(true);
      await as(OWNER, `select public.accept_audit_risk_explanation($1)`, [id]);
      await expect(as(PREPARER, `select public.save_audit_risk_explanation($1, 2025, 'no_such_signal', 'x', '')`, [jaro])).rejects.toThrow(/Unknown signal/);
      await expect(as(PREPARER, `select public.save_audit_risk_explanation($1, 2025, 'sales_drop', '  ', '')`, [jaro])).rejects.toThrow(/Write the explanation/);
    });
  });

  describe("who reads", () => {
    it("staff who can see the client, and its AI employees; nobody else", async () => {
      for (const t of TABLES) {
        for (const who of [OWNER, PREPARER, REVIEWER, CLERK, CHIEF]) expect(await count(who, t), `${who} ${t}`).toBeGreaterThan(0);
        for (const who of [OTHER, CONTACT, STRANGER, UNASSIGNED_AI, MARKETER, ANON]) expect(await count(who, t), `${who} ${t}`).toBe(0);
      }
      // The AI employee sees its own client only; switched off, nothing.
      const seen = (await attempt(CLERK, `select distinct client_id::text as c from public.audit_cases`)).rows.map((r) => r.c);
      expect(seen).toEqual([jaro]);
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [CLERK]);
      for (const t of TABLES) expect(await count(CLERK, t), t).toBe(0);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [CLERK]);
    });

    it("anon cannot read the tables at all", async () => {
      for (const t of TABLES) expect((await attempt(ANON, `select 1 from public.${t}`)).error, t).toMatch(/permission denied/);
    });

    it("the audit_cases tool lists cases, notices and due dates for its own client only", async () => {
      expect(auditCases.effect).toBe("read");
      expect(auditCases.employees).not.toContain("marketing_team");
      const r = (await tool(auditCases, CLERK, { client: "TC-9981", open_only: true })) as { cases: { taxable_year: number; notices: { kind: string; due_on: string | null; due: string }[] }[] };
      const first = r.cases.find((c) => c.notices.some((n) => n.kind.startsWith("Preliminary")))!;
      expect(first.taxable_year).toBe(2024);
      expect(first.notices.map((n) => [n.kind, n.due_on, n.due])).toEqual([
        ["Authority received (records requested)", "2026-11-16", "computed from rmo-22-2026"],
        ["Preliminary Assessment Notice (PAN)", "2026-12-10", "computed from rmo-22-2026"],
        ["Notice of Discrepancy", "2026-12-01", "from the notice (entered by staff)"],
      ]);
      await expect(tool(auditCases, CLERK, { client: "TC-9982", open_only: false })).rejects.toThrow(/No client/);
    });
  });

  describe("upcoming deadlines", () => {
    it("the Chief of Staff's schedule lists its clients' audit deadlines", async () => {
      const rows = (await as(CHIEF, `select kind, on_date::text, title, client_code from public.ai_my_schedule('2026-12-01', '2026-12-15') where kind = 'audit' order by on_date`)).rows;
      expect(rows).toEqual([{ kind: "audit", on_date: "2026-12-10", title: "BIR audit: reply to the PAN (TY 2024)", client_code: "TC-9981" }]);
      // The answered NoD is not there, nor Molo's case (closed, and not its client).
    });

    it("upcoming_filings carries the audit deadlines of the AI employee's clients", async () => {
      const r = (await tool(upcomingFilings, CLERK, { days: 30 })) as { audit_deadlines: { client_code: string; kind: string; due_on: string; overdue: boolean; due_from: string }[] };
      expect(r.audit_deadlines.map((a) => [a.client_code, a.kind, a.due_on, a.overdue])).toEqual([
        ["TC-9981", "authority", "2026-11-16", true],
        ["TC-9981", "authority", "2026-11-30", false],
        ["TC-9981", "authority", "2026-11-30", false],
        ["TC-9981", "pan", "2026-12-10", false],
      ]);
    });
  });
});
