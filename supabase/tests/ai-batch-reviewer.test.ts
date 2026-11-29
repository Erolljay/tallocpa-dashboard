/**
 * The Batch Reviewer through the connector (src/lib/batch/ai-tools.ts; migration
 * 20270113000003_batch_review.sql): it finds waiting files, reads them with the app's
 * findings (parties against the directory, the usual account per party, totals), and
 * saves one draft per file. Staff post with its suggestions.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashKey, newKey } from "../../src/lib/ai/credentials";
import { templatePayload } from "../../src/lib/ledger/coa";
import { handleMcp } from "../../src/lib/mcp/handler";
import type { Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "ai_batch_reviewer_test";

const OWNER = "00000000-0000-0000-0000-00000000f101";
const STAFF = "00000000-0000-0000-0000-00000000f102";
const CONTACT = "00000000-0000-0000-0000-00000000f103";
const REVIEWER = "00000000-0000-0000-0000-00000000f1a1";
const NOW = new Date("2027-02-05T02:00:00Z");

describe.skipIf(!url)("AI Batch Reviewer: waiting files, findings, one draft per file", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let conn: Connector;
  let client: string;
  let other: string;
  let batch: string;
  const acct: Record<string, { id: string; code: string }> = {};
  const key = newKey();
  let id = 0;

  type Reply = { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] }; error?: { message: string } };
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await handleMcp(conn, { aiKey: "batch_reviewer", authorization: `Bearer ${key}`, body: { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, now: NOW })).json as Reply;
  const ok = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await call(name, args);
    expect(r.result?.isError, r.result?.content?.[0]?.text).toBeFalsy();
    return r.result!.structuredContent as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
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
  const purchase = (row: number, number: string, party: string, tin: string, account?: string) => ({
    row,
    ...(account ? { account_id: account } : {}),
    fields: { date: "2027-01-10", number, party_kind: "non_individual", party_name: party, party_tin: tin, vatable: "1000.00", vat: "120.00", total: "1120.00", slp_category: "other_goods", payment_terms: "cash" },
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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, STAFF, CONTACT, REVIEWER]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Staff', 'staff')`, [OWNER, STAFF, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Jaro Bakeshop', 'corporation') returning id`, [brand])).rows[0].id;
    other = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9972', 'Not Mine Inc', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name, access) values ($1, $2, 'Owner of Jaro', 'full')`, [client, CONTACT]);
    await as(STAFF, `select public.setup_books($1, 'stock_corporation', '2027-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, code, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = { id: r.id, code: r.code };
    // The directory: flour supplier, verified.
    await db.query(`insert into public.parties (tin, registered_name, verified_at, verified_by) values ('111-222-333', 'Panay Flour Mills Corporation', now(), $1)`, [OWNER]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values ($1, $2, 'batch_reviewer', 'Batch Reviewer', 'compliance', 'cowork', 'full', true)`,
      [REVIEWER, brand],
    );
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [REVIEWER, client]);
    await db.query(`insert into public.ai_credentials (ai_user_id, token_hash, token_hint, created_at, expires_at) values ($1, $2, right($3, 4), '2027-01-01', '2027-06-01')`, [REVIEWER, hashKey(key), key]);
    await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) values ($1, 'batches_to_review'), ($1, 'read_batch'), ($1, 'suggest_batch_review')`, [REVIEWER]);
    // History: the client booked this supplier to Office Supplies before; posting also presets it for the supplier.
    await as(OWNER, `select public.post_batch($1, 'purchases', 'december.xlsx', $2)`, [
      client,
      JSON.stringify([{ ...purchase(3, "OR 1", "Panay Flour Mills Corporation", "111-222-333", acct.office_supplies.id), fields: { ...purchase(3, "OR 1", "Panay Flour Mills Corporation", "111-222-333").fields, date: "2027-01-02" } }]),
    ]);
    // The client's January file: flour to the wrong account, a mistyped TIN, and a row without an account.
    batch = (await as(CONTACT, `select public.stage_batch($1, 'purchases', 'january.xlsx', $2) as id`, [
      client,
      JSON.stringify([
        purchase(3, "OR 10", "PANAY FLOUR MILLS CORP.", "111-222-333-00000", acct.repairs_maintenance.id),
        purchase(4, "OR 11", "Jaro Water Station", "111-222-333"),
        purchase(5, "OR 12", "Panay Flour Mills Corporation", "111-222-333"),
      ]),
    ])).rows[0].id;
    await as(CONTACT, `select public.stage_batch($1, 'purchases', 'not-mine.xlsx', $2)`, [client, JSON.stringify([purchase(3, "OR 99", "X", "999-999-999")])]).catch(() => undefined);
    void other;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("lists the files waiting for review", async () => {
    const r = await ok("batches_to_review");
    expect(r.files.map((f: { file_name: string }) => f.file_name)).toEqual(["january.xlsx", "not-mine.xlsx"]);
    expect(r.files[0]).toMatchObject({ client_code: "TC-9971", register: "purchases", rows: 3, uploaded_by: "client (portal)", my_review: "none" });
  });

  it("reads a file with the app's findings", async () => {
    const r = await ok("read_batch", { batch_id: batch });
    expect(r.rows.map((x: { party_status: string }) => x.party_status)).toEqual(["same", "different", "same"]);
    expect(r.rows[1].flags[0]).toBe("TIN 111-222-333 is Panay Flour Mills Corporation in the directory, not Jaro Water Station: wrong TIN or wrong name?");
    expect(r.rows[0]).toMatchObject({ account_status: "differs", usual_account: `${acct.office_supplies.code} Office Supplies (preset)` });
    expect(r.rows[2].account_status).toBe("missing");
    expect(Array.isArray(r.chart_of_accounts)).toBe(true);
    expect((await ok("read_batch", { batch_id: batch, only_flagged: true, limit: 1 })).next_from_row).toBe(4);
  });

  it("saves one draft per file, refusing accounts outside the chart", async () => {
    const bad = await call("suggest_batch_review", { batch_id: batch, memo: "January purchases look complete.", rows: [{ row: 3, account_code: "9999" }] });
    expect(bad.result?.isError).toBe(true);
    const r = await ok("suggest_batch_review", {
      batch_id: batch,
      memo: "Flour from Panay Flour Mills goes to Office Supplies as before. Row 4 has the flour supplier's TIN on a water station.",
      rows: [
        { row: 3, account_code: acct.office_supplies.code, note: "Usual account for this supplier" },
        { row: 4, note: "TIN belongs to Panay Flour Mills; ask the client for the water station's TIN" },
        { row: 5, account_code: acct.office_supplies.code },
      ],
    });
    expect(r).toMatchObject({ saved: true, rows_in_review: 3, still_without_account: 1 });
    expect((await ok("batches_to_review")).already_reviewed).toBe(1);
  });

  it("lets staff post with its suggestions", async () => {
    await as(STAFF, `select public.post_staged_batch($1, $2)`, [
      batch,
      JSON.stringify([{ row: 3, account_id: acct.office_supplies.id }, { row: 4, account_id: acct.office_supplies.id }, { row: 5, account_id: acct.office_supplies.id }]),
    ]);
    const d = (await db.query(`select status, decision_note from public.ai_drafts where subject_id = $1`, [batch])).rows[0];
    expect(d).toEqual({ status: "accepted", decision_note: "Posted: 2 of 2 suggested account titles taken." });
    const r = await call("suggest_batch_review", { batch_id: batch, memo: "Another review after posting is refused." });
    expect(r.result?.isError).toBe(true);
  });
});
