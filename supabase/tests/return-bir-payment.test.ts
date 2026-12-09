/**
 * Who pays the BIR, chosen on each return (migration 20270129000001): the client pays
 * us, the firm advances the tax, or the client pays the BIR directly. The Owner's final
 * approval waits for the client's payment only when the client pays us.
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
const DB_NAME = "return_bir_payment_test";

const OWNER = "00000000-0000-0000-0000-000000000f01";
const PREPARER = "00000000-0000-0000-0000-000000000f02";
const REVIEWER = "00000000-0000-0000-0000-000000000f03";

describe.skipIf(!url)("who pays the BIR, chosen on the return", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  /** The firm remits its taxes (the client pays us). */
  let remits: string;
  /** Pays the BIR directly. */
  let direct: string;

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
  const choose = (user: string, f: string, route: string, reason: string | null = null) =>
    as(user, `select (x).bir_payment from public.set_filing_bir_payment($1, $2, $3) as x`, [f, route, reason]);
  const approve = (user: string, f: string) =>
    as(user, `select (x).status from public.advance_filing($1, 'owner_approve', null, '{}'::jsonb) as x`, [f]);
  const check = async (f: string) => (await as(OWNER, `select public.filing_payment_check($1) as c`, [f])).rows[0].c;
  const dueOf = async (f: string) =>
    (await db.query(`select id, amount::text, paid::text, open_amount::text, waived_at is not null as waived, waive_reason from public.due_balances where filing_instance_id = $1`, [f])).rows[0];
  const bill = (client: string) => as(OWNER, `select public.run_billing('2027-02-01', $1)`, [client]);

  let seq = 0;
  /** A client-approved 1601-C with `taxDue`, prepared by PREPARER. */
  async function clientApproved(client: string, taxDue: number): Promise<string> {
    const n = seq++;
    const month = String(1 + n).padStart(2, "0");
    const ob = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '1601-C', 'monthly', $2) returning id`, [client, `${2000 + n}-01-01`])).rows[0].id;
    const id = (await db.query(
      `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, status, tax_due)
       values ($1, $2, '1601-C', $3, $4::date, ($4::date + interval '1 month' - interval '1 day')::date, '1601C', '2027-02-10', '2027-02-10', 'client_approved', $5) returning id`,
      [ob, client, `2026-${month}`, `2026-${month}-01`, taxDue],
    )).rows[0].id;
    await db.query(`insert into public.filing_events (filing_instance_id, from_status, to_status, actor, action) values ($1, 'not_started', 'prepared', $2, 'prepare')`, [id, PREPARER]);
    return id;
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
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [OWNER, PREPARER, REVIEWER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Reviewer', 'reviewer')`,
      [OWNER, PREPARER, REVIEWER, brand],
    );
    remits = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, 'TC-9931', 'Jaro Trading', 'corporation', 'firm_remits') returning id`, [brand])).rows[0].id;
    direct = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, 'TC-9932', 'Molo Foods', 'corporation', 'client_pays_direct') returning id`, [brand])).rows[0].id;
    for (const c of [remits, direct]) {
      await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [c, PREPARER, REVIEWER]);
    }
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [remits, JSON.stringify(templatePayload("stock_corporation"))]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("follows the client's usual arrangement until the Owner chooses otherwise", async () => {
    const f = await clientApproved(remits, 846.58);
    expect(await check(f)).toMatchObject({ route: "client_pays_us", usual_route: "client_pays_us", status: "unpaid", billed: false });
    const g = await clientApproved(direct, 500);
    expect(await check(g)).toMatchObject({ route: "client_pays_bir", usual_route: "client_pays_bir", status: "not_applicable" });
  });

  it("lets only the Owner choose, with a reason when it differs from the client's usual", async () => {
    const f = await clientApproved(remits, 300);
    await expect(choose(PREPARER, f, "firm_advances", "Client is abroad")).rejects.toThrow(/Owner/);
    await expect(choose(REVIEWER, f, "firm_advances", "Client is abroad")).rejects.toThrow(/Owner/);
    await expect(choose(OWNER, f, "firm_advances")).rejects.toThrow(/Say why/);
    await expect(choose(OWNER, f, "someone_else", "x")).rejects.toThrow(/Choose who pays/);
    expect((await choose(OWNER, f, "firm_advances", "Client is abroad until the 20th")).rows[0].bir_payment).toBe("firm_advances");
    // Back to the usual: no reason needed, and stored as "follows the client".
    expect((await choose(OWNER, f, "client_pays_us")).rows[0].bir_payment).toBeNull();
    const events = (await db.query(`select action, from_status, to_status, note, data from public.filing_events where filing_instance_id = $1 and action = 'set_bir_payment' order by id`, [f])).rows;
    expect(events).toEqual([
      { action: "set_bir_payment", from_status: "client_approved", to_status: "client_approved", note: "Client is abroad until the 20th", data: { route: "firm_advances", from: "client_pays_us" } },
      { action: "set_bir_payment", from_status: "client_approved", to_status: "client_approved", note: null, data: { route: "client_pays_us", from: "firm_advances" } },
    ]);
  });

  it("firm advances: the Owner approves unpaid and the item stays open in Collections", async () => {
    const f = await clientApproved(remits, 846.58);
    await bill(remits);
    expect(await dueOf(f)).toMatchObject({ amount: "846.58", open_amount: "846.58", waived: false });
    await expect(approve(OWNER, f)).rejects.toThrow(/not verified yet \(unpaid\).*or choose under BIR payment that the firm advances it/);

    await choose(OWNER, f, "firm_advances", "Client pays after the deadline; we advance");
    expect(await check(f)).toMatchObject({ route: "firm_advances", status: "unpaid", tax_due: 846.58, tax_paid: 0 });
    expect((await approve(OWNER, f)).rows[0].status).toBe("owner_approved");
    const ev = (await db.query(`select data from public.filing_events where filing_instance_id = $1 and action = 'owner_approve'`, [f])).rows[0].data;
    expect(ev).toMatchObject({ payment_status: "unpaid", approve_unpaid: true, advanced: 846.58, payment_check: { route: "firm_advances" } });
    // The client still owes it: the item stays open on the statement.
    expect(await dueOf(f)).toMatchObject({ open_amount: "846.58", waived: false });
    // Settled at the final approval.
    await expect(choose(OWNER, f, "client_pays_us")).rejects.toThrow(/already approved/);
  });

  it("firm advances a partly paid return for the rest only", async () => {
    const f = await clientApproved(remits, 1000);
    await bill(remits);
    const due = (await dueOf(f)).id;
    await as(OWNER, `select public.record_deposit($1, '2026-12-01', 400, null, 'BDO-1', null, null, $2)`, [remits, [due]]);
    await choose(OWNER, f, "firm_advances", "Rest advanced");
    await approve(OWNER, f);
    const ev = (await db.query(`select data from public.filing_events where filing_instance_id = $1 and action = 'owner_approve'`, [f])).rows[0].data;
    expect(ev).toMatchObject({ payment_status: "partial", approve_unpaid: true, advanced: 600 });
  });

  it("firm advances a return not on a statement yet; the next billing puts it on", async () => {
    const f = await clientApproved(remits, 250);
    await choose(OWNER, f, "firm_advances", "Urgent");
    expect((await approve(OWNER, f)).rows[0].status).toBe("owner_approved");
    expect(await dueOf(f)).toBeUndefined();
    await bill(remits);
    expect(await dueOf(f)).toMatchObject({ amount: "250.00", open_amount: "250.00" });
  });

  it("never lets the acting approver approve an advance unpaid", async () => {
    const f = await clientApproved(remits, 100);
    await db.query(
      `insert into public.acting_approver_delegations (delegate_user_id, starts_at, ends_at, max_tax_due, reason, created_by)
       values ($1, now() - interval '1 hour', now() + interval '7 days', 50000, 'Owner on leave', $2)`,
      [REVIEWER, OWNER],
    );
    try {
      await choose(OWNER, f, "firm_advances", "Advance");
      await expect(approve(REVIEWER, f)).rejects.toThrow(/only the Owner approves it/);
      expect((await approve(OWNER, f)).rows[0].status).toBe("owner_approved");
    } finally {
      await db.query(`delete from public.acting_approver_delegations`);
    }
  });

  it("client pays the BIR: nothing to collect; an unpaid item is waived and comes back if changed again", async () => {
    const f = await clientApproved(remits, 700);
    await bill(remits);
    await choose(OWNER, f, "client_pays_bir", "Client paid through their own bank this month");
    expect(await dueOf(f)).toMatchObject({ waived: true, open_amount: "0.00", waive_reason: "The client pays the BIR directly for this return" });
    expect(await check(f)).toMatchObject({ route: "client_pays_bir", status: "not_applicable" });
    await choose(OWNER, f, "client_pays_us");
    expect(await dueOf(f)).toMatchObject({ waived: false, open_amount: "700.00" });
    // A waiver for another reason is left alone.
    await choose(OWNER, f, "client_pays_bir", "Again");
    expect((await approve(OWNER, f)).rows[0].status).toBe("owner_approved");
    // Filed & paid books the client's own payment, as for a direct client.
    const p = `${remits}/${f}/x/copy.pdf`;
    await db.query(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [p]);
    await as(PREPARER, `select public.add_filing_file($1, 'filed_copy', $2, 'copy.pdf', 'application/pdf', 1000)`, [f, p]);
    await as(PREPARER, `select public.advance_filing($1, 'file', null, $2::jsonb)`, [f, JSON.stringify({ filing_reference: "EFPS-9", filed_on: "2027-02-09", payment_reference: "BANK-9", paid_on: "2027-02-09" })]);
    const r = (await db.query(`select kind, amount::text, allocation_id from public.return_book_entries where filing_instance_id = $1`, [f])).rows;
    expect(r).toEqual([{ kind: "dues_payment", amount: "700.00", allocation_id: null }]);
  });

  it("books the advance in the client's Books: the payable moves to Due to Tallo CPA, and the client's later payment clears it", async () => {
    const lines = async (entry: string) =>
      (await db.query(
        `select a.template_key as account, l.debit::text, l.credit::text from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where l.entry_id = $1 order by l.line_no`,
        [entry],
      )).rows;
    const f = await clientApproved(remits, 1000);
    await bill(remits);
    const due = (await dueOf(f)).id;
    // The client paid part before the filing: that part pays the BIR payable, as before.
    await as(OWNER, `select public.record_deposit($1, '2026-12-01', 400, null, 'BDO-3', null, null, $2)`, [remits, [due]]);
    await choose(OWNER, f, "firm_advances", "Client pays the rest next week");
    await approve(OWNER, f);
    const p = `${remits}/${f}/y/copy.pdf`;
    await db.query(`insert into storage.objects (bucket_id, name) values ('filing-files', $1)`, [p]);
    await as(PREPARER, `select public.add_filing_file($1, 'filed_copy', $2, 'copy.pdf', 'application/pdf', 1000)`, [f, p]);
    await as(PREPARER, `select public.advance_filing($1, 'file', null, $2::jsonb)`, [f, JSON.stringify({ filing_reference: "EFPS-10", filed_on: "2026-12-05", payment_reference: "BANK-10", paid_on: "2026-12-05" })]);

    const adv = (await db.query(`select status, entry_date::text, amount::text, entry_id from public.return_book_entries where filing_instance_id = $1 and kind = 'tax_advance'`, [f])).rows;
    expect(adv).toMatchObject([{ status: "posted", entry_date: "2026-12-05", amount: "600.00" }]);
    expect(await lines(adv[0].entry_id)).toEqual([
      { account: "wtc_payable", debit: "600.00", credit: "0.00" },
      { account: "due_to_tallo_cpa", debit: "0.00", credit: "600.00" },
    ]);
    // Filing again books nothing more.
    await db.query(`select private.book_tax_advance($1)`, [f]);
    expect((await db.query(`select count(*)::int as n from public.return_book_entries where filing_instance_id = $1 and kind = 'tax_advance'`, [f])).rows[0].n).toBe(1);

    // The client pays us back: Dr Due to Tallo CPA, Cr cash.
    await as(OWNER, `select public.record_deposit($1, '2026-12-08', 600, null, 'BDO-4', null, null, $2)`, [remits, [due]]);
    const paid = (await db.query(`select entry_id, amount::text from public.return_book_entries where filing_instance_id = $1 and kind = 'dues_payment' order by entry_date`, [f])).rows;
    expect(paid.map((r) => r.amount)).toEqual(["400.00", "600.00"]);
    expect(await lines(paid[0].entry_id)).toEqual([
      { account: "wtc_payable", debit: "400.00", credit: "0.00" },
      { account: expect.any(String), debit: "0.00", credit: "400.00" },
    ]);
    const repay = await lines(paid[1].entry_id);
    expect(repay[0]).toEqual({ account: "due_to_tallo_cpa", debit: "600.00", credit: "0.00" });
    expect(repay[1]).toMatchObject({ debit: "0.00", credit: "600.00" });
    const owed = (await db.query(
      `select coalesce(sum(l.credit - l.debit), 0)::text as bal from public.journal_lines l join public.journal_entries e on e.id = l.entry_id and e.status = 'posted'
       join public.ledger_accounts a on a.id = l.account_id where a.client_id = $1 and a.template_key = 'due_to_tallo_cpa'`, [remits])).rows[0].bal;
    expect(owed).toBe("0.00");
  });

  it("adds Due to Tallo CPA to Books set up before it existed", async () => {
    await db.query(`delete from public.ledger_accounts where client_id = $1 and template_key = 'due_to_tallo_cpa' and not exists (select 1 from public.journal_lines l where l.account_id = ledger_accounts.id)`, [direct]);
    await as(PREPARER, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [direct, JSON.stringify(templatePayload("stock_corporation").filter((a) => a.key !== "due_to_tallo_cpa"))]);
    expect((await db.query(`select count(*)::int as n from public.ledger_accounts where client_id = $1 and template_key = 'due_to_tallo_cpa'`, [direct])).rows[0].n).toBe(0);
    const made = (await db.query(`select private.due_to_firm_account($1) as id`, [direct])).rows[0].id;
    expect((await db.query(`select code, name, type, fs_line from public.ledger_accounts where id = $1`, [made])).rows[0]).toEqual({ code: "2021", name: "Due to Tallo CPA", type: "liability", fs_line: "accrued_liabilities" });
  });

  it("refuses client pays the BIR once the client paid part of the item to us", async () => {
    const f = await clientApproved(remits, 900);
    await bill(remits);
    const due = (await dueOf(f)).id;
    await as(OWNER, `select public.record_deposit($1, '2026-12-01', 100, null, 'BDO-2', null, null, $2)`, [remits, [due]]);
    await expect(choose(OWNER, f, "client_pays_bir", "Changed mind")).rejects.toThrow(/already paid ₱100\.00/);
  });

  it("a direct client's return the Owner keeps with us is billed and checked", async () => {
    const f = await clientApproved(direct, 420);
    await choose(OWNER, f, "client_pays_us", "This month the client paid us");
    expect((await as(OWNER, `select kind, amount::text from public.ready_to_bill('2027-02-01') where filing_instance_id = $1`, [f])).rows).toEqual([{ kind: "tax", amount: "420.00" }]);
    await bill(direct);
    expect(await dueOf(f)).toMatchObject({ amount: "420.00", open_amount: "420.00" });
    await expect(approve(OWNER, f)).rejects.toThrow(/not verified yet \(unpaid\)/);
  });
});
