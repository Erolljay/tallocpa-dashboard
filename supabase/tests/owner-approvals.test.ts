/**
 * The Owner's approvals by pod and the check on every bill (migrations 20270209000001
 * and 20270209000002): staff's bills stay hidden from the client until the Owner checks
 * them; returns are approved together only when they pass every check of the final
 * approval and none of the Owner's exceptions.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "owner_approvals_test";
const user = (n: number) => `00000000-0000-0000-0000-000000000d0${n}`;
const [OWNER, STAFF, REVIEWER, CONTACT, OTHER_REVIEWER] = [1, 2, 3, 4, 5].map(user);
const DAY = "2027-03-01";

interface BillRow { soa_id: string; total: string; pod_name: string | null; lines: { id: string; description: string; amount: number; sent_amount: number | null }[]; reasons: string[]; already_sent: string; returned_note: string | null; tax_deadline: string | null }
interface ReturnRow { filing_id: string; client_name: string; tax_due: string; pod_name: string | null; can_approve: boolean; reasons: string[]; bill_held: string | null; payment_status: string }

describe.skipIf(!url)("owner approvals by pod and the bill check", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let a: string;
  let b: string;

  /** Runs as the person and keeps the result. */
  async function as<T = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []): Promise<T[]> {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
      await db.query("set local role authenticated");
      const r = await db.query(sql, params);
      await db.query("commit");
      return r.rows as T[];
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  let seq = 0;
  async function client(name: string, reviewer: string, mode = "firm_remits") {
    seq += 1;
    const id = (await db.query(
      `insert into public.clients (brand_id, code, name, taxpayer_type, status, payment_mode) values ($1, $2, $3, 'corporation', 'active', $4) returning id`,
      [brand, `TC-88${String(seq).padStart(2, "0")}`, name, mode],
    )).rows[0].id as string;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'reviewer')`, [id, STAFF, reviewer]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Contact')`, [id, CONTACT]);
    return id;
  }
  async function filing(c: string, tax: number, status = "client_approved", due = "2027-04-25") {
    const o = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2551Q', 'quarterly', '2020-01-01') returning id`, [c])).rows[0].id;
    const id = (await db.query(
      `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date, status, tax_due)
       values ($1, $2, '2551Q', 'Q1 2027', '2027-01-01', '2027-03-31', (select id from public.deadline_rules where form = '2551Q' limit 1), $5, $5, $3, $4) returning id`,
      [o, c, status, tax, due],
    )).rows[0].id as string;
    await db.query(`insert into public.filing_events (filing_instance_id, from_status, to_status, actor, action) values ($1, 'not_started', 'prepared', $2, 'prepare')`, [id, STAFF]);
    return id;
  }
  const bills = () => as<BillRow>(OWNER, `select * from public.bills_for_owner()`);
  const billOf = async (soa: string) => (await bills()).find((x) => x.soa_id === soa);
  const returns = () => as<ReturnRow>(OWNER, `select * from public.returns_for_owner()`);
  const returnOf = async (f: string) => (await returns()).find((x) => x.filing_id === f)!;
  const charge = (c: string, what: string, amount: number, who = STAFF) => as(who, `select public.add_client_charge($1, 'other', $2, $3, $4::date)`, [c, what, amount, DAY]);
  const run = (c: string | null, who = STAFF) => as(who, `select public.run_billing($1::date, $2::uuid)`, [DAY, c]);
  const soaOf = async (c: string) => (await db.query(`select id from public.soas where client_id = $1`, [c])).rows[0].id as string;
  const check = async (items: { id: string; total: number }[], together = true) =>
    (await as<{ r: { sent: number; left: { id: string; why: string }[] } }>(OWNER, `select public.check_bills($1::jsonb, $2) as r`, [JSON.stringify(items), together]))[0].r;
  const approve = async (items: { id: string; tax_due: number; dat_files?: string[] }[]) =>
    (await as<{ r: { approved: number; left: { id: string; why: string }[] } }>(OWNER, `select public.approve_returns_together($1::jsonb) as r`, [JSON.stringify(items)]))[0].r;
  const rules = (kind: string, r: object) => as(OWNER, `select public.save_approval_rules($1, $2::jsonb)`, [kind, JSON.stringify(r)]);
  const seenByContact = async (c: string) => ({
    soas: (await as(CONTACT, `select id from public.soas where client_id = $1`, [c])).length,
    items: (await as<{ description: string }>(CONTACT, `select description from public.due_balances where client_id = $1 order by description`, [c])).map((x) => x.description),
    notices: (await db.query(`select title from public.notifications where user_id = $1 and client_id = $2 and kind = 'statement_issued' order by id`, [CONTACT, c])).rows.map((x) => x.title as string),
  });

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    for (const f of readdirSync(path.join(root, "migrations")).sort()) {
      if (f.startsWith("20270209000001")) {
        // A statement issued before the check existed.
        brand = (await db.query(`insert into public.brands (code, display_name, legal_name) values ('TC', 'Test', 'Test') returning id`)).rows[0].id;
        await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, STAFF, REVIEWER, CONTACT, OTHER_REVIEWER]]);
        await db.query(
          `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $5, 'Owner', 'owner'), ($2, $5, 'Staff One', 'staff'), ($3, $5, 'Reviewer A', 'reviewer'), ($4, $5, 'Reviewer B', 'reviewer')`,
          [OWNER, STAFF, REVIEWER, OTHER_REVIEWER, brand],
        );
        a = await client("Alpha Trading", REVIEWER);
        const s = (await db.query(`insert into public.soas (client_id, billing_date, reference, due_on) values ($1, '2026-11-20', 'OLD-1', '2026-11-25') returning id`, [a])).rows[0].id;
        await db.query(`insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on) values ($1, $2, 'other', 'Old item', 500, '2026-11-25')`, [a, s]);
      }
      await db.query(read(`migrations/${f}`));
    }
    await db.query(read("tests/grants.sql"));
    await db.query(read("seed.sql"));
    b = await client("Beta Foods", OTHER_REVIEWER);
    await as(OWNER, `select public.set_role_module_access('staff', '{"billing": "edit"}'::jsonb)`);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("keeps statements issued before the check with the client", async () => {
    expect((await seenByContact(a)).items).toEqual(["Old item"]);
    expect((await seenByContact(a)).soas).toBe(1);
    expect(await bills()).toEqual([]);
  });

  it("hides a bill staff made from the client, everywhere, until the Owner checks it", async () => {
    await charge(b, "Consultation", 1500);
    await run(b);
    const soa = await soaOf(b);
    expect(await seenByContact(b)).toEqual({ soas: 0, items: [], notices: [] });
    await expect(as(STAFF, `select public.soa_share_token($1)`, [soa])).rejects.toThrow(/waits for the Owner's check/);
    await expect(as(OWNER, `select public.soa_share_token($1)`, [soa])).rejects.toThrow(/waits for the Owner's check/);
    // Staff see it, with the check still open.
    expect(await as(STAFF, `select checked_at from public.due_balances where soa_id = $1`, [soa])).toEqual([{ checked_at: null }]);

    const row = (await billOf(soa))!;
    expect([row.pod_name, Number(row.total), row.lines.map((l) => l.description)]).toEqual(["Reviewer B", 1500, ["Consultation"]]);
    await expect(as(STAFF, `select public.check_bills('[]'::jsonb, false)`)).rejects.toThrow(/Only the Owner/);
    await expect(as(REVIEWER, `select * from public.bills_for_owner()`)).rejects.toThrow(/Only the Owner/);

    // Stale: the amount on the Owner's screen is not the bill's any more.
    expect((await check([{ id: soa, total: 1400 }], false)).left[0].why).toMatch(/changed after you opened/);
    expect(await check([{ id: soa, total: 1500 }], false)).toEqual({ sent: 1, left: [] });
    expect(await seenByContact(b)).toEqual({ soas: 1, items: ["Consultation"], notices: ["New statement of account: ₱1,500.00"] });
    expect((await as<{ t: string }>(STAFF, `select public.soa_share_token($1) as t`, [soa]))[0].t).toMatch(/^[0-9a-f]{64}$/);
    expect(await billOf(soa)).toBeUndefined();
    const who = (await db.query(`select checked_by from public.client_dues where soa_id = $1`, [soa])).rows;
    expect(who).toEqual([{ checked_by: OWNER }]);
  });

  it("holds only the new items of a statement already sent, and an item that changed", async () => {
    const soa = await soaOf(b);
    await charge(b, "Extra copies", 200);
    await run(b);
    expect((await seenByContact(b)).items).toEqual(["Consultation"]);
    const row = (await billOf(soa))!;
    expect([Number(row.total), Number(row.already_sent)]).toEqual([200, 1500]);
    await check([{ id: soa, total: 200 }], false);
    expect((await seenByContact(b)).notices.at(-1)).toBe("Statement of account updated: ₱1,700.00");

    // The amount behind a sent item changes: it waits again and is always one to open.
    await db.query(`update public.client_dues set amount = 1800 where soa_id = $1 and description = 'Consultation'`, [soa]);
    expect((await seenByContact(b)).items).toEqual(["Extra copies"]);
    const changed = (await billOf(soa))!;
    expect(changed.reasons).toContain("changed");
    expect(changed.lines[0].sent_amount).toBe(1500);
    await check([{ id: soa, total: 1800 }], false);
    expect((await seenByContact(b)).items).toEqual(["Consultation", "Extra copies"]);
  });

  it("the Owner's own bill for one client goes out at once; bill all and staff's earlier items wait", async () => {
    const c = await client("Gamma Clinic", REVIEWER);
    await charge(c, "Staff item", 300);
    await run(c);
    await charge(c, "Owner item", 700, OWNER);
    await run(c, OWNER);
    expect((await seenByContact(c)).items).toEqual(["Owner item"]);
    expect((await seenByContact(c)).notices).toEqual(["New statement of account: ₱700.00"]);
    expect((await billOf(await soaOf(c)))!.lines.map((l) => l.description)).toEqual(["Staff item"]);

    const d = await client("Delta Farm", REVIEWER);
    await charge(d, "Ready item", 900);
    await run(null, OWNER);
    expect((await seenByContact(d)).items).toEqual([]);
    expect(await billOf(await soaOf(d))).toBeDefined();
  });

  it("does not use the client's credit on a held item until it is checked", async () => {
    const c = await client("Credit Co", REVIEWER);
    await as(OWNER, `select public.record_deposit($1, $2::date, 400, null, '', '', '', '{}'::uuid[], 'transfer', null)`, [c, "2026-12-01"]);
    await charge(c, "Fee", 1000);
    await run(c);
    const soa = await soaOf(c);
    const open = async () => Number((await db.query(`select open_amount from public.due_balances where soa_id = $1`, [soa])).rows[0].open_amount);
    expect(await open()).toBe(1000);
    await check([{ id: soa, total: 1000 }], false);
    expect(await open()).toBe(600);
  });

  it("sends a bill back to the pod, who fix it and send it for the check again", async () => {
    const c = await client("Epsilon Shop", REVIEWER);
    await charge(c, "Wrong fee", 5000);
    await run(c);
    const soa = await soaOf(c);
    await expect(as(OWNER, `select public.return_bill($1, ' ')`, [soa])).rejects.toThrow(/Say what to fix/);
    await expect(as(STAFF, `select public.return_bill($1, 'x')`, [soa])).rejects.toThrow(/Only the Owner/);
    await as(OWNER, `select public.return_bill($1, 'The fee is 500')`, [soa]);
    expect((await billOf(soa))!.returned_note).toBe("The fee is 500");
    expect(await as(STAFF, `select note from public.bill_returns where soa_id = $1`, [soa])).toHaveLength(1);
    expect(await as(CONTACT, `select note from public.bill_returns`)).toHaveLength(0);
    expect((await check([{ id: soa, total: 5000 }], false)).left[0].why).toMatch(/Sent back/);
    const due = (await billOf(soa))!.lines[0].id;
    await as(STAFF, `select public.remove_held_charge($1)`, [due]);
    await charge(c, "Right fee", 500);
    await run(c);
    await as(STAFF, `select public.resubmit_bill($1)`, [soa]);
    expect(await check([{ id: soa, total: 500 }], false)).toEqual({ sent: 1, left: [] });
    // Once sent, staff cannot take an item off.
    const sent = (await db.query(`select id from public.client_dues where soa_id = $1`, [soa])).rows[0].id;
    await expect(as(STAFF, `select public.remove_held_charge($1)`, [sent])).rejects.toThrow(/still waiting/);
  });

  it("approves bills together only after the Owner's choices, and leaves the exceptions", async () => {
    const [c, d] = [await client("Zeta Store", REVIEWER), await client("Eta Store", REVIEWER)];
    for (const [x, n] of [[c, 100], [d, 9000]] as const) {
      await charge(x, "Monthly work", n);
      await run(x);
    }
    const [sc, sd] = [await soaOf(c), await soaOf(d)];
    const both = [{ id: sc, total: 100 }, { id: sd, total: 9000 }];
    await expect(check(both)).rejects.toThrow(/Choose what you open first/);
    await rules("bills", { over: "5000" });
    expect((await billOf(sd))!.reasons).toEqual(["bill_over"]);
    const r = await check(both);
    expect([r.sent, r.left.map((l) => l.id)]).toEqual([1, [sd]]);
    await rules("bills", { over: "", first_bill: true, typed_items: true, key_clients: true });
    await as(OWNER, `select public.set_key_client($1, true)`, [d]);
    expect((await billOf(sd))!.reasons).toEqual(["key_client", "typed_items", "first_bill"]);
  });

  it("tells the Owner once when tax near its BIR deadline sits on a bill not checked", async () => {
    const c = await client("Theta Bakery", REVIEWER);
    await filing(c, 2500, "client_approved", "2027-03-03");
    await run(c);
    const alerts = (await db.query(`select public.run_unbilled_tax_alerts($1::date) as n`, [DAY])).rows[0].n;
    expect(alerts).toBeGreaterThanOrEqual(1);
    const mine = () => db.query(`select title, body from public.notifications where kind = 'tax_unbilled' and client_id = $1`, [c]).then((r) => r.rows);
    expect(await mine()).toHaveLength(1);
    expect((await mine())[0].title).toBe("Bill waiting for your check: 2551Q Q1 2027, Theta Bakery");
    await db.query(`select public.run_unbilled_tax_alerts($1::date)`, [DAY]);
    expect(await mine()).toHaveLength(1);
  });

  describe("returns", () => {
    it("lists returns by pod with the payment check, for the Owner only", async () => {
      const c = await client("Iota Hardware", REVIEWER);
      const f = await filing(c, 4000);
      await expect(as(REVIEWER, `select * from public.returns_for_owner()`)).rejects.toThrow(/Only the Owner/);
      let r = await returnOf(f);
      expect([r.pod_name, r.can_approve, r.payment_status, r.bill_held]).toEqual(["Reviewer A", false, "unpaid", null]);
      // Billed by staff: the reason it is unpaid is the Owner's own check.
      await run(c);
      r = await returnOf(f);
      expect(r.bill_held).toBe(await soaOf(c));
      await check([{ id: await soaOf(c), total: 4000 }], false);
      const due = (await db.query(`select id from public.client_dues where filing_instance_id = $1`, [f])).rows[0].id;
      await as(OWNER, `select public.record_deposit($1, $2::date, 4000, null, '', '', '', $3::uuid[], 'transfer', null)`, [c, "2026-12-01", [due]]);
      expect(await returnOf(f)).toMatchObject({ can_approve: true, payment_status: "paid", bill_held: null });
    });

    it("approves the clean ones together, each with its own checks and record; leaves the rest", async () => {
      const mk = async (name: string, tax: number, mode = "client_pays_direct", due?: string) => {
        const c = await client(name, REVIEWER, mode);
        return { c, f: await filing(c, tax, "client_approved", due) };
      };
      const clean = await mk("Kappa One", 1000);
      const nil = await mk("Kappa Nil", 0);
      const big = await mk("Kappa Big", 80000);
      const unpaid = await mk("Kappa Unpaid", 500, "firm_remits");
      const flagged = await mk("Kappa Flagged", 100);
      const stale = await mk("Kappa Stale", 700);
      const items = [clean, nil, big, unpaid, flagged].map((x, i) => ({ id: x.f, tax_due: [1000, 0, 80000, 500, 100][i] }));
      items[0] = { ...items[0], dat_files: ["a.DAT"] } as (typeof items)[0];
      items.push({ id: stale.f, tax_due: 650 });
      await expect(approve(items)).rejects.toThrow(/Choose what you open first/);
      await rules("returns", { over: "50000" });
      await as(REVIEWER, `select public.flag_client($1, 'Sends documents late every month')`, [flagged.c]);

      const r = await approve(items);
      expect(r.approved).toBe(2);
      const why = Object.fromEntries(r.left.map((l) => [l.id, l.why]));
      expect(why[big.f]).toMatch(/open first/);
      expect(why[flagged.f]).toMatch(/open first/);
      expect(why[stale.f]).toMatch(/tax due changed/);
      expect(why[unpaid.f]).toMatch(/not verified yet/);
      const events = (await db.query(`select actor, data from public.filing_events where filing_instance_id = $1 and action = 'owner_approve'`, [clean.f])).rows;
      expect(events).toHaveLength(1);
      expect(events[0].actor).toBe(OWNER);
      expect(events[0].data).toMatchObject({ together: true, payment_status: "not_applicable" });
      expect((await db.query(`select status, esubmission_required, esubmission_files from public.filing_instances where id = $1`, [clean.f])).rows[0]).toEqual({ status: "owner_approved", esubmission_required: true, esubmission_files: ["a.DAT"] });
      expect((await db.query(`select status from public.filing_instances where id = any($1) order by 1`, [[big.f, unpaid.f, flagged.f, stale.f]])).rows.map((x) => x.status)).toEqual(Array(4).fill("client_approved"));
      // The Owner still approves an exception one by one.
      expect((await as<{ status: string }>(OWNER, `select (x).status from public.advance_filing($1, 'owner_approve') as x`, [big.f]))[0].status).toBe("owner_approved");
      // Not the reviewer, and not twice.
      await expect(as(REVIEWER, `select public.approve_returns_together($1::jsonb)`, [JSON.stringify([{ id: stale.f, tax_due: 700 }])])).rejects.toThrow(/Only the Owner/);
      expect((await approve([{ id: clean.f, tax_due: 1000 }])).left[0].why).toMatch(/No longer waiting/);
    });

    it("applies each of the Owner's choices", async () => {
      const c = await client("Lambda Co", REVIEWER, "client_pays_direct");
      const f = await filing(c, 10, "client_approved", "2026-01-05");
      await db.query(`insert into public.filing_events (filing_instance_id, from_status, to_status, actor, action, note) values ($1, 'prepared', 'not_started', $2, 'kick_back', 'Fix')`, [f, REVIEWER]);
      await as(OWNER, `select public.set_key_client($1, true)`, [c]);
      await rules("returns", {});
      expect((await returnOf(f)).reasons).toEqual([]);
      await rules("returns", { over: "0", key_clients: true, sent_back: true, past_due: true, firm_advances: true });
      expect((await returnOf(f)).reasons).toEqual(["key_client", "tax_over", "sent_back", "past_due"]);
      const g = await client("Mu Co", REVIEWER);
      const h = await filing(g, 40);
      await as(OWNER, `select public.set_filing_bir_payment($1, 'firm_advances', 'Client is away')`, [h]);
      expect(await returnOf(h)).toMatchObject({ can_approve: true, reasons: ["tax_over", "firm_advances"] });
      await expect(rules("returns", { over: "-1" })).rejects.toThrow(/zero or more/);
    });
  });

  it("only the client's reviewer or the Owner flags a client, and the client never sees it", async () => {
    const c = await client("Nu Co", REVIEWER);
    for (const who of [STAFF, OTHER_REVIEWER, CONTACT]) await expect(as(who, `select public.flag_client($1, 'x')`, [c])).rejects.toThrow(/Only the client's reviewer/);
    await as(REVIEWER, `select public.flag_client($1, 'No payroll sent')`, [c]);
    await as(REVIEWER, `select public.flag_client($1, 'No payroll sent for two months')`, [c]);
    const read = async (who: string) => (await as<{ note: string }>(who, `select note from public.client_flags where client_id = $1 and cleared_at is null`, [c])).map((x) => x.note);
    expect(await read(OWNER)).toEqual(["No payroll sent for two months"]);
    expect(await read(STAFF)).toHaveLength(1);
    expect(await read(OTHER_REVIEWER)).toEqual([]);
    expect(await read(CONTACT)).toEqual([]);
    expect(await as(REVIEWER, `select * from public.owner_key_clients`)).toEqual([]);
    expect(await as(REVIEWER, `select * from public.owner_approval_rules`)).toEqual([]);
    await as(REVIEWER, `select public.clear_client_flag($1)`, [c]);
    expect(await read(OWNER)).toEqual([]);
  });
});
