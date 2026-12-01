/**
 * Owner deletes (migration 20270121000001_owner_deletes.sql): only the Owner deletes a
 * client, a return or a registration case entered by mistake, and never work that went
 * to the BIR, a completed registration, or a client whose records must be kept.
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
const DB_NAME = "owner_deletes_test";

const OWNER = "00000000-0000-0000-0000-000000000d01";
const PREPARER = "00000000-0000-0000-0000-000000000d02";
const REVIEWER = "00000000-0000-0000-0000-000000000d03";

describe.skipIf(!url)("Owner deletes", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let n = 0;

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
  async function newClient() {
    n += 1;
    const id = (await db.query(
      `insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, $2, $3, 'corporation', 'firm_remits') returning id`,
      [brand, `TC-88${String(n).padStart(2, "0")}`, `Delete Test ${n}`],
    )).rows[0].id as string;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [id, PREPARER, REVIEWER]);
    return id;
  }
  async function addFiling(client: string, periodEnd = "2026-01-31") {
    const ob = (await db.query(
      `insert into public.obligations (client_id, form, frequency, start_date) values ($1, '0619-E', 'monthly', '2026-01-01')
       on conflict (client_id, form, start_date) do update set form = excluded.form returning id`,
      [client],
    )).rows[0].id as string;
    const id = (await db.query(
      `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date)
       values ($1, $2, '0619-E', 'Test', date_trunc('month', $3::date)::date, $3::date, '0619E', $3::date + 10, $3::date + 10) returning id`,
      [ob, client, periodEnd],
    )).rows[0].id as string;
    return { ob, id };
  }
  const exists = async (table: string, id: string) => (await db.query(`select 1 from public.${table} where id = $1`, [id])).rowCount === 1;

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
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("a return", () => {
    it("only the Owner deletes it, with a reason, and the period is remembered", async () => {
      const client = await newClient();
      const f = await addFiling(client);
      await expect(as(REVIEWER, `select * from public.delete_filing($1, 'wrong form')`, [f.id])).rejects.toThrow(/Only the Owner/);
      await expect(as(OWNER, `select * from public.delete_filing($1, '  ')`, [f.id])).rejects.toThrow(/reason/);
      await as(OWNER, `select * from public.delete_filing($1, 'Client does not withhold')`, [f.id]);
      expect(await exists("filing_instances", f.id)).toBe(false);
      const d = (await db.query(`select reason, dismissed_by from public.filing_dismissals where obligation_id = $1 and period_end = '2026-01-31'`, [f.ob])).rows[0];
      expect(d).toEqual({ reason: "Client does not withhold", dismissed_by: OWNER });
      // Only the Owner reads the dismissals.
      expect((await as(REVIEWER, `select count(*)::int as n from public.filing_dismissals`)).rows[0].n).toBe(0);
      expect((await as(OWNER, `select count(*)::int as n from public.filing_dismissals`)).rows[0].n).toBe(1);
    });

    it("a filed return cannot be deleted", async () => {
      const client = await newClient();
      const f = await addFiling(client);
      await db.query(`update public.filing_instances set status = 'filed' where id = $1`, [f.id]);
      await expect(as(OWNER, `select * from public.delete_filing($1, 'oops')`, [f.id])).rejects.toThrow(/filed with the BIR/);
      expect(await exists("filing_instances", f.id)).toBe(true);
    });

    it("staff cannot delete a return directly", async () => {
      const client = await newClient();
      const f = await addFiling(client);
      const r = await as(PREPARER, `with d as (delete from public.filing_instances where id = $1 returning 1) select count(*)::int as n from d`, [f.id]);
      expect(r.rows[0].n).toBe(0);
    });
  });

  describe("a registration case", () => {
    it("the Owner deletes an open case; staff cannot", async () => {
      const client = await newClient();
      const k = (await db.query(`insert into public.registration_cases (client_id, kind, lgu_served, employer) values ($1, 'new_business', true, true) returning id`, [client])).rows[0].id;
      await expect(as(PREPARER, `select * from public.delete_registration_case($1)`, [k])).rejects.toThrow(/Only the Owner/);
      await as(OWNER, `select * from public.delete_registration_case($1)`, [k]);
      expect(await exists("registration_cases", k)).toBe(false);
    });

    it("a completed case stays on file", async () => {
      const client = await newClient();
      const k = (await db.query(
        `insert into public.registration_cases (client_id, kind, lgu_served, employer, status, closed_at) values ($1, 'new_business', true, true, 'completed', now()) returning id`,
        [client],
      )).rows[0].id;
      await expect(as(OWNER, `select * from public.delete_registration_case($1)`, [k])).rejects.toThrow(/completed/);
      expect(await exists("registration_cases", k)).toBe(true);
    });
  });

  describe("a client", () => {
    it("the Owner deletes a client entered by mistake, with its unfiled returns; staff cannot", async () => {
      const client = await newClient();
      const f = await addFiling(client);
      await expect(as(REVIEWER, `select * from public.delete_client($1)`, [client])).rejects.toThrow(/Only the Owner/);
      await as(OWNER, `select * from public.delete_client($1)`, [client]);
      expect(await exists("clients", client)).toBe(false);
      expect(await exists("filing_instances", f.id)).toBe(false);
    });

    it("refuses a client with a filed return", async () => {
      const client = await newClient();
      const f = await addFiling(client);
      await db.query(`update public.filing_instances set status = 'filed' where id = $1`, [f.id]);
      await expect(as(OWNER, `select * from public.delete_client($1)`, [client])).rejects.toThrow(/archive the client instead/);
      expect(await exists("clients", client)).toBe(true);
    });

    it("refuses a client with documents on file", async () => {
      const client = await newClient();
      await db.query(
        `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
         values ($1, $2, 'staff', 'purchase_receipt', '2026-11-01', '2026-11-01', 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received')`,
        [client, PREPARER],
      );
      await expect(as(OWNER, `select * from public.delete_client($1)`, [client])).rejects.toThrow(/Archive the client instead/);
      expect(await exists("clients", client)).toBe(true);
    });
  });

  it("the Owner can be a client's preparer or reviewer", async () => {
    const client = await newClient();
    await as(OWNER, `insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'reviewer')`, [client, OWNER]);
    expect((await db.query(`select count(*)::int as n from public.staff_assignments where client_id = $1 and user_id = $2`, [client, OWNER])).rows[0].n).toBe(1);
  });
});
