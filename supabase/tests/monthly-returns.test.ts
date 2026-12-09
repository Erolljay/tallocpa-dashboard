/**
 * Quarterly close, step 2 (migration 20270122000003): a monthly 0619-E is prepared while
 * its month is open, once the month's purchases are out of the Inbox; filed, it locks the
 * purchases with EWT of its month and nothing else; a late one is refused with the way out;
 * the return cannot move on when the Books changed since its worksheet; an amendment of it
 * reopens only what it locks; months are no longer locked one by one.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { templatePayload } from "../../src/lib/ledger/coa";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "monthly_returns_test";

const OWNER = "00000000-0000-0000-0000-000000001a01";
const PREPARER = "00000000-0000-0000-0000-000000001a02";
const REVIEWER = "00000000-0000-0000-0000-000000001a03";
const CLIENT_USER = "00000000-0000-0000-0000-000000001a04";

describe.skipIf(!url)("returns: the monthly returns in the quarterly close", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  const acct: Record<string, string> = {};
  const code: Record<string, string> = {};
  const filing: Record<string, string> = {};
  let declared: string;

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
  const invoice = async (p: Record<string, unknown>) =>
    (await as(PREPARER, `select public.save_book_invoice($1, $2) as id`, [client, JSON.stringify(p)])).rows[0].id as string;
  const ewtPurchase = (date: string, amount = "1000") =>
    invoice({ kind: "purchase", party_name: "Iloilo Supply", party_tin: "444-555-666-00000", issue_date: date, withholding_code_id: code.WC158, lines: [{ account_id: acct.office_supplies, amount }] });
  const journal = (date: string) =>
    as(PREPARER, `select public.post_journal_entry($1, $2, 'Meals', null, $3) as id`, [
      client, date, JSON.stringify([{ account_id: acct.representation, debit: "100", credit: "0" }, { account_id: acct.cash_on_hand, debit: "0", credit: "100" }]),
    ]);
  const step = (user: string, f: string, action: string, data: object = {}) =>
    as(user, `select (x).status from public.advance_filing($1, $2, null, $3::jsonb) as x`, [f, action, JSON.stringify(data)]).then((r) => r.rows[0].status as string);
  const worksheet = (f: string) =>
    db.query(
      `insert into public.return_worksheets (filing_instance_id, client_id, inputs, result, figures, computed_at) values ($1, $2, '{}', '{"sections": []}', '{}', now())
       on conflict (filing_instance_id) do update set computed_at = now()`, [f, client]);
  const items = async (f: string) => (await db.query(`select month::text, base::text, tax::text, atc from public.filing_items where filing_instance_id = $1 order by created_at, base`, [f])).rows;
  const ready = async (f: string) => (await as(REVIEWER, `select public.filing_books_ready($1) as r`, [f])).rows[0].r;
  const waitingPurchase = async (month: string) =>
    (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', 'purchase_receipt', $3, $3, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received') returning id`, [client, PREPARER, month])).rows[0].id as string;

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4)`, [OWNER, PREPARER, REVIEWER, CLIENT_USER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9941', 'Molo Trading', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [client, PREPARER, REVIEWER]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Owner of Molo Trading')`, [CLIENT_USER, client]);
    // The quarterly close starts in April 2026 here, so the months under test have passed.
    await db.query(`update public.clients set quarterly_from = '2026-04-01' where id = $1`, [client]);
    const returns: [string, string, string, string, string, string][] = [
      ["0619-E", "0619E", "2026-04", "2026-04-01", "2026-04-30", "2026-05-10"],
      ["2550Q", "2550Q", "Q2 2026", "2026-04-01", "2026-06-30", "2026-07-25"],
    ];
    for (const [form, rule, label, start, end, due] of returns) {
      const ob = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, $2, 'quarterly', '2020-01-01') returning id`, [client, form])).rows[0].id;
      filing[form] = (await db.query(
        `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, status)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $8, 'not_started') returning id`, [ob, client, form, label, start, end, rule, due])).rows[0].id;
    }
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, code from public.tax_codes`)).rows) code[r.code] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("waits for the month's purchases to leave the Inbox, not for a Books lock", async () => {
    const waiting = await waitingPurchase("2026-04-01");
    expect(await ready(filing["0619-E"])).toBe(false);
    await expect(step(PREPARER, filing["0619-E"], "prepare", { tax_due: "10" })).rejects.toThrow(/1 purchase of 2026-04 still in the Inbox/);
    await db.query(`delete from public.documents where id = $1`, [waiting]);
    expect(await ready(filing["0619-E"])).toBe(true);
    // The quarterly return still waits for its months to be locked.
    expect(await ready(filing["2550Q"])).toBe(false);
  });

  it("records what the worksheet was worked out from, and is prepared with the month open", async () => {
    declared = await ewtPurchase("2026-04-10");
    await ewtPurchase("2026-05-05", "500");
    await worksheet(filing["0619-E"]);
    expect(await items(filing["0619-E"])).toEqual([{ month: "2026-04-01", base: "1000.00", tax: "10.00", atc: "WC158" }]);
    expect(await step(PREPARER, filing["0619-E"], "prepare", { tax_due: "10" })).toBe("prepared");
  });

  it("does not move on when the Books changed since the worksheet", async () => {
    const extra = await ewtPurchase("2026-04-20", "300");
    await expect(step(REVIEWER, filing["0619-E"], "review")).rejects.toThrow(/Books changed since this return's worksheet was worked out/);
    await as(PREPARER, `select public.void_book_invoice($1, 'Entered twice')`, [extra]);
    expect(await step(REVIEWER, filing["0619-E"], "review")).toBe("reviewed");
  });

  it("locks the purchases with EWT of its month from the Owner's approval; the Owner's send-back reopens them", async () => {
    await db.query(`update public.filing_instances set status = 'owner_approved' where id = $1`, [filing["0619-E"]]);
    await expect(as(PREPARER, `select public.void_book_invoice($1, 'Wrong supplier')`, [declared])).rejects.toThrow(/declared on the 0619-E 2026-04 return: ask the Owner to send that return back/);
    await expect(ewtPurchase("2026-04-28")).rejects.toThrow(/0619-E 2026-04 return is already approved by the Owner or filed/);
    // Sales and purchases without EWT stay open.
    expect(await invoice({ kind: "purchase", party_name: "No EWT Store", issue_date: "2026-04-27", lines: [{ account_id: acct.office_supplies, amount: "25" }] })).toBeTruthy();
    // Only the Owner sends an approved return back.
    await expect(as(REVIEWER, `select public.advance_filing($1, 'kick_back', 'Wrong ATC', '{}'::jsonb)`, [filing["0619-E"]])).rejects.toThrow(/only the Owner can send it back/);
    expect((await as(OWNER, `select (x).status from public.advance_filing($1, 'kick_back', 'Wrong ATC', '{}'::jsonb) as x`, [filing["0619-E"]])).rows[0].status).toBe("not_started");
    const reopened = await ewtPurchase("2026-04-29", "200");
    await as(PREPARER, `select public.void_book_invoice($1, 'Entered twice')`, [reopened]);
  });

  it("locks the purchases with EWT of its month once filed, and nothing else", async () => {
    await db.query(`update public.filing_instances set status = 'filed' where id = $1`, [filing["0619-E"]]);
    // Other entries of April stay open until the quarter is closed.
    expect((await journal("2026-04-25")).rows[0].id).toBeTruthy();
    expect(await invoice({ kind: "sales", party_name: "Walk-in", issue_date: "2026-04-26", lines: [{ account_id: acct.sales, amount: "100" }] })).toBeTruthy();
    expect(await invoice({ kind: "purchase", party_name: "No EWT Store", issue_date: "2026-04-27", lines: [{ account_id: acct.office_supplies, amount: "50" }] })).toBeTruthy();
    const april = (await as(PREPARER, `select status from public.books_month_status($1, 2026) where month = '2026-04-01'`, [client])).rows[0];
    expect(april.status).toBe("open");
    // What it declared, and a new purchase with EWT in its month.
    await expect(as(PREPARER, `select public.void_book_invoice($1, 'Wrong supplier')`, [declared])).rejects.toThrow(/declared on the 0619-E 2026-04 return: ask the Owner to send that return back, or amend it once filed/);
    await expect(ewtPurchase("2026-04-28")).rejects.toThrow(/0619-E 2026-04 return is already approved by the Owner or filed: date this purchase in the next month/);
    expect(await ewtPurchase("2026-05-02")).toBeTruthy();
    expect(await items(filing["0619-E"])).toHaveLength(1);
  });

  it("lets a waiting purchase of the filed month be moved to the next month", async () => {
    const late = await waitingPurchase("2026-04-01");
    await db.query(`insert into public.extractions (document_id, status, fields) values ($1, 'done', '{"withholding": "10.00"}')`, [late]);
    const moved = (await as(REVIEWER, `select document_month::text, deferred_from::text from public.defer_document($1, '2026-05-01', 'Sent late by the client')`, [late])).rows[0];
    expect(moved).toEqual({ document_month: "2026-05-01", deferred_from: "2026-04-01" });
    await db.query(`delete from public.documents where id = $1`, [late]);
  });

  it("an amendment of the monthly return reopens only what it locks", async () => {
    await as(OWNER, `select public.request_ledger_amendment($1, 'Missed purchase')`, [filing["0619-E"]]);
    expect(await ewtPurchase("2026-04-29", "200")).toBeTruthy();
  });

  it("no longer locks a month on its own: the quarter is closed instead", async () => {
    await expect(as(REVIEWER, `select public.lock_books_month($1, '2026-04-01')`, [client])).rejects.toThrow(/April 2026 locks with its quarter: close the quarter instead/);
    // January to March 2026 are before the quarterly close: still locked one by one.
    await as(REVIEWER, `select public.lock_books_month($1, '2026-01-01')`, [client]);
  });

  describe("the client's view of the open quarter (migration 20270122000005)", () => {
    it("reads provisional statements of a period in the quarterly close, closed or not", async () => {
      const live = (await as(CLIENT_USER, `select count(*)::int as n from public.portal_trial_balance_live($1, '2026-04-01', '2026-04-30')`, [client])).rows[0].n;
      expect(live).toBeGreaterThan(0);
      // The closed-books statements still refuse an open month.
      await expect(as(CLIENT_USER, `select * from public.portal_trial_balance($1, '2026-04-01', '2026-04-30', 'monthly')`, [client])).rejects.toThrow();
      // Months before the quarterly close show only once closed.
      await expect(as(CLIENT_USER, `select * from public.portal_trial_balance_live($1, '2026-02-01', '2026-02-28')`, [client])).rejects.toThrow(/appear once its books are closed/);
      await expect(as("00000000-0000-0000-0000-00000000dead", `select * from public.portal_trial_balance_live($1, '2026-04-01', '2026-04-30')`, [client])).rejects.toThrow(/Client not found/);
    });

    it("estimates the quarter's taxes from the entries posted so far", async () => {
      await invoice({ kind: "sales", party_name: "Walk-in", issue_date: "2026-05-10", lines: [{ account_id: acct.sales, amount: "1000", tax_code_id: code.OVAT12 }] });
      const e = (await as(CLIENT_USER, `select public.portal_tax_estimates($1) as e`, [client])).rows[0].e;
      expect(e).toMatchObject({ quarter_start: "2026-04-01", quarter_end: "2026-06-30", vat: true, percentage_tax: false, output_vat: 120, input_vat: 0 });
      // April: the declared purchase (10.00) and the one added under the amendment (2.00); its 0619-E is filed.
      expect(e.months[0]).toMatchObject({ month: "2026-04-01", ewt: 12, ewt_filed: true, compensation: 0 });
      expect(e.months[1]).toMatchObject({ month: "2026-05-01", ewt: 15, ewt_filed: false });
    });

    it("shows net income only when the Owner turned it on, with no tax figure (migration 20270122000009)", async () => {
      const estimates = async () => (await as(CLIENT_USER, `select public.portal_tax_estimates($1) as e`, [client])).rows[0].e;
      const off = await estimates();
      expect(off.net_income_card).toBe(false);
      expect(off).not.toHaveProperty("net_income_ytd");
      await expect(as(REVIEWER, `select public.set_portal_net_income_card($1, true)`, [client])).rejects.toThrow(/Only the Owner/);
      await expect(as(CLIENT_USER, `select public.set_portal_net_income_card($1, true)`, [client])).rejects.toThrow(/Only the Owner/);
      await as(OWNER, `select public.set_portal_net_income_card($1, true)`, [client]);
      const on = await estimates();
      // Income less costs and expenses of the taxable year so far (this month included), income tax left out.
      const want = (await db.query(
        `select date_trunc('year', (now() at time zone 'Asia/Manila'))::date::text as year_start,
                coalesce(sum(l.credit - l.debit), 0)::float as net
         from public.journal_lines l
         join public.journal_entries e on e.id = l.entry_id and e.status <> 'suggested' and e.source <> 'closing'
         join public.ledger_accounts a on a.id = l.account_id and a.type in ('revenue', 'other_income', 'cost', 'expense')
         where l.client_id = $1
           and e.entry_date between date_trunc('year', (now() at time zone 'Asia/Manila'))::date
                                and (date_trunc('month', (now() at time zone 'Asia/Manila')) + interval '1 month - 1 day')::date`, [client])).rows[0];
      expect(on).toMatchObject({ net_income_card: true, net_income_from: want.year_start, net_income_ytd: want.net });
      // The entries here are dated 2026, so within that year the figure is not trivially zero.
      if (want.year_start === "2026-01-01") expect(on.net_income_ytd).not.toBe(0);
      await as(OWNER, `select public.set_portal_net_income_card($1, false)`, [client]);
      expect(await estimates()).not.toHaveProperty("net_income_ytd");
    });

    it("reads the books of an open month of the quarterly close, month by month (migration 20270122000006)", async () => {
      const books = (await as(CLIENT_USER, `select public.portal_book_entries($1, '2026-04-01', '2026-04-30') as b`, [client])).rows[0].b;
      expect(books.entries.length).toBeGreaterThan(0);
      expect((await as(CLIENT_USER, `select count(*)::int as n from public.portal_book_openings($1, '2026-05-01', '2026-05-31')`, [client])).rows[0].n).toBeGreaterThan(0);
      // February 2026 is before the quarterly close and not locked: still refused.
      await expect(as(CLIENT_USER, `select public.portal_book_entries($1, '2026-02-01', '2026-02-28')`, [client])).rejects.toThrow(/not locked yet/);
    });

    it("a monthly return never holds the client's statements", async () => {
      const holds = (await db.query(`select form from private.portal_statement_holds($1)`, [client])).rows.map((r) => r.form);
      expect(holds).not.toContain("0619-E");
    });
  });
});
