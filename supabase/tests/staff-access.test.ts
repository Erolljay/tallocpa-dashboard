/**
 * Staff access by module and all-clients staff (migration 20270123000001_staff_module_access.sql).
 * The Owner sets each role's level per module and one person's own levels; a staff member
 * whose client scope is every client sees every client and attaches files to it, and does
 * nothing else on a client not assigned to them.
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
const DB_NAME = "staff_access_test";

const OWNER = "00000000-0000-0000-0000-000000000d01";
const PREPARER = "00000000-0000-0000-0000-000000000d02";
const REVIEWER = "00000000-0000-0000-0000-000000000d03";
/** Scans and attaches for every client; assigned to none. */
const SCANNER = "00000000-0000-0000-0000-000000000d04";
const CONTACT = "00000000-0000-0000-0000-000000000d05";

type Access = { role: string; client_scope: string; levels: Record<string, string> };

describe.skipIf(!url)("staff access by module", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let alpha: string;
  let beta: string;

  async function as<T>(user: string | null, fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      if (user) {
        await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
        await db.query("set local role authenticated");
      }
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as T[];
  async function fails(sql: string, params: unknown[], pattern: RegExp) {
    await db.query("savepoint s");
    await expect(db.query(sql, params)).rejects.toThrow(pattern);
    await db.query("rollback to savepoint s");
  }
  async function works(sql: string, params: unknown[] = []) {
    await db.query("savepoint s");
    await db.query(sql, params);
    await db.query("release savepoint s");
  }
  const access = async () => (await q<{ a: Access | null }>(`select public.my_module_access() as a`))[0].a;
  const upload = (client: string) =>
    `select public.register_document('${client}', 'bir_2307_received', date_trunc('month', now())::date, 'a.jpg', 'image/jpeg', 2048)`;
  /** Runs `fn` with the scanner's client scope set to every client. */
  const asScanner = <T>(fn: () => Promise<T>) =>
    as(null, async () => {
      await db.query(`update public.staff_profiles set client_scope = 'all' where user_id = $1`, [SCANNER]);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [SCANNER]);
      await db.query("set local role authenticated");
      return fn();
    });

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4), ($5)`, [OWNER, PREPARER, REVIEWER, SCANNER, CONTACT]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values
         ($1, $5, 'Owner', 'owner'), ($2, $5, 'Preparer', 'staff'), ($3, $5, 'Reviewer', 'reviewer'), ($4, $5, 'Scanner', 'staff')`,
      [OWNER, PREPARER, REVIEWER, SCANNER, brand],
    );
    alpha = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9701', 'Alpha Co', 'corporation') returning id`, [brand])).rows[0].id;
    beta = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9702', 'Beta Co', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [alpha, PREPARER]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Contact')`, [alpha, CONTACT]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("starts every role at today's access: Edit everywhere, Staff without Leads, Billing closed (20270130000001)", async () => {
    const staff = await as(PREPARER, access);
    expect(staff?.client_scope).toBe("assigned");
    expect(staff?.levels.leads).toBe("none");
    expect(staff?.levels.billing).toBe("none");
    expect(Object.entries(staff!.levels).filter(([k]) => k !== "leads" && k !== "billing").every(([, v]) => v === "edit")).toBe(true);
    const reviewer = await as(REVIEWER, access);
    expect(reviewer?.levels.billing).toBe("none");
    expect(Object.entries(reviewer!.levels).filter(([k]) => k !== "billing").every(([, v]) => v === "edit")).toBe(true);
    const owner = await as(OWNER, access);
    expect(owner?.client_scope).toBe("all");
    expect(Object.values(owner!.levels).every((v) => v === "edit")).toBe(true);
  });

  it("is staff only: a client contact has no module access", async () => {
    expect(await as(CONTACT, access)).toBeNull();
  });

  it("a person's own level replaces the role's, and null goes back to it", async () => {
    await as(OWNER, async () => {
      await works(`select public.set_staff_module_access($1, 'assigned', '{"books": "view", "leads": "edit"}'::jsonb)`, [PREPARER]);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [PREPARER]);
      let a = await access();
      expect([a?.levels.books, a?.levels.leads, a?.levels.filings]).toEqual(["view", "edit", "edit"]);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [OWNER]);
      await works(`select public.set_staff_module_access($1, 'assigned', '{"books": null}'::jsonb)`, [PREPARER]);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [PREPARER]);
      a = await access();
      expect([a?.levels.books, a?.levels.leads]).toEqual(["edit", "none"]);
    });
  });

  it("a role's default changes everyone in it without a level of their own", async () => {
    await as(OWNER, async () => {
      await works(`select public.set_role_module_access('reviewer', '{"payroll": "none"}'::jsonb)`);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [REVIEWER]);
      expect((await access())?.levels.payroll).toBe("none");
    });
  });

  it("only the Owner sets access, and only with known modules and levels", async () => {
    await as(REVIEWER, async () => {
      await fails(`select public.set_role_module_access('staff', '{"books": "edit"}'::jsonb)`, [], /Only the Owner/);
      await fails(`select public.set_staff_module_access($1, 'all', '{}'::jsonb)`, [PREPARER], /Only the Owner/);
      await fails(`insert into public.staff_module_access (user_id, module, level) values ($1, 'leads', 'edit')`, [REVIEWER], /row-level security/);
    });
    await as(OWNER, async () => {
      await fails(`select public.set_role_module_access('staff', '{"payments": "edit"}'::jsonb)`, [], /Unknown module/);
      await fails(`select public.set_role_module_access('staff', '{"books": "approve"}'::jsonb)`, [], /Unknown level/);
      await fails(`select public.set_staff_module_access($1, 'all', '{}'::jsonb)`, [OWNER], /always has full access/);
      await fails(`select public.set_role_module_access('owner', '{}'::jsonb)`, [], /Reviewer or Staff/);
    });
  });

  it("assigned staff see only their clients", async () => {
    const seen = await as(SCANNER, () => q<{ name: string }>(`select name from public.clients order by name`));
    expect(seen).toEqual([]);
    await as(SCANNER, () => fails(upload(beta), [], /cannot add documents/));
  });

  it("all-clients staff see every client and attach files to it", async () => {
    await asScanner(async () => {
      expect((await access())?.client_scope).toBe("all");
      const seen = await q<{ name: string }>(`select name from public.clients order by name`);
      expect(seen.map((c) => c.name)).toEqual(["Alpha Co", "Beta Co"]);
      await works(upload(beta));
      await works(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${beta}/2026-11/a.jpg`]);
      await works(`insert into storage.objects (bucket_id, name) values ('client-files', $1)`, [`${beta}/cor.pdf`]);
      await works(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [`${alpha}/f/filed.pdf`]);
      const [{ ok }] = await q<{ ok: boolean }>(`select private.can_attach($1) as ok`, [beta]);
      expect(ok).toBe(true);
    });
  });

  it("all-clients staff attach the scanned copy of an approved return of any client", async () => {
    const ob = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01') returning id`, [beta])).rows[0].id;
    const filing = (await db.query(
      `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, status)
       values ($1, $2, '2550Q', 'Q1 2026', '2026-01-01', '2026-03-31', '2550Q', '2026-04-25', '2026-04-25', 'owner_approved') returning id`,
      [ob, beta],
    )).rows[0].id;
    const path = `${beta}/${filing}/scan.pdf`;
    const attach = `select public.add_filing_file($1, 'filed_copy', $2, 'scan.pdf', 'application/pdf', 2048)`;
    // Not before the Owner gives them every client.
    await as(SCANNER, () => fails(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [path], /row-level security/));
    await asScanner(async () => {
      await works(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [path]);
      await works(attach, [filing, path]);
      const files = await q(`select id from public.filing_files where filing_instance_id = $1 and kind = 'filed_copy'`, [filing]);
      expect(files).toHaveLength(1);
    });
    // The bank's proof of payment on a return follows the same rule.
    const [{ src }] = await q<{ src: string }>(`select prosrc as src from pg_proc where proname = 'attach_payment_proof'`);
    expect(src).toContain("private.can_attach(f.client_id)");
    expect(src).not.toContain("can_keep_books");
  });

  it("all-clients staff do no other work on a client not assigned to them", async () => {
    await asScanner(async () => {
      const [{ books }] = await q<{ books: boolean }>(`select private.can_keep_books($1) as books`, [beta]);
      expect(books).toBe(false);
      await fails(`select public.add_client_note($1, 'A note')`, [beta], /Client not found/);
      await fails(`insert into public.client_parties (client_id, party_id, role, first_seen, last_seen) values ($1, gen_random_uuid(), 'supplier', '2026-11-01', '2026-11-01')`, [beta], /row-level security/);
      const renamed = await q(`update public.clients set name = 'Renamed' where id = $1 returning id`, [beta]);
      expect(renamed).toEqual([]);
    });
  });

  it("the Owner's scope change is what opens every client", async () => {
    await as(OWNER, async () => {
      await works(`select public.set_staff_module_access($1, 'all', '{}'::jsonb)`, [SCANNER]);
      const [{ scope }] = await q<{ scope: string }>(`select client_scope as scope from public.staff_profiles where user_id = $1`, [SCANNER]);
      expect(scope).toBe("all");
    });
  });
});
