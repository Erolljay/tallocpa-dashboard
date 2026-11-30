/**
 * Connector tool on the BIR Audit Rules library (docs/SECOND-MEMORY.md §12.1, §13.1):
 * the rule cards and the firm's audit-risk thresholds. Firm reference, no client data,
 * so any AI employee may be granted it (Marketing included); it starts ungranted.
 * Read only: cards and thresholds change only by the Owner, in the app.
 */
import { z } from "zod";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import { APPROVAL_LABEL, type Approval } from "./cards";
import { describeLimit, type ThresholdRow } from "./thresholds";

const CAUTION: Record<Approval, string | null> = {
  approved: null,
  on_hold: "ON HOLD: not approved by the Owner. Do not rely on it; say so if you cite it.",
  draft: "DRAFT: not approved by the Owner. Do not rely on it; say so if you cite it.",
};

export const auditRules = defineTool({
  name: "audit_rules",
  title: "BIR audit rules",
  description:
    "The firm's BIR Audit Rules library: one card per BIR issuance (RMOs, RRs, RMCs) with its status, source, the Owner's approval and a summary, and the firm's audit-risk thresholds (green / amber / red). Without a key: the list of cards and the thresholds. With a card's key (e.g. rmo-22-2026): that card in full, in Markdown. Rely only on approved cards. Thresholds exist to keep the books correct and explanations ready, never as targets: never suggest changing figures to avoid one.",
  input: z.object({ key: z.string().trim().max(60).regex(/^[a-z0-9-]*$/, "A card key, e.g. rmo-22-2026").optional().describe("A card's key, e.g. rmo-22-2026") }),
  employees: "all",
  effect: "read",
  async run({ db }, { key }) {
    if (key) {
      const { rows } = await db.query<{ key: string; issuance: string; title: string; date_issued: string; effectivity: string; status: string; supersedes: string[]; official_source: string; verified_against: string; approval: Approval; approved_at: string | null; approval_note: string | null; summary: string; body_md: string }>(
        `select key, issuance, title, date_issued, effectivity, status, supersedes, official_source, verified_against, approval, approved_at::text as approved_at, approval_note, summary, body_md
         from public.audit_rules where key = $1`,
        [key],
      );
      const c = rows[0];
      if (!c) throw new ToolRefusal(`No BIR audit rule card "${key}". Call audit_rules without a key for the list.`);
      return { ...c, approval: APPROVAL_LABEL[c.approval], caution: CAUTION[c.approval] };
    }
    const [{ rows: cards }, { rows: thresholds }] = [
      await db.query<{ key: string; issuance: string; date_label: string; status_label: string; verification: string; approval: Approval; summary: string }>(
        `select key, issuance, date_label, status_label, verification, approval, summary from public.audit_rules order by sort_order, key`,
      ),
      await db.query<ThresholdRow>(
        `select key, label, direction, amber::float8 as amber, red::float8 as red, amber_inclusive, red_inclusive, unit, rule_key, notes from public.audit_risk_thresholds order by sort_order, key`,
      ),
    ];
    return {
      cards: cards.map((c) => ({ ...c, approval: APPROVAL_LABEL[c.approval], caution: CAUTION[c.approval] })),
      thresholds: thresholds.map((t) => ({
        key: t.key,
        signal: t.label,
        amber: describeLimit(t.amber === null ? null : Number(t.amber), t.amber_inclusive, t.direction, t.unit),
        red: describeLimit(t.red === null ? null : Number(t.red), t.red_inclusive, t.direction, t.unit),
        rule: t.rule_key,
        notes: t.notes,
      })),
      house_rule: "A threshold is a risk signal, never a target. A gap means asking the client for the reason and the support, and recording it.",
    };
  },
});
