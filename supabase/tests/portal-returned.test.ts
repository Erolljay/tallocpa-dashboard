/**
 * Replace or delete a returned document from the portal (migration
 * 20270124000002_portal_withdraw_returned.sql): only a returned document, only by a
 * contact of its client who may act. Withdrawn is a soft delete: the row and file stay,
 * staff are told, and the document leaves the Inbox and the portal's counts.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "portal_returned_test";

const OWNER = "00000000-0000-0000-0000-000000000e01";
const STAFF = "00000000-0000-0000-0000-000000000e02";
/** Full access on Alpha. */
const MARIA = "00000000-0000-0000-0000-000000000e03";
/** Uploader on Alpha. */
const BEN = "00000000-0000-0000-0000-000000000e04";
/** View only on Alpha. */
const VIC = "00000000-0000-0000-0000-000000000e05";
/** Full access on Beta only. */
const OTTO = "00000000-0000-0000-0000-000000000e06";

const MONTH = "2026-11-01";

describe.skipIf(!url)("portal: replace or delete a returned document", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let alpha: string;
  let beta: string;
  let n = 0;

  /** Runs `fn` signed in as `user` in a transaction that is rolled back. */
  async function as<T>(user: string, fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as T[];
  async function fails(sql: string, params: unknown[], pattern: RegExp) {
    await db.query("savepoint s");
    await expect(db.query(sql, params)).rejects.toThrow(pattern);
    await db.query("rollback to savepoint s");
  }

  /** A document of `client` in `status`, as staff would leave it (committed). */
  async function doc(client: string, status: string, extra: { late?: boolean; bundle?: string } = {}): Promise<string> {
    n += 1;
    const id = randomUUID();
    await db.query(
      `insert into public.documents (id, client_id, uploaded_by, source, doc_type, period, document_month, late, file_name, mime_type, size_bytes, storage_path, status, return_reason, bundle_id, bundle_page, bundle_index)
       values ($1, $2, $3, 'portal', 'purchase_receipt', $4, $4, $5, $6, 'image/jpeg', 100, $7, $8, $9, $10, $11, $11)`,
      // An invoice of a split PDF has no file of its own: it shows the bundle's, at its page.
      [id, client, MARIA, MONTH, extra.late ?? false, `receipt-${n}.jpg`, extra.bundle ? null : `${client}/${id}/receipt-${n}.jpg`, status, status === "returned" ? "Blurry, please retake" : null, extra.bundle ?? null, extra.bundle ? n : null],
    );
    return id;
  }
  const withdraw = (id: string) => q(`select public.withdraw_returned_document($1)`, [id]);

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
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4), ($5), ($6)`, [OWNER, STAFF, MARIA, BEN, VIC, OTTO]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(`insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $3, 'Owner', 'owner'), ($2, $3, 'Staff', 'staff')`, [OWNER, STAFF, brand]);
    alpha = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9701', 'Alpha Co', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    beta = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9702', 'Beta Co', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer')`, [alpha, STAFF]);
    await db.query(
      `insert into public.client_users (client_id, user_id, full_name, access) values
         ($1, $3, 'Maria', 'full'), ($1, $4, 'Ben', 'uploader'), ($1, $5, 'Vic', 'viewer'), ($2, $6, 'Otto', 'full')`,
      [alpha, beta, MARIA, BEN, VIC, OTTO],
    );
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("a contact who may act deletes a returned document: withdrawn, kept, and staff are told", async () => {
    const id = await doc(alpha, "returned");
    await as(BEN, async () => {
      await withdraw(id);
      // The contact still reads the row (a record, not a delete).
      const [d] = await q<{ status: string; withdrawn_by: string; withdrawn_reason: string; withdrawn_at: Date | null; storage_path: string }>(
        `select status, withdrawn_by, withdrawn_reason, withdrawn_at, storage_path from public.documents where id = $1`,
        [id],
      );
      expect(d).toMatchObject({ status: "withdrawn", withdrawn_by: BEN, withdrawn_reason: "deleted" });
      expect(d.withdrawn_at).not.toBeNull();
      expect(d.storage_path).toBe(`${alpha}/${id}/receipt-${n}.jpg`);
      // Gone from what the portal lists as returned.
      expect(await q(`select id from public.documents where client_id = $1 and status = 'returned'`, [alpha])).toHaveLength(0);
    });
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [MARIA]);
      await db.query(`select public.withdraw_returned_document($1)`, [id]);
      await db.query("select set_config('request.jwt.claim.sub', '', true)");
      const told = await q<{ user_id: string; kind: string; title: string; href: string; client_id: string; actor: string }>(
        `select user_id, kind, title, href, client_id, actor from public.notifications where kind = 'document_withdrawn'`,
      );
      expect(told).toEqual([
        { user_id: STAFF, kind: "document_withdrawn", title: `Alpha Co: deleted the returned file receipt-${n}.jpg`, href: `/app/documents/${id}`, client_id: alpha, actor: MARIA },
      ]);
    } finally {
      await db.query("rollback");
    }
  });

  it("only a returned document can be withdrawn: not one received, under review or posted", async () => {
    const received = await doc(alpha, "received");
    const review = await doc(alpha, "under_review");
    const posted = await doc(alpha, "posted");
    await as(MARIA, async () => {
      for (const id of [received, review, posted]) {
        await fails(`select public.withdraw_returned_document($1)`, [id], /Only a document we returned to you/);
        await fails(`select public.register_replacement($1, 'new.jpg', 'image/jpeg', 100)`, [id], /Only a document we returned to you/);
      }
    });
  });

  it("a view-only contact, another client's contact and staff are refused", async () => {
    const id = await doc(alpha, "returned");
    await as(VIC, async () => {
      await fails(`select public.withdraw_returned_document($1)`, [id], /view only/);
      await fails(`select public.register_replacement($1, 'new.jpg', 'image/jpeg', 100)`, [id], /view only/);
    });
    await as(OTTO, async () => {
      await fails(`select public.withdraw_returned_document($1)`, [id], /Document not found/);
      await fails(`select public.register_replacement($1, 'new.jpg', 'image/jpeg', 100)`, [id], /Document not found/);
    });
    await as(STAFF, async () => {
      await fails(`select public.withdraw_returned_document($1)`, [id], /Document not found/);
    });
    expect((await q<{ status: string }>(`select status from public.documents where id = $1`, [id]))[0].status).toBe("returned");
  });

  it("the private helpers are not callable from the app", async () => {
    const id = await doc(alpha, "returned");
    await as(MARIA, async () => {
      await fails(`select private.withdraw_document($1, 'deleted')`, [id], /permission denied/);
      await fails(`select private.returned_for_contact($1)`, [id], /permission denied/);
    });
  });

  it("replace: the new file takes the returned one's place, links to it, and withdraws it once it arrives", async () => {
    const old = await doc(alpha, "returned", { late: true });
    await as(MARIA, async () => {
      const [{ d }] = await q<{ d: { id: string; client_id: string; doc_type: string; period: string; document_month: string; late: boolean; status: string; replaces_document_id: string; storage_path: string; source: string } }>(
        `select to_jsonb(public.register_replacement($1, 'retake.jpg', 'image/jpeg', 2048)) as d`,
        [old],
      );
      expect(d).toMatchObject({ client_id: alpha, doc_type: "purchase_receipt", period: MONTH, document_month: MONTH, late: true, status: "uploading", replaces_document_id: old, source: "portal" });
      // Not yet arrived: the returned one stays returned.
      await fails(`select public.confirm_document($1)`, [d.id], /has not arrived/);
      expect((await q<{ status: string }>(`select status from public.documents where id = $1`, [old]))[0].status).toBe("returned");
      // The usual upload: the contact puts the file in storage (its policy allows it), then confirms.
      await q(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [d.storage_path]);
      await q(`select public.confirm_document($1)`, [d.id]);
      const rows = await q<{ id: string; status: string; withdrawn_reason: string | null; withdrawn_by: string | null }>(
        `select id, status, withdrawn_reason, withdrawn_by from public.documents where id in ($1, $2)`,
        [old, d.id],
      );
      expect(rows.find((r) => r.id === d.id)).toMatchObject({ status: "received", withdrawn_reason: null });
      expect(rows.find((r) => r.id === old)).toMatchObject({ status: "withdrawn", withdrawn_reason: "replaced", withdrawn_by: MARIA });
      // A second replacement of the same document is refused: it is no longer returned.
      await fails(`select public.register_replacement($1, 'again.jpg', 'image/jpeg', 100)`, [old], /Only a document we returned to you/);
    });
  });

  it("replace tells the staff, linking to the new file", async () => {
    const old = await doc(alpha, "returned");
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [BEN]);
      const d = (await db.query(`select * from public.register_replacement($1, 'retake.pdf', 'application/pdf', 4096)`, [old])).rows[0];
      await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [d.storage_path]);
      await db.query(`select public.confirm_document($1)`, [d.id]);
      const told = await q<{ user_id: string; title: string; href: string }>(`select user_id, title, href from public.notifications where kind = 'document_withdrawn'`);
      expect(told).toEqual([{ user_id: STAFF, title: `Alpha Co: replaced the returned file receipt-${n}.jpg`, href: `/app/documents/${d.id}` }]);
    } finally {
      await db.query("rollback");
    }
  });

  it("an invoice of a split PDF is withdrawn on its own; the rest of the bundle is untouched", async () => {
    const bundle = await doc(alpha, "split");
    const one = await doc(alpha, "returned", { bundle });
    const two = await doc(alpha, "under_review", { bundle });
    await as(MARIA, async () => {
      await withdraw(one);
      const rows = await q<{ id: string; status: string }>(`select id, status from public.documents where id in ($1, $2, $3)`, [bundle, one, two]);
      expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({ [bundle]: "split", [one]: "withdrawn", [two]: "under_review" });
    });
  });

  it("withdrawn documents count for nothing: Inbox waiting, fee volume, confirming the month", async () => {
    const client = (await db.query(
      `insert into public.clients (brand_id, code, name, taxpayer_type, status) select brand_id, 'TC-9703', 'Gamma Co', 'corporation', 'active' from public.clients where id = $1 returning id`,
      [alpha],
    )).rows[0].id as string;
    await db.query(`insert into public.client_users (client_id, user_id, full_name, access) values ($1, $2, 'Maria', 'full')`, [client, MARIA]);
    const waiting = await doc(client, "received");
    const returned = await doc(client, "returned");
    const inbox = async () => (await q<{ n: number }>(`select private.books_inbox_waiting($1, $2) as n`, [client, MONTH]))[0].n;
    const volume = async () => (await q<{ documents: number }>(`select documents from public.client_document_volume($1, $1) where client_id = $2`, [MONTH, client]))[0]?.documents ?? 0;
    expect(await inbox()).toBe(1);
    expect(await volume()).toBe(2);

    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [MARIA]);
      await db.query(`select public.withdraw_returned_document($1)`, [returned]);
      await db.query("select set_config('request.jwt.claim.sub', '', true)");
      expect(await inbox()).toBe(1);
      expect(await volume()).toBe(1);
      // With only withdrawn documents, nothing has been sent for the month.
      await db.query(`update public.documents set status = 'returned', return_reason = 'Wrong client' where id = $1`, [waiting]);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [MARIA]);
      await db.query(`select public.withdraw_returned_document($1)`, [waiting]);
      await db.query("select set_config('request.jwt.claim.sub', '', true)");
      expect(await inbox()).toBe(0);
      expect(await volume()).toBe(0);
      await db.query(`insert into public.document_cycles (client_id, period, cutoff_date) values ($1, $2, '2099-01-05')`, [client, MONTH]);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [MARIA]);
      await fails(`select public.confirm_month_complete($1, $2)`, [client, MONTH], /Nothing has been sent for this month/);
    } finally {
      await db.query("rollback");
    }
  });

  it("a withdrawn document must say when and why", async () => {
    const id = await doc(alpha, "returned");
    await db.query("begin");
    try {
      await fails(`update public.documents set status = 'withdrawn' where id = $1`, [id], /documents_withdrawn_check/);
    } finally {
      await db.query("rollback");
    }
  });
});
