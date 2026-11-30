/**
 * The Meeting Secretary's tools (Second Memory step 5; src/lib/meetings/ai-tools.ts,
 * migration 20270117000001_meetings.sql; docs/SECOND-MEMORY.md §3, §7, §8, §13.2), end to
 * end through the connector handler:
 *
 *   - its tools are listed only once granted;
 *   - save_meeting_minutes saves the §7 minutes as a draft on one of its clients, and
 *     redrafts its own draft; staff accept it and the action items become tasks/requests;
 *   - court-appointed work (scope rule) is saved as text only, flagged for the Owner;
 *   - an unassigned or unknown client is refused, and nothing is created;
 *   - Marketing and other AI employees cannot use the draft tools, even when granted;
 *   - draft_client_brief saves a brief draft that the assigned staff accept;
 *   - client_meetings shows its clients' accepted meetings and its own drafts only, and
 *     another AI employee only the accepted ones;
 *   - propose_coa_rule from a meeting is refused at books None, and works at Full.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashKey, newKey } from "../../src/lib/ai/credentials";
import { templatePayload } from "../../src/lib/ledger/coa";
import { asAi, handleMcp } from "../../src/lib/mcp/handler";
import type { Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "ai_meeting_secretary_test";

const OWNER = "00000000-0000-0000-0000-00000000e201";
const PREPARER = "00000000-0000-0000-0000-00000000e202";
const OTHER_STAFF = "00000000-0000-0000-0000-00000000e203";
const SECRETARY = "00000000-0000-0000-0000-00000000e2a1";
const REVIEWER_AI = "00000000-0000-0000-0000-00000000e2a2";
const MARKETER = "00000000-0000-0000-0000-00000000e2a3";

type Reply = { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] }; error?: { message: string } };

describe.skipIf(!url)("AI Meeting Secretary: minutes and brief drafts, the scope rule, meetings read", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let conn: Connector;
  let jaro: string;
  let molo: string;
  let yesterday: string;
  const keys = { meeting_secretary: newKey(), pre_review_assistant: newKey(), marketing_team: newKey() };
  let id = 0;
  const now = new Date();

  const callAs = async (ai: keyof typeof keys, name: string, args: Record<string, unknown> = {}) =>
    (await handleMcp(conn, { aiKey: ai, authorization: `Bearer ${keys[ai]}`, body: { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, now })).json as Reply;
  const call = (name: string, args: Record<string, unknown> = {}) => callAs("meeting_secretary", name, args);
  const data = async (name: string, args: Record<string, unknown> = {}, ai: keyof typeof keys = "meeting_secretary") => {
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
  const meetingCount = async () => (await db.query(`select count(*)::int as n from public.meetings`)).rows[0].n as number;

  const minutesArgs = (over: Record<string, unknown> = {}) => ({
    client: "TC-9981",
    held_on: yesterday,
    title: "Kickoff with Mr. Tan",
    attendees: "Owner; Mr. Tan (client); Ana (preparer)",
    source_text: "TwinMind summary: Kickoff. Mr. Tan wants monthly books. GrabFood remittances go to Sales – Online. He will send the 2025 AFS by next week. Ana will set up the books.",
    minutes: {
      purpose: "Kickoff of the bookkeeping engagement.",
      client_asked: "Monthly books and the quarterly returns.",
      decisions: "GrabFood remittances are recorded gross under Sales – Online.",
      action_items: [
        { who: "Mr. Tan", what: "Send the 2025 audited financial statements", becomes: "request" },
        { who: "Ana", what: "Set up the books from January", becomes: "task" },
        { who: "Owner", what: "Think about the retainer", becomes: "none" },
      ],
      new_information: "Sells through GrabFood and Foodpanda.",
      documents_noted: "2025 AFS to follow.",
    },
    recording_consent: "yes",
    ...over,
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
    conn = { connect: async () => ({ query: (sql: string, params?: unknown[]) => db.query(sql, params), release: () => undefined }) } as unknown as Connector;
    yesterday = (await db.query(`select ((now() at time zone 'Asia/Manila')::date - 1)::text as d`)).rows[0].d;

    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER_STAFF, SECRETARY, REVIEWER_AI, MARKETER]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Ana Preparer', 'staff'), ($3, $4, 'Other', 'staff')`, [OWNER, PREPARER, OTHER_STAFF, brand]);
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9981', 'Jaro Grill', 'corporation') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9982', 'Molo Foods', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [jaro, PREPARER]);
    await as(PREPARER, () => db.query(`select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [jaro, JSON.stringify(templatePayload("stock_corporation"))]));

    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, client_data, enabled) values
         ($1, $4, 'meeting_secretary', 'Meeting Secretary', 'client_services', 'cowork', 'none', true, true),
         ($2, $4, 'pre_review_assistant', 'Pre-Review Assistant', 'compliance', 'cowork', 'full', true, true),
         ($3, $4, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', 'none', false, true)`,
      [SECRETARY, REVIEWER_AI, MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $3), ($2, $3)`, [SECRETARY, REVIEWER_AI, jaro]);
    for (const [user, key] of [[SECRETARY, keys.meeting_secretary], [REVIEWER_AI, keys.pre_review_assistant], [MARKETER, keys.marketing_team]]) {
      await db.query(`insert into public.ai_credentials (ai_user_id, token_hash, token_hint, created_at, expires_at) values ($1, $2, right($3, 4), now() - interval '1 day', now() + interval '30 days')`, [user, hashKey(key), key]);
    }
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("lists its tools only once the Owner grants them", async () => {
    expect((await call("save_meeting_minutes", minutesArgs())).error?.message).toMatch(/Unknown tool/);
    await db.query(
      `insert into public.ai_tool_grants (ai_user_id, tool) select $1, unnest(array['list_my_clients', 'get_client', 'client_brief', 'save_meeting_minutes', 'client_meetings', 'draft_client_brief', 'propose_coa_rule'])`,
      [SECRETARY],
    );
    const r = await handleMcp(conn, { aiKey: "meeting_secretary", authorization: `Bearer ${keys.meeting_secretary}`, body: { jsonrpc: "2.0", id: ++id, method: "tools/list" }, now });
    const tools = (r.json as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } }).result.tools;
    expect(tools.map((t) => t.name).sort()).toEqual(["client_brief", "client_meetings", "draft_client_brief", "get_client", "list_my_clients", "propose_coa_rule", "save_meeting_minutes"]);
    expect(tools.find((t) => t.name === "save_meeting_minutes")?.annotations.readOnlyHint).toBe(false);
    expect(tools.find((t) => t.name === "client_meetings")?.annotations.readOnlyHint).toBe(true);
    // Its clients: Jaro only.
    expect(((await data("list_my_clients")).clients as { code: string }[]).map((c) => c.code)).toEqual(["TC-9981"]);
  });

  let draftId: string;
  it("saves the minutes as a draft on its client, and redrafts its own draft", async () => {
    const r = await data("save_meeting_minutes", minutesArgs());
    expect(r).toMatchObject({ saved: true, status: "draft", court_flag: false, court_flag_reason: null, minutes_saved: true, action_items: 3, client: { code: "TC-9981", name: "Jaro Grill" } });
    draftId = r.meeting_id as string;
    expect(r.where).toContain(`/app/clients/${jaro}/meetings/${draftId}`);
    const m = (await db.query(`select * from public.meetings where id = $1`, [draftId])).rows[0];
    expect(m).toMatchObject({ client_id: jaro, held_on: expect.any(Date), source: "twinmind_summary", status: "draft", prepared_by_ai: SECRETARY, prepared_by_user: null, recording_consent: "yes", purpose: "Kickoff of the bookkeeping engagement." });
    expect(m.action_items.map((i: { becomes: string }) => i.becomes)).toEqual(["request", "task", "none"]);

    const again = await data("save_meeting_minutes", minutesArgs({ meeting_id: draftId, title: "Kickoff with Mr. Tan (Jaro Grill)" }));
    expect(again.meeting_id).toBe(draftId);
    expect(await meetingCount()).toBe(1);
    expect((await db.query(`select title from public.meetings where id = $1`, [draftId])).rows[0].title).toBe("Kickoff with Mr. Tan (Jaro Grill)");
  });

  it("staff accept the draft: the action items become a client request and a staff task", async () => {
    const a = await as(PREPARER, () => db.query(`select status, action_items from public.accept_meeting($1)`, [draftId]));
    expect(a.rows[0].status).toBe("accepted");
    const items = a.rows[0].action_items as { becomes: string; created_id?: string }[];
    expect(items.filter((i) => i.created_id).map((i) => i.becomes).sort()).toEqual(["request", "task"]);
    // Redrafting an accepted meeting is refused.
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ meeting_id: draftId })))).toMatch(/already accepted/);
  });

  let flaggedId: string;
  it("keeps only the text of court-appointed work, flagged for the Owner, with no minutes", async () => {
    const r = await data("save_meeting_minutes", minutesArgs({
      title: "Call about the receiver",
      source_text: "Mr. Tan says the court approved the rehabilitation plan and the receiver wants the books every month.",
    }));
    expect(r).toMatchObject({ saved: true, status: "draft", court_flag: true, minutes_saved: false, action_items: 0 });
    expect(r.court_flag_reason).toMatch(/court.*receiver.*rehabilitation/);
    expect(r.next).toMatch(/Flagged to the Owner/);
    flaggedId = r.meeting_id as string;
    const m = (await db.query(`select purpose, client_asked, decisions, action_items, new_information, documents_noted, court_flag from public.meetings where id = $1`, [flaggedId])).rows[0];
    expect(m).toEqual({ purpose: "", client_asked: "", decisions: "", action_items: [], new_information: "", documents_noted: "", court_flag: true });
    // It cannot be accepted until the Owner clears it.
    await expect(as(PREPARER, () => db.query(`select public.accept_meeting($1)`, [flaggedId]))).rejects.toThrow();
  });

  it("refuses an unassigned or unknown client, a future date and an upload, creating nothing", async () => {
    const before = await meetingCount();
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ client: "TC-9982" })))).toMatch(/No client "TC-9982"/);
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ client: molo })))).toMatch(/No client/);
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ client: "TC-0000" })))).toMatch(/No client "TC-0000"/);
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ held_on: "2999-01-01" })))).toMatch(/in the future/);
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ source: "upload" })))).toMatch(/Invalid input/);
    expect(await refused(await call("save_meeting_minutes", minutesArgs({ minutes: { summary: "x" } })))).toMatch(/Invalid input/);
    // Even straight to the database, another client is refused.
    await expect(asAi(conn, SECRETARY, false, (q) => q.query(`select public.ai_save_meeting_draft($1, $2::date, 't', '', 'twinmind_summary', 'x', '{}'::jsonb)`, [molo, yesterday]))).rejects.toThrow(/Not one of your clients/);
    expect(await meetingCount()).toBe(before);
  });

  it("refuses the draft tools to Marketing and to other AI employees, even when granted", async () => {
    await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) select u, t from unnest($1::uuid[]) u, unnest(array['save_meeting_minutes', 'draft_client_brief', 'client_meetings']) t`, [[REVIEWER_AI, MARKETER]]);
    const before = await meetingCount();
    for (const ai of ["pre_review_assistant", "marketing_team"] as const) {
      expect((await callAs(ai, "save_meeting_minutes", minutesArgs())).error?.message, ai).toMatch(/Unknown tool/);
      expect((await callAs(ai, "draft_client_brief", { client: "TC-9981", sections: { wants: "x" } })).error?.message, ai).toMatch(/Unknown tool/);
    }
    expect((await callAs("marketing_team", "client_meetings", { client: "TC-9981" })).error?.message).toMatch(/Unknown tool/);
    // The database refuses Marketing too (no client data).
    await expect(asAi(conn, MARKETER, false, (q) => q.query(`select public.ai_save_meeting_draft($1, $2::date, 't', '', 'twinmind_summary', 'x', '{}'::jsonb)`, [jaro, yesterday]))).rejects.toThrow(/Only a switched-on AI employee/);
    await expect(asAi(conn, MARKETER, false, (q) => q.query(`select public.ai_save_client_brief_draft($1, '{"wants": "x"}'::jsonb)`, [jaro]))).rejects.toThrow(/Only a switched-on AI employee/);
    expect(await meetingCount()).toBe(before);
    expect((await db.query(`select count(*)::int as n from public.ai_activity where ai_user_id = any ($1) and outcome = 'refused'`, [[REVIEWER_AI, MARKETER]])).rows[0].n).toBeGreaterThanOrEqual(5);
  });

  it("drafts a Client Brief update that the assigned staff accept", async () => {
    const r = await data("draft_client_brief", {
      client: "TC-9981",
      sections: { business: "Grill restaurant in Jaro; sells through GrabFood and Foodpanda.", decisions: `${yesterday}: GrabFood remittances recorded gross under Sales – Online.` },
      note: `From the kickoff minutes of ${yesterday}`,
    });
    expect(r).toMatchObject({ saved: true, status: "awaiting_acceptance", sections: ["business", "decisions"] });
    expect(await refused(await call("draft_client_brief", { client: "TC-9982", sections: { wants: "x" } }))).toMatch(/No client/);
    expect(await refused(await call("draft_client_brief", { client: "TC-9981", sections: {} }))).toMatch(/Invalid input/);

    // Someone not assigned cannot accept it; the assigned preparer can.
    await expect(as(OTHER_STAFF, () => db.query(`select public.accept_client_brief_draft($1)`, [jaro]))).rejects.toThrow();
    const v = (await as(PREPARER, () => db.query(`select public.accept_client_brief_draft($1) as v`, [jaro]))).rows[0].v;
    expect(v).toBeGreaterThanOrEqual(1);
    const b = (await db.query(`select business, decisions, draft_status from public.client_briefs where client_id = $1`, [jaro])).rows[0];
    expect(b).toMatchObject({ business: expect.stringMatching(/^Grill restaurant/), decisions: expect.stringMatching(/GrabFood/), draft_status: "none" });
    expect((await db.query(`select drafted_by from public.client_brief_versions where client_id = $1 and version = $2`, [jaro, v])).rows[0].drafted_by).toBe(SECRETARY);
    // The brief it reads back is the accepted one.
    const brief = (await data("client_brief", { client: "TC-9981" })).brief as { business: string };
    expect(brief.business).toMatch(/^Grill restaurant/);
  });

  it("client_meetings: its clients' accepted meetings and its own drafts; another AI employee only the accepted ones", async () => {
    // A staff draft on the same client: no AI employee reads it.
    const staffDraft = (await as(PREPARER, () => db.query(`select id from public.add_meeting_minutes($1, $2::date, 'Staff call', '', 'staff_minutes', 'Called about receipts.', null, '{}'::jsonb, 'not_recorded')`, [jaro, yesterday]))).rows[0].id;
    const mine = (await data("client_meetings", { client: "TC-9981" })).meetings as { id: string; status: string; flagged_for_owner: string | null; source_text?: string }[];
    expect(mine.map((m) => m.id).sort()).toEqual([draftId, flaggedId].sort());
    expect(mine.find((m) => m.id === draftId)!.status).toBe("accepted");
    expect(mine.find((m) => m.id === flaggedId)).toMatchObject({ status: "your draft, waiting for staff", flagged_for_owner: expect.stringMatching(/receiver/) });
    expect(mine.every((m) => m.source_text === undefined)).toBe(true);

    const one = (await data("client_meetings", { client: "TC-9981", meeting_id: draftId })).meetings as { source_text: string; action_items: { becomes: string; created?: boolean }[] }[];
    expect(one[0].source_text).toMatch(/^TwinMind summary/);
    expect(one[0].action_items.filter((a) => a.created).length).toBe(2);
    expect(await refused(await call("client_meetings", { client: "TC-9981", meeting_id: staffDraft }))).toMatch(/No meeting/);
    expect(await refused(await call("client_meetings", { client: "TC-9982" }))).toMatch(/No client/);

    const theirs = (await data("client_meetings", { client: "TC-9981" }, "pre_review_assistant")).meetings as { id: string }[];
    expect(theirs.map((m) => m.id)).toEqual([draftId]);
  });

  it("proposes a chart-of-accounts rule from a meeting only at Full books access", async () => {
    const args = { client: "TC-9981", match_kind: "party_contains", match_value: "GrabFood", account_code: "4010", reason: "Agreed at the kickoff: GrabFood remittances recorded gross.", source: "meeting", meeting_id: draftId };
    expect(await refused(await call("propose_coa_rule", args))).toMatch(/Full books access/);
    await db.query(`update public.ai_employees set books_level = 'full' where user_id = $1`, [SECRETARY]);
    const code = (await db.query(`select code from public.ledger_accounts where client_id = $1 and active and code like '4%' order by code limit 1`, [jaro])).rows[0].code;
    expect(await refused(await call("propose_coa_rule", { ...args, account_code: code, meeting_id: undefined }))).toMatch(/names the meeting/);
    expect(await refused(await call("propose_coa_rule", { ...args, account_code: code, meeting_id: "6f1c0a52-1b4e-4c8e-9a3e-2d5b7c9e0f11" }))).toMatch(/No meeting/);
    const r = await data("propose_coa_rule", { ...args, account_code: code });
    expect(r).toMatchObject({ saved: true, status: "proposed" });
    expect((await db.query(`select source, meeting_id, proposed_by_ai, status from public.coa_mapping_rules where id = $1`, [r.rule_id])).rows[0]).toEqual({ source: "meeting", meeting_id: draftId, proposed_by_ai: SECRETARY, status: "proposed" });
    await db.query(`update public.ai_employees set books_level = 'none' where user_id = $1`, [SECRETARY]);
  });

  it("still cannot accept, reject, clear a flag or change a meeting or brief directly", async () => {
    for (const sql of [`select public.accept_meeting($1)`, `select public.reject_meeting($1, 'x')`, `select public.clear_meeting_court_flag($1, 'x')`]) {
      await expect(asAi(conn, SECRETARY, false, (q) => q.query(sql, [flaggedId])), sql).rejects.toThrow();
    }
    await expect(asAi(conn, SECRETARY, false, (q) => q.query(`select public.accept_client_brief_draft($1)`, [jaro]))).rejects.toThrow();
    const changed = await asAi(conn, SECRETARY, false, async (q) => [
      (await q.query(`update public.meetings set status = 'accepted' where id = $1 returning id`, [flaggedId])).rows.length,
      (await q.query(`update public.client_briefs set wants = 'x' returning client_id`)).rows.length,
    ]);
    expect(changed).toEqual([0, 0]);
    await expect(asAi(conn, SECRETARY, false, (q) => q.query(`insert into public.meetings (client_id, held_on, title, source, prepared_by_ai) values ($1, $2::date, 't', 'staff_minutes', $3)`, [jaro, yesterday, SECRETARY]))).rejects.toThrow(/permission denied|row-level security/);
  });
});
