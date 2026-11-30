import "server-only";
import { BOOKS_LEVELS, DEPARTMENTS, RUNS_ON, STANDARD_WORKFORCE } from "@/lib/ai/workforce";
import { FEE_ITEM_COLUMNS, FEE_SCHEDULE_COLUMNS, toFeeItem, toSettings, type FeeItemRow, type FeeScheduleRow } from "@/lib/fees/schedule";
import { COA_TEMPLATES } from "@/lib/ledger/coa";
import { TEMPLATES, type TemplateCode } from "@/lib/ledger/types";
import { HOUSE_RULES, MARKETING_RULES } from "@/lib/mcp/resources";
import { BRAND_NAME, PRACTITIONER, SITE_URL, TAGLINE } from "@/lib/site/config";
import { SERVICE_GROUPS, SERVICES } from "@/lib/site/content";
import type { supabaseServer } from "@/lib/supabase/server";
import { readFirmDocs } from "./docs";
import { AUDIT_RULE_COLUMNS, toWikiAuditRule, type AuditRuleRow } from "@/lib/audit/rules";
import { THRESHOLD_COLUMNS, toThreshold, type ThresholdRow } from "@/lib/audit/thresholds";
import { toWikiPlaybooks, type PlaybookIndustryRow } from "@/lib/playbooks/load";
import type { PlaybookRow } from "@/lib/playbooks/sections";
import type { FirmWikiInput, WikiAuditThreshold, WikiDeadlineRule, WikiHoliday } from "./firm-wiki";

type Supabase = Awaited<ReturnType<typeof supabaseServer>>;

/**
 * Everything the Firm Wiki is built from. Reads with the signed-in person's own
 * session, so row-level security applies (never the service key). Firm-level
 * tables only: deadline rules, holidays, the brand's active fee schedule, and the
 * BIR audit rule cards and audit-risk thresholds, and the Industry Playbooks.
 */
export async function loadFirmWiki(supabase: Supabase, brandId: string, generatedOn: string, root = process.cwd()): Promise<FirmWikiInput> {
  const [rules, holidays, schedule, docs, auditRules, auditThresholds, industries, playbooks] = await Promise.all([
    supabase.from("deadline_rules").select("form, frequency, due, channel, efps_group, calendar_year, period_filter, effective_from, source, verified_at").is("effective_to", null).order("form").order("channel", { nullsFirst: true }).order("efps_group", { nullsFirst: true }),
    supabase.from("holidays").select("date, name, kind, source, place, rdo_codes").order("date"),
    supabase.from("fee_schedules").select(FEE_SCHEDULE_COLUMNS).eq("brand_id", brandId).eq("status", "active").maybeSingle(),
    readFirmDocs(root),
    supabase.from("audit_rules").select(AUDIT_RULE_COLUMNS).order("sort_order").order("key"),
    supabase.from("audit_risk_thresholds").select(THRESHOLD_COLUMNS).order("sort_order").order("key"),
    supabase.from("industries").select("id, name, active").order("sort_order").order("name"),
    supabase.from("industry_playbook_sections").select("industry_id, section, status, version, body_md, citations, approved_version, approved_body_md, approved_citations, approved_at, review_due"),
  ]);
  if (industries.error) throw new Error(`Reading the industries: ${industries.error.message}`);
  if (playbooks.error) throw new Error(`Reading the Industry Playbooks: ${playbooks.error.message}`);
  if (auditRules.error) throw new Error(`Reading the BIR audit rules: ${auditRules.error.message}`);
  if (auditThresholds.error) throw new Error(`Reading the audit risk thresholds: ${auditThresholds.error.message}`);
  if (rules.error) throw new Error(`Reading deadline rules: ${rules.error.message}`);
  if (holidays.error) throw new Error(`Reading holidays: ${holidays.error.message}`);
  if (schedule.error) throw new Error(`Reading the fee schedule: ${schedule.error.message}`);

  const active = schedule.data as FeeScheduleRow | null;
  let feeSchedule: FirmWikiInput["feeSchedule"] = null;
  if (active) {
    const { data, error } = await supabase.from("fee_items").select(FEE_ITEM_COLUMNS).eq("schedule_id", active.id).order("sort_order").order("code");
    if (error) throw new Error(`Reading fee items: ${error.message}`);
    feeSchedule = { name: active.name, effectiveFrom: active.effective_from, activatedAt: active.activated_at, notes: active.notes, settings: toSettings(active), items: ((data ?? []) as FeeItemRow[]).map(toFeeItem) };
  }

  return {
    generatedOn,
    houseRules: HOUSE_RULES,
    marketingRules: MARKETING_RULES,
    workforce: { departments: DEPARTMENTS, runsOn: RUNS_ON, booksLevels: BOOKS_LEVELS, employees: STANDARD_WORKFORCE },
    firm: {
      brandName: BRAND_NAME,
      tagline: TAGLINE,
      practitioner: PRACTITIONER,
      website: SITE_URL,
      services: SERVICES.map((s) => ({ name: s.name, group: SERVICE_GROUPS[s.group], summary: s.summary, includes: s.includes, forWhom: s.forWhom, notes: s.notes })),
    },
    deadlineRules: (rules.data ?? []).map(
      (r): WikiDeadlineRule => ({
        form: r.form,
        frequency: r.frequency,
        due: r.due,
        channel: r.channel,
        efpsGroup: r.efps_group,
        calendarYear: r.calendar_year,
        periodFilter: r.period_filter,
        effectiveFrom: r.effective_from,
        source: r.source,
        verifiedAt: r.verified_at,
      }),
    ),
    holidays: (holidays.data ?? []).map((h): WikiHoliday => ({ date: h.date, name: h.name, kind: h.kind, source: h.source, place: h.place, rdoCodes: h.rdo_codes })),
    feeSchedule,
    chartTemplates: (Object.keys(TEMPLATES) as TemplateCode[]).map((code) => ({ code, label: TEMPLATES[code], accounts: COA_TEMPLATES[code] })),
    auditRules: ((auditRules.data ?? []) as AuditRuleRow[]).map(toWikiAuditRule),
    auditThresholds: ((auditThresholds.data ?? []) as ThresholdRow[]).map((t): WikiAuditThreshold => {
      const th = toThreshold(t);
      return { key: t.key, label: t.label, direction: t.direction, unit: t.unit, ruleKey: t.rule_key, notes: t.notes, amber: th.amber, red: th.red, amberInclusive: th.amberInclusive, redInclusive: th.redInclusive };
    }),
    playbooks: toWikiPlaybooks((industries.data ?? []) as PlaybookIndustryRow[], (playbooks.data ?? []) as unknown as PlaybookRow[]),
    docs,
  };
}
