/**
 * Connector tools on the Industry Playbooks (docs/SECOND-MEMORY.md §10.2, §13):
 *
 *   - industry_playbooks (read, any AI employee, Marketing included): firm reference,
 *     no client data. Approved text, and any draft waiting for the Owner, marked DRAFT.
 *   - save_playbook_draft (draft, the Research Assistant only): one section as a draft
 *     for the Owner, with its citations (public.ai_save_playbook_section_draft).
 *
 * Both start ungranted; the Owner grants each one in Settings → AI Employees.
 */
import { z } from "zod";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import type { Queryable } from "@/lib/mcp/types";
import { PLAYBOOK_SECTIONS, SECTION_LABEL, type Citation, type PlaybookSection, type PlaybookStatus } from "./sections";

export const RESEARCH_ASSISTANT = ["research_assistant"] as const;

const DRAFT_CAUTION = "DRAFT: not approved by the Owner. Do not rely on it; say so if you cite it.";

interface SectionRow extends Record<string, unknown> {
  industry: string;
  section: PlaybookSection;
  status: PlaybookStatus;
  version: number;
  body_md: string;
  citations: Citation[];
  prepared_by_name: string | null;
  approved_at: string | null;
  approved_version: number | null;
  approved_body_md: string | null;
  approved_citations: Citation[] | null;
  review_due: string | null;
  return_note: string | null;
}

/** A database refusal (bad input, not found, not allowed) as the tool's own refusal. */
async function refusing<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
    if (["22023", "P0002", "42501", "40001"].includes(code)) throw new ToolRefusal((e as Error).message);
    throw e;
  }
}

async function industryNames(db: Queryable) {
  const { rows } = await db.query<{ name: string; active: boolean }>(`select name, active from public.industries order by sort_order, name`);
  return rows;
}

export const industryPlaybooks = defineTool({
  name: "industry_playbooks",
  title: "Industry Playbooks",
  description:
    "The firm's Industry Playbooks (Retail, Service, Construction services, and more): how the industry runs, a chart-of-accounts template, best practice, tax points with their sources and a 'valid as of' date, common audit findings and documents to ask for. Without an industry: the industries and each section's status. With an industry's name: every section, the Owner's approved text and any draft waiting for the Owner (marked DRAFT). Rely only on approved text; figures always come from the books and the app, never from a playbook.",
  input: z.object({ industry: z.string().trim().max(80).optional().describe("An industry's name, e.g. Retail") }),
  employees: "all",
  effect: "read",
  async run({ db }, { industry }) {
    if (!industry) {
      const [names, { rows }] = [
        await industryNames(db),
        await db.query<{ industry: string; section: PlaybookSection; status: PlaybookStatus; approved_version: number | null; review_due: string | null }>(
          `select i.name as industry, s.section, s.status, s.approved_version, s.review_due::text as review_due
           from public.industry_playbook_sections s join public.industries i on i.id = s.industry_id`,
        ),
      ];
      return {
        industries: names.map((n) => ({
          industry: n.name,
          offered: n.active,
          sections: PLAYBOOK_SECTIONS.map((s) => {
            const r = rows.find((x) => x.industry === n.name && x.section === s);
            return { section: s, title: SECTION_LABEL[s], status: !r ? "not written" : r.status === "approved" ? "approved" : r.approved_version ? "approved, newer draft waiting" : "draft", review_due: r?.review_due ?? null };
          }),
        })),
      };
    }
    const { rows } = await db.query<SectionRow>(
      `select i.name as industry, s.section, s.status, s.version, s.body_md, s.citations, s.prepared_by_name, s.approved_at::text as approved_at,
              s.approved_version, s.approved_body_md, s.approved_citations, s.review_due::text as review_due, s.return_note
       from public.industry_playbook_sections s join public.industries i on i.id = s.industry_id
       where lower(i.name) = lower($1)`,
      [industry],
    );
    if (rows.length === 0) {
      const names = (await industryNames(db)).map((n) => n.name);
      if (!names.some((n) => n.toLowerCase() === industry.toLowerCase())) throw new ToolRefusal(`No industry "${industry}". Industries: ${names.join(", ") || "none"}.`);
    }
    return {
      industry: rows[0]?.industry ?? industry,
      sections: PLAYBOOK_SECTIONS.map((s) => {
        const r = rows.find((x) => x.section === s);
        if (!r) return { section: s, title: SECTION_LABEL[s], status: "not written", approved: null, draft: null };
        const approved = r.approved_version !== null ? { version: r.approved_version, body_md: r.approved_body_md, citations: r.approved_citations ?? [], approved_on: r.approved_at?.slice(0, 10) ?? null, review_due: r.review_due } : null;
        const draft = r.status === "draft" ? { version: r.version, body_md: r.body_md, citations: r.citations, prepared_by: r.prepared_by_name, returned_with_note: r.return_note, caution: DRAFT_CAUTION } : null;
        return { section: s, title: SECTION_LABEL[s], status: r.status, approved, draft };
      }),
    };
  },
});

const citation = z.object({
  source: z.string().trim().min(2).max(300).describe("The issuance or source, e.g. 'RR No. 3-2024, Sec. 2'"),
  url: z.string().trim().max(1000).regex(/^(https?:\/\/\S+)?$/, "An http(s) link, or empty").default("").describe("The official text, e.g. https://bir-cdn.bir.gov.ph/…"),
  valid_as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD").describe("The date you checked the source is still in force"),
});

export const savePlaybookDraft = defineTool({
  name: "save_playbook_draft",
  title: "Save a playbook section draft",
  description:
    "Save one section of an Industry Playbook as a draft for the Owner: the whole section's text in Markdown (it replaces the current text as a new version) and its citations, each with its source, the official link and a 'valid as of' date. Tax points must be cited. The Owner approves or returns it in the app; until then the approved text stays in force. Never write a client's name or figures.",
  input: z.object({
    industry: z.string().trim().min(2).max(80).describe("The industry's name, e.g. Retail"),
    section: z.enum(PLAYBOOK_SECTIONS).describe(PLAYBOOK_SECTIONS.join(", ")),
    body_md: z.string().trim().min(20).max(50000).describe("The whole section, in Markdown"),
    citations: z.array(citation).max(50).default([]),
  }),
  employees: RESEARCH_ASSISTANT,
  effect: "draft",
  async run({ db }, { industry, section, body_md, citations }) {
    const { rows } = await refusing(() =>
      db.query<{ version: number }>(`select public.ai_save_playbook_section_draft($1, $2, $3, $4::jsonb) as version`, [industry, section, body_md, JSON.stringify(citations)]),
    );
    return { saved: true, industry, section: SECTION_LABEL[section], version: rows[0].version, status: "Draft, waiting for the Owner" };
  },
});
