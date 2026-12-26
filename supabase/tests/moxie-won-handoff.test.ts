/**
 * Moxie won deals (migration 20270206000001_moxie_won_handoff.sql): a deal won in
 * Moxie becomes a client in Onboarding, picking up the lead already in the funnel or
 * opening one. Safe to repeat; only the server (service role) can call it.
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
const DB_NAME = "moxie_won_handoff_test";

const OWNER = "00000000-0000-0000-0000-0000000004a1";
const REV1 = "00000000-0000-0000-0000-0000000004a2";

describe.skipIf(!url)("moxie won handoff", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;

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
  const handoff = (deal: Record<string, unknown>, role = "service_role") =>
    as(role === "authenticated" ? OWNER : null, `select public.moxie_won_handoff($1) as r`, [JSON.stringify(deal)], role).then((r) => r.rows[0].r);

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
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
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

  it("refuses everyone but the server", async () => {
    await expect(handoff({ opportunity_id: "opp1", business_name: "X" }, "authenticated")).rejects.toThrow(/permission denied/);
    await expect(handoff({ opportunity_id: "opp1", business_name: "X" }, "anon")).rejects.toThrow(/permission denied/);
  });

  it("opens a lead for a new deal and makes the client in Onboarding, billed from its retainer", async () => {
    const r = await handoff({
      opportunity_id: "opp-new", moxie_client_id: "mx1", business_name: "Molo Bakery Corp", contact_name: "Ana Reyes",
      email: "Ana@Example.com", services: ["tax_compliance", "bookkeeping", "not_a_service"], monthly_retainer: 5500, won_on: "2026-12-21",
    });
    expect(r.outcome).toBe("onboarding");
    const lead = (await db.query(`select stage, source, client_id, email, moxie_opportunity_id from public.leads where id = $1`, [r.lead_id])).rows[0];
    expect(lead).toMatchObject({ stage: "onboarding", source: "moxie", client_id: r.client_id, email: "ana@example.com", moxie_opportunity_id: "opp-new" });
    expect((await db.query(`select status from public.clients where id = $1`, [r.client_id])).rows[0].status).toBe("onboarding");
    const eng = (await db.query(`select service_line, monthly_retainer::float as m, start_date::text as s from public.engagements where client_id = $1 order by monthly_retainer desc`, [r.client_id])).rows;
    expect(eng).toEqual([
      { service_line: "tax_compliance", m: 5500, s: "2027-01-01" },
      { service_line: "bookkeeping", m: 0, s: "2027-01-01" },
    ]);
  });

  it("is safe to repeat for the same deal", async () => {
    const r = await handoff({ opportunity_id: "opp-new", business_name: "Molo Bakery Corp", email: "ana@example.com", monthly_retainer: 5500 });
    expect(r.outcome).toBe("already_client");
    expect((await db.query(`select count(*)::int as n from public.clients where name = 'Molo Bakery Corp'`)).rows[0].n).toBe(1);
  });

  it("picks up the lead already in the funnel by email and keeps its reviewer", async () => {
    const id = (await db.query(
      `insert into public.leads (brand_id, business_name, contact_name, email, taxpayer_type, services, source, reviewer_id) values ($1, 'Jaro Hardware Inc', 'Ben Cruz', 'ben@example.com', 'corporation', '{bookkeeping}', 'staff', $2) returning id`,
      [brand, REV1],
    )).rows[0].id;
    await db.query(`update public.leads set stage = 'prospect' where id = $1`, [id]);
    const r = await handoff({ opportunity_id: "opp-ben", business_name: "Jaro Hardware, Inc.", email: "BEN@example.com", services: ["tax_compliance"], monthly_retainer: 3000 });
    expect(r).toMatchObject({ outcome: "onboarding", lead_id: id });
    expect((await db.query(`select service_line from public.engagements where client_id = $1`, [r.client_id])).rows.map((x) => x.service_line)).toEqual(["bookkeeping"]);
    expect((await db.query(`select user_id from public.staff_assignments where client_id = $1 and role = 'reviewer'`, [r.client_id])).rows[0].user_id).toBe(REV1);
  });

  it("leaves a new business at Won for its registration, and asks for an email when nothing matches", async () => {
    const id = (await db.query(
      `insert into public.leads (brand_id, business_name, contact_name, email, taxpayer_type, services, source, new_business) values ($1, 'New Cafe', 'Cy Lim', 'cy@example.com', 'individual', '{tax_compliance}', 'staff', true) returning id`,
      [brand],
    )).rows[0].id;
    const r = await handoff({ opportunity_id: "opp-cafe", business_name: "New Cafe", email: "cy@example.com" });
    expect(r).toMatchObject({ outcome: "needs_review", lead_id: id, client_id: null });
    expect((await db.query(`select stage from public.leads where id = $1`, [id])).rows[0].stage).toBe("won");

    const none = await handoff({ opportunity_id: "opp-none", business_name: "No Email Shop" });
    expect(none).toMatchObject({ outcome: "needs_review", lead_id: null });
  });

  it("keeps the event log closed to everyone but the Owner", async () => {
    await db.query(`insert into public.moxie_events (event_type, outcome) values ('OpportunityUpdate', 'ignored')`);
    expect((await as(OWNER, `select count(*)::int as n from public.moxie_events`)).rows[0].n).toBe(1);
    expect((await as(REV1, `select count(*)::int as n from public.moxie_events`)).rows[0].n).toBe(0);
  });
});
