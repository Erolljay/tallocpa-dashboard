/**
 * Second Memory, step 7 (migration 20270117000004_industry_playbooks.sql; docs/SECOND-MEMORY.md
 * §10.2, §12.1, §13.2):
 *
 *   - the seeded playbooks: Retail, Service and Construction services × six sections, all
 *     draft, tax points "to verify and cite", no citations;
 *   - only the Owner approves or returns; the Owner or a Reviewer saves a new version,
 *     back to draft unless the Owner saves and approves; history and audit log kept;
 *   - the Research Assistant's two draft functions: refused to people and to every other
 *     AI employee, and to an approved or on-hold audit card;
 *   - all staff read; portal contacts, strangers and anon read nothing; switched-on AI
 *     employees read (Marketing included); nobody writes the tables directly;
 *   - the Research Assistant has no client data and sees no client row;
 *   - the industry_playbooks, save_playbook_draft and save_audit_rule_draft tools.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveAuditRuleDraft } from "../../src/lib/audit/research-ai-tools";
import { STANDARD_WORKFORCE } from "../../src/lib/ai/workforce";
import { asAi } from "../../src/lib/mcp/handler";
import { ToolRefusal } from "../../src/lib/mcp/tool";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";
import { industryPlaybooks, savePlaybookDraft } from "../../src/lib/playbooks/ai-tools";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "industry_playbooks_test";

const OWNER = "00000000-0000-0000-0000-00000000e101";
const PREPARER = "00000000-0000-0000-0000-00000000e102";
const REVIEWER = "00000000-0000-0000-0000-00000000e103";
const CONTACT = "00000000-0000-0000-0000-00000000e104";
const STRANGER = "00000000-0000-0000-0000-00000000e105";
const RESEARCH = "00000000-0000-0000-0000-00000000e1a1";
const CLERK = "00000000-0000-0000-0000-00000000e1a2";
const MARKETER = "00000000-0000-0000-0000-00000000e1a3";

const TABLES = ["industry_playbook_sections", "industry_playbook_section_versions"];
const CITE = [{ source: "NIRC Sec. 109(1)(BB), as amended", url: "https://bir-cdn.bir.gov.ph/x.pdf", valid_as_of: "2026-11-30" }];

describe.skipIf(!url)("Industry Playbooks and the Research Assistant's drafts", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let retail: string;
  let service: string;
  let construction: string;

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
  /** Runs as the user (or anon) and always rolls back; returns the rows or the error and its code. */
  async function attempt(user: string | null, sql: string, params: unknown[] = []) {
    await db.query("begin");
    if (user) {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
    } else await db.query("set local role anon");
    try {
      return { rows: (await db.query(sql, params)).rows, error: null as string | null, code: null as string | null };
    } catch (e) {
      return { rows: [] as Record<string, unknown>[], error: (e as Error).message, code: (e as { code?: string }).code ?? null };
    } finally {
      await db.query("rollback");
    }
  }
  const count = async (user: string | null, rel: string) => {
    const r = await attempt(user, `select count(*)::int as n from public.${rel}`);
    if (r.error) return -1;
    return r.rows[0].n as number;
  };
  const section = async (industry: string, key: string) =>
    (await db.query(`select *, review_due::text as review_due_text from public.industry_playbook_sections where industry_id = $1 and section = $2`, [industry, key])).rows[0];
  const save = (user: string, industry: string, key: string, body: string, expected: number, approve = false, citations: unknown[] = []) =>
    as(user, `select public.save_playbook_section($1, $2, $3, $4::jsonb, $5, $6) as v`, [industry, key, body, JSON.stringify(citations), expected, approve]).then((r) => r.rows[0].v as number);
  const today = async () => (await db.query(`select (now() at time zone 'Asia/Manila')::date::text as d`)).rows[0].d as string;
  const aiDraft = (user: string, industry: string, key: string, body: string, citations: unknown[] = CITE) =>
    attempt(user, `select public.ai_save_playbook_section_draft($1, $2, $3, $4::jsonb) as v`, [industry, key, body, JSON.stringify(citations)]);
  const cardArgs = (key: string) => [key, "RMO No. 99-2026", "A test order", "2026-08-24", "in force", "https://bir-cdn.bir.gov.ph/BIR/pdf/x.pdf", "official text — https://bir-cdn.bir.gov.ph/BIR/pdf/x.pdf", "One line", "# RMO No. 99-2026 — Test\n\nBody."];
  const cardSql = `select public.ai_save_audit_rule_draft($1, $2, $3, $4, $5, $6, $7, $8, $9) as key`;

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, REVIEWER, CONTACT, STRANGER, RESEARCH, CLERK, MARKETER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    const client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9981', 'Molo Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Molo Hardware')`, [client, CONTACT]);
    const ids = Object.fromEntries((await db.query(`select name, id from public.industries`)).rows.map((r) => [r.name, r.id]));
    retail = ids.Retail;
    service = ids.Service;
    construction = ids["Construction services"];
    await db.query(`insert into public.client_industries (client_id, industry_id) values ($1, $2)`, [client, retail]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, client_data, enabled) values
         ($1, $4, 'research_assistant', 'Research Assistant', 'managing_partner', 'cowork', 'none', false, true),
         ($2, $4, 'pre_review_assistant', 'Pre-Review Assistant', 'compliance', 'cowork', 'full', true, true),
         ($3, $4, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', 'none', false, true)`,
      [RESEARCH, CLERK, MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [CLERK, client]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the seeded playbooks", () => {
    it("has Retail, Service and Construction services, six sections each, all draft with one version and no citations", async () => {
      const rows = (await db.query(`select i.name, s.* from public.industry_playbook_sections s join public.industries i on i.id = s.industry_id order by i.sort_order, s.section`)).rows;
      expect(rows).toHaveLength(18);
      for (const ind of ["Retail", "Service", "Construction services"]) {
        expect(rows.filter((r) => r.name === ind).map((r) => r.section).sort()).toEqual(["audit_findings", "best_practice", "coa_template", "documents_to_ask", "how_it_runs", "tax_points"]);
      }
      for (const r of rows) {
        expect(r).toMatchObject({ status: "draft", version: 1, citations: [], approved_at: null, approved_version: null, review_due: null, prepared_by_user: null, prepared_by_ai: null });
        expect(r.body_md.length).toBeGreaterThan(30);
        // Firm reference: no client is ever named.
        expect(r.body_md).not.toMatch(/Molo|TC-\d|\d{3}-\d{3}-\d{3}/);
      }
      expect((await db.query(`select count(*)::int as n from public.industry_playbook_section_versions`)).rows[0].n).toBe(18);
    });

    it("words every tax point 'to verify and cite', as the plan does, and cites nothing yet", async () => {
      for (const ind of [retail, service, construction]) {
        const tax = await section(ind, "tax_points");
        expect(tax.body_md).toContain("**to verify and cite**");
        expect(tax.citations).toEqual([]);
      }
      expect((await section(retail, "tax_points")).body_md).toContain("₱3M VAT threshold.");
      expect((await section(service, "tax_points")).body_md).toContain("VAT basis for services under current rules (EOPT).");
      expect((await section(construction, "tax_points")).body_md).toContain("Final VAT and income tax withholding on government projects.");
      expect((await section(construction, "best_practice")).body_md).toContain("PCAB licence on file.");
    });
  });

  describe("approval: the Owner only", () => {
    it("refuses everyone else, and a version the Owner has not read", async () => {
      for (const who of [PREPARER, REVIEWER, RESEARCH, CONTACT, STRANGER]) {
        const r = await attempt(who, `select public.approve_playbook_section($1, 'how_it_runs', 1)`, [retail]);
        expect(r.code, who).toBe("42501");
      }
      expect((await attempt(null, `select public.approve_playbook_section($1, 'how_it_runs', 1)`, [retail])).error).toMatch(/permission denied/);
      expect((await attempt(OWNER, `select public.approve_playbook_section($1, 'how_it_runs', 2)`, [retail])).code).toBe("40001");
      expect((await section(retail, "how_it_runs")).status).toBe("draft");
    });

    it("approves the version read, for a year, and marks it in the history and the audit log", async () => {
      await as(OWNER, `select public.approve_playbook_section($1, 'how_it_runs', 1)`, [retail]);
      const s = await section(retail, "how_it_runs");
      const due = (await db.query(`select ($1::date + interval '1 year')::date::text as d`, [await today()])).rows[0].d;
      expect(s).toMatchObject({ status: "approved", approved_by: OWNER, approved_version: 1, approved_body_md: s.body_md, approved_citations: [], review_due_text: due });
      const v = (await db.query(`select approved_by from public.industry_playbook_section_versions where section_id = $1 and version = 1`, [s.id])).rows[0];
      expect(v.approved_by).toBe(OWNER);
      expect((await db.query(`select count(*)::int as n from public.audit_log where table_name = 'industry_playbook_sections' and row_pk = $1 and action = 'UPDATE'`, [s.id])).rows[0].n).toBeGreaterThan(0);
      expect((await attempt(OWNER, `select public.approve_playbook_section($1, 'how_it_runs', 1)`, [retail])).error).toMatch(/already approved/);
    });
  });

  describe("editing: the Owner or a Reviewer, as a new version", () => {
    it("refuses staff who are not Reviewers, AI employees and portal contacts", async () => {
      for (const who of [PREPARER, RESEARCH, CLERK, CONTACT, STRANGER]) {
        const r = await attempt(who, `select public.save_playbook_section($1, 'best_practice', 'x x x x x', '[]'::jsonb, 1, false)`, [retail]);
        expect(r.code, who).toBe("42501");
      }
    });

    it("saves a Reviewer's edit as the next version, a draft, with who and when; a stale save is refused", async () => {
      const v = await save(REVIEWER, retail, "best_practice", "- Count inventory monthly.", 1, false, CITE);
      expect(v).toBe(2);
      const s = await section(retail, "best_practice");
      expect(s).toMatchObject({ status: "draft", version: 2, prepared_by_user: REVIEWER, prepared_by_name: "Reviewer", prepared_by_ai: null, citations: CITE });
      const versions = (await db.query(`select version, prepared_by_user from public.industry_playbook_section_versions where section_id = $1 order by version`, [s.id])).rows;
      expect(versions).toEqual([{ version: 1, prepared_by_user: null }, { version: 2, prepared_by_user: REVIEWER }]);
      await expect(save(OWNER, retail, "best_practice", "- Stale.", 1)).rejects.toThrow(/Someone saved this section/);
      // Saving the same text again keeps the version.
      expect(await save(REVIEWER, retail, "best_practice", "- Count inventory monthly.", 2, false, CITE)).toBe(2);
    });

    it("lets only the Owner save and approve at once; checks citations", async () => {
      await expect(save(REVIEWER, retail, "best_practice", "- Reviewer tries.", 2, true)).rejects.toThrow(/Only the Owner approves/);
      await expect(save(OWNER, retail, "best_practice", "- x", 2, false, [{ source: "RR 3-2024", url: "", valid_as_of: "30 Nov 2026" }])).rejects.toThrow(/valid-as-of date/);
      await expect(save(OWNER, retail, "best_practice", "- x", 2, false, [{ source: "", url: "", valid_as_of: "2026-11-30" }])).rejects.toThrow(/names its source/);
      await expect(save(OWNER, retail, "best_practice", "- x", 2, false, [{ source: "RR", url: "javascript:alert(1)", valid_as_of: "2026-11-30" }])).rejects.toThrow(/http/);
      await expect(save(OWNER, retail, "best_practice", "   ", 2)).rejects.toThrow(/Write the section/);
      expect(await save(OWNER, retail, "best_practice", "- Count inventory monthly; cut-off at month-end.", 2, true, CITE)).toBe(3);
      expect(await section(retail, "best_practice")).toMatchObject({ status: "approved", version: 3, approved_version: 3, approved_by: OWNER });
    });

    it("keeps the approved text while a newer draft waits; the Owner's return goes back to it, with the note", async () => {
      await save(REVIEWER, retail, "best_practice", "- A weaker draft.", 3);
      let s = await section(retail, "best_practice");
      expect(s).toMatchObject({ status: "draft", version: 4, approved_version: 3, approved_body_md: "- Count inventory monthly; cut-off at month-end." });
      expect((await attempt(REVIEWER, `select public.return_playbook_section($1, 'best_practice', 'no')`, [retail])).code).toBe("42501");
      expect((await attempt(OWNER, `select public.return_playbook_section($1, 'best_practice', '  ')`, [retail])).error).toMatch(/Say what to change/);
      await as(OWNER, `select public.return_playbook_section($1, 'best_practice', 'Keep the cut-off point.')`, [retail]);
      s = await section(retail, "best_practice");
      expect(s).toMatchObject({ status: "approved", version: 3, body_md: "- Count inventory monthly; cut-off at month-end.", return_note: "Keep the cut-off point.", returned_version: 4, returned_by: OWNER, prepared_by_user: OWNER });
      // The returned draft stays in the history; the next save is version 5.
      expect((await db.query(`select max(version)::int as v from public.industry_playbook_section_versions where section_id = $1`, [s.id])).rows[0].v).toBe(4);
      expect(await save(REVIEWER, retail, "best_practice", "- Count inventory monthly; keep the cut-off.", 3)).toBe(5);
      expect((await section(retail, "best_practice")).return_note).toBeNull();
      expect((await attempt(OWNER, `select public.return_playbook_section($1, 'how_it_runs', 'x')`, [retail])).error).toMatch(/Only a draft/);
    });

    it("a draft never approved stays a draft when returned", async () => {
      await as(OWNER, `select public.return_playbook_section($1, 'coa_template', 'Add a line for e-wallet fees.')`, [service]);
      expect(await section(service, "coa_template")).toMatchObject({ status: "draft", version: 1, return_note: "Add a line for e-wallet fees." });
    });
  });

  describe("the Research Assistant's playbook drafts", () => {
    it("are refused to people and to every other AI employee", async () => {
      for (const who of [OWNER, REVIEWER, PREPARER, CONTACT, STRANGER, CLERK, MARKETER]) {
        expect((await aiDraft(who, "Retail", "audit_findings", "- POS sales against declared sales, monthly.")).code, who).toBe("42501");
      }
      expect((await attempt(null, `select public.ai_save_playbook_section_draft('Retail', 'audit_findings', 'x', '[]'::jsonb)`)).error).toMatch(/permission denied/);
    });

    it("are refused while it is switched off", async () => {
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [RESEARCH]);
      expect((await aiDraft(RESEARCH, "Retail", "audit_findings", "- x x x x")).code).toBe("42501");
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [RESEARCH]);
    });

    it("saves a draft as the next version, by industry name, marked as its own; an approved text stays in force", async () => {
      const r = await as(RESEARCH, `select public.ai_save_playbook_section_draft('retail', 'how_it_runs', $1, '[]'::jsonb) as v`, ["- Buys and sells goods; inventory is the main asset.\n- Sells online too."]);
      expect(r.rows[0].v).toBe(2);
      const s = await section(retail, "how_it_runs");
      expect(s).toMatchObject({ status: "draft", version: 2, prepared_by_ai: RESEARCH, prepared_by_name: "Research Assistant", prepared_by_user: null, approved_version: 1 });
      await as(RESEARCH, `select public.ai_save_playbook_section_draft($1, 'tax_points', '- ₱3M VAT threshold (to verify).', $2::jsonb)`, [service, JSON.stringify(CITE)]);
      expect(await section(service, "tax_points")).toMatchObject({ status: "draft", version: 2, citations: CITE });
    });

    it("needs citations for tax points, a known industry and a known section", async () => {
      expect((await aiDraft(RESEARCH, "Retail", "tax_points", "- ₱3M VAT threshold.", [])).error).toMatch(/Tax points need their sources/);
      expect((await aiDraft(RESEARCH, "Bakery", "how_it_runs", "- Bakes.")).code).toBe("P0002");
      expect((await aiDraft(RESEARCH, "Retail", "pricing", "- x")).error).toMatch(/Unknown playbook section/);
    });
  });

  describe("the Research Assistant's audit rule card drafts", () => {
    it("are refused to people and to every other AI employee", async () => {
      for (const who of [OWNER, REVIEWER, PREPARER, CONTACT, STRANGER, CLERK, MARKETER]) {
        expect((await attempt(who, cardSql, cardArgs("rmo-99-2026"))).code, who).toBe("42501");
      }
      expect((await db.query(`select count(*)::int as n from public.audit_rules where key = 'rmo-99-2026'`)).rows[0].n).toBe(0);
    });

    it("inserts a new card as a draft prepared by the Research Assistant, and may update it while it is a draft", async () => {
      const r = await as(RESEARCH, cardSql, cardArgs("RMO-99-2026"));
      expect(r.rows[0].key).toBe("rmo-99-2026");
      const card = (await db.query(`select * from public.audit_rules where key = 'rmo-99-2026'`)).rows[0];
      expect(card).toMatchObject({ approval: "draft", approved_at: null, date_label: "24 Aug 2026", status_label: "In force", verification: "official", prepared_by_ai: RESEARCH, prepared_by_name: "Research Assistant" });
      const args = cardArgs("rmo-99-2026");
      args[4] = "amended by RMO No. 100-2026";
      args[6] = "secondary — firm alerts";
      await as(RESEARCH, cardSql, args);
      expect((await db.query(`select status, verification from public.audit_rules where key = 'rmo-99-2026'`)).rows[0]).toEqual({ status: "amended by RMO No. 100-2026", verification: "secondary" });
    });

    it("never touches an approved or on-hold card", async () => {
      for (const key of ["rmo-22-2026", "nirc-203-222-prescription"]) {
        const before = (await db.query(`select body_md, approval, prepared_by_ai from public.audit_rules where key = $1`, [key])).rows[0];
        const r = await attempt(RESEARCH, cardSql, cardArgs(key));
        expect(r.code, key).toBe("42501");
        expect(r.error).toMatch(/only the Owner changes it/);
        expect((await db.query(`select body_md, approval, prepared_by_ai from public.audit_rules where key = $1`, [key])).rows[0]).toEqual(before);
      }
      // Once the Owner approves its draft, the card is closed to it too.
      await as(OWNER, `select public.set_audit_rule_approval('rmo-99-2026', 'approved', null)`);
      expect((await attempt(RESEARCH, cardSql, cardArgs("rmo-99-2026"))).code).toBe("42501");
    });

    it("checks the card", async () => {
      const bad = cardArgs("x");
      expect((await attempt(RESEARCH, cardSql, bad)).error).toMatch(/lower-case letters/);
      const noSource = cardArgs("rmo-98-2026");
      noSource[5] = " ";
      expect((await attempt(RESEARCH, cardSql, noSource)).error).toMatch(/official source/);
      const badDate = cardArgs("rmo-98-2026");
      badDate[3] = "2026-02-30";
      expect((await attempt(RESEARCH, cardSql, badDate)).error).toMatch(/Not a date/);
    });
  });

  describe("who reads", () => {
    it("all staff read the playbooks and their history; portal contacts, strangers and anon read nothing", async () => {
      for (const who of [OWNER, PREPARER, REVIEWER]) {
        expect(await count(who, "industry_playbook_sections"), who).toBe(18);
        expect(await count(who, "industry_playbook_section_versions"), who).toBeGreaterThan(18);
      }
      for (const who of [CONTACT, STRANGER]) for (const t of TABLES) expect(await count(who, t), `${who} ${t}`).toBe(0);
      for (const t of TABLES) expect(await count(null, t), `anon ${t}`).toBeLessThanOrEqual(0);
    });

    it("switched-on AI employees read them, Marketing included (firm reference); switched off, nothing", async () => {
      for (const who of [RESEARCH, CLERK, MARKETER]) expect(await count(who, "industry_playbook_sections"), who).toBe(18);
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [MARKETER]);
      for (const t of TABLES) expect(await count(MARKETER, t), t).toBe(0);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [MARKETER]);
    });

    it("nobody writes the tables directly, not even the Owner", async () => {
      for (const who of [OWNER, REVIEWER, RESEARCH]) {
        for (const t of TABLES) {
          const up = await attempt(who, `update public.${t} set body_md = 'x' returning 1`);
          expect(up.rows, `${who} ${t}`).toHaveLength(0);
          const del = await attempt(who, `with d as (delete from public.${t} returning 1) select count(*)::int as n from d`);
          expect(del.rows[0]?.n ?? 0, `${who} ${t}`).toBe(0);
        }
        const ins = await attempt(who, `insert into public.industry_playbook_sections (industry_id, section, body_md) values ($1, 'how_it_runs', 'x')`, [retail]);
        expect(ins.error).toMatch(/row-level security|duplicate key/);
        const card = await attempt(who, `update public.audit_rules set body_md = 'x' returning 1`);
        expect(card.rows).toHaveLength(0);
      }
    });
  });

  describe("the Research Assistant has no client data", () => {
    it("is set up without client data, and the database keeps it so", async () => {
      expect(STANDARD_WORKFORCE.find((e) => e.key === "research_assistant")).toMatchObject({ clientData: false, booksLevel: "none", allClients: false, department: "managing_partner", runsOn: "cowork" });
      expect((await db.query(`select client_data, books_level, all_clients from public.ai_employees where user_id = $1`, [RESEARCH])).rows[0]).toEqual({ client_data: false, books_level: "none", all_clients: false });
      await expect(db.query(`update public.ai_employees set all_clients = true where user_id = $1`, [RESEARCH])).rejects.toThrow(/check constraint/);
    });

    it("sees no client row", async () => {
      for (const t of ["clients", "client_industries", "client_internal_profiles", "client_briefs", "filing_instances", "documents", "journal_entries"]) {
        expect(await count(RESEARCH, t), t).toBe(0);
      }
      expect(await count(CLERK, "clients")).toBe(1);
    });
  });

  describe("the connector tools", () => {
    const conn: Connector = { connect: async () => Object.assign(db, { release() {} }) };
    const run = <T>(ai: string, readOnly: boolean, fn: (ctx: Parameters<typeof industryPlaybooks.run>[0]) => Promise<T>) =>
      asAi(conn, ai, readOnly, (q) => fn({ db: q, caller: { userId: ai } as AiCaller, today: "2026-11-30", noteClient() {} }));

    it("industry_playbooks lists the industries and reads one, approved text and drafts apart, for Marketing too", async () => {
      const list = (await run(MARKETER, true, (ctx) => industryPlaybooks.run(ctx, {}))) as { industries: { industry: string; sections: { section: string; status: string }[] }[] };
      expect(list.industries.map((i) => i.industry)).toEqual(["Retail", "Service", "Construction services"]);
      expect(list.industries[0].sections.find((s) => s.section === "how_it_runs")!.status).toBe("approved, newer draft waiting");
      expect(list.industries[2].sections.every((s) => s.status === "draft")).toBe(true);

      const one = (await run(CLERK, true, (ctx) => industryPlaybooks.run(ctx, { industry: "retail" }))) as {
        industry: string;
        sections: { section: string; status: string; approved: { version: number; body_md: string } | null; draft: { version: number; caution: string } | null }[];
      };
      expect(one.industry).toBe("Retail");
      expect(one.sections).toHaveLength(6);
      const runs = one.sections.find((s) => s.section === "how_it_runs")!;
      expect(runs.approved).toMatchObject({ version: 1 });
      expect(runs.draft).toMatchObject({ version: 2, caution: expect.stringMatching(/DRAFT/) });
      await expect(run(CLERK, true, (ctx) => industryPlaybooks.run(ctx, { industry: "Bakery" }))).rejects.toThrow(/No industry "Bakery"/);
    });

    it("save_playbook_draft and save_audit_rule_draft save drafts for the Research Assistant, and refuse what the database refuses", async () => {
      const saved = (await run(RESEARCH, false, (ctx) =>
        savePlaybookDraft.run(ctx, { industry: "Construction services", section: "documents_to_ask", body_md: "- Contracts and progress billings per project.", citations: [] }),
      )) as { version: number };
      expect(saved.version).toBe(2);
      expect((await section(construction, "documents_to_ask")).prepared_by_ai).toBe(RESEARCH);
      await expect(
        run(RESEARCH, false, (ctx) => savePlaybookDraft.run(ctx, { industry: "Retail", section: "tax_points", body_md: "- ₱3M VAT threshold, uncited.", citations: [] })),
      ).rejects.toBeInstanceOf(ToolRefusal);
      await expect(
        run(MARKETER, false, (ctx) => savePlaybookDraft.run(ctx, { industry: "Retail", section: "how_it_runs", body_md: "- Marketing tries to write.", citations: [] })),
      ).rejects.toBeInstanceOf(ToolRefusal);

      const [key, issuance, title, date_issued, status, official_source, verified_against, summary, body_md] = cardArgs("rmc-77-2026");
      const card = (await run(RESEARCH, false, (ctx) => saveAuditRuleDraft.run(ctx, { key, issuance, title, date_issued, status, official_source, verified_against, summary, body_md }))) as { key: string };
      expect(card.key).toBe("rmc-77-2026");
      await expect(
        run(RESEARCH, false, (ctx) => saveAuditRuleDraft.run(ctx, { key: "rmo-22-2026", issuance, title, date_issued, status, official_source, verified_against, summary, body_md })),
      ).rejects.toThrow(/only the Owner changes it/);
    });
  });
});
