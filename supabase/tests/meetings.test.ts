/**
 * Second Memory, step 4 (migration 20270117000001_meetings.sql; docs/SECOND-MEMORY.md §3,
 * §7, §13; Q87, Q89):
 *
 *   - who reads meetings: staff with access to the client; never portal contacts or
 *     strangers; AI employees their clients' accepted meetings and their own drafts,
 *     never a switched-off one or Marketing;
 *   - writes go through the functions only; AI employees write drafts only;
 *   - the scope rule: the database and the app flag the same texts; a flagged meeting
 *     cannot be accepted until the Owner clears it; new terms flag it again;
 *   - accepting creates the tasks and client requests its action items ask for;
 *   - uploaded minutes are internal documents: portal contacts never see them;
 *   - the Client Brief draft: an AI employee proposes, staff accept (a new version that
 *     names the drafter) or reject.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scopeTerms } from "../../src/lib/meetings/scope";
import { FLAGGED, NOT_FLAGGED } from "../../src/lib/meetings/scope-corpus";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "meetings_test";

const OWNER = "00000000-0000-0000-0000-00000000f101";
const PREPARER = "00000000-0000-0000-0000-00000000f102";
const OTHER = "00000000-0000-0000-0000-00000000f103";
const CONTACT = "00000000-0000-0000-0000-00000000f104";
const STRANGER = "00000000-0000-0000-0000-00000000f105";
const SECRETARY = "00000000-0000-0000-0000-00000000f1a1";
const LOOSE_AI = "00000000-0000-0000-0000-00000000f1a2";
const OFF_AI = "00000000-0000-0000-0000-00000000f1a3";
const MARKETER = "00000000-0000-0000-0000-00000000f1a4";

const TODAY_MINUS = (days: number) => {
  const d = new Date(Date.now() + 8 * 3600_000 - days * 86400_000);
  return d.toISOString().slice(0, 10);
};

describe.skipIf(!url)("meetings: add minutes, drafts, accept; the scope rule; brief drafts", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let jaro: string;
  let molo: string;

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
  const ids = async (user: string, sql: string) => (await attempt(user, sql)).rows.map((r) => r.id as string).sort();

  type Minutes = Record<string, unknown>;
  const add = (user: string, client: string, o: { title?: string; source?: string; text?: string; doc?: string | null; minutes?: Minutes | null; consent?: string; heldOn?: string } = {}) =>
    as(
      user,
      `select * from public.add_meeting_minutes($1, $2::date, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [client, o.heldOn ?? TODAY_MINUS(2), o.title ?? "Quarterly review", "Mr. Tan, Joy", o.source ?? "staff_minutes", o.text ?? "Talked about VAT.", o.doc ?? null,
        o.minutes === null ? null : JSON.stringify(o.minutes ?? { purpose: "Review", decisions: "Monthly 2307s" }), o.consent ?? "not_recorded"],
    ).then((r) => r.rows[0] as Record<string, unknown> & { id: string });
  const aiDraft = (ai: string, client: string, text: string, minutes: Minutes = { purpose: "Review", decisions: "Go monthly" }, meeting: string | null = null) =>
    as(ai, `select * from public.ai_save_meeting_draft($1, $2::date, $3, $4, 'twinmind_summary', $5, $6::jsonb, 'yes', $7)`, [client, TODAY_MINUS(1), "Kickoff", "Owner, Mr. Tan", text, JSON.stringify(minutes), meeting])
      .then((r) => r.rows[0] as Record<string, unknown> & { id: string });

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER, CONTACT, STRANGER, SECRETARY, LOOSE_AI, OFF_AI, MARKETER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, PREPARER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9972', 'Molo Builders', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [jaro, PREPARER]);
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [molo, OTHER]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Hardware')`, [jaro, CONTACT]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values
         ($1, $4, 'document_clerk', 'Meeting Secretary (test)', 'compliance', 'both', 'none', true),
         ($2, $4, 'pre_review_assistant', 'Loose AI', 'compliance', 'both', 'none', true),
         ($3, $4, 'collections_clerk', 'Off AI', 'compliance', 'both', 'none', false)`,
      [SECRETARY, LOOSE_AI, OFF_AI, brand],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled, all_clients) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true, false)`,
      [MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2), ($3, $2)`, [SECRETARY, jaro, OFF_AI]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the scope rule", () => {
    it("the database flags exactly what the app flags", async () => {
      for (const [text, terms] of FLAGGED) {
        const r = await db.query(`select private.meeting_scope_terms($1) as t`, [text]);
        expect(r.rows[0].t, text).toEqual(terms);
        expect(scopeTerms(text), text).toEqual(terms);
      }
      for (const text of NOT_FLAGGED) {
        const r = await db.query(`select private.meeting_scope_terms($1) as t`, [text]);
        expect(r.rows[0].t, text).toEqual([]);
      }
    });

    it("flags a meeting from any of its fields, and a flagged one cannot be accepted until the Owner clears it", async () => {
      const m = await add(PREPARER, jaro, { text: "Monthly VAT.", minutes: { purpose: "Review", decisions: "Ask the receiver for the payroll file" } });
      expect(m.court_flag).toBe(true);
      expect(m.court_flag_reason).toBe("Mentions: receiver");
      expect((await attempt(PREPARER, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/court-appointed work/);
      expect((await attempt(PREPARER, `select public.clear_meeting_court_flag($1, 'x')`, [m.id])).error).toMatch(/Only the Owner/);
      expect((await attempt(SECRETARY, `select public.clear_meeting_court_flag($1, 'x')`, [m.id])).error).toMatch(/Meeting not found/);
      const cleared = (await as(OWNER, `select * from public.clear_meeting_court_flag($1, 'A receiver of goods, not a court case')`, [m.id])).rows[0];
      expect(cleared.cleared_by).toBe(OWNER);
      // An edit that keeps the same terms keeps the clearance; new terms need the Owner again.
      const same = (await as(PREPARER, `select * from public.update_meeting_draft($1, $2::date, 'Quarterly review', 'Mr. Tan', 'Monthly VAT, again.', $3::jsonb, 'no')`,
        [m.id, TODAY_MINUS(2), JSON.stringify({ purpose: "Review", decisions: "Ask the receiver for the payroll file" })])).rows[0];
      expect(same.cleared_at).not.toBeNull();
      const more = (await as(PREPARER, `select * from public.update_meeting_draft($1, $2::date, 'Quarterly review', 'Mr. Tan', 'The stay order covers them.', $3::jsonb, 'no')`,
        [m.id, TODAY_MINUS(2), JSON.stringify({ purpose: "Review", decisions: "Ask the receiver for the payroll file" })])).rows[0];
      expect(more.court_flag_reason).toBe("Mentions: receiver, stay order");
      expect(more.cleared_at).toBeNull();
      await as(OWNER, `select public.clear_meeting_court_flag($1, null)`, [m.id]);
      const accepted = (await as(PREPARER, `select * from public.accept_meeting($1)`, [m.id])).rows[0];
      expect(accepted.status).toBe("accepted");
    });

    it("rejecting an uncleared flagged meeting keeps none of its text", async () => {
      const m = await add(OWNER, jaro, { title: "Creditors' committee", text: "Rehabilitation plan figures for the creditors' committee." });
      expect(m.court_flag).toBe(true);
      const r = (await as(OWNER, `select * from public.reject_meeting($1, 'Court-appointed work: handled outside the app')`, [m.id])).rows[0];
      expect(r).toMatchObject({ status: "rejected", source_text: "", purpose: "", decisions: "", attendees: "", court_flag: false });
      expect(r.title).toMatch(/^Removed/);
    });

    it("a client that does not exist gets nothing", async () => {
      const ghost = "00000000-0000-0000-0000-0000000000ff";
      expect((await attempt(OWNER, `select public.add_meeting_minutes($1, current_date - 1, 't', '', 'staff_minutes', 'x', null, null, 'no')`, [ghost])).error).toMatch(/Client not found/);
      expect((await attempt(SECRETARY, `select public.ai_save_meeting_draft($1, current_date - 1, 't', '', 'twinmind_summary', 'x', '{}'::jsonb)`, [ghost])).error).toMatch(/Not one of your clients/);
    });
  });

  describe("staff write paths", () => {
    it("staff with access add; others, contacts and AI employees cannot; nobody writes the table", async () => {
      expect((await add(PREPARER, jaro)).status).toBe("draft");
      expect((await attempt(OTHER, `select public.add_meeting_minutes($1, current_date - 1, 't', '', 'staff_minutes', 'x', null, null, 'no')`, [jaro])).error).toMatch(/Client not found/);
      expect((await attempt(CONTACT, `select public.add_meeting_minutes($1, current_date - 1, 't', '', 'staff_minutes', 'x', null, null, 'no')`, [jaro])).error).toMatch(/Client not found/);
      expect((await attempt(SECRETARY, `select public.add_meeting_minutes($1, current_date - 1, 't', '', 'staff_minutes', 'x', null, null, 'no')`, [jaro])).error).toMatch(/Client not found/);
      for (const u of [OWNER, PREPARER, SECRETARY, CONTACT]) {
        expect((await attempt(u, `insert into public.meetings (client_id, held_on, title, source, prepared_by_user) values ($1, current_date, 't', 'staff_minutes', $2)`, [jaro, u])).error, u).toMatch(/row-level security/);
        expect((await attempt(u, `update public.meetings set title = 'x' returning 1`)).rows, u).toHaveLength(0);
        expect((await attempt(u, `delete from public.meetings returning 1`)).rows, u).toHaveLength(0);
      }
    });

    it("checks the date, the title, the consent and the action items", async () => {
      const call = (held: string, title: string, consent: string, minutes: Minutes) =>
        attempt(PREPARER, `select public.add_meeting_minutes($1, $2::date, $3, '', 'staff_minutes', 'x', null, $4::jsonb, $5)`, [jaro, held, title, JSON.stringify(minutes), consent]);
      expect((await call("2999-01-01", "t", "no", {})).error).toMatch(/future/);
      expect((await call(TODAY_MINUS(1), " ", "no", {})).error).toMatch(/title/);
      expect((await call(TODAY_MINUS(1), "t", "maybe", {})).error).toMatch(/consent/);
      expect((await call(TODAY_MINUS(1), "t", "no", { action_items: [{ what: "" }] })).error).toMatch(/Say what/);
      expect((await call(TODAY_MINUS(1), "t", "no", { action_items: [{ what: "x", becomes: "invoice" }] })).error).toMatch(/becomes a task/);
      expect((await call(TODAY_MINUS(1), "t", "no", { action_items: [{ what: "x", due_on: "soon" }] })).error).toMatch(/cannot read/);
      expect((await call(TODAY_MINUS(1), "t", "no", { action_items: [{ what: "x", who_user_id: STRANGER }] })).error).toMatch(/staff list/);
      expect((await call(TODAY_MINUS(1), "t", "no", { rumours: "x" })).error).toMatch(/Unknown minutes field/);
      const ok = (await call(TODAY_MINUS(1), "t", "yes", { action_items: [{ what: " Call ", created_id: OWNER, becomes: "task" }] }));
      expect(ok.error).toBeNull();
    });

    it("accepting creates the tasks and requests and stores their ids; only the Owner or assigned staff decide", async () => {
      const m = await add(PREPARER, jaro, {
        minutes: {
          purpose: "Year-end planning",
          action_items: [
            { who: "Preparer", who_user_id: PREPARER, what: "Collect the 2307s", due_on: TODAY_MINUS(-7), becomes: "task" },
            { who: "Client", what: "Send the December bank statement", due_on: TODAY_MINUS(-10), becomes: "request" },
            { who: "Owner", what: "Think about the fee", becomes: "none" },
            { who: "Anyone", what: "Call the client back", becomes: "task" },
          ],
        },
      });
      expect((await attempt(OTHER, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/Meeting not found/);
      expect((await attempt(CONTACT, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/Meeting not found/);
      expect((await attempt(SECRETARY, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/Meeting not found/);
      const a = (await as(OWNER, `select * from public.accept_meeting($1)`, [m.id])).rows[0];
      expect(a.status).toBe("accepted");
      expect(a.accepted_by).toBe(OWNER);
      const items = a.action_items as Record<string, string>[];
      expect(items[2].created_id).toBeUndefined();
      const task = (await db.query(`select * from public.staff_tasks where id = $1`, [items[0].created_id])).rows[0];
      expect(task).toMatchObject({ title: "Collect the 2307s", assigned_to: PREPARER, client_id: jaro });
      expect(task.notes).toMatch(/From the meeting on .*Quarterly review/);
      const unassigned = (await db.query(`select assigned_to from public.staff_tasks where id = $1`, [items[3].created_id])).rows[0];
      expect(unassigned.assigned_to).toBe(OWNER);
      const req = (await db.query(`select * from public.client_requests where id = $1`, [items[1].created_id])).rows[0];
      expect(req).toMatchObject({ subject: "Send the December bank statement", client_id: jaro, direction: "to_client", created_by: OWNER });
      expect((await attempt(OWNER, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/already accepted/);
      expect((await attempt(OWNER, `select public.update_meeting_draft($1, current_date, 't', '', null, '{}'::jsonb, 'no')`, [m.id])).error).toMatch(/only a draft changes/);
    });

    it("a task for someone not on the client is refused, and nothing is created", async () => {
      const m = await add(PREPARER, jaro, { minutes: { purpose: "x", action_items: [{ what: "Request", becomes: "request" }, { what: "Task", who_user_id: OTHER, becomes: "task" }] } });
      expect((await attempt(PREPARER, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/does not work on this client/);
      expect((await db.query(`select count(*)::int as n from public.client_requests where subject = 'Request'`)).rows[0].n).toBe(0);
    });

    it("rejecting needs a reason; nothing is created", async () => {
      const m = await add(PREPARER, jaro, { minutes: { purpose: "x", action_items: [{ what: "Never made", becomes: "task" }] } });
      expect((await attempt(PREPARER, `select public.reject_meeting($1, ' ')`, [m.id])).error).toMatch(/why/);
      const r = (await as(PREPARER, `select * from public.reject_meeting($1, 'Duplicate')`, [m.id])).rows[0];
      expect(r).toMatchObject({ status: "rejected", rejected_reason: "Duplicate", purpose: "x" });
      expect((await db.query(`select count(*)::int as n from public.staff_tasks where title = 'Never made'`)).rows[0].n).toBe(0);
    });
  });

  describe("uploaded minutes", () => {
    it("are an internal document: staff read it, the portal contact never does; OCR fills the text", async () => {
      const doc = (await as(PREPARER, `select * from public.register_meeting_document($1, 'minutes scan.pdf', 'application/pdf', 1000)`, [jaro])).rows[0];
      expect(doc).toMatchObject({ doc_type: "meeting_minutes", source: "staff" });
      expect(doc.storage_path).toBe(`${jaro}/meetings/${doc.id}/minutes_scan.pdf`);
      await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [doc.storage_path]);
      expect(await ids(PREPARER, `select id from public.documents where doc_type = 'meeting_minutes'`)).toEqual([doc.id]);
      expect(await ids(CONTACT, `select id from public.documents where doc_type = 'meeting_minutes'`)).toEqual([]);
      expect(await ids(SECRETARY, `select id from public.documents where doc_type = 'meeting_minutes'`)).toEqual([]);
      expect((await attempt(PREPARER, `select name from storage.objects where name like '%/meetings/%'`)).rows).toHaveLength(1);
      expect((await attempt(CONTACT, `select name from storage.objects where name like '%/meetings/%'`)).rows).toHaveLength(0);
      expect((await attempt(CONTACT, `insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${jaro}/meetings/x/y.pdf`])).error).toMatch(/row-level security/);
      // The ordinary upload path never takes the internal type.
      expect((await attempt(CONTACT, `select public.register_document($1, 'meeting_minutes', date_trunc('month', current_date)::date, 'a.pdf', 'application/pdf', 10)`, [jaro])).error).toMatch(/Meetings tab/);
      expect((await attempt(CONTACT, `select public.register_meeting_document($1, 'a.pdf', 'application/pdf', 10)`, [jaro])).error).toMatch(/Client not found/);

      const m = await add(PREPARER, jaro, { source: "upload", text: "", doc: doc.id, minutes: null });
      expect(m.source_read_status).toBe("reading");
      expect((await attempt(PREPARER, `select public.accept_meeting($1)`, [m.id])).error).toMatch(/still being read/);
      expect((await attempt(PREPARER, `select public.meeting_source_read($1, 'x', null)`, [m.id])).error).toMatch(/permission denied/);
      await db.query("begin");
      await db.query("set local role service_role");
      const read = (await db.query(`select * from public.meeting_source_read($1, 'Minutes: the liquidator called.', null)`, [m.id])).rows[0];
      await db.query("commit");
      expect(read).toMatchObject({ source_read_status: "read", source_text: "Minutes: the liquidator called.", court_flag: true });
      expect((await attempt(PREPARER, `select public.add_meeting_minutes($1, current_date - 1, 't', '', 'upload', '', $2, null, 'no')`, [jaro, doc.id])).error).toMatch(/already on a meeting/);
      expect((await attempt(PREPARER, `select public.add_meeting_minutes($1, current_date - 1, 't', '', 'upload', '', $2, null, 'no')`, [molo, doc.id])).error).toMatch(/Client not found/);
    });
  });

  describe("the AI draft path", () => {
    it("an assigned AI employee saves a draft; it never accepts, rejects, clears or creates", async () => {
      const d = await aiDraft(SECRETARY, jaro, "TwinMind: we talked about the VAT and the 2307s.", { purpose: "Kickoff", action_items: [{ what: "Collect 2307s", becomes: "task" }] });
      expect(d).toMatchObject({ status: "draft", prepared_by_ai: SECRETARY, prepared_by_user: null, purpose: "Kickoff", recording_consent: "yes", court_flag: false });
      expect((await attempt(SECRETARY, `select public.accept_meeting($1)`, [d.id])).error).toMatch(/Meeting not found/);
      expect((await attempt(SECRETARY, `select public.reject_meeting($1, 'x')`, [d.id])).error).toMatch(/Meeting not found/);
      expect((await attempt(SECRETARY, `select public.update_meeting_draft($1, current_date, 't', '', null, '{}'::jsonb, 'no')`, [d.id])).error).toMatch(/Meeting not found/);
      expect((await attempt(SECRETARY, `select public.create_staff_task('x', $1)`, [PREPARER])).error).toMatch(/Only staff/);
      // Redrafting its own draft; not another's.
      const again = await aiDraft(SECRETARY, jaro, "TwinMind: VAT, 2307s and payroll.", { purpose: "Kickoff, again" }, d.id);
      expect(again).toMatchObject({ id: d.id, purpose: "Kickoff, again" });
      const staffMade = await add(PREPARER, jaro);
      expect((await attempt(SECRETARY, `select public.ai_save_meeting_draft($1, current_date - 1, 't', '', 'twinmind_summary', 'x', '{}'::jsonb, 'no', $2)`, [jaro, staffMade.id])).error).toMatch(/Meeting not found/);
      // Staff accept it.
      const a = (await as(PREPARER, `select * from public.accept_meeting($1)`, [d.id])).rows[0];
      expect(a.status).toBe("accepted");
    });

    it("refuses an unassigned client, a switched-off or Marketing AI employee and people", async () => {
      const call = (u: string, client: string) => attempt(u, `select public.ai_save_meeting_draft($1, current_date - 1, 't', '', 'twinmind_summary', 'x', '{}'::jsonb)`, [client]);
      expect((await call(SECRETARY, molo)).error).toMatch(/Not one of your clients/);
      expect((await call(LOOSE_AI, jaro)).error).toMatch(/Not one of your clients/);
      expect((await call(OFF_AI, jaro)).error).toMatch(/Only a switched-on AI employee/);
      expect((await call(MARKETER, jaro)).error).toMatch(/Only a switched-on AI employee/);
      for (const u of [OWNER, PREPARER, CONTACT, STRANGER]) expect((await call(u, jaro)).error, u).toMatch(/Only a switched-on AI employee/);
      expect((await attempt(SECRETARY, `select public.ai_save_meeting_draft($1, current_date - 1, 't', '', 'upload', 'x', '{}'::jsonb)`, [jaro])).error).toMatch(/pasted summary/);
    });

    it("flags court-appointed work to the Owner instead of drafting the minutes", async () => {
      const d = await aiDraft(SECRETARY, jaro, "The rehabilitation receiver wants the books.", { purpose: "Rehab", decisions: "Send books", action_items: [{ what: "x", becomes: "task" }] });
      expect(d).toMatchObject({ court_flag: true, purpose: "", decisions: "", action_items: [] });
      await as(OWNER, `select public.clear_meeting_court_flag($1, 'Tax work only')`, [d.id]);
      const again = await aiDraft(SECRETARY, jaro, "The rehabilitation receiver wants the books.", { purpose: "Tax only" }, d.id);
      expect(again).toMatchObject({ court_flag: true, purpose: "Tax only" });
      expect(again.cleared_at).not.toBeNull();
    });
  });

  describe("who reads meetings", () => {
    it("staff with access, never portal contacts or strangers", async () => {
      const all = await ids(OWNER, `select id from public.meetings`);
      expect(all.length).toBeGreaterThan(0);
      expect(await ids(PREPARER, `select id from public.meetings`)).toEqual(all.filter(Boolean));
      const moloMeeting = await add(OTHER, molo);
      expect(await ids(PREPARER, `select id from public.meetings where client_id = '${molo}'`)).toEqual([]);
      expect(await ids(OTHER, `select id from public.meetings`)).toEqual([moloMeeting.id]);
      expect(await ids(CONTACT, `select id from public.meetings`)).toEqual([]);
      expect(await ids(STRANGER, `select id from public.meetings`)).toEqual([]);
      const anon = await db.query("begin").then(() => db.query("set local role anon")).then(() => db.query(`select count(*)::int as n from public.meetings`).catch((e: Error) => ({ rows: [{ n: e.message }] })));
      await db.query("rollback");
      expect(anon.rows[0].n === 0 || /permission denied/.test(String(anon.rows[0].n))).toBe(true);
    });

    it("an assigned AI employee reads accepted meetings and its own drafts; others nothing", async () => {
      const seen = (await attempt(SECRETARY, `select status, prepared_by_ai, client_id from public.meetings`)).rows;
      expect(seen.length).toBeGreaterThan(0);
      for (const r of seen) {
        expect(r.client_id).toBe(jaro);
        expect(r.status === "accepted" || r.prepared_by_ai === SECRETARY).toBe(true);
      }
      expect(seen.some((r) => r.status === "draft" && r.prepared_by_ai === SECRETARY)).toBe(true);
      const staffDrafts = (await db.query(`select count(*)::int as n from public.meetings where client_id = $1 and status = 'draft' and prepared_by_user is not null`, [jaro])).rows[0].n;
      expect(staffDrafts).toBeGreaterThan(0);
      for (const ai of [LOOSE_AI, OFF_AI, MARKETER]) expect(await ids(ai, `select id from public.meetings`), ai).toEqual([]);
    });
  });

  describe("the Notes timeline", () => {
    it("shows accepted meetings with a link, never drafts or rejected ones", async () => {
      const rows = (await attempt(PREPARER, `select source, source_id, author, body, details from public.client_notes_timeline where client_id = $1 and source = 'meeting'`, [jaro])).rows;
      const accepted = (await db.query(`select id from public.meetings where client_id = $1 and status = 'accepted'`, [jaro])).rows.map((r) => r.id);
      expect(rows.map((r) => r.source_id).sort()).toEqual(accepted.sort());
      const one = rows[0];
      expect((one.details as Record<string, string>).href).toBe(`/app/clients/${jaro}/meetings/${one.source_id}`);
      expect((await attempt(CONTACT, `select 1 from public.client_notes_timeline where source = 'meeting'`)).rows).toHaveLength(0);
      expect((await attempt(MARKETER, `select 1 from public.client_notes_timeline where source = 'meeting'`)).rows).toHaveLength(0);
      expect((await attempt(SECRETARY, `select 1 from public.client_notes_timeline where source = 'meeting'`)).rows.length).toBe(accepted.length);
    });
  });

  describe("Client Brief drafts", () => {
    it("an AI employee proposes; staff accept it as a new version that names the drafter", async () => {
      await as(PREPARER, `select public.save_client_brief($1, '{"wants": "Monthly VAT on time"}'::jsonb, 0)`, [jaro]);
      const b = (await as(SECRETARY, `select * from public.ai_save_client_brief_draft($1, '{"business": "Hardware store in Jaro"}'::jsonb, 'From the kickoff minutes')`, [jaro])).rows[0];
      expect(b).toMatchObject({ draft_status: "awaiting_acceptance", draft_by: SECRETARY, draft_note: "From the kickoff minutes", draft_base_version: 1, wants: "Monthly VAT on time", business: "" });
      expect((await attempt(SECRETARY, `select public.accept_client_brief_draft($1)`, [jaro])).error).toMatch(/Client not found/);
      expect((await attempt(OTHER, `select public.accept_client_brief_draft($1)`, [jaro])).error).toMatch(/Client not found/);
      expect((await attempt(CONTACT, `select public.accept_client_brief_draft($1)`, [jaro])).error).toMatch(/Client not found/);
      const v = (await as(PREPARER, `select public.accept_client_brief_draft($1) as v`, [jaro])).rows[0].v;
      expect(v).toBe(2);
      const brief = (await db.query(`select * from public.client_briefs where client_id = $1`, [jaro])).rows[0];
      expect(brief).toMatchObject({ wants: "Monthly VAT on time", business: "Hardware store in Jaro", version: 2, draft_status: "none", draft: null, accepted_by: PREPARER });
      const versions = (await db.query(`select version, saved_by, drafted_by from public.client_brief_versions where client_id = $1 order by version`, [jaro])).rows;
      expect(versions).toEqual([{ version: 1, saved_by: PREPARER, drafted_by: null }, { version: 2, saved_by: PREPARER, drafted_by: SECRETARY }]);
      expect((await attempt(PREPARER, `select public.accept_client_brief_draft($1)`, [jaro])).error).toMatch(/No draft is waiting/);
    });

    it("staff reject a draft; a newer draft replaces a waiting one", async () => {
      await as(SECRETARY, `select public.ai_save_client_brief_draft($1, '{"watch_outs": "first"}'::jsonb)`, [jaro]);
      await as(SECRETARY, `select public.ai_save_client_brief_draft($1, '{"watch_outs": "second"}'::jsonb)`, [jaro]);
      expect((await db.query(`select draft from public.client_briefs where client_id = $1`, [jaro])).rows[0].draft).toEqual({ watch_outs: "second" });
      await as(OWNER, `select public.reject_client_brief_draft($1, 'Not accurate')`, [jaro]);
      const b = (await db.query(`select * from public.client_briefs where client_id = $1`, [jaro])).rows[0];
      expect(b).toMatchObject({ draft_status: "none", draft: null, draft_rejected_by: OWNER, draft_reject_reason: "Not accurate", watch_outs: "", version: 2 });
    });

    it("refuses an unassigned client, other AI employees, people and bad sections", async () => {
      const call = (u: string, client: string, s = '{"wants": "x"}') => attempt(u, `select public.ai_save_client_brief_draft($1, $2::jsonb)`, [client, s]);
      expect((await call(SECRETARY, molo)).error).toMatch(/Not one of your clients/);
      expect((await call(LOOSE_AI, jaro)).error).toMatch(/Not one of your clients/);
      expect((await call(OFF_AI, jaro)).error).toMatch(/Only a switched-on AI employee/);
      expect((await call(MARKETER, jaro)).error).toMatch(/Only a switched-on AI employee/);
      expect((await call(PREPARER, jaro)).error).toMatch(/Only a switched-on AI employee/);
      expect((await call(SECRETARY, jaro, '{"gossip": "x"}')).error).toMatch(/Unknown brief section/);
      expect((await call(SECRETARY, jaro, '{"wants": 3}')).error).toMatch(/must be text/);
      expect((await call(SECRETARY, jaro, "{}")).error).toMatch(/Nothing to draft/);
      // An AI employee still cannot save the brief itself.
      expect((await attempt(SECRETARY, `select public.save_client_brief($1, '{"wants": "x"}'::jsonb, 2)`, [jaro])).error).toMatch(/Client not found/);
    });
  });
});
