/**
 * Second Memory, step 8 (migration 20270116000001_benchmark_check.sql;
 * docs/SECOND-MEMORY.md §11, §12.2):
 *
 *   - benchmark_check_figures: the books totals of the taxable year (calendar or fiscal)
 *     and the worksheet figures of the year's approved or filed returns (latest
 *     amendment); for staff who can see the client and AI employees at Summary or Full
 *     books access, refused to everyone else;
 *   - computed by src/lib/audit/benchmark-check.ts, also through the benchmark_check
 *     connector tool;
 *   - the Owner, and only the Owner, corrects a line while the set is unverified (with the
 *     reason, audited) and marks the set as checked (who and when).
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { benchmarkCheck } from "../../src/lib/audit/benchmark-ai-tools";
import { benchmarkInputFromFigures, computeBenchmarkCheck, type BenchmarkFigures } from "../../src/lib/audit/benchmark-check";
import { templatePayload } from "../../src/lib/ledger/coa";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "benchmark_check_test";
const TODAY = "2026-11-30";

const OWNER = "00000000-0000-0000-0000-00000000f101";
const PREPARER = "00000000-0000-0000-0000-00000000f102";
const OTHER = "00000000-0000-0000-0000-00000000f103";
const CONTACT = "00000000-0000-0000-0000-00000000f104";
const STRANGER = "00000000-0000-0000-0000-00000000f105";
const CLERK = "00000000-0000-0000-0000-00000000f1a1";
const NO_BOOKS = "00000000-0000-0000-0000-00000000f1a2";
const MARKETER = "00000000-0000-0000-0000-00000000f1a3";

describe.skipIf(!url)("the benchmark check, and the Owner's check of the benchmark set", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let jaro: string;
  let molo: string;
  let hardware: string;
  let setId: string;
  const quarters: Record<string, string> = {};

  async function as(user: string, sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query("set local role authenticated");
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
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query("set local role authenticated");
    try {
      return { rows: (await db.query(sql, params)).rows, error: null as string | null };
    } catch (e) {
      return { rows: [] as Record<string, unknown>[], error: (e as Error).message };
    } finally {
      await db.query("rollback");
    }
  }
  const figures = async (user: string, client: string, year: number) => {
    const r = await attempt(user, `select public.benchmark_check_figures($1, $2) as f`, [client, year]);
    if (r.error) throw new Error(r.error);
    return r.rows[0].f as BenchmarkFigures;
  };
  const hardwareRates = { gpr: 33.7, itRate: 1.13, vatRate: 4.04 };
  const check = async (user: string, client: string, year: number) => computeBenchmarkCheck(benchmarkInputFromFigures(await figures(user, client, year), hardwareRates, TODAY));

  async function filing(client: string, form: string, rule: string, frequency: string, start: string, end: string, figs: Record<string, number>, status: string, amends?: string, amendmentNo = 0) {
    let obligation = (await db.query(`select id from public.obligations where client_id = $1 and form = $2`, [client, form])).rows[0]?.id;
    if (!obligation) obligation = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, $2, $3, '2024-01-01') returning id`, [client, form, frequency])).rows[0].id;
    const id = (await db.query(
      `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, amends, amendment_no)
       values ($1, $2, $3, $4, $5, $6, $7, $6::date + 30, $6::date + 30, $8, $9) returning id`,
      [obligation, client, form, `${form} ${end}`, start, end, rule, amends ?? null, amendmentNo],
    )).rows[0].id as string;
    // A saved worksheet as the app leaves it (the guard's Books-lock check is not under test here).
    await db.query(`alter table public.return_worksheets disable trigger guard`);
    await db.query(`insert into public.return_worksheets (filing_instance_id, client_id, result, figures, computed_at) values ($1, $2, '{"sections": []}', $3, now())`, [id, client, JSON.stringify(figs)]);
    await db.query(`alter table public.return_worksheets enable trigger guard`);
    await db.query(`update public.filing_instances set status = $2 where id = $1`, [id, status]);
    return id;
  }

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER, CONTACT, STRANGER, CLERK, NO_BOOKS, MARKETER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, PREPARER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, fiscal_year_end_month) values ($1, 'TC-9972', 'Molo Builders', 'corporation', 6) returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $3, 'preparer'), ($2, $3, 'preparer')`, [jaro, molo, PREPARER]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Hardware')`, [jaro, CONTACT]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values
         ($1, $3, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'summary', true),
         ($2, $3, 'pre_review_assistant', 'Pre-Review Assistant', 'compliance', 'both', 'none', true)`,
      [CLERK, NO_BOOKS, brand],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true)`,
      [MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $3), ($2, $3)`, [CLERK, NO_BOOKS, jaro]);
    hardware = (await db.query(`select id from public.benchmark_lines where row_no = 23`)).rows[0].id;
    setId = (await db.query(`select id from public.benchmark_sets`)).rows[0].id;
    await as(PREPARER, `select public.set_client_classification($1, '{}'::uuid[], $2, 'unknown', null)`, [jaro, hardware]);

    // Jaro's books from 1 January 2025: sales 1,000,000, returns 50,000, purchases 600,000, income tax 20,000.
    for (const c of [jaro, molo]) await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2025-01-01', $2)`, [c, JSON.stringify(templatePayload("stock_corporation"))]);
    const acct = async (client: string, key: string) => (await db.query(`select id from public.ledger_accounts where client_id = $1 and template_key = $2`, [client, key])).rows[0].id as string;
    const other = async (client: string) => (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = 'asset' and control is null order by code limit 1`, [client])).rows[0].id as string;
    const post = async (client: string, date: string, debit: string, credit: string, amount: string) =>
      as(PREPARER, `select public.post_journal_entry($1, $2, 'Test', null, $3)`, [
        client, date, JSON.stringify([{ account_id: debit, debit: amount, credit: "0" }, { account_id: credit, debit: "0", credit: amount }]),
      ]);
    const jo = await other(jaro);
    await post(jaro, "2025-03-15", jo, await acct(jaro, "sales"), "1000000");
    await post(jaro, "2025-04-15", await acct(jaro, "sales_returns"), jo, "50000");
    await post(jaro, "2025-05-15", await acct(jaro, "purchases"), jo, "600000");
    await post(jaro, "2025-12-31", await acct(jaro, "income_tax_expense"), jo, "20000");
    await post(jaro, "2026-01-15", jo, await acct(jaro, "sales"), "999");
    // Molo, fiscal year ending June: sales in its FY2025 (July 2024 to June 2025) and after.
    const mo = await other(molo);
    await post(molo, "2025-02-10", mo, await acct(molo, "sales"), "400000");
    await post(molo, "2025-08-10", mo, await acct(molo, "sales"), "700000");
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the figures", () => {
    it("totals the books of the calendar year for staff who keep them", async () => {
      const f = await figures(PREPARER, jaro, 2025);
      expect(f).toMatchObject({ year: 2025, year_start: "2025-01-01", year_end: "2025-12-31", fiscal_year_end_month: 12, vat_filer: false, returns: [] });
      expect(f.books).toMatchObject({ books_start: "2025-01-01", months_locked: 0, sales_accounts: 1, gross_sales: 1000000, sales_returns: 50000, cost: 600000, income_tax: 20000 });
      const m = await check(OWNER, jaro, 2025);
      expect(m.gpr.actual).toBeCloseTo((350000 / 950000) * 100, 10);
      expect(m.gpr.source).toMatch(/^Gross profit: Books for 2025/);
      expect(m.itRate.actual).toBeCloseTo(2, 10);
      expect(m.vatRate.actual).toBeNull();
      expect(m.vatRate.reason).toMatch(/files no quarterly VAT return/);
    });

    it("follows the client's fiscal year", async () => {
      const f = await figures(PREPARER, molo, 2025);
      expect(f).toMatchObject({ year_start: "2024-07-01", year_end: "2025-06-30", fiscal_year_end_month: 6 });
      expect(f.books?.gross_sales).toBe(400000);
      expect((await figures(PREPARER, molo, 2026)).books?.gross_sales).toBe(700000);
    });

    it("prefers the returns the Owner approved or that are filed, with all four VAT quarters and the latest amendment", async () => {
      const q = [["2025-01-01", "2025-03-31"], ["2025-04-01", "2025-06-30"], ["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"]];
      for (const [i, [s, e]] of q.entries()) {
        quarters[e] = await filing(jaro, "2550Q", "2550Q", "quarterly", s, e, { total_sales: 25_000_000, net_vat_payable: 1_000_000 }, i === 3 ? "prepared" : "filed");
      }
      let m = await check(PREPARER, jaro, 2025);
      expect(m.vatRate.actual).toBeNull();
      expect(m.vatRate.reason).toMatch(/Only 3 of the 4/);

      await db.query(`update public.filing_instances set status = 'owner_approved' where id = $1`, [quarters["2025-12-31"]]);
      await filing(jaro, "2550Q", "2550Q", "quarterly", "2025-01-01", "2025-03-31", { total_sales: 25_000_000, net_vat_payable: 2_000_000 }, "filed", quarters["2025-03-31"], 1);
      await filing(jaro, "1702-RT", "1702RT", "annual", "2025-01-01", "2025-12-31", { sales: 95_000_000, gross_income_operations: 38_000_000, income_tax_due: 2_850_000 }, "filed");

      const f = await figures(PREPARER, jaro, 2025);
      expect(f.vat_filer).toBe(true);
      expect(f.returns.filter((r) => r.form === "2550Q").map((r) => [r.period_end, r.amendment_no])).toEqual([["2025-03-31", 1], ["2025-06-30", 0], ["2025-09-30", 0], ["2025-12-31", 0]]);
      m = await check(PREPARER, jaro, 2025);
      expect(m.gpr.actual).toBeCloseTo(40, 10);
      expect(m.gpr.source).toMatch(/1702-RT for 2025 \(filed\)/);
      expect(m.itRate.actual).toBeCloseTo(2.85, 10);
      expect(m.vatRate.actual).toBeCloseTo(5, 10);
      expect(m.vatRate.source).toMatch(/3 filed, 1 approved by the Owner/);
      expect(m.vatRate.gap).toBeCloseTo(((4.04 - 5) / 4.04) * 100, 10);
    });

    it("ignores returns not yet approved by the Owner", async () => {
      const f = await figures(PREPARER, jaro, 2024);
      expect(f.returns).toEqual([]);
      expect(f.books?.sales_accounts).toBe(0);
    });
  });

  describe("who may read them", () => {
    it("staff who can see the client, and an AI employee at Summary books access to its client", async () => {
      await expect(figures(OWNER, jaro, 2025)).resolves.toBeTruthy();
      await expect(figures(CLERK, jaro, 2025)).resolves.toMatchObject({ books: { gross_sales: 1000000 } });
    });

    it("refuses everyone else", async () => {
      await expect(figures(OTHER, jaro, 2025)).rejects.toThrow(/Client not found/);
      for (const who of [CONTACT, STRANGER, NO_BOOKS, MARKETER]) await expect(figures(who, jaro, 2025), who).rejects.toThrow(/No books access/);
      await expect(figures(CLERK, molo, 2025)).rejects.toThrow(/No books access/);
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [CLERK]);
      await expect(figures(CLERK, jaro, 2025)).rejects.toThrow(/No books access/);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [CLERK]);
    });
  });

  describe("the benchmark_check connector tool", () => {
    const conn: Connector = { connect: async () => Object.assign(db, { release() {} }) };
    const run = (ai: string, client: string, year?: number) =>
      asAi(conn, ai, true, (q) => benchmarkCheck.run({ db: q, caller: { userId: ai } as AiCaller, today: TODAY, noteClient() {} }, { client, year }));

    it("is read only and not for marketing", () => {
      expect(benchmarkCheck.effect).toBe("read");
      expect(benchmarkCheck.employees).not.toContain("marketing_team");
    });

    it("gives the computed rates, the benchmark and its limits, for the last complete year by default", async () => {
      const r = (await run(CLERK, "TC-9971")) as { year: number; benchmark: { label: string; setVerified: boolean }; metrics: { gpr: { actual: number } }; limits: string[] };
      expect(r.year).toBe(2025);
      expect(r.benchmark).toMatchObject({ label: "23. HARDWARE (NON-IND.) · PSIC 5143/5234", setVerified: false, gpr: 33.7 });
      expect(r.metrics.gpr.actual).toBeCloseTo(40, 10);
      expect(r.limits.join(" ")).toMatch(/Unverified.*least reliable.*never a target/);
    });

    it("refuses without books access, and a client not assigned", async () => {
      await expect(run(NO_BOOKS, "TC-9971")).rejects.toThrow(/No books access/);
      await expect(run(CLERK, "TC-9972")).rejects.toThrow(/No client/);
    });
  });

  describe("the Owner checks the set against the scan", () => {
    const correct = (user: string, line: string, figs: [number | null, string | null, string | null, string | null, string | null], confidence: string | null, reason: string | null) =>
      as(user, `select public.correct_benchmark_line($1, $2, $3, $4, $5, $6, $7, $8) as changed`, [line, ...figs, confidence, reason]).then((r) => r.rows[0].changed as boolean);
    let officeSupplies: string;

    beforeAll(async () => {
      officeSupplies = (await db.query(`select id from public.benchmark_lines where row_no = 72`)).rows[0].id;
    });

    it("only the Owner corrects a line, with a reason, and the audit log keeps the row before and after", async () => {
      for (const who of [PREPARER, CLERK, CONTACT]) await expect(correct(who, officeSupplies, [25, "56", "31.77", "0.65", "3.87"], "high", "Scan"), who).rejects.toThrow(/Only the Owner/);
      await expect(correct(OWNER, officeSupplies, [25, "56", "31.77", "0.65", "3.87"], "high", " ")).rejects.toThrow(/Say what was corrected/);
      await expect(correct(OWNER, officeSupplies, [25, "56", "131.77", "0.65", "3.87"], "high", "Scan")).rejects.toThrow(/from 0 to 100/);
      await expect(correct(OWNER, officeSupplies, [25, "56", "31.77", "0.65", "3.87"], "medium", "Scan")).rejects.toThrow(/confidence/);

      expect(await correct(OWNER, officeSupplies, [25, "56", "31.77", "0.65", "3.87"], "high", "Checked against the scan: 3.87, not 3.81.")).toBe(true);
      const row = (await db.query(`select vat_rate::text, confidence, corrected_by, correction_reason, corrected_at is not null as stamped from public.benchmark_lines where id = $1`, [officeSupplies])).rows[0];
      expect(row).toEqual({ vat_rate: "3.87", confidence: "high", corrected_by: OWNER, correction_reason: "Checked against the scan: 3.87, not 3.81.", stamped: true });
      const log = (await db.query(`select actor, old_row ->> 'vat_rate' as before, new_row ->> 'vat_rate' as after from public.audit_log where table_name = 'benchmark_lines' and row_pk = $1`, [officeSupplies])).rows;
      expect(log).toEqual([{ actor: OWNER, before: "3.81", after: "3.87" }]);
      expect(await correct(OWNER, officeSupplies, [25, "56", "31.77", "0.65", "3.87"], "high", "Again")).toBe(false);
    });

    it("nobody writes the tables directly", async () => {
      for (const who of [OWNER, PREPARER, CLERK]) {
        expect((await attempt(who, `update public.benchmark_lines set gpr = 1 returning 1`)).rows, who).toHaveLength(0);
        expect((await attempt(who, `update public.benchmark_sets set notes = 'x' returning 1`)).rows, who).toHaveLength(0);
      }
    });

    it("only the Owner marks the set as checked, once, with who and when; its lines are then no longer corrected", async () => {
      for (const who of [PREPARER, CLERK, MARKETER]) await expect(as(who, `select public.verify_benchmark_set($1)`, [setId]), who).rejects.toThrow(/Only the Owner/);
      await as(OWNER, `select public.verify_benchmark_set($1)`, [setId]);
      const set = (await db.query(`select verified, verified_by, verified_at is not null as stamped from public.benchmark_sets where id = $1`, [setId])).rows[0];
      expect(set).toEqual({ verified: true, verified_by: OWNER, stamped: true });
      await expect(as(OWNER, `select public.verify_benchmark_set($1)`, [setId])).rejects.toThrow(/already marked/);
      await expect(correct(OWNER, hardware, [162, "42", "33.70", "1.13", "4.04"], "high", "Late fix")).rejects.toThrow(/already marked as checked/);
      const r = (await asAi({ connect: async () => Object.assign(db, { release() {} }) }, CLERK, true, (q) =>
        benchmarkCheck.run({ db: q, caller: { userId: CLERK } as AiCaller, today: TODAY, noteClient() {} }, { client: "TC-9971", year: 2025 }),
      )) as { benchmark: { setVerified: boolean }; limits: string[] };
      expect(r.benchmark.setVerified).toBe(true);
      expect(r.limits.join(" ")).not.toMatch(/Unverified/);
    });
  });
});
