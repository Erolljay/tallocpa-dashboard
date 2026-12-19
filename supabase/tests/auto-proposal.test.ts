/**
 * Automatic proposal (migration 20270205000001_auto_proposal.sql): when the Owner
 * switches it on, a website quote request gets its proposal at once, with the Owner
 * as reviewer and a booking link for the discovery call. Off by default; only the
 * server (service role) can create it.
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
const DB_NAME = "auto_proposal_test";

const OWNER = "00000000-0000-0000-0000-0000000003a1";
const REV1 = "00000000-0000-0000-0000-0000000003a2";
const LEAD = { business_name: "Jaro Print Shop", contact_name: "Ana Reyes", email: "Ana@Example.com", taxpayer_type: "individual", services: ["tax_compliance"], profile: {} };
const QUOTE = JSON.stringify({ monthlyRetainer: 3000 });

describe.skipIf(!url)("automatic proposal", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;

  async function as(user: string | null, sql: string, params: unknown[] = [], role?: string) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    await db.query(`set local role ${role ?? (user ? "authenticated" : "anon")}`);
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const server = (sql: string, params: unknown[] = []) => as(null, sql, params, "service_role");
  const submit = (name: string) =>
    as(OWNER, `select public.submit_lead('TC', $1, $2) as id`, [JSON.stringify({ ...LEAD, business_name: name }), QUOTE]).then((r) => r.rows[0].id as string);
  const auto = (id: string, role = "service_role") =>
    as(null, `select public.auto_proposal($1, $2, 'Terms', 3000, '2099-12-31') as r`, [id, QUOTE], role).then((r) => r.rows[0].r);
  const lead = (id: string) => db.query(`select stage, reviewer_id, booking_token from public.leads where id = $1`, [id]).then((r) => r.rows[0]);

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
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, REV1]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Rev One', 'reviewer')`,
      [OWNER, REV1, brand],
    );
  }, 120_000);

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("is off by default and only the Owner can switch it", async () => {
    expect((await db.query(`select auto_proposal from public.brands where code = 'TC'`)).rows[0].auto_proposal).toBe(false);
    const id = await submit("Off Shop");
    expect(await auto(id)).toBeNull();
    expect((await lead(id)).stage).toBe("lead");
    await expect(as(REV1, `select public.set_auto_proposal(true)`)).rejects.toThrow(/Only the Owner/);
    await as(OWNER, `select public.set_auto_proposal(true)`);
    expect((await db.query(`select auto_proposal from public.brands where code = 'TC'`)).rows[0].auto_proposal).toBe(true);
  });

  it("only the server can create it", async () => {
    const id = await submit("Gate Shop");
    await expect(auto(id, "authenticated")).rejects.toThrow(/permission denied/);
    await expect(auto(id, "anon")).rejects.toThrow(/permission denied/);
    await expect(as(OWNER, `select public.record_auto_proposal_email(gen_random_uuid(), 'a@b.co')`)).rejects.toThrow(/permission denied/);
  });

  it("creates the proposal with the Owner as reviewer and a booking link, then records the email", async () => {
    const id = await submit("Molo Bakeshop");
    const r = await auto(id);
    expect(r).toMatchObject({ to: "ana@example.com" });
    const l = await lead(id);
    expect(l).toMatchObject({ stage: "prospect", reviewer_id: OWNER, booking_token: r.booking_token });
    expect(l.booking_token).toMatch(/^[0-9a-f]{64}$/);
    const p = (await db.query(`select status, created_by, monthly_retainer, token from public.proposals where id = $1`, [r.proposal_id])).rows[0];
    expect(p).toMatchObject({ status: "sent", created_by: OWNER, monthly_retainer: "3000.00", token: r.token });

    await server(`select public.record_auto_proposal_email($1, $2)`, [r.proposal_id, " Ana@Example.com "]);
    const e = (await db.query(`select emailed_to, emailed_by, emailed_count from public.proposals where id = $1`, [r.proposal_id])).rows[0];
    expect(e).toMatchObject({ emailed_to: "ana@example.com", emailed_by: OWNER, emailed_count: 1 });

    // A second request for the same lead does nothing: it is no longer a new Lead.
    expect(await auto(id)).toBeNull();
    expect((await db.query(`select count(*)::int as n from public.proposals where lead_id = $1`, [id])).rows[0].n).toBe(1);
  });

  it("keeps a reviewer already assigned", async () => {
    const id = await submit("La Paz Store");
    await as(OWNER, `select public.assign_lead_reviewer($1, $2)`, [id, REV1]);
    await auto(id);
    expect((await lead(id)).reviewer_id).toBe(REV1);
  });
});
