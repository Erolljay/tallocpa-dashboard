/**
 * "I've sent everything" per kind of document (migration 20270203000001_stream_confirmations.sql):
 * the client confirms sales, purchases and payroll of a month one by one; the month is
 * complete once every kind it needs is confirmed; anything sent for a confirmed kind is
 * marked late; undo follows the month's rules.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "stream_confirmations_test";

const STAFF = "00000000-0000-0000-0000-000000000091";
const CLIENT_USER = "00000000-0000-0000-0000-000000000092";
const STRANGER = "00000000-0000-0000-0000-000000000093";
const OPEN = "2026-10-01"; // cutoff far ahead: the client can still undo
const PAST = "2026-09-01"; // cutoff passed
const EMPTY = "2026-11-01"; // nothing of any kind

describe.skipIf(!url)("I've sent everything, per kind of document", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;

  /** Runs `sql` as `user`; the change is kept. */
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

  /** A document with what OCR read, as the service role leaves it. */
  async function doc(docType: string, month: string, fields: Record<string, string>, status = "under_review") {
    const d = (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'portal', $3, $4, $4, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, $5) returning id, late`,
      [client, CLIENT_USER, docType, month, status],
    )).rows[0];
    await db.query(`insert into public.extractions (document_id, status, fields, confidence) values ($1, 'done', $2, '{}')`, [d.id, JSON.stringify(fields)]);
    return d as { id: string; late: boolean };
  }
  const confirm = async (month: string, stream: string, none = false, cancelled: unknown[] = []) =>
    (await as(CLIENT_USER, `select public.confirm_stream_complete($1, $2, $3, $4, $5) as r`, [client, month, stream, none, JSON.stringify(cancelled)])).rows[0].r;
  const cycle = async (month: string) => (await db.query(`select client_confirmed_at, confirmed_documents, nothing_to_submit_at from public.document_cycles where client_id = $1 and period = $2`, [client, month])).rows[0];
  const status = async (month: string) => (await as(CLIENT_USER, `select stream, needed, sent, no_documents as none, confirmed_at is not null as confirmed from public.month_stream_status($1, $2)`, [client, month])).rows;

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [STAFF, CLIENT_USER, STRANGER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, 'Staff', 'staff')`, [STAFF, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9901', 'Molo Bakery', 'individual') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Owner of Jaro')`, [CLIENT_USER, client]);
    await db.query(
      `insert into public.document_cycles (client_id, period, cutoff_date) values ($1, $2, '2099-01-05'), ($1, $3, '2026-10-05'), ($1, $4, '2099-01-05')`,
      [client, OPEN, PAST, EMPTY],
    );
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("confirms each kind on its own, and completes the month once every kind it needs is in", async () => {
    await doc("sales_invoice", OPEN, { number: "SI 0001" });
    await doc("sales_invoice", OPEN, { number: "SI 0003" });
    await doc("purchase_receipt", OPEN, {});
    // No employees and no payroll sent: the month needs sales and purchases only.
    expect(await status(OPEN)).toEqual([
      { stream: "sales", needed: true, sent: 2, none: null, confirmed: false },
      { stream: "purchases", needed: true, sent: 1, none: null, confirmed: false },
      { stream: "payroll", needed: false, sent: 0, none: null, confirmed: false },
    ]);
    // Sales answers its missing invoice numbers first.
    await expect(confirm(OPEN, "sales")).rejects.toThrow(/Answer the missing invoices first: SI 0002/);
    expect(await confirm(OPEN, "sales", false, [{ prefix: "SI", num: 2 }])).toMatchObject({ stream: "sales", documents: 2, month_complete: false });
    expect((await cycle(OPEN)).client_confirmed_at).toBeNull();
    // "None" is refused for a kind that was sent, and confirming is refused for one that was not.
    await expect(confirm(OPEN, "purchases", true)).rejects.toThrow(/not “none”/);
    await expect(confirm(OPEN, "payroll")).rejects.toThrow(/Nothing of this kind/);
    expect(await confirm(OPEN, "purchases")).toMatchObject({ month_complete: true, confirmed_documents: 3 });
    expect((await cycle(OPEN)).confirmed_documents).toBe(3);
  });

  it("marks late only what is sent for a confirmed kind, while the month is open", async () => {
    await as(CLIENT_USER, `select public.undo_stream_complete($1, $2, 'purchases')`, [client, OPEN]);
    expect((await cycle(OPEN)).client_confirmed_at).toBeNull();
    expect((await doc("sales_invoice", OPEN, { number: "SI 0004" })).late).toBe(true);
    expect((await doc("purchase_receipt", OPEN, {})).late).toBe(false);
  });

  it("needs payroll once the client has employees, and takes 'none' for it", async () => {
    await db.query(`insert into public.employees (client_id, last_name, first_name) values ($1, 'Santos', 'Ana')`, [client]);
    expect((await status(OPEN)).find((r) => r.stream === "payroll")).toMatchObject({ needed: true });
    expect(await confirm(OPEN, "purchases")).toMatchObject({ month_complete: false });
    expect(await confirm(OPEN, "payroll", true)).toMatchObject({ none: true, month_complete: true });
  });

  it("marks a month where every kind was none as having nothing to submit", async () => {
    await confirm(EMPTY, "sales", true);
    await confirm(EMPTY, "purchases", true);
    const r = await confirm(EMPTY, "payroll", true);
    expect(r).toMatchObject({ month_complete: false, nothing_to_submit: true });
    expect((await cycle(EMPTY)).nothing_to_submit_at).not.toBeNull();
    await expect(confirm(EMPTY, "sales", true)).rejects.toThrow(/no transactions/);
  });

  it("lets the client undo until the cutoff; after it only staff can; undoing a whole-month confirmation keeps the other kinds", async () => {
    await doc("sales_invoice", PAST, { number: "SI 0100" });
    await as(CLIENT_USER, `select public.confirm_month_complete($1, $2)`, [client, PAST]);
    await expect(as(CLIENT_USER, `select public.undo_stream_complete($1, $2, 'sales')`, [client, PAST])).rejects.toThrow(/cutoff \(October 5\) has passed/);
    await as(STAFF, `select public.undo_stream_complete($1, $2, 'sales')`, [client, PAST]);
    expect((await cycle(PAST)).client_confirmed_at).toBeNull();
    const rows = (await db.query(`select stream from public.document_cycle_streams where client_id = $1 and period = $2 order by stream`, [client, PAST])).rows;
    expect(rows.map((r) => r.stream)).toEqual(["payroll", "purchases"]);
    // Undoing the whole month clears its kinds.
    await as(STAFF, `select public.confirm_stream_complete($1, $2, 'sales')`, [client, PAST]);
    expect((await cycle(PAST)).client_confirmed_at).not.toBeNull();
    await as(STAFF, `select public.undo_month_complete($1, $2)`, [client, PAST]);
    expect((await db.query(`select count(*)::int as n from public.document_cycle_streams where client_id = $1 and period = $2`, [client, PAST])).rows[0].n).toBe(0);
  });

  it("on the quarterly close, gives sales and purchases until the quarter's cutoff, and payroll its month's", async () => {
    // September is past its own cutoff (October 5); the quarter July to September closes October 10.
    await db.query(`update public.clients set quarterly_from = '2026-07-01' where id = $1`, [client]);
    const until = async (month: string) => Object.fromEntries((await as(CLIENT_USER, `select stream, until::text from public.month_stream_status($1, $2)`, [client, month])).rows.map((r) => [r.stream, r.until]));
    expect(await until(PAST)).toEqual({ sales: "2026-10-10", purchases: "2026-10-10", payroll: "2026-10-05" });
    await db.query(`update public.clients set quarterly_from = null where id = $1`, [client]);
    expect(await until(PAST)).toEqual({ sales: "2026-10-05", purchases: "2026-10-05", payroll: "2026-10-05" });
  });

  it("refuses someone outside the client, an unknown kind and an unknown month", async () => {
    await expect(as(STRANGER, `select public.confirm_stream_complete($1, $2, 'sales')`, [client, OPEN])).rejects.toThrow(/cannot do this/);
    await expect(as(STRANGER, `select * from public.month_stream_status($1, $2)`, [client, OPEN])).rejects.toThrow(/cannot see/);
    await expect(confirm(OPEN, "other")).rejects.toThrow(/Choose sales, purchases or payroll/);
    await expect(confirm("2025-01-01", "sales")).rejects.toThrow(/not open/);
  });
});
