/**
 * Portal payment lock (migration 20270210000001; Owner, 26 December 2026): while a bill is
 * past due, the client's portal holds the filed returns' copies and the finished financial
 * statements, in the database and not only on the page. Everything else stays open, and
 * both open again as soon as the payment is verified. Every client here is made up.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { templatePayload } from "../../src/lib/ledger/coa";
import { buildQuarterView, composeTrialBalances, openQuarterColumns, quarterSegments, yearQuarters } from "../../src/lib/ledger/quarter-view";
import type { StatementRow } from "../../src/lib/ledger/statements";
import { toCentavos } from "../../src/lib/returns/money";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "portal_payment_lock_test";

const OWNER = "00000000-0000-0000-0000-000000001f01";
const PREPARER = "00000000-0000-0000-0000-000000001f02";
const REVIEWER = "00000000-0000-0000-0000-000000001f03";
const USER_A = "00000000-0000-0000-0000-000000001f04";
const USER_B = "00000000-0000-0000-0000-000000001f05";

describe.skipIf(!url)("portal payment lock", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let clientA: string;
  let clientB: string;
  let soa: string;
  let retainer: string;
  let filed: string;
  let reviewed: string;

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
  const count = async (user: string, sql: string, params: unknown[] = []) => (await as(user, `select count(*)::int as n from ${sql}`, params)).rows[0].n as number;
  const switches = (filedReturns: boolean, statements: boolean) => as(OWNER, `select public.set_portal_payment_lock($1, $2)`, [filedReturns, statements]);
  /** Sets the statement's due date, days from today in Manila. */
  const dueIn = (days: number) => db.query(`update public.soas set due_on = private.manila_today() + $2::int where id = $1`, [soa, days]);
  /** The Owner's check on each bill (20270209000001), where that migration is in. */
  const hasCheck = async () => (await db.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'client_dues' and column_name = 'checked_at'`)).rows.length > 0;
  const lock = async (user = USER_A, client = clientA) => (await as(user, `select public.portal_payment_lock($1) as l`, [client])).rows[0].l as Record<string, unknown>;

  const copies = (user = USER_A) => count(user, `public.filing_files where client_id = $1`, [clientA]);
  const objects = (user = USER_A) => count(user, `storage.objects where bucket_id = 'filing-files'`);
  const oldCopies = (user = USER_A) => count(user, `public.documents where client_id = $1 and doc_type in ('filed_return', 'payment_proof')`, [clientA]);
  const oldObjects = (user = USER_A) => count(user, `storage.objects where bucket_id = 'documents' and name like '%/filed/%'`);
  const reports = (user = USER_A) => count(user, `public.client_reports where client_id = $1`, [clientA]);
  const closed = (user = USER_A) => as(user, `select * from public.portal_trial_balance($1, '2026-07-01', '2026-09-30', 'quarterly')`, [clientA]);
  const live = async (user: string, from: string, to: string) =>
    (await as(user, `select code, name, type, fs_line, opening::text, debit::text, credit::text, closing::text from public.portal_trial_balance_live($1, $2, $3)`, [clientA, from, to])).rows;

  async function expectOpen() {
    expect(await copies()).toBe(2);
    expect(await objects()).toBe(2);
    expect(await oldCopies()).toBe(2);
    expect(await oldObjects()).toBe(2);
    expect(await reports()).toBe(1);
    expect((await closed()).rows.length).toBeGreaterThan(0);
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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4), ($5)`, [OWNER, PREPARER, REVIEWER, USER_A, USER_B]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    const add = async (code: string, name: string, user: string) => {
      const id = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, quarterly_from) values ($1, $2, $3, 'corporation', '2026-07-01') returning id`, [brand, code, name])).rows[0].id;
      await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [id, PREPARER, REVIEWER]);
      await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Contact')`, [user, id]);
      return id as string;
    };
    clientA = await add("TC-9951", "Molo Bakery", USER_A);
    clientB = await add("TC-9952", "Jaro Hardware", USER_B);

    // Books from July: the quarter July to September is closed, October to December is open.
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-07-01', $2)`, [clientA, JSON.stringify(templatePayload("stock_corporation"))]);
    const sales = (await db.query(`select id from public.ledger_accounts where client_id = $1 and template_key = 'sales'`, [clientA])).rows[0].id;
    for (const [date, amount] of [["2026-07-10", "1000"], ["2026-09-10", "2000"], ["2026-10-10", "400"], ["2026-11-10", "50"]]) {
      await as(PREPARER, `select public.save_book_invoice($1, $2)`, [clientA, JSON.stringify({ kind: "sales", party_name: "Walk-in", issue_date: date, lines: [{ account_id: sales, amount }] })]);
    }
    await db.query(`insert into public.books_month_locks (client_id, month, locked_by) select $1, m::date, $2 from generate_series('2026-07-01'::date, '2026-09-01', interval '1 month') m`, [clientA, REVIEWER]);
    await db.query(`insert into public.books_quarter_closes (client_id, quarter_start, quarter_end, closed_by, closed_at) values ($1, '2026-07-01', '2026-09-30', $2, now())`, [clientA, REVIEWER]);
    await db.query(`insert into public.client_reports (client_id, kind, period_start, period_end, statements, note) values ($1, 'quarterly', '2026-07-01', '2026-09-30', '{}', 'Your third quarter')`, [clientA]);

    // One filed return with its copies (and older ones kept as documents), one waiting for the client.
    const ob = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '1601-C', 'monthly', '2026-01-01') returning id`, [clientA])).rows[0].id;
    const filing = async (label: string, start: string, end: string, status: string) =>
      (await db.query(
        `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, status, tax_due)
         values ($1, $2, '1601-C', $3, $4, $5, '1601C', $5::date + 10, $5::date + 10, $6, 100) returning id`, [ob, clientA, label, start, end, status])).rows[0].id as string;
    filed = await filing("2026-10", "2026-10-01", "2026-10-31", "filed");
    reviewed = await filing("2026-11", "2026-11-01", "2026-11-30", "reviewed");
    for (const kind of ["filed_copy", "validation_report"]) {
      const p = `${clientA}/${filed}/${kind}.pdf`;
      await db.query(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [p]);
      await db.query(`insert into public.filing_files (filing_instance_id, client_id, kind, file_name, mime_type, size_bytes, storage_path) values ($1, $2, $3, 'f.pdf', 'application/pdf', 1, $4)`, [filed, clientA, kind, p]);
    }
    for (const [type, folder] of [["filed_return", "filed"], ["payment_proof", "filed"], ["sales_invoice", "own"]]) {
      const p = `${clientA}/${folder}/${type}.pdf`;
      await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [p]);
      await db.query(
        `insert into public.documents (client_id, source, period, document_month, doc_type, status, file_name, mime_type, size_bytes, storage_path, filing_instance_id, uploaded_by) values ($1, 'staff', '2026-10-01', '2026-10-01', $2, 'received', 'f.pdf', 'application/pdf', 1, $3, $4, $5)`,
        [clientA, type, p, type === "sales_invoice" ? null : filed, PREPARER],
      );
    }

    // One statement with one retainer.
    soa = (await db.query(`insert into public.soas (client_id, billing_date, reference, due_on) values ($1, '2026-11-01', 'TC-9951-2026-11', '2026-11-06') returning id`, [clientA])).rows[0].id;
    retainer = (await db.query(`insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on, period_month) values ($1, $2, 'retainer', 'Monthly retainer', 3000, '2026-11-06', '2026-11-01') returning id`, [clientA, soa])).rows[0].id;
    if (await hasCheck()) await db.query(`update public.soas set released_at = now() where id = $1`, [soa]);
  });

  // Each test starts with the bill unpaid and past due, and both switches on.
  beforeEach(async () => {
    await db.query(`delete from public.payment_proofs`);
    await db.query(`delete from public.client_deposits`);
    await db.query(`delete from public.portal_lock_openings`);
    await db.query(`update public.client_dues set waived_at = null, waived_by = null, waive_reason = null, due_on = '2026-11-06' where id = $1`, [retainer]);
    if (await hasCheck()) await db.query(`update public.client_dues set checked_at = now() where id = $1`, [retainer]);
    await dueIn(-1);
    await switches(true, true);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("changes nothing until the Owner switches it on", async () => {
    await db.query(`update public.brands set portal_lock_filed_returns = default, portal_lock_statements = default`);
    await expectOpen();
    expect(await lock()).toMatchObject({ filed_returns: false, statements: false });
  });

  it("holds the filed returns' copies, in the rows and in storage", async () => {
    expect(await copies()).toBe(0);
    expect(await objects()).toBe(0);
    expect(await oldCopies()).toBe(0);
    expect(await oldObjects()).toBe(0);
  });

  it("holds the closed quarter's statements and the released reports", async () => {
    await expect(closed()).rejects.toThrow(/open once the past due bill is paid/);
    expect(await reports()).toBe(0);
  });

  it("tells the client which bill it is", async () => {
    const l = await lock();
    expect(l).toMatchObject({ filed_returns: true, statements: true, statement_id: soa, reference: "TC-9951-2026-11", checking: false });
    expect(Number(l.past_due)).toBe(3000);
    expect(l.open_until).toBeUndefined();
  });

  it("locks nothing for a bill issued but not yet due, through its due date", async () => {
    await dueIn(5);
    await expectOpen();
    await dueIn(0);
    await expectOpen();
    expect(await lock()).toMatchObject({ filed_returns: false, statements: false, statement_id: null });
    // An item with a later due date of its own is not past due with its statement.
    await dueIn(-1);
    await db.query(`update public.client_dues set due_on = private.manila_today() + 3 where id = $1`, [retainer]);
    await expectOpen();
  });

  it("locks nothing for a charge not billed yet", async () => {
    await db.query(`update public.client_dues set soa_id = null where id = $1`, [retainer]);
    await expectOpen();
    await db.query(`update public.client_dues set soa_id = $2 where id = $1`, [retainer, soa]);
  });

  it("opens as soon as the Owner verifies the payment, and not on the proof alone", async () => {
    const proofPath = `${clientA}/${soa}/proof.jpg`;
    await db.query(`insert into storage.objects (bucket_id, name) values ('payment-proofs', $1) on conflict do nothing`, [proofPath]);
    const account = (await db.query(`select a.id from public.brand_payment_accounts a join public.clients c on c.brand_id = a.brand_id where c.id = $1 and a.active limit 1`, [clientA])).rows[0]?.id ?? null;
    const proof = (await as(USER_A, `select public.submit_payment_proof($1, $2, 'proof.jpg', 'image/jpeg', 3000, private.manila_today(), $3, 'REF1') as id`, [soa, proofPath, account])).rows[0].id;
    expect(await copies()).toBe(0);
    expect(await lock()).toMatchObject({ filed_returns: true, checking: true });
    await as(OWNER, `select public.verify_payment_proof($1, null, null, null, $2)`, [proof, [retainer]]);
    await expectOpen();
    expect(await lock()).toMatchObject({ filed_returns: false, statements: false, checking: false });
  });

  it("stays while the bill is only partly paid, and opens when it is waived or covered by credit", async () => {
    const pay = (amount: number, ids: string[]) => as(OWNER, `select public.record_deposit($1, private.manila_today(), $2, null, 'REF', null, null, $3)`, [clientA, amount, ids]);
    await pay(1000, [retainer]);
    expect(await copies()).toBe(0);
    expect(Number((await lock()).past_due)).toBe(2000);
    // 2,000 of credit not matched to an item yet: the client paid.
    await pay(2000, []);
    await expectOpen();
    await db.query(`delete from public.client_deposits`);
    expect(await copies()).toBe(0);
    await as(OWNER, `select public.waive_due($1, 'Agreed')`, [retainer]);
    await expectOpen();
  });

  it("locks again when a payment is voided", async () => {
    const dep = (await as(OWNER, `select public.record_deposit($1, private.manila_today(), 3000, null, 'REF', null, null, $2) as id`, [clientA, [retainer]])).rows[0].id;
    await expectOpen();
    await as(OWNER, `select public.void_deposit($1, 'Bounced check')`, [dep]);
    expect(await copies()).toBe(0);
  });

  it("has a switch for each kind", async () => {
    await switches(false, true);
    expect(await copies()).toBe(2);
    expect(await objects()).toBe(2);
    expect(await reports()).toBe(0);
    await switches(true, false);
    expect(await copies()).toBe(0);
    expect(await reports()).toBe(1);
    expect((await closed()).rows.length).toBeGreaterThan(0);
  });

  it("leaves everything else open", async () => {
    // The return waiting for approval, and approving it; the list of what was filed.
    expect(await count(USER_A, `public.filing_instances where client_id = $1 and status = 'reviewed'`, [clientA])).toBe(1);
    expect(await count(USER_A, `public.filing_instances where client_id = $1 and status = 'filed'`, [clientA])).toBe(1);
    await as(USER_A, `select public.advance_filing($1, 'client_approve')`, [reviewed]);
    expect((await db.query(`select status from public.filing_instances where id = $1`, [reviewed])).rows[0].status).toBe("client_approved");
    // The bill, their own documents, Home, the loose-leaf books and the 2307s.
    expect(await count(USER_A, `public.soas where id = $1`, [soa])).toBe(1);
    expect(await count(USER_A, `public.due_balances where client_id = $1 and open_amount > 0`, [clientA])).toBe(1);
    expect(await count(USER_A, `public.documents where client_id = $1 and doc_type = 'sales_invoice'`, [clientA])).toBe(1);
    expect(await count(USER_A, `storage.objects where bucket_id = 'documents' and name like '%/own/%'`)).toBe(1);
    const home = (await as(USER_A, `select public.portal_books_summary($1, '2026-07-01', '2026-12-31') as s`, [clientA])).rows[0].s;
    expect(home.has_books).toBe(true);
    expect(home.months.length).toBeGreaterThan(0);
    expect((await as(USER_A, `select public.portal_book_entries($1, '2026-07-01', '2026-09-30') as d`, [clientA])).rows[0].d.entries).toHaveLength(2);
    expect((await as(USER_A, `select public.books_2307_data($1, '2026-07-01', '2026-09-30') as d`, [clientA])).rows[0].d.months).toHaveLength(3);
  });

  describe("the open quarter", () => {
    const rowsOf = (rows: Record<string, string>[]): StatementRow[] =>
      rows.map((r) => ({ code: r.code, name: r.name, fsLine: r.fs_line, opening: toCentavos(r.opening) ?? 0, debit: toCentavos(r.debit) ?? 0, credit: toCentavos(r.credit) ?? 0, closing: toCentavos(r.closing) ?? 0 }));

    it("stays visible, without the finished quarter's figures", async () => {
      const rows = await live(USER_A, "2026-11-01", "2026-11-30");
      const sales = rows.find((r) => r.name === "Sales")!;
      // October's 400 and November's 50; never July to September's 3,000.
      expect(sales).toMatchObject({ opening: "-400.00", debit: "0.00", credit: "50.00", closing: "-450.00" });
      // The earlier income is one total, and no balance sheet account shows an opening or a movement.
      expect(rows.filter((r) => r.name === "Income of earlier periods")).toEqual([
        { code: "", name: "Income of earlier periods", type: "revenue", fs_line: "revenue", opening: "-3000.00", debit: "0", credit: "0", closing: "-3000.00" },
      ]);
      const sheet = rows.filter((r) => ["asset", "liability", "equity"].includes(r.type));
      expect(sheet.some((r) => Number(r.closing) !== 0)).toBe(true);
      expect(sheet.every((r) => Number(r.opening) === 0 && Number(r.debit) === 0 && Number(r.credit) === 0)).toBe(true);
    });

    it("refuses a period that reaches back into a finished quarter", async () => {
      await expect(live(USER_A, "2026-07-01", "2026-09-30")).rejects.toThrow(/open once the past due bill is paid/);
      await expect(live(USER_A, "2026-09-01", "2026-10-31")).rejects.toThrow(/open once the past due bill is paid/);
      await expect(live(USER_A, "2026-07-01", "2026-12-31")).rejects.toThrow(/open once the past due bill is paid/);
    });

    it("shows as a table with only its own column, and the balance sheet still balances", async () => {
      const columns = openQuarterColumns(yearQuarters("2026-11", 12, "2026-07-01"), "2026-10-01");
      const quarters: (StatementRow[] | null)[] = [];
      for (const q of columns) {
        const parts: StatementRow[][] = [];
        for (const sg of quarterSegments(q, "2026-07-01")) parts.push(rowsOf(await live(USER_A, sg.from, sg.to)));
        quarters.push(parts.length ? composeTrialBalances(parts) : null);
      }
      const view = buildQuarterView({ columns, quarters, yearEndMonth: false, openOnly: true });
      expect(view.quarters.map((q) => q.shown)).toEqual([false, false, false, true]);
      const net = view.income.lines.find((l) => l.label === "NET INCOME (LOSS)")!;
      expect(net.amounts).toEqual([null, null, null, 45000, null]);
      expect(view.difference).toEqual([0, 0, 0, 0, 0]);
      expect(view.position.lines.find((l) => l.label === "Income of earlier periods")?.amounts).toEqual([null, null, null, 300000, 300000]);
    });

    it("shows in full when nothing is past due, and to staff", async () => {
      expect((await live(REVIEWER, "2026-07-01", "2026-09-30")).find((r) => r.name === "Sales")?.closing).toBe("-3000.00");
      await dueIn(3);
      expect((await live(USER_A, "2026-07-01", "2026-09-30")).find((r) => r.name === "Sales")?.closing).toBe("-3000.00");
    });
  });

  it("never applies to staff, nor to another business", async () => {
    expect(await copies(PREPARER)).toBe(2);
    expect(await objects(REVIEWER)).toBe(2);
    expect(await reports(OWNER)).toBe(1);
    expect((await closed(REVIEWER)).rows.length).toBeGreaterThan(0);
    expect(await lock(USER_B, clientB)).toMatchObject({ filed_returns: false, statements: false });
    await expect(lock(USER_B, clientA)).rejects.toThrow(/Client not found/);
    await expect(lock(PREPARER, clientA)).rejects.toThrow(/Client not found/);
    // A contact of both businesses: only the one that owes is held.
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Contact')`, [USER_A, clientB]);
    expect((await as(USER_A, `select private.portal_locked_client_ids('statements') as ids`)).rows[0].ids).toEqual([clientA]);
    await db.query(`delete from public.client_users where user_id = $1 and client_id = $2`, [USER_A, clientB]);
  });

  it("lets the Owner open one client by hand, until a date", async () => {
    await as(OWNER, `select public.open_portal_lock($1, private.manila_today(), 'Needs the return for a bank loan')`, [clientA]);
    await expectOpen();
    expect(await lock(OWNER)).toMatchObject({ filed_returns: false, reason: "Needs the return for a bank loan" });
    // The client does not see the reason.
    expect((await lock()).reason).toBeUndefined();
    await db.query(`update public.portal_lock_openings set open_until = private.manila_today() - 1`);
    expect(await copies()).toBe(0);
    await as(OWNER, `select public.open_portal_lock($1, private.manila_today() + 7, 'Again')`, [clientA]);
    await expectOpen();
    await as(OWNER, `select public.close_portal_lock($1)`, [clientA]);
    expect(await copies()).toBe(0);
  });

  it("keeps the switches and the exceptions with the Owner", async () => {
    for (const user of [PREPARER, REVIEWER, USER_A]) {
      await expect(as(user, `select public.set_portal_payment_lock(false, false)`)).rejects.toThrow(/Only the Owner/);
      await expect(as(user, `select public.open_portal_lock($1, private.manila_today(), 'x')`, [clientA])).rejects.toThrow(/Only the Owner/);
      await expect(as(user, `select public.close_portal_lock($1)`, [clientA])).rejects.toThrow(/Only the Owner/);
      expect(await count(user, `public.portal_lock_openings`)).toBe(0);
      await expect(as(user, `insert into public.portal_lock_openings (client_id, open_until, reason) values ($1, '2099-01-01', 'x')`, [clientA])).rejects.toThrow(/row-level security/);
      // The brand's row, where the switches are.
      await as(user, `update public.brands set portal_lock_filed_returns = false, portal_lock_statements = false`);
    }
    expect(await lock()).toMatchObject({ filed_returns: true, statements: true });
    await expect(as(OWNER, `select public.open_portal_lock($1, private.manila_today() - 1, 'x')`, [clientA])).rejects.toThrow(/today or later/);
    await expect(as(OWNER, `select public.open_portal_lock($1, private.manila_today(), ' ')`, [clientA])).rejects.toThrow(/Say why/);
    await expect(as(USER_A, `select private.portal_payment_locked($1, 'statements')`, [clientA])).rejects.toThrow(/permission denied/);
  });

  // Last, because it adds the column where the bill check (20270209000001) is not in yet.
  it("never counts a bill the Owner has not checked, whichever migration comes first", async () => {
    expect(await copies()).toBe(0);
    await db.query(`alter table public.client_dues add column if not exists checked_at timestamptz`);
    await db.query(`update public.client_dues set checked_at = null where id = $1`, [retainer]);
    await expectOpen();
    expect(await lock()).toMatchObject({ filed_returns: false, statements: false, statement_id: null });
    expect(Number((await lock()).past_due)).toBe(0);
    // Beside a checked item past due, only the checked one counts.
    const other = (await db.query(`insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on, checked_at) values ($1, $2, 'other', 'Annual registration', 500, '2026-11-06', now()) returning id`, [clientA, soa])).rows[0].id;
    expect(await copies()).toBe(0);
    expect(Number((await lock()).past_due)).toBe(500);
    await db.query(`delete from public.client_dues where id = $1`, [other]);
    await expectOpen();
    await db.query(`update public.client_dues set checked_at = now() where id = $1`, [retainer]);
    expect(await copies()).toBe(0);
    expect(Number((await lock()).past_due)).toBe(3000);
  });
});
