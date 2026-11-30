/**
 * The Research Assistant's draft tool on the BIR Audit Rules library (docs/SECOND-MEMORY.md
 * §12.1, §13.2): a new card, or a change to a card still in draft, for the Owner to
 * approve (public.ai_save_audit_rule_draft). Approved and on-hold cards are never
 * touched. Starts ungranted.
 */
import { z } from "zod";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import { RESEARCH_ASSISTANT } from "@/lib/playbooks/ai-tools";

export const saveAuditRuleDraft = defineTool({
  name: "save_audit_rule_draft",
  title: "Save a BIR audit rule card draft",
  description:
    "Save a BIR Audit Rules card as a draft for the Owner, from the official BIR text (bir.gov.ph / bir-cdn.bir.gov.ph): a new card, or a change to a card that is still a draft. Cards the Owner approved or put on hold are refused: tell the Owner what changed instead. The card's key is the issuance in lower case with dashes (rmo-22-2026, rr-12-1999, rmc-14-2026). verified_against starts with 'official text — <link>' only when you read the official PDF yourself; otherwise 'secondary — <sources>'.",
  input: z.object({
    key: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,60}$/, "e.g. rmo-22-2026").describe("e.g. rmo-22-2026"),
    issuance: z.string().trim().min(3).max(200).describe("e.g. RMO No. 22-2026"),
    title: z.string().trim().min(3).max(1000).describe("The issuance's own title"),
    date_issued: z.string().trim().min(4).max(100).describe("YYYY-MM-DD when known, else as written (e.g. 1999–2020)"),
    status: z.string().trim().min(3).max(500).describe("in force / amended by … / superseded by …"),
    official_source: z.string().trim().min(5).max(2000).describe("The official PDF's address"),
    verified_against: z.string().trim().min(5).max(2000).describe("'official text — <link>' or 'secondary — <sources>'"),
    summary: z.string().trim().min(10).max(1000).describe("One line for the list"),
    body_md: z.string().trim().min(50).max(200000).describe("The card in Markdown, starting with '# <issuance> — <short title>': in one paragraph, key provisions quoted with their sections, what it means for our clients, what is still to verify"),
  }),
  employees: RESEARCH_ASSISTANT,
  effect: "draft",
  async run({ db }, i) {
    try {
      const { rows } = await db.query<{ key: string }>(`select public.ai_save_audit_rule_draft($1, $2, $3, $4, $5, $6, $7, $8, $9) as key`, [
        i.key, i.issuance, i.title, i.date_issued, i.status, i.official_source, i.verified_against, i.summary, i.body_md,
      ]);
      return { saved: true, key: rows[0].key, approval: "Draft, waiting for the Owner", where: `Settings → BIR Audit Rules → ${i.issuance}` };
    } catch (e) {
      const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
      if (["22023", "42501"].includes(code)) throw new ToolRefusal((e as Error).message);
      throw e;
    }
  },
});
