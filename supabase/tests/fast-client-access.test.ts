/**
 * Client read policies checked once per query (migration
 * 20270112000001_fast_client_access_policies.sql): the same people see the same
 * clients' rows as with private.can_access_client(), and no read policy is left in
 * the per-row form that made a large client's books time out.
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
const DB_NAME = "fast_client_access_test";

const OWNER = "00000000-0000-0000-0000-000000000c01";
const STAFF = "00000000-0000-0000-0000-000000000c02";
const UNASSIGNED = "00000000-0000-0000-0000-000000000c03";
const FORMER = "00000000-0000-0000-0000-000000000c04"; // assigned, profile deactivated
const CONTACT = "00000000-0000-0000-0000-000000000c05"; // client user of an open and a closed business
const OUTSIDER = "00000000-0000-0000-0000-000000000c06"; // signed in, nobody
const USERS = { OWNER, STAFF, UNASSIGNED, FORMER, CONTACT, OUTSIDER };

describe.skipIf(!url)("client read policies, checked once per query", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  const c: Record<string, string> = {};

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [Object.values(USERS)]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role, active)
       values ($1, $5, 'Owner', 'owner', true), ($2, $5, 'Staff', 'staff', true), ($3, $5, 'Unassigned', 'staff', true), ($4, $5, 'Former', 'staff', false)`,
      [OWNER, STAFF, UNASSIGNED, FORMER, brand],
    );
    for (const [key, code] of [["assigned", "TC-9701"], ["other", "TC-9702"], ["open", "TC-9703"], ["closing", "TC-9704"], ["closed", "TC-9705"]]) {
      c[key] = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, $2, $3, 'corporation') returning id`, [brand, code, `Client ${key}`])).rows[0].id;
    }
    await db.query(`update public.clients set status = 'inactive', inactive_since = now() - interval '10 days' where id = $1`, [c.closing]);
    await db.query(`update public.clients set status = 'inactive', inactive_since = now() - interval '2 months 1 day' where id = $1`, [c.closed]);
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($1, $3, 'preparer'), ($4, $2, 'reviewer')`, [c.assigned, STAFF, FORMER, c.open]);
    await db.query(
      `insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Contact'), ($1, $3, 'Contact'), ($1, $4, 'Contact')`,
      [CONTACT, c.open, c.closing, c.closed],
    );
    for (const id of Object.values(c)) {
      await db.query(
        `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
         values ($1, $2, 'staff', 'purchase_receipt', '2027-01-01', '2027-01-01', 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, 'received')`,
        [id, OWNER],
      );
      await db.query(`insert into public.engagements (client_id, service_line, start_date) values ($1, 'bookkeeping', '2027-01-01')`, [id]);
    }
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("gives every person the same answer for every client as can_access_client", async () => {
    for (const [who, user] of Object.entries(USERS)) {
      const { rows } = await as(
        user,
        `select c.code,
                private.is_staff() and private.can_access_client(c.id) as old_staff,
                (select private.is_staff()) and ((select private.is_owner()) or c.id = any ((select private.my_client_ids())::uuid[])) as new_staff,
                private.can_access_client(c.id) as old_any,
                coalesce((select private.is_owner()) or c.id = any ((select private.my_client_ids())::uuid[]), false) as new_any
         from public.clients c where c.code like 'TC-97%' order by c.code`,
      );
      for (const r of rows) {
        expect({ who, code: r.code, staff: r.new_staff }).toEqual({ who, code: r.code, staff: r.old_staff });
        expect({ who, code: r.code, any: r.new_any }).toEqual({ who, code: r.code, any: r.old_any });
      }
    }
  });

  it("shows each person the rows they saw before", async () => {
    const visible = async (user: string, table: string) =>
      (await as(user, `select c.code from public.${table} t join public.clients c on c.id = t.client_id where c.code like 'TC-97%' order by c.code`)).rows.map((r) => r.code);
    // documents: anyone with access (staff and the contacts of a business still open or closing).
    expect(await visible(OWNER, "documents")).toEqual(["TC-9701", "TC-9702", "TC-9703", "TC-9704", "TC-9705"]);
    expect(await visible(STAFF, "documents")).toEqual(["TC-9701", "TC-9703"]);
    expect(await visible(UNASSIGNED, "documents")).toEqual([]);
    expect(await visible(FORMER, "documents")).toEqual([]);
    expect(await visible(CONTACT, "documents")).toEqual(["TC-9703", "TC-9704"]);
    expect(await visible(OUTSIDER, "documents")).toEqual([]);
    // client_books: staff only, so a contact sees nothing even of an open business.
    await db.query(`insert into public.client_books (client_id, template, books_start) select id, 'stock_corporation', '2027-01-01' from public.clients where code like 'TC-97%'`);
    expect(await visible(STAFF, "client_books")).toEqual(["TC-9701", "TC-9703"]);
    expect(await visible(CONTACT, "client_books")).toEqual([]);
    expect(await visible(FORMER, "client_books")).toEqual([]);
  });

  it("leaves no client read policy in the per-row form", async () => {
    const { rows } = await db.query(
      `select tablename, policyname from pg_policies
       where schemaname = 'public' and cmd = 'SELECT'
         and qual in ('(private.is_staff() AND private.can_access_client(client_id))', 'private.can_access_client(client_id)')`,
    );
    // A new table's read policy written the old way would check access row by row again:
    // write it as (select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])).
    expect(rows).toEqual([]);
    const fast = (await db.query(`select count(*)::int n from pg_policies where schemaname = 'public' and qual like '%my_client_ids%'`)).rows[0].n;
    expect(fast).toBeGreaterThanOrEqual(39);
  });

  it("does not let anyone outside call my_client_ids", async () => {
    const { rows } = await db.query(`select has_function_privilege('anon', 'private.my_client_ids()', 'execute') as anon`);
    expect(rows[0].anon).toBe(false);
  });
});
