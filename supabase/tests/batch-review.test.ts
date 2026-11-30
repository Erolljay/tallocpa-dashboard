/**
 * Batch files reviewed before they reach the books (migration 20270113000005_batch_review.sql):
 * the client (or staff) stages a checked file; the Batch Reviewer reads it and saves a
 * draft; staff post it with the account titles they chose. Nothing posts without the AI
 * review except by the Owner with a reason.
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
const DB_NAME = "batch_review_test";

const OWNER = "00000000-0000-0000-0000-000000000e01";
const STAFF = "00000000-0000-0000-0000-000000000e02";
const OTHER_STAFF = "00000000-0000-0000-0000-000000000e03";
const CONTACT = "00000000-0000-0000-0000-000000000e04";
const VIEWER = "00000000-0000-0000-0000-000000000e05";
const REVIEWER_AI = "00000000-0000-0000-0000-000000000e06";

describe.skipIf(!url)("batch files: staged, reviewed by the AI, posted by staff", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  const acct: Record<string, string> = {};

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
  const sale = (row: number, number: string, party: string, tin: string, extra: Record<string, string> = {}) => ({
    row,
    fields: { date: "2027-01-05", number, party_kind: "non_individual", party_name: party, party_tin: tin, vatable: "10000.00", vat: "1200.00", total: "11200.00", payment_terms: "charge", ...extra },
  });
  const stage = (user: string, rows: unknown[], name = "january.xlsx") =>
    as(user, `select public.stage_batch($1, 'sales', $2, $3) as id`, [client, name, JSON.stringify(rows)]).then((r) => r.rows[0].id as string);
  const status = async (id: string) => (await db.query(`select status from public.batch_uploads where id = $1`, [id])).rows[0].status as string;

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, STAFF, OTHER_STAFF, CONTACT, VIEWER, REVIEWER_AI]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Staff', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, STAFF, OTHER_STAFF, brand],
    );
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9961', 'Molo Grocery', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [client, STAFF]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name, access) values ($1, $2, 'Owner of Molo', 'full'), ($1, $3, 'Bookkeeper', 'viewer')`, [client, CONTACT, VIEWER]);
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [client]);
    await as(STAFF, `select public.setup_books($1, 'stock_corporation', '2027-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    // The directory knows one customer by TIN.
    const party = (await db.query(`insert into public.parties (tin, registered_name) values ('111-222-333', 'Lapaz Foods Corporation') returning id`)).rows[0].id;
    await db.query(`insert into public.client_parties (client_id, party_id, role, first_seen, last_seen) values ($1, $2, 'customer', '2026-12-01', '2026-12-01')`, [client, party]);
    await db.query(`insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled) values ($1, $2, 'batch_reviewer', 'Batch Reviewer', 'compliance', 'cowork', 'full', true)`, [REVIEWER_AI, brand]);
    await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [REVIEWER_AI, client]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  let fromPortal: string;

  it("lets the client upload a file that waits for review and posts nothing", async () => {
    fromPortal = await stage(CONTACT, [sale(3, "SI 1001", "Lapaz Foods Corp.", "111-222-333-00000"), sale(4, "SI 1002", "Arevalo Mart", "444-555-666-00000")]);
    const b = (await db.query(`select status, source, row_count, total::text, first_date::text, posted_at from public.batch_uploads where id = $1`, [fromPortal])).rows[0];
    expect(b).toEqual({ status: "waiting_review", source: "portal", row_count: 2, total: "22400.00", first_date: "2027-01-05", posted_at: null });
    expect((await db.query(`select count(*)::int n from public.batch_rows where batch_id = $1`, [fromPortal])).rows[0].n).toBe(2);
    expect((await db.query(`select count(*)::int n from public.documents where batch_id = $1`, [fromPortal])).rows[0].n).toBe(0);
    // The client sees its own file; a viewer cannot upload; staff of other clients cannot either.
    expect((await as(CONTACT, `select count(*)::int n from public.batch_rows where batch_id = $1`, [fromPortal])).rows[0].n).toBe(2);
    await expect(stage(VIEWER, [sale(3, "SI 1003", "X", "999-999-999")])).rejects.toThrow();
    await expect(stage(OTHER_STAFF, [sale(3, "SI 1003", "X", "999-999-999")])).rejects.toThrow(/Client not found/);
  });

  it("gives staff and the Batch Reviewer the same facts, and the client none", async () => {
    const staff = (await as(STAFF, `select public.batch_review_data($1) as d`, [fromPortal])).rows[0].d;
    const ai = (await as(REVIEWER_AI, `select public.batch_review_data($1) as d`, [fromPortal])).rows[0].d;
    expect(ai).toEqual(staff);
    expect(staff.directory).toEqual([{ tin: "111-222-333", branch: "00000", name: "Lapaz Foods Corporation", kind: "non_individual", verified: false, this_client: true }]);
    expect(staff.client_parties).toEqual([{ tin: "111-222-333", branch: "00000", name: "Lapaz Foods Corporation" }]);
    expect(staff.books).toBe(true);
    expect(staff.chart.length).toBeGreaterThan(10);
    await expect(as(CONTACT, `select public.batch_review_data($1)`, [fromPortal])).rejects.toThrow(/Batch file not found/);
    // Without Full books access the AI gets no history, presets or chart.
    await db.query(`update public.ai_employees set books_level = 'summary' where user_id = $1`, [REVIEWER_AI]);
    const summary = (await as(REVIEWER_AI, `select public.batch_review_data($1) as d`, [fromPortal])).rows[0].d;
    expect([summary.books, summary.history, summary.chart]).toEqual([false, null, null]);
    await db.query(`update public.ai_employees set books_level = 'full' where user_id = $1`, [REVIEWER_AI]);
  });

  it("does not post before the AI review, except by the Owner with a reason", async () => {
    await expect(as(STAFF, `select public.post_staged_batch($1, '[]')`, [fromPortal])).rejects.toThrow(/has not reviewed this file yet/);
    await expect(as(OWNER, `select public.post_staged_batch($1, '[]')`, [fromPortal])).rejects.toThrow(/Give the reason/);
    expect(await status(fromPortal)).toBe("waiting_review");
  });

  it("lets the AI read and suggest but not stage, post or set aside", async () => {
    expect((await as(REVIEWER_AI, `select count(*)::int n from public.batch_rows where batch_id = $1`, [fromPortal])).rows[0].n).toBe(2);
    await expect(stage(REVIEWER_AI, [sale(3, "SI 1009", "X", "999-999-999")])).rejects.toThrow(/Client not found/);
    await expect(as(REVIEWER_AI, `select public.post_staged_batch($1, '[]', 'x')`, [fromPortal])).rejects.toThrow(/Batch file not found/);
    await expect(as(REVIEWER_AI, `select public.discard_batch($1, 'x')`, [fromPortal])).rejects.toThrow(/Batch file not found/);
    await as(
      REVIEWER_AI,
      `select public.ai_save_draft('batch_review', $1, 'batch_uploads', $2, $3, 'Row 3 is Lapaz Foods Corporation in the directory.')`,
      [client, fromPortal, JSON.stringify({ rows: [{ row: 3, account_id: acct.sales, account_code: "x", note: "Usual account" }, { row: 4, account_id: acct.service_income ?? acct.sales }] })],
    );
  });

  it("posts with the account titles and names staff chose, and scores the AI", async () => {
    // Row 4 has no account title in the file and staff choose none: refused.
    await expect(as(STAFF, `select public.post_staged_batch($1, $2)`, [fromPortal, JSON.stringify([{ row: 3, account_id: acct.sales }])])).rejects.toThrow(/Row 4: choose the account title/);
    await as(STAFF, `select public.post_staged_batch($1, $2)`, [
      fromPortal,
      JSON.stringify([{ row: 3, account_id: acct.sales, party_name: "Lapaz Foods Corporation" }, { row: 4, account_id: acct.sales }]),
    ]);
    const b = (await db.query(`select status, posted_by, override_reason, booked_count from public.batch_uploads where id = $1`, [fromPortal])).rows[0];
    expect(b).toEqual({ status: "posted", posted_by: STAFF, override_reason: null, booked_count: 2 });
    const docs = (await db.query(
      `select e.approved_fields ->> 'party_name' as party, d.ledger_account_id = $2 as sales, d.status from public.documents d join public.extractions e on e.document_id = d.id where d.batch_id = $1 order by d.batch_row`,
      [fromPortal, acct.sales],
    )).rows;
    expect(docs).toEqual([{ party: "Lapaz Foods Corporation", sales: true, status: "posted" }, { party: "Arevalo Mart", sales: true, status: "posted" }]);
    const draft = (await db.query(`select status, decided_by, decision_note from public.ai_drafts where subject_id = $1`, [fromPortal])).rows[0];
    const twoSuggested = acct.service_income ? "1 of 2" : "2 of 2";
    expect(draft).toEqual({ status: "accepted", decided_by: STAFF, decision_note: `Posted: ${twoSuggested} suggested account titles taken.` });
    await expect(as(STAFF, `select public.post_staged_batch($1, '[]')`, [fromPortal])).rejects.toThrow(/already posted/);
  });

  it("lets the Owner post without the AI review, with the reason kept", async () => {
    const id = await stage(STAFF, [{ ...sale(3, "SI 2001", "Arevalo Mart", "444-555-666"), account_id: acct.sales }]);
    expect((await db.query(`select source from public.batch_uploads where id = $1`, [id])).rows[0].source).toBe("staff");
    await as(OWNER, `select public.post_staged_batch($1, '[]', 'Deadline today; desk down')`, [id]);
    expect((await db.query(`select status, override_reason from public.batch_uploads where id = $1`, [id])).rows[0]).toEqual({ status: "posted", override_reason: "Deadline today; desk down" });
  });

  it("posts a large file in parts, resumes after a part that fails, and keeps its months from being locked meanwhile", async () => {
    const rows = [3, 4, 5, 6, 7].map((n) => ({ ...sale(n, `SI 40${n}`, "Arevalo Mart", "444-555-666", { date: "2027-02-0" + n }), account_id: acct.sales }));
    // Row 6 is a charge sale with an other deduction, which the Books refuse: its part fails.
    rows[3].fields = { ...rows[3].fields, other_deduction: "50.00" } as typeof rows[3]["fields"];
    const id = await stage(STAFF, rows, "february.xlsx");
    await as(REVIEWER_AI, `select public.ai_save_draft('batch_review', $1, 'batch_uploads', $2, '{"rows": []}', 'ok')`, [client, id]);
    // A file still to review counts as waiting in the months it covers, which keeps them from being locked.
    const waiting = async (month: string) => (await db.query(`select private.books_inbox_waiting($1, $2) as n`, [client, month])).rows[0].n as number;
    expect([await waiting("2027-02-01"), await waiting("2027-03-01")]).toEqual([1, 0]);

    const post = (limit: number, choices: unknown[] = []) => as(STAFF, `select public.post_staged_batch($1, $2, null, $3) as left`, [id, JSON.stringify(choices), limit]).then((r) => r.rows[0].left as number);
    expect(await post(2)).toBe(3);
    expect(await status(id)).toBe("posting");
    // A part posted cannot be set aside.
    await expect(as(STAFF, `select public.discard_batch($1, 'x')`, [id])).rejects.toThrow(/Part of this file is already posted/);
    // The next part reaches row 6 and stops there, posting none of that part.
    expect((await db.query(`select count(*)::int n from public.documents where batch_id = $1`, [id])).rows[0].n).toBe(2);
    await expect(post(2)).rejects.toThrow(/Row 6: An other deduction is booked only on a cash sale/);
    // The row is corrected (the test drops the deduction), and the rest posts.
    await db.query(`update public.batch_rows set fields = fields - 'other_deduction' where batch_id = $1 and row_no = 6`, [id]);
    expect(await post(100)).toBe(0);
    const b = (await db.query(`select status, booked_count, total::text from public.batch_uploads where id = $1`, [id])).rows[0];
    expect(b).toEqual({ status: "posted", booked_count: 5, total: "56000.00" });
    expect(await waiting("2027-02-01")).toBe(0);
    expect((await db.query(`select count(*)::int n from public.book_invoices i join public.documents d on d.id = i.document_id where d.batch_id = $1 and i.voided_at is null`, [id])).rows[0].n).toBe(5);
  });

  it("keeps a POS day's machine (MIN) on the posted document", async () => {
    await db.query(`insert into public.client_pos_machines (client_id, min, z_frequency) values ($1, 'MIN-0001', 'daily')`, [client]);
    const id = await stage(STAFF, [{ ...sale(3, "Z 0301", "Walk-in", "", { date: "2027-03-01" }), account_id: acct.sales, pos_min: "min-0001" }, { ...sale(4, "SI 0302", "Arevalo Mart", "444-555-666", { date: "2027-03-02" }), account_id: acct.sales }], "march.xlsx");
    expect((await db.query(`select row_no, pos_min from public.batch_rows where batch_id = $1 order by row_no`, [id])).rows).toEqual([{ row_no: 3, pos_min: "MIN-0001" }, { row_no: 4, pos_min: null }]);
    await as(OWNER, `select public.post_staged_batch($1, '[]', 'POS test')`, [id]);
    const posted = (await db.query(`select d.batch_row, e.approved_fields ->> 'pos_min' as pos_min from public.documents d join public.extractions e on e.document_id = d.id where d.batch_id = $1 order by d.batch_row`, [id])).rows;
    expect(posted).toEqual([{ batch_row: 3, pos_min: "MIN-0001" }, { batch_row: 4, pos_min: null }]);
  });

  it("lets the uploader set a waiting file aside, withdrawing the AI's draft", async () => {
    const id = await stage(CONTACT, [sale(3, "SI 3001", "Arevalo Mart", "444-555-666")]);
    await as(REVIEWER_AI, `select public.ai_save_draft('batch_review', $1, 'batch_uploads', $2, '{"rows": []}', 'ok')`, [client, id]);
    await expect(as(CONTACT, `select public.discard_batch($1, '')`, [id])).rejects.toThrow(/Give the reason/);
    await as(CONTACT, `select public.discard_batch($1, 'Wrong month')`, [id]);
    expect(await status(id)).toBe("discarded");
    expect((await db.query(`select status from public.ai_drafts where subject_id = $1`, [id])).rows[0].status).toBe("withdrawn");
  });

  it("gives the client what its own file is checked against, and nobody else's", async () => {
    const ctx = (await as(CONTACT, `select public.batch_upload_context($1, 'sales', $2) as c`, [client, JSON.stringify([{ number: "si 1001" }, { number: "SI 9999" }])])).rows[0].c;
    expect(ctx.books_start).toBe("2027-01-01");
    expect(ctx.accounts.length).toBeGreaterThan(10);
    // SI 1001 was posted above: already in the register.
    expect(ctx.existing).toEqual([{ number: "SI 1001", party_tin: "111-222-333-00000" }]);
    await expect(as(OTHER_STAFF, `select public.batch_upload_context($1, 'sales')`, [client])).rejects.toThrow(/Client not found/);
  });
});
