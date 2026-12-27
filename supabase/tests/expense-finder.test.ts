/**
 * Expense finder and foreign digital services (migration 20270212000001_expense_finder.sql):
 * off until staff switch it on for a client; a portal contact sends only what they chose,
 * once; a foreign service's pesos become the figures to approve, and stay behind the document.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FOREIGN_CASES } from "../../src/lib/foreign-services/cases";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "expense_finder_test";

const OWNER = "00000000-0000-0000-0000-000000000f01";
const CONTACT = "00000000-0000-0000-0000-000000000f02";
const OTHER = "00000000-0000-0000-0000-000000000f03";
const PREPARER = "00000000-0000-0000-0000-000000000f04";
const VIEWER = "00000000-0000-0000-0000-000000000f05";
const hash = (n: number) => n.toString(16).padStart(64, "0");

describe.skipIf(!url)("Expense finder", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;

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
  const send = (user: string, key: number, file: number, mime = "application/pdf", size = 1200) =>
    as(user, `select * from public.register_email_document($1, date_trunc('month', now() at time zone 'Asia/Manila')::date, '2026-12-05 Globe 8841207.pdf', $2, $3, $4, $5)`, [client, mime, size, hash(key), hash(file)]).then((r) => r.rows[0]);
  const receive = (id: string) => db.query(`update public.documents set status = 'received' where id = $1`, [id]);
  const save = (user: string, doc: string, p: { net: string; vat: string; vatBy: string; claimVat: boolean; pesoPaid: string | null }) =>
    as(user, `select * from public.save_foreign_service($1, 'usd', $2, $3, $4, $5, $6, '2026-12-05')`, [doc, p.net, p.vat, p.vatBy, p.claimVat, p.pesoPaid]);
  const fields = async (doc: string) => (await db.query(`select fields from public.extractions where document_id = $1`, [doc])).rows[0].fields as Record<string, string | null>;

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4), ($5)`, [OWNER, CONTACT, OTHER, PREPARER, VIEWER]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Pia Preparer', 'staff')`, [OWNER, PREPARER, brand]);
    client = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9961', 'Molo Bakeshop', 'individual') returning id`, [brand])).rows[0].id;
    const other = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9962', 'Arevalo Hardware', 'individual') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.client_users (user_id, client_id, full_name, access) values ($1, $2, 'Maria Molo', 'full'), ($3, $4, 'Ben Arevalo', 'full'), ($5, $2, 'Vic Viewer', 'viewer')`, [CONTACT, client, OTHER, other, VIEWER]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("is off until staff switch it on, and only the client's own contacts who may upload can send", async () => {
    await expect(send(CONTACT, 1, 1)).rejects.toThrow(/not on for this client/);
    await as(CONTACT, `update public.clients set email_finder_enabled = true where id = $1`, [client]).catch(() => {});
    expect((await db.query(`select email_finder_enabled as on from public.clients where id = $1`, [client])).rows[0].on).toBe(false);
    await as(OWNER, `update public.clients set email_finder_enabled = true where id = $1`, [client]);
    for (const user of [OTHER, VIEWER, OWNER]) await expect(send(user, 1, 1)).rejects.toThrow(/cannot send documents/);
  });

  it("files a sent invoice as a purchase receipt from email, by the contact who sent it", async () => {
    const d = await send(CONTACT, 1, 1);
    expect(d).toMatchObject({ client_id: client, doc_type: "purchase_receipt", source: "email", status: "uploading", uploaded_by: CONTACT, email_key: hash(1) });
    // An upload that broke off can be sent again; one that arrived cannot, nor the same file from another email.
    const again = await send(CONTACT, 1, 1);
    await receive(again.id);
    await expect(send(CONTACT, 1, 2)).rejects.toThrow(/already sent/);
    await expect(send(CONTACT, 2, 1)).rejects.toThrow(/already sent/);
    // Returned to the client: they may send it again.
    await db.query(`update public.documents set status = 'returned' where id = $1`, [again.id]);
    expect((await send(CONTACT, 1, 1)).id).toBeTruthy();
  });

  it("takes photos and PDFs under 20 MB only", async () => {
    await expect(send(CONTACT, 9, 9, "text/csv")).rejects.toThrow(/Only photos and PDF/);
    await expect(send(CONTACT, 9, 9, "application/pdf", 20971521)).rejects.toThrow(/under 20 MB/);
  });

  describe("foreign digital services", () => {
    let doc: string;
    beforeAll(async () => {
      doc = (await send(CONTACT, 20, 20)).id;
      await receive(doc);
      await db.query(`insert into public.extractions (document_id, status, fields) values ($1, 'done', '{"party_name":"Canva Pty Ltd","total":"100.00","vatable":"100.00"}') on conflict (document_id) do update set fields = excluded.fields, status = 'done'`, [doc]);
    });

    it.each(FOREIGN_CASES)("puts the pesos in the figures to approve: $name", async ({ input, net, vat, total, slp }) => {
      await save(OWNER, doc, input);
      const f = await fields(doc);
      expect(f).toMatchObject({ party_name: "Canva Pty Ltd", total, slp_category: slp });
      expect(slp === "services" ? [f.vatable, f.vatable_services, f.vat, f.vat_exempt] : [f.vatable, f.vatable_services, f.vat, f.vat_exempt]).toEqual(slp === "services" ? [net, net, vat, null] : [null, null, null, total]);
    });

    it("keeps the pesos when the document is read again", async () => {
      await save(OWNER, doc, FOREIGN_CASES[0].input);
      await db.query(`update public.extractions set fields = '{"party_name":"Canva","total":"100.00"}' where document_id = $1`, [doc]);
      expect(await fields(doc)).toMatchObject({ party_name: "Canva", total: "6524.00" });
    });

    it("refuses pesos as the currency, a VAT that no one charged, and a claim with no VAT", async () => {
      await expect(as(OWNER, `select public.save_foreign_service($1, 'PHP', 1, 0, 'client', false, null, null)`, [doc])).rejects.toThrow(/check constraint/);
      await expect(save(OWNER, doc, { net: "1.00", vat: "0.12", vatBy: "client", claimVat: false, pesoPaid: null })).rejects.toThrow(/check constraint/);
      await expect(save(OWNER, doc, { net: "1.00", vat: "0.00", vatBy: "none", claimVat: true, pesoPaid: null })).rejects.toThrow(/check constraint/);
    });

    it("is for the Owner and assigned staff, never the client, and not after approval", async () => {
      await expect(save(CONTACT, doc, FOREIGN_CASES[0].input)).rejects.toThrow(/not found/);
      await expect(save(PREPARER, doc, FOREIGN_CASES[0].input)).rejects.toThrow(/not found|assigned/);
      expect((await as(CONTACT, `select * from public.foreign_services`)).rows).toEqual([]);
      await expect(as(OWNER, `update public.foreign_services set net = 1 where document_id = $1`, [doc])).rejects.toThrow(/permission denied/);
      await db.query(`update public.extractions set approved_at = now(), approved_fields = fields where document_id = $1`, [doc]);
      await expect(save(OWNER, doc, FOREIGN_CASES[1].input)).rejects.toThrow(/waiting for approval/);
    });

    it("has no policy for AI employees", async () => {
      const { rows } = await db.query(`select policyname from pg_policies where tablename = 'foreign_services'`);
      expect(rows.map((r) => r.policyname)).toEqual(["foreign_services_read"]);
    });
  });
});
