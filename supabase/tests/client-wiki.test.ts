/**
 * Second Memory, steps 11 and 13 (src/lib/wiki/client-load.ts; docs/SECOND-MEMORY.md
 * §4.1, §5): the Client Wiki is read with the caller's own session, so row-level
 * security decides whose rows it holds. Every client table and view the loader reads
 * (src/lib/wiki/client-sources.ts), and its two functions, give a staff member only the
 * clients assigned to them, the Owner every client, and portal contacts and strangers
 * nothing internal. The download itself is Owner only (requireOwner, route.test.ts).
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLIENT_WIKI_TABLES, CLIENT_WIKI_VIA_PARENT } from "../../src/lib/wiki/client-sources";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "client_wiki_test";

const OWNER = "00000000-0000-0000-0000-00000000c101";
const PREPARER = "00000000-0000-0000-0000-00000000c102";
const OTHER = "00000000-0000-0000-0000-00000000c103";
const CONTACT = "00000000-0000-0000-0000-00000000c104";
const STRANGER = "00000000-0000-0000-0000-00000000c105";
const MOLO_CONTACT = "00000000-0000-0000-0000-00000000c106";

/**
 * Who is assigned to which client is firm-wide for staff (the staff screens show every
 * team); the loader still reads it for the one client. Every other source is per client.
 */
const STAFF_WIDE = ["staff_assignments"];

/** Internal tables a portal contact never reads (the others are the client's own: its contacts, returns, files, requests). */
const INTERNAL = ["client_internal_profiles", "client_briefs", "client_brief_versions", "coa_mapping_rules", "meetings", "client_notes_timeline", "audit_cases", "audit_case_events", "call_scripts", "audit_risk_explanations", "bir_mail", "payment_mail"];

describe.skipIf(!url)("the Client Wiki's sources follow row-level security", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let jaro: string;
  let molo: string;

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
  /** The clients whose rows the user sees in a table or view (by its client_id). */
  const clientsSeen = async (user: string, rel: string) => {
    const client = CLIENT_WIKI_VIA_PARENT[rel as keyof typeof CLIENT_WIKI_VIA_PARENT] ?? "client_id";
    const r = await attempt(user, `select distinct (${client})::text as c from public.${rel}`);
    return r.error ? [] : r.rows.map((x) => x.c as string).sort();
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
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER, CONTACT, STRANGER, MOLO_CONTACT]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, PREPARER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9971', 'Jaro Hardware', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9972', 'Molo Builders', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($3, $4, 'preparer')`, [jaro, PREPARER, molo, OTHER]);
    await db.query(`insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Owner of Jaro Hardware'), ($3, $4, 'Owner of Molo Builders')`, [jaro, CONTACT, molo, MOLO_CONTACT]);

    // A row in every source, for both clients (written as the database owner).
    const rule = (await db.query(`select id from public.deadline_rules where form = '2550Q' limit 1`)).rows[0].id;
    const industry = (await db.query(`select id from public.industries order by name limit 1`)).rows[0].id;
    for (const [i, c] of [jaro, molo].entries()) {
      const author = i === 0 ? PREPARER : OTHER;
      await db.query(`insert into public.client_registrations (client_id, registration_date, tax_types) values ($1, '2015-01-05', '["vat"]')`, [c]);
      await db.query(`insert into public.engagements (client_id, service_line, start_date) values ($1, (select code from public.service_lines limit 1), '2026-01-01')`, [c]);
      await db.query(`insert into public.client_industries (client_id, industry_id) values ($1, $2)`, [c, industry]);
      await db.query(`insert into public.client_internal_profiles (client_id, audit_history) values ($1, 'never_audited')`, [c]);
      await db.query(`insert into public.client_briefs (client_id, wants, version) values ($1, 'Clean books.', 1)`, [c]);
      await db.query(`insert into public.client_brief_versions (client_id, version, sections, saved_by) values ($1, 1, '{}', $2)`, [c, author]);
      const account = (await db.query(`insert into public.ledger_accounts (client_id, code, name, type, normal_side, fs_line) values ($1, '6150', 'Communication', 'expense', 'debit', 'operating_expenses') returning id`, [c])).rows[0].id;
      await db.query(`insert into public.coa_mapping_rules (client_id, match_kind, match_value, account_id, source, proposed_by_user) values ($1, 'party', 'Globe', $2, 'preparer', $3)`, [c, account, author]);
      const ob = (await db.query(`insert into public.obligations (client_id, form, frequency, start_date) values ($1, '2550Q', 'quarterly', '2015-01-05') returning id`, [c])).rows[0].id;
      const filing = (await db.query(
        `insert into public.filing_instances (obligation_id, client_id, form, period_label, period_start, period_end, rule_id, statutory_due_date, due_date)
         values ($1, $2, '2550Q', '2026-Q3', '2026-07-01', '2026-09-30', $3, '2026-10-25', '2026-10-25') returning id`,
        [ob, c, rule],
      )).rows[0].id;
      await db.query(`insert into public.filing_files (filing_instance_id, client_id, kind, file_name, mime_type, size_bytes, storage_path) values ($1, $2, 'filed_copy', 'f.pdf', 'application/pdf', 10, $3)`, [filing, c, `x/${c}/f.pdf`]);
      await db.query(`insert into public.payment_mail (gmail_message_id, mailbox, received_at, sender, channel, status, filing_instance_id, client_id) values ($1, 'support', now(), 'bank', 'unionbank', 'attached', $2, $3)`, [`pm-${i}`, filing, c]);
      const mail = (await db.query(`insert into public.bir_mail (gmail_message_id, received_at, status, client_id, filing_instance_id) values ($1, now(), 'matched', $2, $3) returning id`, [`bm-${i}`, c, filing])).rows[0].id;
      await db.query(`insert into public.client_requests (client_id, direction, subject) values ($1, 'to_client', 'Bank statements')`, [c]);
      await db.query(`insert into public.meetings (client_id, held_on, title, source, prepared_by_user, purpose) values ($1, '2026-11-20', 'Kickoff', 'staff_minutes', $2, 'Start.')`, [c, author]);
      await db.query(`insert into public.client_notes (client_id, body, created_by) values ($1, 'Always late.', $2)`, [c, author]);
      const audit = (await db.query(`insert into public.audit_cases (client_id, taxable_year, authority_kind) values ($1, 2025, 'eLA') returning id`, [c])).rows[0].id;
      await db.query(`insert into public.audit_case_events (case_id, client_id, kind, bir_mail_id) values ($1, $2, 'authority', $3)`, [audit, c, mail]);
      await db.query(`insert into public.call_scripts (kind, client_id, body_md, prepared_by_user) values ('kickoff', $1, '# Agenda', $2)`, [c, author]);
      await db.query(`insert into public.audit_risk_explanations (client_id, taxable_year, signal_key, explanation, prepared_by) values ($1, 2025, (select key from public.audit_risk_thresholds limit 1), 'Because.', $2)`, [c, author]);
      const k = (await db.query(`insert into public.registration_cases (client_id, kind, period_year, lgu_served, employer, opened_by) values ($1, 'renewal', 2026, true, false, $2) returning id`, [c, OWNER])).rows[0].id;
      const step = (await db.query(`insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order) values ($1, 'barangay', 'barangay', 'Barangay clearance', 'Clearance no.', 1) returning id`, [k])).rows[0].id;
      await db.query(`insert into public.registration_step_files (step_id, case_id, client_id, file_name, mime_type, size_bytes, storage_path) values ($1, $2, $3, 'clearance.pdf', 'application/pdf', 10, $4)`, [step, k, c, `${c}/${k}/clearance.pdf`]);      await db.query(`insert into public.sec_deadline_dates (client_id, year, kind, due_on, last_day, basis) values ($1, 2026, 'gis', '2026-05-15', '2026-05-15', 'test')`, [c]);
    }
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("the Owner sees every client's rows in every source", async () => {
    expect((await attempt(OWNER, `select id::text from public.clients order by code`)).rows.map((r) => r.id)).toEqual([jaro, molo]);
    for (const t of CLIENT_WIKI_TABLES) expect(await clientsSeen(OWNER, t), t).toEqual([jaro, molo].sort());
  });

  it("a staff member's session reads only the clients assigned to them", async () => {
    expect((await attempt(PREPARER, `select id::text from public.clients`)).rows.map((r) => r.id)).toEqual([jaro]);
    for (const t of CLIENT_WIKI_TABLES.filter((x) => !STAFF_WIDE.includes(x))) {
      expect(await clientsSeen(PREPARER, t), t).toEqual([jaro]);
      expect(await clientsSeen(OTHER, t), t).toEqual([molo]);
    }
    // The books functions refuse, or return nothing for, another staff member's client.
    expect((await attempt(PREPARER, `select * from public.books_month_status($1, 2026)`, [molo])).rows).toEqual([]);
    expect((await attempt(PREPARER, `select * from public.books_month_status($1, 2026)`, [jaro])).rows).toHaveLength(12);
    expect((await attempt(PREPARER, `select * from public.trial_balance($1, '2026-09-01', '2026-09-30')`, [molo])).rows).toEqual([]);
    expect((await attempt(PREPARER, `select * from public.trial_balance($1, '2026-09-01', '2026-09-30')`, [jaro])).rows).toHaveLength(1);
  });

  it("portal contacts and strangers read nothing internal", async () => {
    for (const t of INTERNAL) expect(await clientsSeen(CONTACT, t), t).toEqual([]);
    for (const t of CLIENT_WIKI_TABLES) expect(await clientsSeen(STRANGER, t), t).toEqual([]);
  });
});
