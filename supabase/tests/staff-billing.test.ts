/**
 * Staff bill their own clients (migration 20270130000001_staff_billing.sql): Billing starts
 * at No access; with Edit a staff member bills and shares statements for the clients
 * assigned to them only; with View they only read; payments and "bill all" stay the Owner's.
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
const DB_NAME = "staff_billing_test";
const OWNER = "00000000-0000-0000-0000-000000000f01";
const STAFF = "00000000-0000-0000-0000-000000000f02";
const CONTACT = "00000000-0000-0000-0000-000000000f03";
const DAY = "2026-12-09";

describe.skipIf(!url)("staff billing", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let mine: string;
  let other: string;
  let mySoa: string;
  let otherSoa: string;

  async function as<T>(user: string, fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  /** Sets the Staff role's Billing level, as the Owner would in Settings → Staff access (committed). */
  async function billingLevel(level: "none" | "view" | "edit") {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [OWNER]);
    await db.query("set local role authenticated");
    await db.query(`select public.set_role_module_access('staff', jsonb_build_object('billing', $1::text))`, [level]);
    await db.query("commit");
  }
  const charge = (client: string) => db.query(`select public.add_client_charge($1, 'other', 'Consultation', 1500, $2::date)`, [client, DAY]);
  const bill = (client: string | null) => db.query(`select public.run_billing($1::date, $2::uuid) as n`, [DAY, client]);
  const share = (soa: string) => db.query(`select public.soa_share_token($1) as t`, [soa]);
  const visible = async (table: string) => (await db.query(`select client_id from public.${table}`)).rows.map((r) => r.client_id as string);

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [OWNER, STAFF, CONTACT]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Staff', 'staff')`, [OWNER, STAFF, brand]);
    mine = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9971', 'Mine Co', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    other = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9972', 'Other Co', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [mine, STAFF]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Ana')`, [mine, CONTACT]);
    for (const [c, code] of [[mine, "TC-9971"], [other, "TC-9972"]]) {
      const soa = (await db.query(`insert into public.soas (client_id, billing_date, reference, due_on) values ($1, '2026-11-20', $2, '2026-11-25') returning id`, [c, `${code}-2026-11-20`])).rows[0].id;
      await db.query(`insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on) values ($1, $2, 'other', 'BIR registration', 5000, '2026-11-25')`, [c, soa]);
      // Something ready to bill on DAY for both clients.
      await db.query(`insert into public.client_dues (client_id, kind, description, amount, due_on) values ($1, 'other', 'Appearance fee', 2000, $2::date)`, [c, DAY]);
      if (c === mine) mySoa = soa;
      else otherSoa = soa;
    }
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("starts closed: staff cannot see or bill anything", async () => {
    await as(STAFF, async () => {
      expect((await db.query(`select public.my_module_access() -> 'levels' ->> 'billing' as l`)).rows[0].l).toBe("none");
      expect(await visible("soas")).toEqual([]);
      expect(await visible("client_dues")).toEqual([]);
    });
    await as(STAFF, () => expect(db.query(`select * from public.ready_to_bill($1::date)`, [DAY])).rejects.toThrow(/not open to you/));
    await as(STAFF, () => expect(charge(mine)).rejects.toThrow(/assigned to you/));
    await as(STAFF, () => expect(bill(mine)).rejects.toThrow(/assigned to you/));
    await as(STAFF, () => expect(share(mySoa)).rejects.toThrow(/Only the Owner/));
  });

  it("with Edit, staff bill and share for their assigned clients only", async () => {
    await billingLevel("edit");
    await as(STAFF, async () => {
      const ready = (await db.query(`select distinct client_id from public.ready_to_bill($1::date)`, [DAY])).rows.map((r) => r.client_id);
      expect(ready).toEqual([mine]);
      expect([...new Set(await visible("soas"))]).toEqual([mine]);
      expect([...new Set(await visible("client_dues"))]).toEqual([mine]);
      expect((await charge(mine)).rowCount).toBe(1);
      expect((await bill(mine)).rows[0].n).toBe(1);
      expect((await share(mySoa)).rows[0].t).toMatch(/^[0-9a-f]{64}$/);
    });
    await as(STAFF, () => expect(charge(other)).rejects.toThrow(/assigned to you/));
    await as(STAFF, () => expect(bill(other)).rejects.toThrow(/assigned to you/));
    await as(STAFF, () => expect(share(otherSoa)).rejects.toThrow(/Only the Owner/));
  });

  it("keeps billing all clients and recording payments with the Owner", async () => {
    await billingLevel("edit");
    await as(STAFF, () => expect(bill(null)).rejects.toThrow(/Only the Owner runs billing for all/));
    await as(STAFF, () =>
      expect(
        db.query(`select public.record_deposit($1, $2::date, 100, null, '', '', '', '{}'::uuid[], 'transfer', null)`, [mine, DAY]),
      ).rejects.toThrow(/Only the Owner/),
    );
    await as(OWNER, async () => {
      expect((await db.query(`select distinct client_id from public.ready_to_bill($1::date)`, [DAY])).rows).toHaveLength(2);
      expect((await bill(null)).rows[0].n).toBe(2);
    });
  });

  it("with View, staff read but cannot bill", async () => {
    await billingLevel("view");
    await as(STAFF, async () => {
      expect([...new Set(await visible("soas"))]).toEqual([mine]);
      expect((await db.query(`select * from public.ready_to_bill($1::date)`, [DAY])).rows.every((r) => r.client_id === mine)).toBe(true);
    });
    await as(STAFF, () => expect(charge(mine)).rejects.toThrow(/assigned to you/));
    await as(STAFF, () => expect(bill(mine)).rejects.toThrow(/assigned to you/));
    await as(STAFF, () => expect(share(mySoa)).rejects.toThrow(/Only the Owner/));
  });

  it("client contacts still cannot reach Ready to bill or bill", async () => {
    await as(CONTACT, () => expect(db.query(`select * from public.ready_to_bill($1::date)`, [DAY])).rejects.toThrow(/not open to you/));
    await as(CONTACT, () => expect(charge(mine)).rejects.toThrow(/assigned to you/));
  });
});
