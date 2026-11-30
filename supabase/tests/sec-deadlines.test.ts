/**
 * SEC GIS and AFS as per-corporation deadlines (Owner decision Q100; migration
 * 20270120000001_sec_gis_afs_deadlines.sql):
 *
 *   - the SEC profile (registration number, by-laws annual meeting) and the year's actual
 *     meeting: set by the Owner or staff assigned to the client, refused for others, the
 *     portal, AI employees and sole proprietors;
 *   - the AFS filing schedule: entered and approved by the Owner only; a change needs
 *     approving again;
 *   - the dates computed by src/lib/sec/deadlines.ts, stored by the service role only, reach
 *     the deadline lists: sec_deadlines, upcoming_filings, the Chief of Staff's schedule
 *     (the morning brief), the morning email's source and the Registration Runner;
 *   - filed when the year's SEC annual filings case has the step done, with its reference;
 *   - the nightly auto-open of the case is idempotent and keeps one case per year;
 *   - row-level security: staff on the client read; portal, anon and Marketing read no client
 *     row; AI employees read their own clients' rows only, and write nothing.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownerEmail } from "../../src/lib/deadlines/morning";
import { upcomingFilings } from "../../src/lib/filings/ai-tools";
import { registrationCase } from "../../src/lib/registration/ai-tools";
import { secFilingStepsFor, stepsPayload } from "../../src/lib/registration/steps";
import { buildSecDeadlineRows, nationalHolidays, NOT_HELD_FLAG, type AfsSchedule, type SecProfileRow } from "../../src/lib/sec/deadlines";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "sec_deadlines_test";
const TODAY = "2026-11-30";

const OWNER = "00000000-0000-0000-0000-00000000f301";
const PREPARER = "00000000-0000-0000-0000-00000000f302";
const OTHER = "00000000-0000-0000-0000-00000000f303";
const CONTACT = "00000000-0000-0000-0000-00000000f304";
const STRANGER = "00000000-0000-0000-0000-00000000f305";
const CLERK = "00000000-0000-0000-0000-00000000f3a1";
const MARKETER = "00000000-0000-0000-0000-00000000f3a2";
const CHIEF = "00000000-0000-0000-0000-00000000f3a3";
const RUNNER = "00000000-0000-0000-0000-00000000f3a4";
const ANON = "anon";
const SERVICE = "service_role";

const CLIENT_TABLES = ["client_sec_profiles", "client_annual_meetings", "sec_deadline_dates", "sec_deadlines"];

describe.skipIf(!url)("SEC GIS and AFS deadlines", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let jaro: string;
  let molo: string;
  let solo: string;

  async function as(user: string, sql: string, params: unknown[] = []) {
    await db.query("begin");
    if (user === ANON) await db.query("set local role anon");
    else if (user === SERVICE) await db.query("set local role service_role");
    else {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
    }
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const count = async (user: string, rel: string) => {
    try {
      await db.query("begin");
      if (user === ANON) await db.query("set local role anon");
      else {
        await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
        await db.query("set local role authenticated");
      }
      return (await db.query(`select count(*)::int as n from public.${rel}`)).rows[0].n as number;
    } catch {
      return 0;
    } finally {
      await db.query("rollback");
    }
  };
  const conn: Connector = { connect: async () => Object.assign(db, { release() {} }) };
  const tool = <I, O>(t: { run: (ctx: never, input: I) => Promise<O> }, ai: string, input: I) =>
    asAi(conn, ai, true, (q) => t.run({ db: q, caller: { userId: ai } as AiCaller, today: TODAY, noteClient() {} } as never, input));

  const setProfile = (user: string, client: string, reg: string | null, kind: string | null, month: number | null, day: number | null, nth: number | null, weekday: number | null) =>
    as(user, `select public.set_client_sec_profile($1, $2, $3, $4, $5, $6, $7, 'Art. II Sec. 1')`, [client, reg, kind, month, day, nth, weekday]);

  /** What the nightly job does: compute with the code, store as the service role. */
  async function refresh(years = [2026, 2027]) {
    const clients = (await db.query(`select id, taxpayer_type, status from public.clients`)).rows;
    const profiles = (await db.query(`select * from public.client_sec_profiles`)).rows as SecProfileRow[];
    const meetings = (await db.query(`select client_id, year, held, actual_meeting_on::text from public.client_annual_meetings`)).rows;
    const schedules: AfsSchedule[] = (await db.query(`select year, due_dates::text[] as due_dates, source, approved_at from public.sec_afs_schedules`)).rows.map((s) => ({
      year: s.year, dueDates: s.due_dates, approved: s.approved_at != null, source: s.source,
    }));
    const holidays = nationalHolidays((await db.query(`select date::text, kind from public.holidays`)).rows);
    const rows = buildSecDeadlineRows({ clients, profiles, meetings, schedules, holidays, years });
    return (await as(SERVICE, `select public.put_sec_deadlines($1, null, $2) as n`, [years, JSON.stringify(rows)])).rows[0].n as number;
  }

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    for (const f of readdirSync(path.join(root, "migrations")).sort()) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    await db.query(`grant usage on schema public to service_role`);
    await db.query(`grant select on all tables in schema public to service_role`);
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER, CONTACT, STRANGER, CLERK, MARKETER, CHIEF, RUNNER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, PREPARER, OTHER, brand],
    );
    const client = async (code: string, name: string, type: string) =>
      (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, $2, $3, $4, 'active') returning id`, [brand, code, name, type])).rows[0].id as string;
    jaro = await client("TC-9991", "Jaro Hardware Corp.", "corporation");
    molo = await client("TC-9992", "Molo Builders Inc.", "corporation");
    solo = await client("TC-9993", "Arevalo Sari-Sari", "individual");
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($3, $2, 'preparer')`, [jaro, PREPARER, solo]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro')`, [jaro, CONTACT]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled, supervisor_user_id) values
         ($1, $4, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'summary', true, null),
         ($2, $4, 'chief_of_staff', 'Chief of Staff', 'managing_partner', 'cowork', 'summary', true, $5),
         ($3, $4, 'registration_runner', 'Registration Runner', 'registration', 'cowork', 'none', true, null)`,
      [CLERK, CHIEF, RUNNER, brand, OWNER],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true)`,
      [MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $4), ($2, $4), ($3, $4)`, [CLERK, CHIEF, RUNNER, jaro]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the SEC profile and the year's meeting", () => {
    it("the Owner and staff assigned to the client set them", async () => {
      await setProfile(PREPARER, jaro, "CS201912345", "rule", 5, null, 2, 2);
      expect((await db.query(`select sec_registration_no, meeting_kind, meeting_month, meeting_day, meeting_nth, meeting_weekday, bylaws_reference, updated_by from public.client_sec_profiles where client_id = $1`, [jaro])).rows[0]).toEqual({
        sec_registration_no: "CS201912345", meeting_kind: "rule", meeting_month: 5, meeting_day: null, meeting_nth: 2, meeting_weekday: 2, bylaws_reference: "Art. II Sec. 1", updated_by: PREPARER,
      });
      await setProfile(OWNER, molo, "A200000010", "fixed", 4, 15, null, null);
      await as(PREPARER, `select public.record_annual_meeting($1, 2026, true, '2026-11-20', 'Held late')`, [jaro]);
    });

    it("validates the meeting and the year", async () => {
      await expect(setProfile(OWNER, molo, "A1", "fixed", 4, 31, null, null)).rejects.toThrow(/a day that exists/);
      await expect(setProfile(OWNER, molo, "A1", "rule", 4, null, 5, 2)).rejects.toThrow(/first, second/);
      await expect(setProfile(OWNER, molo, "A1", "rule", 4, null, 2, null)).rejects.toThrow(/day of the week/);
      await expect(setProfile(OWNER, molo, "ABC", null, null, null, null, null)).rejects.toThrow(/at least one digit/);
      await expect(as(OWNER, `select public.record_annual_meeting($1, 2026, true, '2025-12-01', '')`, [molo])).rejects.toThrow(/must be in 2026/);
      await expect(as(OWNER, `select public.record_annual_meeting($1, 2026, true, null, '')`, [molo])).rejects.toThrow(/date the meeting was held/);
      // 29 February is allowed.
      await setProfile(OWNER, molo, "A200000010", "fixed", 2, 29, null, null);
      await setProfile(OWNER, molo, "A200000010", "fixed", 4, 15, null, null);
    });

    it("refuses sole proprietors, staff not on the client, portal users, strangers and AI employees", async () => {
      await expect(setProfile(PREPARER, solo, "X1", "fixed", 5, 1, null, null)).rejects.toThrow(/Only partnerships and corporations/);
      await expect(setProfile(OTHER, jaro, "X1", "fixed", 5, 1, null, null)).rejects.toThrow(/Client not found/);
      await expect(setProfile(PREPARER, molo, "X1", "fixed", 5, 1, null, null)).rejects.toThrow(/Client not found/);
      for (const who of [CONTACT, STRANGER, CLERK, MARKETER, CHIEF, RUNNER]) {
        await expect(setProfile(who, jaro, "X1", "fixed", 5, 1, null, null), who).rejects.toThrow(/Client not found/);
        await expect(as(who, `select public.record_annual_meeting($1, 2027, false, null, '')`, [jaro]), who).rejects.toThrow(/Client not found/);
      }
      await expect(as(ANON, `select public.set_client_sec_profile($1, 'X1', null, null, null, null, null, '')`, [jaro])).rejects.toThrow(/permission denied/);
      // No table write path for anyone signed in.
      for (const who of [OWNER, PREPARER, CLERK]) {
        await expect(as(who, `update public.client_sec_profiles set sec_registration_no = 'X9' where client_id = $1 returning 1`, [jaro]).then((r) => r.rowCount), who).resolves.toBe(0);
        await expect(as(who, `insert into public.sec_deadline_dates (client_id, year, kind, missing) values ($1, 2030, 'gis', 'x')`, [jaro]), who).rejects.toThrow(/row-level security/);
      }
    });
  });

  describe("the AFS filing schedule", () => {
    const dates = Array.from({ length: 10 }, (_, d) => `2027-05-${String(3 + d).padStart(2, "0")}`);

    it("is entered and approved by the Owner only; a change needs approving again", async () => {
      await expect(as(PREPARER, `select public.save_sec_afs_schedule(2027, $1::date[], 'SEC notice', '')`, [dates])).rejects.toThrow(/Only the Owner/);
      await expect(as(OWNER, `select public.save_sec_afs_schedule(2027, $1::date[], 'SEC notice', '')`, [dates.slice(0, 9)])).rejects.toThrow(/each last digit/);
      await expect(as(OWNER, `select public.save_sec_afs_schedule(2027, $1::date[], '', '')`, [dates])).rejects.toThrow(/source/);
      await as(OWNER, `select public.save_sec_afs_schedule(2027, $1::date[], 'SEC notice for 2027', '')`, [dates]);
      await expect(as(PREPARER, `select public.approve_sec_afs_schedule(2027)`)).rejects.toThrow(/Only the Owner/);
      await as(OWNER, `select public.approve_sec_afs_schedule(2027)`);
      expect((await db.query(`select approved_by from public.sec_afs_schedules where year = 2027`)).rows[0].approved_by).toBe(OWNER);
      const changed = [...dates];
      changed[5] = "2027-05-20";
      await as(OWNER, `select public.save_sec_afs_schedule(2027, $1::date[], 'SEC notice for 2027', '')`, [changed]);
      expect((await db.query(`select approved_at from public.sec_afs_schedules where year = 2027`)).rows[0].approved_at).toBeNull();
      await as(OWNER, `select public.save_sec_afs_schedule(2027, $1::date[], 'SEC notice for 2027', '')`, [dates]);
      await as(OWNER, `select public.approve_sec_afs_schedule(2027)`);
    });
  });

  describe("the computed dates in the deadline lists", () => {
    it("are stored by the service role only", async () => {
      for (const who of [OWNER, PREPARER, CLERK]) {
        await expect(as(who, `select public.put_sec_deadlines(array[2026], null, '[]'::jsonb)`), who).rejects.toThrow(/permission denied/);
        await expect(as(who, `select public.open_sec_filing_case_auto($1, 2026, '2026-12-21', '[]'::jsonb)`, [jaro]), who).rejects.toThrow(/permission denied/);
      }
      expect(await refresh()).toBe(8);
      const rows = (await db.query(`select client_id, year, kind, due_on::text, last_day::text, flag, missing from public.sec_deadline_dates order by client_id = $1 desc, year, kind desc`, [jaro])).rows;
      expect(rows.filter((r) => r.client_id === solo)).toEqual([]);
      const of = (client: string, year: number, kind: string) => rows.find((r) => r.client_id === client && r.year === year && r.kind === kind);
      // Jaro: met on 20 Nov 2026 → 20 Dec 2026, a Sunday → Monday 21 December.
      expect(of(jaro, 2026, "gis")).toMatchObject({ due_on: "2026-12-21", last_day: "2026-12-20", flag: null });
      // Jaro 2027: second Tuesday of May (11 May) + 30 = 10 June 2027; AFS: digit 5 → 8 May 2027, a Saturday → 10 May.
      expect(of(jaro, 2027, "gis")).toMatchObject({ due_on: "2027-06-10" });
      expect(of(jaro, 2027, "afs")).toMatchObject({ due_on: "2027-05-10", last_day: "2027-05-08" });
      // No 2026 schedule: no AFS date, and why.
      expect(of(jaro, 2026, "afs")).toMatchObject({ due_on: null, missing: expect.stringMatching(/No SEC AFS filing schedule for 2026/) });
      // Molo: 15 April + 30 = 15 May 2027 (a Saturday) → 17 May; AFS digit 0 → 3 May 2027.
      expect(of(molo, 2027, "gis")).toMatchObject({ due_on: "2027-05-17" });
      expect(of(molo, 2027, "afs")).toMatchObject({ due_on: "2027-05-03" });
    });

    it("a meeting not held is flagged, still due 30 days after the by-laws date", async () => {
      await as(OWNER, `select public.record_annual_meeting($1, 2027, false, null, 'No quorum')`, [molo]);
      await refresh();
      expect((await db.query(`select due_on::text, flag from public.sec_deadline_dates where client_id = $1 and year = 2027 and kind = 'gis'`, [molo])).rows[0]).toEqual({ due_on: "2027-05-17", flag: NOT_HELD_FLAG });
    });

    it("show in sec_deadlines for staff on the client, labelled SEC – GIS / SEC – AFS, not yet filed", async () => {
      const r = (await as(PREPARER, `select client_id, year, kind, label, due_on::text, filed from public.sec_deadlines order by due_on`)).rows;
      expect(r.every((x) => x.client_id === jaro)).toBe(true);
      expect(r.map((x) => `${x.label} ${x.year} ${x.due_on} ${x.filed}`)).toEqual(["SEC – GIS 2026 2026-12-21 false", "SEC – AFS 2027 2027-05-10 false", "SEC – GIS 2027 2027-06-10 false"]);
      expect(await count(OWNER, "sec_deadlines")).toBe(6);
    });

    it("reach upcoming_filings, the Chief of Staff's schedule and the morning email's source", async () => {
      const up = (await tool(upcomingFilings, CLERK, { days: 30 })) as { sec_deadlines: { client: string; label: string; due_on: string }[] };
      expect(up.sec_deadlines.map((s) => `${s.client} ${s.label} ${s.due_on}`)).toEqual(["Jaro Hardware Corp. SEC – GIS 2026-12-21"]);
      const sched = (await asAi(conn, CHIEF, true, (q) => q.query(`select kind, on_date::text, title, client_code from public.ai_my_schedule('2026-12-01', '2026-12-31') where kind = 'sec'`))).rows;
      expect(sched).toEqual([{ kind: "sec", on_date: "2026-12-21", title: "SEC – GIS 2026", client_code: "TC-9991" }]);
      // The morning email reads the view as the service role (src/lib/deadlines/run.ts).
      const src = (await as(SERVICE, `select client_id, client_name, year, label, due_on::text, flag from public.sec_deadlines where not filed and client_status in ('active', 'onboarding') order by due_on`)).rows;
      const email = ownerEmail("2026-12-10", [], [], "https://os", "owner@x", [], src.map((s) => ({ clientId: s.client_id, clientName: s.client_name, year: s.year, label: s.label, dueOn: s.due_on, flag: s.flag })));
      expect(email?.bodyText).toContain("Jaro Hardware Corp. · SEC – GIS 2026");
    });
  });

  describe("the SEC annual filings case", () => {
    let caseId: string;
    const steps = (t: "corporation") => JSON.stringify(stepsPayload(secFilingStepsFor(t, { gis: true, afs: true })));

    it("opens automatically once, with GIS and AFS ticked and the GIS due date as target", async () => {
      const first = (await as(SERVICE, `select public.open_sec_filing_case_auto($1, 2026, '2026-12-21', $2) as r`, [jaro, steps("corporation")])).rows[0].r;
      expect(first.result).toBe("opened");
      caseId = first.case_id;
      const again = (await as(SERVICE, `select public.open_sec_filing_case_auto($1, 2026, '2026-12-21', $2) as r`, [jaro, steps("corporation")])).rows[0].r;
      expect(again).toEqual({ result: "exists", case_id: caseId });
      const k = (await db.query(`select kind, period_year, target_date::text, status, opened_by from public.registration_cases where client_id = $1`, [jaro])).rows;
      expect(k).toEqual([{ kind: "sec_filing", period_year: 2026, target_date: "2026-12-21", status: "open", opened_by: null }]);
      const s = (await db.query(`select code, status from public.registration_steps where case_id = $1 and code in ('sec_gis', 'sec_afs') order by code`, [caseId])).rows;
      expect(s).toEqual([{ code: "sec_afs", status: "pending" }, { code: "sec_gis", status: "pending" }]);
      // Next year's waits while this one is open (one open SEC filings case per client).
      expect((await as(SERVICE, `select public.open_sec_filing_case_auto($1, 2027, '2027-06-10', $2) as r`, [jaro, steps("corporation")])).rows[0].r.result).toBe("other_open");
      // Not for a sole proprietor.
      expect((await as(SERVICE, `select public.open_sec_filing_case_auto($1, 2026, '2026-12-21', $2) as r`, [solo, steps("corporation")])).rows[0].r.result).toBe("not_applicable");
      // The steps must carry the GIS and AFS.
      await expect(as(SERVICE, `select public.open_sec_filing_case_auto($1, 2028, '2028-06-10', '[]'::jsonb)`, [molo])).rejects.toThrow(/GIS and the AFS/);
    });

    it("the Registration Runner sees the case's GIS and AFS due dates", async () => {
      const r = (await tool(registrationCase, RUNNER, { case_id: caseId })) as { case: { sec_deadlines: { deadline: string; due_on: string; filed: boolean }[] } };
      expect(r.case.sec_deadlines).toEqual([expect.objectContaining({ deadline: "SEC – GIS", due_on: "2026-12-21", filed: false })]);
    });

    it("the GIS shows filed, with its reference, once the case's GIS step is done", async () => {
      await db.query(`update public.registration_steps set status = 'done', done_on = '2026-12-15', reference_no = 'EFAST-2026-0001' where case_id = $1 and code = 'sec_gis'`, [caseId]);
      for (const who of [PREPARER, CLERK]) {
        const r = (await as(who, `select filed, filed_on::text, filed_reference, case_id from public.sec_deadlines where client_id = $1 and year = 2026 and kind = 'gis'`, [jaro])).rows[0];
        expect(r, who).toEqual({ filed: true, filed_on: "2026-12-15", filed_reference: "EFAST-2026-0001", case_id: caseId });
      }
      const up = (await tool(upcomingFilings, CLERK, { days: 30 })) as { sec_deadlines: unknown[] };
      expect(up.sec_deadlines).toEqual([]);
      expect((await asAi(conn, CHIEF, true, (q) => q.query(`select 1 from public.ai_my_schedule('2026-12-01', '2026-12-31') where kind = 'sec'`))).rows).toEqual([]);
    });
  });

  describe("who reads what", () => {
    it("portal contacts, strangers and anon read nothing", async () => {
      for (const t of [...CLIENT_TABLES, "sec_afs_schedules"]) {
        expect(await count(CONTACT, t), t).toBe(0);
        expect(await count(STRANGER, t), t).toBe(0);
        expect(await count(ANON, t), t).toBe(0);
      }
    });

    it("staff not on the client read none of its rows; every staff member reads the schedule", async () => {
      for (const t of CLIENT_TABLES) expect(await count(OTHER, t), t).toBe(0);
      expect(await count(OTHER, "sec_afs_schedules")).toBe(1);
    });

    it("AI employees read their own clients' rows only; Marketing none; the schedule is firm reference", async () => {
      for (const t of CLIENT_TABLES) {
        const seen = (await asAi(conn, CLERK, true, (q) => q.query(`select distinct client_id::text as c from public.${t}`))).rows.map((r) => r.c);
        expect(seen, t).toEqual([jaro]);
        expect(await count(MARKETER, t), t).toBe(0);
      }
      expect(await count(CLERK, "sec_afs_schedules")).toBe(1);
      expect(await count(MARKETER, "sec_afs_schedules")).toBe(1);
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [CLERK]);
      expect(await count(CLERK, "sec_afs_schedules")).toBe(0);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [CLERK]);
    });
  });

  describe("the rule cards", () => {
    it("are drafts, sources to be confirmed, with no citation invented", async () => {
      const r = (await db.query(`select key, approval, official_source, body_md from public.audit_rules where key like 'sec-%' order by sort_order`)).rows;
      expect(r.map((x) => [x.key, x.approval, x.official_source])).toEqual([["sec-gis-30-days", "draft", ""], ["sec-afs-filing-schedule", "draft", ""]]);
      for (const x of r) {
        expect(x.body_md).toMatch(/Source to be confirmed by the Research Assistant/);
        expect(x.body_md).not.toMatch(/\bMC No\.|Memorandum Circular No|Section \d/);
      }
    });
  });
});
