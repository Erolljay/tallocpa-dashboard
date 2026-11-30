import "server-only";
import type { supabaseServer } from "@/lib/supabase/server";
import { questionsFromRow, type ScriptKind, type ScriptSection, type ScriptStatus } from "./templates";

type Supabase = Awaited<ReturnType<typeof supabaseServer>>;

/** A call script as the pages show it. */
export interface CallScript {
  id: string;
  kind: ScriptKind;
  status: ScriptStatus;
  body_md: string;
  questions: ScriptSection[];
  template_version: string;
  meeting_id: string | null;
  prepared_by_ai: string | null;
  prepared_by_user: string | null;
  prepared_at: string;
  edited_by: string | null;
  edited_at: string | null;
  ready_at: string | null;
  /** Who prepared it: the AI employee's name, or a person's. */
  prepared_by_name: string | null;
}

/** A source of a Prospect Brief's fact. */
export interface BriefSource {
  fact: string;
  url: string;
  seen_on: string;
}

export interface ProspectBrief {
  id: string;
  status: "draft" | "reviewed";
  business_summary: string;
  likely_industry: string | null;
  likely_benchmark_line: { psic: string | null; industry: string; taxpayer_kind: string | null } | null;
  likely_tax_profile: string;
  services_fit: string;
  sources: BriefSource[];
  prepared_at: string;
  prepared_by_name: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

const SCRIPT_COLUMNS = "id, kind, status, body_md, questions, template_version, meeting_id, prepared_by_ai, prepared_by_user, prepared_at, edited_by, edited_at, ready_at";

/** Only these AI employees draft them (the database refuses any other). */
const AI_AUTHOR: Record<ScriptKind | "brief", string> = { discovery: "Research Assistant", brief: "Research Assistant", kickoff: "Onboarding Officer" };

function toScript(row: Record<string, unknown>, preparedByName: string | null): CallScript {
  return { ...(row as unknown as CallScript), questions: questionsFromRow(row.questions), prepared_by_name: preparedByName };
}

/** A lead's discovery call script, or a client's kick-off agenda (row-level security decides). */
export async function loadScript(supabase: Supabase, kind: ScriptKind, subjectId: string, nameOf: Map<string, string>): Promise<CallScript | null> {
  const { data } = await supabase.from("call_scripts").select(SCRIPT_COLUMNS).eq("kind", kind).eq(kind === "discovery" ? "lead_id" : "client_id", subjectId).maybeSingle();
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const by = row.prepared_by_ai ? AI_AUTHOR[kind] : nameOf.get(String(row.prepared_by_user)) ?? null;
  return toScript(row, by);
}

/** A lead's Prospect Brief, with its industry and benchmark line by name. */
export async function loadProspectBrief(supabase: Supabase, leadId: string): Promise<ProspectBrief | null> {
  const { data } = await supabase
    .from("prospect_briefs")
    .select("id, status, business_summary, likely_tax_profile, services_fit, sources, prepared_at, prepared_by_ai, reviewed_at, reviewed_by, industries(name), benchmark_lines(psic, industry, taxpayer_kind)")
    .eq("lead_id", leadId)
    .maybeSingle();
  if (!data) return null;
  const r = data as unknown as Record<string, unknown> & { industries: { name: string } | null; benchmark_lines: ProspectBrief["likely_benchmark_line"] };
  const sources = Array.isArray(r.sources) ? (r.sources as BriefSource[]).filter((s) => s && typeof s.fact === "string" && typeof s.url === "string") : [];
  return {
    id: String(r.id),
    status: r.status as ProspectBrief["status"],
    business_summary: String(r.business_summary),
    likely_industry: r.industries?.name ?? null,
    likely_benchmark_line: r.benchmark_lines ?? null,
    likely_tax_profile: String(r.likely_tax_profile ?? ""),
    services_fit: String(r.services_fit ?? ""),
    sources,
    prepared_at: String(r.prepared_at),
    prepared_by_name: r.prepared_by_ai ? AI_AUTHOR.brief : null,
    reviewed_at: (r.reviewed_at as string | null) ?? null,
    reviewed_by: (r.reviewed_by as string | null) ?? null,
  };
}
