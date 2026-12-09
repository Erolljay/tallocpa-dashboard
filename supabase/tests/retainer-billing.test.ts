/**
 * Retainers billed in advance or in arrears, per client (migration
 * 20270130000003_retainer_billing.sql): in advance a month is ready to bill from its 1st;
 * in arrears from the 1st of the next month. Only the Owner changes it.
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
const DB_NAME = "retainer_billing_test";
const OWNER = "00000000-0000-0000-0000-000000000c01";
const STAFF = "00000000-0000-0000-0000-000000000c02";

describe.skipIf(!url)("retainer billed in advance or in arrears", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;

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
  /** The retainer months a run on `day` would bill, with their reason. */
  const retainers = async (day: string) => {
    // private.ready_to_bill is not callable by signed-in users: read it as the database owner.
    await db.query("reset role");
    const rows = (await db.query(`select to_char(period_month, 'YYYY-MM') as month, reason from private.ready_to_bill($1::date, $2) where kind = 'retainer' order by period_month`, [day, client])).rows;
    return rows;
  };
  const setMode = (mode: string) => db.query(`select public.set_retainer_billing($1, $2) as m`, [client, mode]);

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
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, STAFF]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Staff', 'staff')`, [OWNER, STAFF, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9981', 'Circle Test Co', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.engagements (client_id, service_line, monthly_retainer, start_date) values ($1, 'tax_compliance', 4500, '2027-01-01')`, [client]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("a client added after the change starts in advance: January is billed in January", async () => {
    expect((await db.query(`select retainer_billing from public.clients where id = $1`, [client])).rows[0].retainer_billing).toBe("advance");
    expect(await retainers("2026-12-31")).toEqual([]);
    expect(await retainers("2027-01-01")).toEqual([{ month: "2027-01", reason: "retainer" }]);
  });

  it("in arrears: January is billed from February 1, and a missed month is still billed", async () => {
    await as(OWNER, async () => {
      expect((await setMode("arrears")).rows[0].m).toBe("arrears");
      expect(await retainers("2027-01-31")).toEqual([]);
      expect(await retainers("2027-02-01")).toEqual([{ month: "2027-01", reason: "retainer" }]);
      expect(await retainers("2027-02-10")).toEqual([{ month: "2027-01", reason: "retainer" }]);
      // Nobody billed in February: on March 10, January (not billed) and February.
      expect(await retainers("2027-03-10")).toEqual([
        { month: "2027-01", reason: "retainer_unbilled" },
        { month: "2027-02", reason: "retainer" },
      ]);
      // Billed on February 10: January goes on the February statement, nothing left that month.
      await db.query(`select public.run_billing('2027-02-10', $1)`, [client]);
      const due = (await db.query(`select to_char(period_month, 'YYYY-MM') as month, amount::text from public.client_dues where client_id = $1 and kind = 'retainer'`, [client])).rows;
      expect(due).toEqual([{ month: "2027-01", amount: "4500.00" }]);
      expect(await retainers("2027-02-28")).toEqual([]);
      expect(await retainers("2027-03-01")).toEqual([{ month: "2027-02", reason: "retainer" }]);
    });
  });

  it("in arrears, an engagement that ended is billed through its last month only", async () => {
    await as(OWNER, async () => {
      await setMode("arrears");
      await db.query(`update public.engagements set end_date = '2027-02-15', status = 'ended' where client_id = $1`, [client]);
      expect(await retainers("2027-05-10")).toEqual([
        { month: "2027-01", reason: "retainer_unbilled" },
        { month: "2027-02", reason: "retainer_unbilled" },
      ]);
    });
  });

  it("only the Owner changes it", async () => {
    await as(STAFF, () => expect(setMode("arrears")).rejects.toThrow(/Only the Owner/));
    // A direct update by staff changes nothing: refused by row security or by the guard.
    await as(STAFF, async () => {
      const changed = await db
        .query(`update public.clients set retainer_billing = 'arrears' where id = $1`, [client])
        .then((r) => r.rowCount, (e: Error) => (/Only the Owner changes how a client's retainer is billed/.test(e.message) ? 0 : Promise.reject(e)));
      expect(changed).toBe(0);
    });
    expect((await db.query(`select retainer_billing from public.clients where id = $1`, [client])).rows[0].retainer_billing).toBe("advance");
    await as(OWNER, () => expect(setMode("monthly")).rejects.toThrow(/in advance or in arrears/));
  });
});
