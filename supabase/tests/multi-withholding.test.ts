/**
 * Several withholding ATCs on one invoice, and WB080 for a non-VAT seller (migration
 * 20270126000001): an invoice's withholding is its rows in book_invoice_withholdings (one
 * per ATC; a single code is one row, backfilled for old invoices), posted as one CWT
 * receivable or EWT payable line for the total; the returns from the Books report each
 * row with its own ATC, income payment and tax withheld; a document's withholding_lines
 * fill register_lines.withholdings and post one row each; a 2307 received matches by any
 * of the invoice's ATCs; WB080 is a non-VAT seller's percentage tax withheld, on the
 * percentage-tax side of the SAWT.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { templatePayload } from "../../src/lib/ledger/coa";
import { atcKind } from "../../src/lib/returns/forms/business/atc";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "multi_withholding_test";

const PREPARER = "00000000-0000-0000-0000-000000000f12";
const REVIEWER = "00000000-0000-0000-0000-000000000f13";
const CITY = "222-333-444";

describe.skipIf(!url)("several withholding ATCs on one invoice", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let nonVat: string;
  const acct: Record<string, string> = {};
  const nvAcct: Record<string, string> = {};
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
  const save = async (c: string, inv: object) => (await as(PREPARER, `select public.save_book_invoice($1, $2) as id`, [c, JSON.stringify(inv)])).rows[0].id as string;
  const invoice = async (id: string) =>
    (await db.query(
      `select i.withholding::text, i.withholding_code_id, i.vat_withheld::text, v.code as vat_code, i.total::text, i.amount_due::text, i.journal_entry_id
       from public.book_invoices i left join public.tax_codes v on v.id = i.vat_withholding_code_id where i.id = $1`,
      [id],
    )).rows[0];
  const rowsOf = async (id: string) =>
    (await db.query(
      `select x.n, t.code, x.base::text, x.amount::text from public.book_invoice_withholdings x
       left join public.tax_codes t on t.id = x.tax_code_id where x.invoice_id = $1 order by x.n`,
      [id],
    )).rows;
  const journal = async (e: string) =>
    (await db.query(`select a.template_key as acct, l.debit, l.credit from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where l.entry_id = $1 order by l.line_no`, [e])).rows.map(
      (r) => [r.acct, r.debit, r.credit],
    );
  const sources = async (c: string, from: string, to: string) => {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [PREPARER]);
      return (await db.query(`select * from private.books_sources($1, $2, $3)`, [c, from, to])).rows;
    } finally {
      await db.query("rollback");
    }
  };
  const upload = async (c: string, docType: string, month: string) =>
    (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', $3, $4, $4, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'under_review') returning id`,
      [c, PREPARER, docType, month],
    )).rows[0].id as string;
  const approve = (d: string, fields: Record<string, string>, account: string, codes: unknown) =>
    as(PREPARER, `select public.approve_and_post_document($1, $2, true, $3, null, $4) as r`, [d, JSON.stringify(fields), account, JSON.stringify(codes)]);
  const invoiceOfDoc = async (d: string) => (await db.query(`select id from public.book_invoices where document_id = $1 and voided_at is null`, [d])).rows[0].id as string;
  const lines2 = (x: object) => JSON.stringify(x);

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
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9951', 'Molo Trading', 'corporation') returning id`, [brand])).rows[0].id;
    nonVat = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9952', 'Arevalo Printing', 'corporation') returning id`, [brand])).rows[0].id;
    for (const [c, form] of [[client, "2550Q"], [nonVat, "2551Q"]]) {
      await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [c, PREPARER, REVIEWER]);
      await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, $2, 'quarterly', '2020-01-01')`, [c, form]);
      await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [c, JSON.stringify(templatePayload("stock_corporation"))]);
    }
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [nonVat])).rows) nvAcct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, code from public.tax_codes`)).rows) code[r.code] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("has WB080, a sales-only government withholding of percentage tax", async () => {
    expect((await db.query(`select name, kind, rate::text, atc, applies_to from public.tax_codes where code = 'WB080'`)).rows[0]).toEqual({
      name: "WB080 Government withholding of percentage tax 3%", kind: "govt_pt_withheld", rate: "0.0300", atc: "WB080", applies_to: "sales",
    });
    // A withholding kind carries an ATC.
    await expect(db.query(`insert into public.tax_codes (code, name, kind, rate) values ('WB999', 'x', 'govt_pt_withheld', 0.03)`)).rejects.toThrow(/tax_codes_withholding_atc_check/);
  });

  it("keeps a single-code invoice as before, as one row, and the backfill gives the same rows", async () => {
    const sale = await save(client, {
      kind: "sales", party_name: "Iloilo Mall", party_tin: "987-654-321-00000", reference: "SI-1", issue_date: "2026-03-02", withholding_code_id: code.WC160,
      lines: [{ account_id: acct.sales, amount: "10000", tax_code_id: code.OVAT12 }],
    });
    expect(await invoice(sale)).toMatchObject({ withholding: "200.00", withholding_code_id: code.WC160, amount_due: "11000.00" });
    expect(await rowsOf(sale)).toEqual([{ n: 1, code: "WC160", base: "10000.00", amount: "200.00" }]);
    // An amount withheld with no code chosen is a row with no code; nothing withheld, no row.
    const nocode = await save(client, {
      kind: "purchase", party_name: "Molo Supply", reference: "OR-1", issue_date: "2026-03-03", withholding: "15.00",
      lines: [{ account_id: acct.office_supplies, amount: "1500", tax_code_id: code["IVAT12-OG"] }],
    });
    expect(await rowsOf(nocode)).toEqual([{ n: 1, code: null, base: "1500.00", amount: "15.00" }]);
    const none = await save(client, { kind: "sales", party_name: "Walk-in", issue_date: "2026-03-03", lines: [{ account_id: acct.sales, amount: "500", tax_code_id: code.OVAT12 }] });
    expect(await rowsOf(none)).toEqual([]);

    const rows = (await sources(client, "2026-03-01", "2026-03-31")).filter((r) => r.invoice_id === sale && r.source === "bir_2307_received");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ atc: "WC160", tax_code: "WC160", total: "10000.00", withholding: "200.00" });

    // The migration's backfill, run again over these invoices, gives the very same rows.
    const all = `select invoice_id, n, tax_code_id, base::text, amount::text from public.book_invoice_withholdings order by invoice_id, n`;
    const before = (await db.query(all)).rows;
    const migration = read("migrations/20270126000001_multi_atc_withholding.sql");
    const backfill = migration.slice(migration.indexOf("insert into public.book_invoice_withholdings (client_id, invoice_id, n, tax_code_id, base, amount)\nselect"));
    await db.query("delete from public.book_invoice_withholdings");
    await db.query(backfill.slice(0, backfill.indexOf(";") + 1));
    expect((await db.query(all)).rows).toEqual(before);
  });

  it("posts a sale with WC158 and WC160 (and WV010) as one CWT receivable line, and reports each ATC", async () => {
    const id = await save(client, {
      kind: "sales", party_name: "Province of Iloilo", party_tin: `${CITY}-00000`, reference: "SI-2", issue_date: "2026-03-05",
      vat_withholding_code_id: code.WV010,
      withholdings: [
        { tax_code_id: code.WC158, amount: "1000.00" },
        { tax_code_id: code.WC160, amount: "2000.00" },
      ],
      lines: [
        { account_id: acct.sales, amount: "100000", tax_code_id: code.OVAT12, description: "Goods" },
        { account_id: acct.sales, amount: "100000", tax_code_id: code.OVAT12, description: "Services" },
      ],
    });
    // 224,000 less CWT 3,000 and VAT withheld 5% of 200,000.
    const inv = await invoice(id);
    expect(inv).toMatchObject({ withholding: "3000.00", withholding_code_id: null, vat_withheld: "10000.00", vat_code: "WV010", total: "224000.00", amount_due: "211000.00" });
    expect(await rowsOf(id)).toEqual([
      { n: 1, code: "WC158", base: "100000.00", amount: "1000.00" },
      { n: 2, code: "WC160", base: "100000.00", amount: "2000.00" },
    ]);
    expect(await journal(inv.journal_entry_id)).toEqual([
      ["accounts_receivable", "211000.00", "0.00"],
      ["cwt", "3000.00", "0.00"],
      ["vat_withheld", "10000.00", "0.00"],
      ["sales", "0.00", "100000.00"],
      ["sales", "0.00", "100000.00"],
      ["output_vat", "0.00", "24000.00"],
    ]);
    const rows = (await sources(client, "2026-03-01", "2026-03-31")).filter((r) => r.invoice_id === id && r.source === "bir_2307_received");
    expect(rows.map((r) => [r.atc, r.tax_code, r.total, r.withholding])).toEqual([
      ["WC158", "WC158", "100000.00", "1000.00"],
      ["WC160", "WC160", "100000.00", "2000.00"],
      ["WV010", "WV010", "200000.00", "10000.00"],
    ]);

    // The 2307 tracker lists the invoice's ATCs and rows.
    const tracker = (await as(PREPARER, `select public.cwt_2307_tracker($1, '2026-03-01', '2026-03-31') as t`, [client])).rows[0].t;
    expect(tracker.invoices.find((i: { invoice_id: string }) => i.invoice_id === id)).toMatchObject({
      atc: "WC158, WC160", withholding: "3000.00",
      withholdings: [{ atc: "WC158", amount: "1000.00", base: "100000.00" }, { atc: "WC160", amount: "2000.00", base: "100000.00" }],
    });

    // A customer's 2307 matches the invoice by any of its ATCs, not by one it lacks.
    const cert = async (atc: string, extra: Record<string, string> = {}) => {
      const d = await upload(client, "bir_2307_received", "2026-04-01");
      await as(PREPARER, `select public.approve_document($1, $2)`, [d, JSON.stringify({ date: "2026-04-05", party_tin: CITY, atc, withholding: "3000.00", ...extra })]);
      return d;
    };
    const wrong = await cert("WC100");
    expect((await as(PREPARER, `select public.post_document_to_books($1, null, null, null) as r`, [wrong])).rows[0].r).toEqual({ cwt_marked: 0 });
    const right = await cert("WC160", { withholding_lines: lines2([{ atc: "WC160", amount: "2000.00" }, { atc: "WC158", amount: "1000.00" }]) });
    expect((await as(PREPARER, `select public.post_document_to_books($1, null, null, null) as r`, [right])).rows[0].r).toEqual({ cwt_marked: 1 });
    expect((await db.query(`select cwt_document_id from public.book_invoices where id = $1`, [id])).rows[0].cwt_document_id).toBe(right);
    expect((await db.query(`select withholdings from public.register_lines where document_id = $1`, [right])).rows[0].withholdings).toEqual([
      { atc: "WC160", amount: 2000.0 },
      { atc: "WC158", amount: 1000.0 },
    ]);

    // Edited back to one code: one row again.
    await save(client, {
      id, kind: "sales", party_name: "Province of Iloilo", reference: "SI-2", issue_date: "2026-03-05", withholding_code_id: code.WC158,
      lines: [{ account_id: acct.sales, amount: "100000", tax_code_id: code.OVAT12 }],
    });
    expect(await rowsOf(id)).toEqual([{ n: 1, code: "WC158", base: "100000.00", amount: "1000.00" }]);
    expect(await invoice(id)).toMatchObject({ withholding: "1000.00", withholding_code_id: code.WC158 });
  });

  it("feeds the QAP, 1601-EQ and the 2307s issued from a purchase with WC010 and WC158, per ATC", async () => {
    const id = await save(client, {
      kind: "purchase", party_name: "Jaro Consultants", party_tin: "123-123-123-00000", reference: "OR-2", issue_date: "2026-03-10",
      withholdings: [
        { tax_code_id: code.WC010, amount: "1000.00" },
        { tax_code_id: code.WC158, amount: "50.00", base: "5000.00" },
      ],
      lines: [
        { account_id: acct.professional_fees, amount: "10000", tax_code_id: code["IVAT12-S"] },
        { account_id: acct.office_supplies, amount: "5000", tax_code_id: code["IVAT12-OG"] },
      ],
    });
    const inv = await invoice(id);
    expect(inv).toMatchObject({ withholding: "1050.00", withholding_code_id: null, total: "16800.00", amount_due: "15750.00" });
    expect((await journal(inv.journal_entry_id)).filter(([a]) => a === "ewt_payable" || a === "accounts_payable")).toEqual([
      ["accounts_payable", "0.00", "15750.00"],
      ["ewt_payable", "0.00", "1050.00"],
    ]);
    const rows = (await sources(client, "2026-03-01", "2026-03-31")).filter((r) => r.invoice_id === id && r.source === "bir_2307_issued");
    expect(rows.map((r) => [r.atc, r.total, r.withholding])).toEqual([
      ["WC010", "10000.00", "1000.00"],
      ["WC158", "5000.00", "50.00"],
    ]);
    const data = (await as(PREPARER, `select public.books_2307_data($1, '2026-03-01', '2026-03-31') as d`, [client])).rows[0].d;
    expect(data.rows.filter((r: { invoice_id: string }) => r.invoice_id === id).map((r: Record<string, unknown>) => [r.line, r.atc, r.tax_code_rate, r.income_payment, r.withholding])).toEqual([
      [1, "WC010", "0.1000", "10000.00", "1000.00"],
      [2, "WC158", "0.0100", "5000.00", "50.00"],
    ]);

    // What the 1601-EQ declares: one item for the invoice, its ATCs in the fingerprint.
    const ob = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '1601-EQ', 'quarterly', '2026-01-01') returning id`, [client])).rows[0].id;
    const f = (await db.query(
      `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, status)
       values ($1, $2, '1601-EQ', 'FY2026-Q1', '2026-01-01', '2026-03-31', '1601EQ', '2026-04-30', '2026-04-30', 'not_started') returning id`,
      [ob, client],
    )).rows[0].id;
    const items = (await db.query(`select * from private.filing_item_rows($1) where book_invoice_id = $2`, [f, id])).rows;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ tax: "1050.00", atc: "WC010, WC158" });
    const print = items[0].fingerprint;
    await db.query(`update public.book_invoice_withholdings set base = 6000 where invoice_id = $1 and n = 2`, [id]);
    expect((await db.query(`select fingerprint from private.filing_item_rows($1) where book_invoice_id = $2`, [f, id])).rows[0].fingerprint).not.toBe(print);
  });

  it("refuses a code that is not a withholding code, a code twice and an amount not above zero", async () => {
    const go = (withholdings: unknown) =>
      save(client, { kind: "sales", party_name: "X", issue_date: "2026-03-12", withholdings, lines: [{ account_id: acct.sales, amount: "1000", tax_code_id: code.OVAT12 }] });
    await expect(go([{ tax_code_id: code.OVAT12, amount: "10.00" }])).rejects.toThrow(/Withholding row 1: choose an active withholding tax code/);
    await expect(go([{ tax_code_id: code.WV010, amount: "10.00" }])).rejects.toThrow(/Withholding row 1: choose an active withholding tax code/);
    await expect(go([{ tax_code_id: "nope", amount: "10.00" }])).rejects.toThrow(/Withholding row 1: choose an active withholding tax code/);
    await expect(go([{ tax_code_id: code.WC158, amount: "10.00" }, { tax_code_id: code.WC160, amount: "0" }])).rejects.toThrow(/Withholding row 2: enter the amount withheld, above zero/);
    await expect(go([{ tax_code_id: code.WC158, amount: "-5" }])).rejects.toThrow(/above zero/);
    await expect(go([{ tax_code_id: code.WC158, amount: "5" }, { tax_code_id: code.WC158, amount: "5" }])).rejects.toThrow(/WC158 is already on another row/);
    await expect(go({ tax_code_id: code.WC158, amount: "5" })).rejects.toThrow(/must be a list/);
    // Nor can a row be written with another kind of code directly.
    const inv = await save(client, { kind: "sales", party_name: "X", issue_date: "2026-03-12", withholding_code_id: code.WC158, lines: [{ account_id: acct.sales, amount: "1000", tax_code_id: code.OVAT12 }] });
    await expect(db.query(`update public.book_invoice_withholdings set tax_code_id = $1 where invoice_id = $2`, [code.WV010, inv])).rejects.toThrow(/takes a withholding tax code/);
    await expect(db.query(`update public.book_invoice_withholdings set amount = 0 where invoice_id = $1`, [inv])).rejects.toThrow(/check/);
    // Staff cannot write the rows: there is no write policy.
    await expect(as(PREPARER, `delete from public.book_invoice_withholdings where invoice_id = $1 returning id`, [inv]).then((r) => r.rowCount)).resolves.toBe(0);
    expect((await as(PREPARER, `select count(*)::int as n from public.book_invoice_withholdings where invoice_id = $1`, [inv])).rows[0].n).toBe(1);
  });

  it("posts a document's withholding_lines as one row each, and fills the register", async () => {
    const fields = {
      date: "2026-04-08", number: "SI-0601", party_name: "Province of Iloilo", party_tin: `${CITY}-00000`, vatable: "150000.00", vat: "18000.00", total: "168000.00",
      withholding: "2000.00", atc: "WC158", payment_terms: "charge",
      withholding_lines: lines2([{ atc: "WC158", amount: "1000.00" }, { atc: "WC160", amount: "1000.00" }]),
    };
    const d = await upload(client, "sales_invoice", "2026-04-01");
    await approve(d, fields, acct.sales, {});
    expect((await db.query(`select atc, withholding::text, withholdings from public.register_lines where document_id = $1`, [d])).rows[0]).toEqual({
      atc: "WC158", withholding: "2000.00", withholdings: [{ atc: "WC158", amount: 1000.0 }, { atc: "WC160", amount: 1000.0 }],
    });
    const id = await invoiceOfDoc(d);
    expect(await rowsOf(id)).toEqual([
      { n: 1, code: "WC158", base: "100000.00", amount: "1000.00" },
      { n: 2, code: "WC160", base: "50000.00", amount: "1000.00" },
    ]);
    expect(await invoice(id)).toMatchObject({ withholding: "2000.00", withholding_code_id: null });
    expect((await as(PREPARER, `select status from public.document_books_status($1)`, [[d]])).rows[0].status).toBe("agrees");

    // The review form's rows (by tax code, with a base) win; they must add up to the document.
    const e = await upload(client, "sales_invoice", "2026-04-01");
    const codes = { withholdings: [{ tax_code_id: code.WC160, amount: "1500.00", base: "75000.00" }, { tax_code_id: code.WC158, amount: "500.00" }] };
    await approve(e, { ...fields, number: "SI-0602" }, acct.sales, codes);
    expect(await rowsOf(await invoiceOfDoc(e))).toEqual([
      { n: 1, code: "WC160", base: "75000.00", amount: "1500.00" },
      { n: 2, code: "WC158", base: "50000.00", amount: "500.00" },
    ]);
    const g = await upload(client, "sales_invoice", "2026-04-01");
    await expect(approve(g, { ...fields, number: "SI-0603" }, acct.sales, { withholdings: [{ tax_code_id: code.WC160, amount: "1500.00" }] })).rejects.toThrow(
      /The withholding rows add up to 1,500.00, but the document shows 2,000.00 withheld/,
    );
    // Rows that do not add up to the withholding, or with no ATC, are refused at approval.
    await expect(approve(g, { ...fields, number: "SI-0603", withholding: "2500.00" }, acct.sales, {})).rejects.toThrow(/must add up to the tax withheld/);
    await expect(approve(g, { ...fields, number: "SI-0603", withholding_lines: lines2([{ atc: "", amount: "2000.00" }]) }, acct.sales, {})).rejects.toThrow(/Withholding row 1: enter the ATC/);
    expect((await db.query(`select status from public.documents where id = $1`, [g])).rows[0].status).toBe("under_review");

    // Without withholding_lines the register has none.
    const h = await upload(client, "sales_invoice", "2026-04-01");
    await approve(h, { ...fields, number: "SI-0604", withholding: "1500.00", atc: "WC158", withholding_lines: "" }, acct.sales, {});
    expect((await db.query(`select withholdings from public.register_lines where document_id = $1`, [h])).rows[0].withholdings).toBeNull();
    expect(await rowsOf(await invoiceOfDoc(h))).toEqual([{ n: 1, code: "WC158", base: "150000.00", amount: "1500.00" }]);
  });

  it("books a non-VAT seller's WB080 as business tax withheld, reported as percentage tax, not VAT", async () => {
    const id = await save(nonVat, {
      kind: "sales", party_name: "City of Iloilo", party_tin: `${CITY}-00000`, reference: "SI-NV1", issue_date: "2026-05-04", vat_withholding_code_id: code.WB080,
      withholding_code_id: code.WC160,
      lines: [{ account_id: nvAcct.sales, amount: "10000", tax_code_id: code.NVS }],
    });
    const inv = await invoice(id);
    expect(inv).toMatchObject({ vat_withheld: "300.00", vat_code: "WB080", withholding: "200.00", amount_due: "9500.00" });
    expect(await journal(inv.journal_entry_id)).toEqual([
      ["accounts_receivable", "9500.00", "0.00"],
      ["cwt", "200.00", "0.00"],
      ["vat_withheld", "300.00", "0.00"],
      ["sales", "0.00", "10000.00"],
    ]);
    const rows = (await sources(nonVat, "2026-05-01", "2026-05-31")).filter((r) => r.invoice_id === id && r.source === "bir_2307_received");
    expect(rows.map((r) => [r.atc, r.tax_code, r.total, r.withholding])).toEqual([
      ["WB080", "WB080", "10000.00", "300.00"],
      ["WC160", "WC160", "10000.00", "200.00"],
    ]);
    // The returns put a WB ATC in the 2551Q's SAWT (percentage tax), never the 2550Q item 16.
    expect(atcKind("WB080")).toBe("percentage");
    expect(atcKind("WV010")).not.toBe("percentage");

    // On an invoice with Output VAT it is refused.
    await expect(save(client, {
      kind: "sales", party_name: "City of Iloilo", issue_date: "2026-05-04", vat_withholding_code_id: code.WB080,
      lines: [{ account_id: acct.sales, amount: "10000", tax_code_id: code.OVAT12 }],
    })).rejects.toThrow(/WB080 is the percentage tax withheld from a non-VAT seller/);
    // Not on a purchase, nor as an income-tax withholding row.
    await expect(save(nonVat, { kind: "purchase", party_name: "X", issue_date: "2026-05-04", vat_withholding_code_id: code.WB080, lines: [{ account_id: nvAcct.office_supplies, amount: "100" }] })).rejects.toThrow(/goes only on a Sales Invoice/);
    await expect(save(nonVat, { kind: "sales", party_name: "X", issue_date: "2026-05-04", withholdings: [{ tax_code_id: code.WB080, amount: "3.00" }], lines: [{ account_id: nvAcct.sales, amount: "100", tax_code_id: code.NVS }] })).rejects.toThrow(/choose an active withholding tax code/);

    // A non-VAT seller's document with tax withheld by the government is suggested WB080.
    const d = await upload(nonVat, "sales_invoice", "2026-05-01");
    await approve(d, { date: "2026-05-06", number: "SI-NV2", party_name: "City of Iloilo", party_tin: `${CITY}-00000`, total: "20000.00", vat_withheld: "600.00", payment_terms: "charge" }, nvAcct.sales, {});
    expect(await invoice(await invoiceOfDoc(d))).toMatchObject({ vat_withheld: "600.00", vat_code: "WB080" });
  });
});
