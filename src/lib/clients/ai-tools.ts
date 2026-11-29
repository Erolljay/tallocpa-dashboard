/**
 * Connector tools on client records (docs/AI-WORKFORCE.md §7.2). The database shows an
 * AI employee only the clients assigned to it (or every client when the Owner ticks
 * that), and nothing to marketing.
 */
import { z } from "zod";
import { CLIENT_DATA_EMPLOYEES, defineTool, ToolRefusal } from "@/lib/mcp/tool";
import type { Queryable } from "@/lib/mcp/types";

/** A client by id or by code (e.g. TC-0012), among the clients the AI employee may read. */
export const clientRef = z.string().trim().min(1, "Give the client's id or code.").max(60);

export async function findClient(db: Queryable, ref: string): Promise<{ id: string; code: string; name: string } | null> {
  const { rows } = await db.query<{ id: string; code: string; name: string }>(
    `select id, code, name from public.clients where id::text = $1 or upper(code) = upper($1) limit 1`,
    [ref],
  );
  return rows[0] ?? null;
}

export const notYours = (ref: string) => new ToolRefusal(`No client "${ref}" among the clients assigned to you.`);

export const listMyClients = defineTool({
  name: "list_my_clients",
  title: "List my clients",
  description: "The clients assigned to you, optionally filtered by part of the name or code. Returns id, code, name, taxpayer type, TIN, RDO and status.",
  input: z.object({ query: z.string().trim().max(80).optional().describe("Part of the client's name or code") }),
  employees: CLIENT_DATA_EMPLOYEES,
  effect: "read",
  async run({ db }, { query }) {
    const { rows } = await db.query(
      `select id, code, name, taxpayer_type, tin, rdo_code, status
       from public.clients
       where $1::text is null or name ilike '%' || $1 || '%' or code ilike '%' || $1 || '%'
       order by name limit 200`,
      [query || null],
    );
    return { clients: rows };
  },
});

export const getClient = defineTool({
  name: "get_client",
  title: "Get a client",
  description: "One of your clients by id or code: registration details and the BIR returns it must file (form and frequency).",
  input: z.object({ client: clientRef.describe("The client's id or code") }),
  employees: CLIENT_DATA_EMPLOYEES,
  effect: "read",
  async run({ db, noteClient }, { client }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const [{ rows: detail }, { rows: obligations }] = [
      await db.query(
        `select id, code, name, taxpayer_type, tin, rdo_code, registered_address, fiscal_year_end_month, filing_channel, book_type, payment_mode, submission_cutoff_day, status
         from public.clients where id = $1`,
        [found.id],
      ),
      await db.query(
        `select form, frequency, start_date, end_date from public.obligations where client_id = $1 and (end_date is null or end_date >= current_date) order by form`,
        [found.id],
      ),
    ];
    return { client: detail[0], returns: obligations };
  },
});

/**
 * The Client Brief (docs/SECOND-MEMORY.md §8, §13.1): what to read before working on a
 * client. Read only; the brief is written by people (migration 20270115000002). The
 * benchmark comes with its limits: unverified until checked against the scan, a risk
 * indicator and never a target (§11.2, §12.4).
 */
export const clientBrief = defineTool({
  name: "client_brief",
  title: "Read a client's brief",
  description:
    "One of your clients' Client Brief: industries, BIR benchmark line (GPR, income tax and VAT as % of sales), audit history, and the sections staff wrote (what they want from us, the business, how they work with us, chart of accounts notes, tax profile notes, watch-outs, decisions log). A benchmark is a risk indicator, never a target: never suggest changing figures to meet it.",
  input: z.object({ client: clientRef.describe("The client's id or code") }),
  employees: CLIENT_DATA_EMPLOYEES,
  effect: "read",
  async run({ db, noteClient }, { client }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows: industries } = await db.query<{ name: string }>(
      `select i.name from public.client_industries ci join public.industries i on i.id = ci.industry_id where ci.client_id = $1 order by i.sort_order, i.name`,
      [found.id],
    );
    const { rows: profile } = await db.query(
      `select p.audit_history, p.last_audited_year,
              l.row_no, l.psic, l.industry as benchmark_industry, l.taxpayer_kind, l.gpr::text as gpr, l.it_rate::text as it_rate, l.vat_rate::text as vat_rate, l.confidence,
              s.source, s.regions, s.as_of::text as as_of, s.verified
       from public.client_internal_profiles p
       left join public.benchmark_lines l on l.id = p.benchmark_line_id
       left join public.benchmark_sets s on s.id = l.set_id
       where p.client_id = $1`,
      [found.id],
    );
    const { rows: brief } = await db.query(
      `select wants, business, working_with_us, coa_notes, tax_notes, watch_outs, decisions, version, updated_at from public.client_briefs where client_id = $1`,
      [found.id],
    );
    const p = profile[0];
    return {
      client: { code: found.code, name: found.name },
      industries: industries.length ? industries.map((r) => r.name) : "Not yet classified",
      audit_history: p ? { history: p.audit_history, last_audited_year: p.last_audited_year } : { history: "unknown", last_audited_year: null },
      benchmark: p?.row_no
        ? {
            line: `${p.row_no}. ${p.benchmark_industry}`,
            psic: p.psic,
            taxpayer_kind: p.taxpayer_kind,
            gpr_pct: p.gpr,
            income_tax_pct_of_sales: p.it_rate,
            vat_pct_of_sales: p.vat_rate,
            source: `${p.source}, ${p.regions}, as of ${p.as_of}`,
            verified: p.verified,
            limits: `${p.verified ? "" : "UNVERIFIED: not yet checked against the scan. "}${p.confidence === "low" ? "This row was hard to read on the scan. " : ""}Metro Manila 2012 rates; the income tax rate is the least reliable. A risk indicator, never a target.`,
          }
        : null,
      brief: brief[0] ?? null,
    };
  },
});
