/**
 * Phone alerts (migration 20270207000001_phone_alerts.sql): alerts queue only for someone
 * who turned them on for a device, each person manages only their own devices, a kind can
 * be off on the phone and on by email, and the queue is the server's alone.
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
const DB_NAME = "phone_alerts_test";

const OWNER = "00000000-0000-0000-0000-00000000fa01";
const MARIA = "00000000-0000-0000-0000-00000000fa02";
const BEN = "00000000-0000-0000-0000-00000000fa03";

const KEY = "B".repeat(87);
const AUTH = "a".repeat(22);
const apple = (id: string) => `https://web.push.apple.com/${id}`;

describe.skipIf(!url)("phone alerts", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let client: string;

  /** Runs `sql` as `user` (or as the service role when null), committed, as the API would. */
  async function as<T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    await db.query(`set local role ${user ? "authenticated" : "service_role"}`);
    try {
      const r = await db.query(sql, params);
      await db.query("commit");
      return r.rows as T[];
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const save = (user: string, endpoint: string) => as(user, "select public.save_push_subscription($1, $2, $3)", [endpoint, KEY, AUTH]);
  const notify = async (user: string, kind = "statement_issued") => {
    await db.query("select private.notify(array[$1]::uuid[], $2, 'Statement for Alpha Co: 1,000.00', 'Due soon', '/portal/billing', $3)", [user, kind, client]);
    return (await db.query("select id, phone_status, email_status from public.notifications order by id desc limit 1")).rows[0] as { id: string; phone_status: string; email_status: string };
  };
  const claim = () => as<{ id: string; kind: string; href: string; is_staff: boolean; devices: { id: string; endpoint: string }[] }>(null, "select * from public.claim_phone_alerts(50)");
  const statusOf = async (id: string) => (await db.query("select phone_status, phone_attempts, phone_error from public.notifications where id = $1", [id])).rows[0];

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
    await db.query("insert into auth.users (id) values ($1), ($2), ($3)", [OWNER, MARIA, BEN]);
    const brand = (await db.query("select id from public.brands where code = 'TC'")).rows[0].id;
    await db.query("insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, 'Owner', 'owner')", [OWNER, brand]);
    client = (await db.query("insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9701', 'Alpha Co', 'corporation') returning id", [brand])).rows[0].id;
    await db.query("insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Maria'), ($1, $3, 'Ben')", [client, MARIA, BEN]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("queues nothing for someone who has not turned alerts on", async () => {
    expect(await notify(MARIA)).toMatchObject({ phone_status: "skipped", email_status: "pending" });
    await save(MARIA, apple("maria"));
    // The one from before stays skipped: turning alerts on never sends old ones.
    expect(await claim()).toEqual([]);
  });

  it("hands each alert out once with the person's devices, to the server only", async () => {
    const n = await notify(MARIA);
    expect(n.phone_status).toBe("pending");
    await expect(as(MARIA, "select * from public.claim_phone_alerts(50)")).rejects.toThrow(/permission denied/);
    await expect(as(MARIA, "select public.finish_phone_alert(1, 'sent')")).rejects.toThrow(/permission denied/);
    const rows = await claim();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "statement_issued", href: "/portal/billing", is_staff: false });
    expect(rows[0].devices.map((d) => d.endpoint)).toEqual([apple("maria")]);
    expect(await claim()).toEqual([]);
    await as(null, "select public.finish_phone_alert($1, 'sent')", [n.id]);
    expect((await statusOf(n.id)).phone_status).toBe("sent");
  });

  it("tries three times, then stops", async () => {
    const n = await notify(MARIA);
    for (let i = 1; i <= 3; i++) {
      expect(await claim()).toHaveLength(1);
      await as(null, "select public.finish_phone_alert($1, 'failed', 'answered 503')", [n.id]);
      expect(await statusOf(n.id)).toMatchObject({ phone_status: i < 3 ? "pending" : "failed", phone_attempts: i, phone_error: "answered 503" });
    }
    expect(await claim()).toEqual([]);
  });

  it("never sends an alert more than a day late", async () => {
    const n = await notify(MARIA);
    await db.query("update public.notifications set created_at = now() - interval '25 hours' where id = $1", [n.id]);
    expect(await claim()).toEqual([]);
    expect((await statusOf(n.id)).phone_status).toBe("skipped");
  });

  it("forgets a device the push service says is gone", async () => {
    await save(MARIA, apple("old"));
    const n = await notify(MARIA);
    const [row] = await claim();
    const old = row.devices.find((d) => d.endpoint === apple("old"))!;
    await as(null, "select public.finish_phone_alert($1, 'sent', null, $2::uuid[])", [n.id, [old.id]]);
    expect(await as(MARIA, "select endpoint from public.push_subscriptions")).toEqual([{ endpoint: apple("maria") }]);
  });

  it("turns a kind off for the phone alone, and email alone", async () => {
    await as(MARIA, "select public.set_notification_phone('statement_issued', false)");
    expect(await notify(MARIA)).toMatchObject({ phone_status: "skipped", email_status: "pending" });
    expect(await notify(MARIA, "payment_verified")).toMatchObject({ phone_status: "pending" });
    await as(MARIA, "select public.set_notification_email('statement_issued', false)");
    expect(await as(MARIA, "select kind, email, phone from public.notification_preferences")).toEqual([{ kind: "statement_issued", email: false, phone: false }]);
    await as(MARIA, "select public.set_notification_phone('statement_issued', true)");
    expect(await notify(MARIA)).toMatchObject({ phone_status: "pending", email_status: "skipped" });
    // Both on again: no row left, so the default applies.
    await as(MARIA, "select public.set_notification_email('statement_issued', true)");
    expect(await as(MARIA, "select kind from public.notification_preferences")).toEqual([]);
  });

  it("stops what is waiting when the person turns the kind off", async () => {
    const n = await notify(MARIA);
    await as(MARIA, "select public.set_notification_phone('statement_issued', false)");
    expect((await statusOf(n.id)).phone_status).toBe("skipped");
    await as(MARIA, "select public.set_notification_phone('statement_issued', true)");
  });

  it("each person sees and removes only their own devices", async () => {
    await save(BEN, apple("ben"));
    expect(await as(BEN, "select endpoint from public.push_subscriptions")).toEqual([{ endpoint: apple("ben") }]);
    expect(await as(OWNER, "select endpoint from public.push_subscriptions")).toEqual([]);
    await as(BEN, "select public.remove_push_subscription($1)", [apple("maria")]);
    expect(await as(MARIA, "select endpoint from public.push_subscriptions")).toEqual([{ endpoint: apple("maria") }]);
    await expect(as(BEN, "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)", [MARIA, apple("x"), KEY, AUTH])).rejects.toThrow(/permission denied|row-level security/);
  });

  it("a shared phone alerts only whoever turned alerts on there last", async () => {
    await save(BEN, apple("maria"));
    expect(await as(MARIA, "select endpoint from public.push_subscriptions")).toEqual([]);
    expect(await notify(MARIA)).toMatchObject({ phone_status: "skipped" });
    await save(MARIA, apple("maria"));
  });

  it("takes only a browser maker's push address and keeps ten devices a person", async () => {
    for (const bad of ["https://evil.example/x", "http://web.push.apple.com/x", "https://fcm.googleapis.com.evil.example/x"]) {
      await expect(save(MARIA, bad)).rejects.toThrow(/check constraint/);
    }
    for (let i = 0; i < 12; i++) await save(MARIA, apple(`d${i}`));
    const mine = (await as<{ endpoint: string }>(MARIA, "select endpoint from public.push_subscriptions")).map((r) => r.endpoint);
    expect(mine).toHaveLength(10);
    expect(mine).toContain(apple("d11"));
    expect(mine).not.toContain(apple("maria"));
  });
});
