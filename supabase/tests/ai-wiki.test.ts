/**
 * Second Memory, step 12 (src/lib/wiki/ai-tools.ts; docs/SECOND-MEMORY.md §13.1): the
 * connector's wiki tools run as real AI employees, so row-level security decides what
 * each page holds:
 *
 *   - every switched-on AI employee reads the Firm Wiki, Marketing and the Research
 *     Assistant included; they read no client wiki at all;
 *   - a client-data AI employee reads only its assigned clients; another client's page
 *     is "not found", like a page that does not exist;
 *   - books access None hides the Books pages and the benchmark check; Summary shows
 *     each month's trial balance totals (public.ai_books_month_status, ai_trial_balance);
 *   - the Client Concierge and a switched-off AI employee are refused;
 *   - the website inquiry's contact details and a court-flagged meeting never appear.
 *
 * Runs in its own database. `pnpm test:db`.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { templatePayload } from "../../src/lib/ledger/coa";
import { asAi } from "../../src/lib/mcp/handler";
import type { AiTool } from "../../src/lib/mcp/tool";
import type { AiCaller, Connector } from "../../src/lib/mcp/types";

vi.mock("server-only", () => ({}));

const { clientWikiIndex, clientWikiRead, clientWikiSearch, firmWikiIndex, firmWikiRead, firmWikiSearch, CLIENT_WIKI_EMPLOYEES } = await import("../../src/lib/wiki/ai-tools");
const { BOOKS_WITHHELD, buildClientWiki } = await import("../../src/lib/wiki/client-wiki");
const { loadClientWiki } = await import("../../src/lib/wiki/client-load");
const { pgRest } = await import("../../src/lib/wiki/pg-rest");

const url = process.env.TEST_DATABASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const DB_NAME = "ai_wiki_test";
const TODAY = "2026-11-30";

const OWNER = "00000000-0000-0000-0000-00000000d101";
const PREPARER = "00000000-0000-0000-0000-00000000d102";
const OTHER = "00000000-0000-0000-0000-00000000d103";
const SUMMARY_AI = "00000000-0000-0000-0000-00000000d1a1";
const NONE_AI = "00000000-0000-0000-0000-00000000d1a2";
const MARKETER = "00000000-0000-0000-0000-00000000d1a3";
const RESEARCHER = "00000000-0000-0000-0000-00000000d1a4";
const CONCIERGE = "00000000-0000-0000-0000-00000000d1a5";
const IDLE_AI = "00000000-0000-0000-0000-00000000d1a6";
const RUNNER = "00000000-0000-0000-0000-00000000d1a7";
const CASE_PAGE = "Clients/Jaro Hardware/Registrations/2026-11-02 New business.md";
const MOLO_CASE = "MOLO-REGISTRATION-SECRET";

const EMAIL = "ana.cruz@example.com";
const MOBILE = "09171234567";
const CONTACT = "Ana Cruz";
const COURT = "rehabilitation petition";

describe.skipIf(!url)("the wiki tools, run as AI employees under row-level security", () => {
  const admin = new Client({ connectionString: url });
  let db: Client;
  let conn: Connector;
  let jaro: string;
  let molo: string;

  async function as(user: string, sql: string, params: unknown[] = []) {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("set local role authenticated");
      const r = await db.query(sql, params);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }

  const run = (ai: string, tool: AiTool, args: Record<string, unknown> = {}) =>
    asAi(conn, ai, true, (q) => tool.run({ db: q, caller: { userId: ai } as AiCaller, today: TODAY, noteClient() {} }, tool.input.parse(args))) as Promise<Record<string, unknown>>;

  /** Everything an AI employee can get out of the client wiki tools for its clients, as one string. */
  async function everything(ai: string): Promise<string> {
    const out: unknown[] = [];
    const list = await run(ai, clientWikiIndex);
    out.push(list);
    for (const c of list.clients as { code: string }[]) {
      const idx = await run(ai, clientWikiIndex, { client: c.code });
      out.push(idx);
      for (const p of idx.pages as { path: string }[]) out.push(await run(ai, clientWikiRead, { path: p.path }));
      for (const q of ["Ana", "example.com", "0917", "rehabilitation", "court", "Viber"]) out.push(await run(ai, clientWikiSearch, { query: q, client: c.code, limit: 25 }));
    }
    for (const q of ["Ana", "example.com", "rehabilitation", "Viber"]) out.push(await run(ai, clientWikiSearch, { query: q }));
    return JSON.stringify(out);
  }

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.query(`create database ${DB_NAME}`);
    db = new Client({ connectionString: url!.replace(/^(postgres(?:ql)?:\/\/[^/]*\/)[^?]*/, `$1${DB_NAME}`) });
    await db.connect();
    conn = { connect: async () => Object.assign(db, { release() {} }) };
    await db.query(read("tests/supabase-stub.sql"));
    for (const f of readdirSync(path.join(root, "migrations")).sort()) await db.query(read(`migrations/${f}`));
    await db.query(read("tests/grants.sql"));
    await db.query(read("seed.sql"));
    await db.query(`insert into auth.users (id) select unnest($1::uuid[])`, [[OWNER, PREPARER, OTHER, SUMMARY_AI, NONE_AI, MARKETER, RESEARCHER, CONCIERGE, IDLE_AI, RUNNER]]);
    const brand = (await db.query(`select id from public.brands where code = 'TC'`)).rows[0].id;
    await db.query(
      `insert into public.staff_profiles (user_id, brand_id, full_name, role) values ($1, $4, 'Owner', 'owner'), ($2, $4, 'Preparer', 'staff'), ($3, $4, 'Other', 'staff')`,
      [OWNER, PREPARER, OTHER, brand],
    );
    jaro = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9981', 'Jaro Hardware', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    molo = (await db.query(`insert into public.clients (brand_id, code, name, taxpayer_type, status) values ($1, 'TC-9982', 'Molo Builders', 'corporation', 'active') returning id`, [brand])).rows[0].id;
    await db.query(`insert into public.staff_assignments (client_id, user_id, role) values ($1, $2, 'preparer'), ($3, $4, 'preparer')`, [jaro, PREPARER, molo, OTHER]);

    for (const [c, staff] of [[jaro, PREPARER], [molo, OTHER]] as const) {
      await as(staff, `select public.setup_books($1, 'stock_corporation', '2026-01-01', $2)`, [c, JSON.stringify(templatePayload("stock_corporation"))]);
      const pick = async (type: string) => (await db.query(`select id from public.ledger_accounts where client_id = $1 and type = $2 and control is null order by code limit 1`, [c, type])).rows[0].id as string;
      const [cash, capital] = [await pick("asset"), await pick("equity")];
      await as(staff, `select public.post_journal_entry($1, '2026-01-15', 'Opening cash', 'JV-1', $2)`, [c, JSON.stringify([{ account_id: cash, debit: "1000", credit: "0" }, { account_id: capital, debit: "0", credit: "1000" }])]);
      await db.query(`insert into public.client_internal_profiles (client_id, audit_history) values ($1, 'never_audited')`, [c]);
      await db.query(`insert into public.client_briefs (client_id, wants, version) values ($1, $2, 1)`, [c, c === jaro ? "Clean books by the 10th." : "Molo wants a secret plan."]);
    }
    await as(PREPARER, `select public.add_client_note($1, 'Prefers Viber.')`, [jaro]);
    await as(OTHER, `select public.add_client_note($1, 'Molo prefers Viber too.')`, [molo]);
    // The website inquiry that became Jaro Hardware, with the contact's details.
    await db.query(
      `insert into public.leads (brand_id, business_name, contact_name, email, mobile, taxpayer_type, client_id, message) values ($1, 'Jaro Hardware', $2, $3, $4, 'corporation', $5, $6)`,
      [brand, CONTACT, EMAIL, MOBILE, jaro, `Please call ${MOBILE} or write to ${EMAIL}.`],
    );
    // Two accepted meetings: one ordinary, one about a court case (flagged by the scope trigger, never cleared).
    await db.query(
      `insert into public.meetings (client_id, held_on, title, source, prepared_by_user, purpose, status, accepted_by, accepted_at) values
         ($1, '2026-11-20', 'Kickoff', 'staff_minutes', $2, 'Start the monthly books.', 'accepted', $2, now()),
         ($1, '2026-11-21', 'Status call', 'staff_minutes', $2, $3, 'accepted', $2, now())`,
      [jaro, PREPARER, `The ${COURT} and the receiver.`],
    );
    expect((await db.query(`select court_flag from public.meetings where title = 'Status call'`)).rows[0].court_flag).toBe(true);
    // Registration cases: Jaro's new business with its routing slip and a proof file; Molo's renewal.
    const jaroCase = (await db.query(
      `insert into public.registration_cases (client_id, kind, lgu_served, employer, target_date, notes, opened_by, opened_at) values ($1, 'new_business', true, true, '2026-11-28', 'Rush: the lease starts 1 December.', $2, '2026-11-02T01:00:00Z') returning id`,
      [jaro, OWNER],
    )).rows[0].id;
    const sec = (await db.query(
      `insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order, status, reference_no, done_on, government_fee, status_changed_at) values
         ($1, 'sec', 'sec', 'SEC registration', 'SEC reg. no.', 1, 'done', 'CS2026-1111', '2026-11-05', 2000, '2026-11-05T06:30:00Z') returning id`,
      [jaroCase],
    )).rows[0].id;
    await db.query(
      `insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order, status, reference_no, done_on, government_fee, notes, status_changed_at) values
         ($1, 'mayors_permit', 'lgu', 'Mayor''s permit', 'Permit no.', 2, 'done', 'MP-77', '2026-11-15', 1500, null, '2026-11-15T03:00:00Z'),
         ($1, 'bir_cor', 'bir', 'COR (Form 2303)', 'TIN', 3, 'waiting_agency', null, null, null, 'Filed at RDO 074.', '2026-11-20T02:15:00Z'),
         ($1, 'sss', 'sss', 'SSS employer number', 'Employer no.', 4, 'waiting_client', null, null, null, null, '2026-11-25T00:00:00Z')`,
      [jaroCase],
    );
    await db.query(
      `insert into public.registration_step_files (step_id, case_id, client_id, file_name, mime_type, size_bytes, storage_path) values ($1, $2, $3, 'SEC certificate.pdf', 'application/pdf', 10, $4)`,
      [sec, jaroCase, jaro, `${jaro}/${jaroCase}/sec.pdf`],
    );
    const moloCase = (await db.query(`insert into public.registration_cases (client_id, kind, period_year, lgu_served, employer, notes) values ($1, 'renewal', 2026, true, false, $2) returning id`, [molo, MOLO_CASE])).rows[0].id;
    await db.query(`insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order, notes) values ($1, 'barangay', 'barangay', 'Barangay clearance', 'Clearance no.', 1, $2)`, [moloCase, MOLO_CASE]);

    const ai = (user: string, key: string, name: string, department: string, books: string, extra: { clientData?: boolean; enabled?: boolean } = {}) =>
      db.query(
        `insert into public.ai_employees (user_id, brand_id, key, name, department, runs_on, books_level, client_data, enabled) values ($1, $2, $3, $4, $5, 'cowork', $6, $7, $8)`,
        [user, brand, key, name, department, books, extra.clientData ?? true, extra.enabled ?? true],
      );
    await ai(SUMMARY_AI, "chief_of_staff", "Chief of Staff", "managing_partner", "summary");
    await ai(NONE_AI, "meeting_secretary", "Meeting Secretary", "client_services", "none");
    await ai(MARKETER, "marketing_team", "Marketing Team", "marketing", "none", { clientData: false });
    await ai(RESEARCHER, "research_assistant", "Research Assistant", "managing_partner", "none", { clientData: false });
    await ai(CONCIERGE, "client_concierge", "Client Concierge", "client_services", "none");
    await ai(IDLE_AI, "annual_reviewer", "Annual Reviewer", "compliance", "full", { enabled: false });
    await ai(RUNNER, "registration_runner", "Registration Runner", "registration", "none");
    for (const u of [SUMMARY_AI, NONE_AI, CONCIERGE, IDLE_AI, RUNNER]) await db.query(`insert into public.ai_assignments (ai_user_id, client_id) values ($1, $2)`, [u, jaro]);
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`drop database if exists ${DB_NAME}`);
    await admin.end();
  });

  it("reads the Owner's own wiki through the connector's query layer, books totals and all", async () => {
    // The same loader the download uses, on a pg connection as the Owner.
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [OWNER]);
      await db.query("set local role authenticated");
      const input = await loadClientWiki(pgRest(db) as never, jaro, TODAY);
      expect(input.client).toMatchObject({ code: "TC-9981", name: "Jaro Hardware" });
      expect(input.books.find((b) => b.month === "2026-01")?.totals).toMatchObject({ debits: 1000, credits: 1000, assets: 1000, equity: 1000 });
      const notes = buildClientWiki(input).find((p) => p.path.endsWith("/Notes.md"))!.markdown;
      // The Owner's copy keeps the inquiry's contact details (unchanged by step 12).
      expect(notes).toContain(EMAIL);
      // Registration cases through the query layer too: the routing slip, who opened it, and the proof file's name.
      const reg = buildClientWiki(input).find((p) => p.path === CASE_PAGE)!.markdown;
      for (const s of ["| Opened | 2026-11-02 09:00 by Owner |", "| 3 | COR (Form 2303) (here now) | BIR | Waiting on agency | 2026-11-15 | — | 15 (red: late) |", "- SEC registration: SEC certificate.pdf", "Total government fees: ₱3,500.00."]) expect(reg).toContain(s);
    } finally {
      await db.query("rollback");
    }
  });

  describe("the Firm Wiki", () => {
    it("is for every switched-on AI employee, Marketing and the Research Assistant included", async () => {
      for (const ai of [MARKETER, RESEARCHER, SUMMARY_AI, NONE_AI]) {
        const idx = await run(ai, firmWikiIndex);
        const paths = (idx.pages as { path: string }[]).map((p) => p.path);
        expect(paths).toContain("Home.md");
        expect(paths).toContain("AI/House rules.md");
        const home = await run(ai, firmWikiRead, { path: "Home" });
        expect(home.markdown).toMatch(/# Tallo CPA Firm Wiki/);
        const hits = (await run(ai, firmWikiSearch, { query: "house rules" })).results as { path: string }[];
        expect(hits[0].path).toBe("AI/House rules.md");
      }
    });

    it("holds no client data, and says the staff-only parts are left out", async () => {
      const all = await run(MARKETER, firmWikiIndex);
      const text: string[] = [];
      for (const p of all.pages as { path: string }[]) text.push(String((await run(MARKETER, firmWikiRead, { path: p.path })).markdown));
      const joined = text.join("\n");
      for (const s of ["Jaro Hardware", "Molo Builders", "TC-9981", EMAIL, "Prefers Viber"]) expect(joined).not.toContain(s);
      // Q99: the BIR deadline rules are firm reference AI employees read; the fee schedule stays out.
      expect(joined).not.toContain("The deadline rules are kept for staff");
      expect((all.pages as { path: string }[]).map((p) => p.path)).toContain("Deadlines/BIR deadline rules.md");
      expect(joined).toContain("The fee schedule is not in your copy");
    });

    it("is not for the Client Concierge (Q99)", async () => {
      await expect(run(CONCIERGE, firmWikiIndex)).rejects.toThrow(/not for the Client Concierge/);
      await expect(run(CONCIERGE, firmWikiRead, { path: "Home" })).rejects.toThrow(/not for the Client Concierge/);
      await expect(run(CONCIERGE, firmWikiSearch, { query: "house rules" })).rejects.toThrow(/not for the Client Concierge/);
    });

    it("refuses a path outside the wiki", async () => {
      for (const p of ["../.env", "/etc/passwd", "Nope/Nothing"]) await expect(run(MARKETER, firmWikiRead, { path: p })).rejects.toThrow(/No page/);
    });
  });

  describe("the Client Wiki", () => {
    it("is not for Marketing, the Research Assistant or the Client Concierge", async () => {
      for (const ai of [MARKETER, RESEARCHER]) await expect(run(ai, clientWikiIndex)).rejects.toThrow(/You do not read client data/);
      await expect(run(CONCIERGE, clientWikiIndex)).rejects.toThrow(/not for the Client Concierge/);
      await expect(run(CONCIERGE, clientWikiRead, { path: "Clients/Jaro Hardware/Client Brief" })).rejects.toThrow(/not for the Client Concierge/);
      expect(CLIENT_WIKI_EMPLOYEES).not.toContain("client_concierge");
      expect(CLIENT_WIKI_EMPLOYEES).not.toContain("marketing_team");
    });

    it("refuses a switched-off AI employee, for the Firm Wiki too", async () => {
      await expect(run(IDLE_AI, clientWikiIndex)).rejects.toThrow(/switched off/);
      await expect(run(IDLE_AI, firmWikiIndex)).rejects.toThrow(/switched off/);
    });

    it("lists only the assigned client, and another client's pages are not found", async () => {
      const list = await run(SUMMARY_AI, clientWikiIndex);
      expect(list.clients).toEqual([{ code: "TC-9981", name: "Jaro Hardware", status: "Active", path: "Clients/Jaro Hardware/Jaro Hardware.md" }]);
      await expect(run(SUMMARY_AI, clientWikiIndex, { client: "TC-9982" })).rejects.toThrow(/No client "TC-9982"/);
      const missing = run(SUMMARY_AI, clientWikiRead, { path: "Clients/Molo Builders/Client Brief.md" });
      await expect(missing).rejects.toThrow(/No page "Clients\/Molo Builders\/Client Brief.md" among the wiki pages you can read/);
      // The same answer for a page that does not exist in its own client.
      await expect(run(SUMMARY_AI, clientWikiRead, { path: "Clients/Jaro Hardware/Nothing.md" })).rejects.toThrow(/among the wiki pages you can read/);
      await expect(run(SUMMARY_AI, clientWikiSearch, { query: "Viber", client: molo })).rejects.toThrow(/No client/);
      const brief = await run(SUMMARY_AI, clientWikiRead, { path: "clients/jaro hardware/client brief" });
      expect(brief).toMatchObject({ path: "Clients/Jaro Hardware/Client Brief.md", type: "client-brief" });
      expect(brief.markdown).toContain("Clean books by the 10th.");
      const all = await everything(SUMMARY_AI);
      for (const s of ["Molo Builders", "Molo wants a secret plan", "Molo prefers Viber"]) expect(all).not.toContain(s);
    });

    it("at Summary books access shows each books month with its totals, and the benchmark check", async () => {
      const pages = (await run(SUMMARY_AI, clientWikiIndex, { client: "TC-9981" })).pages as { path: string; type: string }[];
      expect(pages.filter((p) => p.type === "books-month").map((p) => p.path)).toContain("Clients/Jaro Hardware/Books/2026-01.md");
      const jan = await run(SUMMARY_AI, clientWikiRead, { path: "Clients/Jaro Hardware/Books/2026-01" });
      expect(jan.markdown).toMatch(/Debits posted in the month \| ₱1,000\.00/);
      expect(jan.markdown).toContain("the entries themselves stay in the app");
      expect(jan.markdown).not.toContain("Opening cash");
      const brief = await run(SUMMARY_AI, clientWikiRead, { path: "Clients/Jaro Hardware/Client Brief.md" });
      expect(brief.markdown).toContain("## Benchmark check");
    });

    it("at books access None has no Books pages, no benchmark check and no Audit Risk Check", async () => {
      const pages = (await run(NONE_AI, clientWikiIndex, { client: "TC-9981" })).pages as { path: string; type: string }[];
      expect(pages.filter((p) => p.type === "books-month")).toEqual([]);
      expect(pages.map((p) => p.type)).toContain("client-brief");
      await expect(run(NONE_AI, clientWikiRead, { path: "Clients/Jaro Hardware/Books/2026-01.md" })).rejects.toThrow(/No page/);
      const brief = await run(NONE_AI, clientWikiRead, { path: "Clients/Jaro Hardware/Client Brief.md" });
      expect(brief.markdown).not.toContain("## Benchmark check");
      expect(brief.markdown).toContain("Clean books by the 10th.");
      const risk = await run(NONE_AI, clientWikiRead, { path: "Clients/Jaro Hardware/Audit Risk.md" });
      expect(risk.markdown).toContain(BOOKS_WITHHELD);
      // The database refuses its books functions too.
      await expect(asAi(conn, NONE_AI, true, (q) => q.query(`select * from public.ai_books_month_status($1, 2026)`, [jaro]))).rejects.toThrow(/No books access/);
      expect((await asAi(conn, SUMMARY_AI, true, (q) => q.query(`select * from public.ai_books_month_status($1, 2026)`, [jaro]))).rows).toHaveLength(12);
      await expect(asAi(conn, SUMMARY_AI, true, (q) => q.query(`select * from public.ai_books_month_status($1, 2026)`, [molo]))).rejects.toThrow(/No books access/);
      await expect(asAi(conn, OTHER, true, (q) => q.query(`select * from public.ai_books_month_status($1, 2026)`, [molo]))).rejects.toThrow(/No books access/);
    });

    it("searches one client's pages, or the titles, brief and notes of its clients", async () => {
      const one = await run(SUMMARY_AI, clientWikiSearch, { query: "viber", client: "TC-9981" });
      expect((one.results as { path: string }[]).map((r) => r.path)).toContain("Clients/Jaro Hardware/Notes.md");
      const many = await run(SUMMARY_AI, clientWikiSearch, { query: "Viber" });
      expect(many.results).toEqual([expect.objectContaining({ path: "Clients/Jaro Hardware/Notes.md", type: "notes", client: { code: "TC-9981", name: "Jaro Hardware" } })]);
      expect(many.searched).toEqual({ clients: 1, of: 1 });
      const titles = await run(SUMMARY_AI, clientWikiSearch, { query: "kickoff" });
      expect((titles.results as { type: string }[]).map((r) => r.type)).toContain("meeting");
    });

    describe("registration cases", () => {
      it("the Registration Runner and the other AI employees assigned to the client read the routing slips, file names left out", async () => {
        for (const ai of [RUNNER, SUMMARY_AI, NONE_AI]) {
          const pages = (await run(ai, clientWikiIndex, { client: "TC-9981" })).pages as { path: string; type: string }[];
          expect(pages.filter((p) => p.type.startsWith("registration")).map((p) => p.path), ai).toEqual(["Clients/Jaro Hardware/Registrations.md", CASE_PAGE]);
          const page = String((await run(ai, clientWikiRead, { path: CASE_PAGE })).markdown);
          for (const s of ["| Case | New business |", "| Waiting on | The client |", "| 1 | SEC registration | SEC | Done | 2026-11-02 | 2026-11-05 | 3 (normal) | SEC reg. no. CS2026-1111 | ₱2,000.00 |", "15 (red: late)", "Rush: the lease starts 1 December.", "Filed at RDO 074."]) expect(page, `${ai}: ${s}`).toContain(s);
          // An AI employee reads no step files (a row would open the stored file).
          expect(page).toContain("No files attached.");
          expect(page).not.toContain("SEC certificate.pdf");
          const timeline = String((await run(ai, clientWikiRead, { path: "Clients/Jaro Hardware/Timeline.md" })).markdown);
          expect(timeline).toContain("Registration opened: [[Clients/Jaro Hardware/Registrations/2026-11-02 New business");
        }
        const hits = (await run(RUNNER, clientWikiSearch, { query: "COR (Form 2303)", client: "TC-9981" })).results as { path: string }[];
        expect(hits.map((h) => h.path)).toContain(CASE_PAGE);
      });

      it("another client's cases stay out", async () => {
        for (const ai of [RUNNER, SUMMARY_AI]) expect(await everything(ai)).not.toContain(MOLO_CASE);
        await expect(run(RUNNER, clientWikiRead, { path: "Clients/Molo Builders/Registrations.md" })).rejects.toThrow(/No page/);
      });

      it("an AI employee without access to the registration tables gets no Registrations pages, not an error", async () => {
        const { loadAiClientWiki, wikiReader } = await import("../../src/lib/wiki/ai-load");
        await db.query("begin");
        try {
          // As if the policies of migration 20270120000001 were not there.
          await db.query(`drop policy ai_registration_cases_read on public.registration_cases`);
          await db.query(`drop policy ai_registration_steps_read on public.registration_steps`);
          await db.query("set local role authenticated");
          await db.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [SUMMARY_AI, JSON.stringify({ sub: SUMMARY_AI, role: "authenticated" })]);
          const reader = await wikiReader(db);
          const input = await loadAiClientWiki(db, reader, { id: jaro, folder: "Jaro Hardware" }, TODAY);
          expect(input.registrations).toEqual([]);
          const pages = buildClientWiki(input);
          expect(pages.map((p) => p.path)).toContain("Clients/Jaro Hardware/Client Brief.md");
          expect(pages.filter((p) => p.path.includes("Registrations"))).toEqual([]);
        } finally {
          await db.query("rollback");
        }
      });
    });

    it("never shows the website inquiry's contact details or a court-flagged meeting", async () => {
      for (const ai of [SUMMARY_AI, NONE_AI]) {
        const all = await everything(ai);
        expect(all).toContain("Kickoff");
        for (const s of [EMAIL, MOBILE, "0917 123 4567", CONTACT, COURT, "Status call", "receiver"]) expect(all, `${ai}: ${s}`).not.toContain(s);
      }
    });
  });
});
