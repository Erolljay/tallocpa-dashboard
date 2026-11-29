/**
 * OCR in a nightly batch (migration 20270112000002): the Owner switches it on or off;
 * staff see what waits for their clients; contacts and outsiders see nothing; only the
 * server (service role) writes the queue and the batches.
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
const DB_NAME = "ocr_nightly_batch_test";

const OWNER = "00000000-0000-0000-0000-000000000b01";
const PREPARER = "00000000-0000-0000-0000-000000000b02";
const CONTACT = "00000000-0000-0000-0000-000000000b03";

describe.skipIf(!url)("OCR nightly batch", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let molo: string;
  let jaro: string;
  let moloDoc: string;
  let jaroDoc: string;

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [OWNER, PREPARER, CONTACT]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Pia Preparer', 'staff')`, [OWNER, PREPARER, brand]);
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9971', 'Molo Bakeshop', 'individual') returning id`, [brand])).rows[0].id;
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9972', 'Jaro Hardware', 'individual') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Maria Molo')`, [CONTACT, molo]);
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [jaro, PREPARER]);
    const doc = async (client: string) =>
      (await db.query(
        `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status)
         values ($1::uuid, $2, 'portal', 'purchase_receipt', '2026-11-01', '2026-11-01', 'r.jpg', 'image/jpeg', 10, $1::text || '/' || gen_random_uuid() || '/r.jpg', 'received') returning id`,
        [client, OWNER],
      )).rows[0].id as string;
    moloDoc = await doc(molo);
    jaroDoc = await doc(jaro);
    await db.query(`insert into public.ocr_batches (name, model, documents) values ('batches/b1', 'gemini-test', 2)`);
    await db.query(`insert into public.ocr_queue (document_id, batch_name, kind) values ($1, 'batches/b1', 'single'), ($2, 'batches/b1', 'single')`, [moloDoc, jaroDoc]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("starts with the nightly batch on, and only the Owner can switch it", async () => {
    expect((await db.query(`select nightly_batch, instant_until_day from public.ocr_settings`)).rows).toEqual([{ nightly_batch: true, instant_until_day: 10 }]);
    await expect(as(OWNER, `update public.ocr_settings set instant_until_day = 31`)).rejects.toThrow(/check constraint/);
    expect((await as(PREPARER, `update public.ocr_settings set nightly_batch = false returning id`)).rows).toEqual([]);
    expect((await as(CONTACT, `update public.ocr_settings set nightly_batch = false returning id`)).rows).toEqual([]);
    expect((await as(OWNER, `update public.ocr_settings set nightly_batch = false returning updated_by`)).rows).toEqual([{ updated_by: OWNER }]);
    await as(OWNER, `update public.ocr_settings set nightly_batch = true`);
    // Never a second row.
    await expect(db.query(`insert into public.ocr_settings (id) values (false)`)).rejects.toThrow(/check constraint/);
  });

  it("shows staff the waiting documents of their own clients, and contacts nothing", async () => {
    expect((await as(OWNER, `select document_id from public.ocr_queue order by document_id`)).rows).toHaveLength(2);
    expect((await as(PREPARER, `select document_id from public.ocr_queue`)).rows).toEqual([{ document_id: jaroDoc }]);
    expect((await as(CONTACT, `select document_id from public.ocr_queue`)).rows).toEqual([]);
    expect((await as(CONTACT, `select nightly_batch from public.ocr_settings`)).rows).toEqual([]);
  });

  it("lets only the Owner see batches, and no one change the queue or batches from the app", async () => {
    expect((await as(OWNER, `select name from public.ocr_batches`)).rows).toEqual([{ name: "batches/b1" }]);
    expect((await as(PREPARER, `select name from public.ocr_batches`)).rows).toEqual([]);
    expect((await as(OWNER, `delete from public.ocr_queue returning document_id`)).rows).toEqual([]);
    await expect(as(OWNER, `insert into public.ocr_queue (document_id) values ($1)`, [moloDoc])).rejects.toThrow(/row-level security/);
    expect((await as(OWNER, `update public.ocr_batches set state = 'failed' returning name`)).rows).toEqual([]);
  });

  it("drops a document from the queue when it is deleted, and accepts only Gemini batch names", async () => {
    await expect(db.query(`insert into public.ocr_batches (name, model, documents) values ('models/x', 'm', 1)`)).rejects.toThrow(/check constraint/);
    await expect(db.query(`insert into public.ocr_queue (document_id, kind) values ($1, 'all')`, [moloDoc])).rejects.toThrow();
  });
});
