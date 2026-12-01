/**
 * Quarterly close, step 1 (migration 20270122000002): the reviewer closes a quarter of the
 * Books once its Inbox is clear and the checklist is done; its three months lock; unlocking
 * a month reopens the quarter; quarters close in order; months before the quarterly close
 * keep the month lock.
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
const DB_NAME = "quarter_close_test";

const OWNER = "00000000-0000-0000-0000-000000000f01";
const PREPARER = "00000000-0000-0000-0000-000000000f02";
const REVIEWER = "00000000-0000-0000-0000-000000000f03";

const ITEMS = ["bank_reconciliation", "tie_outs", "review_notes", "depreciation", "accruals_prepayments", "inventory", "cwt_2307_received"];

describe.skipIf(!url)("books: closing a quarter", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  const acct: Record<string, string> = {};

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
  const post = (date: string) =>
    as(PREPARER, `select public.save_book_invoice($1, $2) as id`, [
      client, JSON.stringify({ kind: "sales", party_name: "Walk-in", issue_date: date, lines: [{ account_id: acct.sales, amount: "100" }] }),
    ]);
  const tick = (user: string, q: string, item: string, state: string | null = "done") =>
    as(user, `select public.set_quarter_close_check($1, $2, $3, $4)`, [client, q, item, state]);
  const tickAll = async (q: string) => { for (const i of ITEMS) await tick(PREPARER, q, i, i === "inventory" ? "not_applicable" : "done"); };
  const close = (user: string, q: string) => as(user, `select public.close_books_quarter($1, $2)`, [client, q]);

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [OWNER, PREPARER, REVIEWER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9931', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [client, PREPARER, REVIEWER]);
    // The quarterly close starts in the second quarter of 2026 here, so both quarters under test have ended.
    await db.query(`update public.clients set quarterly_from = '2026-04-01' where id = $1`, [client]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  const status = async (start: string) =>
    (await as(PREPARER, `select status, months_locked, checks_done, cutoff::text, close_target::text from public.books_quarter_status($1, '2026-01-01') where quarter_start = $2`, [client, start])).rows[0];

  it("shows the quarters of the taxable year, with the cutoff on the 10th and the close target on the 15th", async () => {
    expect(await status("2026-01-01")).toMatchObject({ status: "monthly" });
    expect(await status("2026-04-01")).toEqual({ status: "open", months_locked: 0, checks_done: 0, cutoff: "2026-07-10", close_target: "2026-07-15" });
  });

  it("does not close a quarter that is still locked month by month, or one that has not ended", async () => {
    await expect(close(REVIEWER, "2026-02-01")).rejects.toThrow(/January to March 2026 is locked month by month/);
    await expect(close(REVIEWER, "2031-01-01")).rejects.toThrow(/has not ended yet/);
  });

  it("needs the checklist done and the Inbox clear", async () => {
    await expect(close(REVIEWER, "2026-04-01")).rejects.toThrow(/7 steps of the quarter-close checklist are not done yet/);
    await tickAll("2026-04-01");
    expect((await status("2026-04-01")).checks_done).toBe(7);
    const waiting = (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', 'sales_invoice', '2026-05-01', '2026-05-01', 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received') returning id`, [client, PREPARER])).rows[0].id;
    await expect(close(REVIEWER, "2026-04-01")).rejects.toThrow(/1 document of May 2026 is still in the Inbox/);
    await db.query(`delete from public.documents where id = $1`, [waiting]);
  });

  it("lets the preparer ask and only the reviewer or the Owner close", async () => {
    await as(PREPARER, `select public.request_books_quarter_close($1, '2026-04-01')`, [client]);
    expect((await status("2026-04-01")).status).toBe("close_requested");
    await expect(as(PREPARER, `select public.request_books_quarter_close($1, '2026-04-01')`, [client])).rejects.toThrow(/already requested/);
    // The client's reviewer and the Owner are told; the preparer who asked is not (migration 20270122000009).
    const told = (await db.query(`select user_id, title, href, client_id from public.notifications where kind = 'quarter_close_requested' order by user_id`)).rows;
    expect(told).toEqual([OWNER, REVIEWER].map((user_id) => ({
      user_id, title: "Jaro Hardware: close requested for April to June 2026", href: `/app/clients/${client}/books/quarters`, client_id: client,
    })));
    await expect(close(PREPARER, "2026-04-01")).rejects.toThrow(/Only the client's reviewer or the Owner closes a quarter/);
  });

  it("closes in order", async () => {
    await tickAll("2026-07-01");
    await expect(close(REVIEWER, "2026-07-01")).rejects.toThrow(/Close April to June 2026 first/);
  });

  it("locks the three months when the quarter is closed", async () => {
    await post("2026-05-10");
    await close(REVIEWER, "2026-05-15");
    expect(await status("2026-04-01")).toMatchObject({ status: "closed", months_locked: 3 });
    await expect(post("2026-06-20")).rejects.toThrow(/locked/i);
    await expect(close(REVIEWER, "2026-04-01")).rejects.toThrow(/already closed/);
    await expect(tick(PREPARER, "2026-04-01", "tie_outs", null)).rejects.toThrow(/is closed/);
    // The next quarter can now be closed.
    await close(OWNER, "2026-07-01");
    expect((await status("2026-07-01")).status).toBe("closed");
  });

  it("reopens the quarter when a month of it is unlocked, and closes it again", async () => {
    await as(OWNER, `select public.request_books_unlock($1, '2026-05-01', 'Missed invoice')`, [client]);
    expect(await status("2026-04-01")).toMatchObject({ status: "reopened", months_locked: 2 });
    await post("2026-05-20");
    await expect(post("2026-06-20")).rejects.toThrow(/locked/i);
    await close(REVIEWER, "2026-04-01");
    expect(await status("2026-04-01")).toMatchObject({ status: "closed", months_locked: 3 });
  });

  it("lists the quarters that have ended and are not closed, late after the 15th", async () => {
    const rows = (await as(REVIEWER, `select quarter_start::text, late from public.quarters_to_close('2026-10-12')`)).rows;
    expect(rows).toEqual([]);
    const later = (await as(REVIEWER, `select quarter_start::text, close_target::text, late from public.quarters_to_close('2027-01-12')`)).rows;
    expect(later).toEqual([{ quarter_start: "2026-10-01", close_target: "2027-01-15", late: false }]);
    expect((await as(REVIEWER, `select late from public.quarters_to_close('2027-01-16')`)).rows[0].late).toBe(true);
  });

  it("gives the client the quarter after the last one closed to work in", async () => {
    // April to June and July to September 2026 are closed: the client works in October to December.
    const q = (await as(REVIEWER, `select quarter_start::text, quarter_end::text, cutoff::text, close_target::text from public.client_open_quarter($1)`, [client])).rows;
    expect(q).toEqual([{ quarter_start: "2026-10-01", quarter_end: "2026-12-31", cutoff: "2027-01-10", close_target: "2027-01-15" }]);
    // Reopening a month of a closed quarter does not send the client back to it.
    await as(OWNER, `select public.request_books_unlock($1, '2026-08-01', 'Late receipt')`, [client]);
    expect((await as(REVIEWER, `select quarter_start::text from public.client_open_quarter($1)`, [client])).rows[0].quarter_start).toBe("2026-10-01");
    // Before the quarterly close applies, there is no quarter: the portal stays monthly.
    await db.query(`update public.clients set quarterly_from = '2099-01-01' where id = $1`, [client]);
    expect((await as(REVIEWER, `select * from public.client_open_quarter($1)`, [client])).rows).toEqual([]);
  });
});
