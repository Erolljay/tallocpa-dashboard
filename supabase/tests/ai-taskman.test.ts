/**
 * Taskman, the Owner's task assistant (migration 20270113000001, src/lib/tasks/ai-tools.ts;
 * AGENTS.md "AI employees": the one written exception to drafts only), end to end through
 * the connector handler:
 *
 *   - its five tools are listed once granted; it finds staff and lists tasks;
 *   - it creates a task for staff who work on the client, and for the Owner; the person is
 *     notified as from "Taskman (for the Owner)"; the task says it was created by Taskman;
 *   - it refuses a person who does not work on the client, a client it cannot read, a
 *     month without a client; a switched-off Taskman, other AI employees and people are
 *     refused by its functions;
 *   - it changes or closes only tasks it created or the Owner's, never a billable job;
 *   - the writing tools run for Taskman only, even if granted to another AI employee;
 *   - it still writes no table directly and signs nothing off.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashKey, newKey } from "../../src/lib/ai/credentials";
import { asAi, handleMcp } from "../../src/lib/mcp/handler";
import type { Connector } from "../../src/lib/mcp/types";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "ai_taskman_test";

const OWNER = "00000000-0000-0000-0000-00000000f601";
const JOY = "00000000-0000-0000-0000-00000000f602";
const BEN = "00000000-0000-0000-0000-00000000f603";
const CLIENT_USER = "00000000-0000-0000-0000-00000000f604";
const TASKMAN = "00000000-0000-0000-0000-00000000f6a1";
const CHIEF = "00000000-0000-0000-0000-00000000f6a2";
const NOW = new Date("2026-03-10T02:00:00Z");
const TOOLS = ["add_task", "find_staff", "list_tasks", "set_task_status", "update_task"];

describe.skipIf(!url)("AI Taskman: tasks the Owner approved, and nothing else", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let conn: Connector;
  let molo: string;
  let jaro: string;
  const key = newKey();
  const chiefKey = newKey();
  let id = 0;

  type Reply = { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] }; error?: { message: string } };
  const call = async (name: string, args: Record<string, unknown> = {}, as = { aiKey: "taskman", bearer: key }) =>
    (await handleMcp(conn, { aiKey: as.aiKey, authorization: `Bearer ${as.bearer}`, body: { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }, now: NOW })).json as Reply;
  const ok = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await call(name, args);
    expect(r.result?.isError, JSON.stringify(r)).toBeUndefined();
    return r.result!.structuredContent as Record<string, unknown>;
  };
  const refused = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args);
    expect(r.result?.isError, JSON.stringify(r)).toBe(true);
    return r.result!.content[0].text;
  };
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
    conn = { connect: async () => ({ query: (sql: string, params?: unknown[]) => db.query(sql, params), release: () => undefined }) } as unknown as Connector;

    await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4), ($5), ($6)`, [OWNER, JOY, BEN, CLIENT_USER, TASKMAN, CHIEF]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Eroll Owner', 'owner'), ($2, $4, 'Joy Preparer', 'staff'), ($3, $4, 'Ben Staff', 'staff')`,
      [OWNER, JOY, BEN, brand],
    );
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, 'TC-9881', 'Molo Foods', 'corporation', 'firm_remits') returning id`, [brand])).rows[0].id;
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, payment_mode) values ($1, 'TC-9882', 'Jaro Trading', 'corporation', 'firm_remits') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($3, $4, 'preparer')`, [molo, JOY, jaro, BEN]);
    await db.query(`insert into public.client_users (user_id, client_id, full_name) values ($1, $2, 'Molo owner')`, [CLIENT_USER, molo]);
    await db.query(
      `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, all_clients, client_data, enabled, supervisor_user_id) values
         ($1, $3, 'taskman', 'Taskman', 'managing_partner', 'cowork', 'none', true, true, true, $4),
         ($2, $3, 'chief_of_staff', 'Chief of Staff', 'managing_partner', 'cowork', 'summary', true, true, true, $4)`,
      [TASKMAN, CHIEF, brand, OWNER],
    );
    await db.query(`insert into public.ai_credentials (ai_user_id, token_hash, token_hint, created_at, expires_at) values ($1, $2, right($3, 4), '2026-01-01', '2026-06-01'), ($4, $5, right($6, 4), '2026-01-01', '2026-06-01')`, [
      TASKMAN, hashKey(key), key, CHIEF, hashKey(chiefKey), chiefKey,
    ]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("lists its five tools once granted, and finds staff", async () => {
    expect((await call("add_task", { title: "x", assignee: JOY })).error?.message).toMatch(/Unknown tool/);
    for (const t of TOOLS) await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) values ($1, $2)`, [TASKMAN, t]);
    const r = await handleMcp(conn, { aiKey: "taskman", authorization: `Bearer ${key}`, body: { jsonrpc: "2.0", id: ++id, method: "tools/list" }, now: NOW });
    const tools = (r.json as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } }).result.tools;
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    expect(tools.find((t) => t.name === "add_task")?.annotations.readOnlyHint).toBe(false);
    const staff = (await ok("find_staff")).staff as { id: string; name: string; is_owner: boolean }[];
    expect(staff.map((s) => s.name)).toEqual(["Eroll Owner", "Ben Staff", "Joy Preparer"]);
    expect(staff[0].is_owner).toBe(true);
    expect(JSON.stringify(staff)).not.toMatch(/@|email/);
  });

  it("creates a task for staff who work on the client, and for the Owner; the person is notified", async () => {
    const a = await ok("add_task", { title: "Collect the 2307s", assignee: JOY, client: "TC-9881", month: "2026-02-01", due: "2030-03-13", priority: "high", notes: "From the January customers" });
    const t = a.task as { id: string; client_code: string; assignee: string; notes: string; created_by_taskman: boolean };
    expect(t).toMatchObject({ client_code: "TC-9881", assignee: "Joy Preparer", created_by_taskman: true });
    expect(t.notes).toMatch(/From the January customers[\s\S]*Created by Taskman for Eroll Owner\./);
    expect(a.link).toBe(`/app/tasks/${t.id}`);
    const n = (await db.query(`select user_id, title, href from public.notifications where kind = 'task_assigned'`)).rows;
    expect(n).toEqual([{ user_id: JOY, title: "Taskman (for Eroll Owner) gave you a task: Collect the 2307s", href: `/app/tasks/${t.id}` }]);
    const row = (await db.query(`select created_by, period_month::text from public.staff_tasks where id = $1`, [t.id])).rows[0];
    expect(row).toEqual({ created_by: TASKMAN, period_month: "2026-02-01" });
    // The Owner's own task, with no client.
    const mine = (await ok("add_task", { title: "Call the RDO about the ATP", assignee: OWNER, due: "2030-03-11" })).task as { assignee: string };
    expect(mine.assignee).toBe("Eroll Owner");
    const listed = (await ok("list_tasks", { client: "TC-9881" })).tasks as { title: string }[];
    expect(listed.map((x) => x.title)).toEqual(["Collect the 2307s"]);
  });

  it("a task Taskman hands to someone else names Taskman and the Owner in the notice", async () => {
    const mine = ((await ok("list_tasks", { assignee: OWNER })).tasks as { id: string; title: string }[]).find((x) => x.title === "Call the RDO about the ATP")!;
    await ok("update_task", { task: mine.id, assignee: JOY });
    const n = (await db.query(`select title from public.notifications where kind = 'task_assigned' and user_id = $1 order by created_at desc limit 1`, [JOY])).rows[0];
    expect(n.title).toBe("Taskman (for Eroll Owner) handed you a task: Call the RDO about the ATP");
    await ok("update_task", { task: mine.id, assignee: OWNER });
  });

  it("refuses a person not on the client, an unknown client, a month without a client, and a past due date", async () => {
    expect(await refused("add_task", { title: "Prepare 2550Q", assignee: BEN, client: "TC-9881" })).toMatch(/does not work on this client/);
    expect(await refused("add_task", { title: "Prepare 2550Q", assignee: JOY, client: "TC-0000" })).toMatch(/No client/);
    expect(await refused("add_task", { title: "Prepare 2550Q", assignee: JOY, month: "2026-02-01" })).toMatch(/Choose the client/);
    expect(await refused("add_task", { title: "Prepare 2550Q", assignee: JOY, due: "2026-01-02" })).toMatch(/in the past/);
    expect(await refused("add_task", { title: "Prepare 2550Q", assignee: CLIENT_USER })).toMatch(/Choose who does it/);
  });

  it("changes and closes only its own tasks or the Owner's, never a billable job", async () => {
    const own = ((await ok("list_tasks", { client: "TC-9881" })).tasks as { id: string }[])[0].id;
    const changed = (await ok("update_task", { task: own, due: "2030-03-20", priority: "normal" })).task as { due_date: string; priority: string; title: string };
    expect(changed).toMatchObject({ due_date: "2030-03-20", priority: "normal", title: "Collect the 2307s" });
    // Someone else's task (Ben gave himself one): not Taskman's to change.
    const bens = (
      await as(BEN, `select id from public.create_staff_task('Ben''s own work', $1, null, 'normal', null, $2)`, [BEN, jaro])
    ).rows[0].id;
    expect(await refused("update_task", { task: bens, priority: "high" })).toMatch(/only the tasks it created or the Owner/);
    expect(await refused("set_task_status", { task: bens, status: "done" })).toMatch(/only the tasks it created or the Owner/);
    // A billable job given to the Owner: a person closes it (it bills the client).
    const job = (await db.query(`insert into public.staff_tasks (title, client_id, assigned_to, job_code, job_label, job_price, created_by) values ('Annual registration', $1, $2, 'H.reg', 'Registration', 500, $2) returning id`, [jaro, OWNER])).rows[0].id;
    expect(await refused("set_task_status", { task: job, status: "done" })).toMatch(/billable job/);
    const done = (await ok("set_task_status", { task: own, status: "done", note: "Received all twelve" })).task as { status: string };
    expect(done.status).toBe("done");
    const after = (await db.query(`select status, done_by, notes from public.staff_tasks where id = $1`, [own])).rows[0];
    expect(after.status).toBe("done");
    expect(after.done_by).toBe(TASKMAN);
    expect(after.notes).toMatch(/Done by Taskman for Eroll Owner: Received all twelve/);
    expect(await refused("set_task_status", { task: own, status: "cancelled" })).toMatch(/No open task/);
  });

  it("its functions refuse people, other AI employees and a switched-off Taskman", async () => {
    for (const who of [OWNER, JOY, CLIENT_USER, CHIEF]) {
      await expect(as(who, `select public.ai_task_create('x', $1)`, [JOY]), who).rejects.toThrow(/switched-on Taskman/);
      await expect(as(who, `select * from public.ai_tasks()`), who).rejects.toThrow(/switched-on Taskman/);
      await expect(as(who, `select * from public.ai_staff_directory()`), who).rejects.toThrow(/switched-on Taskman/);
    }
    for (const fn of [`private.ai_task_check(null::public.ai_employees, 'x', null, 'normal', null, null)`, `private.ai_task_for_change(null::public.ai_employees, null, null)`, `private.ai_taskman_owner(null, null)`]) {
      await expect(as(JOY, `select ${fn}`), fn).rejects.toThrow(/permission denied/);
    }
    await db.query(`update public.ai_employees set enabled = false where user_id = $1`, [TASKMAN]);
    await expect(as(TASKMAN, `select public.ai_task_create('x', $1)`, [JOY])).rejects.toThrow(/switched-on Taskman/);
    await db.query(`update public.ai_employees set enabled = true where user_id = $1`, [TASKMAN]);
  });

  it("runs the writing tools for Taskman only, even when granted to another AI employee", async () => {
    await db.query(`insert into public.ai_tool_grants (ai_user_id, tool) values ($1, 'add_task'), ($1, 'list_tasks')`, [CHIEF]);
    const r = await call("add_task", { title: "Sneaky", assignee: JOY }, { aiKey: "chief_of_staff", bearer: chiefKey });
    expect(r.error?.message ?? r.result?.content[0].text).toMatch(/Unknown tool/);
    expect((await db.query(`select count(*)::int as n from public.staff_tasks where title = 'Sneaky'`)).rows[0].n).toBe(0);
  });

  it("still writes no table directly and signs nothing off", async () => {
    const results = await asAi(conn, TASKMAN, false, async (q) => {
      const out: Record<string, unknown> = {};
      out.tasks = (await q.query(`select count(*)::int as n from public.staff_tasks`)).rows[0].n;
      out.updated = (await q.query(`update public.staff_tasks set priority = 'low' returning id`)).rows.length;
      out.clients = (await q.query(`update public.clients set name = 'x' returning id`)).rows.length;
      return out;
    });
    expect(results).toEqual({ tasks: 0, updated: 0, clients: 0 });
    await expect(as(TASKMAN, `insert into public.staff_tasks (title, assigned_to) values ('direct', $1)`, [JOY])).rejects.toThrow(/permission denied|row-level security/);
    await expect(as(TASKMAN, `select public.create_staff_task('x', $1)`, [JOY])).rejects.toThrow(/Only staff/);
    const own = ((await ok("list_tasks", { status: "any" })).tasks as { id: string; created_by_taskman: boolean; status: string }[]).find((t) => t.created_by_taskman && t.status === "open")!.id;
    await expect(as(TASKMAN, `select public.set_staff_task_status($1, 'done')`, [own])).rejects.toThrow(/Task not found/);
    await expect(as(TASKMAN, `select public.advance_filing(gen_random_uuid(), 'review')`)).rejects.toThrow();
    await expect(as(TASKMAN, `select public.approve_document(gen_random_uuid(), '{}'::jsonb)`)).rejects.toThrow();
  });
});
