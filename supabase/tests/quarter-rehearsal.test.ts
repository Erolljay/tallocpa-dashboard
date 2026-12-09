/**
 * A rehearsal of one client's quarter under the quarterly close (migrations 20270122000001
 * to 20270122000007), end to end, through the database functions the screens call, as the
 * people who use them: the preparer, the reviewer, the Owner and the client's user.
 *
 * Iloilo Trading Corp: a calendar-year, VAT-registered corporation with two employees that
 * withholds EWT on its purchases. The story is the firm's first quarter closed the new way
 * (October to December 2026), told one quarter earlier.
 *
 * Why July to September 2026. close_books_quarter compares the quarter's end with the real
 * clock (now() in Manila), and October to December 2026 has not ended on the day this was
 * written (1 December 2026). The clock is not faked here (december-rehearsal.test.ts does
 * that for the old monthly close). Instead this client's quarterly close starts one quarter
 * earlier (clients.quarterly_from = 2026-07-01, books from 1 July 2026), so the quarter
 * under rehearsal has ended: read July as October, August as November, September as
 * December. Everything else is as it will be for the fourth quarter.
 *
 * The walk:
 *   1. July: a sale on account, purchases with EWT, the payroll. No month lock. July's
 *      0619-E and 1601-C are prepared, reviewed and filed while July is open.
 *   2. After filing: July stays open for everything the two returns did not declare; a new
 *      purchase with EWT or payroll of July is refused, the declared purchase cannot be
 *      voided, and July cannot be locked on its own.
 *   3. A late July purchase with EWT is moved to August and lands in August's 0619-E.
 *   4. A late July payroll is loaded in August as a carried run: August's 1601-C declares
 *      it, its SSS is remitted for July.
 *   5. The Books change after a worksheet is saved: the return waits for the worksheet.
 *   6. What the client sees while the quarter is open.
 *   7. The quarterly returns wait for the close.
 *   8. The close: the checklist, the preparer asks, the reviewer closes, three months lock.
 *   9. The 2550Q and 1601-EQ from the closed quarter; the client's statements.
 *  10. A document of the closed quarter that arrives afterwards: refused with the next open
 *      month, or the Owner unlocks one month, which reopens the quarter until it is closed
 *      again.
 *
 * Left to december-rehearsal.test.ts, to keep this one on the close: billing and the
 * client's payment (this client pays the BIR itself, so the Owner's approval has no payment
 * to check), the income tax returns (1702Q, 1702-RT), eSubmission and the year-end entry.
 *
 * Copied from december-rehearsal.test.ts: the plumbing, the nightly job's filing rows and
 * the worksheet as the app computes and saves it.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client, types } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { templatePayload } from "../../src/lib/ledger/coa";
import { buildFilingRows, type ClientRow, type ObligationRow, type RuleRow } from "../../src/lib/filings/generate";
import { moduleForForm } from "../../src/lib/returns/registry";
import { buildPriorFigures, flattenFigures, fromBooksRow, monthOf, taxableYearStart, type BooksSourceRow } from "../../src/lib/returns/source";
import type { WorksheetContext, WorksheetResult } from "../../src/lib/returns/types";
import { toCentavos } from "../../src/lib/returns/money";
import { employeeFromRow, itemFromRow, priorEmployerFromRow, storedMonthsFromRows, toEntries } from "../../src/lib/payroll/rows";
import { carriedPeriodEnd, LATE_REASONS } from "../../src/lib/payroll/periods";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "quarter_rehearsal_test";

const OWNER = "00000000-0000-0000-0000-00000000e001";
const PREPARER = "00000000-0000-0000-0000-00000000e002";
const REVIEWER = "00000000-0000-0000-0000-00000000e003";
const CLIENT_USER = "00000000-0000-0000-0000-00000000e004";

const MOLO = "111-222-333-00000"; // customer on account
const SUPPLY = "444-555-666-00000"; // goods supplier, EWT 1% (WC158)
const REALTY = "222-333-444-00000"; // landlord, EWT 5% (WC100)
const JARO = "555-666-777-00000"; // cash customer

const JUL = "2026-07-01";
const AUG = "2026-08-01";
const SEP = "2026-09-01";
const QUARTER = "2026-07-01";
const CHECKLIST = ["bank_reconciliation", "tie_outs", "review_notes", "depreciation", "accruals_prepayments", "inventory", "cwt_2307_received"];

type Row = Record<string, unknown>;

describe.skipIf(!url)("Quarter rehearsal: one client's quarter under the quarterly close, end to end", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let today: string;
  const acct: Record<string, string> = {};
  const code: Record<string, string> = {};
  const item: Record<string, string> = {};
  const emp: Record<string, string> = {};
  const filing: Record<string, string> = {};
  const doc: Record<string, string> = {};
  const inv: Record<string, string> = {};

  // ---------------------------------------------------------------------------
  // Plumbing (as december-rehearsal.test.ts).
  // ---------------------------------------------------------------------------

  async function as<T = Row>(user: string, sql: string, params: unknown[] = []): Promise<T[]> {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query("set local role authenticated");
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r.rows as T[];
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const one = async <T = Row>(user: string, sql: string, params: unknown[] = []) => (await as<T>(user, sql, params))[0];
  const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as T[];

  /** The nightly job: filing instances for the obligations, with the job's own code. */
  async function generateFilings(day: string) {
    const obligations = await q<ObligationRow>(`select id, client_id, form, frequency, start_date::text, end_date::text from public.obligations`);
    const clients = await q<ClientRow>(`select id, status, fiscal_year_end_month, filing_channel, efps_group from public.clients`);
    const rules = await q<RuleRow>(
      `select id, form, frequency, period_filter, due, channel, efps_group, effective_from::text, effective_to::text, calendar_year from public.deadline_rules`,
    );
    const holidays = (await q<{ date: string }>(`select date::text from public.holidays`)).map((h) => h.date);
    const { rows } = buildFilingRows({ obligations, clients, rules, holidays, today: day });
    for (const r of rows) {
      await db.query(
        `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (obligation_id, period_end, amendment_no) do nothing`,
        [r.obligation_id, r.client_id, r.form, r.period_label, r.period_start, r.period_end, r.rule_id, r.statutory_due_date, r.due_date],
      );
    }
    for (const r of await q<{ id: string; form: string; period_end: string }>(`select id, form, period_end::text from public.filing_instances where client_id = $1`, [client])) {
      filing[`${r.form} ${r.period_end}`] = r.id;
    }
  }

  const step = async (user: string, f: string, action: string, data: object = {}, note: string | null = null) =>
    one<{ status: string }>(user, `select (x).status from public.advance_filing($1, $2, $3, $4::jsonb) as x`, [f, action, note, JSON.stringify(data)]);
  const statusOf = async (f: string) => (await q<{ status: string }>(`select status from public.filing_instances where id = $1`, [f]))[0].status;
  const ready = async (f: string) => (await one<{ r: boolean }>(PREPARER, `select public.filing_books_ready($1) as r`, [f])).r;

  /** Stores the scanned copy in the return's folder (as the upload does) and records it. */
  async function attachFiledCopy(f: string) {
    const p = `${client}/${f}/${Math.random().toString(36).slice(2)}/filed.pdf`;
    await db.query(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [p]);
    return (await one<{ id: string }>(PREPARER, `select public.add_filing_file($1, 'filed_copy', $2, 'filed.pdf', 'application/pdf', 1000) as id`, [f, p])).id;
  }

  /** A return from its saved worksheet to Filed & paid: prepared, reviewed, approved by the client and the Owner, filed. */
  async function fileReturn(f: string, tax: number, filedOn: string) {
    expect(await step(PREPARER, f, "prepare", { tax_due: tax })).toEqual({ status: "prepared" });
    await expect(step(PREPARER, f, "review")).rejects.toThrow(/Only the client's reviewer/);
    expect(await step(REVIEWER, f, "review")).toEqual({ status: "reviewed" });
    expect(await step(CLIENT_USER, f, "client_approve")).toEqual({ status: "client_approved" });
    expect(await step(OWNER, f, "owner_approve")).toEqual({ status: "owner_approved" });
    await attachFiledCopy(f);
    expect(await step(PREPARER, f, "file", { filing_reference: `EB-${filedOn}`, filed_on: filedOn, payment_reference: `PAY-${filedOn}`, paid_on: filedOn })).toEqual({ status: "filed" });
  }

  /** The client uploads a document on the portal: the row, the file, then the confirmation. */
  async function send(docType: string, month: string, fileName: string) {
    const d = await one<{ id: string; storage_path: string }>(CLIENT_USER, `select id, storage_path from public.register_document($1, $2, $3, $4, 'image/jpeg', 2048)`, [client, docType, month, fileName]);
    await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [d.storage_path]);
    const confirmed = await one<{ status: string; source: string }>(CLIENT_USER, `select status, source from public.confirm_document($1)`, [d.id]);
    expect(confirmed).toEqual({ status: "received", source: "portal" });
    return d.id;
  }

  /** Staff approve a document's figures and post it to the Books, as the Inbox row does. */
  async function approveIntoBooks(d: string, fields: Record<string, string>, account: string | null, cash: string | null = null) {
    await as(PREPARER, `select public.approve_document($1, $2)`, [d, JSON.stringify(fields)]);
    return one<{ r: { invoice_id?: string; settlement_id?: string | null } }>(
      PREPARER, `select public.post_document_to_books($1, $2, $3, null) as r`, [d, account, cash],
    ).then((x) => x.r);
  }
  /** Approve and post in one step (the Inbox's "Approve"): refused with TL001 when the month is locked for it. */
  const approveAndPost = (user: string, d: string, fields: Record<string, string>, account: string) =>
    as(user, `select public.approve_and_post_document($1, $2, true, $3)`, [d, JSON.stringify(fields), account]);

  const save = (p: Record<string, unknown>) => one<{ id: string }>(PREPARER, `select public.save_book_invoice($1, $2) as id`, [client, JSON.stringify(p)]).then((r) => r.id);
  const pay = (p: Record<string, unknown>) => one<{ id: string }>(PREPARER, `select public.save_book_settlement($1, $2) as id`, [client, JSON.stringify(p)]).then((r) => r.id);
  const journal = (date: string) =>
    one<{ id: string }>(PREPARER, `select public.post_journal_entry($1, $2, 'Meals', null, $3) as id`, [
      client, date, JSON.stringify([{ account_id: acct.representation, debit: "100", credit: "0" }, { account_id: acct.cash_on_hand, debit: "0", credit: "100" }]),
    ]);
  const ewtPurchase = (date: string, reference: string, amount: string) =>
    save({ kind: "purchase", party_name: "Iloilo Supply Co", party_tin: SUPPLY, reference, issue_date: date, withholding_code_id: code.WC158, lines: [{ account_id: acct.purchases, amount, tax_code_id: code["IVAT12-OG"] }] });

  const line = (amounts: Record<string, string>) => Object.entries(amounts).map(([cat, amount]) => ({ item_id: item[cat], amount }));
  /** One month's payroll for the two employees, loaded by staff. */
  const loadPayroll = (month: string) =>
    as(PREPARER, `select public.save_payroll_month($1, $2, $3::jsonb)`, [client, month, JSON.stringify([
      { employee_id: emp.ana, lines: line({ basic: "30000", withholding_tax: "1030.05", sss_ee: "1350", phic_ee: "750", hdmf_ee: "200", sss_er: "2850", phic_er: "750", hdmf_er: "200" }) },
      { employee_id: emp.ben, lines: line({ basic: "15000", sss_ee: "675", phic_ee: "375", hdmf_ee: "200", sss_er: "1425", phic_er: "375", hdmf_er: "200" }) },
    ])]);
  /** The month's payroll posted to the Books. */
  async function postPayroll(month: string) {
    const run = (await one<{ r: Row }>(PREPARER, `select public.payroll_run($1, $2) as r`, [client, month])).r;
    expect(run).toMatchObject({ employees: 2, gross: 45000, tax_withheld: 1030.05, employer: 5800, net: 40419.95, problems: [] });
    return (await one<{ id: string }>(PREPARER, `select public.post_payroll($1, $2) as id`, [client, month])).id;
  }
  const remittance = async (kind: string, month: string) =>
    (await q<{ ee_share: string; er_share: string; employees: number; status: string }>(
      `select ee_share::text, er_share::text, employees, status from public.contribution_remittances where client_id = $1 and kind = $2 and period_month = $3`, [client, kind, month]))[0];

  /**
   * The worksheet, as src/lib/returns/load.ts builds it and the worksheet action saves it
   * (see december-rehearsal.test.ts). Returns the figures in pesos.
   */
  async function worksheet(f: string): Promise<{ result: WorksheetResult; figures: Record<string, number> }> {
    const fi = await one<Row>(PREPARER,
      `select f.id, f.client_id, f.form, f.period_label, f.period_start::text, f.period_end::text, f.due_date::text, r.calendar_year,
              c.name, c.tin, c.rdo_code, c.registered_address, c.taxpayer_type, c.fiscal_year_end_month, c.income_tax_method
       from public.filing_instances f join public.clients c on c.id = f.client_id left join public.deadline_rules r on r.id = f.rule_id
       where f.id = $1`, [f]);
    const form = String(fi.form);
    const periodStart = String(fi.period_start);
    const periodEnd = String(fi.period_end);
    const mod = moduleForForm(form);
    if (!mod) throw new Error(`No worksheet for ${form}`);
    const yearStart = taxableYearStart(periodEnd, fi.calendar_year ? 12 : Number(fi.fiscal_year_end_month));
    const docsFrom = mod.documentScope === "year_to_date" ? yearStart : monthOf(periodStart);
    const books = await as<BooksSourceRow>(PREPARER, `select * from public.books_return_sources($1, $2)`, [f, docsFrom]);
    const vat = await as(PREPARER, `select id from public.obligations where client_id = $1 and form = '2550Q' and start_date <= $2 and (end_date is null or end_date >= $3)`, [client, periodEnd, periodStart]);
    const prior = await as<{ form: string; period_start: string; figures: Record<string, number> }>(PREPARER,
      `select fi.form, fi.period_start::text, w.figures from public.return_worksheets w join public.filing_instances fi on fi.id = w.filing_instance_id
       where w.client_id = $1 and w.filing_instance_id <> $2 and fi.period_start >= $3 and fi.period_end < $4`,
      [client, f, yearStart, mod.priorWithinPeriod ? periodEnd : periodStart]);
    const ctx: WorksheetContext = {
      client: {
        id: client, name: String(fi.name), tin: fi.tin as string | null, rdoCode: fi.rdo_code as string | null, registeredAddress: fi.registered_address as string | null,
        taxpayerType: fi.taxpayer_type as WorksheetContext["client"]["taxpayerType"], fiscalYearEndMonth: Number(fi.fiscal_year_end_month), vatRegistered: vat.length > 0,
        incomeTaxMethod: (fi.income_tax_method as WorksheetContext["client"]["incomeTaxMethod"]) ?? null,
      },
      filing: { id: f, form, periodLabel: String(fi.period_label), periodStart, periodEnd, dueDate: String(fi.due_date) },
      documents: books.map(fromBooksRow),
      inputs: {},
      priorFigures: buildPriorFigures(prior.map((p) => ({ form: p.form, periodStart: p.period_start, figures: p.figures }))),
      source: "books",
    };
    if (form === "2550Q") {
      const r = (await as<Row>(PREPARER, `select * from public.vat_carry_over($1)`, [f]))[0];
      ctx.vatCarryOver = r ? { periodLabel: String(r.period_label), filed: Boolean(r.filed), computed: Boolean(r.computed), excess: Number(r.excess) } : null;
    }
    if (form === "1601-EQ") {
      ctx.ewtRemittances = (await as<Row>(PREPARER, `select month::text, period_label, status, settled, computed, remitted from public.ewt_remittances($1)`, [f])).map((r) => ({
        month: String(r.month), periodLabel: r.period_label as string | null, status: r.status as string | null, settled: Boolean(r.settled), computed: Boolean(r.computed), remitted: Number(r.remitted),
      }));
    }
    if (form === "1601-C") {
      const year = Number(periodEnd.slice(0, 4));
      const through = periodEnd.slice(0, 7) + "-01";
      const employees = await as<Row>(PREPARER, `select * from public.employees where client_id = $1`, [client]);
      const items = (await as<Row>(PREPARER, `select * from public.payroll_items where client_id = $1`, [client])).map(itemFromRow);
      const entries = await as<Row>(PREPARER,
        `select e.employee_id, e.pay_month::text, e.adjustment, e.note,
                coalesce((select json_agg(json_build_object('item_id', l.item_id, 'amount', l.amount)) from public.payroll_entry_lines l where l.entry_id = e.id), '[]') as payroll_entry_lines
         from public.payroll_entries e where e.client_id = $1 and e.pay_month between $2 and $3`, [client, `${year}-01-01`, through]);
      const priorEmployers = await as<Row>(PREPARER, `select * from public.employee_prior_employers where client_id = $1 and year = $2`, [client, year]);
      ctx.payroll = {
        year, throughMonth: Number(periodEnd.slice(5, 7)),
        employees: employees.map(employeeFromRow), entries: toEntries(storedMonthsFromRows(entries), items), priorEmployers: priorEmployers.map(priorEmployerFromRow),
      };
      ctx.payslips = (await as<Row>(PREPARER, `select * from public.payslips($1, $2)`, [client, monthOf(periodStart)])).map((r) => ({
        employeeNo: r.employee_no as string | null, employeeName: String(r.employee_name), payPeriodEnd: r.pay_period_end ? String(r.pay_period_end).slice(0, 10) : null,
        gross: c(r.gross), sss: c(r.sss), philhealth: c(r.philhealth), pagibig: c(r.pagibig), tax: c(r.tax), otherDeductions: c(r.other_deductions), net: c(r.net),
      }));
    }
    const result = mod.compute(ctx);
    const figures = flattenFigures(result);
    await as(PREPARER,
      `insert into public.return_worksheets (filing_instance_id, client_id, inputs, result, figures, document_ids, computed_at, computed_by)
       values ($1, $2, '{}', $3, $4, $5, now(), $6)
       on conflict (filing_instance_id) do update set result = excluded.result, figures = excluded.figures, document_ids = excluded.document_ids, computed_at = now(), computed_by = excluded.computed_by`,
      [f, client, JSON.stringify(result), JSON.stringify(figures), result.documentIds, PREPARER]);
    return { result, figures: Object.fromEntries(Object.entries(figures).map(([k, v]) => [k, v / 100])) };
  }
  const c = (v: unknown) => toCentavos(v == null ? null : String(v)) ?? 0;
  function taxDue(figures: Record<string, number>): number {
    for (const k of ["total_remittance", "total_amount_payable", "total_amount_due"]) if (k in figures) return figures[k];
    throw new Error(`No tax due among ${Object.keys(figures).join(", ")}`);
  }

  const declared = (f: string) =>
    q<{ month: string; base: string; tax: string }>(`select month::text, base::text, tax::text from public.filing_items where filing_instance_id = $1 order by base`, [f]);
  const monthStatus = async (month: string) =>
    (await one<{ status: string }>(REVIEWER, `select status from public.books_month_status($1, 2026) where month = $2`, [client, month])).status;
  const quarterStatus = () =>
    one<{ status: string; months_locked: number; checks_done: number; waiting_documents: number }>(
      PREPARER, `select status, months_locked, checks_done, waiting_documents from public.books_quarter_status($1, '2026-01-01') where quarter_start = $2`, [client, QUARTER]);
  const openQuarter = (user: string) =>
    as<Row>(user, `select quarter_start::text, quarter_end::text, cutoff::text, close_target::text from public.client_open_quarter($1)`, [client]);
  const close = (user: string, quarter: string) => as(user, `select public.close_books_quarter($1, $2)`, [client, quarter]);
  const portalMonth = (month: string, end: string) =>
    as<Row>(CLIENT_USER, `select * from public.portal_trial_balance($1, $2, $3, 'monthly')`, [client, month, end]);

  // ---------------------------------------------------------------------------
  // The firm and the client, with books from 1 July 2026.
  // ---------------------------------------------------------------------------
  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    // Dates come back as text, as PostgREST gives them to the app.
    db = new Client({
      connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`),
      types: { getTypeParser: ((oid: number, format?: "text" | "binary") => (oid === 1082 ? (v: string) => v : types.getTypeParser(oid, format))) as typeof types.getTypeParser },
    });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    for (const f of readdirSync(path.join(root, "migrations")).sort()) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    await db.query(read("seed.sql"));
    today = (await q<{ d: string }>(`select (now() at time zone 'Asia/Manila')::date::text as d`))[0].d;

    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4)`, [OWNER, PREPARER, REVIEWER, CLIENT_USER]);
    const brand = (await q<{ id: string }>(`select id from public.brands where code = 'TC'`))[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    client = (await q<{ id: string }>(
      `insert into public.clients (brand_id, code, name, taxpayer_type, tin, rdo_code, registered_address, status)
       values ($1, 'TC-9961', 'Iloilo Trading Corp', 'corporation', '123-456-789-00000', '074', 'Iznart St, Iloilo City', 'active') returning id`, [brand]))[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [client, PREPARER, REVIEWER]);
    // The quarterly close starts one quarter early for this client, so the quarter under rehearsal has ended (see the header).
    await db.query(`update public.clients set quarterly_from = $2 where id = $1`, [client, QUARTER]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name, is_primary) values ($1, $2, 'Rosa Iloilo', true)`, [CLIENT_USER, client]);
    for (const [form, frequency] of [["2550Q", "quarterly"], ["0619-E", "monthly"], ["1601-EQ", "quarterly"], ["1601-C", "monthly"]]) {
      await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, $2, $3, '2026-07-01')`, [client, form, frequency]);
    }
    for (const [tin, name] of [[MOLO, "Molo Builders Inc"], [SUPPLY, "Iloilo Supply Co"], [REALTY, "Sta. Barbara Realty Corp"], [JARO, "Jaro Hardware"]]) {
      await db.query(`insert into public.parties (tin, registered_name) values ($1, $2)`, [tin.slice(0, 11), name]);
    }

    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-07-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of await q<{ id: string; template_key: string }>(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])) acct[r.template_key] = r.id;
    for (const r of await q<{ id: string; code: string }>(`select id, code from public.tax_codes`)) code[r.code] = r.id;
    await as(PREPARER, `select public.ensure_payroll_items($1)`, [client]);
    for (const r of await q<{ id: string; bir_category: string }>(`select id, bir_category from public.payroll_items where client_id = $1`, [client])) item[r.bir_category] = r.id;
    emp.ana = (await q<{ id: string }>(`insert into public.employees (client_id, last_name, first_name, tin, hire_date) values ($1, 'Santos', 'Ana', '301-222-333', '2024-01-15') returning id`, [client]))[0].id;
    emp.ben = (await q<{ id: string }>(`insert into public.employees (client_id, last_name, first_name, tin, hire_date) values ($1, 'Reyes', 'Ben', '302-222-333', '2025-06-01') returning id`, [client]))[0].id;
    // The firm prepares this client's SSS, PhilHealth and Pag-IBIG remittances.
    await as(OWNER, `select public.set_handles_contributions($1, true)`, [client]);
    // The nightly job on a day of each month since the books started: it makes the returns that come due around that day.
    for (const day of ["2026-08-03", "2026-09-03", "2026-10-05", today]) await generateFilings(day);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  // ---------------------------------------------------------------------------
  // 1. July (read: October).
  // ---------------------------------------------------------------------------
  describe("1. July: the first month, kept with no month lock", () => {
    it("has the quarter's returns: a 0619-E for July and August, a 1601-C for each month, the 2550Q and the 1601-EQ", async () => {
      const rows = await q<{ form: string; period_label: string }>(
        `select form, period_label from public.filing_instances where client_id = $1 and period_end <= '2026-09-30' order by period_end, form`, [client]);
      expect(rows.map((r) => `${r.form} ${r.period_label}`)).toEqual([
        "0619-E 2026-07", "1601-C 2026-07",
        "0619-E 2026-08", "1601-C 2026-08",
        "1601-C 2026-09", "1601-EQ FY2026-Q3", "2550Q FY2026-Q3",
      ]);
    });

    it("books a sale on account and a purchase with EWT withheld", async () => {
      inv.jul_sale = await save({
        kind: "sales", party_name: "Molo Builders Inc", party_tin: MOLO, reference: "SI-0101", issue_date: "2026-07-12",
        lines: [{ account_id: acct.sales, amount: "200000", tax_code_id: code.OVAT12 }],
      });
      inv.jul_purchase = await save({
        kind: "purchase", party_name: "Iloilo Supply Co", party_tin: SUPPLY, reference: "INV-77", issue_date: "2026-07-15", withholding_code_id: code.WC158,
        lines: [{ account_id: acct.purchases, amount: "50000", tax_code_id: code["IVAT12-OG"] }],
      });
      expect(await one(PREPARER, `select withholding::text from public.book_invoice_list where id = $1`, [inv.jul_purchase])).toEqual({ withholding: "500.00" });
    });

    it("holds the 0619-E while a purchase of July waits in the Inbox, and no longer once it is approved", async () => {
      const f = filing["0619-E 2026-07-31"];
      expect(await ready(f)).toBe(true);
      doc.jul_rent = await send("purchase_receipt", JUL, "rent-jul.jpg");
      expect(await ready(f)).toBe(false);
      await expect(worksheet(f)).rejects.toThrow(/1 purchase of 2026-07 still in the Inbox/);
      await expect(step(PREPARER, f, "prepare", { tax_due: 500 })).rejects.toThrow(/1 purchase of 2026-07 still in the Inbox: approve or return it first/);
      const r = await approveIntoBooks(doc.jul_rent, {
        date: "2026-07-01", number: "BILL-07", party_tin: REALTY, party_name: "Sta. Barbara Realty Corp", vatable: "40000.00", vat: "4800.00", total: "44800.00",
        withholding: "2000.00", atc: "WC100", slp_category: "services", payment_terms: "charge",
      }, acct.rent);
      inv.jul_rent = r.invoice_id!;
      expect(await ready(f)).toBe(true);
    });

    it("holds the 1601-C until July's payroll is posted to the Books", async () => {
      const f = filing["1601-C 2026-07-31"];
      await loadPayroll(JUL);
      expect(await ready(f)).toBe(false);
      await expect(step(PREPARER, f, "prepare", { tax_due: 1030.05 })).rejects.toThrow(/The payroll of 2026-07 is not posted to the Books yet: post it first/);
      await postPayroll(JUL);
      expect(await ready(f)).toBe(true);
    });

    it("never asks for a month lock: July is open, and the quarterly returns are not ready", async () => {
      expect(await monthStatus(JUL)).toBe("open");
      expect(await ready(filing["2550Q 2026-09-30"])).toBe(false);
      expect(await ready(filing["1601-EQ 2026-09-30"])).toBe(false);
    });

    it("works out July's 0619-E and 1601-C from the open month and records what they declare", async () => {
      const e = await worksheet(filing["0619-E 2026-07-31"]);
      expect(e.result.errors).toEqual([]);
      // 1% of 50,000 (goods) and 5% of 40,000 (rent).
      expect(taxDue(e.figures)).toBe(2500);
      expect(await declared(filing["0619-E 2026-07-31"])).toEqual([
        { month: JUL, base: "40000.00", tax: "2000.00" },
        { month: JUL, base: "50000.00", tax: "500.00" },
      ]);
      const w = await worksheet(filing["1601-C 2026-07-31"]);
      expect(w.result.errors).toEqual([]);
      expect(taxDue(w.figures)).toBe(1030.05);
      // One row per payroll entry (Ana and Ben).
      expect(await declared(filing["1601-C 2026-07-31"])).toHaveLength(2);
    });

    it("prepares, reviews and files both returns while July is still open", async () => {
      await fileReturn(filing["0619-E 2026-07-31"], 2500, "2026-08-10");
      await fileReturn(filing["1601-C 2026-07-31"], 1030.05, "2026-08-10");
      expect(await statusOf(filing["0619-E 2026-07-31"])).toBe("filed");
      expect(await statusOf(filing["1601-C 2026-07-31"])).toBe("filed");
      expect(await monthStatus(JUL)).toBe("open");
      expect((await quarterStatus()).months_locked).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. After filing.
  // ---------------------------------------------------------------------------
  describe("2. After July's returns are filed", () => {
    it("still posts a sale and a manual journal dated in July", async () => {
      inv.jul_late_sale = await save({ kind: "sales", party_name: "Jaro Hardware", party_tin: JARO, reference: "SI-0103", issue_date: "2026-07-30", lines: [{ account_id: acct.sales, amount: "10000", tax_code_id: code.OVAT12 }] });
      expect(inv.jul_late_sale).toBeTruthy();
      expect((await journal("2026-07-31")).id).toBeTruthy();
    });

    it("still posts a purchase with no EWT dated in July", async () => {
      expect(await save({ kind: "purchase", party_name: "Sari-sari Store", reference: "OR-551", issue_date: "2026-07-29", lines: [{ account_id: acct.office_supplies, amount: "500", tax_code_id: code.NVP }] })).toBeTruthy();
    });

    it("refuses a new purchase with EWT dated in July: already filed", async () => {
      await expect(ewtPurchase("2026-07-28", "INV-80", "1000")).rejects.toThrow(/0619-E 2026-07 return is already approved by the Owner or filed: date this purchase in the next month/);
    });

    it("does not let the declared purchase be voided", async () => {
      await expect(as(PREPARER, `select public.void_book_invoice($1, 'Wrong supplier')`, [inv.jul_purchase])).rejects.toThrow(/declared on the 0619-E 2026-07 return: ask the Owner to send that return back, or amend it once filed/);
      expect(await declared(filing["0619-E 2026-07-31"])).toHaveLength(2);
    });

    it("does not take more payroll into July: its 1601-C is filed", async () => {
      await expect(as(PREPARER, `select public.save_payroll_month($1, $2, $3::jsonb)`, [client, JUL, JSON.stringify([
        { employee_id: emp.ben, pay_period_end: "2026-07-31", lines: line({ basic: "5000" }) },
      ])])).rejects.toThrow(/The 1601-C for July 2026 is approved by the Owner or filed: its payroll is locked/);
    });

    it("does not lock July on its own: it locks with its quarter", async () => {
      await expect(as(REVIEWER, `select public.lock_books_month($1, $2)`, [client, JUL])).rejects.toThrow(/July 2026 locks with its quarter: close the quarter instead/);
      expect(await monthStatus(JUL)).toBe("open");
    });
  });

  // ---------------------------------------------------------------------------
  // 3. The late purchase.
  // ---------------------------------------------------------------------------
  describe("3. A July purchase with EWT that arrives after the 0619-E is filed", () => {
    const fields = {
      date: "2026-07-28", number: "INV-88", party_tin: SUPPLY, party_name: "Iloilo Supply Co", vatable: "20000.00", vat: "2400.00", total: "22400.00",
      withholding: "200.00", atc: "WC158", slp_category: "other_goods", payment_terms: "charge",
    };

    it("is refused in July, with August offered as the next open month", async () => {
      doc.late_purchase = await send("purchase_receipt", JUL, "INV-88.jpg");
      const err = await approveAndPost(PREPARER, doc.late_purchase, fields, acct.purchases).catch((e) => e);
      expect(err).toMatchObject({ code: "TL001", hint: AUG, detail: "reviewer_redates" });
      expect(String(err.message)).toMatch(/July 2026 is locked \(0619-E 2026-07 filed\)/);
    });

    it("is moved to August by the reviewer", async () => {
      await expect(as(PREPARER, `select public.defer_document($1, $2, 'Sent late by the client')`, [doc.late_purchase, AUG])).rejects.toThrow(/Only the client's reviewer or the Owner/);
      const moved = await one(REVIEWER, `select document_month::text, deferred_from::text from public.defer_document($1, $2, 'Sent late by the client')`, [doc.late_purchase, AUG]);
      expect(moved).toEqual({ document_month: AUG, deferred_from: JUL });
    });

    it("is posted on 1 August and lands in the figures of August's 0619-E, not July's", async () => {
      const r = await approveIntoBooks(doc.late_purchase, fields, acct.purchases);
      inv.late_purchase = r.invoice_id!;
      expect(await one(PREPARER, `select issue_date::text, withholding::text from public.book_invoice_list where id = $1`, [inv.late_purchase])).toEqual({ issue_date: AUG, withholding: "200.00" });
      const august = await as(PREPARER, `select reference, month::text, withholding::text from public.books_return_sources($1) where withholding > 0`, [filing["0619-E 2026-08-31"]]);
      expect(august).toEqual([{ reference: "INV-88", month: AUG, withholding: "200.00" }]);
      expect(await declared(filing["0619-E 2026-07-31"])).toHaveLength(2);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. The late payroll.
  // ---------------------------------------------------------------------------
  describe("4. A July payroll that arrives after the 1601-C is filed", () => {
    const carriedEnd = carriedPeriodEnd(AUG, JUL);
    const postCarried = () => one<{ id: string }>(PREPARER, `select public.post_payroll($1, $2, $3) as id`, [client, AUG, carriedEnd]).then((r) => r.id);
    let carriedEntry: string;

    it("is loaded in August as a run of its own, carried from July", async () => {
      expect(carriedEnd).toBe("2026-08-08");
      // Ben's July overtime, sent late by the client.
      await as(PREPARER, `select public.save_payroll_month($1, $2, $3::jsonb)`, [client, AUG, JSON.stringify([
        { employee_id: emp.ben, pay_period_end: carriedEnd, carried_from: JUL, carried_reason: LATE_REASONS[0], lines: line({ basic: "5000", withholding_tax: "100", sss_ee: "225", sss_er: "475" }) },
      ])]);
      carriedEntry = await postCarried();
      expect(await q(`select pay_month::text, pay_period_end::text, carried_from::text from public.payroll_entries where client_id = $1 and carried_from is not null`, [client]))
        .toEqual([{ pay_month: AUG, pay_period_end: carriedEnd, carried_from: JUL }]);
    });

    it("has its SSS contribution remitted for July, not for August", async () => {
      // July's own payroll (1,350 + 675 and 2,850 + 1,425) plus the late run (225 and 475).
      expect(await remittance("sss", JUL)).toMatchObject({ ee_share: "2250.00", er_share: "4750.00", employees: 2 });
      expect(await remittance("sss", AUG)).toBeUndefined();
    });

    it("stays in place when August's own payroll is loaded for the whole month", async () => {
      await loadPayroll(AUG);
      expect(await q(`select count(*)::int as n from public.payroll_entries where client_id = $1 and pay_month = $2`, [client, AUG])).toEqual([{ n: 3 }]);
      expect(await ready(filing["1601-C 2026-08-31"])).toBe(false);
    });

    // SUSPECTED BUG (post_payroll, 20261125000010_payroll_books.sql; not changed by 20270122000007/8).
    // The late run arrives first (early August) and is posted; at month end August's own whole-month
    // payroll cannot be posted: "Payroll runs of this month are already in the books; reverse them
    // first, or book the change by journal entry". That guard is about half-month runs the grid merges
    // into the month; a carried run is never merged (payroll_run and the whole-month save leave it
    // alone), so it should not count. Expected: this posts. When it does, drop `.fails` and the
    // reversal in the next test.
    it("lets August's own payroll be posted beside the late run (migration 20270122000011)", async () => {
      await postPayroll(AUG);
      expect(await remittance("sss", AUG)).toMatchObject({ ee_share: "2025.00", er_share: "4275.00", employees: 2 });
      expect(await remittance("sss", JUL)).toMatchObject({ ee_share: "2250.00", er_share: "4750.00", employees: 2 });
      const memo = (await db.query(`select memo from public.journal_entries where id = $1`, [carriedEntry])).rows[0].memo;
      expect(memo).toBe("Late payroll of July 2026, in August 2026");
    });

    it("is declared on August's 1601-C with August's own payroll", async () => {
      const f = filing["1601-C 2026-08-31"];
      expect(await ready(f)).toBe(true);
      const w = await worksheet(f);
      expect(w.result.errors).toEqual([]);
      expect(w.figures.total_compensation).toBe(50000);
      expect(taxDue(w.figures)).toBe(1130.05);
      expect(await declared(f)).toHaveLength(3);
      await fileReturn(f, 1130.05, "2026-09-10");
    });
  });

  // ---------------------------------------------------------------------------
  // 5. The Books change after the worksheet.
  // ---------------------------------------------------------------------------
  describe("5. August's 0619-E when the Books change after its worksheet is saved", () => {
    it("is worked out and prepared from the late July purchase", async () => {
      const f = filing["0619-E 2026-08-31"];
      const e = await worksheet(f);
      expect(taxDue(e.figures)).toBe(200);
      expect(await step(PREPARER, f, "prepare", { tax_due: 200 })).toEqual({ status: "prepared" });
    });

    it("cannot be reviewed once another purchase with EWT is posted in August", async () => {
      inv.aug_purchase = await ewtPurchase("2026-08-18", "INV-95", "10000");
      await expect(step(REVIEWER, filing["0619-E 2026-08-31"], "review")).rejects.toThrow(/Books changed since this return's worksheet was worked out: open the worksheet and work it out again/);
    });

    it("cannot be prepared again either until the worksheet is saved again", async () => {
      const f = filing["0619-E 2026-08-31"];
      expect(await step(REVIEWER, f, "kick_back", {}, "A purchase was added: work it out again")).toEqual({ status: "not_started" });
      await expect(step(PREPARER, f, "prepare", { tax_due: 300 })).rejects.toThrow(/Books changed since this return's worksheet was worked out/);
      const e = await worksheet(f);
      expect(taxDue(e.figures)).toBe(300);
      expect(await declared(f)).toEqual([{ month: AUG, base: "10000.00", tax: "100.00" }, { month: AUG, base: "20000.00", tax: "200.00" }]);
      await fileReturn(f, 300, "2026-09-10");
      expect(await monthStatus(AUG)).toBe("open");
    });
  });

  // ---------------------------------------------------------------------------
  // 6. The client's view.
  // ---------------------------------------------------------------------------
  describe("6. What the client sees while the quarter is open", () => {
    it("works in July to September 2026, with documents due on the 10th and the close aimed at the 15th", async () => {
      expect(await openQuarter(CLIENT_USER)).toEqual([{ quarter_start: "2026-07-01", quarter_end: "2026-09-30", cutoff: "2026-10-10", close_target: "2026-10-15" }]);
    });

    it("reads provisional statements of an open month, and no closed-books statements yet", async () => {
      const live = await as<{ template_key: string }>(CLIENT_USER, `select * from public.portal_trial_balance_live($1, $2, '2026-08-31')`, [client, AUG]);
      expect(live.length).toBeGreaterThan(0);
      await expect(portalMonth(AUG, "2026-08-31")).rejects.toThrow();
    });

    it("sees what it is about to owe: output VAT, input VAT and each month's withholding", async () => {
      const sale = await save({ kind: "sales", party_name: "Jaro Hardware", party_tin: JARO, reference: "SI-0104", issue_date: "2026-08-20", lines: [{ account_id: acct.sales, amount: "150000", tax_code_id: code.OVAT12 }] });
      await pay({ kind: "receipt", settle_date: "2026-08-20", cash_account_id: acct.cash_in_bank, reference: "OR-0104", allocations: [{ invoice_id: sale, amount: "168000" }] });
      const e = (await one<{ e: Row & { months: Row[] } }>(CLIENT_USER, `select public.portal_tax_estimates($1) as e`, [client])).e;
      // Output: 12% of 200,000 + 10,000 (July) + 150,000 (August). Input: 12% of 50,000 + 40,000 (July) + 20,000 (the late purchase, in August) + 10,000 (August).
      expect(e).toMatchObject({ quarter_start: "2026-07-01", quarter_end: "2026-09-30", vat: true, percentage_tax: false, output_vat: 43200, input_vat: 14400, pending_documents: 0 });
      expect(e.months).toEqual([
        expect.objectContaining({ month: JUL, ewt: 2500, ewt_filed: true, compensation: 1030.05, compensation_filed: true }),
        expect.objectContaining({ month: AUG, ewt: 300, ewt_filed: true, compensation: 1130.05, compensation_filed: true }),
        expect.objectContaining({ month: SEP, ewt: 0, ewt_filed: false, compensation: 0, compensation_filed: false }),
      ]);
    });

    it("reads its books of an open month, month by month", async () => {
      const books = (await one<{ b: { entries: Row[] } }>(CLIENT_USER, `select public.portal_book_entries($1, $2, '2026-08-31') as b`, [client, AUG])).b;
      expect(books.entries.length).toBeGreaterThan(0);
      expect((await as(CLIENT_USER, `select * from public.portal_book_openings($1, $2, '2026-08-31')`, [client, AUG])).length).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. The quarterly returns wait.
  // ---------------------------------------------------------------------------
  describe("7. The quarterly returns while the quarter is open", () => {
    it("books September: a sale on account, the rent with EWT, the payroll, and files its 1601-C", async () => {
      inv.sep_sale = await save({ kind: "sales", party_name: "Molo Builders Inc", party_tin: MOLO, reference: "SI-0105", issue_date: "2026-09-14", lines: [{ account_id: acct.sales, amount: "100000", tax_code_id: code.OVAT12 }] });
      inv.sep_rent = await save({
        kind: "purchase", party_name: "Sta. Barbara Realty Corp", party_tin: REALTY, reference: "BILL-09", issue_date: "2026-09-01", withholding_code_id: code.WC100,
        lines: [{ account_id: acct.rent, amount: "40000", tax_code_id: code["IVAT12-S"] }],
      });
      await loadPayroll(SEP);
      await postPayroll(SEP);
      const w = await worksheet(filing["1601-C 2026-09-30"]);
      expect(taxDue(w.figures)).toBe(1030.05);
      await fileReturn(filing["1601-C 2026-09-30"], 1030.05, "2026-10-09");
    });

    it("cannot work out or prepare the 2550Q: its months are not locked", async () => {
      const f = filing["2550Q 2026-09-30"];
      expect(await ready(f)).toBe(false);
      await expect(worksheet(f)).rejects.toThrow(/The Books are not locked for .*: a return is worked out only from locked months/);
      await expect(step(PREPARER, f, "prepare", { tax_due: 1 })).rejects.toThrow(/The Books for this return's period are still open/);
    });

    it("cannot work out or prepare the 1601-EQ either", async () => {
      const f = filing["1601-EQ 2026-09-30"];
      expect(await ready(f)).toBe(false);
      await expect(worksheet(f)).rejects.toThrow(/The Books are not locked for/);
      await expect(step(PREPARER, f, "prepare", { tax_due: 1 })).rejects.toThrow(/The Books for this return's period are still open/);
    });
  });

  // ---------------------------------------------------------------------------
  // 8. The close.
  // ---------------------------------------------------------------------------
  describe("8. Closing the quarter", () => {
    it("is refused for a quarter that has not ended (the one today falls in)", async () => {
      await expect(close(REVIEWER, today)).rejects.toThrow(/has not ended yet/);
    });

    it("needs the seven steps of the checklist", async () => {
      expect(await quarterStatus()).toMatchObject({ status: "open", months_locked: 0, checks_done: 0, waiting_documents: 0 });
      await expect(close(REVIEWER, QUARTER)).rejects.toThrow(/7 steps of the quarter-close checklist are not done yet/);
      for (const i of CHECKLIST) {
        await as(PREPARER, `select public.set_quarter_close_check($1, $2, $3, $4)`, [client, QUARTER, i, i === "inventory" ? "not_applicable" : "done"]);
      }
      expect((await quarterStatus()).checks_done).toBe(7);
    });

    it("needs the Inbox of its months clear", async () => {
      const waiting = await send("sales_invoice", SEP, "SI-late.jpg");
      await expect(close(REVIEWER, QUARTER)).rejects.toThrow(/1 document of September 2026 is still in the Inbox/);
      await as(PREPARER, `select public.review_document($1, 'return', 'Not an invoice of this company')`, [waiting]);
      expect((await quarterStatus()).waiting_documents).toBe(0);
    });

    it("is asked for by the preparer and done by the reviewer", async () => {
      await as(PREPARER, `select public.request_books_quarter_close($1, $2)`, [client, QUARTER]);
      expect((await quarterStatus()).status).toBe("close_requested");
      await expect(close(PREPARER, QUARTER)).rejects.toThrow(/Only the client's reviewer or the Owner closes a quarter/);
      await close(REVIEWER, QUARTER);
      expect(await quarterStatus()).toMatchObject({ status: "closed", months_locked: 3 });
    });

    it("locks the three months in one step", async () => {
      for (const m of [JUL, AUG, SEP]) expect(await monthStatus(m)).toBe("locked");
      await expect(save({ kind: "sales", party_name: "Late", issue_date: "2026-09-30", lines: [{ account_id: acct.sales, amount: "1" }] })).rejects.toThrow(/September 2026 is locked by the reviewer/);
      await expect(journal("2026-07-31")).rejects.toThrow(/locked/i);
    });

    it("moves the client on to October to December 2026", async () => {
      expect(await openQuarter(CLIENT_USER)).toEqual([{ quarter_start: "2026-10-01", quarter_end: "2026-12-31", cutoff: "2027-01-10", close_target: "2027-01-15" }]);
    });
  });

  // ---------------------------------------------------------------------------
  // 9. The quarterly returns.
  // ---------------------------------------------------------------------------
  const due: Record<string, number> = {};

  describe("9. After the close: the quarterly returns and the client's statements", () => {
    it("2550Q: output VAT on the quarter's sales less input VAT on its purchases", async () => {
      const f = filing["2550Q 2026-09-30"];
      expect(await ready(f)).toBe(true);
      const w = await worksheet(f);
      expect(w.result.errors).toEqual([]);
      // Output 12% of 460,000; input 12% of 160,000 (the purchase from a non-VAT store carries none).
      due["2550Q"] = taxDue(w.figures);
      expect(due["2550Q"]).toBe(55200 - 19200);
    });

    it("1601-EQ: the quarter's EWT less the 0619-E of July and August", async () => {
      const f = filing["1601-EQ 2026-09-30"];
      expect(await ready(f)).toBe(true);
      const remitted = await as(PREPARER, `select month::text, status, (remitted / 100.0)::numeric(18, 2)::text as remitted from public.ewt_remittances($1) order by month`, [f]);
      expect(remitted).toEqual([{ month: JUL, status: "filed", remitted: "2500.00" }, { month: AUG, status: "filed", remitted: "300.00" }]);
      const w = await worksheet(f);
      expect(w.result.errors).toEqual([]);
      // EWT 2,500 (July) + 300 (August) + 2,000 (September's rent), less the 2,800 remitted with the two 0619-E.
      due["1601-EQ"] = taxDue(w.figures);
      expect(due["1601-EQ"]).toBe(2000);
    });

    it("holds the closed quarter's statements for the quarterly returns only, never the monthly ones", async () => {
      for (const form of ["2550Q", "1601-EQ"]) {
        const f = filing[`${form} 2026-09-30`];
        expect(await step(PREPARER, f, "prepare", { tax_due: due[form] })).toEqual({ status: "prepared" });
        expect(await step(REVIEWER, f, "review")).toEqual({ status: "reviewed" });
      }
      const holds = (await one<{ h: Row[] }>(CLIENT_USER, `select public.portal_books($1) -> 'statement_holds' as h`, [client])).h;
      expect([...new Set(holds.map((h) => String(h.form)))].sort()).toEqual(["1601-EQ", "2550Q"]);
      expect(holds).toHaveLength(6);
      await expect(portalMonth(JUL, "2026-07-31")).rejects.toThrow(/statements for July 2026 wait for your approval/);
    });

    it("serves the statements of each month once the client approves the 2550Q and the 1601-EQ", async () => {
      expect(await step(CLIENT_USER, filing["2550Q 2026-09-30"], "client_approve")).toEqual({ status: "client_approved" });
      await expect(portalMonth(SEP, "2026-09-30")).rejects.toThrow(/wait for your approval/);
      expect(await step(CLIENT_USER, filing["1601-EQ 2026-09-30"], "client_approve")).toEqual({ status: "client_approved" });
      for (const [from, to] of [[JUL, "2026-07-31"], [AUG, "2026-08-31"], [SEP, "2026-09-30"]]) {
        expect((await portalMonth(from, to)).length).toBeGreaterThan(0);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 10. A document of the closed quarter.
  // ---------------------------------------------------------------------------
  describe("10. A document dated in the closed quarter that arrives afterwards", () => {
    const fields = { date: "2026-08-25", number: "SI-0110", party_tin: JARO, party_name: "Jaro Hardware", vatable: "30000.00", vat: "3600.00", total: "33600.00", payment_terms: "charge" };

    it("is accepted on the portal, and refused in August with October offered as the next open month", async () => {
      doc.late_sale = await send("sales_invoice", AUG, "SI-0110.jpg");
      const err = await approveAndPost(PREPARER, doc.late_sale, fields, acct.sales).catch((e) => e);
      expect(err).toMatchObject({ code: "TL001", hint: "2026-10-01", detail: "reviewer_redates" });
      expect(String(err.message)).toMatch(/August 2026 is locked \(locked by the reviewer\)/);
      // The reviewer is offered the move itself.
      expect(await approveAndPost(REVIEWER, doc.late_sale, fields, acct.sales).catch((e) => e)).toMatchObject({ code: "TL001", hint: "2026-10-01", detail: "can_redate" });
    });

    it("reopens the quarter when the Owner unlocks August, and only August", async () => {
      await as(OWNER, `select public.request_books_unlock($1, $2, 'Missed sales invoice SI-0110')`, [client, AUG]);
      expect(await quarterStatus()).toMatchObject({ status: "reopened", months_locked: 2 });
      expect(await monthStatus(AUG)).not.toBe("locked");
      await expect(save({ kind: "sales", party_name: "Late", issue_date: "2026-09-30", lines: [{ account_id: acct.sales, amount: "1" }] })).rejects.toThrow(/locked/i);
      // The client stays in the next quarter.
      expect((await openQuarter(CLIENT_USER))[0]).toMatchObject({ quarter_start: "2026-10-01" });
    });

    it("sends the quarterly returns back to be prepared again; the filed monthly returns are untouched", async () => {
      expect(await statusOf(filing["2550Q 2026-09-30"])).toBe("not_started");
      expect(await statusOf(filing["1601-EQ 2026-09-30"])).toBe("not_started");
      expect(await statusOf(filing["0619-E 2026-08-31"])).toBe("filed");
      expect(await statusOf(filing["1601-C 2026-08-31"])).toBe("filed");
      await expect(portalMonth(AUG, "2026-08-31")).rejects.toThrow();
    });

    it("takes the document into August, then is closed again by the reviewer", async () => {
      const r = await approveIntoBooks(doc.late_sale, fields, acct.sales);
      expect(await one(PREPARER, `select issue_date::text from public.book_invoice_list where id = $1`, [r.invoice_id])).toEqual({ issue_date: "2026-08-25" });
      await close(REVIEWER, QUARTER);
      expect(await quarterStatus()).toMatchObject({ status: "closed", months_locked: 3 });
      expect(await monthStatus(AUG)).toBe("locked");
    });

    it("gives a 2550Q that includes the late sale once it is worked out again", async () => {
      const w = await worksheet(filing["2550Q 2026-09-30"]);
      expect(w.result.errors).toEqual([]);
      expect(taxDue(w.figures)).toBe(55200 + 3600 - 19200);
    });
  });
});
