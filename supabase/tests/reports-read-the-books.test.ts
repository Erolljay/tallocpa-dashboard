/**
 * Reports of what was recorded read the Books (migration 20270120000005): the portal's
 * "customers who withheld without a 2307" (month_check) and T-8's cash from sales
 * (workpaper_ledger) count Sales Invoices and receipts in the Books, so an invoice entered
 * in the Books counts and a voided one does not.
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
const DB_NAME = "reports_read_the_books_test";

const STAFF = "00000000-0000-0000-0000-000000000f12";

describe.skipIf(!url)("reports of what was recorded read the Books", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  const acct: Record<string, string> = {};
  let wc158: string;

  async function as(sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [STAFF]);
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
  const sale = async (date: string, fields: Record<string, string>) => {
    const d = (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'staff', 'sales_invoice', $3, $3, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'under_review') returning id`,
      [client, STAFF, `${date.slice(0, 7)}-01`],
    )).rows[0].id as string;
    await as(`select public.approve_and_post_document($1, $2, true, $3, null, null, false)`, [d, JSON.stringify({ date, ...fields }), acct.sales]);
    return d;
  };
  const cwt = async (month: string) => (await as(`select public.month_check($1, $2) as c`, [client, month])).rows[0].c.cwt;
  const cashFromSales = async (from: string, to: string) => Number((await as(`select public.workpaper_ledger($1, $2, $3) as j`, [client, from, to])).rows[0].j.cash_from_sales);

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
    await db.query(`insert into auth.users (id) values ($1)`, [STAFF]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, 'Staff', 'staff')`, [STAFF, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9961', 'Arevalo Traders', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [client]);
    await as(`select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    wc158 = (await db.query(`select id from public.tax_codes where code = 'WC158'`)).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("lists customers who withheld without a 2307 from the Sales Invoices, entered or posted, and drops a voided one", async () => {
    await sale("2026-10-05", { number: "SI 101", party_name: "Lapaz Grocers", vatable: "100000.00", vat: "12000.00", total: "112000.00", withholding: "1000.00", atc: "WC158", payment_terms: "charge" });
    const entered = (await as(`select public.save_book_invoice($1, $2) as id`, [
      client,
      JSON.stringify({ kind: "sales", party_name: "Oton Feeds", issue_date: "2026-11-03", withholding_code_id: wc158, withholding: "500", lines: [{ account_id: acct.sales, amount: "50000" }] }),
    ])).rows[0].id as string;
    expect(await cwt("2026-11-01")).toEqual([{ party: "Lapaz Grocers", amount: 1000 }, { party: "Oton Feeds", amount: 500 }]);
    // October looks only up to October.
    expect(await cwt("2026-10-01")).toEqual([{ party: "Lapaz Grocers", amount: 1000 }]);
    await as(`select public.void_book_invoice($1, 'Duplicate')`, [entered]);
    expect(await cwt("2026-11-01")).toEqual([{ party: "Lapaz Grocers", amount: 1000 }]);
    // The next quarter starts again.
    expect(await cwt("2027-01-01")).toEqual([]);
  });

  it("takes T-8's cash from sales from the receipts posted from documents", async () => {
    await sale("2026-12-04", { number: "SI 140", party_name: "Walk-in", vatable: "10000.00", vat: "1200.00", total: "11200.00", payment_terms: "cash" });
    await sale("2026-12-06", { number: "SI 141", party_name: "Molo Bakery", vatable: "20000.00", vat: "2400.00", total: "22400.00", withholding: "200.00", atc: "WC158", payment_terms: "cash" });
    // Cash received: the totals less the CWT withheld.
    expect(await cashFromSales("2026-12-01", "2026-12-31")).toBe(11200 + 22400 - 200);
    expect(await cashFromSales("2026-11-01", "2026-11-30")).toBe(0);
  });
});
