/**
 * One purchase receipt, several SLP categories (migration 20270125000001): the approved
 * fields vatable_capital / vatable_goods / vatable_services go to the register line
 * (adding up to vatable); the Purchase Invoice has one line per non-zero category coded
 * IVAT12-CG / IVAT12-OG / IVAT12-S, the VAT shared in proportion and summing exactly;
 * account-title rows split a category's portion as they split vatable; the returns from
 * the Books report each category; a receipt without the split posts as before.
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
const DB_NAME = "mixed_slp_categories_test";

const PREPARER = "00000000-0000-0000-0000-000000000e22";
const REVIEWER = "00000000-0000-0000-0000-000000000e23";

describe.skipIf(!url)("a purchase receipt with several SLP categories", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  const acct: Record<string, string> = {};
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
  const upload = async (month: string) =>
    (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', 'purchase_receipt', $3, $3, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'under_review') returning id`,
      [client, PREPARER, month],
    )).rows[0].id as string;
  const approve = (d: string, fields: Record<string, string | null>, account: string, codes: unknown = null) =>
    as(PREPARER, `select public.approve_and_post_document($1, $2, true, $3, null, $4) as r`, [d, JSON.stringify(fields), account, codes == null ? null : JSON.stringify(codes)]);
  const linesOf = async (d: string) =>
    (await db.query(
      `select a.template_key as account, l.amount::text, l.tax_amount::text, t.code
       from public.book_invoices i join public.book_invoice_lines l on l.invoice_id = i.id
       join public.ledger_accounts a on a.id = l.account_id left join public.tax_codes t on t.id = l.tax_code_id
       where i.document_id = $1 and i.voided_at is null order by l.line_no`,
      [d],
    )).rows;
  const invoiceOf = async (d: string) =>
    (await db.query(`select subtotal::text, tax_total::text, total::text from public.book_invoices where document_id = $1 and voided_at is null`, [d])).rows[0];
  const registerOf = async (d: string) =>
    (await db.query(
      `select vatable::text, vat::text, slp_category, vatable_capital::text, vatable_goods::text, vatable_services::text
       from public.register_lines where document_id = $1`,
      [d],
    )).rows[0];
  const sources = async (from: string, to: string) => {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [PREPARER]);
      return (await db.query(`select * from private.books_sources($1, $2, $3)`, [client, from, to])).rows;
    } finally {
      await db.query("rollback");
    }
  };
  const status = async (d: string) => (await as(PREPARER, `select status from public.document_books_status($1)`, [[d]])).rows[0].status;
  // Goods 1,000 + services 2,000 net, VAT 360.
  const mixed = (date: string, extra: Record<string, string | null> = {}) => ({
    date, number: `OR-${date}`, party_name: "Molo Hardware", party_tin: "123-456-789-00000", payment_terms: "charge",
    vatable: "3000.00", vatable_goods: "1000.00", vatable_services: "2000.00", vat: "360.00", total: "3360.00", slp_category: null, ...extra,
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
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9951', 'Arevalo Builders', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [client, PREPARER, REVIEWER]);
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [client]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, code from public.tax_codes`)).rows) code[r.code] = r.id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("keeps each category on the register line and posts one invoice line per category", async () => {
    const d = await upload("2026-03-01");
    await approve(d, mixed("2026-03-05"), acct.office_supplies);
    expect(await registerOf(d)).toEqual({
      vatable: "3000.00", vat: "360.00", slp_category: null, vatable_capital: null, vatable_goods: "1000.00", vatable_services: "2000.00",
    });
    expect(await linesOf(d)).toEqual([
      { account: "office_supplies", amount: "1000.00", tax_amount: "120.00", code: "IVAT12-OG" },
      { account: "office_supplies", amount: "2000.00", tax_amount: "240.00", code: "IVAT12-S" },
    ]);
    expect(await invoiceOf(d)).toEqual({ subtotal: "3000.00", tax_total: "360.00", total: "3360.00" });
    expect(await status(d)).toBe("agrees");

    // The returns from the Books: one purchase row per category.
    const rows = (await sources("2026-03-01", "2026-03-31")).filter((r) => r.document_id === d && r.source === "purchase_receipt");
    expect(rows.map((r) => ({ slp: r.slp_category, vatable: r.vatable, vat: r.vat, total: r.total })).sort((a, b) => a.slp.localeCompare(b.slp))).toEqual([
      { slp: "other_goods", vatable: "1000.00", vat: "120.00", total: "1120.00" },
      { slp: "services", vatable: "2000.00", vat: "240.00", total: "2240.00" },
    ]);
  });

  it("names the one category of a split with a single non-zero amount", async () => {
    const d = await upload("2026-03-01");
    await approve(d, mixed("2026-03-06", { vatable: "500.00", vatable_goods: null, vatable_services: null, vatable_capital: "500.00", vat: "60.00", total: "560.00" }), acct.office_supplies);
    expect(await registerOf(d)).toMatchObject({ slp_category: "capital_goods", vatable_capital: "500.00", vatable_goods: null, vatable_services: null });
    expect(await linesOf(d)).toEqual([{ account: "office_supplies", amount: "500.00", tax_amount: "60.00", code: "IVAT12-CG" }]);
  });

  it("refuses categories that do not add up to the VATable amount, give or take a centavo", async () => {
    const d = await upload("2026-03-01");
    await expect(approve(d, mixed("2026-03-07", { vatable_services: "1500.00" }), acct.office_supplies)).rejects.toThrow(
      /must add up to the VATable amount/,
    );
    expect((await db.query(`select status from public.documents where id = $1`, [d])).rows[0].status).toBe("under_review");
    // The table itself refuses it too.
    const e = await upload("2026-03-01");
    await approve(e, mixed("2026-03-08"), acct.office_supplies);
    await expect(db.query(`update public.register_lines set vatable_goods = 900 where document_id = $1`, [e])).rejects.toThrow(/register_lines_vatable_split_check/);

    // A centavo off is allowed: the last category takes it, so the invoice is the document.
    const f = await upload("2026-03-01");
    await approve(f, mixed("2026-03-09", { vatable_services: "2000.01" }), acct.office_supplies);
    expect(await registerOf(f)).toMatchObject({ vatable: "3000.00", vatable_services: "2000.01" });
    expect(await linesOf(f)).toEqual([
      { account: "office_supplies", amount: "1000.00", tax_amount: "120.00", code: "IVAT12-OG" },
      { account: "office_supplies", amount: "2000.00", tax_amount: "240.00", code: "IVAT12-S" },
    ]);
    expect(await status(f)).toBe("agrees");
  });

  it("splits a category's portion across account titles, the VAT prorated exactly", async () => {
    const d = await upload("2026-04-01");
    await approve(d, mixed("2026-04-05"), acct.office_supplies, {
      allocations: [
        { account_id: acct.repairs_maintenance, portion: "vatable_services", amount: "333.33" },
        { account_id: acct.communication, portion: "vatable_services", amount: "1666.67" },
      ],
    });
    expect(await linesOf(d)).toEqual([
      { account: "office_supplies", amount: "1000.00", tax_amount: "120.00", code: "IVAT12-OG" },
      { account: "repairs_maintenance", amount: "333.33", tax_amount: "40.00", code: "IVAT12-S" },
      { account: "communication", amount: "1666.67", tax_amount: "200.00", code: "IVAT12-S" },
    ]);
    expect(await invoiceOf(d)).toEqual({ subtotal: "3000.00", tax_total: "360.00", total: "3360.00" });
    expect(await status(d)).toBe("agrees");

    // A split document has no single vatable portion; rows over a category are refused.
    const e = await upload("2026-04-01");
    await expect(
      approve(e, mixed("2026-04-06"), acct.office_supplies, { allocations: [{ account_id: acct.repairs_maintenance, portion: "vatable", amount: "100.00" }] }),
    ).rejects.toThrow(/the document has no vatable amount/);
    await expect(
      approve(e, mixed("2026-04-06"), acct.office_supplies, { allocations: [{ account_id: acct.repairs_maintenance, portion: "vatable_goods", amount: "1000.01" }] }),
    ).rejects.toThrow(/rows for VATable other goods add up to more than the document shows/);

    // A line override by the new portion name.
    await approve(e, mixed("2026-04-06"), acct.office_supplies, { lines: [{ portion: "vatable_goods", tax_code_id: code["IVAT12-CG"] }] });
    expect((await linesOf(e)).map((l) => l.code)).toEqual(["IVAT12-CG", "IVAT12-S"]);
  });

  it("shares the VAT of three categories so the parts are exactly the VAT", async () => {
    expect(
      (await db.query(`select portion, code, amount::text, tax::text from private.vat_by_category(100, 1, 1, 1) order by n`)).rows,
    ).toEqual([
      { portion: "vatable_capital", code: "IVAT12-CG", amount: "1", tax: "33.33" },
      { portion: "vatable_goods", code: "IVAT12-OG", amount: "1", tax: "33.33" },
      { portion: "vatable_services", code: "IVAT12-S", amount: "1", tax: "33.34" },
    ]);
    // The last non-zero category takes the rounding.
    expect((await db.query(`select portion, tax::text from private.vat_by_category(10, 1, 2, 0) order by n`)).rows).toEqual([
      { portion: "vatable_capital", tax: "3.33" },
      { portion: "vatable_goods", tax: "6.67" },
    ]);

    const d = await upload("2026-05-01");
    await approve(
      d,
      mixed("2026-05-05", { vatable: "333.33", vatable_capital: "100.00", vatable_goods: "200.00", vatable_services: "33.33", vat: "40.01", total: "373.34" }),
      acct.office_supplies,
    );
    const lines = await linesOf(d);
    expect(lines.map((l) => [l.code, l.amount, l.tax_amount])).toEqual([
      ["IVAT12-CG", "100.00", "12.00"],
      ["IVAT12-OG", "200.00", "24.01"],
      ["IVAT12-S", "33.33", "4.00"],
    ]);
    expect(lines.reduce((s, l) => s + Math.round(Number(l.tax_amount) * 100), 0)).toBe(4001);
    expect(await invoiceOf(d)).toEqual({ subtotal: "333.33", tax_total: "40.01", total: "373.34" });
    expect(await status(d)).toBe("agrees");
  });

  it("posts a purchase without the split exactly as before", async () => {
    // Suppliers of their own: posting saves the party's default code (the largest
    // line's), which takes the vatable portion of its next receipt as it always has.
    const d = await upload("2026-06-01");
    await approve(d, { date: "2026-06-05", number: "OR-OLD", party_name: "Oton Supply", party_tin: "555-666-777-00000", vatable: "1000.00", vat: "120.00", total: "1120.00", payment_terms: "charge" }, acct.office_supplies);
    expect(await registerOf(d)).toEqual({ vatable: "1000.00", vat: "120.00", slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
    expect(await linesOf(d)).toEqual([{ account: "office_supplies", amount: "1000.00", tax_amount: "120.00", code: "IVAT12-OG" }]);

    const e = await upload("2026-06-01");
    await approve(e, { date: "2026-06-06", number: "OR-OLD-S", party_name: "Pavia Services", party_tin: "555-666-888-00000", vatable: "1000.00", vat: "120.00", total: "1120.00", payment_terms: "charge", slp_category: "services" }, acct.office_supplies);
    expect(await registerOf(e)).toMatchObject({ slp_category: "services", vatable_goods: null });
    expect(await linesOf(e)).toEqual([{ account: "office_supplies", amount: "1000.00", tax_amount: "120.00", code: "IVAT12-S" }]);
    const rows = (await sources("2026-06-01", "2026-06-30")).filter((r) => r.document_id === e && r.source === "purchase_receipt");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ slp_category: "services", vatable: "1000.00", vat: "120.00" });
  });

  it("lets a party's default code take only the portion of its own category", async () => {
    const party = (await db.query(`insert into public.parties (tin, branch_code, kind, registered_name) values ('222-333-444', '00000', 'non_individual', 'Jaro Services Inc.') returning id`)).rows[0].id;
    await db.query(`insert into public.client_party_tax_codes (client_id, party_id, kind, tax_code_id) values ($1, $2, 'purchase', $3)`, [client, party, code["IVAT12-S"]]);
    const s = (await db.query(`select private.document_tax_suggestion($1, 'purchase', $2, true, null, 3000, null, 1000, 2000, 0, 0, 360, 3360, 0, null, 0, 0) as s`, [client, party])).rows[0].s;
    expect(s.lines.map((l: { portion: string; tax_code_id: string; source: string; tax_amount: number }) => [l.portion, l.tax_code_id, l.source, l.tax_amount])).toEqual([
      ["vatable_goods", code["IVAT12-OG"], "ocr", 120],
      ["vatable_services", code["IVAT12-S"], "party", 240],
    ]);
    // Without the split the party default takes the one vatable portion, as before.
    const old = (await db.query(`select private.document_tax_suggestion($1, 'purchase', $2, true, null, 1000, null, null, null, 0, 0, 120, 1120, 0, null, 0, 0) as s`, [client, party])).rows[0].s;
    expect(old.lines).toEqual([{ portion: "vatable", amount: 1000, tax_amount: 120, tax_code_id: code["IVAT12-S"], source: "party" }]);

    // The Inbox's suggestion reads the split from the fields too.
    const d = await upload("2026-07-01");
    await db.query(`insert into public.extractions (document_id, status, fields) values ($1, 'done', $2)`, [d, JSON.stringify(mixed("2026-07-02", { party_tin: "222-333-444-00000" }))]);
    const pending = (await as(PREPARER, `select lines from public.pending_document_tax_codes($1) where document_id = $2`, [client, d])).rows[0].lines;
    expect(pending.map((l: { portion: string; tax_code_id: string }) => [l.portion, l.tax_code_id])).toEqual([
      ["vatable_goods", code["IVAT12-OG"]],
      ["vatable_services", code["IVAT12-S"]],
    ]);
  });
});
