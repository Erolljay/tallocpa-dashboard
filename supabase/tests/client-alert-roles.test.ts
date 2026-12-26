/**
 * Maker and approver on the client's side (migration 20270207000002_client_alert_roles.sql):
 * return, billing and payment alerts go to who approves, document requests to who sends
 * the documents, and one person may be both. Nobody's alerts change until a role is set.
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
const DB_NAME = "client_alert_roles_test";

const OWNER = "00000000-0000-0000-0000-00000000fb01";
const ANA = "00000000-0000-0000-0000-00000000fb02";
const BEN = "00000000-0000-0000-0000-00000000fb03";
const VIC = "00000000-0000-0000-0000-00000000fb04";
const NAMES: Record<string, string> = { [OWNER]: "owner", [ANA]: "ana", [BEN]: "ben", [VIC]: "vic" };

const APPROVER_KINDS = ["return_for_client_approval", "return_query_answered", "return_filed", "statement_issued", "payment_verified", "payment_rejected", "remittance_remitted", "documents_missing"];
const MAKER_KINDS = ["request_from_firm", "documents_requested"];

describe.skipIf(!url)("maker and approver alerts", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let brand: string;
  let client: string;
  let other: string;

  /** Who of the client's contacts and the Owner an alert of this kind reaches. */
  async function reaches(kind: string): Promise<string[]> {
    await db.query("delete from public.notifications");
    await db.query("select private.notify($1::uuid || private.client_portal_ids($3), $2, 'T', 'B', '/portal', $3)", [OWNER, kind, client]);
    return (await db.query("select user_id from public.notifications")).rows.map((r) => NAMES[r.user_id]).sort();
  }
  /** Links people to the client: name → [access, also_maker]. */
  async function people(links: [string, string, boolean][]) {
    await db.query("delete from public.client_users where client_id = $1", [client]);
    for (const [user, access, alsoMaker] of links) {
      await db.query("insert into public.client_users (client_id, user_id, full_name, access, also_maker) values ($1, $2, 'X', $3, $4)", [client, user, access, alsoMaker]);
    }
  }

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    await db.query(read("tests/supabase-stub.sql"));
    const files = readdirSync(path.join(root, "migrations")).sort();
    const cut = files.findIndex((f) => f.startsWith("20270207000002"));
    for (const f of files.slice(0, cut)) await db.query(read(`migrations/${f}`));
    // A client and contact from before the change.
    await db.query(read("seed.sql"));
    await db.query("insert into auth.users (id) values ($1), ($2), ($3), ($4)", [OWNER, ANA, BEN, VIC]);
    brand = (await db.query("select id from public.brands where code = 'TC'")).rows[0].id;
    await db.query("insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $2, 'Owner', 'owner')", [OWNER, brand]);
    client = (await db.query("insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9801', 'Alpha Co', 'corporation') returning id", [brand])).rows[0].id;
    await db.query("insert into public.client_users (client_id, user_id, full_name) values ($1, $2, 'Ana'), ($1, $3, 'Ben')", [client, ANA, BEN]);
    for (const f of files.slice(cut)) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    other = (await db.query("insert into public.clients (brand_id, code, name, taxpayer_type) values ($1, 'TC-9802', 'Beta Co', 'corporation') returning id", [brand])).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  beforeEach(async () => {
    await db.query("delete from public.notifications");
  });

  it("changes nothing for the contacts and checklists of today", async () => {
    for (const kind of [...APPROVER_KINDS, ...MAKER_KINDS, "meeting_cancelled"]) expect([kind, await reaches(kind)]).toEqual([kind, ["ana", "ben", "owner"]]);
    const flags = await db.query("select id, onboarding_alert_steps from public.clients where id = any ($1)", [[client, other]]);
    expect(Object.fromEntries(flags.rows.map((r) => [r.id, r.onboarding_alert_steps]))).toEqual({ [client]: false, [other]: true });
  });

  it("sends returns, billing and payments to the approver, document requests to the maker", async () => {
    await people([[ANA, "full", false], [BEN, "uploader", true], [VIC, "viewer", true]]);
    for (const kind of APPROVER_KINDS) expect([kind, await reaches(kind)]).toEqual([kind, ["ana", "owner"]]);
    for (const kind of MAKER_KINDS) expect([kind, await reaches(kind)]).toEqual([kind, ["ben", "owner"]]);
    expect(await reaches("meeting_cancelled")).toEqual(["ana", "ben", "owner"]);
  });

  it("one person can be both, next to another approver", async () => {
    await people([[ANA, "full", true], [BEN, "full", false]]);
    expect(await reaches("statement_issued")).toEqual(["ana", "ben", "owner"]);
    expect(await reaches("request_from_firm")).toEqual(["ana", "owner"]);
  });

  it("with no maker, document requests go to the approvers", async () => {
    await people([[ANA, "full", false], [BEN, "full", false], [VIC, "viewer", true]]);
    expect(await reaches("request_from_firm")).toEqual(["ana", "ben", "owner"]);
  });

  it("an approver's alert never falls to someone who only uploads", async () => {
    await people([[BEN, "uploader", true]]);
    expect(await reaches("return_for_client_approval")).toEqual(["owner"]);
  });
});
