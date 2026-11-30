/**
 * Connector tools on the audit checks (docs/SECOND-MEMORY.md §11.3, §12.2; AI-WORKFORCE §6).
 * The benchmark check rates derive from the books, so it needs Summary or Full books
 * access to the client: public.benchmark_check_figures refuses anyone else (totals only).
 * Marketing never has client data. Read only.
 */
import { z } from "zod";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { CLIENT_DATA_EMPLOYEES, defineTool } from "@/lib/mcp/tool";
import {
  benchmarkInputFromFigures,
  computeBenchmarkCheck,
  lastCompleteYear,
  lineLabel,
  taxableYear,
  type BenchmarkCheck,
  type BenchmarkFigures,
} from "./benchmark-check";

const rate = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

export const benchmarkCheck = defineTool({
  name: "benchmark_check",
  title: "Benchmark check",
  description:
    "One of your clients' gross profit rate, income tax ÷ gross sales and VAT ÷ gross sales for a taxable year, computed by the app from approved or filed returns and the books, beside its BIR benchmark line (RMO 5-2012 Annex B) with the gap ((benchmark − actual) ÷ benchmark × 100, positive = below) and where each figure came from. A rate the app cannot compute is null with the reason: never estimate it. Needs Summary or Full books access. A benchmark is a risk indicator, never a target: never suggest changing sales, costs or entries to meet it; a gap means asking the client for the reason and the support.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    year: z.number().int().min(2000).max(2100).optional().describe("The taxable year (the year it ends in); defaults to the last year that is over"),
  }),
  employees: CLIENT_DATA_EMPLOYEES,
  effect: "read",
  async run({ db, today, noteClient }, { client, year }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows: c } = await db.query<{ fiscal_year_end_month: number }>(`select fiscal_year_end_month from public.clients where id = $1`, [found.id]);
    const fye = c[0]?.fiscal_year_end_month ?? 12;
    const y = year ?? lastCompleteYear(today, fye);
    const { rows: f } = await db.query<{ f: BenchmarkFigures }>(`select public.benchmark_check_figures($1, $2) as f`, [found.id, y]);
    const { rows: lines } = await db.query<{ id: string; row_no: number; psic: string | null; industry: string; gpr: string | null; it_rate: string | null; vat_rate: string | null; verified: boolean; source: string; regions: string; as_of: string }>(
      `select l.id, l.row_no, l.psic, l.industry, l.gpr::text, l.it_rate::text, l.vat_rate::text, s.verified, s.source, s.regions, s.as_of::text
       from public.client_internal_profiles p
       join public.benchmark_lines l on l.id = p.benchmark_line_id
       join public.benchmark_sets s on s.id = l.set_id
       where p.client_id = $1`,
      [found.id],
    );
    const l = lines[0];
    const benchmark: BenchmarkCheck["benchmark"] = l
      ? { lineId: l.id, label: lineLabel(l), setVerified: l.verified, gpr: rate(l.gpr), itRate: rate(l.it_rate), vatRate: rate(l.vat_rate) }
      : null;
    const metrics = computeBenchmarkCheck(benchmarkInputFromFigures(f[0].f, benchmark, today));
    const period = taxableYear(y, fye);
    return {
      client: { code: found.code, name: found.name },
      year: y,
      period: { start: period.start, end: period.end, label: period.label },
      benchmark: benchmark && { ...benchmark, source: l.source, regions: l.regions, asOf: l.as_of },
      metrics,
      limits: [
        ...(benchmark && !benchmark.setVerified ? ["Unverified benchmark: not yet checked against the scan by a second person."] : []),
        "Metro Manila (Revenue Regions 5–8) rates from 2012, before TRAIN and CREATE: a reference only for clients elsewhere.",
        "The income tax rate is the least reliable column; GPR and VAT rate remain useful signals.",
        "A benchmark only: a risk indicator, never a target.",
      ],
    };
  },
});
