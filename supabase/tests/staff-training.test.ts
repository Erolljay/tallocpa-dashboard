/**
 * Staff knowledge base and training (migration 20270207000001_staff_training.sql):
 *
 *   - it starts closed, with the rule off and no certificate approved: staff read nothing
 *     and nobody is held back;
 *   - the Owner opens it; "training before work" holds staff who have not finished, never
 *     the Owner, nor someone let through or before their finish-by date;
 *   - tests are graded by the database after every lesson is read; staff never read the
 *     answers and never write their own progress;
 *   - tracks follow the role, unless the Owner sets them or makes it one training for all;
 *   - a certificate needs every module passed and the Owner's approval of its wording.
 *
 * The lessons here are made up. Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "staff_training_test";

const OWNER = "00000000-0000-0000-0000-00000000f101";
const STAFF = "00000000-0000-0000-0000-00000000f102";
const REVIEWER = "00000000-0000-0000-0000-00000000f103";
const STRANGER = "00000000-0000-0000-0000-00000000f104";

type Status = { open: boolean; blocked: boolean; finished: boolean; tracks: string[]; required: string[] };
type Test = { correct: number; total: number; passed: boolean; finished: boolean; review: { right: boolean; why: string | null }[] };

describe.skipIf(!url)("staff training", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  const modules: Record<string, string> = {};

  /** Runs as the person and keeps what they changed. */
  async function as<T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
    await db.query("begin");
    try {
      if (user) await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query(`set local role ${user ? "authenticated" : "anon"}`);
      const { rows } = await db.query(sql, params);
      await db.query("commit");
      return rows as T[];
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const status = async (user: string) => (await as<{ s: Status }>(user, `select public.my_training_status() as s`))[0].s;
  const access = async (user: string) => (await as<{ a: { training: { open: boolean; blocked: boolean } } }>(user, `select public.my_module_access() as a`))[0].a.training;
  const settings = (open: boolean, require: boolean, oneForAll = false, mark = 80) => as(OWNER, `select public.training_save_settings($1, $2, $3, $4)`, [open, require, oneForAll, mark]);
  const person = (user: string, tracks: string[] | null, finishBy: string | null, reason: string | null) => as(OWNER, `select public.training_set_person($1, $2, $3, $4)`, [user, tracks, finishBy, reason]);
  const readAll = async (user: string, module: string) => {
    for (const { id } of (await db.query(`select id from public.training_lessons where module_id = $1`, [modules[module]])).rows) await as(user, `select public.training_mark_read($1)`, [id]);
  };
  const submit = async (user: string, module: string, answers: number[]) => (await as<{ r: Test }>(user, `select public.training_submit_test($1, $2) as r`, [modules[module], answers]))[0].r;
  const pass = async (user: string, module: string) => {
    await readAll(user, module);
    return submit(user, module, [2, 2]);
  };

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
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, STAFF, REVIEWER, STRANGER]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Sample Staff', 'staff'), ($3, $4, 'Sample Reviewer', 'reviewer')`,
      [OWNER, STAFF, REVIEWER, brand],
    );
    for (const [i, [key, track]] of [["core", "all"], ["preparing", "staff"], ["reviewing", "reviewer"]].entries()) {
      const id = (await db.query(`insert into public.training_modules (brand_id, key, sort, title, tracks) values ($1, $2, $3, $2, array[$4::text]) returning id`, [brand, key, i, track])).rows[0].id as string;
      modules[key] = id;
      await db.query(`insert into public.training_lessons (module_id, key, sort, title, body_md) values ($1, 'one', 1, 'One', 'A made-up lesson.'), ($1, 'two', 2, 'Two', 'Another one.')`, [id]);
      await db.query(
        `with q as (insert into public.training_questions (module_id, sort, prompt, options) values ($1, 1, 'First?', array['a', 'b']), ($1, 2, 'Second?', array['a', 'b', 'c']) returning id)
         insert into public.training_answers (question_id, correct, explanation) select id, 2, 'Because.' from q`,
        [id],
      );
    }
  }, 180_000);

  beforeEach(async () => {
    await db.query(`delete from public.training_certificates; delete from public.training_attempts; delete from public.training_reads; delete from public.training_people;
      update public.training_settings set open_to_staff = false, require_training = false, one_training_for_all = false, pass_mark = 80, certificate_approved_at = null, certificate_approved_by = null`);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("starts closed: staff read nothing and nobody is held back", async () => {
    expect(await access(STAFF)).toEqual({ open: false, blocked: false });
    expect(await access(OWNER)).toEqual({ open: true, blocked: false });
    for (const t of ["training_modules", "training_lessons", "training_questions", "training_answers"]) {
      expect(await as(STAFF, `select 1 from public.${t}`), t).toHaveLength(0);
      expect((await as(OWNER, `select 1 from public.${t}`)).length, t).toBeGreaterThan(0);
      expect(await as(STRANGER, `select 1 from public.${t}`), t).toHaveLength(0);
      await expect(as(null, `select 1 from public.${t}`), t).rejects.toThrow(/permission denied/);
    }
    await expect(settings(false, true)).rejects.toThrow(/Open the training/);
  });

  it("holds staff until they finish, and never the Owner", async () => {
    await settings(true, false);
    expect(await access(STAFF)).toEqual({ open: true, blocked: false });
    await settings(true, true);
    expect(await access(OWNER)).toEqual({ open: true, blocked: false });
    expect(await access(STAFF)).toEqual({ open: true, blocked: true });
    expect((await pass(STAFF, "core")).finished).toBe(false);
    expect((await access(STAFF)).blocked).toBe(true);
    expect((await pass(STAFF, "preparing")).finished).toBe(true);
    expect((await access(STAFF)).blocked).toBe(false);
    expect((await access(REVIEWER)).blocked).toBe(true);
  });

  it("lets a person work until their finish-by date, or with the Owner's reason", async () => {
    await settings(true, true);
    const day = async (n: number) => (await db.query(`select ((now() at time zone 'Asia/Manila')::date + $1::int)::text as d`, [n])).rows[0].d as string;
    await person(STAFF, null, await day(0), null);
    expect((await access(STAFF)).blocked).toBe(false);
    await person(STAFF, null, await day(-1), null);
    expect((await access(STAFF)).blocked).toBe(true);
    await person(STAFF, null, null, "Needed for the January filings");
    expect((await access(STAFF)).blocked).toBe(false);
    await person(STAFF, null, null, null);
    expect((await access(STAFF)).blocked).toBe(true);
    await expect(as(STAFF, `select public.training_set_person($1, null, null, 'me')`, [STAFF])).rejects.toThrow(/Only the Owner/);
    await expect(person(OWNER, null, null, "x")).rejects.toThrow(/Choose a staff member/);
  });

  it("grades in the database, after every lesson is read, and keeps the answers to the Owner", async () => {
    await settings(true, false);
    await expect(submit(STAFF, "core", [2, 2])).rejects.toThrow(/Read every lesson/);
    await readAll(STAFF, "core");
    await expect(submit(STAFF, "core", [2])).rejects.toThrow(/Answer every question/);
    const r = await submit(STAFF, "core", [2, 1]);
    expect(r).toMatchObject({ correct: 1, total: 2, passed: false });
    // A wrong answer does not give the right one away.
    expect(r.review).toMatchObject([{ right: true, why: "Because." }, { right: false, why: null }]);
    expect(await submit(STAFF, "core", [2, 2])).toMatchObject({ correct: 2, passed: true });
    expect(await as(STAFF, `select 1 from public.training_answers`)).toHaveLength(0);
    await expect(as(STAFF, `insert into public.training_attempts (user_id, module_id, correct, total, pass_mark, passed) values ($1, $2, 2, 2, 80, true)`, [STAFF, modules.preparing])).rejects.toThrow(/row-level security|permission denied/);
    // Each person sees their own progress; the Owner sees everyone's.
    expect(await as(REVIEWER, `select 1 from public.training_attempts`)).toHaveLength(0);
    expect(await as(OWNER, `select 1 from public.training_attempts`)).toHaveLength(2);
  });

  it("gives each role its track, the Owner's choice first, or one training for all", async () => {
    await settings(true, false);
    expect((await status(STAFF)).required.sort()).toEqual([modules.core, modules.preparing].sort());
    expect((await status(REVIEWER)).required.sort()).toEqual([modules.core, modules.reviewing].sort());
    await person(STAFF, ["staff", "reviewer"], null, null);
    expect((await status(STAFF)).required).toHaveLength(3);
    await expect(person(STAFF, ["manager"], null, null)).rejects.toThrow(/Choose the staff/);
    await person(STAFF, null, null, null);
    await settings(true, false, true);
    expect((await status(REVIEWER)).required).toHaveLength(3);
  });

  it("makes one certificate, after every module and the Owner's approval", async () => {
    await settings(true, false);
    const claim = (user: string) => as<{ number: string; full_name: string; title: string }>(user, `select number, full_name, title from public.training_claim_certificate()`);
    await pass(STAFF, "core");
    await pass(STAFF, "preparing");
    await expect(claim(STAFF)).rejects.toThrow(/has not approved/);
    await expect(as(STAFF, `select public.training_save_certificate('Mine', 'Mine', true)`)).rejects.toThrow(/Only the Owner/);
    await as(OWNER, `select public.training_save_certificate('Certificate of Completion', 'has finished.', true)`);
    const [first] = await claim(STAFF);
    expect(first).toMatchObject({ full_name: "Sample Staff", title: "Certificate of Completion" });
    expect(first.number).toMatch(/^TC-T\d{4}-001$/);
    expect((await claim(STAFF))[0].number).toBe(first.number);
    await expect(claim(REVIEWER)).rejects.toThrow(/Pass every module/);
    await expect(claim(OWNER)).rejects.toThrow(/for staff/);
    // A change of wording waits for a new approval and leaves the issued one as it was.
    await as(OWNER, `select public.training_save_certificate('New title', 'New text.', false)`);
    await pass(REVIEWER, "core");
    await pass(REVIEWER, "reviewing");
    await expect(claim(REVIEWER)).rejects.toThrow(/has not approved/);
    expect((await claim(STAFF))[0].title).toBe("Certificate of Completion");
  });
});
