/**
 * Second Memory, step 6 (migration 20270117000003_coa_mapping_rules.sql;
 * docs/SECOND-MEMORY.md §9, §13): chart-of-accounts mapping rules.
 *
 *   - staff write through functions only: the Owner and the client's preparer or
 *     reviewer add (active at once), accept, reject and retire; nobody else;
 *   - a rule's account is always one of the client's own;
 *   - an AI employee only proposes (Full books, its client, switched on), never accepts
 *     or makes a rule active, and has no table write;
 *   - who reads what: staff with access, never portal contacts or anon; AI employees at
 *     Full books on their clients only; never Marketing;
 *   - the Batch Reviewer's read_batch shows the matching rule first, with its reason.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readBatch } from "../../src/lib/batch/ai-tools";
import { templatePayload } from "../../src/lib/ledger/coa";
import { coaRules, proposeCoaRule } from "../../src/lib/ledger/coa-rules-ai-tools";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "coa_mapping_rules_test";

const OWNER = "00000000-0000-0000-0000-00000000f601";
const PREPARER = "00000000-0000-0000-0000-00000000f602";
const REVIEWER = "00000000-0000-0000-0000-00000000f603";
const OTHER = "00000000-0000-0000-0000-00000000f604";
const CONTACT = "00000000-0000-0000-0000-00000000f605";
const CLERK = "00000000-0000-0000-0000-00000000f6a1";
const BATCH_AI = "00000000-0000-0000-0000-00000000f6a2";
const MARKETER = "00000000-0000-0000-0000-00000000f6a3";

describe.skipIf(!url)("chart-of-accounts mapping rules", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let jaro: string;
  let molo: string;
  let jaroSales: string;
  let jaroOther: string;
  let jaroExpense: string;
  let moloSales: string;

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
  /** Runs as the user (or anon) and always rolls back; returns the rows or the error. */
  async function attempt(user: string | null, sql: string, params: unknown[] = []) {
    await db.query("begin");
    if (user) await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query(`set local role ${user ? "authenticated" : "anon"}`);
    try {
      return { rows: (await db.query(sql, params)).rows, error: null as string | null };
    } catch (e) {
      return { rows: [] as Record<string, unknown>[], error: (e as Error).message };
    } finally {
      await db.query("rollback");
    }
  }
  const seen = async (user: string | null) => {
    const r = await attempt(user, `select client_id::text as c from public.coa_mapping_rules`);
    return r.error ? [] : [...new Set(r.rows.map((x) => x.c as string))].sort();
  };
  const add = (user: string, client: string, kind: string, value: string, account: string, note = "", priority = 100) =>
    as(user, `select * from public.add_coa_rule($1, $2, $3, $4, $5, $6)`, [client, kind, value, account, note, priority]).then((r) => r.rows[0]);
  const propose = (ai: string, client: string, kind: string, value: string, account: string, note = "Every GrabFood remittance in 2026 went to Sales – Online.") =>
    as(ai, `select * from public.ai_propose_coa_rule($1, $2, $3, $4, $5)`, [client, kind, value, account, note]).then((r) => r.rows[0]);
  const setClerk = (v: { enabled?: boolean; books_level?: string; client?: string | null }) =>
    db.query(
      `update public.ai_employees set enabled = coalesce($2, enabled), books_level = coalesce($3, books_level) where user_id = $1`,
      [CLERK, v.enabled ?? null, v.books_level ?? null],
    ).then(async () => {
      if (v.client !== undefined) {
        await db.query(`delete from public.ai_assignments where ai_user_id = $1`, [CLERK]);
        if (v.client) await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [CLERK, v.client]);
      }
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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, REVIEWER, OTHER, CONTACT, CLERK, BATCH_AI, MARKETER]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $5, 'Owner', 'owner'), ($2, $5, 'Preparer', 'staff'), ($3, $5, 'Reviewer', 'staff'), ($4, $5, 'Other', 'staff')`,
      [OWNER, PREPARER, REVIEWER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Jaro Eatery', 'corporation') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9972', 'Molo Bakery', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer'), ($4, $5, 'preparer')`, [jaro, PREPARER, REVIEWER, molo, OTHER]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name, access) values ($1, $2, 'Owner of Jaro Eatery', 'full')`, [jaro, CONTACT]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2027-01-01', $2)`, [jaro, JSON.stringify(templatePayload("stock_corporation"))]);
    await as(OTHER, `select public.setup_books($1, 'stock_corporation', '2027-01-01', $2)`, [molo, JSON.stringify(templatePayload("stock_corporation"))]);
    const pick = async (client: string, type: string, n = 0) =>
      (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = $2 and control is null and active order by code offset $3 limit 1`, [client, type, n])).rows[0].id as string;
    [jaroSales, jaroOther, jaroExpense, moloSales] = [await pick(jaro, "revenue"), await pick(jaro, "revenue", 1), await pick(jaro, "expense"), await pick(molo, "revenue")];
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values
         ($1, $3, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'full', true),
         ($2, $3, 'batch_reviewer', 'Batch Reviewer', 'compliance', 'cowork', 'full', true)`,
      [CLERK, BATCH_AI, brand],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true)`,
      [MARKETER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $3), ($2, $3)`, [CLERK, BATCH_AI, jaro]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("staff write through the functions", () => {
    it("lets the Owner and the client's preparer and reviewer add a rule, active at once", async () => {
      const r = await add(PREPARER, jaro, "party_contains", "  GrabFood ", jaroSales, "Gross of commission; commission goes to 6150.", 10);
      expect(r).toMatchObject({ status: "active", source: "preparer", match_value: "GrabFood", proposed_by_user: PREPARER, proposed_by_ai: null, accepted_by: PREPARER, priority: 10 });
      expect(r.accepted_at).not.toBeNull();
      expect((await add(REVIEWER, jaro, "atc", "wc158", jaroOther)).match_value).toBe("WC158");
      expect((await add(OWNER, jaro, "document_kind", "PURCHASE_RECEIPT", jaroExpense)).match_value).toBe("purchase_receipt");
      await add(OTHER, molo, "party_contains", "foodpanda", moloSales);
      // An audit row for each.
      expect((await db.query(`select count(*)::int n from public.audit_log where table_name = 'coa_mapping_rules'`)).rows[0].n).toBe(4);
    });

    it("refuses staff not on the client, portal contacts and AI employees", async () => {
      await expect(add(OTHER, jaro, "party", "Lapaz Foods", jaroSales)).rejects.toThrow(/Client not found/);
      await expect(add(CONTACT, jaro, "party", "Lapaz Foods", jaroSales)).rejects.toThrow(/Client not found/);
      await expect(add(CLERK, jaro, "party", "Lapaz Foods", jaroSales)).rejects.toThrow(/Client not found/);
    });

    it("only maps to the client's own active accounts, and checks the match", async () => {
      await expect(add(PREPARER, jaro, "party", "Lapaz Foods", moloSales)).rejects.toThrow(/this client's chart of accounts/);
      await expect(add(PREPARER, jaro, "atc", "158", jaroSales)).rejects.toThrow(/WC158/);
      await expect(add(PREPARER, jaro, "document_kind", "cor", jaroSales)).rejects.toThrow(/document type that is booked/);
      await expect(add(PREPARER, jaro, "party_contains", "ab", jaroSales)).rejects.toThrow(/at least 3 letters/);
      await expect(add(PREPARER, jaro, "colour", "red", jaroSales)).rejects.toThrow(/Choose what the rule matches/);
      await expect(add(PREPARER, jaro, "party_contains", "grabfood", jaroOther)).rejects.toThrow(/already maps this/);
      // Even the table itself refuses another client's account (composite key).
      await expect(
        db.query(`insert into public.coa_mapping_rules (client_id, match_kind, match_value, account_id, status, source, proposed_by_user) values ($1, 'party', 'X', $2, 'proposed', 'preparer', $3)`, [jaro, moloSales, PREPARER]),
      ).rejects.toThrow(/foreign key/);
    });

    it("has no table write for anyone: insert, update and delete are refused or change nothing", async () => {
      for (const user of [OWNER, PREPARER, CLERK]) {
        const ins = await attempt(user, `insert into public.coa_mapping_rules (client_id, match_kind, match_value, account_id, status, source, proposed_by_user, accepted_by, accepted_at) values ($1, 'party', 'X', $2, 'active', 'preparer', $3, $3, now())`, [jaro, jaroSales, user]);
        expect(ins.error, user).toMatch(/row-level security/);
        expect((await attempt(user, `update public.coa_mapping_rules set status = 'retired' returning id`)).rows, user).toHaveLength(0);
        expect((await attempt(user, `delete from public.coa_mapping_rules returning id`)).rows, user).toHaveLength(0);
      }
    });
  });

  describe("AI employees propose, people decide", () => {
    let proposal: string;

    it("lets an assigned AI employee at Full books propose a rule, always as proposed", async () => {
      const r = await propose(CLERK, jaro, "party", "123-456-789-00000", jaroExpense);
      expect(r).toMatchObject({ status: "proposed", source: "ai_pattern", proposed_by_ai: CLERK, proposed_by_user: null, accepted_at: null });
      proposal = r.id;
      await expect(propose(CLERK, jaro, "party", "123-456-789-00000", jaroExpense)).rejects.toThrow(/already proposed or active/);
      await expect(propose(CLERK, jaro, "party", "Lapaz Foods", jaroSales, "short")).rejects.toThrow(/reason/);
      await expect(propose(CLERK, jaro, "party", "Lapaz Foods", moloSales)).rejects.toThrow(/this client's chart of accounts/);
      await expect(
        as(CLERK, `select public.ai_propose_coa_rule($1, 'party', 'Lapaz Foods', $2, 'A pattern in twelve months of entries.', 100, 'preparer')`, [jaro, jaroSales]),
      ).rejects.toThrow(/pattern in past entries or a meeting/);
    });

    it("refuses an AI employee at Summary or None books, unassigned, switched off, and Marketing", async () => {
      for (const level of ["summary", "none"]) {
        await setClerk({ books_level: level });
        await expect(propose(CLERK, jaro, "party", "Lapaz Foods", jaroSales), level).rejects.toThrow(/Full books access/);
      }
      await setClerk({ books_level: "full", client: molo });
      await expect(propose(CLERK, jaro, "party", "Lapaz Foods", jaroSales)).rejects.toThrow(/Not one of your clients/);
      await setClerk({ enabled: false, client: jaro });
      await expect(propose(CLERK, jaro, "party", "Lapaz Foods", jaroSales)).rejects.toThrow(/switched-on AI employee/);
      await setClerk({ enabled: true });
      await expect(propose(MARKETER, jaro, "party", "Lapaz Foods", jaroSales)).rejects.toThrow(/allowed client data/);
    });

    it("never lets an AI employee accept, reject or retire a rule", async () => {
      for (const fn of ["accept_coa_rule($1)", "reject_coa_rule($1)", "retire_coa_rule($1)"]) {
        await expect(as(CLERK, `select public.${fn}`, [proposal]), fn).rejects.toThrow(/Rule not found/);
      }
      expect((await db.query(`select status from public.coa_mapping_rules where id = $1`, [proposal])).rows[0].status).toBe("proposed");
    });

    it("lets only the Owner or the client's preparer or reviewer accept, reject or retire", async () => {
      await expect(as(OTHER, `select public.accept_coa_rule($1)`, [proposal])).rejects.toThrow(/Rule not found/);
      await expect(as(CONTACT, `select public.accept_coa_rule($1)`, [proposal])).rejects.toThrow(/Rule not found/);
      const accepted = (await as(REVIEWER, `select * from public.accept_coa_rule($1)`, [proposal])).rows[0];
      expect(accepted).toMatchObject({ status: "active", accepted_by: REVIEWER, proposed_by_ai: CLERK });
      await expect(as(REVIEWER, `select public.accept_coa_rule($1)`, [proposal])).rejects.toThrow(/already active/);
      await expect(as(PREPARER, `select public.reject_coa_rule($1)`, [proposal])).rejects.toThrow(/Only a proposed rule/);
      const retired = (await as(PREPARER, `select * from public.retire_coa_rule($1, 'Supplier now sells us equipment')`, [proposal])).rows[0];
      expect(retired).toMatchObject({ status: "retired", retired_by: PREPARER, retired_reason: "Supplier now sells us equipment" });

      const second = await propose(CLERK, jaro, "party_contains", "meralco", jaroExpense, "Twelve monthly Meralco bills went to this account.");
      const rejected = (await as(OWNER, `select * from public.reject_coa_rule($1, 'Utilities, not this account')`, [second.id])).rows[0];
      expect(rejected).toMatchObject({ status: "retired", accepted_at: null, retired_reason: "Utilities, not this account" });
      // A proposal that would duplicate an active rule cannot be accepted until the old one is retired.
      const dup = await propose(CLERK, jaro, "party_contains", "grabfood", jaroOther, "Recent GrabFood remittances went to this account.");
      await expect(as(PREPARER, `select public.accept_coa_rule($1)`, [dup.id])).rejects.toThrow(/already maps this/);
    });
  });

  describe("who reads the rules", () => {
    it("staff with access, the AI employee at Full books on its client; never contacts, anon or Marketing", async () => {
      await setClerk({ books_level: "full", enabled: true, client: jaro });
      expect(await seen(OWNER)).toEqual([jaro, molo].sort());
      expect(await seen(PREPARER)).toEqual([jaro]);
      expect(await seen(REVIEWER)).toEqual([jaro]);
      expect(await seen(OTHER)).toEqual([molo]);
      expect(await seen(CONTACT)).toEqual([]);
      expect(await seen(null)).toEqual([]);
      expect(await seen(CLERK)).toEqual([jaro]);
      expect(await seen(MARKETER)).toEqual([]);
      for (const level of ["summary", "none"]) {
        await setClerk({ books_level: level });
        expect(await seen(CLERK), level).toEqual([]);
      }
      await setClerk({ books_level: "full", client: molo });
      expect(await seen(CLERK), "assigned to another client").toEqual([molo]);
      await setClerk({ client: null });
      expect(await seen(CLERK), "unassigned").toEqual([]);
      await setClerk({ enabled: false, client: jaro });
      expect(await seen(CLERK), "switched off").toEqual([]);
      await setClerk({ enabled: true });
    });
  });

  describe("the connector tools and the suggestions", () => {
    const conn = (): Connector => ({ connect: async () => Object.assign(db, { release() {} }) });
    const caller = (userId: string, booksLevel = "full") => ({ userId, booksLevel }) as unknown as AiCaller;

    it("coa_rules lists the client's rules; propose_coa_rule saves a proposal and refuses below Full", async () => {
      const out = (await asAi(conn(), CLERK, true, (q) => coaRules.run({ db: q, caller: caller(CLERK), today: "2027-02-01", noteClient() {} }, { client: "TC-9971", include_retired: true }))) as {
        rules: { match_value: string; status: string; reason: string | null; account_code: string | null }[];
      };
      const grab = out.rules.find((r) => r.match_value === "GrabFood" && r.status === "active")!;
      expect(grab.reason).toBe("Gross of commission; commission goes to 6150.");
      expect(grab.account_code).toBeTruthy();
      expect(out.rules.map((r) => r.status)).toContain("rejected");

      const code = (await db.query(`select code from public.ledger_accounts where id = $1`, [jaroExpense])).rows[0].code;
      const saved = (await asAi(conn(), CLERK, false, (q) =>
        proposeCoaRule.run(
          { db: q, caller: caller(CLERK), today: "2027-02-01", noteClient() {} },
          { client: "TC-9971", match_kind: "atc", match_value: "WI010", account_code: code, reason: "Every 2307 with WI010 was a professional fee.", priority: 50, source: "ai_pattern" },
        ),
      )) as { status: string; rule_id: string };
      expect(saved.status).toBe("proposed");
      await expect(
        asAi(conn(), CLERK, false, (q) =>
          proposeCoaRule.run(
            { db: q, caller: caller(CLERK, "summary"), today: "2027-02-01", noteClient() {} },
            { client: "TC-9971", match_kind: "atc", match_value: "WI011", account_code: code, reason: "Every 2307 with WI011 was a professional fee.", priority: 50, source: "ai_pattern" },
          ),
        ),
      ).rejects.toThrow(/Full books access/);
      expect((await db.query(`select status from public.coa_mapping_rules where id = $1`, [saved.rule_id])).rows[0].status).toBe("proposed");
    });

    it("read_batch shows the matching active rule, with its reason, before the history", async () => {
      const rows = [
        { row: 3, fields: { date: "2027-01-05", number: "SI 1", party_kind: "non_individual", party_name: "GrabFood Philippines Inc.", party_tin: "111-222-333-00000", vatable: "11200.00", vat: "1200.00", total: "11200.00", payment_terms: "charge" } },
        { row: 4, fields: { date: "2027-01-06", number: "SI 2", party_kind: "non_individual", party_name: "Lapaz Foods", party_tin: "444-555-666-00000", vatable: "11200.00", vat: "1200.00", total: "11200.00", payment_terms: "charge" } },
      ];
      const batch = (await as(PREPARER, `select public.stage_batch($1, 'sales', 'jan.xlsx', $2) as id`, [jaro, JSON.stringify(rows)])).rows[0].id as string;
      const out = (await asAi(conn(), BATCH_AI, true, (q) => readBatch.run({ db: q, caller: caller(BATCH_AI), today: "2027-02-01", noteClient() {} }, { batch_id: batch, from_row: 1, limit: 10, only_flagged: false }))) as {
        rows: { row: number; mapping_rule: string | null; flags: string[] }[];
      };
      const grab = out.rows.find((r) => r.row === 3)!;
      expect(grab.mapping_rule).toMatch(/^Rule: Supplier or customer name contains “GrabFood” → \S+ .+ — Gross of commission; commission goes to 6150\.$/);
      expect(grab.flags.join(" ")).toContain("Rule: ");
      expect(out.rows.find((r) => r.row === 4)!.mapping_rule).toBeNull();
    });
  });
});
