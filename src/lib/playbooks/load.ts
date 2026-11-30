/** Industry Playbook rows (migration 20270117000004) as the Firm Wiki takes them. Pure. */
import type { WikiPlaybook } from "@/lib/wiki/firm-wiki";
import type { PlaybookRow } from "./sections";

export interface PlaybookIndustryRow {
  id: string;
  name: string;
  active: boolean;
}

type SectionFields = Pick<PlaybookRow, "industry_id" | "section" | "status" | "version" | "body_md" | "citations" | "approved_version" | "approved_body_md" | "approved_citations" | "approved_at" | "review_due">;

/** One playbook per industry that has a section, or is still offered. */
export function toWikiPlaybooks(industries: readonly PlaybookIndustryRow[], rows: readonly SectionFields[]): WikiPlaybook[] {
  return industries
    .map((i) => ({
      industry: i.name,
      active: i.active,
      sections: rows
        .filter((r) => r.industry_id === i.id)
        .map((r) => ({
          section: r.section,
          status: r.status,
          version: r.version,
          bodyMd: r.body_md,
          citations: r.citations ?? [],
          approvedVersion: r.approved_version,
          approvedBodyMd: r.approved_body_md,
          approvedCitations: r.approved_citations,
          approvedAt: r.approved_at,
          reviewDue: r.review_due,
        })),
    }))
    .filter((p) => p.active || p.sections.length > 0);
}
