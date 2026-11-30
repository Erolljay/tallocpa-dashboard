/**
 * The firm's audit-risk thresholds (docs/SECOND-MEMORY.md §12.2; migration
 * 20270116000002, public.audit_risk_thresholds) and how a value is classified against
 * one. The Audit Risk Check (build step 10) imports classify.
 *
 * Semantics: red is checked first, then amber; a level with no limit (null) never
 * fires. Direction "above": a level is reached when value > limit, or value >= limit
 * when that level is inclusive. Direction "below": value < limit, or value <= limit when
 * inclusive. Anything else is green.
 *
 * Seeded examples: benchmark_gap (amber 15 exclusive, red 30 exclusive) is amber above 15%
 * below and red only over 30% below (RMO 5-2012); sales_drop (amber 20, red 30, both
 * inclusive) is amber at 20% and red at 30% (Q95); income_tax_ratio (below, red 2
 * exclusive) is red under 2% of gross sales.
 */

export type RiskLevel = "green" | "amber" | "red";
export type ThresholdDirection = "above" | "below";
export type ThresholdUnit = "pct" | "years" | "ratio";

/** The keys seeded by the migration; step 10 reads them. */
export const THRESHOLD_KEYS = [
  "benchmark_gap",
  "sales_drop",
  "vat_drop",
  "input_vat_ratio",
  "income_tax_ratio",
  "asset_growth_with_loss",
  "years_never_audited",
  "third_party_gap",
] as const;
export type ThresholdKey = (typeof THRESHOLD_KEYS)[number];

export interface Threshold {
  direction: ThresholdDirection;
  amber: number | null;
  red: number | null;
  amberInclusive: boolean;
  redInclusive: boolean;
}

export type ThresholdRow = {
  key: string;
  label: string;
  direction: ThresholdDirection;
  amber: number | string | null;
  red: number | string | null;
  amber_inclusive: boolean;
  red_inclusive: boolean;
  unit: ThresholdUnit;
  rule_key: string;
  notes: string;
};

export const THRESHOLD_COLUMNS = "key, label, direction, amber, red, amber_inclusive, red_inclusive, unit, rule_key, notes, updated_at";

const num = (v: number | string | null): number | null => (v === null || v === "" ? null : Number(v));

/** A database row (numeric columns may come back as text) as a Threshold. */
export const toThreshold = (row: Pick<ThresholdRow, "direction" | "amber" | "red" | "amber_inclusive" | "red_inclusive">): Threshold => ({
  direction: row.direction,
  amber: num(row.amber),
  red: num(row.red),
  amberInclusive: row.amber_inclusive,
  redInclusive: row.red_inclusive,
});

function reaches(value: number, limit: number | null, inclusive: boolean, direction: ThresholdDirection): boolean {
  if (limit === null) return false;
  if (direction === "above") return inclusive ? value >= limit : value > limit;
  return inclusive ? value <= limit : value < limit;
}

/** Green, amber or red for a value against a threshold. A value that is not a finite number is refused. */
export function classify(value: number, threshold: Threshold): RiskLevel {
  if (!Number.isFinite(value)) throw new Error("classify needs a number");
  if (reaches(value, threshold.red, threshold.redInclusive, threshold.direction)) return "red";
  if (reaches(value, threshold.amber, threshold.amberInclusive, threshold.direction)) return "amber";
  return "green";
}

const UNIT_SUFFIX: Record<ThresholdUnit, string> = { pct: "%", years: " years", ratio: "" };

/** "at 20% or more", "above 75%", "below 2%", "5 years or fewer"…: when a level fires, in words. */
export function describeLimit(limit: number | null, inclusive: boolean, direction: ThresholdDirection, unit: ThresholdUnit): string {
  if (limit === null) return "Off";
  const v = `${limit}${UNIT_SUFFIX[unit]}`;
  if (direction === "above") return inclusive ? `${v} or more` : `above ${v}`;
  return inclusive ? `${v} or less` : `below ${v}`;
}

/** Parses a limit typed in the editor: blank means off; otherwise a number from 0 to the unit's maximum. */
export function parseLimit(raw: FormDataEntryValue | null, unit: ThresholdUnit): { value: number | null } | { error: string } {
  const s = typeof raw === "string" ? raw.trim().replace(/%$/, "").replace(/,/g, "") : "";
  if (s === "") return { value: null };
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: "Enter a number, or leave it blank to switch that level off." };
  const n = Number(s);
  const max = unit === "years" ? 100 : 1000;
  if (n > max) return { error: `Enter a limit between 0 and ${max}.` };
  return { value: n };
}
