/**
 * Upload links (migration 20270112000001_upload_links.sql): the Owner or staff assigned
 * to a client make its link; whoever has it sends files into that client's Inbox
 * without signing in (the upload page runs as the service role), as Other in the open
 * month unless they say otherwise; staff correct the kind in review.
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
const DB_NAME = "upload_links_test";

const OWNER = "00000000-0000-0000-0000-000000000f01";
const PREPARER = "00000000-0000-0000-0000-000000000f02";
const CONTACT = "00000000-0000-0000-0000-000000000f03";
const OUTSIDER = "00000000-0000-0000-0000-000000000f04";

describe.skipIf(!url)("Upload links", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let molo: string;
  let jaro: string;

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
  const page = (sql: string, params: unknown[] = []) => as(null, sql, params, "service_role");
  const link = (user: string, client: string, renew = false) =>
    as(user, `select public.upload_link($1, $2) as t`, [client, renew]).then((r) => r.rows[0].t as string);
  const register = (token: string, docType: string | null = null, month: string | null = null, sender: string | null = null, mime = "image/jpeg", size = 1200) =>
    page(
      `select id, client_id, uploaded_by, source, sender_name, doc_type, document_month::text, status, storage_path
       from public.upload_link_register($1, $2, $3, 'Resibo 1.jpg', $4, $5, $6)`,
      [token, docType, month, mime, size, sender],
    ).then((r) => r.rows[0]);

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4)`, [OWNER, PREPARER, CONTACT, OUTSIDER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Pia Preparer', 'staff')`, [OWNER, PREPARER, brand]);
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9961', 'Molo Bakeshop', 'individual') returning id`, [brand])).rows[0].id;
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9962', 'Jaro Hardware', 'individual') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Maria Molo')`, [CONTACT, molo]);
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [jaro, PREPARER]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("is made only by the Owner or staff assigned to the client, and kept until renewed", async () => {
    await expect(link(PREPARER, molo)).rejects.toThrow(/Only the Owner or staff assigned/);
    await expect(link(CONTACT, molo)).rejects.toThrow(/Only the Owner or staff assigned/);
    const t = await link(OWNER, molo);
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(await link(OWNER, molo)).toBe(t);
    expect(await link(PREPARER, jaro)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is seen by the client's staff only, never by its contacts or other staff", async () => {
    expect((await as(OWNER, `select client_id from public.upload_links order by client_id`)).rows).toHaveLength(2);
    expect((await as(PREPARER, `select client_id from public.upload_links`)).rows).toEqual([{ client_id: jaro }]);
    expect((await as(CONTACT, `select client_id from public.upload_links`)).rows).toEqual([]);
    expect((await as(OUTSIDER, `select client_id from public.upload_links`)).rows).toEqual([]);
    // No one writes the table directly.
    await expect(as(OWNER, `update public.upload_links set token = repeat('a', 64)`)).resolves.toMatchObject({ rowCount: 0 });
  });

  it("can be used only by the upload page (service role)", async () => {
    const t = await link(OWNER, molo);
    await expect(as(CONTACT, `select * from public.upload_link_client($1)`, [t])).rejects.toThrow(/permission denied/);
    await expect(as(CONTACT, `select public.upload_link_register($1, null, null, 'a.jpg', 'image/jpeg', 10, null)`, [t])).rejects.toThrow(/permission denied/);
    const c = (await page(`select client_id, name from public.upload_link_client($1)`, [t])).rows;
    expect(c).toEqual([{ client_id: molo, name: "Molo Bakeshop" }]);
    expect((await page(`select * from public.upload_link_client($1)`, ["0".repeat(64)])).rows).toEqual([]);
  });

  it("files a file as Other in the open month, by the link's maker, with the sender's name", async () => {
    const t = await link(OWNER, molo);
    const d = await register(t, null, null, "  Ate Joy  ");
    const open = (await page(`select open_month::text from public.upload_link_client($1)`, [t])).rows[0].open_month;
    expect(d).toMatchObject({ client_id: molo, uploaded_by: OWNER, source: "link", sender_name: "Ate Joy", doc_type: "other", document_month: open, status: "uploading" });
    expect(d.storage_path).toBe(`${molo}/${d.id}/Resibo_1.jpg`);
    await expect(page(`select public.upload_link_confirm($1, $2)`, [t, d.id])).rejects.toThrow(/not arrived/);
    await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [d.storage_path]);
    expect((await page(`select status from public.upload_link_confirm($1, $2)`, [t, d.id])).rows[0].status).toBe("received");
    expect((await db.query(`select last_used_at is not null as used from public.upload_links where client_id = $1`, [molo])).rows[0].used).toBe(true);
    // The kind and month the sender chose, when they chose them.
    expect(await register(t, "sales_invoice", "2026-10-01")).toMatchObject({ doc_type: "sales_invoice", document_month: "2026-10-01", sender_name: null });
  });

  it("refuses other files, kinds and months, and another client's documents", async () => {
    const t = await link(OWNER, molo);
    await expect(register(t, "payroll")).rejects.toThrow(/Unknown document type/);
    await expect(register(t, "filed_return")).rejects.toThrow(/Unknown document type/);
    await expect(register(t, null, null, null, "application/zip")).rejects.toThrow(/photos .* or PDF/);
    await expect(register(t, null, null, null, "image/jpeg", 21 * 1024 * 1024)).rejects.toThrow(/under 20 MB/);
    await expect(register(t, null, "2999-01-01")).rejects.toThrow(/this month or an earlier one/);
    const j = (await register(await link(OWNER, jaro))).id;
    await expect(page(`select public.upload_link_confirm($1, $2)`, [t, j])).rejects.toThrow(/Document not found/);
  });

  it("stops working when renewed, turned off, or the client is made inactive", async () => {
    const old = await link(OWNER, molo);
    const t = await link(OWNER, molo, true);
    expect(t).not.toBe(old);
    await expect(register(old)).rejects.toThrow(/no longer works/);
    await db.query(`update public.clients set status = 'inactive' where id = $1`, [molo]);
    await expect(register(t)).rejects.toThrow(/no longer works/);
    await expect(link(OWNER, molo)).rejects.toThrow(/is inactive/);
    await db.query(`update public.clients set status = 'active' where id = $1`, [molo]);
    await expect(as(PREPARER, `select public.upload_link_off($1)`, [molo])).rejects.toThrow(/Only the Owner or staff assigned/);
    await as(OWNER, `select public.upload_link_off($1)`, [molo]);
    await expect(register(t)).rejects.toThrow(/no longer works/);
  });

  it("caps a client at 100 files an hour", async () => {
    const t = await link(OWNER, jaro);
    const have = Number((await db.query(`select count(*) from public.documents where client_id = $1 and source = 'link'`, [jaro])).rows[0].count);
    for (let n = have; n < 100; n++) await register(t);
    await expect(register(t)).rejects.toThrow(/a lot of files in one hour/);
  });

  describe("set_document_type", () => {
    let doc: string;
    beforeAll(async () => {
      const t = await link(OWNER, molo);
      const d = await register(t);
      await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [d.storage_path]);
      await page(`select public.upload_link_confirm($1, $2)`, [t, d.id]);
      doc = d.id;
    });

    it("lets the client's staff correct the kind before approval", async () => {
      await expect(as(PREPARER, `select public.set_document_type($1, 'purchase_receipt')`, [doc])).rejects.toThrow(/Document not found/);
      await expect(as(CONTACT, `select public.set_document_type($1, 'purchase_receipt')`, [doc])).rejects.toThrow(/Only staff assigned/);
      await expect(as(OWNER, `select public.set_document_type($1, 'payroll')`, [doc])).rejects.toThrow(/kind of client document/);
      expect((await as(OWNER, `select doc_type from public.set_document_type($1, 'purchase_receipt')`, [doc])).rows[0].doc_type).toBe("purchase_receipt");
    });

    it("refuses once the reading is approved or the document is posted", async () => {
      await db.query(`insert into public.extractions (document_id, status, approved_at) values ($1, 'done', now())`, [doc]);
      await expect(as(OWNER, `select public.set_document_type($1, 'sales_invoice')`, [doc])).rejects.toThrow(/already approved/);
      await db.query(`delete from public.extractions where document_id = $1`, [doc]);
      await db.query(`update public.documents set status = 'posted' where id = $1`, [doc]);
      await expect(as(OWNER, `select public.set_document_type($1, 'sales_invoice')`, [doc])).rejects.toThrow(/cannot be changed/);
    });
  });
});
