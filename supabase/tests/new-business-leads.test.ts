/**
 * New-business leads (migration 20270121000001_new_business_leads.sql): a lead says
 * whether the business is registered yet; the website form or the lead's
 * reviewer marks it; a won new-business lead becomes the client through its
 * registration case (public.convert_lead_new_business), with the monthly
 * engagement from the proposal beside the Business Registration one; completing
 * the case ends only the registration engagement.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stepsFor, stepsPayload } from "../../src/lib/registration/steps";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "new_business_leads_test";

const OWNER = "00000000-0000-0000-0000-0000000002a1";
const REV1 = "00000000-0000-0000-0000-0000000002a2";
const REV2 = "00000000-0000-0000-0000-0000000002a3";
const PREP = "00000000-0000-0000-0000-0000000002a4";
const HASH = "c".repeat(64);
const LEAD = { business_name: "Molo Bakeshop", contact_name: "Ana Reyes", email: "ana@example.com", taxpayer_type: "individual", services: ["tax_compliance", "bookkeeping"], profile: {} };

describe.skipIf(!url)("new-business leads", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let branch: string;

  async function as(user: string | null, sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    await db.query(user ? "set local role authenticated" : "set local role anon");
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const submit = (lead: Record<string, unknown>) =>
    as(OWNER, `select public.submit_lead('TC', $1, '{"monthlyRetainer": 4000}') as id`, [JSON.stringify(lead)]).then((r) => r.rows[0].id as string);
  const leadRow = (id: string) => db.query(`select stage, new_business, services, client_id from public.leads where id = $1`, [id]).then((r) => r.rows[0]);
  /** Reviewer assigned, proposal sent and accepted: the lead is Won. */
  async function win(id: string) {
    await as(OWNER, `select public.assign_lead_reviewer($1, $2)`, [id, REV1]);
    const token = (await as(REV1, `select * from public.create_proposal($1, '{"monthlyRetainer": 4000}', 'Terms', 4000, 48000, '2099-12-31')`, [id])).rows[0].token;
    await as(OWNER, `select public.accept_proposal($1, 'Ana Reyes', 'Owner', $2, null, null)`, [token, HASH]);
  }
  const steps = JSON.stringify(stepsPayload(stepsFor("individual", { lguServed: true, employer: false })));
  const convertNew = (user: string, id: string, client: Record<string, unknown> = { branch_id: branch, registered_address: "Molo, Iloilo City" }) =>
    as(user, `select public.convert_lead_new_business($1, '2027-03-01', $2, $3, $4, $5, $6) as r`, [
      id, PREP, REV1, JSON.stringify(client),
      JSON.stringify({ lgu_served: true, employer: false, lgu: "Iloilo City", start_date: "2027-02-01", target_date: "2027-03-01" }),
      steps,
    ]).then((r) => r.rows[0].r as { client_id: string; case_id: string });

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4)`, [OWNER, REV1, REV2, PREP]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    branch = (await db.query(`select id from public.branches where brand_id = $1 order by name limit 1`, [brand])).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values
        ($1, $5, 'Owner', 'owner'), ($2, $5, 'Rev One', 'reviewer'), ($3, $5, 'Rev Two', 'reviewer'), ($4, $5, 'Prep', 'staff')`,
      [OWNER, REV1, REV2, PREP, brand],
    );
  }, 120_000);

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("records a website lead as a new business and adds Business Registration", async () => {
    const id = await submit({ ...LEAD, new_business: true });
    expect(await leadRow(id)).toMatchObject({ new_business: true, services: ["tax_compliance", "bookkeeping", "business_registration"] });
    const plain = await submit({ ...LEAD, business_name: "Jaro Hardware" });
    expect(await leadRow(plain)).toMatchObject({ new_business: false, services: ["tax_compliance", "bookkeeping"] });
    // Anything but JSON true is not a new business.
    const odd = await submit({ ...LEAD, business_name: "Arevalo Cafe", new_business: "yes" });
    expect((await leadRow(odd)).new_business).toBe(false);
  });

  it("lets only the Owner or the lead's reviewer mark it, while it is open or won", async () => {
    const id = await submit({ ...LEAD, business_name: "La Paz Batchoy" });
    await as(OWNER, `select public.assign_lead_reviewer($1, $2)`, [id, REV1]);
    await expect(as(REV2, `select public.set_lead_new_business($1, true)`, [id])).rejects.toThrow(/Only the Owner or the lead's reviewer/);
    await expect(as(PREP, `select public.set_lead_new_business($1, true)`, [id])).rejects.toThrow(/Only the Owner or the lead's reviewer/);
    await as(REV1, `select public.set_lead_new_business($1, true)`, [id]);
    expect(await leadRow(id)).toMatchObject({ new_business: true, services: ["tax_compliance", "bookkeeping", "business_registration"] });
    // Switching it off keeps the services.
    await as(OWNER, `select public.set_lead_new_business($1, false)`, [id]);
    expect(await leadRow(id)).toMatchObject({ new_business: false, services: ["tax_compliance", "bookkeeping", "business_registration"] });
    await as(OWNER, `select public.mark_lead_lost($1, 'Went elsewhere')`, [id]);
    await expect(as(OWNER, `select public.set_lead_new_business($1, true)`, [id])).rejects.toThrow(/already onboarding or lost/);
  });

  it("makes a won new business the client through its registration case, with the monthly engagement beside it", async () => {
    const id = await submit({ ...LEAD, business_name: "Mandurriao Print Hub", new_business: true });
    await win(id);
    expect((await leadRow(id)).stage).toBe("won");

    // Each way of making the client is kept to its own kind of lead.
    await expect(as(OWNER, `select public.convert_lead($1, '2027-03-01')`, [id])).rejects.toThrow(/new business: open its registration/);
    const plain = await submit({ ...LEAD, business_name: "Existing Store" });
    await win(plain);
    await expect(convertNew(OWNER, plain)).rejects.toThrow(/existing business/);

    await expect(convertNew(REV1, id)).rejects.toThrow(/Only the Owner/);
    await expect(convertNew(OWNER, id, { registered_address: "No branch" })).rejects.toThrow(/Choose the branch/);
    const made = await convertNew(OWNER, id);

    expect(await leadRow(id)).toMatchObject({ stage: "onboarding", client_id: made.client_id });
    const c = (await db.query(`select name, status, tin, taxpayer_type, branch_id, registered_address, fiscal_year_end_month from public.clients where id = $1`, [made.client_id])).rows[0];
    expect(c).toEqual({ name: "Mandurriao Print Hub", status: "onboarding", tin: null, taxpayer_type: "individual", branch_id: branch, registered_address: "Molo, Iloilo City", fiscal_year_end_month: 12 });
    const k = (await db.query(`select client_id, status, lgu, lgu_served, target_date::text from public.registration_cases where id = $1`, [made.case_id])).rows[0];
    expect(k).toEqual({ client_id: made.client_id, status: "open", lgu: "Iloilo City", lgu_served: true, target_date: "2027-03-01" });
    const codes = (await db.query(`select code from public.registration_steps where case_id = $1 order by sort_order`, [made.case_id])).rows.map((r) => r.code);
    expect(codes).toContain("dti_business_name");
    expect(codes).toContain("bir_cor");

    const engagements = (await db.query(
      `select service_line, monthly_retainer::float as retainer, start_date::text, status from public.engagements where client_id = $1 order by service_line`,
      [made.client_id],
    )).rows;
    expect(engagements).toEqual([
      { service_line: "bookkeeping", retainer: 0, start_date: "2027-03-01", status: "active" },
      { service_line: "business_registration", retainer: 0, start_date: "2027-02-01", status: "active" },
      { service_line: "tax_compliance", retainer: 4000, start_date: "2027-03-01", status: "active" },
    ]);
    expect((await db.query(`select user_id, role from public.staff_assignments where client_id = $1 order by role`, [made.client_id])).rows).toEqual([
      { user_id: PREP, role: "preparer" },
      { user_id: REV1, role: "reviewer" },
    ]);
    await expect(convertNew(OWNER, id)).rejects.toThrow(/already a client/);

    // Completing the registration ends only its own engagement; the monthly services carry on.
    const { rows } = await db.query(`select id, code from public.registration_steps where case_id = $1 and status <> 'not_applicable'`, [made.case_id]);
    for (const r of rows) {
      await as(PREP, `select * from public.update_registration_step($1, 'done', $2, '2027-02-20', null, null)`, [r.id, r.code === "bir_cor" ? "123-456-789-00000" : "REF"]);
    }
    await as(OWNER, `update public.clients set tin = '123-456-789-00000' where id = $1`, [made.client_id]);
    await as(OWNER, `insert into public.client_registrations (client_id, registration_date, tax_types) values ($1, '2027-02-20', '["income_tax"]')`, [made.client_id]);
    expect((await as(OWNER, `select * from public.complete_registration_case($1)`, [made.case_id])).rows[0].status).toBe("completed");
    expect((await db.query(`select status from public.clients where id = $1`, [made.client_id])).rows[0].status).toBe("active");
    expect((await db.query(`select service_line, status from public.engagements where client_id = $1 order by service_line`, [made.client_id])).rows).toEqual([
      { service_line: "bookkeeping", status: "active" },
      { service_line: "business_registration", status: "ended" },
      { service_line: "tax_compliance", status: "active" },
    ]);
  });

  it("gives a lead that asked only for the registration no monthly engagement", async () => {
    const id = await submit({ ...LEAD, business_name: "Registration Only", services: [], new_business: true });
    await win(id);
    const made = await convertNew(OWNER, id);
    expect((await db.query(`select service_line from public.engagements where client_id = $1`, [made.client_id])).rows).toEqual([{ service_line: "business_registration" }]);
  });
});
