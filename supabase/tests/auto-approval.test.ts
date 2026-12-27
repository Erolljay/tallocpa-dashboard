/**
 * Automatic approval of routine documents (migration 20270211000001;
 * src/lib/documents/auto-approve.ts; docs/AUTO-APPROVAL.md), on a real Postgres:
 *
 *   - off by default; only the Owner switches it; only the service runs it, never an AI
 *     employee, staff or a client;
 *   - watch records what it would have booked and compares it with what staff approved;
 *   - live books nothing until the record proves more than 95%, and stops when it slips;
 *   - a booked document is the same in the Books as one staff approved, with no person named;
 *   - every reason to leave a document for staff;
 *   - staff undo; the rule never decides that document again.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aiRating, checkReading, type AutoApprovalFacts } from "../../src/lib/documents/auto-approve";
import { templatePayload } from "../../src/lib/ledger/coa";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "auto_approval_test";

const OWNER = "00000000-0000-0000-0000-00000000f401";
const PREPARER = "00000000-0000-0000-0000-00000000f402";
const REVIEWER = "00000000-0000-0000-0000-00000000f403";
const OUTSIDER = "00000000-0000-0000-0000-00000000f404";
const CLIENT_USER = "00000000-0000-0000-0000-00000000f405";
const CLERK = "00000000-0000-0000-0000-00000000f4a1";
const TODAY = "2026-05-28";
const TIN = "123-456-789-00000";
const SURE = { date: 0.98, number: 0.98, party_tin: 0.98, vatable: 0.98, vat: 0.98, total: 0.98 };

type Fields = Record<string, string | null>;
type Decision = { id?: string; verdict?: string; reasons?: string[]; booked?: boolean; skipped?: string };

describe.skipIf(!url)("automatic approval of routine documents", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let n = 0;
  const acct: Record<string, string> = {};
  const tax: Record<string, string> = {};
  let usualCode = "";

  async function run(role: string, user: string | null, sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    await db.query(`set local role ${role}`);
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const as = (user: string, sql: string, params: unknown[] = []) => run("authenticated", user, sql, params);
  const service = (sql: string, params: unknown[] = []) => run("service_role", null, sql, params);

  /** A receipt of about ₱1,120 from the usual supplier, May 2026; each its own number and total (the same date and total is a possible duplicate). */
  const receipt = (over: Fields = {}): Fields => {
    n += 1;
    const net = 1000 + n;
    return { date: "2026-05-14", number: `OR-${1000 + n}`, party_name: "Molo Supply", party_tin: TIN, party_address: null, vatable: net.toFixed(2), vat: (net * 0.12).toFixed(2), total: (net * 1.12).toFixed(2), payment_terms: "charge", ...over };
  };
  async function upload(fields: Fields, over: { docType?: string; month?: string; late?: boolean; confidence?: object } = {}) {
    const d = (await db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status, late, created_at)
       values ($1, $2, 'portal', $3, $4, $4, 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'under_review', $5, '2026-05-20T02:00:00Z') returning id`,
      [client, CLIENT_USER, over.docType ?? "purchase_receipt", over.month ?? "2026-05-01", over.late ?? false],
    )).rows[0].id as string;
    await db.query(`insert into public.extractions (document_id, status, fields, confidence) values ($1, 'done', $2, $3)`, [d, JSON.stringify(fields), JSON.stringify(over.confidence ?? SURE)]);
    return d;
  }
  /** One line of the clerk's suggestion: the usual account and VAT category, as staff booked them. */
  const line = (over: Record<string, unknown> = {}) => ({ account_id: acct.office_supplies, account_code: usualCode, tax_code_id: tax["IVAT12-OG"], tax_code: "IVAT12-OG", account_basis: "history", tax_basis: "history", amount: "1000.00", ...over });
  /** The Document Clerk's suggestion, through the only way it can write. */
  const suggest = (d: string, payload: Record<string, unknown> = {}) =>
    as(CLERK, `select public.ai_save_draft('document_review', $1, 'documents', $2, $3, 'The usual account for this supplier.')`, [
      client, d, JSON.stringify({ document_id: d, summary: [], account_id: acct.office_supplies, account_code: "x", lines: [line()], adds_up: true, ...payload }),
    ]);
  /** Staff approve and post it on the usual screen, as the review form sends it. */
  const approve = (d: string, fields: Fields, over: { account?: string; user?: string } = {}) =>
    as(over.user ?? PREPARER, `select public.approve_and_post_document($1, $2, true, $3, $4, null)`, [
      d,
      JSON.stringify({ ...fields, party_name: "Molo Supply Inc.", party_address: "Molo, Iloilo City", party_kind: "non_individual", payment_terms: "cash", payment_account: acct.cash, slp_category: "other_goods" }),
      over.account ?? acct.office_supplies,
      acct.cash,
    ]);
  /** What the app does after a suggestion (src/lib/documents/auto-approve-run.ts). */
  async function decide(d: string, tamper: Fields = {}): Promise<Decision> {
    const facts = (await service(`select public.auto_approval_facts($1) as f`, [d])).rows[0].f as AutoApprovalFacts;
    const { fields, reasons } = checkReading(facts, TODAY);
    return (await service(`select public.auto_approval_decide($1, $2, $3) as r`, [d, JSON.stringify({ ...fields, ...tamper }), reasons])).rows[0].r as Decision;
  }
  const mode = (m: string) => as(OWNER, `select public.set_auto_approval_mode($1)`, [m]);
  const summary = async () => (await as(PREPARER, `select public.auto_approval_summary() as s`)).rows[0].s as { mode: string; booked: number; to_check: number; to_staff: number; record: { checked: number; right: number; wrong: number; proven: boolean; needed: number } };
  const docOf = async (d: string) => (await db.query(`select d.status, x.approved_by, x.approved_at is not null as approved from public.documents d join public.extractions x on x.document_id = d.id where d.id = $1`, [d])).rows[0];
  const entriesOf = async (d: string) =>
    (await db.query(
      `select j.book, j.entry_date::text, j.status, a.code, l.debit::text, l.credit::text, l.party_id is not null as party
       from public.journal_entries j join public.journal_lines l on l.entry_id = j.id join public.ledger_accounts a on a.id = l.account_id
       where j.id in (select journal_entry_id from public.book_invoices where document_id = $1 union select journal_entry_id from public.book_settlements where document_id = $1)
       order by j.book, a.code, l.debit`, [d])).rows;
  const outcomeOf = async (d: string) => (await as(PREPARER, `select outcome, differences from public.auto_approval_list(200) where document_id = $1`, [d])).rows[0] as { outcome: string; differences: string[] } | undefined;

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
    for (const u of [OWNER, PREPARER, REVIEWER, OUTSIDER, CLIENT_USER, CLERK]) await db.query(`insert into auth.users (id) values ($1)`, [u]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    for (const [u, name, role] of [[OWNER, "Owner", "owner"], [PREPARER, "Preparer", "staff"], [REVIEWER, "Reviewer", "reviewer"], [OUTSIDER, "Other staff", "staff"]]) {
      await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, $3, $4)`, [u, brand, name, role]);
    }
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9941', 'Jaro Bakery', 'corporation') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [client, PREPARER, REVIEWER]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Jaro owner')`, [CLIENT_USER, client]);
    await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2020-01-01')`, [client]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [client, JSON.stringify(templatePayload("stock_corporation"))]);
    for (const r of (await db.query(`select id, template_key from public.ledger_accounts where client_id = $1`, [client])).rows) acct[r.template_key] = r.id;
    for (const r of (await db.query(`select id, code from public.tax_codes`)).rows) tax[r.code] = r.id;
    usualCode = (await db.query(`select code from public.ledger_accounts where id = $1`, [acct.office_supplies])).rows[0].code;
    // Not a top withholding agent, except where a test says otherwise.
    await db.query(`update public.clients set top_withholding_agent = false where id = $1`, [client]);
    acct.cash = (await db.query(`select id from public.ledger_accounts where client_id = $1 and control = 'cash' limit 1`, [client])).rows[0].id;
    acct.other = (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = 'expense' and control is null and id <> $2 order by code limit 1`, [client, acct.office_supplies])).rows[0].id;
    await db.query(`insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, enabled, all_clients) values ($1, $2, 'document_clerk', 'Document Clerk', 'compliance', 'both', 'full', true, true)`, [CLERK, brand]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("is off by default: nothing is queued, decided or recorded", async () => {
    const d = await upload(receipt());
    await suggest(d);
    expect((await summary()).mode).toBe("off");
    expect((await service(`select * from public.auto_approval_queue(20)`)).rows).toEqual([]);
    expect(await decide(d)).toEqual({ skipped: "off" });
    expect((await db.query(`select count(*)::int as n from public.auto_approvals`)).rows[0].n).toBe(0);
    await db.query(`delete from public.ai_drafts where subject_id = $1`, [d]);
    await db.query(`delete from public.documents where id = $1`, [d]);
  });

  it("only the Owner switches it, and only the service runs it", async () => {
    for (const u of [PREPARER, REVIEWER, CLIENT_USER, CLERK]) await expect(as(u, `select public.set_auto_approval_mode('live')`)).rejects.toThrow();
    const d = await upload(receipt());
    for (const u of [OWNER, PREPARER, CLIENT_USER, CLERK]) {
      await expect(as(u, `select public.auto_approval_decide($1, '{}', '{}')`, [d])).rejects.toThrow(/permission denied/);
      await expect(as(u, `select public.auto_approval_facts($1)`, [d])).rejects.toThrow(/permission denied/);
      await expect(as(u, `select private.auto_approval_book($1, '{}')`, [d])).rejects.toThrow(/permission denied/);
    }
    // Nor can anyone write the record or the switch directly.
    await expect(as(OWNER, `insert into public.auto_approval_settings (brand_id, mode) select id, 'live' from public.brands where code = 'TC'`)).rejects.toThrow(/row-level security/);
    await db.query(`delete from public.documents where id = $1`, [d]);
    await mode("watch");
    expect((await summary()).mode).toBe("watch");
  });

  it("needs a supplier staff have booked 3 times: new, then short history, then a pass", async () => {
    const first = receipt();
    const d1 = await upload(first);
    await suggest(d1);
    expect(await decide(d1)).toMatchObject({ verdict: "staff", reasons: expect.arrayContaining(["new_party"]), booked: false });
    await approve(d1, first);
    for (let i = 0; i < 2; i++) {
      const f = receipt();
      const d = await upload(f);
      await suggest(d);
      expect((await decide(d)).reasons).toEqual(["short_history"]);
      await approve(d, f);
    }
    const f = receipt();
    const d = await upload(f);
    await suggest(d);
    expect((await service(`select * from public.auto_approval_queue(20) as id`)).rows.map((r) => r.id)).toEqual([d]);
    expect(await decide(d)).toMatchObject({ verdict: "pass", reasons: [], booked: false });
    // Watching: the document and the suggestion wait for staff, as before.
    expect(await docOf(d)).toEqual({ status: "under_review", approved_by: null, approved: false });
    expect((await db.query(`select status from public.ai_drafts where subject_id = $1`, [d])).rows).toEqual([{ status: "open" }]);
    expect(await outcomeOf(d)).toMatchObject({ outcome: "waiting" });
    expect(await decide(d)).toEqual({ skipped: "already decided" });
    // Staff approve the same thing: the rule was right.
    await approve(d, f);
    expect(await outcomeOf(d)).toEqual({ outcome: "right", differences: [] });
    expect((await summary()).record).toEqual({ checked: 1, right: 1, wrong: 0, proven: false, needed: 58 });
  });

  it("leaves every kind of exception to staff, with the reason", async () => {
    const why = async (fields: Fields, payload: Record<string, unknown> = {}, over: Parameters<typeof upload>[1] = {}, tamper: Fields = {}) => {
      const d = await upload(fields, over);
      await suggest(d, payload);
      const r = await decide(d, tamper);
      expect(r.verdict).toBe("staff");
      await db.query(`delete from public.auto_approvals where document_id = $1`, [d]);
      await db.query(`delete from public.ai_drafts where subject_id = $1`, [d]);
      await db.query(`delete from public.documents where id = $1`, [d]);
      return r.reasons;
    };
    expect(await why(receipt({ vatable: "5000.00", vat: "600.00", total: "5600.00" }))).toEqual(["unusual_amount"]);
    expect(await why(receipt({ vatable: "100.00", vat: "12.00", total: "112.00" }))).toEqual(["unusual_amount"]);
    expect(await why(receipt({ party_name: "Jaro Hardware" }))).toEqual(["name_differs"]);
    expect(await why(receipt({ party_tin: "999-888-777-00000" }))).toEqual(expect.arrayContaining(["new_party"]));
    expect(await why(receipt({ number: "OR-1003" }))).toEqual(["duplicate"]);
    // Another number, but the same supplier, date and total.
    expect(await why(receipt({ vatable: "1003.00", vat: "120.36", total: "1123.36" }))).toEqual(["duplicate"]);
    expect(await why(receipt({ withholding: "10.00" }))).toEqual(expect.arrayContaining(["special_amount"]));
    expect(await why(receipt(), { account_id: acct.other })).toEqual(["account_differs"]);
    expect(await why(receipt(), { account_id: undefined })).toEqual(["no_account"]);
    expect(await why(receipt(), { return_note: "Please send a clearer photo." })).toEqual(["clerk_flag"]);
    expect(await why(receipt(), { period: "2026-04-01" })).toEqual(["type_or_month"]);
    expect(await why(receipt(), { doc_type: "sales_invoice" })).toEqual(["type_or_month"]);
    expect(await why(receipt(), {}, { late: true })).toEqual(["late"]);
    // Read clearly as sent in May but dated in March: it would be placed late, and may carry a surcharge.
    expect(await why(receipt({ date: "2026-03-14" }))).toEqual(expect.arrayContaining(["late"]));
    expect(await why(receipt(), {}, { confidence: { ...SURE, total: 0.9 } })).toEqual(["unsure"]);
    expect(await why(receipt({ vatable: null, vat: null }))).toEqual(["vat_split"]);
    expect(await why(receipt(), {}, { docType: "bir_2307_received" })).toEqual(expect.arrayContaining(["kind"]));
    // No automatic approval without a VAT category, on a guess, or with another category than staff's.
    expect(await why(receipt(), { lines: undefined })).toEqual(["no_tax_code"]);
    expect(await why(receipt(), { lines: [line({ tax_code_id: null })] })).toEqual(["no_tax_code"]);
    expect(await why(receipt(), { lines: [line({ account_basis: "guess" })] })).toEqual(["guess"]);
    expect(await why(receipt(), { lines: [line({ tax_basis: "guess" })] })).toEqual(["guess"]);
    expect(await why(receipt(), { lines: [line({ tax_code_id: tax["IVAT12-S"] })] })).toEqual(["tax_code_differs"]);
    // Parts and service on one invoice, or lines that do not add up.
    expect(await why(receipt(), { lines: [line(), line()] })).toEqual(["split"]);
    expect(await why(receipt(), { adds_up: false })).toEqual(["does_not_add_up"]);
    // A payment with its own withholding rate, whoever pays it.
    const rent = (await db.query(`select id from public.ledger_accounts where client_id = $1 and template_key = 'rent'`, [client])).rows[0].id;
    expect(await why(receipt(), { account_id: rent, lines: [line({ account_id: rent })] })).toEqual(expect.arrayContaining(["withholding_kind"]));
    // The app cannot book a figure that is not the reading's.
    expect(await why(receipt(), {}, {}, { total: "1.00" })).toEqual(["changed_figure"]);
  });

  it("a purchase the client may have to withhold on goes to staff until its top withholding agent mark is set, and after if it is one", async () => {
    // A regular supplier: six or more purchases this year and last.
    await db.query(`insert into public.book_invoices (client_id, kind, party_id, party_name, issue_date) select i.client_id, 'purchase', i.party_id, i.party_name, '2026-01-15' from (select * from public.book_invoices where client_id = $1 limit 1) i, generate_series(1, 6)`, [client]);
    for (const [mark, reasons] of [[null, ["withholding_unset"]], [true, ["withholding_due"]], [false, []]] as const) {
      await db.query(`update public.clients set top_withholding_agent = $2 where id = $1`, [client, mark]);
      const d = await upload(receipt());
      await suggest(d);
      expect((await service(`select public.auto_approval_facts($1) as f`, [d])).rows[0].f.reasons, String(mark)).toEqual(reasons);
      await db.query(`delete from public.ai_drafts where subject_id = $1`, [d]);
      await db.query(`delete from public.documents where id = $1`, [d]);
    }
    await db.query(`delete from public.book_invoices where client_id = $1 and issue_date = '2026-01-15'`, [client]);
  });

  it("staff on the client set its top withholding agent mark; nobody else does, and it starts blank", async () => {
    const mark = async () => (await db.query(`select top_withholding_agent as m from public.clients where id = $1`, [client])).rows[0].m;
    await as(PREPARER, `select public.set_top_withholding_agent($1, null)`, [client]);
    expect(await mark()).toBe(null);
    for (const u of [CLIENT_USER, CLERK, OUTSIDER]) await expect(as(u, `select public.set_top_withholding_agent($1, false)`, [client]), u).rejects.toThrow();
    expect(await mark()).toBe(null);
    await as(PREPARER, `select public.set_top_withholding_agent($1, false)`, [client]);
    expect(await mark()).toBe(false);
  });

  it("learns only from what people approved, and logs what they changed and why", async () => {
    const coding = async (d: string, u = CLERK) => (await as(u, `select public.document_coding($1) as c`, [d])).rows[0].c as { history: { account_code: string; tax_code: string; times: number }[]; corrections: { changed: string[]; why: string | null }[] } | null;
    const f = receipt();
    const d = await upload(f);
    const other = (await db.query(`select code from public.ledger_accounts where id = $1`, [acct.other])).rows[0].code;
    await suggest(d, { account_id: acct.other, lines: [line({ account_id: acct.other, account_code: other, tax_code: "IVAT12-S", tax_code_id: tax["IVAT12-S"], account_basis: "guess", tax_basis: "guess" })] });
    const before = (await coding(d))!;
    // Its own guess teaches it nothing.
    expect(before.history.every((h) => h.tax_code === "IVAT12-OG")).toBe(true);
    await approve(d, f);
    const log = async (u: string) => (await as(u, `select document_id, suggested, chosen, changed, why from public.clerk_corrections($1)`, [d])).rows;
    expect(await log(PREPARER)).toMatchObject([{ document_id: d, changed: ["account", "tax_code"], suggested: [{ account_code: other, tax_code: "IVAT12-S" }], chosen: [{ tax_code: "IVAT12-OG" }], why: null }]);
    await as(PREPARER, `select public.explain_clerk_correction($1, 'This supplier sells supplies, not repairs.')`, [d]);
    // The next document from the supplier: one more of staff's own, and the correction with its reason.
    const next = await upload(receipt());
    const after = (await coding(next))!;
    expect(after.history[0]).toMatchObject({ tax_code: "IVAT12-OG", times: before.history[0].times + 1 });
    expect(after.corrections).toMatchObject([{ changed: ["account", "tax_code"], why: "This supplier sells supplies, not repairs." }]);
    // Not for a client, other staff, or an AI employee without Full books access; and an AI employee cannot write a reason.
    expect(await log(OUTSIDER)).toEqual([]);
    for (const u of [CLIENT_USER, OUTSIDER]) expect(await coding(next, u), u).toBe(null);
    for (const u of [CLIENT_USER, CLERK, OUTSIDER]) await expect(as(u, `select public.explain_clerk_correction($1, 'x')`, [d]), u).rejects.toThrow();
    await db.query(`update public.ai_employees set books_level = 'summary' where user_id = $1`, [CLERK]);
    expect(await coding(next)).toBe(null);
    await db.query(`update public.ai_employees set books_level = 'full' where user_id = $1`, [CLERK]);
    await db.query(`delete from public.documents where id = $1`, [next]);
  });

  it("leaves a document of a locked month to staff", async () => {
    await as(REVIEWER, `select public.lock_books_month($1, '2026-04-01')`, [client]);
    const d = await upload(receipt({ date: "2026-04-20" }), { month: "2026-04-01" });
    await suggest(d);
    expect((await decide(d)).reasons).toEqual(expect.arrayContaining(["month_locked"]));
  });

  it("rates every waiting document for its staff, switched off too, and changes nothing", async () => {
    const good = await upload(receipt());
    await suggest(good);
    const other = await upload({ number: "2307-1" }, { docType: "bir_2307_received" });
    const count = async () => (await db.query(`select (select count(*) from public.auto_approvals)::int as a, (select count(*) from public.journal_entries)::int as j, (select count(*) from public.documents where status = 'posted')::int as p`)).rows[0];
    const before = await count();
    const rate = async (u: string) => new Map((await as(u, `select public.auto_approval_ratings($1) as f`, [client])).rows.map((r) => [r.f.document_id as string, aiRating(r.f as AutoApprovalFacts, TODAY)]));
    for (const m of ["off", "watch", "live"]) {
      await mode(m);
      const rated = await rate(PREPARER);
      expect([...rated.keys()].sort()).toEqual((await db.query(`select id from public.documents where client_id = $1 and status in ('received', 'under_review')`, [client])).rows.map((r) => r.id).sort());
      expect(rated.get(good), m).toMatchObject({ clarity: 98, pass: true, codes: [{ guess: false }], reasons: ["Staff booked the last 5 from this supplier or customer the same way"] });
      expect(rated.get(other)).toMatchObject({ pass: false, reasons: ["Not a sales invoice or a purchase receipt"] });
    }
    await mode("watch");
    expect(await count()).toEqual(before);
    expect(await docOf(good)).toEqual({ status: "under_review", approved_by: null, approved: false });
    for (const u of [OUTSIDER, CLIENT_USER, CLERK]) await expect(rate(u), u).rejects.toThrow(/Client not found/);
    for (const d of [good, other]) {
      await db.query(`delete from public.ai_drafts where subject_id = $1`, [d]);
      await db.query(`delete from public.documents where id = $1`, [d]);
    }
  });

  it("an AI employee cannot fill the record: a document suggested again and again counts once", async () => {
    const before = (await summary()).record;
    const f = receipt();
    const d = await upload(f);
    for (let i = 0; i < 5; i++) {
      await suggest(d);
      expect(await decide(d)).toMatchObject({ verdict: "pass", booked: false });
    }
    await approve(d, f);
    expect((await summary()).record).toMatchObject({ checked: before.checked + 1, right: before.right + 1, wrong: 0 });
  });

  it("an AI employee cannot approve, post, undo, switch the rule on or widen its own rights", async () => {
    const f = receipt();
    const d = await upload(f);
    await suggest(d);
    const state = async () => ({
      doc: await docOf(d),
      draft: (await db.query(`select status, decided_auto from public.ai_drafts where subject_id = $1`, [d])).rows,
      mode: (await db.query(`select mode, changed_by from public.auto_approval_settings`)).rows,
      passes: (await db.query(`select count(*)::int as n from public.auto_approvals`)).rows,
      entries: (await db.query(`select count(*)::int as n from public.journal_entries`)).rows,
      me: (await db.query(`select books_level, client_data, enabled, daily_limit from public.ai_employees where user_id = $1`, [CLERK])).rows,
      grants: (await db.query(`select tool from public.ai_tool_grants where ai_user_id = $1 order by tool`, [CLERK])).rows,
      clients: (await db.query(`select count(*)::int as n from public.ai_assignments where ai_user_id = $1`, [CLERK])).rows,
    });
    const before = await state();
    const tries: [string, unknown[]][] = [
      // Approve, post, undo.
      [`select public.approve_document($1, $2, true)`, [d, JSON.stringify(f)]],
      [`select public.approve_and_post_document($1, $2, true, $3, $4, null)`, [d, JSON.stringify(f), acct.office_supplies, acct.cash]],
      [`select public.decide_ai_draft(id, true) from public.ai_drafts where subject_id = $1`, [d]],
      [`select public.unapprove_document($1, 'x')`, [d]],
      [`select public.confirm_auto_approval($1)`, [d]],
      [`select public.take_back_auto_approval($1, 'x')`, [d]],
      // Run the rule, or any part of it.
      [`select public.auto_approval_facts($1)`, [d]],
      [`select * from public.auto_approval_queue(20)`, []],
      [`select public.auto_approval_decide($1, '{}', '{}')`, [d]],
      [`select private.auto_approval_book($1, '{}')`, [d]],
      [`select private.auto_approval_check($1)`, [d]],
      // Switch it on.
      [`select public.set_auto_approval_mode('live')`, []],
      // Write to the switch, the record, its suggestion, the document or its own rights.
      [`insert into public.auto_approval_settings (brand_id, mode) select brand_id, 'live' from public.ai_employees where user_id = $1`, [CLERK]],
      [`update public.auto_approval_settings set mode = 'live'`, []],
      [`insert into public.auto_approvals (client_id, document_id, draft_id, rule_version, verdict) select client_id, subject_id, id, 1, 'pass' from public.ai_drafts where subject_id = $1`, [d]],
      [`update public.auto_approvals set checked_by = $1, checked_at = now()`, [CLERK]],
      [`delete from public.auto_approvals`, []],
      [`update public.ai_drafts set status = 'accepted', decided_auto = true where subject_id = $1`, [d]],
      [`update public.documents set status = 'posted' where id = $1`, [d]],
      [`update public.extractions set approved_fields = fields where document_id = $1`, [d]],
      [`select public.explain_clerk_correction($1, 'x')`, [d]],
      [`insert into public.clerk_correction_notes (document_id, client_id, why, noted_by) select id, client_id, 'x', $2 from public.documents where id = $1`, [d, CLERK]],
      [`update public.clients set top_withholding_agent = true`, []],
      [`select public.set_top_withholding_agent($1, true)`, [client]],
      [`update public.ai_employees set books_level = 'full', daily_limit = 9999 where user_id = $1`, [CLERK]],
      [`insert into public.ai_tool_grants (ai_user_id, tool) values ($1, 'ai_task_create')`, [CLERK]],
    ];
    for (const [sql, params] of tries) {
      // Refused, or it touches nothing: row level security hides what it may not change.
      const r = await as(CLERK, sql, params).catch(() => null);
      expect(r?.rowCount ?? 0, sql).toBe(0);
    }
    expect(await state()).toEqual(before);
    await db.query(`delete from public.ai_drafts where subject_id = $1`, [d]);
    await db.query(`delete from public.documents where id = $1`, [d]);
  });

  it("takes only the Document Clerk's suggestion: another AI employee's, or a switched-off clerk's, starts nothing", async () => {
    const d = await upload(receipt());
    const queued = async () => (await service(`select * from public.auto_approval_queue(500) as id`)).rows.map((r) => r.id).includes(d);
    await suggest(d);
    expect(await queued()).toBe(true);
    await db.query(`update public.ai_employees set key = 'batch_reviewer' where user_id = $1`, [CLERK]);
    expect(await queued()).toBe(false);
    expect(await decide(d)).toEqual({ skipped: "no suggestion" });
    await db.query(`update public.ai_employees set key = 'document_clerk', enabled = false where user_id = $1`, [CLERK]);
    expect(await queued()).toBe(false);
    expect(await decide(d)).toEqual({ skipped: "no suggestion" });
    await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [CLERK]);
    await db.query(`delete from public.ai_drafts where subject_id = $1`, [d]);
    await db.query(`delete from public.documents where id = $1`, [d]);
  });

  it("live books nothing until the record proves more than 95%: 59 right in a row", async () => {
    await mode("live");
    for (let i = (await summary()).record.checked; i < 59; i++) {
      const f = receipt();
      const d = await upload(f);
      await suggest(d);
      expect(await decide(d)).toMatchObject({ verdict: "pass", booked: false });
      await approve(d, f);
    }
    expect(await summary()).toMatchObject({ mode: "live", booked: 0, record: { checked: 59, right: 59, wrong: 0, proven: true, needed: 0 } });
  });

  it("then books a routine document exactly as staff would, with no person named", async () => {
    // The same amounts a day apart: one by staff, one by the rule.
    const same = { vatable: "1000.00", vat: "120.00", total: "1120.00" };
    const byHand = receipt(same);
    const hand = await upload(byHand);
    await approve(hand, byHand);

    const f = receipt({ ...same, date: "2026-05-15" });
    const d = await upload(f);
    await suggest(d);
    expect(await decide(d)).toMatchObject({ verdict: "pass", reasons: [], booked: true });
    expect(await docOf(d)).toEqual({ status: "posted", approved_by: null, approved: true });
    const auto = await entriesOf(d);
    expect(auto.length).toBeGreaterThan(3);
    expect([...new Set(auto.map((e) => e.entry_date))]).toEqual(["2026-05-15"]);
    expect(auto).toEqual((await entriesOf(hand)).map((e) => ({ ...e, entry_date: "2026-05-15" })));
    const reg = `select month::text, party_id, party_name, party_address, terms, vatable, vat, total, account_id, slp_category, payment_account_id from public.register_lines where document_id = $1`;
    expect((await db.query(reg, [d])).rows).toEqual((await db.query(reg, [hand])).rows);
    // Nobody is recorded as having approved or posted it; the record says what did.
    expect((await db.query(`select distinct created_by, posted_by from public.journal_entries where id in (select journal_entry_id from public.book_invoices where document_id = $1)`, [d])).rows).toEqual([{ created_by: null, posted_by: null }]);
    expect((await db.query(`select status, decided_auto, decided_by from public.ai_drafts where subject_id = $1`, [d])).rows).toEqual([{ status: "accepted", decided_auto: true, decided_by: null }]);
    const row = (await as(PREPARER, `select verdict, booked_at is not null as booked, plan->>'account_id' as account, (plan->>'history')::int as history from public.auto_approvals where document_id = $1`, [d])).rows[0];
    expect(row).toEqual({ verdict: "pass", booked: true, account: acct.office_supplies, history: 12 });
    // Its own work is no proof: it waits for a person's check, then counts.
    expect(await outcomeOf(d)).toMatchObject({ outcome: "waiting" });
    expect((await summary()).record.checked).toBe(59);
    await expect(as(OUTSIDER, `select public.confirm_auto_approval($1)`, [d])).rejects.toThrow(/not found|assigned/i);
    await as(PREPARER, `select public.confirm_auto_approval($1)`, [d]);
    expect(await outcomeOf(d)).toMatchObject({ outcome: "right" });
    expect((await summary()).record).toMatchObject({ checked: 60, right: 60 });
  });

  it("when the Books would not match, books nothing and leaves the document as it was", async () => {
    // The party's default tax code no longer gives the code staff used on its documents.
    const other = (await db.query(`select id from public.tax_codes where kind = 'input_vat_services' and active limit 1`)).rows[0].id;
    const before = (await db.query(`select party_id, tax_code_id from public.client_party_tax_codes where client_id = $1`, [client])).rows;
    await db.query(`update public.client_party_tax_codes set tax_code_id = $2 where client_id = $1`, [client, other]);
    const d = await upload(receipt());
    await suggest(d);
    expect(await decide(d)).toMatchObject({ verdict: "staff", reasons: ["tax_code"], booked: false });
    expect(await docOf(d)).toEqual({ status: "under_review", approved_by: null, approved: false });
    expect(await entriesOf(d)).toEqual([]);
    expect((await db.query(`select status from public.ai_drafts where subject_id = $1`, [d])).rows).toEqual([{ status: "open" }]);
    for (const b of before) await db.query(`update public.client_party_tax_codes set tax_code_id = $3 where client_id = $1 and party_id = $2`, [client, b.party_id, b.tax_code_id]);
  });

  it("staff take a booked document back: its entries are voided, it waits for a person, and the record slips", async () => {
    const f = receipt();
    const d = await upload(f);
    await suggest(d);
    expect((await decide(d)).booked).toBe(true);
    await expect(as(OUTSIDER, `select public.take_back_auto_approval($1, 'x')`, [d])).rejects.toThrow(/not found|assigned/i);
    await expect(as(CLERK, `select public.take_back_auto_approval($1, 'x')`, [d])).rejects.toThrow();
    await expect(as(PREPARER, `select public.take_back_auto_approval($1, ' ')`, [d])).rejects.toThrow(/Say what is wrong/);
    // The preparer may, not only the reviewer or the Owner.
    await as(PREPARER, `select public.take_back_auto_approval($1, 'Personal expense of the owner')`, [d]);
    expect(await docOf(d)).toMatchObject({ status: "under_review", approved: false });
    expect((await db.query(`select count(*)::int as n from public.book_invoices where document_id = $1 and voided_at is null`, [d])).rows[0].n).toBe(0);
    const net = (await db.query(`select coalesce(sum(l.debit - l.credit), 0)::text as net from public.journal_lines l join public.journal_entries j on j.id = l.entry_id where j.status = 'posted' and j.reference = $1 and l.account_id = $2`, [f.number, acct.office_supplies])).rows[0].net;
    expect(Number(net)).toBe(0);
    expect(await outcomeOf(d)).toMatchObject({ outcome: "wrong" });
    // A person decides it from now on, even with a new suggestion.
    await suggest(d);
    expect((await decide(d)).reasons).toEqual(["taken_back"]);
    // 60 right and 1 wrong no longer prove it: live goes back to watching by itself.
    expect((await summary()).record).toMatchObject({ checked: 61, wrong: 1, proven: false });
    const next = await upload(receipt());
    await suggest(next);
    expect(await decide(next)).toMatchObject({ verdict: "pass", booked: false });
  });

  it("counts it wrong when staff approve something else, and names what they changed", async () => {
    const f = receipt();
    const d = await upload(f);
    await suggest(d);
    expect((await decide(d)).verdict).toBe("pass");
    await approve(d, { ...f, vatable: "1100.00", vat: "132.00", total: "1232.00" }, { account: acct.other });
    expect(await outcomeOf(d)).toEqual({ outcome: "wrong", differences: ["total", "vatable", "vat", "account"] });
  });

  it("clients and AI employees see nothing of it; staff only their clients'", async () => {
    for (const u of [CLIENT_USER, CLERK, OUTSIDER]) expect((await as(u, `select count(*)::int as n from public.auto_approvals`)).rows[0].n).toBe(0);
    for (const u of [CLIENT_USER, CLERK]) await expect(as(u, `select public.auto_approval_summary()`)).rejects.toThrow(/Staff only/);
    expect((await as(REVIEWER, `select count(*)::int as n from public.auto_approvals`)).rows[0].n).toBeGreaterThan(60);
  });

  it("switched off, it stops at once", async () => {
    await mode("off");
    const d = await upload(receipt());
    await suggest(d);
    expect(await decide(d)).toEqual({ skipped: "off" });
  });
});

describe.skipIf(!url)("private.auto_approval_proven", () => {
  it("is the exact test: 59 with none wrong, 93 with one, 124 with two", async () => {
    const db = new Client({ connectionString: url });
    await db.connect();
    // The function alone, on the server's default database.
    const sql = read("migrations/20270211000001_auto_approval.sql");
    const body = sql.match(/create or replace function private\.auto_approval_proven[\s\S]*?\n\$\$;/)![0].replace("private.auto_approval_proven", "pg_temp.proven");
    await db.query(body);
    const proven = async (n: number, w: number) => (await db.query(`select pg_temp.proven($1::int, $2::int) as p`, [n, w])).rows[0].p;
    for (const [n, w, p] of [[0, 0, false], [58, 0, false], [59, 0, true], [92, 1, false], [93, 1, true], [123, 2, false], [124, 2, true], [1, 1, false]] as const) expect(await proven(n, w), `${n}/${w}`).toBe(p);
    await db.end();
  });
});
