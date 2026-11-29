/**
 * Z-readings (migration 20270113000004_z_readings.sql) and POS days in the sales batch
 * (20270113000005_batch_review.sql): staff confirm a Z-reading's machine, day and figures;
 * it is never booked; the batch's POS rows name one of the client's machines.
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
const DB_NAME = "z_readings_test";

const STAFF = "00000000-0000-0000-0000-00000000b201";
const OTHER = "00000000-0000-0000-0000-00000000b202";
const CONTACT = "00000000-0000-0000-0000-00000000b203";

describe.skipIf(!url)("Z-readings and POS days", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let machine: string;
  let sales: string;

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
  const zDoc = async () =>
    (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
       values ($1, $2, 'portal', 'z_reading', '2026-11-01', '2026-11-01', 'z.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received') returning id`,
      [client, CONTACT],
    )).rows[0].id as string;
  const confirm = (user: string, doc: string, p: Record<string, unknown>) => as(user, `select public.confirm_z_reading($1, $2)`, [doc, JSON.stringify(p)]);
  const figures = (extra: Record<string, unknown> = {}) => ({ machine_id: machine, report_kind: "daily", period_start: "2026-11-05", z_counter: "0456", net_sales: "10000.00", sc_pwd_discount: "200.00", voids: "560.00", ...extra });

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[STAFF, OTHER, CONTACT]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Staff', 'staff'), ($2, $3, 'Other', 'staff')`, [STAFF, OTHER, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9991', 'Jaro Supermart', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Supermart')`, [client, CONTACT]);
    await as(STAFF, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    sales = (await db.query(`select id from public.ledger_accounts where client_id = $1 and template_key = 'sales'`, [client])).rows[0].id;
    await as(STAFF, `select public.save_sales_channels($1, true, true, $2)`, [client, JSON.stringify([{ min: "MIN-0001", z_frequency: "daily" }])]);
    machine = (await db.query(`select id from public.client_pos_machines where client_id = $1`, [client])).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("is confirmed by staff who keep the books, and never booked", async () => {
    const doc = await zDoc();
    await expect(confirm(OTHER, doc, figures())).rejects.toThrow(/Only the Owner or staff assigned/);
    await expect(confirm(CONTACT, doc, figures())).rejects.toThrow(/Only the Owner or staff assigned/);
    await expect(confirm(STAFF, doc, figures({ machine_id: null }))).rejects.toThrow(/Choose the machine/);
    await expect(confirm(STAFF, doc, figures({ net_sales: "" }))).rejects.toThrow(/Enter the net sales/);
    await expect(confirm(STAFF, doc, figures({ voids: "-1" }))).rejects.toThrow(/voids cannot be negative/);
    await confirm(STAFF, doc, figures());
    const z = (await db.query(`select status, report_kind, period_start::text, period_end::text, net_sales::text, sc_pwd_discount::text from public.z_readings where document_id = $1`, [doc])).rows[0];
    expect(z).toEqual({ status: "confirmed", report_kind: "daily", period_start: "2026-11-05", period_end: "2026-11-05", net_sales: "10000.00", sc_pwd_discount: "200.00" });
    expect((await db.query(`select status from public.documents where id = $1`, [doc])).rows[0].status).toBe("posted");
    expect((await db.query(`select count(*)::int n from public.register_lines where document_id = $1`, [doc])).rows[0].n).toBe(0);
    expect((await db.query(`select count(*)::int n from public.journal_entries where document_id = $1`, [doc])).rows[0].n).toBe(0);
    // The client sees its own Z-reading; staff of other clients do not.
    expect((await as(CONTACT, `select count(*)::int n from public.z_readings`)).rows[0].n).toBe(1);
    expect((await as(OTHER, `select count(*)::int n from public.z_readings`)).rows[0].n).toBe(0);
  });

  it("allows one confirmed reading per machine and day; a monthly report covers its month", async () => {
    await expect(confirm(STAFF, await zDoc(), figures())).rejects.toThrow(/MIN-0001 already has a confirmed daily Z-reading for 2026-11-05/);
    const monthly = await zDoc();
    await confirm(STAFF, monthly, figures({ report_kind: "monthly", period_start: "2026-11-17", net_sales: "300000" }));
    expect((await db.query(`select period_start::text, period_end::text from public.z_readings where document_id = $1`, [monthly])).rows[0]).toEqual({ period_start: "2026-11-01", period_end: "2026-11-30" });
  });

  it("takes POS days in the sales batch for the client's machines only, and gives the review the Z-readings", async () => {
    const day = (row: number, min: string | null, number: string) => ({
      row, account_id: sales, pos_min: min,
      fields: { date: "2026-11-05", number, party_kind: "non_individual", party_name: "Various customers", vatable: "9800.00", vat: "1050.00", total: "9800.00", discount: "200.00", payment_terms: "cash" },
    });
    await expect(as(CONTACT, `select public.stage_batch($1, 'sales', 'jan.xlsx', $2)`, [client, JSON.stringify([day(3, "MIN-9999", "Z-0456")])])).rejects.toThrow(/Row 3: MIN-9999 is not one of the client's POS machines/);
    const batch = (await as(CONTACT, `select public.stage_batch($1, 'sales', 'jan.xlsx', $2) as id`, [client, JSON.stringify([day(3, "min-0001", "Z-0456"), day(4, null, "MI 0001")])])).rows[0].id;
    expect((await db.query(`select row_no, pos_min from public.batch_rows where batch_id = $1 order by row_no`, [batch])).rows).toEqual([{ row_no: 3, pos_min: "MIN-0001" }, { row_no: 4, pos_min: null }]);
    const d = (await as(STAFF, `select public.batch_review_data($1) as d`, [batch])).rows[0].d;
    expect(d.pos.uses_pos).toBe(true);
    expect(d.pos.machines).toEqual([{ min: "MIN-0001", z_frequency: "daily", branch: null, active: true }]);
    expect(d.pos.z.map((z: { kind: string; start: string }) => `${z.kind} ${z.start}`)).toEqual(["monthly 2026-11-01", "daily 2026-11-05"]);
    const ctx = (await as(CONTACT, `select public.batch_upload_context($1, 'sales') as c`, [client])).rows[0].c;
    expect(ctx.machines).toEqual(["MIN-0001"]);
  });
});
