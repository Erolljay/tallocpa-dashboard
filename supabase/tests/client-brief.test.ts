/**
 * Second Memory, step 3 (migration 20270115000002_client_industry_brief.sql;
 * docs/SECOND-MEMORY.md §8, §10.1, §11, §12.2):
 *
 *   - industries: a managed list, the Owner adds, renames and deactivates;
 *   - the RMO 5-2012 Annex B benchmarks: 79 rows, exactly as in the CSV, unverified;
 *   - the client's industries, benchmark line and audit history ('audited' needs the
 *     year), set by the Owner or staff assigned to the client;
 *   - the Client Brief: every save is a new version with who and when, a stale save
 *     is refused;
 *   - who reads what: staff with access, never portal contacts; AI employees read only,
 *     their clients only; Marketing reads the firm reference, no client rows.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientBrief } from "../../src/lib/clients/ai-tools";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "client_brief_test";

const OWNER = "00000000-0000-0000-0000-00000000e101";
const PREPARER = "00000000-0000-0000-0000-00000000e102";
const OTHER = "00000000-0000-0000-0000-00000000e103";
const CONTACT = "00000000-0000-0000-0000-00000000e104";
const STRANGER = "00000000-0000-0000-0000-00000000e105";
const CLERK = "00000000-0000-0000-0000-00000000e1a1";
const IDLE_CLERK = "00000000-0000-0000-0000-00000000e1a2";
const MARKETER = "00000000-0000-0000-0000-00000000e1a3";

const CLIENT_TABLES = ["client_industries", "client_internal_profiles", "client_briefs", "client_brief_versions"];
const REFERENCE_TABLES = ["industries", "benchmark_sets", "benchmark_lines", "industry_benchmark_lines"];

/** The CSV's rows, split on commas outside quotes. */
function csvRows(): Record<string, string>[] {
  const text = readFileSync(path.join(root, "..", "docs/bir-benchmarks/rmo-5-2012-annex-b.csv"), "utf8");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

describe.skipIf(!url)("client industry, benchmark line, audit history and the Client Brief", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let jaro: string;
  let molo: string;
  let retail: string;
  let service: string;
  let construction: string;
  let hardware: string;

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
  /** Runs as the user and always rolls back; returns the rows or the error. */
  async function attempt(user: string, sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query("set local role authenticated");
    try {
      return { rows: (await db.query(sql, params)).rows, error: null as string | null };
    } catch (e) {
      return { rows: [] as Record<string, unknown>[], error: (e as Error).message };
    } finally {
      await db.query("rollback");
    }
  }
  const count = async (user: string, rel: string) => {
    const r = await attempt(user, `select count(*)::int as n from public.${rel}`);
    if (r.error) throw new Error(r.error);
    return r.rows[0].n as number;
  };
  const clientsSeen = async (user: string, rel: string) =>
    (await attempt(user, `select distinct client_id::text as c from public.${rel}`)).rows.map((r) => r.c as string).sort();
  const classify = (user: string, client: string, industries: string[], line: string | null, history: string | null, year: number | null) =>
    as(user, `select public.set_client_classification($1, $2::uuid[], $3, $4, $5)`, [client, industries, line, history, year]);
  const saveBrief = (user: string, client: string, sections: Record<string, unknown>, expected: number) =>
    as(user, `select public.save_client_brief($1, $2::jsonb, $3) as v`, [client, JSON.stringify(sections), expected]).then((r) => r.rows[0].v as number);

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER, CONTACT, STRANGER, CLERK, IDLE_CLERK, MARKETER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, PREPARER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9961', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9962', 'Molo Builders', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [jaro, PREPARER]);
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [molo, OTHER]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Hardware')`, [jaro, CONTACT]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values
         ($1, $3, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'full', true),
         ($2, $3, 'pre_review_assistant', 'Pre-Review Assistant', 'compliance', 'both', 'full', true)`,
      [CLERK, IDLE_CLERK, brand],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true)`,
      [MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [CLERK, jaro]);
    const ind = async (name: string) => (await db.query(`select id from public.industries where name = $1`, [name])).rows[0].id as string;
    [retail, service, construction] = [await ind("Retail"), await ind("Service"), await ind("Construction services")];
    hardware = (await db.query(`select id from public.benchmark_lines where row_no = 23`)).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the RMO 5-2012 Annex B benchmarks", () => {
    it("has one unverified set with all 79 rows", async () => {
      const set = (await db.query(`select source, regions, as_of::text, verified, verified_by, verified_at from public.benchmark_sets`)).rows;
      expect(set).toEqual([{ source: "RMO 5-2012 Annex B", regions: "RR 5–8 (Caloocan, Manila, Quezon City, Makati)", as_of: "2012-10-16", verified: false, verified_by: null, verified_at: null }]);
      expect((await db.query(`select count(*)::int as n from public.benchmark_lines`)).rows[0].n).toBe(79);
      const low = (await db.query(`select row_no from public.benchmark_lines where confidence = 'low' order by row_no`)).rows.map((r) => r.row_no);
      expect(low).toEqual([27, 53, 56, 72, 76, 78]);
    });

    it("keeps every row exactly as in the CSV", async () => {
      const rows = (await db.query(
        `select row_no::text, scan_page::text as page, coalesce(psic, '') as psic, industry, coalesce(taxpayer_kind, '') as taxpayer_kind,
                respondents::text, model_pct::text, gpr::text, it_rate::text, vat_rate::text, confidence, coalesce(note, '') as note
         from public.benchmark_lines order by benchmark_lines.row_no`,
      )).rows;
      expect(rows).toEqual(csvRows());
    });

    it("cannot be marked verified without who and when", async () => {
      await expect(db.query(`update public.benchmark_sets set verified = true`)).rejects.toThrow(/check constraint/);
    });

    it("suggests lines for the first three industries", async () => {
      const n = async (id: string) => (await db.query(`select count(*)::int as n from public.industry_benchmark_lines where industry_id = $1`, [id])).rows[0].n;
      expect([await n(retail), await n(service), await n(construction)]).toEqual([16, 18, 3]);
    });
  });

  describe("industries, managed by the Owner", () => {
    it("starts with Retail, Service and Construction services", async () => {
      expect((await attempt(PREPARER, `select name from public.industries order by sort_order`)).rows.map((r) => r.name)).toEqual(["Retail", "Service", "Construction services"]);
    });

    it("the Owner adds, renames and deactivates; staff and AI employees cannot", async () => {
      const id = (await as(OWNER, `insert into public.industries (name, sort_order) values ('Food service', 40) returning id`)).rows[0].id;
      await as(OWNER, `update public.industries set name = 'Restaurants' where id = $1`, [id]);
      await as(OWNER, `update public.industries set active = false where id = $1`, [id]);
      expect((await db.query(`select name, active from public.industries where id = $1`, [id])).rows[0]).toEqual({ name: "Restaurants", active: false });
      expect((await attempt(PREPARER, `insert into public.industries (name) values ('Mining')`)).error).toMatch(/row-level security/);
      expect((await attempt(PREPARER, `update public.industries set active = false returning id`)).rows).toHaveLength(0);
      expect((await attempt(CLERK, `insert into public.industries (name) values ('Mining')`)).error).toMatch(/row-level security/);
      expect((await attempt(OWNER, `delete from public.industries where id = $1 returning id`, [id])).rows).toHaveLength(0);
      expect((await attempt(PREPARER, `insert into public.industry_benchmark_lines (industry_id, line_id) values ($1, $2)`, [id, hardware])).error).toMatch(/row-level security/);
      await expect(as(OWNER, `insert into public.industries (name) values ('retail')`)).rejects.toThrow(/duplicate key/);
    });
  });

  describe("the client's industries, benchmark line and audit history", () => {
    it("staff assigned to the client set them; other staff, contacts and AI employees cannot", async () => {
      await classify(PREPARER, jaro, [retail, service], hardware, "audited", 2019);
      expect((await db.query(`select industry_id from public.client_industries where client_id = $1 order by industry_id`, [jaro])).rows.map((r) => r.industry_id).sort()).toEqual([retail, service].sort());
      expect((await db.query(`select benchmark_line_id, audit_history, last_audited_year, updated_by from public.client_internal_profiles where client_id = $1`, [jaro])).rows[0])
        .toEqual({ benchmark_line_id: hardware, audit_history: "audited", last_audited_year: 2019, updated_by: PREPARER });
      for (const who of [OTHER, CONTACT, CLERK, MARKETER, STRANGER]) {
        await expect(classify(who, jaro, [], null, "never_audited", null), who).rejects.toThrow(/Client not found|Only the Owner/);
      }
      await classify(OWNER, molo, [construction], null, null, null);
      expect((await db.query(`select audit_history from public.client_internal_profiles where client_id = $1`, [molo])).rows[0].audit_history).toBe("unknown");
    });

    it("replaces the list: dropping an industry removes it", async () => {
      await classify(PREPARER, jaro, [retail], hardware, "audited", 2019);
      expect((await db.query(`select count(*)::int as n from public.client_industries where client_id = $1`, [jaro])).rows[0].n).toBe(1);
    });

    it("audited needs the year; the other answers keep no year", async () => {
      await expect(classify(PREPARER, jaro, [retail], null, "audited", null)).rejects.toThrow(/last year/);
      await expect(classify(PREPARER, jaro, [retail], null, "audited", 2999)).rejects.toThrow(/between 1950/);
      await expect(classify(PREPARER, jaro, [retail], null, "sometimes", null)).rejects.toThrow(/audit history/);
      await classify(PREPARER, jaro, [retail], null, "never_audited", 2018);
      expect((await db.query(`select audit_history, last_audited_year from public.client_internal_profiles where client_id = $1`, [jaro])).rows[0]).toEqual({ audit_history: "never_audited", last_audited_year: null });
      await expect(db.query(`update public.client_internal_profiles set audit_history = 'audited' where client_id = $1`, [jaro])).rejects.toThrow(/client_internal_profiles_audit_year/);
      await expect(db.query(`update public.client_internal_profiles set last_audited_year = 2018 where client_id = $1`, [jaro])).rejects.toThrow(/client_internal_profiles_audit_year/);
    });

    it("a deactivated industry can be kept but not newly chosen", async () => {
      await as(OWNER, `update public.industries set active = false where id = $1`, [service]);
      await expect(classify(PREPARER, jaro, [retail, service], null, "never_audited", null)).rejects.toThrow(/from the list/);
      await db.query(`insert into public.client_industries (client_id, industry_id) values ($1, $2)`, [jaro, service]);
      await classify(PREPARER, jaro, [retail, service], null, "never_audited", null);
      await as(OWNER, `update public.industries set active = true where id = $1`, [service]);
    });

    it("nobody writes the tables directly", async () => {
      expect((await attempt(PREPARER, `insert into public.client_industries (client_id, industry_id) values ($1, $2)`, [jaro, construction])).error).toMatch(/row-level security/);
      expect((await attempt(PREPARER, `update public.client_internal_profiles set audit_history = 'unknown' returning 1`)).rows).toHaveLength(0);
      expect((await attempt(OWNER, `delete from public.client_industries returning 1`)).rows).toHaveLength(0);
    });
  });

  describe("the Client Brief", () => {
    it("every save is a new version, kept with who saved it and when", async () => {
      expect(await saveBrief(PREPARER, jaro, { wants: "Monthly VAT on time.", watch_outs: "Sends receipts late." }, 0)).toBe(1);
      expect(await saveBrief(OWNER, jaro, { wants: "Monthly VAT on time; no surprises." }, 1)).toBe(2);
      const brief = (await db.query(`select wants, watch_outs, version, updated_by from public.client_briefs where client_id = $1`, [jaro])).rows[0];
      expect(brief).toEqual({ wants: "Monthly VAT on time; no surprises.", watch_outs: "Sends receipts late.", version: 2, updated_by: OWNER });
      const versions = (await db.query(`select version, sections->>'wants' as wants, sections->>'watch_outs' as watch_outs, saved_by, saved_at is not null as dated from public.client_brief_versions where client_id = $1 order by version`, [jaro])).rows;
      expect(versions).toEqual([
        { version: 1, wants: "Monthly VAT on time.", watch_outs: "Sends receipts late.", saved_by: PREPARER, dated: true },
        { version: 2, wants: "Monthly VAT on time; no surprises.", watch_outs: "Sends receipts late.", saved_by: OWNER, dated: true },
      ]);
    });

    it("a save with no change keeps the version", async () => {
      expect(await saveBrief(PREPARER, jaro, { watch_outs: "Sends receipts late." }, 2)).toBe(2);
      expect((await db.query(`select count(*)::int as n from public.client_brief_versions where client_id = $1`, [jaro])).rows[0].n).toBe(2);
    });

    it("refuses a save over a newer one, an unknown section and text that is not text", async () => {
      await expect(saveBrief(PREPARER, jaro, { wants: "Old tab" }, 1)).rejects.toThrow(/Someone saved this brief/);
      await expect(saveBrief(PREPARER, jaro, { secrets: "x" }, 2)).rejects.toThrow(/Unknown brief section/);
      await expect(saveBrief(PREPARER, jaro, { wants: 5 }, 2)).rejects.toThrow(/must be text/);
      await expect(saveBrief(PREPARER, jaro, { wants: "x".repeat(20001) }, 2)).rejects.toThrow(/too long/);
    });

    it("only the Owner and staff assigned to the client write it", async () => {
      for (const who of [OTHER, CONTACT, CLERK, IDLE_CLERK, MARKETER, STRANGER]) {
        await expect(saveBrief(who, jaro, { wants: "x" }, 2), who).rejects.toThrow(/Client not found|Only the Owner/);
      }
      expect((await attempt(PREPARER, `update public.client_briefs set wants = 'x' returning 1`)).rows).toHaveLength(0);
      expect((await attempt(PREPARER, `insert into public.client_brief_versions (client_id, version, sections) values ($1, 9, '{}')`, [jaro])).error).toMatch(/row-level security/);
      expect((await attempt(OWNER, `delete from public.client_brief_versions returning 1`)).rows).toHaveLength(0);
    });

    it("keeps a place for a draft awaiting acceptance, consistent with its status", async () => {
      await expect(db.query(`update public.client_briefs set draft_status = 'awaiting_acceptance' where client_id = $1`, [jaro])).rejects.toThrow(/client_briefs_draft/);
      await db.query(`update public.client_briefs set draft_status = 'awaiting_acceptance', draft = '{"wants": "AI draft"}', draft_by = $2, draft_at = now() where client_id = $1`, [jaro, CLERK]);
      await db.query(`update public.client_briefs set draft_status = 'none', draft = null, draft_by = null, draft_at = null where client_id = $1`, [jaro]);
    });
  });

  describe("who reads what", () => {
    beforeAll(async () => {
      await saveBrief(OWNER, molo, { business: "Builds houses in Molo." }, 0);
    });

    it("the Owner reads every client's rows; assigned staff their clients' only", async () => {
      for (const t of CLIENT_TABLES) {
        expect(await clientsSeen(OWNER, t), t).toEqual([jaro, molo].sort());
        expect(await clientsSeen(PREPARER, t), t).toEqual([jaro]);
        expect(await clientsSeen(OTHER, t), t).toEqual([molo]);
      }
    });

    it("portal contacts and strangers read nothing, not even the benchmarks", async () => {
      for (const t of [...CLIENT_TABLES, ...REFERENCE_TABLES]) {
        expect(await count(CONTACT, t), t).toBe(0);
        expect(await count(STRANGER, t), t).toBe(0);
      }
    });

    it("all staff read the firm reference", async () => {
      for (const who of [OWNER, PREPARER, OTHER]) {
        expect(await count(who, "benchmark_lines")).toBe(79);
        expect(await count(who, "benchmark_sets")).toBe(1);
        expect(await count(who, "industries")).toBeGreaterThanOrEqual(3);
      }
    });

    it("an assigned AI employee reads its client's brief, industries and profile, never brief versions", async () => {
      expect(await clientsSeen(CLERK, "client_briefs")).toEqual([jaro]);
      expect(await clientsSeen(CLERK, "client_industries")).toEqual([jaro]);
      expect(await clientsSeen(CLERK, "client_internal_profiles")).toEqual([jaro]);
      expect(await count(CLERK, "client_brief_versions")).toBe(0);
      expect(await count(CLERK, "benchmark_lines")).toBe(79);
    });

    it("an unassigned AI employee reads the firm reference and no client rows", async () => {
      for (const t of CLIENT_TABLES) expect(await count(IDLE_CLERK, t), t).toBe(0);
      expect(await count(IDLE_CLERK, "benchmark_lines")).toBe(79);
      expect(await count(IDLE_CLERK, "industries")).toBeGreaterThanOrEqual(3);
    });

    it("Marketing reads industries and benchmarks, never a client's rows", async () => {
      for (const t of CLIENT_TABLES) expect(await count(MARKETER, t), t).toBe(0);
      for (const t of REFERENCE_TABLES) expect(await count(MARKETER, t), t).toBeGreaterThan(0);
    });

    it("a switched-off AI employee reads nothing", async () => {
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [CLERK]);
      for (const t of [...CLIENT_TABLES, ...REFERENCE_TABLES]) expect(await count(CLERK, t), t).toBe(0);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [CLERK]);
    });

    it("AI employees change no row in any of the new tables", async () => {
      for (const who of [CLERK, MARKETER]) {
        for (const t of [...CLIENT_TABLES, ...REFERENCE_TABLES]) {
          const r = await attempt(who, `with d as (delete from public.${t} returning 1) select count(*)::int as n from d`);
          expect(r.error ?? r.rows[0].n, `${who} ${t}`).toBe(0);
        }
        expect((await attempt(who, `update public.client_briefs set wants = 'x' returning 1`)).rows).toHaveLength(0);
        expect((await attempt(who, `update public.benchmark_lines set gpr = 1 returning 1`)).rows).toHaveLength(0);
      }
    });
  });
  describe("the client_brief connector tool", () => {
    const conn: Connector = { connect: async () => Object.assign(db, { release() {} }) };
    const run = (ai: string, client: string) =>
      asAi(conn, ai, true, (q) => clientBrief.run({ db: q, caller: { userId: ai } as AiCaller, today: "2026-11-29", noteClient() {} }, { client }));

    it("is read only and not for marketing", () => {
      expect(clientBrief.effect).toBe("read");
      expect(clientBrief.employees).not.toContain("marketing_team");
    });

    it("gives an assigned AI employee its client's brief, industries, audit history and benchmark with its limits", async () => {
      await classify(PREPARER, jaro, [retail], hardware, "never_audited", null);
      const r = (await run(CLERK, "TC-9961")) as { industries: unknown; audit_history: unknown; benchmark: { limits: string }; brief: { wants: string } };
      expect(r.industries).toEqual(["Retail"]);
      expect(r.audit_history).toEqual({ history: "never_audited", last_audited_year: null });
      expect(r.benchmark).toMatchObject({ line: "23. HARDWARE (NON-IND.)", gpr_pct: "33.70", income_tax_pct_of_sales: "1.13", vat_pct_of_sales: "4.04", verified: false });
      expect(r.benchmark.limits).toMatch(/UNVERIFIED.*never a target/);
      expect(r.brief.wants).toBe("Monthly VAT on time; no surprises.");
    });

    it("refuses a client not assigned to it", async () => {
      await expect(run(CLERK, "TC-9962")).rejects.toThrow(/No client/);
      await expect(run(IDLE_CLERK, "TC-9961")).rejects.toThrow(/No client/);
    });
  });
});
