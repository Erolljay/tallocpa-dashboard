/**
 * Foreign digital services in the Books and the 1600-VT (migration
 * 20270213000002_foreign_services_1600vt.sql): the pesos become the figures to approve; the
 * VAT the client withheld is owed to the BIR, not the supplier; the month's 1600-VT opens by
 * itself, once, and closes the month's invoices when filed.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FOREIGN_CASES } from "../../src/lib/foreign-services/cases";
import { templatePayload } from "../../src/lib/ledger/coa";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "foreign_services_test";
const MIGRATION = "20270213000002_foreign_services_1600vt.sql";

const PREPARER = "00000000-0000-0000-0000-000000001f01";
const OTHER_STAFF = "00000000-0000-0000-0000-000000001f02";
const CONTACT = "00000000-0000-0000-0000-000000001f03";
type Input = { net: string; vat: string; vatBy: string; claimVat: boolean; pesoPaid: string | null };
const WITHHELD: Input = FOREIGN_CASES[0].input;

describe.skipIf(!url)("foreign digital services", () => {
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
  const upload = async (month: string, fields: object = { party_name: "Canva Pty Ltd", party_tin: "009-888-777-00000", number: "INV-1", total: "100.00", vatable: "100.00" }) => {
    const id = (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', 'purchase_receipt', $3, $3, 'x.pdf', 'application/pdf', 1, gen_random_uuid()::text, 'under_review') returning id`, [client, PREPARER, month])).rows[0].id as string;
    await db.query(`insert into public.extractions (document_id, status, fields) values ($1, 'done', $2) on conflict (document_id) do update set fields = excluded.fields, status = 'done'`, [id, JSON.stringify(fields)]);
    return id;
  };
  const save = (user: string, doc: string, p: Input, paidOn: string | null = "2026-05-12") =>
    as(user, `select * from public.save_foreign_service($1, 'usd', $2, $3, $4, $5, $6, $7)`, [doc, p.net, p.vat, p.vatBy, p.claimVat, p.pesoPaid, paidOn]);
  const fields = async (doc: string) => (await db.query(`select fields from public.extractions where document_id = $1`, [doc])).rows[0].fields as Record<string, string | null>;
  const approve = async (doc: string, date: string) =>
    as(PREPARER, `select public.approve_and_post_document($1, $2, true, $3, null, null, false) as r`, [doc, JSON.stringify({ ...(await fields(doc)), date }), acct.office_supplies]);
  const obligations = async () =>
    (await db.query(`select start_date::text as s, end_date::text as e, frequency from public.obligations where client_id = $1 and form = '1600-VT' order by 1`, [client])).rows;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    const files = readdirSync(path.join(root, "migrations")).sort();
    for (const f of files.filter((x) => x < MIGRATION)) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [PREPARER, OTHER_STAFF, CONTACT]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Pia Preparer', 'staff'), ($2, $3, 'Omar Other', 'staff')`, [PREPARER, OTHER_STAFF, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Molo Bakeshop', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, PREPARER]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name, access) values ($1, $2, 'Maria Molo', 'full')`, [CONTACT, client]);
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [client]);
    // Books set up before the migration: it adds the payable.
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation").filter((a) => a.key !== "vat_withheld_payable"))]);
    for (const f of files.filter((x) => x >= MIGRATION)) await db.query(read(`migrations/${f}`));
    await db.query(`grant select on public.foreign_services to authenticated`);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("adds the payable to books already set up, and pays the 1600-VT from it", async () => {
    const a = (await db.query(`select code, name, type, normal_side from public.ledger_accounts where id = $1`, [acct.vat_withheld_payable])).rows[0];
    expect(a).toEqual({ code: "2056", name: "VAT Withheld Payable - Non-residents", type: "liability", normal_side: "credit" });
    expect((await db.query(`select private.dues_payable_account($1, '1600-VT', 'bir') as id`, [client])).rows[0].id).toBe(acct.vat_withheld_payable);
    for (const fn of ["book_tax_advance", "book_direct_payment", "book_dues_allocation"])
      expect((await db.query(`select prosrc from pg_proc where proname = $1`, [fn])).rows[0].prosrc).toContain("'1600-VT'");
  });

  it.each(FOREIGN_CASES)("puts the pesos in the figures to approve: $name", async ({ input, net, vat, total, slp }) => {
    const doc = await upload("2026-05-01");
    await save(PREPARER, doc, input);
    const f = await fields(doc);
    expect(f).toMatchObject({ party_name: "Canva Pty Ltd", total, slp_category: slp, payment_terms: "cash" });
    expect([f.vatable, f.vatable_services, f.vat, f.vat_exempt]).toEqual(slp === "services" ? [net, net, vat, null] : [null, null, null, total]);
    expect([f.other_deduction, f.other_deduction_account]).toEqual(input.vatBy === "client" ? [vat, acct.vat_withheld_payable] : [null, null]);
    await db.query(`update public.documents set status = 'returned' where id = $1`, [doc]);
  });

  it.each([
    { name: "claimed: input VAT", c: FOREIGN_CASES[0], expense: "5825.00", input: "699.00" },
    { name: "not claimed: all cost", c: FOREIGN_CASES[1], expense: "6524.00", input: null },
  ])("books what the supplier got as paid and the VAT as owed to the BIR ($name)", async ({ c, expense, input }) => {
    const doc = await upload("2026-05-01");
    await save(PREPARER, doc, c.input);
    await approve(doc, "2026-05-12");
    const rows = (await db.query(
      `select l.account_id, sum(l.debit) as dr, sum(l.credit) as cr from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
       where e.id in (select journal_entry_id from public.book_invoices where document_id = $1
                      union select s.journal_entry_id from public.book_settlements s join public.book_settlement_allocations x on x.settlement_id = s.id join public.book_invoices i on i.id = x.invoice_id where i.document_id = $1)
       group by 1`, [doc])).rows;
    const net = Object.fromEntries(rows.map((r) => [r.account_id, (Number(r.dr) - Number(r.cr)).toFixed(2)]).filter(([, v]) => v !== "0.00"));
    expect(net[acct.office_supplies]).toBe(expense);
    expect(net[acct.vat_withheld_payable]).toBe("-699.00");
    expect(Object.values(net).filter((v) => v === "-5825.00")).toHaveLength(1);
    expect(Object.values(net).filter((v) => v === input)).toHaveLength(input ? 1 : 0);
  });

  it("opens the month's 1600-VT once, for that month only, and none when the supplier charged the VAT", async () => {
    expect(await obligations()).toEqual([{ s: "2026-05-01", e: "2026-05-31", frequency: "monthly" }]);
    const doc = await upload("2026-06-01");
    await save(PREPARER, doc, FOREIGN_CASES[2].input, "2026-06-03");
    expect(await obligations()).toHaveLength(1);
    await save(PREPARER, doc, WITHHELD, "2026-07-01");
    expect((await obligations()).map((o) => o.s)).toEqual(["2026-05-01", "2026-07-01"]);
  });

  it("closes a filed month: nothing added to it, and its invoices stay approved", async () => {
    const doc = await upload("2026-08-01");
    await save(PREPARER, doc, WITHHELD, "2026-08-04");
    await approve(doc, "2026-08-04");
    const o = (await db.query(`select id from public.obligations where client_id = $1 and form = '1600-VT' and start_date = '2026-08-01'`, [client])).rows[0].id;
const filing = async (no: number, status: string, amends: string | null) =>
      (await db.query(
        `insert into public.filing_instances (client_id, obligation_id, form, rule_id, period_start, period_end, period_label, statutory_due_date, due_date, status, amendment_no, amends)
         values ($1, $2, '1600-VT', '1600VT', '2026-08-01', '2026-08-31', 'August 2026', '2026-09-10', '2026-09-10', $3, $4, $5) returning id`, [client, o, status, no, amends])).rows[0].id as string;
    const original = await filing(0, "filed", null);
    const late = await upload("2026-08-01");
    await expect(save(PREPARER, late, WITHHELD, "2026-08-20")).rejects.toThrow(/1600-VT of August 2026 is already filed/);
    await save(PREPARER, late, WITHHELD, "2026-09-01");
    await expect(db.query(`update public.documents set status = 'under_review' where id = $1`, [doc])).rejects.toThrow(/already filed/);
    // An amendment being prepared opens the month again.
    await filing(1, "prepared", original);
    await save(PREPARER, late, WITHHELD, "2026-08-20");
  });

  it("keeps the pesos when the document is read again, and lets go of them when the entry is removed", async () => {
    const doc = await upload("2026-05-01");
    await save(PREPARER, doc, WITHHELD);
    await db.query(`update public.extractions set fields = '{"party_name":"Canva","total":"100.00"}' where document_id = $1`, [doc]);
    expect(await fields(doc)).toMatchObject({ party_name: "Canva", total: "6524.00" });
    await as(PREPARER, `select public.remove_foreign_service($1)`, [doc]);
    expect(Object.keys(await fields(doc))).not.toContain("other_deduction");
  });

  it("refuses pesos as the currency, a VAT that no one charged, a claim with no VAT, and withheld VAT with no date paid", async () => {
    const doc = await upload("2026-05-01");
    await expect(as(PREPARER, `select public.save_foreign_service($1, 'PHP', 1, 0, 'client', false, null, null)`, [doc])).rejects.toThrow(/check constraint/);
    await expect(save(PREPARER, doc, { net: "1.00", vat: "0.12", vatBy: "client", claimVat: false, pesoPaid: null })).rejects.toThrow(/check constraint/);
    await expect(save(PREPARER, doc, { net: "1.00", vat: "0.00", vatBy: "none", claimVat: true, pesoPaid: null })).rejects.toThrow(/check constraint/);
    await expect(save(PREPARER, doc, WITHHELD, null)).rejects.toThrow(/date paid/);
  });

  it("is for assigned staff, never the client, and not after approval", async () => {
    const doc = await upload("2026-05-01");
    await expect(save(CONTACT, doc, WITHHELD)).rejects.toThrow(/not found/);
    await expect(save(OTHER_STAFF, doc, WITHHELD)).rejects.toThrow(/not found|assigned/);
    await save(PREPARER, doc, WITHHELD);
    expect((await as(CONTACT, `select * from public.foreign_services`)).rows).toEqual([]);
    await expect(as(PREPARER, `update public.foreign_services set net = 1 where document_id = $1`, [doc])).rejects.toThrow(/permission denied/);
    await approve(doc, "2026-05-12");
    await expect(save(PREPARER, doc, WITHHELD)).rejects.toThrow(/waiting for approval/);
  });

  it("has no policy for AI employees", async () => {
    const { rows } = await db.query(`select policyname from pg_policies where tablename = 'foreign_services'`);
    expect(rows.map((r) => r.policyname)).toEqual(["foreign_services_read"]);
  });
});
