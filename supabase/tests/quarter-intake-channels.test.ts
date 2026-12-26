/**
 * The open quarter on the upload link and Telegram (migration
 * 20270122000010_quarter_intake_channels.sql): both run as the service role, and read the
 * client's open quarter through the link's token or the linked chat, never by client id
 * from a browser. No row before the quarterly close applies to the client.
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
const DB_NAME = "quarter_intake_channels_test";

const OWNER = "00000000-0000-0000-0000-000000000e01";
const CONTACT = "00000000-0000-0000-0000-000000000e02";
const CHAT = 880011;
const OTHER_CHAT = 880012;
const COLUMNS = `quarter_start::text, quarter_end::text, cutoff::text, close_target::text, quarterly_from::text`;

describe.skipIf(!url)("Open quarter on the upload link and Telegram", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let molo: string;
  let jaro: string;
  let token: string;

  async function as(user: string | null, sql: string, params: unknown[] = [], role = "authenticated") {
    await db.query("begin");
    if (user) await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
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
  const server = (sql: string, params: unknown[] = []) => as(null, sql, params, "service_role");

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
    await db.query(`grant usage on schema public to service_role`);
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, CONTACT]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, 'Owner', 'owner')`, [OWNER, brand]);
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9941', 'Molo Bakeshop', 'individual') returning id`, [brand])).rows[0].id;
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9942', 'Jaro Hardware', 'individual') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Maria Molo')`, [CONTACT, molo]);
    // Molo closes by the quarter since long ago; Jaro not yet.
    await db.query(`update public.clients set quarterly_from = '2026-01-01' where id = $1`, [molo]);
    await db.query(`update public.clients set quarterly_from = '2099-01-01' where id = $1`, [jaro]);
    token = (await as(OWNER, `select public.upload_link($1) as t`, [molo])).rows[0].t;
    await db.query(`insert into public.telegram_links (chat_id, user_id, client_id) values ($1, $2, $3)`, [CHAT, CONTACT, molo]);
    await db.query(`insert into public.telegram_links (chat_id, user_id, client_id, staff) values ($1, $2, $3, true)`, [OTHER_CHAT, OWNER, jaro]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("gives the upload page the same open quarter the signed-in portal gets", async () => {
    const portal = (await as(OWNER, `select ${COLUMNS} from public.client_open_quarter($1)`, [molo])).rows;
    expect(portal).toHaveLength(1);
    expect(portal[0].quarterly_from).toBe("2026-01-01");
    const page = (await server(`select ${COLUMNS} from public.upload_link_quarter($1)`, [token])).rows;
    expect(page).toEqual(portal);
    // The 10th and the 15th after the quarter ends.
    const days = (await db.query(`select ($2::date - $1::date) as cutoff, ($3::date - $1::date) as target`, [page[0].quarter_end, page[0].cutoff, page[0].close_target])).rows[0];
    expect(days).toEqual({ cutoff: 10, target: 15 });
  });

  it("gives no quarter for a link that does not work, or before the quarterly close applies", async () => {
    expect((await server(`select * from public.upload_link_quarter($1)`, ["0".repeat(64)])).rows).toEqual([]);
    const t = (await as(OWNER, `select public.upload_link($1) as t`, [jaro])).rows[0].t;
    expect((await server(`select * from public.upload_link_quarter($1)`, [t])).rows).toEqual([]);
    // A link turned off stops telling the quarter too.
    await as(OWNER, `select public.upload_link_off($1)`, [jaro]);
    await db.query(`update public.clients set quarterly_from = '2026-01-01' where id = $1`, [jaro]);
    expect((await server(`select * from public.upload_link_quarter($1)`, [t])).rows).toEqual([]);
    await db.query(`update public.clients set quarterly_from = '2099-01-01' where id = $1`, [jaro]);
  });

  it("gives the bot the open quarter only of a client the chat sends for", async () => {
    const portal = (await as(OWNER, `select ${COLUMNS} from public.client_open_quarter($1)`, [molo])).rows;
    expect((await server(`select ${COLUMNS} from public.telegram_open_quarter($1, $2)`, [CHAT, molo])).rows).toEqual(portal);
    // Before the quarterly close: none. Another chat's client: none.
    expect((await server(`select * from public.telegram_open_quarter($1, $2)`, [OTHER_CHAT, jaro])).rows).toEqual([]);
    expect((await server(`select * from public.telegram_open_quarter($1, $2)`, [OTHER_CHAT, molo])).rows).toEqual([]);
    expect((await server(`select * from public.telegram_open_quarter($1, $2)`, [999, molo])).rows).toEqual([]);
    // A file still waiting for a client the chat has since left keeps its quarter.
    await db.query(
      `insert into public.telegram_uploads (chat_id, user_id, client_id, file_id, file_name, mime_type, size_bytes) values ($1, $2, $3, 'tg-file', 'a.jpg', 'image/jpeg', 10)`,
      [OTHER_CHAT, OWNER, molo],
    );
    expect((await server(`select ${COLUMNS} from public.telegram_open_quarter($1, $2)`, [OTHER_CHAT, molo])).rows).toEqual(portal);
  });

  it("is for the server only: no one signed in or anonymous can call them", async () => {
    for (const [user, role] of [[CONTACT, "authenticated"], [OWNER, "authenticated"], [null, "anon"]] as const) {
      await expect(as(user, `select * from public.upload_link_quarter($1)`, [token], role)).rejects.toThrow(/permission denied/);
      await expect(as(user, `select * from public.telegram_open_quarter($1, $2)`, [CHAT, molo], role)).rejects.toThrow(/permission denied/);
    }
    await expect(as(null, `select * from public.client_open_quarter($1)`, [molo], "anon")).rejects.toThrow(/permission denied/);
  });

  describe("the reminder when the payroll is the one thing missing (migration 20270122000012)", () => {
    const due = async (today: string) =>
      // As the nightly job (the database's own role in these tests, like the cycle tests in db.test.ts).
      (await db.query(`select kind from public.cycle_notices_due($1) where client_id = $2`, [today, molo])).rows.map((r) => r.kind as string);
    const doc = async (type: string) =>
      (await db.query(
        `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
         values ($1, $2, 'staff', $3, '2026-11-01', '2026-11-01', 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received') returning id`, [molo, OWNER, type])).rows[0].id as string;
    let employee: string;

    it("goes to a client with employees who sent other documents but no payroll", async () => {
      await db.query(`update public.clients set status = 'active' where id = $1`, [molo]);
      await db.query(`delete from public.document_cycles where client_id = $1`, [molo]);
      await db.query(`insert into public.document_cycles (client_id, period, cutoff_date, requested_at, approver_reminded_at) values ($1, '2026-11-01', '2026-12-05', '2026-11-20 08:00+08', '2026-12-02 08:00+08')`, [molo]);
      employee = (await db.query(`insert into public.employees (client_id, last_name, first_name) values ($1, 'Cruz', 'Lea') returning id`, [molo])).rows[0].id;
      // Nothing sent at all: the usual reminder.
      expect(await due("2026-12-04")).toEqual(["reminder"]);
      await doc("sales_invoice");
      expect(await due("2026-12-04")).toEqual(["payroll_reminder"]);
      // Not before the day before the cutoff.
      expect(await due("2026-12-03")).toEqual([]);
    });

    it("does not go once a payroll arrived, without employees, or before the quarterly close", async () => {
      const payroll = await doc("payroll");
      expect(await due("2026-12-04")).toEqual([]);
      await db.query(`delete from public.documents where id = $1`, [payroll]);
      await db.query(`update public.employees set active = false where id = $1`, [employee]);
      expect(await due("2026-12-04")).toEqual([]);
      await db.query(`update public.employees set active = true where id = $1`, [employee]);
      await db.query(`update public.clients set quarterly_from = '2027-01-01' where id = $1`, [molo]);
      expect(await due("2026-12-04")).toEqual([]);
      await db.query(`update public.clients set quarterly_from = '2026-10-01' where id = $1`, [molo]);
      expect(await due("2026-12-04")).toEqual(["payroll_reminder"]);
    });

    it("is marked as the month's reminder, so it goes once", async () => {
      const cycle = (await db.query(`select id from public.document_cycles where client_id = $1`, [molo])).rows[0].id;
      await db.query(`select public.mark_cycle_notice($1, 'reminder')`, [cycle]);
      expect(await due("2026-12-05")).toEqual([]);
    });
  });
});
