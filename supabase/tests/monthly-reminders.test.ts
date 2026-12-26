/**
 * The monthly document reminders (migration 20270207000003_monthly_reminders.sql, Owner,
 * 26 December 2026): the maker's on the 20th of the month itself, the approver's three days
 * before the cutoff when documents are still missing, each in the bell, by email and on the phone.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "monthly_reminders_test";

const ANA = "00000000-0000-0000-0000-00000000fc02";
const BEN = "00000000-0000-0000-0000-00000000fc03";
const NAMES: Record<string, string> = { [ANA]: "ana", [BEN]: "ben" };

describe.skipIf(!url)("monthly document reminders", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;
  let cycle: string;

  const due = async (today: string) =>
    (await db.query("select kind from public.cycle_notices_due($1) where client_id = $2 order by kind", [today, client])).rows.map((r) => r.kind as string);
  const doc = (sent: string, status = "received") =>
    db.query(
      `insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes, storage_path, status, created_at, withdrawn_at, withdrawn_reason)
       values ($1, $2, 'portal', 'sales_invoice', '2026-12-01', '2026-12-01', 'x.jpg', 'image/jpeg', 1, gen_random_uuid()::text, $3, $4, case when $3 = 'withdrawn' then now() end, case when $3 = 'withdrawn' then 'deleted' end)`,
      [client, BEN, status, sent],
    );
  const people = async (ana: [string, boolean], ben: [string, boolean] | null) => {
    await db.query("delete from public.client_users where client_id = $1", [client]);
    await db.query("insert into public.client_users (client_id, user_id, full_name, access, also_maker) values ($1, $2, 'Ana', $3, $4)", [client, ANA, ...ana]);
    if (ben) await db.query("insert into public.client_users (client_id, user_id, full_name, access, also_maker) values ($1, $2, 'Ben', $3, $4)", [client, BEN, ...ben]);
  };
  const send = async (kind: string) => (await db.query("select public.send_cycle_notice($1, $2, 'T', 'B') r", [cycle, kind])).rows[0].r as boolean;
  const told = async () => (await db.query("select user_id, kind, email_status, href from public.notifications order by id")).rows.map((r) => ({ ...r, user_id: NAMES[r.user_id] }));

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
    await db.query("insert into auth.users (id) values ($1), ($2)", [ANA, BEN]);
    client = (await db.query(
      "insert into public.clients (brand_id, code, name, taxpayer_type, status) values ((select id from public.brands where code = 'TC'), 'TC-9811', 'Alpha Co', 'corporation', 'active') returning id",
    )).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  beforeEach(async () => {
    await db.query("delete from public.notifications");
    await db.query("delete from public.documents where client_id = $1", [client]);
    await db.query("delete from public.document_cycles where client_id = $1", [client]);
    await db.query("update public.clients set quarterly_from = null where id = $1", [client]);
    cycle = (await db.query("insert into public.document_cycles (client_id, period, cutoff_date) values ($1, '2026-12-01', '2027-01-05') returning id", [client])).rows[0].id;
    await people(["full", false], ["uploader", true]);
  });
  const requested = () => db.query("update public.document_cycles set requested_at = '2026-12-20 07:00+08' where id = $1", [cycle]);

  it("asks the maker on the 20th of the month itself, once", async () => {
    expect(await due("2026-12-19")).toEqual([]);
    expect(await due("2026-12-20")).toEqual(["request"]);
    expect(await send("request")).toBe(true);
    expect(await told()).toEqual([{ user_id: "ben", kind: "documents_requested", email_status: "pending", href: "/portal/upload" }]);
    // Sent again by mistake: nobody is told twice.
    expect(await send("request")).toBe(false);
    expect(await told()).toHaveLength(1);
    expect(await due("2026-12-21")).toEqual([]);
  });

  it("asks the approver three days before the cutoff when nothing came in, once", async () => {
    await requested();
    expect(await due("2027-01-01")).toEqual([]);
    expect(await due("2027-01-02")).toEqual(["approver_missing"]);
    expect(await send("approver_reminder")).toBe(true);
    expect(await told()).toEqual([{ user_id: "ana", kind: "documents_missing", email_status: "pending", href: "/portal/upload" }]);
    expect(await send("approver_reminder")).toBe(false);
    expect(await due("2027-01-03")).toEqual([]);
    // The maker's email the day before the cutoff stays.
    expect(await due("2027-01-04")).toEqual(["reminder"]);
  });

  it("asks for the rest when only the first weeks came in", async () => {
    await requested();
    await doc("2026-12-21 09:00+08");
    expect(await due("2027-01-02")).toEqual(["approver_rest"]);
    // Something sent once the month ended (Manila time) means the rest is on its way.
    await doc("2027-01-01 00:30+08");
    expect(await due("2027-01-02")).toEqual([]);
  });

  it("leaves the approver alone once the client confirmed the month or had nothing to send", async () => {
    await requested();
    await doc("2026-12-21 09:00+08");
    await db.query("update public.document_cycles set client_confirmed_at = now() where id = $1", [cycle]);
    expect(await due("2027-01-02")).toEqual([]);
    await db.query("delete from public.documents where client_id = $1", [client]);
    await db.query("update public.document_cycles set client_confirmed_at = null, nothing_to_submit_at = now() where id = $1", [cycle]);
    expect(await due("2027-01-02")).toEqual([]);
  });

  it("does not count a file that was withdrawn or never finished uploading", async () => {
    await requested();
    await doc("2027-01-01 09:00+08", "withdrawn");
    await doc("2027-01-01 09:00+08", "uploading");
    expect(await due("2027-01-02")).toEqual(["approver_missing"]);
  });

  it("on the quarterly close, asks the approver only when nothing came in: the rest is due with the quarter", async () => {
    await requested();
    await db.query("update public.clients set quarterly_from = '2026-10-01' where id = $1", [client]);
    expect(await due("2027-01-02")).toEqual(["approver_missing"]);
    await doc("2026-12-21 09:00+08");
    expect(await due("2027-01-02")).toEqual([]);
  });

  it("never asks the approver on the same day as the request, and follows the client's own cutoff", async () => {
    await db.query("update public.document_cycles set requested_at = '2027-01-02 07:00+08' where id = $1", [cycle]);
    expect(await due("2027-01-02")).toEqual([]);
    await db.query("update public.document_cycles set requested_at = '2026-12-20 07:00+08', cutoff_date = '2027-01-10' where id = $1", [cycle]);
    expect(await due("2027-01-06")).toEqual([]);
    expect(await due("2027-01-07")).toEqual(["approver_missing"]);
  });

  it("one person who is both gets each once", async () => {
    await people(["full", true], null);
    await send("request");
    await send("approver_reminder");
    expect((await told()).map((n) => [n.user_id, n.kind])).toEqual([["ana", "documents_requested"], ["ana", "documents_missing"]]);
  });

  it("is for the server only, and knows no other notice", async () => {
    await expect(send("reminder")).rejects.toThrow(/Unknown notice/);
    await db.query("begin");
    await db.query("set local role authenticated");
    await expect(send("request")).rejects.toThrow(/permission denied/);
    await db.query("rollback");
  });
});
