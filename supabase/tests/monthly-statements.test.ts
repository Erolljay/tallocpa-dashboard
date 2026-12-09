/**
 * One statement of account per client per month (Owner, 9 Dec 2026; migration
 * 20270128000001_monthly_statements.sql): the first billing in a month issues the
 * statement (reference CODE-YYYY-MM), later billings that month add to it and move its
 * pay-by date out, the client is told about the update, and the next month gets its own
 * statement. Months billed before the change keep their statements; a later billing adds
 * to the latest one.
 *
 * Runs in its own database so it can run alongside db.test.ts. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "monthly_statements_test";

const OWNER = "00000000-0000-0000-0000-000000000071";
const CONTACT = "00000000-0000-0000-0000-000000000072";

describe.skipIf(!url)("monthly statements", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let legacyClient: string;

  /** Runs `sql` as the Owner and commits. */
  async function asOwner<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [OWNER]);
      await db.query("set local role authenticated");
      const rows = (await db.query(sql, params)).rows as T[];
      await db.query("commit");
      return rows;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const charge = (c: string, description: string, amount: number) =>
    db.query(`insert into public.client_dues (client_id, kind, description, amount, due_on) values ($1, 'other', $2, $3, '2026-11-30')`, [c, description, amount]);
  const bill = (c: string, day: string) => asOwner<{ n: number }>(`select public.run_billing($1, $2) as n`, [day, c]);
  const statements = async (c: string) =>
    (await db.query(`select id, reference, billing_date::text, billing_month::text, due_on::text, monthly from public.soas where client_id = $1 order by billing_date, created_at`, [c])).rows;
  const lines = async (soa: string) => (await db.query(`select description from public.client_dues where soa_id = $1 order by description`, [soa])).rows.map((r) => r.description);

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
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, CONTACT]);
    const brand = (await db.query(`select id, soa_payment_days from public.brands where code = 'TC'`)).rows[0];
    expect(brand.soa_payment_days).toBe(5);
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, 'Owner', 'owner')`, [OWNER, brand.id]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9971', 'Jaro Trading', 'corporation', 'active') returning id`, [brand.id])).rows[0].id;
    legacyClient = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9972', 'Molo Foods', 'corporation', 'active') returning id`, [brand.id])).rows[0].id;
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Ana Reyes')`, [CONTACT, client]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("issues one statement for the month on the first billing, referenced CODE-YYYY-MM", async () => {
    await charge(client, "A. Notarial fee", 500);
    expect((await bill(client, "2026-11-10"))[0].n).toBe(1);
    const s = await statements(client);
    expect(s).toEqual([expect.objectContaining({ reference: "TC-9971-2026-11", billing_date: "2026-11-10", billing_month: "2026-11-01", due_on: "2026-11-15", monthly: true })]);
    expect(await lines(s[0].id)).toEqual(["A. Notarial fee"]);
  });

  it("adds a later billing in the same month to that statement, moves its pay-by date and tells the client", async () => {
    const before = (await db.query(`select count(*)::int as n from public.notifications where user_id = $1`, [CONTACT])).rows[0].n;
    await charge(client, "B. Certified copies", 250);
    expect((await bill(client, "2026-11-20"))[0].n).toBe(1);
    const s = await statements(client);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ reference: "TC-9971-2026-11", billing_date: "2026-11-10", due_on: "2026-11-25" });
    expect(await lines(s[0].id)).toEqual(["A. Notarial fee", "B. Certified copies"]);
    const notes = (await db.query(`select kind, title, body from public.notifications where user_id = $1 order by created_at`, [CONTACT])).rows;
    expect(notes).toHaveLength(before + 1);
    expect(notes.at(-1)).toMatchObject({ kind: "statement_issued", title: "Statement of account updated: ₱750.00" });
    expect(notes.at(-1).body).toContain("TC-9971-2026-11");
  });

  it("never moves the pay-by date earlier when an earlier date in the month is billed", async () => {
    await charge(client, "C. Courier", 100);
    await bill(client, "2026-11-12");
    const s = await statements(client);
    expect(s).toHaveLength(1);
    expect(s[0].due_on).toBe("2026-11-25");
    expect(await lines(s[0].id)).toContain("C. Courier");
  });

  it("issues nothing when nothing is ready, and the next month gets its own statement", async () => {
    expect((await bill(client, "2026-11-28"))[0].n).toBe(0);
    await charge(client, "D. December filing fee", 300);
    await bill(client, "2026-12-10");
    const s = await statements(client);
    expect(s.map((x) => x.reference)).toEqual(["TC-9971-2026-11", "TC-9971-2026-12"]);
    expect(await lines(s[1].id)).toEqual(["D. December filing fee"]);
  });

  it("refuses a second monthly statement for the same client and month", async () => {
    await db.query("begin");
    await expect(db.query(`insert into public.soas (client_id, billing_date, reference, due_on) values ($1, '2026-12-20', 'TC-9971-X', '2026-12-25')`, [client])).rejects.toThrow(/soas_one_per_month/);
    await db.query("rollback");
  });

  it("adds to the latest statement of a month billed before monthly statements", async () => {
    // Two per-run statements from before the change.
    await db.query(
      `insert into public.soas (client_id, billing_date, reference, due_on, monthly) values ($1, '2026-10-10', 'TC-9972-2026-10-10', '2026-10-15', false), ($1, '2026-10-20', 'TC-9972-2026-10-20', '2026-10-25', false)`,
      [legacyClient],
    );
    await charge(legacyClient, "E. Late charge", 200);
    await bill(legacyClient, "2026-10-28");
    const s = await statements(legacyClient);
    expect(s.map((x) => x.reference)).toEqual(["TC-9972-2026-10-10", "TC-9972-2026-10-20"]);
    expect(s[1].due_on).toBe("2026-11-02");
    expect(await lines(s[1].id)).toEqual(["E. Late charge"]);
  });
});
