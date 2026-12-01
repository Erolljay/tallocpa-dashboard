/**
 * Quarterly close, step 0 (migration 20270122000001): quarters of the taxable year and the
 * date each client's books start closing by the quarter.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { firstQuarterOnOrAfter, quarterOf, taxableYearStart } from "../../src/lib/periods/quarter";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "quarter_helpers_test";

const OWNER = "00000000-0000-0000-0000-000000000e01";
const STAFF = "00000000-0000-0000-0000-000000000e02";

describe.skipIf(!url)("quarters of the taxable year", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;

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
  const newClient = async (code: string, fye: number) =>
    (await db.query(
      `insert into public.clients (brand_id, code, name, taxpayer_type, fiscal_year_end_month) values ($1, $2, $2, 'corporation', $3)
       returning id, quarterly_from::text`, [brand, code, fye])).rows[0] as { id: string; quarterly_from: string };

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
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Staff', 'staff')`, [OWNER, STAFF, brand]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("matches the TypeScript module for every year end and month", async () => {
    for (let fye = 1; fye <= 12; fye++) {
      for (let m = 1; m <= 12; m++) {
        const date = `2027-${String(m).padStart(2, "0")}-15`;
        const r = (await db.query(
          `select private.taxable_year_start($1::date, $2)::text as year_start, private.quarter_start($1::date, $2)::text as q_start,
                  private.quarter_end(private.quarter_start($1::date, $2))::text as q_end,
                  private.first_quarter_on_or_after($1::date, $2)::text as first_after`, [date, fye])).rows[0];
        const q = quarterOf(date, fye);
        expect(r, `fye ${fye}, ${date}`).toEqual({
          year_start: taxableYearStart(date, fye), q_start: q.start, q_end: q.end, first_after: firstQuarterOnOrAfter(date, fye).start,
        });
      }
    }
  });

  it("starts a new client on the first quarter on or after 1 October 2026", async () => {
    expect((await newClient("TC-Q12", 12)).quarterly_from).toBe("2026-10-01");
    expect((await newClient("TC-Q06", 6)).quarterly_from).toBe("2026-10-01");
    expect((await newClient("TC-Q01", 1)).quarterly_from).toBe("2026-11-01");
  });

  it("lets only the Owner change the date, and only to the first day of a quarter", async () => {
    const c = await newClient("TC-QCH", 12);
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [c.id, STAFF]);
    // Staff cannot edit the client record at all; the trigger is the second guard.
    expect((await as(STAFF, `update public.clients set quarterly_from = '2027-04-01' where id = $1`, [c.id])).rowCount).toBe(0);
    await expect(as(OWNER, `update public.clients set quarterly_from = '2027-05-01' where id = $1`, [c.id])).rejects.toThrow(/first day of a quarter/);
    await as(OWNER, `update public.clients set quarterly_from = '2027-04-01' where id = $1`, [c.id]);
    const applies = async (d: string) => (await db.query(`select private.quarterly_applies($1, $2::date) as r`, [c.id, d])).rows[0].r;
    expect(await applies("2027-03-31")).toBe(false);
    expect(await applies("2027-04-01")).toBe(true);
  });

  it("moves the date with a changed year end", async () => {
    const c = await newClient("TC-QFY", 12);
    await as(OWNER, `update public.clients set fiscal_year_end_month = 1 where id = $1`, [c.id]);
    expect((await db.query(`select quarterly_from::text from public.clients where id = $1`, [c.id])).rows[0].quarterly_from).toBe("2026-11-01");
  });
});
