/**
 * A document split across account titles, and amounts kept in the Books only (migration
 * 20270124000001): the account-title rows of p_codes.allocations become the invoice's
 * lines, each portion's VAT shared in proportion and summing exactly; what the rows leave
 * stays on the document's account; rows for more than the document are refused; a
 * books_only row is a BO-coded line on top of the document's figures, in the invoice and
 * its receipt but on no return or list; an NR-coded purchase with no TIN is on no SLP.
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
const DB_NAME = "document_account_lines_test";

const PREPARER = "00000000-0000-0000-0000-000000000e12";
const REVIEWER = "00000000-0000-0000-0000-000000000e13";

describe.skipIf(!url)("a document split across account titles", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let other: string;
  const acct: Record<string, string> = {};
  const otherAcct: Record<string, string> = {};
  const code: Record<string, string> = {};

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
  const upload = async (docType: "sales_invoice" | "purchase_receipt", month: string) =>
    (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', $3, $4, $4, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'under_review') returning id`,
      [client, PREPARER, docType, month],
    )).rows[0].id as string;
  const approve = (d: string, fields: Record<string, string>, account: string, codes: unknown) =>
    as(PREPARER, `select public.approve_and_post_document($1, $2, true, $3, null, $4) as r`, [d, JSON.stringify(fields), account, JSON.stringify(codes)]);
  const linesOf = async (d: string) =>
    (await db.query(
      `select a.template_key as account, l.amount::text, l.tax_amount::text, t.code
       from public.book_invoices i join public.book_invoice_lines l on l.invoice_id = i.id
       join public.ledger_accounts a on a.id = l.account_id left join public.tax_codes t on t.id = l.tax_code_id
       where i.document_id = $1 and i.voided_at is null order by l.line_no`,
      [d],
    )).rows;
  const invoiceOf = async (d: string) =>
    (await db.query(
      `select subtotal::text, tax_total::text, total::text, books_only::text, withholding::text, amount_due::text
       from public.book_invoices where document_id = $1 and voided_at is null`,
      [d],
    )).rows[0];
  // What the returns read from the Books (books_return_sources and the monthly returns), as the preparer.
  const sources = async (from: string, to: string) => {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [PREPARER]);
      return (await db.query(`select * from private.books_sources($1, $2, $3)`, [client, from, to])).rows;
    } finally {
      await db.query("rollback");
    }
  };
  const purchase = (date: string, extra: Record<string, string> = {}) => ({
    date, number: `OR-${date}`, party_name: "Molo Supply", party_tin: "123-456-789-00000", vatable: "1000.00", vat: "120.00", total: "1120.00", payment_terms: "charge", ...extra,
  });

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
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [PREPARER, REVIEWER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Preparer', 'staff'), ($2, $3, 'Reviewer', 'reviewer')`, [PREPARER, REVIEWER, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9941', 'Jaro Security Agency', 'corporation') returning id`, [brand])).rows[0].id;
    other = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9942', 'Mandurriao Trading', 'corporation') returning id`, [brand])).rows[0].id;
    for (const c of [client, other]) {
      await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [c, PREPARER, REVIEWER]);
      await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [c]);
      await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [c, JSON.stringify(templatePayload("stock_corporation"))]);
    }
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [other])).rows) otherAcct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, code from public.tax_codes`)).rows) code[r.code] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("has the BO code, on lines of either invoice", async () => {
    expect((await db.query(`select name, kind, rate::text, applies_to from public.tax_codes where code = 'BO'`)).rows[0]).toEqual({
      name: "Not for BIR (Books only)", kind: "books_only", rate: "0.0000", applies_to: "both",
    });
  });

  it("splits one VATable purchase across two accounts, the VAT shared and summing exactly", async () => {
    const d = await upload("purchase_receipt", "2026-03-01");
    // 333.33 / 666.67 of 1,000.00: VAT 40.00 / 80.00 (the last line takes the rounding).
    await approve(d, purchase("2026-03-05"), acct.office_supplies, {
      allocations: [
        { account_id: acct.office_supplies, portion: "vatable", amount: "333.33" },
        { account_id: acct.repairs_maintenance, portion: "vatable", amount: "666.67" },
      ],
    });
    const lines = await linesOf(d);
    expect(lines).toEqual([
      { account: "office_supplies", amount: "333.33", tax_amount: "40.00", code: "IVAT12-OG" },
      { account: "repairs_maintenance", amount: "666.67", tax_amount: "80.00", code: "IVAT12-OG" },
    ]);
    expect(await invoiceOf(d)).toMatchObject({ subtotal: "1000.00", tax_total: "120.00", total: "1120.00", books_only: "0.00" });

    // Rounding: three rows of a third each still carry exactly 120.00.
    const e = await upload("purchase_receipt", "2026-03-01");
    await approve(e, purchase("2026-03-06", { number: "OR-THIRDS" }), acct.office_supplies, {
      allocations: [
        { account_id: acct.office_supplies, portion: "vatable", amount: "333.33" },
        { account_id: acct.repairs_maintenance, portion: "vatable", amount: "333.33" },
        { account_id: acct.communication, portion: "vatable", amount: "333.34" },
      ],
    });
    const thirds = await linesOf(e);
    expect(thirds.map((l) => l.tax_amount)).toEqual(["40.00", "40.00", "40.00"]);
    expect((await invoiceOf(e)).tax_total).toBe("120.00");
    // The document agrees with its invoice.
    expect((await as(PREPARER, `select status from public.document_books_status($1)`, [[d, e]])).rows.map((r) => r.status)).toEqual(["agrees", "agrees"]);
  });

  it("leaves what the rows do not cover on the document's account", async () => {
    const d = await upload("purchase_receipt", "2026-03-01");
    await approve(d, purchase("2026-03-07", { number: "OR-REST" }), acct.office_supplies, {
      allocations: [{ account_id: acct.repairs_maintenance, portion: "vatable", amount: "250.00" }],
    });
    expect(await linesOf(d)).toEqual([
      { account: "repairs_maintenance", amount: "250.00", tax_amount: "30.00", code: "IVAT12-OG" },
      { account: "office_supplies", amount: "750.00", tax_amount: "90.00", code: "IVAT12-OG" },
    ]);
  });

  it("refuses rows for more than the document shows", async () => {
    const d = await upload("purchase_receipt", "2026-03-01");
    await expect(
      approve(d, purchase("2026-03-08", { number: "OR-OVER" }), acct.office_supplies, {
        allocations: [
          { account_id: acct.office_supplies, portion: "vatable", amount: "600.00" },
          { account_id: acct.repairs_maintenance, portion: "vatable", amount: "400.01" },
        ],
      }),
    ).rejects.toThrow(/The account-title rows for VATable add up to more than the document shows/);
    expect((await db.query(`select status from public.documents where id = $1`, [d])).rows[0].status).toBe("under_review");
  });

  it("refuses another client's account, an inactive account, a portion the document lacks and a bad amount", async () => {
    const d = await upload("purchase_receipt", "2026-03-01");
    const go = (alloc: unknown) => approve(d, purchase("2026-03-09", { number: "OR-BAD" }), acct.office_supplies, { allocations: [alloc] });
    await expect(go({ account_id: otherAcct.repairs_maintenance, portion: "vatable", amount: "100.00" })).rejects.toThrow(/Account-title row 1: choose an active account title of this client/);
    await db.query(`update public.ledger_accounts set active = false where id = $1`, [acct.meals]);
    await expect(go({ account_id: acct.meals, portion: "vatable", amount: "100.00" })).rejects.toThrow(/choose an active account title of this client/);
    await expect(go({ account_id: "not-a-uuid", portion: "vatable", amount: "100.00" })).rejects.toThrow(/choose an active account title/);
    await expect(go({ account_id: acct.repairs_maintenance, portion: "vat_exempt", amount: "100.00" })).rejects.toThrow(/the document has no vat_exempt amount/);
    await expect(go({ account_id: acct.repairs_maintenance, portion: "vatable", amount: "0" })).rejects.toThrow(/enter an amount above zero/);
    await expect(go({ account_id: acct.repairs_maintenance, portion: "vatable", amount: "-5" })).rejects.toThrow(/enter an amount above zero/);
    // BO is not for the document's own amounts.
    await expect(
      approve(d, purchase("2026-03-09", { number: "OR-BAD" }), acct.office_supplies, { lines: [{ portion: "vatable", tax_code_id: code.BO }] }),
    ).rejects.toThrow(/only for account-title rows/);
    // Nor for an income or expense account.
    await expect(go({ account_id: acct.office_supplies, portion: "books_only", amount: "100.00" })).rejects.toThrow(/goes only on an asset, liability or equity account/);
    expect((await db.query(`select status from public.documents where id = $1`, [d])).rows[0].status).toBe("under_review");
  });

  it("adds a books_only row on top of a sale: in the invoice and its receipt, not in the SLS or 2550Q figures", async () => {
    const d = await upload("sales_invoice", "2026-04-01");
    // A security agency's billing: 10,000 + VAT is its service income; 50,000 of guards' pay is Due to Guards.
    const fields = { date: "2026-04-10", number: "SI-0501", party_name: "Iloilo Mall", party_tin: "987-654-321-00000", vatable: "10000.00", vat: "1200.00", total: "11200.00", withholding: "200.00", atc: "WC160", payment_terms: "cash" };
    const codes = { allocations: [{ account_id: acct.other_payables, portion: "books_only", amount: "50000.00" }] };
    await approve(d, fields, acct.sales, codes);
    expect(await linesOf(d)).toEqual([
      { account: "sales", amount: "10000.00", tax_amount: "1200.00", code: "OVAT12" },
      { account: "other_payables", amount: "50000.00", tax_amount: "0.00", code: "BO" },
    ]);
    // The customer pays 61,200 less the 200 CWT (on the 10,000 only).
    expect(await invoiceOf(d)).toEqual({ subtotal: "60000.00", tax_total: "1200.00", total: "61200.00", books_only: "50000.00", withholding: "200.00", amount_due: "61000.00" });
    const receipt = (await db.query(`select s.amount::text from public.book_settlements s where s.document_id = $1 and s.voided_at is null`, [d])).rows[0];
    expect(receipt).toEqual({ amount: "61000.00" });

    const rows = (await sources("2026-04-01", "2026-04-30")).filter((r) => r.document_id === d);
    const sale = rows.find((r) => r.source === "sales_invoice");
    expect(sale).toMatchObject({ vatable: "10000.00", vat: "1200.00", vat_exempt: "0.00", zero_rated: "0.00", non_vat: "0.00", total: "11200.00", uncoded: "0.00" });
    // The SAWT's income payment is the 10,000, not the 60,000.
    expect(rows.find((r) => r.source === "bir_2307_received")).toMatchObject({ total: "10000.00", withholding: "200.00" });
    // The register keeps what the document says.
    expect((await db.query(`select vatable::text, total::text from public.register_lines where document_id = $1`, [d])).rows[0]).toEqual({ vatable: "10000.00", total: "11200.00" });
    expect((await as(PREPARER, `select status from public.document_books_status($1)`, [[d]])).rows[0].status).toBe("agrees");
    expect((await as(PREPARER, `select count(*)::int as n from public.document_books_reconciliation($1, '2026-04-01', '2026-04-30') where document_id = $2`, [client, d])).rows[0].n).toBe(0);

    // Corrected and approved again with the rows: voided and posted afresh, the same way.
    await approve(d, { ...fields, number: "SI-0501A" }, acct.sales, codes);
    expect(await invoiceOf(d)).toMatchObject({ total: "61200.00", books_only: "50000.00" });
    expect((await db.query(`select count(*)::int as n from public.book_invoices where document_id = $1`, [d])).rows[0].n).toBe(2);
  });

  it("posts a sale with no invoice of its own as its books_only rows alone, on no SLS, 2550Q or 2551Q", async () => {
    const d = await upload("sales_invoice", "2026-04-01");
    await approve(d, { date: "2026-04-15", party_name: "Iloilo Mall", no_tin: "1", payment_terms: "cash" }, acct.sales, {
      lines: [],
      allocations: [{ account_id: acct.other_payables, portion: "books_only", amount: "30000.00" }],
    });
    expect(await linesOf(d)).toEqual([{ account: "other_payables", amount: "30000.00", tax_amount: "0.00", code: "BO" }]);
    expect(await invoiceOf(d)).toEqual({ subtotal: "30000.00", tax_total: "0.00", total: "30000.00", books_only: "30000.00", withholding: "0.00", amount_due: "30000.00" });
    expect((await db.query(`select amount::text from public.book_settlements where document_id = $1 and voided_at is null`, [d])).rows[0]).toEqual({ amount: "30000.00" });
    const rows = (await sources("2026-04-01", "2026-04-30")).filter((r) => r.document_id === d);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "sales_invoice", vatable: "0.00", vat_exempt: "0.00", zero_rated: "0.00", non_vat: "0.00", vat: "0.00", total: "0.00", uncoded: "0.00" });
    expect((await as(PREPARER, `select status from public.document_books_status($1)`, [[d]])).rows[0].status).toBe("agrees");
  });

  it("keeps a books_only purchase row off the SLP and the 2307 issued", async () => {
    const d = await upload("purchase_receipt", "2026-04-01");
    await approve(d, purchase("2026-04-12", { number: "OR-BILL", withholding: "10.00", atc: "WC158" }), acct.office_supplies, {
      allocations: [{ account_id: acct.other_receivables, portion: "books_only", amount: "500.00" }],
    });
    expect(await invoiceOf(d)).toMatchObject({ subtotal: "1500.00", total: "1620.00", books_only: "500.00", withholding: "10.00" });
    const rows = (await sources("2026-04-01", "2026-04-30")).filter((r) => r.document_id === d);
    expect(rows.filter((r) => r.source === "purchase_receipt")).toHaveLength(1);
    expect(rows.find((r) => r.source === "purchase_receipt")).toMatchObject({ vatable: "1000.00", vat: "120.00", total: "1120.00", uncoded: "0.00" });
    expect(rows.find((r) => r.source === "bir_2307_issued")).toMatchObject({ total: "1000.00", withholding: "10.00" });
    const data = (await as(PREPARER, `select public.books_2307_data($1, '2026-04-01', '2026-04-30') as d`, [client])).rows[0].d;
    expect(data.rows.find((r: { reference: string }) => r.reference === "OR-BILL")).toMatchObject({ income_payment: "1000.00", withholding: "10.00" });
  });

  it("works out a manual invoice's withholding without its BO lines", async () => {
    const inv = (
      await as(PREPARER, `select public.save_book_invoice($1, $2) as id`, [
        client,
        JSON.stringify({
          kind: "sales", party_name: "Iloilo Mall", issue_date: "2026-04-20", withholding_code_id: code.WC160,
          lines: [
            { account_id: acct.sales, amount: "1000.00", tax_code_id: code.OVAT12 },
            { account_id: acct.other_payables, amount: "9000.00", tax_code_id: code.BO },
          ],
        }),
      ])
    ).rows[0].id;
    expect((await db.query(`select withholding::text, books_only::text from public.book_invoices where id = $1`, [inv])).rows[0]).toEqual({ withholding: "20.00", books_only: "9000.00" });
  });

  it("posts a purchase with no invoice or TIN coded NR, and keeps it off the SLP", async () => {
    const d = await upload("purchase_receipt", "2026-05-01");
    await approve(d, { date: "2026-05-03", party_name: "Sari-sari store", total: "350.00", payment_terms: "cash" }, acct.office_supplies, {
      lines: [{ portion: "total", tax_code_id: code.NR }],
    });
    expect(await linesOf(d)).toEqual([{ account: "office_supplies", amount: "350.00", tax_amount: "0.00", code: "NR" }]);
    expect((await sources("2026-05-01", "2026-05-31")).filter((r) => r.document_id === d)).toEqual([]);

    // ND likewise.
    const e = await upload("purchase_receipt", "2026-05-01");
    await approve(e, { date: "2026-05-04", party_name: "Traffic fine", total: "1000.00", payment_terms: "cash" }, acct.office_supplies, {
      lines: [{ portion: "total", tax_code_id: code.ND }],
    });
    expect((await linesOf(e))[0]).toMatchObject({ code: "ND", tax_amount: "0.00" });
    expect((await sources("2026-05-01", "2026-05-31")).filter((r) => r.document_id === e)).toEqual([]);
  });
});
