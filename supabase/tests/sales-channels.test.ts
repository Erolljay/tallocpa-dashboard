/**
 * How a client issues invoices, asked at onboarding (migration 20270113000004_sales_channels.sql):
 * POS (each machine with its MIN and daily or monthly Z-reading) and/or manual invoices.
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
const DB_NAME = "sales_channels_test";

const STAFF = "00000000-0000-0000-0000-00000000c101";
const OTHER = "00000000-0000-0000-0000-00000000c102";
const CONTACT = "00000000-0000-0000-0000-00000000c103";
const OFFICER = "00000000-0000-0000-0000-00000000c1a1";

describe.skipIf(!url)("sales channels: POS machines and manual invoices", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;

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
  const save = (user: string, pos: boolean | null, manual: boolean | null, machines: unknown[] = []) =>
    as(user, `select public.save_sales_channels($1, $2, $3, $4)`, [client, pos, manual, JSON.stringify(machines)]);
  const machines = async () => (await db.query(`select min, z_frequency, active from public.client_pos_machines where client_id = $1 order by min`, [client])).rows;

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[STAFF, OTHER, CONTACT, OFFICER]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Staff', 'staff'), ($2, $3, 'Other', 'staff')`, [STAFF, OTHER, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9981', 'Iloilo Mart', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Iloilo Mart')`, [client, CONTACT]);
    await db.query(`insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values ($1, $2, 'onboarding_officer', 'Onboarding Officer', 'client_services', 'both', 'full', true)`, [OFFICER, brand]);
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [OFFICER, client]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("starts unasked", async () => {
    expect((await db.query(`select uses_pos, manual_invoices from public.clients where id = $1`, [client])).rows[0]).toEqual({ uses_pos: null, manual_invoices: null });
  });

  it("records POS machines and manual invoices, for staff who keep the books only", async () => {
    await expect(save(STAFF, true, true, [])).rejects.toThrow(/at least one POS machine/);
    await expect(save(STAFF, false, false)).rejects.toThrow(/by POS, by hand, or both/);
    await expect(save(STAFF, true, true, [{ min: "a1" }, { min: " A1 " }])).rejects.toThrow(/listed twice/);
    await expect(save(OTHER, true, true, [{ min: "M1" }])).rejects.toThrow(/Only the Owner or staff assigned/);
    await expect(save(CONTACT, true, true, [{ min: "M1" }])).rejects.toThrow(/Only the Owner or staff assigned/);
    await expect(save(OFFICER, true, true, [{ min: "M1" }])).rejects.toThrow(/Only the Owner or staff assigned/);
    await save(STAFF, true, true, [{ min: "min-0001", serial_no: "SN1", ptu_number: "PTU-1", branch: "Jaro", z_frequency: "daily" }, { min: "MIN-0002", z_frequency: "monthly" }]);
    expect((await db.query(`select uses_pos, manual_invoices from public.clients where id = $1`, [client])).rows[0]).toEqual({ uses_pos: true, manual_invoices: true });
    expect(await machines()).toEqual([{ min: "MIN-0001", z_frequency: "daily", active: true }, { min: "MIN-0002", z_frequency: "monthly", active: true }]);
  });

  it("keeps a machine no longer used, inactive", async () => {
    await save(STAFF, true, false, [{ min: "MIN-0002", z_frequency: "daily" }]);
    expect(await machines()).toEqual([{ min: "MIN-0001", z_frequency: "daily", active: false }, { min: "MIN-0002", z_frequency: "daily", active: true }]);
    await save(STAFF, false, true);
    expect((await machines()).every((m: { active: boolean }) => !m.active)).toBe(true);
    await save(STAFF, true, true, [{ min: "MIN-0001" }]);
    expect((await machines())[0]).toEqual({ min: "MIN-0001", z_frequency: "daily", active: true });
  });

  it("lets the client and its AI employees read the machines, and the Onboarding Officer see the facts", async () => {
    expect((await as(CONTACT, `select count(*)::int n from public.client_pos_machines`)).rows[0].n).toBe(2);
    expect((await as(OTHER, `select count(*)::int n from public.client_pos_machines`)).rows[0].n).toBe(0);
    expect((await as(OFFICER, `select count(*)::int n from public.client_pos_machines`)).rows[0].n).toBe(2);
    const f = (await as(OFFICER, `select public.ai_onboarding_facts($1) as f`, [client])).rows[0].f;
    expect([f.uses_pos, f.manual_invoices, f.pos_machines]).toEqual([true, true, 1]);
  });
});
