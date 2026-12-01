/**
 * Documents and the Books reconciled (migration 20270120000003): an invoice, receipt or
 * payment posted from an approved document is voided only from the document in the Inbox;
 * document_books_reconciliation() lists invoices that disagree with their document,
 * documents not in the Books and invoices entered with no document; a disagreement blocks
 * locking the month.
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
const DB_NAME = "document_books_reconciliation_test";

const PREPARER = "00000000-0000-0000-0000-000000000f02";
const REVIEWER = "00000000-0000-0000-0000-000000000f03";
const OUTSIDER = "00000000-0000-0000-0000-000000000f04";

describe.skipIf(!url)("documents and the Books reconciled", () => {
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
  const upload = async (month: string) =>
    (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', 'purchase_receipt', $3, $3, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'under_review') returning id`,
      [client, PREPARER, month],
    )).rows[0].id as string;
  const fields = (date: string, terms: "cash" | "charge" = "charge") =>
    JSON.stringify({ date, number: `OR-${date}`, party_name: "Molo Supply", vatable: "1000.00", vat: "120.00", total: "1120.00", payment_terms: terms });
  const approve = (d: string, date: string, terms: "cash" | "charge" = "charge") =>
    as(PREPARER, `select public.approve_and_post_document($1, $2, true, $3, null, null, false)`, [d, fields(date, terms), acct.office_supplies]);
  const invoiceOf = async (d: string) => (await db.query(`select id from public.book_invoices where document_id = $1 and voided_at is null`, [d])).rows[0]?.id as string | undefined;
  const recon = async (from: string, to: string, user = PREPARER) =>
    (await as(user, `select status, document_id, invoice_id, doc_total::text, books_total::text from public.document_books_reconciliation($1, $2, $3)`, [client, from, to])).rows;
  const lock = (month: string) => as(REVIEWER, `select public.lock_books_month($1, $2)`, [client, month]);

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [PREPARER, REVIEWER, OUTSIDER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Preparer', 'staff'), ($2, $4, 'Reviewer', 'reviewer'), ($3, $4, 'Outsider', 'staff')`,
      [PREPARER, REVIEWER, OUTSIDER, brand],
    );
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9941', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [client, PREPARER, REVIEWER]);
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [client]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("finds nothing to reconcile when every document's invoice carries its figures", async () => {
    await approve(await upload("2026-03-01"), "2026-03-10");
    await approve(await upload("2026-03-01"), "2026-03-12", "cash");
    expect(await recon("2026-03-01", "2026-03-31")).toEqual([]);
    await lock("2026-03-01");
  });

  it("refuses to void a document's invoice, receipt or payment in the Books", async () => {
    const d = await upload("2026-04-01");
    await approve(d, "2026-04-03", "cash");
    const inv = await invoiceOf(d);
    const pay = (await db.query(`select id from public.book_settlements where document_id = $1 and voided_at is null`, [d])).rows[0]?.id;
    await expect(as(PREPARER, `select public.void_book_invoice($1, 'Wrong')`, [inv])).rejects.toMatchObject({ hint: d, message: expect.stringMatching(/open the source document in the Inbox/) });
    expect(pay).toBeDefined();
    await expect(as(PREPARER, `select public.void_book_settlement($1, 'Wrong')`, [pay])).rejects.toThrow(/open the source document in the Inbox/);
    expect(await invoiceOf(d)).toBe(inv);
    // Taking the document back in the Inbox still voids it.
    await as(REVIEWER, `select public.unapprove_document($1, 'Wrong supplier')`, [d]);
    expect(await invoiceOf(d)).toBeUndefined();
  });

  it("still voids an invoice entered in the Books, and lists it as having no document", async () => {
    const id = (await as(PREPARER, `select public.save_book_invoice($1, $2) as id`, [
      client, JSON.stringify({ kind: "sales", party_name: "Walk-in", issue_date: "2026-05-04", lines: [{ account_id: acct.sales, amount: "500" }] }),
    ])).rows[0].id as string;
    expect(await recon("2026-05-01", "2026-05-31")).toEqual([expect.objectContaining({ status: "no_document", document_id: null, invoice_id: id, books_total: "500.00" })]);
    await as(PREPARER, `select public.void_book_invoice($1, 'Duplicate')`, [id]);
    expect(await recon("2026-05-01", "2026-05-31")).toEqual([]);
    // No document is not a disagreement: a month with one still locks.
    await as(PREPARER, `select public.save_book_invoice($1, $2)`, [
      client, JSON.stringify({ kind: "sales", party_name: "Walk-in", issue_date: "2026-06-04", lines: [{ account_id: acct.sales, amount: "300" }] }),
    ]);
    await lock("2026-06-01");
  });

  it("lists an invoice that disagrees with its document and blocks the month's lock", async () => {
    const d = await upload("2026-07-01");
    await approve(d, "2026-07-08");
    const inv = await invoiceOf(d);
    // Drift the Books behind the document's back (no app path does this).
    await db.query(`alter table public.book_invoices disable trigger user`);
    await db.query(`update public.book_invoices set total = total - 20 where id = $1`, [inv]);
    await db.query(`alter table public.book_invoices enable trigger user`);
    expect(await recon("2026-07-01", "2026-07-31")).toEqual([
      expect.objectContaining({ status: "difference", document_id: d, invoice_id: inv, doc_total: "1120.00", books_total: "1100.00" }),
    ]);
    await expect(lock("2026-07-01")).rejects.toThrow(/1 approved sale or purchase of July 2026 does not match its invoice in the Books/);
    // Approving the document again rebuilds the invoice from it.
    await approve(d, "2026-07-08");
    expect(await recon("2026-07-01", "2026-07-31")).toEqual([]);
    await lock("2026-07-01");
  });

  it("lists an approved document that is not in the Books", async () => {
    const d = await upload("2026-08-01");
    await as(PREPARER, `select public.approve_document($1, $2)`, [d, fields("2026-08-05")]);
    expect(await recon("2026-08-01", "2026-08-31")).toEqual([expect.objectContaining({ status: "not_in_books", document_id: d, invoice_id: null })]);
  });

  it("gives each approved document its place in the Books", async () => {
    const cash = await upload("2026-09-01");
    await approve(cash, "2026-09-02", "cash");
    const charge = await upload("2026-09-01");
    await approve(charge, "2026-09-03");
    const waiting = await upload("2026-09-01");
    await as(PREPARER, `select public.approve_document($1, $2)`, [waiting, fields("2026-09-04")]);
    const early = await upload("2025-12-01");
    await as(PREPARER, `select public.approve_document($1, $2)`, [early, fields("2025-12-15")]);
    const status = async (ids: string[], user = PREPARER) =>
      Object.fromEntries(
        (await as(user, `select document_id, status, settlement_kind, doc_total::text, books_total::text from public.document_books_status($1)`, [ids])).rows.map((r) => [r.document_id, r]),
      );
    const s = await status([cash, charge, waiting, early]);
    expect(s[cash]).toMatchObject({ status: "agrees", settlement_kind: "payment", doc_total: "1120.00", books_total: "1120.00" });
    expect(s[charge]).toMatchObject({ status: "agrees", settlement_kind: null });
    expect(s[waiting]).toMatchObject({ status: "not_in_books", books_total: null });
    expect(s[early]).toMatchObject({ status: "before_books" });
    // Staff who cannot see the client get nothing back.
    expect(await status([cash], OUTSIDER)).toEqual({});
  });

  it("is only for the staff who keep the client's books", async () => {
    await expect(recon("2026-03-01", "2026-03-31", OUTSIDER)).rejects.toThrow(/Client not found/);
    await expect(recon("2026-03-01", "2027-06-30")).rejects.toThrow(/at most a year/);
  });
});
