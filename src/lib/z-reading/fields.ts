/**
 * A POS Z-reading as OCR reads it (migration 20270113000004_z_readings.sql): the
 * standard fields of a BIR-registered machine's end-of-day reading or monthly report.
 * OCR only drafts; staff confirm every figure and the machine before it counts. Pure.
 */
import { normalizeAmount } from "@/lib/ocr/fields";
import { parsePrintedDate } from "@/lib/ocr/dates";

export const Z_AMOUNTS = [
  { key: "gross_sales", label: "Gross sales" },
  { key: "returns", label: "Returns / refunds" },
  { key: "discounts", label: "Regular discounts" },
  { key: "sc_pwd_discount", label: "SC/PWD discount" },
  { key: "voids", label: "Voids" },
  { key: "net_sales", label: "Net sales" },
  { key: "vatable_sales", label: "VATable sales" },
  { key: "vat", label: "VAT" },
  { key: "vat_exempt", label: "VAT-exempt sales" },
  { key: "zero_rated", label: "Zero-rated sales" },
] as const;
export type ZAmountKey = (typeof Z_AMOUNTS)[number]["key"];

export interface ZReading {
  report_kind: "daily" | "monthly";
  /** YYYY-MM-DD: the day of a daily reading; any day of a monthly report's month. */
  date: string | null;
  min: string | null;
  z_counter: string | null;
  amounts: Partial<Record<ZAmountKey, string | null>>;
  confidence: Partial<Record<"date" | "min" | ZAmountKey, number>>;
}

export const Z_PROMPT = `You read a Philippine POS Z-reading (end-of-day reading, or a monthly sales report) printed by a BIR-registered cash register or POS terminal. Return JSON only.

- report_kind: "daily" for one day's Z-reading; "monthly" for a report covering a month.
- date: the date of the reading (YYYY-MM-DD). For a monthly report, any date in the month covered.
- min: the Machine Identification Number (MIN) printed on the reading, exactly as printed. Not the serial number, not the permit (PTU) number.
- z_counter: the Z counter or reset counter, if printed.
- amounts, in pesos as printed (no currency sign), null when not printed:
  gross_sales (gross sales of the day), returns (returns or refunds), discounts (regular discounts, not senior citizen or PWD),
  sc_pwd_discount (senior citizen and PWD discounts together), voids (void or cancelled transactions),
  net_sales (net sales: gross less returns and regular discounts), vatable_sales, vat (VAT amount),
  vat_exempt (VAT-exempt sales), zero_rated (zero-rated sales).
- Never use the accumulated grand total (beginning or ending balance) as a day's sales.
- confidence: 0 to 1 for date, min and each amount you returned.`;

const AMOUNT_SCHEMA = { type: "STRING", nullable: true };
export const Z_SCHEMA = {
  type: "OBJECT",
  properties: {
    report_kind: { type: "STRING", enum: ["daily", "monthly"] },
    date: { type: "STRING", nullable: true },
    min: { type: "STRING", nullable: true },
    z_counter: { type: "STRING", nullable: true },
    amounts: { type: "OBJECT", properties: Object.fromEntries(Z_AMOUNTS.map((a) => [a.key, AMOUNT_SCHEMA])) },
    confidence: { type: "OBJECT", properties: Object.fromEntries(["date", "min", ...Z_AMOUNTS.map((a) => a.key)].map((k) => [k, { type: "NUMBER" }])) },
  },
  required: ["report_kind", "amounts"],
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

/** The model's reply as a ZReading: amounts normalized ("1,234.50" → "1234.50"), dates to YYYY-MM-DD, nonsense dropped. */
export function parseZReading(json: unknown): ZReading {
  const j = (json ?? {}) as Record<string, unknown>;
  const a = (j.amounts ?? {}) as Record<string, unknown>;
  const c = (j.confidence ?? {}) as Record<string, unknown>;
  const rawDate = str(j.date);
  const date = rawDate ? (/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : parsePrintedDate(rawDate)) : null;
  const confidence: ZReading["confidence"] = {};
  for (const [k, v] of Object.entries(c)) if (typeof v === "number" && v >= 0 && v <= 1) (confidence as Record<string, number>)[k] = v;
  return {
    report_kind: j.report_kind === "monthly" ? "monthly" : "daily",
    date,
    min: str(j.min)?.toUpperCase() ?? null,
    z_counter: str(j.z_counter),
    amounts: Object.fromEntries(Z_AMOUNTS.map(({ key }) => [key, normalizeAmount(str(a[key]))])),
    confidence,
  };
}

/** The client's machine for the MIN OCR read: exact, else ignoring spaces and dashes; null when none or unsure. */
export function matchMachine<T extends { min: string }>(min: string | null, machines: T[]): T | null {
  if (!min) return null;
  const k = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return machines.find((m) => m.min.toUpperCase() === min.toUpperCase()) ?? machines.find((m) => k(m.min) === k(min)) ?? null;
}
