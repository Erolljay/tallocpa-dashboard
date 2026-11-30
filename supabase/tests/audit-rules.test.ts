/**
 * Second Memory, step 9 (migration 20270116000002_audit_rules.sql; docs/SECOND-MEMORY.md
 * §12.1, §12.2, §13; DECISIONS Q94, Q95):
 *
 *   - the seven BIR audit rule cards, seeded from docs/bir-audit-rules: five approved,
 *     two on hold, each exactly as its file;
 *   - the eight audit-risk thresholds the Audit Risk Check (step 10) reads, as set;
 *   - only the Owner changes a card's approval or a threshold, through two functions;
 *     every change is in the audit log;
 *   - all staff read both; portal contacts, strangers and anon read nothing; switched-on
 *     AI employees read both (firm reference, Marketing included) and change nothing;
 *   - the audit_rules connector tool.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditRules } from "../../src/lib/audit/ai-tools";
import { cardKey, parseCard } from "../../src/lib/audit/cards";
import { readmeRows } from "../../src/lib/audit/readme";
import { classify, toThreshold } from "../../src/lib/audit/thresholds";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "audit_rules_test";
const CARDS_DIR = path.join(root, "..", "docs/bir-audit-rules");

const OWNER = "00000000-0000-0000-0000-00000000f101";
const PREPARER = "00000000-0000-0000-0000-00000000f102";
const REVIEWER = "00000000-0000-0000-0000-00000000f103";
const CONTACT = "00000000-0000-0000-0000-00000000f104";
const STRANGER = "00000000-0000-0000-0000-00000000f105";
const CLERK = "00000000-0000-0000-0000-00000000f1a1";
const MARKETER = "00000000-0000-0000-0000-00000000f1a2";

const TABLES = ["audit_rules", "audit_risk_thresholds"];

describe.skipIf(!url)("BIR audit rules library and audit-risk thresholds", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;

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
    if (user) {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
    } else await db.query("set local role anon");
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
  const approve = (user: string, key: string, approval: string, note: string | null = null) =>
    as(user, `select public.set_audit_rule_approval($1, $2, $3)`, [key, approval, note]);
  const setThreshold = (user: string, key: string, amber: number | null, red: number | null, amberIncl: boolean | null = null, redIncl: boolean | null = null, notes: string | null = null) =>
    as(user, `select public.set_audit_risk_threshold($1, $2, $3, $4, $5, $6)`, [key, amber, red, amberIncl, redIncl, notes]);
  const threshold = async (key: string) => (await db.query(`select * from public.audit_risk_thresholds where key = $1`, [key])).rows[0];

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, REVIEWER, CONTACT, STRANGER, CLERK, MARKETER]]);
    brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    const client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Jaro Hardware', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Hardware')`, [client, CONTACT]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values ($1, $2, 'pre_review_assistant', 'Pre-Review Assistant', 'compliance', 'both', 'full', true)`,
      [CLERK, brand],
    );
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, client_data, enabled) values ($1, $2, 'marketing_team', 'Marketing Team', 'marketing', 'claude_code', false, true)`,
      [MARKETER, brand],
    );
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  describe("the seeded rule cards", () => {
    it("has the seven BIR cards: five approved by the Owner on 30 Nov 2026, two on hold (Q94); and two SEC drafts (Q100)", async () => {
      const all = (await db.query(`select key, approval, approved_by, approved_at, approval_note, verification from public.audit_rules order by sort_order`)).rows;
      // The SEC GIS and AFS cards (migration 20270120000001): drafts, sources to be confirmed.
      expect(all.filter((r) => r.key.startsWith("sec-")).map((r) => [r.key, r.approval, r.approved_at])).toEqual([["sec-gis-30-days", "draft", null], ["sec-afs-filing-schedule", "draft", null]]);
      const rows = all.filter((r) => !r.key.startsWith("sec-"));
      expect(rows.map((r) => r.key)).toEqual(["rmo-22-2026", "rmo-01-2026", "rmo-06-2026", "rmc-14-2026", "rmo-05-2012", "rr-12-1999-due-process", "nirc-203-222-prescription"]);
      const approved = rows.filter((r) => r.approval === "approved");
      expect(approved.map((r) => r.key).sort()).toEqual(["rmc-14-2026", "rmo-01-2026", "rmo-05-2012", "rmo-06-2026", "rmo-22-2026"]);
      for (const r of approved) {
        expect(r.approved_by).toBeNull();
        expect(new Date(r.approved_at).toISOString()).toBe("2026-11-29T16:00:00.000Z");
        expect(r.approval_note).toBe("APPROVED by the Owner, 30 Nov 2026");
        expect(r.verification).toBe("official");
      }
      const held = rows.filter((r) => r.approval === "on_hold");
      expect(held.map((r) => r.key).sort()).toEqual(["nirc-203-222-prescription", "rr-12-1999-due-process"]);
      for (const r of held) {
        expect(r.approved_at).toBeNull();
        expect(r.verification).toBe("secondary");
      }
    });

    it("keeps each card exactly as its file in docs/bir-audit-rules", async () => {
      const readme = new Map(readmeRows(readFileSync(path.join(CARDS_DIR, "README.md"), "utf8")).map((r) => [cardKey(r.file), r]));
      const files = readdirSync(CARDS_DIR).filter((f) => f !== "README.md");
      expect(files).toHaveLength(7);
      for (const f of files) {
        const c = parseCard(readFileSync(path.join(CARDS_DIR, f), "utf8"));
        const row = (await db.query(`select *, researched_on::text as researched_on from public.audit_rules where key = $1`, [cardKey(f)])).rows[0];
        expect(row, f).toBeDefined();
        expect(row).toMatchObject({
          issuance: c.issuance, title: c.title, date_issued: c.dateIssued, effectivity: c.effectivity, status: c.status, supersedes: c.supersedes,
          official_source: c.officialSource, verified_against: c.verifiedAgainst, approval: c.approval, body_md: c.body, researched_on: c.researchedOn,
          summary: readme.get(cardKey(f))!.summary, date_label: readme.get(cardKey(f))!.date, status_label: readme.get(cardKey(f))!.status,
        });
      }
    });

    it("an approved card always has when; any other state has no approver", async () => {
      await expect(db.query(`update public.audit_rules set approved_at = null where key = 'rmo-22-2026'`)).rejects.toThrow(/audit_rules_approved/);
      await expect(db.query(`update public.audit_rules set approved_by = $1 where key = 'rr-12-1999-due-process'`, [OWNER])).rejects.toThrow(/audit_rules_approved/);
    });
  });

  describe("the seeded thresholds", () => {
    it("has exactly the eight keys step 10 reads, with these limits", async () => {
      const rows = (await db.query(`select key, direction, amber::float8 as amber, red::float8 as red, amber_inclusive, red_inclusive, unit, rule_key from public.audit_risk_thresholds order by sort_order`)).rows;
      expect(rows).toEqual([
        { key: "benchmark_gap", direction: "above", amber: 15, red: 30, amber_inclusive: false, red_inclusive: false, unit: "pct", rule_key: "rmo-05-2012" },
        { key: "sales_drop", direction: "above", amber: 20, red: 30, amber_inclusive: true, red_inclusive: true, unit: "pct", rule_key: "rmo-22-2026" },
        { key: "vat_drop", direction: "above", amber: 20, red: 30, amber_inclusive: true, red_inclusive: true, unit: "pct", rule_key: "rmo-22-2026" },
        { key: "input_vat_ratio", direction: "above", amber: null, red: 75, amber_inclusive: true, red_inclusive: false, unit: "pct", rule_key: "rmo-22-2026" },
        { key: "income_tax_ratio", direction: "below", amber: null, red: 2, amber_inclusive: true, red_inclusive: false, unit: "pct", rule_key: "rmo-22-2026" },
        { key: "asset_growth_with_loss", direction: "above", amber: null, red: 50, amber_inclusive: true, red_inclusive: false, unit: "pct", rule_key: "rmo-22-2026" },
        { key: "years_never_audited", direction: "above", amber: null, red: 5, amber_inclusive: true, red_inclusive: false, unit: "years", rule_key: "rmo-22-2026" },
        { key: "third_party_gap", direction: "above", amber: 10, red: 30, amber_inclusive: false, red_inclusive: true, unit: "pct", rule_key: "rmo-22-2026" },
      ]);
      for (const r of (await db.query(`select notes from public.audit_risk_thresholds`)).rows) expect(r.notes.length).toBeGreaterThan(20);
    });

    it("classifies at the stored limits as the rules say", async () => {
      const t = async (key: string) => toThreshold(await threshold(key));
      expect(classify(15, await t("benchmark_gap"))).toBe("green");
      expect(classify(15.5, await t("benchmark_gap"))).toBe("amber");
      expect(classify(30, await t("benchmark_gap"))).toBe("amber");
      expect(classify(30.5, await t("benchmark_gap"))).toBe("red");
      expect(classify(20, await t("sales_drop"))).toBe("amber");
      expect(classify(30, await t("vat_drop"))).toBe("red");
      expect(classify(75, await t("input_vat_ratio"))).toBe("green");
      expect(classify(1.9, await t("income_tax_ratio"))).toBe("red");
      expect(classify(6, await t("years_never_audited"))).toBe("red");
      expect(classify(30, await t("third_party_gap"))).toBe("red");
    });

    it("refuses limits in the wrong order or none at all", async () => {
      await expect(db.query(`update public.audit_risk_thresholds set amber = 40 where key = 'sales_drop'`)).rejects.toThrow(/audit_risk_thresholds_order/);
      await expect(db.query(`update public.audit_risk_thresholds set red = null where key = 'income_tax_ratio'`)).rejects.toThrow(/audit_risk_thresholds_some_limit/);
      await expect(db.query(`update public.audit_risk_thresholds set rule_key = 'no-such-card' where key = 'sales_drop'`)).rejects.toThrow(/foreign key/);
    });
  });

  describe("only the Owner changes them, through the functions", () => {
    it("the Owner approves a card, puts it on hold and back; who and when are kept and logged", async () => {
      await approve(OWNER, "rr-12-1999-due-process", "approved", "Read the RR texts");
      let r = (await db.query(`select approval, approved_by, approved_at, approval_note from public.audit_rules where key = 'rr-12-1999-due-process'`)).rows[0];
      expect(r).toMatchObject({ approval: "approved", approved_by: OWNER, approval_note: "Read the RR texts" });
      expect(r.approved_at).not.toBeNull();
      await approve(OWNER, "rr-12-1999-due-process", "on_hold", "  ");
      r = (await db.query(`select approval, approved_by, approved_at, approval_note from public.audit_rules where key = 'rr-12-1999-due-process'`)).rows[0];
      expect(r).toEqual({ approval: "on_hold", approved_by: null, approved_at: null, approval_note: null });
      const log = (await db.query(`select actor, action from public.audit_log where table_name = 'audit_rules' and actor is not null order by id`)).rows;
      expect(log).toEqual([{ actor: OWNER, action: "UPDATE" }, { actor: OWNER, action: "UPDATE" }]);
    });

    it("refuses an unknown card or approval", async () => {
      await expect(approve(OWNER, "rmo-99-2099", "approved")).rejects.toThrow(/not found/);
      await expect(approve(OWNER, "rmo-22-2026", "maybe")).rejects.toThrow(/Choose approved/);
    });

    it("the Owner changes a threshold; limits are checked; the change is logged", async () => {
      await setThreshold(OWNER, "sales_drop", 15, 25, null, false, "Tighter for 2027");
      expect(await threshold("sales_drop")).toMatchObject({ amber: "15", red: "25", amber_inclusive: true, red_inclusive: false, notes: "Tighter for 2027", updated_by: OWNER });
      await setThreshold(OWNER, "input_vat_ratio", 70, 75);
      expect(await threshold("input_vat_ratio")).toMatchObject({ amber: "70", red: "75" });
      await expect(setThreshold(OWNER, "sales_drop", 40, 30)).rejects.toThrow(/Amber must be at or below red/);
      await expect(setThreshold(OWNER, "income_tax_ratio", 1, 2)).rejects.toThrow(/Amber must be at or above red/);
      await expect(setThreshold(OWNER, "sales_drop", null, null)).rejects.toThrow(/Set an amber or a red/);
      await expect(setThreshold(OWNER, "sales_drop", -1, 30)).rejects.toThrow(/between 0/);
      await expect(setThreshold(OWNER, "years_never_audited", null, 500)).rejects.toThrow(/between 0 and 100 years/);
      await expect(setThreshold(OWNER, "no_such_signal", 1, 2)).rejects.toThrow(/not found/);
      const log = (await db.query(`select count(*)::int as n from public.audit_log where table_name = 'audit_risk_thresholds' and actor = $1`, [OWNER])).rows[0].n;
      expect(log).toBe(2);
      // Back to the seeded values (Q95).
      await setThreshold(OWNER, "sales_drop", 20, 30, true, true, "Firm's own line (Q95): amber at 20%, red at 30%.");
      await setThreshold(OWNER, "input_vat_ratio", null, 75);
    });

    it("staff, reviewers, contacts and AI employees cannot", async () => {
      for (const who of [PREPARER, REVIEWER, CONTACT, STRANGER, CLERK, MARKETER]) {
        await expect(approve(who, "rmo-22-2026", "on_hold"), who).rejects.toThrow(/Only the Owner/);
        await expect(setThreshold(who, "sales_drop", 1, 2), who).rejects.toThrow(/Only the Owner/);
      }
    });

    it("nobody writes the tables directly, the Owner included", async () => {
      for (const who of [OWNER, PREPARER, CLERK, MARKETER]) {
        for (const t of TABLES) {
          const del = await attempt(who, `with d as (delete from public.${t} returning 1) select count(*)::int as n from d`);
          expect(del.error ?? del.rows[0].n, `${who} delete ${t}`).toBe(0);
        }
        expect((await attempt(who, `update public.audit_rules set approval = 'approved', approved_at = now() where key = 'nirc-203-222-prescription' returning 1`)).rows).toHaveLength(0);
        expect((await attempt(who, `update public.audit_risk_thresholds set red = 99 returning 1`)).rows).toHaveLength(0);
        expect((await attempt(who, `insert into public.audit_rules (key, issuance, title, date_issued, date_label, status, status_label, verification) values ('x', 'x', 'x', 'x', 'x', 'x', 'x', 'official')`)).error).toMatch(/row-level security/);
      }
    });
  });

  describe("who reads what", () => {
    it("all staff read every card and threshold", async () => {
      for (const who of [OWNER, PREPARER, REVIEWER]) {
        expect(await count(who, "audit_rules")).toBe(9);
        expect(await count(who, "audit_risk_thresholds")).toBe(8);
      }
    });

    it("portal contacts, strangers and anon read nothing", async () => {
      for (const t of TABLES) {
        expect(await count(CONTACT, t), t).toBe(0);
        expect(await count(STRANGER, t), t).toBe(0);
        const anon = await attempt(null, `select count(*)::int as n from public.${t}`);
        // No table grant for anon (permission denied), or, with Supabase's grants, no policy: no rows.
        if (anon.error) expect(anon.error, t).toMatch(/permission denied/);
        else expect(anon.rows[0].n, t).toBe(0);
      }
    });

    it("switched-on AI employees read both, Marketing included; switched off, nothing", async () => {
      for (const who of [CLERK, MARKETER]) {
        expect(await count(who, "audit_rules")).toBe(9);
        expect(await count(who, "audit_risk_thresholds")).toBe(8);
      }
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [CLERK]);
      for (const t of TABLES) expect(await count(CLERK, t), t).toBe(0);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [CLERK]);
    });
  });

  describe("the audit_rules connector tool", () => {
    const conn: Connector = { connect: async () => Object.assign(db, { release() {} }) };
    const run = (ai: string, input: { key?: string }) =>
      asAi(conn, ai, true, (q) => auditRules.run({ db: q, caller: { userId: ai } as AiCaller, today: "2026-11-30", noteClient() {} }, input));

    it("is read only, for every AI employee (firm reference, no client data)", () => {
      expect(auditRules.effect).toBe("read");
      expect(auditRules.employees).toBe("all");
    });

    it("lists the cards with their approval and the thresholds in words, for Marketing too", async () => {
      for (const who of [CLERK, MARKETER]) {
        const r = (await run(who, {})) as { cards: { key: string; approval: string; caution: string | null }[]; thresholds: { key: string; amber: string; red: string }[] };
        expect(r.cards).toHaveLength(9);
        expect(r.cards.find((c) => c.key === "rmo-22-2026")).toMatchObject({ approval: "Approved", caution: null });
        expect(r.cards.find((c) => c.key === "nirc-203-222-prescription")).toMatchObject({ approval: "On hold", caution: expect.stringMatching(/Do not rely on it/) });
        expect(r.thresholds.map((t) => t.key)).toHaveLength(8);
        expect(r.thresholds.find((t) => t.key === "sales_drop")).toMatchObject({ amber: "20% or more", red: "30% or more" });
        expect(r.thresholds.find((t) => t.key === "income_tax_ratio")).toMatchObject({ amber: "Off", red: "below 2%" });
      }
    });

    it("reads one card in full, and refuses an unknown key", async () => {
      const c = (await run(CLERK, { key: "rmo-05-2012" })) as { issuance: string; body_md: string; approval: string };
      expect(c).toMatchObject({ issuance: "RMO No. 5-2012", approval: "Approved" });
      expect(c.body_md).toMatch(/^# RMO No\. 5-2012/);
      await expect(run(CLERK, { key: "rmo-99-2099" })).rejects.toThrow(/No BIR audit rule card/);
    });

    it("a switched-off AI employee gets nothing", async () => {
      await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [MARKETER]);
      const r = (await run(MARKETER, {})) as { cards: unknown[]; thresholds: unknown[] };
      expect(r.cards).toEqual([]);
      expect(r.thresholds).toEqual([]);
      await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [MARKETER]);
    });
  });
});
