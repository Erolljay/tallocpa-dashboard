/**
 * Prospect Briefs and call scripts (Second Memory steps 5a and 5b; Q98; migration
 * 20270118000001_call_scripts_prospect_briefs.sql; src/lib/scripts/):
 *
 *   - booking a discovery call queues the lead's Prospect Brief; a test lead, a call
 *     recorded as held, or a lead that already has a brief is not queued; cancelling the
 *     only booking takes it off; saving the brief clears it;
 *   - the Research Assistant reads no row of leads, discovery calls, lead notes or
 *     proposals (migration 20270118000002): only leads' business fields, through
 *     public.ai_research_leads_needed and public.ai_research_lead, never the contact's
 *     name, email, mobile or booking link; those refuse everyone else and return nothing
 *     for a lead outside its scope (test, converted, lost); it reads no client, books,
 *     returns, documents, meetings or kick-off agendas;
 *   - its tools: prospect_briefs_needed, read_lead (business fields only), save_prospect_brief
 *     (sources required) and save_discovery_script (questions read from the script);
 *   - the draft functions refuse the wrong AI employee, people and a switched-off one; the
 *     Onboarding Officer's kick-off agenda refuses a client not assigned to it;
 *   - an AI employee never replaces a script a person changed or marked ready, nor a
 *     reviewed brief;
 *   - who reads what: Owner, the lead's reviewer, other staff, the client's staff, the
 *     portal contact, a stranger, anon, Marketing, the Research Assistant, the Onboarding
 *     Officer and the Meeting Secretary;
 *   - a kick-off agenda links to the meeting it pre-filled, of the same client only.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashKey, newKey } from "../../src/lib/ai/credentials";
import { handleMcp } from "../../src/lib/mcp/handler";
import type { Connector } from "../../src/lib/mcp/types";
import { DISCOVERY_TEMPLATE_MD, KICKOFF_TEMPLATE_MD } from "../../src/lib/scripts/template-text";
import { scriptQuestions } from "../../src/lib/scripts/templates";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "call_scripts_test";

const OWNER = "00000000-0000-0000-0000-00000000f301";
const REVIEWER = "00000000-0000-0000-0000-00000000f302";
const PREPARER = "00000000-0000-0000-0000-00000000f303";
const OTHER_STAFF = "00000000-0000-0000-0000-00000000f304";
const CLIENT_USER = "00000000-0000-0000-0000-00000000f305";
const STRANGER = "00000000-0000-0000-0000-00000000f306";
const RESEARCH = "00000000-0000-0000-0000-00000000f3a1";
const ONBOARD = "00000000-0000-0000-0000-00000000f3a2";
const SECRETARY = "00000000-0000-0000-0000-00000000f3a3";
const MARKETER = "00000000-0000-0000-0000-00000000f3a4";

/** What the Research Assistant may read rows of on purpose: its own briefs and discovery scripts, its own records, and firm reference. Leads only through its two functions. */
const RESEARCH_READS = new Set([
  "prospect_briefs", "call_scripts",
  "ai_employees", "ai_assignments", "ai_tool_grants", "ai_drafts",
  "deadline_rules", "industries", "benchmark_sets", "benchmark_lines", "industry_benchmark_lines", "audit_rules", "audit_risk_thresholds", "industry_playbook_sections", "industry_playbook_section_versions",
]);

type Reply = { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] }; error?: { message: string } };

const fill = (md: string, pairs: [string, string][]) => pairs.reduce((s, [a, b]) => s.split(a).join(b), md);

describe.skipIf(!url)("Prospect Briefs and call scripts: the queue, the Research Assistant's lead reading, drafts and who reads them", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let conn: Connector;
  let brand: string;
  let jaro: string;
  let molo: string;
  let leadA: string;
  let leadB: string;
  let leadTest: string;
  let leadConverted: string;
  let leadLost: string;
  let retail: string;
  let relations: string[] = [];
  const keys = { research_assistant: newKey(), onboarding_officer: newKey(), meeting_secretary: newKey(), marketing_team: newKey() };
  let id = 0;
  const now = new Date();

  const callAs = async (ai: keyof typeof keys, name: string, args: Record<string, unknown> = {}) =>
    (await handleMcp(conn, { aiKey: ai, authorization: `Bearer ${keys[ai]}`, body: { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, now })).json as Reply;
  const data = async (ai: keyof typeof keys, name: string, args: Record<string, unknown> = {}) => {
    const r = await callAs(ai, name, args);
    expect(r.result?.isError, JSON.stringify(r)).toBeUndefined();
    return r.result!.structuredContent as Record<string, unknown>;
  };
  const refused = async (r: Reply) => {
    expect(r.result?.isError, JSON.stringify(r)).toBe(true);
    return r.result!.content[0].text;
  };
  async function as<T>(user: string, fn: () => Promise<T>) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query("set local role authenticated");
    try {
      const r = await fn();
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
  const count = async (user: string, rel: string, where = "true") => {
    const r = await attempt(user, `select count(*)::int as n from public.${rel} where ${where}`);
    return r.error ? 0 : (r.rows[0].n as number);
  };
  const queued = async (lead: string) => (await db.query(`select prospect_brief_needed_at from public.leads where id = $1`, [lead])).rows[0].prospect_brief_needed_at as Date | null;
  const book = (lead: string, daysAhead = 2) =>
    db.query(
      `insert into public.discovery_calls (lead_id, scheduled_at, scheduled_until, host_user_id, booked_via)
       values ($1, now() + make_interval(days => $2), now() + make_interval(days => $2, hours => 1), $3, 'booking_page') returning id`,
      [lead, daysAhead, REVIEWER],
    );
  const setAi = (user: string, enabled: boolean) => db.query(`update public.ai_employees set enabled = $2 where user_id = $1`, [user, enabled]);
  const newLead = async (name: string, over: { test?: boolean; reviewer?: string | null } = {}) =>
    (await db.query(
      `insert into public.leads (brand_id, business_name, contact_name, email, mobile, taxpayer_type, services, message, test, reviewer_id)
       values ($1, $2, 'Maria Santos', 'maria@example.com', '09171234567', 'individual', '{bookkeeping,tax_compliance}', 'We sell milk tea in Jaro and need monthly books.', $3, $4) returning id`,
      [brand, name, over.test ?? false, over.reviewer === undefined ? REVIEWER : over.reviewer],
    )).rows[0].id as string;

  const sources = [
    { fact: "Milk tea shop on E. Lopez St., Jaro, open since 2021", url: "https://www.facebook.com/example-milktea", seen_on: "2026-11-28" },
    { fact: "DTI business name registered 2021", url: "https://bnrs.dti.gov.ph/search", seen_on: "2026-11-28" },
  ];
  const discoveryBody = fill(DISCOVERY_TEMPLATE_MD, [
    ["[industry]", "Retail"], ["[morning/afternoon]", "afternoon"], ["[contact name]", "Ms. Santos"], ["[your name]", "Ana"],
    ["[locations found]", "one shop in Jaro"], ["[assumption]", "non-VAT, individual"],
  ]);
  const kickoffBody = fill(KICKOFF_TEMPLATE_MD, [["[month/year]", "January 2027"], ["[industry]", "Retail"]]);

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
    conn = { connect: async () => ({ query: (sql: string, params?: unknown[]) => db.query(sql, params), release: () => undefined }) } as unknown as Connector;

    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, REVIEWER, PREPARER, OTHER_STAFF, CLIENT_USER, STRANGER, RESEARCH, ONBOARD, SECRETARY, MARKETER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $5, 'Owner', 'owner'), ($2, $5, 'Rey Reviewer', 'reviewer'), ($3, $5, 'Ana Preparer', 'staff'), ($4, $5, 'Other', 'staff')`,
      [OWNER, REVIEWER, PREPARER, OTHER_STAFF, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9991', 'Jaro Milk Tea', 'individual') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9992', 'Molo Foods', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [jaro, PREPARER]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Jaro owner')`, [CLIENT_USER, jaro]);
    // A client record of each kind the Research Assistant must never read.
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '0619E', 'monthly', '2020-01-01')`, [jaro]);

    leadA = await newLead("Jaro Milk Tea House");
    leadB = await newLead("Molo Bakery", { reviewer: null });
    leadTest = await newLead("Staff test lead", { test: true });
    leadConverted = await newLead("Converted Co.");
    await db.query(`update public.leads set client_id = $2 where id = $1`, [leadConverted, molo]);
    leadLost = await newLead("Lost Lumber");
    // The booking link's token: a secret the Research Assistant must never see.
    await db.query(`update public.leads set booking_token = $2 where id = $1`, [leadA, "ab".repeat(32)]);
    retail = (await db.query(`select id from public.industries where name = 'Retail'`)).rows[0].id;

    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, client_data, enabled) values
         ($1, $5, 'research_assistant', 'Research Assistant', 'managing_partner', 'cowork', 'none', false, true),
         ($2, $5, 'onboarding_officer', 'Onboarding Officer', 'client_services', 'cowork', 'full', true, true),
         ($3, $5, 'meeting_secretary', 'Meeting Secretary', 'client_services', 'cowork', 'none', true, true),
         ($4, $5, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', 'none', false, true)`,
      [RESEARCH, ONBOARD, SECRETARY, MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $3), ($2, $3)`, [ONBOARD, SECRETARY, jaro]);
    for (const [user, key] of [[RESEARCH, keys.research_assistant], [ONBOARD, keys.onboarding_officer], [SECRETARY, keys.meeting_secretary], [MARKETER, keys.marketing_team]]) {
      await db.query(`insert into public.ai_credentials (ai_user_id, token_hash, token_hint, created_at, expires_at) values ($1, $2, right($3, 4), now() - interval '1 day', now() + interval '30 days')`, [user, hashKey(key), key]);
    }
    await db.query(
      `insert into public.ai_tool_grants (ai_user_id, tool) select $1, unnest(array['prospect_briefs_needed', 'read_lead', 'save_prospect_brief', 'save_discovery_script', 'call_script_template', 'industry_playbooks', 'save_kickoff_agenda', 'call_scripts'])`,
      [RESEARCH],
    );
    await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) select $1, unnest(array['save_kickoff_agenda', 'call_scripts', 'call_script_template', 'save_discovery_script'])`, [ONBOARD]);
    await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) select $1, unnest(array['call_scripts'])`, [SECRETARY]);
    await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) select $1, unnest(array['call_script_template', 'save_prospect_brief', 'read_lead'])`, [MARKETER]);
    relations = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' order by table_name`)).rows.map((r) => r.table_name);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the Prospect Brief queue", () => {
    it("booking a discovery call queues the lead's brief", async () => {
      expect(await queued(leadA)).toBeNull();
      await book(leadA);
      expect(await queued(leadA)).toBeInstanceOf(Date);
    });

    it("does not queue a test lead, a lead that became a client, or a call recorded as held", async () => {
      await book(leadTest);
      expect(await queued(leadTest)).toBeNull();
      await book(leadConverted);
      expect(await queued(leadConverted)).toBeNull();
      await db.query(`insert into public.discovery_calls (lead_id, held_at, notes, recorded_by) values ($1, now() - interval '1 hour', 'Called; wants books.', $2)`, [leadB, OWNER]);
      expect(await queued(leadB)).toBeNull();
    });

    it("cancelling the only booking before the brief takes the lead off the queue", async () => {
      const call = (await book(leadB)).rows[0].id;
      expect(await queued(leadB)).toBeInstanceOf(Date);
      await db.query(`update public.discovery_calls set cancelled_at = now(), cancel_reason = 'Rescheduling' where id = $1`, [call]);
      expect(await queued(leadB)).toBeNull();
      await book(leadB, 5);
      expect(await queued(leadB)).toBeInstanceOf(Date);
    });
  });

  describe("the Research Assistant reads leads' business fields only, never client records", () => {
    const CONTACT_KEYS = ["email", "mobile", "booking_token", "contact_name"];
    const CONTACT_VALUES = /maria@example\.com|09171234567|Maria Santos|(ab){32}/;
    const leadFn = (user: string, lead: string) => attempt(user, `select public.ai_research_lead($1) as lead`, [lead]);
    const queueFn = (user: string) => attempt(user, `select * from public.ai_research_leads_needed(50)`);

    it("reads no row of leads, discovery calls, lead notes or proposals directly", async () => {
      expect(await count(OWNER, "leads")).toBeGreaterThan(0);
      expect(await count(OWNER, "discovery_calls")).toBeGreaterThan(0);
      expect(await count(OWNER, "lead_notes")).toBeGreaterThan(0);
      for (const t of ["leads", "discovery_calls", "lead_notes", "proposals"]) {
        const r = await attempt(RESEARCH, `select count(*)::int as n from public.${t}`);
        expect(r.error, t).toBeNull();
        expect(r.rows[0].n, t).toBe(0);
      }
    });

    it("its lead function gives business fields only, and nothing for a lead outside its scope", async () => {
      const r = await leadFn(RESEARCH, leadA);
      expect(r.error).toBeNull();
      const l = r.rows[0].lead as Record<string, unknown>;
      expect(l).toMatchObject({
        id: leadA, business_name: "Jaro Milk Tea House", taxpayer_type: "individual", services: ["bookkeeping", "tax_compliance"],
        inquiry: "We sell milk tea in Jaro and need monthly books.", stage: "lead", prospect_brief_needed: true, prospect_brief: null, discovery_script: null,
      });
      expect((l.discovery_calls as { status: string }[]).map((c) => c.status)).toEqual(["booked"]);
      for (const k of CONTACT_KEYS) expect(l, k).not.toHaveProperty(k);
      for (const c of l.discovery_calls as Record<string, unknown>[]) for (const k of ["notes", "meet_url", "calendar_event_id"]) expect(c, k).not.toHaveProperty(k);
      expect(JSON.stringify(l)).not.toMatch(CONTACT_VALUES);
      // A held call shows its time and status, not its notes.
      const b = (await leadFn(RESEARCH, leadB)).rows[0].lead as { discovery_calls: Record<string, unknown>[] };
      expect(b.discovery_calls.map((c) => c.status).sort()).toEqual(["booked", "cancelled", "held"]);
      expect(JSON.stringify(b)).not.toMatch(/Called; wants books|Rescheduling/);
      expect(JSON.stringify(b)).not.toMatch(CONTACT_VALUES);
      // A test lead, a lead that became a client, a lost lead, a lead that does not exist: nothing.
      await book(leadLost);
      await db.query(`update public.leads set stage = 'lost', lost_reason = 'Chose another firm' where id = $1`, [leadLost]);
      for (const lead of [leadTest, leadConverted, leadLost, "00000000-0000-0000-0000-0000000000ff"]) {
        const x = await leadFn(RESEARCH, lead);
        expect(x.error, lead).toBeNull();
        expect(x.rows[0].lead, lead).toBeNull();
      }
    });

    it("its queue function lists its open queued leads, business fields only", async () => {
      const r = await queueFn(RESEARCH);
      expect(r.error).toBeNull();
      expect(r.rows.map((x) => x.lead_id).sort()).toEqual([leadA, leadB].sort());
      for (const row of r.rows) for (const k of CONTACT_KEYS) expect(row, k).not.toHaveProperty(k);
      expect(JSON.stringify(r.rows)).not.toMatch(CONTACT_VALUES);
      expect(Object.keys(r.rows[0]).sort()).toEqual(["business_name", "call_at", "inquiry", "lead_id", "queued_at", "services", "stage", "taxpayer_type"]);
    });

    it("both functions refuse people, other AI employees and a switched-off Research Assistant", async () => {
      for (const user of [OWNER, REVIEWER, PREPARER, CLIENT_USER, STRANGER, ONBOARD, SECRETARY, MARKETER]) {
        expect((await leadFn(user, leadA)).error, user).toMatch(/Only the switched-on Research Assistant/);
        expect((await queueFn(user)).error, user).toMatch(/Only the switched-on Research Assistant/);
      }
      await setAi(RESEARCH, false);
      expect((await leadFn(RESEARCH, leadA)).error).toMatch(/Only the switched-on Research Assistant/);
      expect((await queueFn(RESEARCH)).error).toMatch(/Only the switched-on Research Assistant/);
      await setAi(RESEARCH, true);
      // anon cannot call them at all.
      for (const sql of [`select public.ai_research_lead('${leadA}')`, `select * from public.ai_research_leads_needed()`]) {
        await db.query("begin");
        await db.query("set local role anon");
        const e = await db.query(sql).then(() => null).catch((x: Error) => x.message);
        await db.query("rollback");
        expect(e).toMatch(/permission denied/);
      }
    });

    it("reads no client, obligation, book, document, meeting, brief, kick-off agenda or proposal", async () => {
      for (const t of ["clients", "obligations", "filing_instances", "journal_entries", "documents", "meetings", "client_briefs", "client_notes", "proposals"]) {
        expect(await count(RESEARCH, t), t).toBe(0);
      }
      expect(await count(RESEARCH, "call_scripts", "kind = 'kickoff'")).toBe(0);
    });

    it("sees no more than a signed-in stranger anywhere else", async () => {
      const extra: string[] = [];
      for (const t of relations) {
        if (RESEARCH_READS.has(t)) continue;
        const ai = await count(RESEARCH, t);
        const stranger = await count(STRANGER, t);
        if (ai > stranger) extra.push(`${t} (${ai} vs ${stranger})`);
      }
      expect(extra).toEqual([]);
    });

    it("Marketing reads none of it through these policies", async () => {
      for (const t of ["leads", "discovery_calls", "lead_notes", "prospect_briefs", "call_scripts"]) expect(await count(MARKETER, t), t).toBe(0);
    });
  });

  describe("the Research Assistant's tools", () => {
    it("lists the briefs needed and reads a lead without its contact details", async () => {
      const q = await data("research_assistant", "prospect_briefs_needed");
      expect((q.leads as { lead_id: string }[]).map((l) => l.lead_id).sort()).toEqual([leadA, leadB].sort());
      expect(JSON.stringify(q)).not.toMatch(/maria@example\.com|09171234567|Maria Santos|contact_name|email|mobile/);
      const l = await data("research_assistant", "read_lead", { lead_id: leadA });
      expect(l).toMatchObject({ business_name: "Jaro Milk Tea House", prospect_brief_needed: true, prospect_brief: null, discovery_script: null });
      for (const k of ["contact_name", "email", "mobile", "booking_token"]) expect(l, k).not.toHaveProperty(k);
      expect(JSON.stringify(l)).not.toMatch(/maria@example\.com|09171234567|Maria Santos|(ab){32}/);
      for (const lead of [leadConverted, leadTest, leadLost]) expect(await refused(await callAs("research_assistant", "read_lead", { lead_id: lead }))).toMatch(/No lead/);
    });

    it("saves a brief with sources, as assumptions to confirm, and takes the lead off the queue", async () => {
      const noSource = await callAs("research_assistant", "save_prospect_brief", { lead_id: leadA, business_summary: "A milk tea shop in Jaro since 2021.", sources: [{ fact: "x shop", url: "not a link", seen_on: "2026-11-28" }] });
      expect(await refused(noSource)).toMatch(/link/);
      expect(await refused(await callAs("research_assistant", "save_prospect_brief", { lead_id: leadA, business_summary: "A milk tea shop in Jaro since 2021.", likely_industry: "Milk tea", sources }))).toMatch(/No industry/);
      const r = await data("research_assistant", "save_prospect_brief", {
        lead_id: leadA,
        business_summary: "A milk tea shop in Jaro since 2021, one branch, sells walk-in and on delivery apps.",
        likely_industry: "Retail",
        likely_tax_profile: "Assume individual, non-VAT (8% option possible): confirm on the call.",
        services_fit: "Bookkeeping and tax compliance.",
        sources,
      });
      expect(r).toMatchObject({ saved: true, status: "draft" });
      expect(Array.isArray(r.benchmark_lines_for_industry)).toBe(true);
      expect(await queued(leadA)).toBeNull();
      const b = (await db.query(`select * from public.prospect_briefs where lead_id = $1`, [leadA])).rows[0];
      expect(b).toMatchObject({ status: "draft", prepared_by_ai: RESEARCH, likely_industry_id: retail });
      expect(b.sources).toHaveLength(2);
      // A newer draft replaces it.
      await data("research_assistant", "save_prospect_brief", { lead_id: leadA, business_summary: "A milk tea shop in Jaro since 2021 (updated).", likely_industry: "Retail", sources });
      expect((await db.query(`select count(*)::int as n from public.prospect_briefs where lead_id = $1`, [leadA])).rows[0].n).toBe(1);
      // A later booking does not queue a lead that already has a brief.
    });

    it("drafts the discovery script from the template; the app reads its questions", async () => {
      expect(await refused(await callAs("research_assistant", "save_discovery_script", { lead_id: leadA, body_md: "Hello. ".repeat(40) }))).toMatch(/No numbered sections/);
      const r = await data("research_assistant", "save_discovery_script", { lead_id: leadA, body_md: discoveryBody });
      expect(r).toMatchObject({ saved: true, status: "draft", sections: 9, questions: 33 });
      expect(r.still_to_fill).toEqual(["[cutoff day — default 5th]", "[n]", "[COR, latest returns filed, BIR notices if any, permits — from the playbook]"]);
      const s = (await db.query(`select * from public.call_scripts where lead_id = $1`, [leadA])).rows[0];
      expect(s).toMatchObject({ kind: "discovery", status: "draft", prepared_by_ai: RESEARCH, client_id: null, template_version: "v1" });
      expect(s.questions).toEqual(scriptQuestions(discoveryBody));
      const l = await data("research_assistant", "read_lead", { lead_id: leadA });
      expect(l.discovery_script).toMatchObject({ status: "draft", edited_by_a_person: false });
      expect((l.prospect_brief as { status: string; likely_industry: string }).likely_industry).toBe("Retail");
    });

    it("never replaces what a person changed, marked ready or reviewed", async () => {
      const s = (await db.query(`select id from public.call_scripts where lead_id = $1`, [leadA])).rows[0].id;
      await as(REVIEWER, () => db.query(`select public.save_call_script('discovery', $1, null, $2, $3::jsonb, 'v1')`, [leadA, `${discoveryBody}\nEdited by Rey.`, JSON.stringify(scriptQuestions(discoveryBody))]));
      expect(await refused(await callAs("research_assistant", "save_discovery_script", { lead_id: leadA, body_md: discoveryBody }))).toMatch(/A person has this script now/);
      const ready = await as(REVIEWER, () => db.query(`select status from public.mark_call_script_ready($1)`, [s]));
      expect(ready.rows[0].status).toBe("ready");
      const brief = (await db.query(`select id from public.prospect_briefs where lead_id = $1`, [leadA])).rows[0].id;
      // Other staff cannot mark it; the lead's reviewer can.
      await expect(as(OTHER_STAFF, () => db.query(`select public.mark_prospect_brief_reviewed($1)`, [brief]))).rejects.toThrow(/not found/);
      const rv = await as(REVIEWER, () => db.query(`select status, reviewed_by from public.mark_prospect_brief_reviewed($1)`, [brief]));
      expect(rv.rows[0]).toEqual({ status: "reviewed", reviewed_by: REVIEWER });
      expect(await refused(await callAs("research_assistant", "save_prospect_brief", { lead_id: leadA, business_summary: "Another try at the summary.", sources }))).toMatch(/already reviewed/);
      // A brief exists, so another booking does not queue the lead again.
      await db.query(`update public.discovery_calls set held_at = now() - interval '1 minute', notes = 'Held.' where lead_id = $1 and held_at is null and cancelled_at is null`, [leadA]);
      await book(leadA, 9);
      expect(await queued(leadA)).toBeNull();
    });
  });

  describe("the draft functions refuse everyone else", () => {
    const q = JSON.stringify(scriptQuestions(discoveryBody));
    it("refuses people, the wrong AI employee and a switched-off one", async () => {
      const brief = `select public.ai_save_prospect_brief($1, 'A shop.', null, null, '', '', $2::jsonb)`;
      const disc = `select public.ai_save_discovery_script($1, $2, $3::jsonb)`;
      const kick = `select public.ai_save_kickoff_agenda($1, $2, $3::jsonb)`;
      for (const user of [OWNER, REVIEWER, PREPARER, CLIENT_USER, STRANGER, ONBOARD, SECRETARY, MARKETER]) {
        expect((await attempt(user, brief, [leadB, JSON.stringify(sources)])).error, user).toMatch(/Only the switched-on Research Assistant/);
        expect((await attempt(user, disc, [leadB, discoveryBody, q])).error, user).toMatch(/Only the switched-on Research Assistant/);
      }
      for (const user of [OWNER, PREPARER, CLIENT_USER, STRANGER, RESEARCH, SECRETARY, MARKETER]) {
        expect((await attempt(user, kick, [jaro, kickoffBody, q])).error, user).toMatch(/Only the switched-on Onboarding Officer/);
      }
      await setAi(RESEARCH, false);
      expect((await attempt(RESEARCH, brief, [leadB, JSON.stringify(sources)])).error).toMatch(/Only the switched-on Research Assistant/);
      expect((await attempt(RESEARCH, disc, [leadB, discoveryBody, q])).error).toMatch(/Only the switched-on Research Assistant/);
      await setAi(RESEARCH, true);
      await setAi(ONBOARD, false);
      expect((await attempt(ONBOARD, kick, [jaro, kickoffBody, q])).error).toMatch(/Only the switched-on Onboarding Officer/);
      await setAi(ONBOARD, true);
    });

    it("refuses a lead the Research Assistant does not read", async () => {
      for (const lead of [leadTest, leadConverted]) {
        expect((await attempt(RESEARCH, `select public.ai_save_discovery_script($1, $2, $3::jsonb)`, [lead, discoveryBody, q])).error).toMatch(/Lead not found/);
      }
    });

    it("Marketing cannot use the tools even when granted", async () => {
      expect((await callAs("marketing_team", "save_prospect_brief", { lead_id: leadB, business_summary: "A bakery in Molo since 1990.", sources })).error?.message).toMatch(/Unknown tool/);
      expect((await callAs("marketing_team", "read_lead", { lead_id: leadB })).error?.message).toMatch(/Unknown tool/);
      // The templates are firm reference: any AI employee may be given them.
      expect((await data("marketing_team", "call_script_template", { kind: "kickoff" })).version).toBe("v1.1");
    });
  });

  describe("the Onboarding Officer's kick-off agenda", () => {
    it("refuses a client not assigned to it, and saves one for its client", async () => {
      expect(await refused(await callAs("onboarding_officer", "save_kickoff_agenda", { client: "TC-9992", body_md: kickoffBody }))).toMatch(/No client "TC-9992"/);
      expect((await attempt(ONBOARD, `select public.ai_save_kickoff_agenda($1, $2, '[]'::jsonb)`, [molo, kickoffBody])).error).toMatch(/Not one of your clients/);
      // The Research Assistant has no such tool, whatever it is granted.
      expect((await callAs("research_assistant", "save_kickoff_agenda", { client: "TC-9991", body_md: kickoffBody })).error?.message).toMatch(/Unknown tool/);
      expect((await callAs("onboarding_officer", "save_discovery_script", { lead_id: leadB, body_md: discoveryBody })).error?.message).toMatch(/Unknown tool/);
      const r = await data("onboarding_officer", "save_kickoff_agenda", { client: "TC-9991", body_md: kickoffBody });
      expect(r).toMatchObject({ saved: true, status: "draft", sections: 10 });
      const again = await data("onboarding_officer", "save_kickoff_agenda", { client: "TC-9991", body_md: `${kickoffBody}\n` });
      expect(again.script_id).toBe(r.script_id);
    });

    it("the kick-off readers read it with the client; the Research Assistant does not", async () => {
      const s = await data("meeting_secretary", "call_scripts", { client: "TC-9991" });
      expect((s.scripts as { kind: string; questions: unknown[] }[])[0]).toMatchObject({ kind: "kickoff", status: "draft" });
      expect((s.scripts as { questions: unknown[] }[])[0].questions).toHaveLength(10);
      expect(await refused(await callAs("meeting_secretary", "call_scripts", { client: "TC-9992" }))).toMatch(/No client/);
      expect((await callAs("research_assistant", "call_scripts", { client: "TC-9991" })).error?.message).toMatch(/Unknown tool/);
    });
  });

  describe("who reads what", () => {
    it("follows the lead for discovery scripts and briefs, the client for kick-off agendas", async () => {
      const read = async (user: string) => ({
        briefs: await count(user, "prospect_briefs"),
        discovery: await count(user, "call_scripts", "kind = 'discovery'"),
        kickoff: await count(user, "call_scripts", "kind = 'kickoff'"),
      });
      expect(await read(OWNER)).toEqual({ briefs: 1, discovery: 1, kickoff: 1 });
      expect(await read(REVIEWER)).toEqual({ briefs: 1, discovery: 1, kickoff: 0 });
      expect(await read(PREPARER)).toEqual({ briefs: 0, discovery: 0, kickoff: 1 });
      expect(await read(OTHER_STAFF)).toEqual({ briefs: 0, discovery: 0, kickoff: 0 });
      expect(await read(CLIENT_USER)).toEqual({ briefs: 0, discovery: 0, kickoff: 0 });
      expect(await read(STRANGER)).toEqual({ briefs: 0, discovery: 0, kickoff: 0 });
      expect(await read(MARKETER)).toEqual({ briefs: 0, discovery: 0, kickoff: 0 });
      expect(await read(RESEARCH)).toEqual({ briefs: 1, discovery: 1, kickoff: 0 });
      expect(await read(ONBOARD)).toEqual({ briefs: 0, discovery: 0, kickoff: 1 });
      expect(await read(SECRETARY)).toEqual({ briefs: 0, discovery: 0, kickoff: 1 });
      // The Onboarding Officer unassigned reads no agenda.
      await db.query(`delete from public.ai_assignments where ai_user_id = $1`, [SECRETARY]);
      expect((await read(SECRETARY)).kickoff).toBe(0);
      await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [SECRETARY, jaro]);
    });

    it("anon reads nothing", async () => {
      for (const t of ["prospect_briefs", "call_scripts"]) {
        await db.query("begin");
        await db.query("set local role anon");
        const r = await db.query(`select count(*)::int as n from public.${t}`).then((x) => x.rows[0].n as number | string).catch((e: Error) => e.message);
        await db.query("rollback");
        expect(r === 0 || /permission denied/.test(String(r)), t).toBe(true);
      }
    });

    it("nobody writes the tables directly, AI employees included", async () => {
      for (const user of [OWNER, PREPARER, RESEARCH, ONBOARD]) {
        expect((await attempt(user, `update public.call_scripts set status = 'ready', ready_at = now() returning 1`)).rows, user).toHaveLength(0);
        expect((await attempt(user, `update public.prospect_briefs set status = 'reviewed', reviewed_at = now() returning 1`)).rows, user).toHaveLength(0);
        expect((await attempt(user, `insert into public.prospect_briefs (lead_id, business_summary) values ($1, 'x')`, [leadB])).error, user).toMatch(/row-level security/);
      }
    });
  });

  describe("pre-filling the minutes links the meeting", () => {
    it("links the kick-off agenda to the client's meeting, and only that client's", async () => {
      const s = (await db.query(`select id from public.call_scripts where client_id = $1`, [jaro])).rows[0].id;
      const yesterday = (await db.query(`select ((now() at time zone 'Asia/Manila')::date - 1)::text as d`)).rows[0].d;
      const m = await as(PREPARER, () =>
        db.query(`select id from public.add_meeting_minutes($1, $2::date, 'Kick-off meeting', '', 'staff_minutes', '## 1. Welcome\n- Introduce\n  Answer: done', null, null)`, [jaro, yesterday]),
      );
      const linked = await as(PREPARER, () => db.query(`select meeting_id from public.link_call_script_meeting($1, $2)`, [s, m.rows[0].id]));
      expect(linked.rows[0].meeting_id).toBe(m.rows[0].id);
      const other = await as(OWNER, () => db.query(`select id from public.add_meeting_minutes($1, $2::date, 'Molo call', '', 'staff_minutes', 'Notes', null, null)`, [molo, yesterday]));
      await expect(as(OWNER, () => db.query(`select public.link_call_script_meeting($1, $2)`, [s, other.rows[0].id]))).rejects.toThrow(/not this client/);
      await expect(as(OTHER_STAFF, () => db.query(`select public.link_call_script_meeting($1, $2)`, [s, m.rows[0].id]))).rejects.toThrow(/not found/);
      // AI employees cannot link.
      expect((await attempt(ONBOARD, `select public.link_call_script_meeting($1, $2)`, [s, m.rows[0].id])).error).toMatch(/not found/);
    });
  });
});
