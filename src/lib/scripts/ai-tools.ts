/**
 * Connector tools for the Prospect Brief and the call scripts (docs/DECISIONS.md Q98;
 * migration 20270118000001_call_scripts_prospect_briefs.sql):
 *
 *   Research Assistant (client_data = false: leads' business information, never clients)
 *     - prospect_briefs_needed (read): leads with a discovery call booked and no brief yet;
 *     - read_lead (read): one lead's business information (business, inquiry, call times
 *       and status; never the contact's name, email, mobile or booking link), its Prospect
 *       Brief and its discovery call script. Its own tool, not the Marketing Team's
 *       `lead`: that one is a marketing-only function with the lead's contact details.
 *     Both read through security-definer functions (public.ai_research_leads_needed,
 *     public.ai_research_lead; migration 20270118000002): it has no row policy on leads;
 *     - save_prospect_brief (draft): public facts with sources, tax profile as assumptions;
 *     - save_discovery_script (draft): the discovery call script from the template.
 *   Onboarding Officer
 *     - save_kickoff_agenda (draft): the kick-off agenda from the template, for one of its clients.
 *   Client-data employees that prepare or minute the kick-off
 *     - call_scripts (read): a client's kick-off agenda (row-level security: their clients only).
 *   Everyone
 *     - call_script_template (read): the firm's two templates, no client data.
 *
 * The questions a script stores are read from its text by the app's own parser
 * (src/lib/scripts/templates.ts), so the minutes pre-fill exactly what the script asks.
 * Every tool starts ungranted.
 */
import { z } from "zod";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import { RESEARCH_ASSISTANT } from "@/lib/playbooks/ai-tools";
import { placeholders, questionsFromRow, scriptQuestions, SCRIPT_LIMITS, TEMPLATES, templateVersion, type ScriptKind } from "./templates";

export const ONBOARDING_OFFICER = ["onboarding_officer"] as const;
/** Who reads a client's kick-off agenda: who prepares it, who minutes it, and the Owner's Chief of Staff. */
export const SCRIPT_READERS = ["onboarding_officer", "meeting_secretary", "chief_of_staff"] as const;

const PG_REFUSALS = new Set(["22023", "42501", "P0002"]);
async function refusing<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
    if (PG_REFUSALS.has(code)) throw new ToolRefusal((e as Error).message);
    throw e;
  }
}

const isoDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const leadId = z.string().uuid("Give the lead's id (from prospect_briefs_needed).");
const scriptBody = z.string().trim().min(200, "Give the whole script, filled from the template.").max(SCRIPT_LIMITS.body);

/** The script's questions, as the app reads them, and the bracketed parts left. */
function scriptParts(kind: ScriptKind, body: string) {
  const sections = scriptQuestions(body);
  if (sections.length === 0) throw new ToolRefusal(`No numbered sections ("## 1. …") found. Start from the ${TEMPLATES[kind].title.toLowerCase()} template (call_script_template) and keep its headings.`);
  return { sections, version: templateVersion(body) ?? TEMPLATES[kind].version, left: placeholders(body) };
}

export const callScriptTemplate = defineTool({
  name: "call_script_template",
  title: "Call script templates",
  description:
    "The firm's templates for the discovery call script (a lead's discovery call) and the onboarding kick-off agenda (a new client's kick-off meeting), in Markdown, with their version, sections and the [bracketed] parts to fill. Start every script from its template: fill the bracketed parts, keep the rest word for word, and keep the numbered section headings (the app reads the questions from them to pre-fill the minutes). No client data.",
  input: z.object({ kind: z.enum(["discovery", "kickoff"]).describe("discovery or kickoff") }),
  employees: "all",
  effect: "read",
  async run(_ctx, { kind }) {
    const t = TEMPLATES[kind];
    return { kind, title: t.title, used_for: t.usedFor, version: t.version, markdown: t.markdown, sections: t.sections, to_fill: t.placeholders };
  },
});

export const prospectBriefsNeeded = defineTool({
  name: "prospect_briefs_needed",
  title: "Prospect Briefs needed",
  description:
    "Leads with a discovery call booked and no Prospect Brief yet, soonest call first: the business name, taxpayer type, services asked for, the inquiry and when the call is. Business information only: you never see the contact's name, email or mobile. For each, research the business (public business information only), save_prospect_brief, then save_discovery_script.",
  input: z.object({ limit: z.number().int().min(1).max(50).default(20) }),
  employees: RESEARCH_ASSISTANT,
  effect: "read",
  async run({ db }, { limit }) {
    // A security-definer function (migration 20270118000002): business fields only, its leads only.
    const { rows } = await refusing(() =>
      db.query<{ lead_id: string; business_name: string; taxpayer_type: string; services: string[]; inquiry: string | null; stage: string; call_at: Date | null; queued_at: Date }>(
        `select lead_id, business_name, taxpayer_type, services, inquiry, stage, call_at, queued_at from public.ai_research_leads_needed($1)`,
        [limit],
      ),
    );
    return {
      leads: rows.map((r) => ({
        lead_id: r.lead_id,
        business_name: r.business_name,
        taxpayer_type: r.taxpayer_type,
        services: r.services,
        inquiry: r.inquiry,
        stage: r.stage,
        call_at: r.call_at ? new Date(r.call_at).toISOString() : null,
        queued_at: new Date(r.queued_at).toISOString(),
      })),
      note: rows.length ? "Public business information only, with a source and date for each fact. Never contact the prospect." : "No Prospect Brief is waiting.",
    };
  },
});

export const readLead = defineTool({
  name: "read_lead",
  title: "Read a lead",
  description:
    "One lead you research, business information only: the business name, taxpayer type, services asked for, the inquiry and the answers it gave, its stage, its discovery calls (when booked or held, and their status), its Prospect Brief and its discovery call script. Never the contact's name, email, mobile, booking link or proposal: you research the business, not the person, and never contact the prospect.",
  input: z.object({ lead_id: leadId }),
  employees: RESEARCH_ASSISTANT,
  effect: "read",
  async run({ db }, { lead_id }) {
    // A security-definer function (migration 20270118000002): business fields only, null outside its leads.
    const { rows } = await refusing(() => db.query<{ lead: Record<string, unknown> | null }>(`select public.ai_research_lead($1) as lead`, [lead_id]));
    const l = rows[0]?.lead;
    if (!l) throw new ToolRefusal(`No lead ${lead_id} you can read (an open lead of your brand, not yet a client).`);
    return {
      lead_id: l.id,
      business_name: l.business_name,
      taxpayer_type: l.taxpayer_type,
      services: l.services,
      inquiry: l.inquiry,
      inquiry_answers: l.inquiry_answers,
      stage: l.stage,
      received: l.received,
      prospect_brief_needed: l.prospect_brief_needed,
      discovery_calls: l.discovery_calls,
      prospect_brief: l.prospect_brief,
      discovery_script: l.discovery_script,
    };
  },
});

const source = z.strictObject({
  fact: z.string().trim().min(3).max(1000).describe("One fact about the business, as found"),
  url: z.string().trim().max(1000).regex(/^https?:\/\/\S+$/, "The public page's link (http or https)").describe("The public page it is from"),
  seen_on: isoDate.describe("The day you saw it, YYYY-MM-DD"),
});

export const saveProspectBrief = defineTool({
  name: "save_prospect_brief",
  title: "Save a Prospect Brief",
  description:
    "Save a lead's Prospect Brief as a DRAFT for the Owner, from PUBLIC BUSINESS INFORMATION ONLY (the business's website, Facebook page, Google Business Profile, DTI/SEC public listings, news), every fact with its link and the day you saw it. Never profile people: no personal social media, family, home address or anything about the owner as a person. The likely tax profile is written as ASSUMPTIONS TO CONFIRM on the call (e.g. 'Assume non-VAT: confirm'), never as facts. Give the likely industry by its playbook name (industry_playbooks) and, when one fits, the BIR benchmark line's id. A newer draft replaces yours; a reviewed brief is not replaced. Saving takes the lead off the queue. Never contact the prospect.",
  input: z.object({
    lead_id: leadId,
    business_summary: z.string().trim().min(20).max(8000).describe("What the business does, where, since when, how it sells: from the sources"),
    likely_industry: z.string().trim().max(80).optional().describe("The industry's name as in industry_playbooks, e.g. Retail"),
    likely_benchmark_line_id: z.string().uuid().optional().describe("The BIR benchmark line that fits, from the lines the result lists for the industry"),
    likely_tax_profile: z.string().trim().max(8000).default("").describe("ASSUMPTIONS TO CONFIRM: taxpayer type, VAT or non-VAT, withholding, payroll, books"),
    services_fit: z.string().trim().max(4000).default("").describe("Which of our services fit (bookkeeping, tax compliance, business registration) and why"),
    sources: z.array(source).min(1, "Give the source of each fact.").max(50),
  }),
  employees: RESEARCH_ASSISTANT,
  effect: "draft",
  async run({ db }, i) {
    const { rows } = await refusing(() =>
      db.query<{ id: string; status: string; likely_industry_id: string | null }>(
        `select id, status, likely_industry_id from public.ai_save_prospect_brief($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [i.lead_id, i.business_summary, i.likely_industry ?? null, i.likely_benchmark_line_id ?? null, i.likely_tax_profile, i.services_fit, JSON.stringify(i.sources)],
      ),
    );
    const brief = rows[0];
    // The industry's BIR benchmark lines, to pick one when none was given.
    const lines = brief.likely_industry_id && !i.likely_benchmark_line_id
      ? (await db.query<{ id: string; psic: string | null; industry: string; taxpayer_kind: string | null }>(
          `select l.id, l.psic, l.industry, l.taxpayer_kind from public.industry_benchmark_lines x join public.benchmark_lines l on l.id = x.line_id
           where x.industry_id = $1 order by l.psic nulls last, l.industry limit 40`,
          [brief.likely_industry_id],
        )).rows
      : [];
    return {
      saved: true,
      brief_id: brief.id,
      status: brief.status,
      ...(lines.length ? { benchmark_lines_for_industry: lines } : {}),
      where: `Leads → the lead → Prospect Brief (/app/leads/${i.lead_id})`,
      next: "Now draft the discovery call script from the template with save_discovery_script. The Owner or the lead's reviewer marks the brief reviewed.",
    };
  },
});

export const saveDiscoveryScript = defineTool({
  name: "save_discovery_script",
  title: "Save a discovery call script",
  description:
    "Save a lead's discovery call script as a DRAFT on the lead, for the Owner or the lead's reviewer. Start from the discovery template (call_script_template kind discovery): fill the [bracketed] parts from the Prospect Brief and the industry playbook (section 6 from the playbook's questions and documents to ask for), keep the rest word for word and keep the numbered headings. Assumptions stay marked 'confirm'. Scope: bookkeeping, tax compliance and business registration only. The app reads the questions from the headings. You replace only your own draft that no person has changed.",
  input: z.object({ lead_id: leadId, body_md: scriptBody.describe("The whole filled script, in Markdown") }),
  employees: RESEARCH_ASSISTANT,
  effect: "draft",
  async run({ db }, { lead_id, body_md }) {
    const parts = scriptParts("discovery", body_md);
    const { rows } = await refusing(() =>
      db.query<{ id: string; status: string }>(`select id, status from public.ai_save_discovery_script($1, $2, $3::jsonb, $4)`, [lead_id, body_md, JSON.stringify(parts.sections), parts.version]),
    );
    return {
      saved: true,
      script_id: rows[0].id,
      status: rows[0].status,
      sections: parts.sections.length,
      questions: parts.sections.reduce((n, s) => n + s.questions.length, 0),
      still_to_fill: parts.left,
      where: `Leads → the lead → Discovery call script (/app/leads/${lead_id})`,
      next: parts.left.length ? "Some [bracketed] parts are still unfilled: fill them, or leave them for the caller if the brief has no answer." : "A draft for the Owner or the lead's reviewer to mark ready.",
    };
  },
});

export const saveKickoffAgenda = defineTool({
  name: "save_kickoff_agenda",
  title: "Save a kick-off agenda",
  description:
    "Save one of your clients' onboarding kick-off agenda as a DRAFT on the client, for staff to mark ready. Start from the kick-off template (call_script_template kind kickoff): fill the [bracketed] parts from the onboarding checklist, the COR facts, the accepted minutes (client_meetings, the discovery call notes), the upcoming returns and the industry playbook; keep the rest word for word and keep the numbered headings. Do not re-ask what the discovery call already answered: write it as a point to confirm. The app reads the questions from the headings and pre-fills the kick-off minutes with them. Replaces the kickoff_brief draft of draft_onboarding_item. You replace only your own draft that no person has changed.",
  input: z.object({ client: clientRef.describe("The client's id or code"), body_md: scriptBody.describe("The whole filled agenda, in Markdown") }),
  employees: ONBOARDING_OFFICER,
  effect: "draft",
  async run({ db, noteClient }, { client, body_md }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const parts = scriptParts("kickoff", body_md);
    const { rows } = await refusing(() =>
      db.query<{ id: string; status: string }>(`select id, status from public.ai_save_kickoff_agenda($1, $2, $3::jsonb, $4)`, [found.id, body_md, JSON.stringify(parts.sections), parts.version]),
    );
    return {
      saved: true,
      client: { code: found.code, name: found.name },
      script_id: rows[0].id,
      status: rows[0].status,
      sections: parts.sections.length,
      still_to_fill: parts.left,
      where: `Client ${found.code} → Onboarding → Kick-off agenda (/app/clients/${found.id}/onboarding)`,
      next: "A draft for the client's staff to mark ready; Meetings → Add minutes then offers it to pre-fill the kick-off minutes.",
    };
  },
});

export const callScripts = defineTool({
  name: "call_scripts",
  title: "Read a client's kick-off agenda",
  description:
    "One of your clients' kick-off agenda: its status (draft or ready), the agenda in Markdown, its questions by section (the ones the kick-off minutes follow) and the meeting it was used for. Use it to prepare the kick-off or to structure its minutes question by question. Internal: never send it to the client as it is.",
  input: z.object({ client: clientRef.describe("The client's id or code") }),
  employees: SCRIPT_READERS,
  effect: "read",
  async run({ db, noteClient }, { client }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows } = await db.query<{ id: string; kind: ScriptKind; status: string; template_version: string; body_md: string; questions: unknown; meeting_id: string | null; prepared_at: Date; ready_at: Date | null }>(
      `select id, kind, status, template_version, body_md, questions, meeting_id, prepared_at, ready_at from public.call_scripts where client_id = $1 order by created_at`,
      [found.id],
    );
    return {
      client: { code: found.code, name: found.name },
      scripts: rows.map((s) => ({
        id: s.id,
        kind: s.kind,
        status: s.status,
        template_version: s.template_version,
        body_md: s.body_md,
        questions: questionsFromRow(s.questions),
        meeting_id: s.meeting_id,
        ready_on: s.ready_at ? new Date(s.ready_at).toISOString().slice(0, 10) : null,
      })),
      note: rows.length ? "Drafts are not yet checked by staff." : "No kick-off agenda for this client yet.",
    };
  },
});
