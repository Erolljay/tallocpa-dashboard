/**
 * Notes anywhere (migration 20270115000001_notes_anywhere.sql; docs/SECOND-MEMORY.md §6):
 *
 *   - staff who work on the client read and add notes, on the client or on one of its
 *     returns, books months, entries or requests; one anchor at most, and the client's own;
 *   - staff who do not work on the client neither read nor add;
 *   - the author, or the Owner, edits (updated_at / updated_by kept) or deletes; no one
 *     writes the table directly;
 *   - clients (portal users) never read a note;
 *   - an AI employee reads its assigned clients' notes, read-only (a transaction note only
 *     at Full books access); switched off it reads none; Marketing reads none.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { templatePayload } from "../../src/lib/ledger/coa";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "notes_anywhere_test";

const OWNER = "00000000-0000-0000-0000-00000000b101";
const PREP = "00000000-0000-0000-0000-00000000b102";
const REV = "00000000-0000-0000-0000-00000000b103";
const PREP2 = "00000000-0000-0000-0000-00000000b104";
const CLIENT_USER = "00000000-0000-0000-0000-00000000b105";
const CLERK = "00000000-0000-0000-0000-00000000b1a1";
const MARKETER = "00000000-0000-0000-0000-00000000b1a2";

describe.skipIf(!url)("notes anywhere: anchored, internal, written by staff, read by assigned AI employees", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let jaro: string;
  let molo: string;
  const jaroAt: Record<string, string> = {};
  const moloAt: Record<string, string> = {};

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
  /** Runs as the user and always rolls back; returns the rows or the error. */
  async function attempt(user: string | null, sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    await db.query(user ? "set local role authenticated" : "set local role anon");
    try {
      return { rows: (await db.query(sql, params)).rows, error: null as string | null };
    } catch (e) {
      return { rows: [], error: (e as Error).message };
    } finally {
      await db.query("rollback");
    }
  }
  const add = (user: string, client: string, body: string, opts: { kind?: string; pinned?: boolean; filing?: string; month?: string; entry?: string; request?: string } = {}) =>
    as(user, `select public.add_client_note($1, $2, $3, $4, $5, $6, $7, $8) as id`, [
      client, body, opts.kind ?? "general", opts.pinned ?? false, opts.filing ?? null, opts.month ?? null, opts.entry ?? null, opts.request ?? null,
    ]).then((r) => r.rows[0].id as string);
  const notesSeen = async (user: string | null, client?: string) =>
    (await attempt(user, `select body from public.client_notes ${client ? "where client_id = $1" : ""} order by body`, client ? [client] : [])).rows.map((r) => r.body as string);
  const setClerk = (fields: Record<string, unknown>) => {
    const keys = Object.keys(fields);
    return db.query(`update public.ai_employees set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where user_id = $1`, [CLERK, ...keys.map((k) => fields[k])]);
  };

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    for (const f of readdirSync(path.join(root, "migrations")).sort()) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    // Supabase also grants the public tables to anon; row-level security keeps them out.
    await db.query(`grant select on public.client_notes, public.client_notes_timeline to anon`);
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4), ($5), ($6), ($7)`, [OWNER, PREP, REV, PREP2, CLIENT_USER, CLERK, MARKETER]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values
        ($1, $5, 'Owner', 'owner'), ($2, $5, 'Prep', 'staff'), ($3, $5, 'Rev', 'reviewer'), ($4, $5, 'Prep Two', 'staff')`,
      [OWNER, PREP, REV, PREP2, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, 'TC-9941', 'Jaro Trading', 'corporation', 'firm_remits') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, 'TC-9942', 'Molo Foods', 'corporation', 'firm_remits') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer'), ($4, $5, 'preparer'), ($4, $3, 'reviewer')`, [jaro, PREP, REV, molo, PREP2]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Jaro owner')`, [CLIENT_USER, jaro]);

    // A return, a posted entry and a request on each client.
    for (const [c, at, prep] of [[jaro, jaroAt, PREP], [molo, moloAt, PREP2]] as const) {
      const obligation = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '0619E', 'monthly', '2020-01-01') returning id`, [c])).rows[0].id;
      at.filing = (await db.query(
        `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date)
         values ($1, $2, '0619-E', '2026-01', '2026-01-01', '2026-01-31', '0619E', '2026-02-10', '2026-02-10') returning id`,
        [obligation, c],
      )).rows[0].id;
      await as(prep, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [c, JSON.stringify(templatePayload("stock_corporation"))]);
      const pick = async (type: string) =>
        (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = $2 and control is null order by code limit 1`, [c, type])).rows[0].id as string;
      const [cash, capital] = [await pick("asset"), await pick("equity")];
      at.entry = (await as(prep, `select public.post_journal_entry($1, '2026-01-15', 'Opening cash', 'JV-1', $2) as id`, [
        c,
        JSON.stringify([{ account_id: cash, debit: "1000", credit: "0" }, { account_id: capital, debit: "0", credit: "1000" }]),
      ])).rows[0].id;
      at.request = (await db.query(`insert into public.client_requests (client_id, direction, subject) values ($1, 'to_client', 'Bank statements') returning id`, [c])).rows[0].id;
    }

    await as(OWNER, `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values ($1, $2, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'full', true)`, [CLERK, brand]);
    await as(OWNER, `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'content_writer', 'Content Writer', 'marketing', 'cowork', false, true)`, [MARKETER, brand]);
    await as(OWNER, `insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [CLERK, jaro]);
  }, 120_000);

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("staff who work on the client", () => {
    it("add notes on the client and on its return, books month, entry and request", async () => {
      await add(PREP, jaro, "Prefers Viber, not email.", { kind: "preference", pinned: true });
      await add(PREP, jaro, "Sends 2307s late.", { kind: "habit", filing: jaroAt.filing });
      await add(REV, jaro, "Restated opening balances.", { kind: "decision", month: "2026-01-17" });
      await add(PREP, jaro, "Owner's loan, not capital.", { kind: "watch_out", entry: jaroAt.entry });
      await add(OWNER, jaro, "Follow up on the 5th.", { request: jaroAt.request });
      await add(PREP2, molo, "Molo note.");
      const rows = (await db.query(`select body, kind, pinned, filing_instance_id, books_month::text, journal_entry_id, request_id from public.client_notes where client_id = $1 order by created_at`, [jaro])).rows;
      expect(rows).toHaveLength(5);
      expect(rows[0]).toMatchObject({ kind: "preference", pinned: true, filing_instance_id: null, books_month: null });
      expect(rows[1].filing_instance_id).toBe(jaroAt.filing);
      // A books month is kept as its first day.
      expect(rows[2].books_month).toBe("2026-01-01");
      expect(rows[3].journal_entry_id).toBe(jaroAt.entry);
      expect(rows[4].request_id).toBe(jaroAt.request);
    });

    it("read their clients' notes, and the timeline links each anchored note", async () => {
      expect(await notesSeen(PREP)).toHaveLength(5);
      expect(await notesSeen(REV)).toHaveLength(6);
      expect(await notesSeen(OWNER)).toHaveLength(6);
      const anchors = (await as(PREP, `select body, details from public.client_notes_timeline where client_id = $1 and source = 'note' order by at`, [jaro])).rows;
      expect(anchors.map((r) => r.details.anchor ?? null)).toEqual([
        null,
        { type: "filing", id: jaroAt.filing, label: "0619-E 2026-01" },
        { type: "books_month", id: "2026-01" },
        { type: "journal_entry", id: jaroAt.entry, label: "JV-1" },
        { type: "request", id: jaroAt.request, label: "Bank statements" },
      ]);
      expect(anchors[0].details).toMatchObject({ kind: "preference", pinned: true });
    });

    it("attach a note to one place only", async () => {
      await expect(add(PREP, jaro, "Two places", { filing: jaroAt.filing, request: jaroAt.request })).rejects.toThrow(/one place only/);
      await expect(
        db.query(`insert into public.client_notes (client_id, body, created_by, filing_instance_id, books_month) values ($1, 'x', $2, $3, '2026-01-01')`, [jaro, PREP, jaroAt.filing]),
      ).rejects.toThrow(/client_notes_one_anchor/);
    });

    it("cannot attach a note to another client's return, entry or request", async () => {
      await expect(add(PREP, jaro, "x", { filing: moloAt.filing })).rejects.toThrow(/return is not this client's/);
      await expect(add(PREP, jaro, "x", { entry: moloAt.entry })).rejects.toThrow(/not in this client's books/);
      await expect(add(PREP, jaro, "x", { request: moloAt.request })).rejects.toThrow(/request is not this client's/);
      // Not even the Owner, nor by writing the table directly.
      await expect(add(OWNER, jaro, "x", { filing: moloAt.filing })).rejects.toThrow(/return is not this client's/);
      await expect(db.query(`insert into public.client_notes (client_id, body, created_by, request_id) values ($1, 'x', $2, $3)`, [jaro, PREP, moloAt.request])).rejects.toThrow(/request is not this client's/);
    });

    it("refuse an empty note and an unknown kind", async () => {
      await expect(add(PREP, jaro, "  ")).rejects.toThrow(/Write the note/);
      await expect(add(PREP, jaro, "x", { kind: "gossip" })).rejects.toThrow(/check constraint/);
    });
  });

  describe("staff who do not work on the client", () => {
    it("neither read nor add its notes", async () => {
      expect(await notesSeen(PREP2, jaro)).toEqual([]);
      expect((await attempt(PREP2, `select count(*)::int as n from public.client_notes_timeline where client_id = $1`, [jaro])).rows[0].n).toBe(0);
      await expect(add(PREP2, jaro, "x")).rejects.toThrow(/Client not found/);
      await expect(add(PREP2, jaro, "x", { filing: jaroAt.filing })).rejects.toThrow(/Client not found/);
    });
  });

  describe("edits and deletes", () => {
    let note: string;
    beforeAll(async () => {
      note = (await db.query(`select id from public.client_notes where body = 'Sends 2307s late.'`)).rows[0].id;
    });

    it("the author edits; the edit is stamped and audited", async () => {
      await as(PREP, `select public.update_client_note($1, 'Sends 2307s late. Follow up on the 5th.', 'habit', true)`, [note]);
      const row = (await db.query(`select body, pinned, updated_by, updated_at, created_by, filing_instance_id from public.client_notes where id = $1`, [note])).rows[0];
      expect(row).toMatchObject({ body: "Sends 2307s late. Follow up on the 5th.", pinned: true, updated_by: PREP, created_by: PREP, filing_instance_id: jaroAt.filing });
      expect(row.updated_at).not.toBeNull();
      const audit = (await db.query(`select action from public.audit_log where table_name = 'client_notes' and row_pk = $1 order by id`, [note])).rows.map((r) => r.action);
      expect(audit).toEqual(["INSERT", "UPDATE"]);
    });

    it("other staff on the client cannot edit or delete it", async () => {
      await expect(as(REV, `select public.update_client_note($1, 'Changed', 'general', false)`, [note])).rejects.toThrow(/author or the Owner/);
      await expect(as(REV, `select public.delete_client_note($1)`, [note])).rejects.toThrow(/author or the Owner/);
      await expect(as(PREP2, `select public.update_client_note($1, 'Changed', 'general', false)`, [note])).rejects.toThrow(/Note not found/);
    });

    it("no one writes the table directly", async () => {
      expect((await attempt(PREP, `insert into public.client_notes (client_id, body, created_by) values ($1, 'x', $2)`, [jaro, PREP])).error).toMatch(/row-level security/);
      expect((await attempt(PREP, `update public.client_notes set body = 'x' returning id`)).rows).toHaveLength(0);
      expect((await attempt(OWNER, `delete from public.client_notes returning id`)).rows).toHaveLength(0);
    });

    it("the Owner edits and deletes any note; the author deletes their own", async () => {
      await as(OWNER, `select public.update_client_note($1, 'Sends 2307s late (Owner).', 'habit', false)`, [note]);
      expect((await db.query(`select updated_by from public.client_notes where id = $1`, [note])).rows[0].updated_by).toBe(OWNER);
      const mine = await add(REV, jaro, "Temporary.");
      await as(REV, `select public.delete_client_note($1)`, [mine]);
      const other = await add(PREP, jaro, "Owner deletes this.");
      await as(OWNER, `select public.delete_client_note($1)`, [other]);
      expect((await db.query(`select count(*)::int as n from public.client_notes where id in ($1, $2)`, [mine, other])).rows[0].n).toBe(0);
      expect((await db.query(`select count(*)::int as n from public.audit_log where table_name = 'client_notes' and action = 'DELETE'`)).rows[0].n).toBe(2);
    });
  });

  describe("clients never read notes", () => {
    it("a portal user reads none and adds none", async () => {
      expect(await notesSeen(CLIENT_USER)).toEqual([]);
      expect((await attempt(CLIENT_USER, `select count(*)::int as n from public.client_notes_timeline`)).rows[0].n).toBe(0);
      await expect(add(CLIENT_USER, jaro, "x")).rejects.toThrow(/Client not found/);
      expect(await notesSeen(null)).toEqual([]);
    });
  });

  describe("AI employees read, never write", () => {
    it("reads only its assigned client's notes, the transaction note at Full books access", async () => {
      await setClerk({ enabled: true, books_level: "full" });
      const full = await notesSeen(CLERK);
      expect(full).toHaveLength(5);
      expect(full).toContain("Owner's loan, not capital.");
      expect((await attempt(CLERK, `select distinct client_id::text as c from public.client_notes`)).rows.map((r) => r.c)).toEqual([jaro]);
      expect((await attempt(CLERK, `select count(*)::int as n from public.client_notes_timeline where source = 'note'`)).rows[0].n).toBe(5);
      for (const level of ["summary", "none"]) {
        await setClerk({ books_level: level });
        const seen = await notesSeen(CLERK);
        expect(seen, level).toHaveLength(4);
        expect(seen, level).not.toContain("Owner's loan, not capital.");
      }
    });

    it("cannot add, edit or delete a note", async () => {
      await setClerk({ books_level: "full" });
      const note = (await db.query(`select id from public.client_notes where client_id = $1 limit 1`, [jaro])).rows[0].id;
      await expect(add(CLERK, jaro, "x")).rejects.toThrow(/Client not found/);
      await expect(as(CLERK, `select public.update_client_note($1, 'x', 'general', false)`, [note])).rejects.toThrow(/Note not found/);
      await expect(as(CLERK, `select public.delete_client_note($1)`, [note])).rejects.toThrow(/Note not found/);
      expect((await attempt(CLERK, `insert into public.client_notes (client_id, body, created_by) values ($1, 'x', $2)`, [jaro, CLERK])).error).toMatch(/row-level security/);
      expect((await attempt(CLERK, `update public.client_notes set body = 'x' returning id`)).rows).toHaveLength(0);
      expect((await attempt(CLERK, `delete from public.client_notes returning id`)).rows).toHaveLength(0);
    });

    it("switched off or unassigned, reads none", async () => {
      await setClerk({ enabled: false });
      expect(await notesSeen(CLERK)).toEqual([]);
      await setClerk({ enabled: true });
      await as(OWNER, `delete from public.ai_assignments where ai_user_id = $1`, [CLERK]);
      expect(await notesSeen(CLERK)).toEqual([]);
      await as(OWNER, `insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [CLERK, jaro]);
    });

    it("Marketing reads no note, even switched on", async () => {
      expect(await notesSeen(MARKETER)).toEqual([]);
      expect((await attempt(MARKETER, `select count(*)::int as n from public.client_notes_timeline`)).rows[0].n).toBe(0);
    });
  });
});
