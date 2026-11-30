/**
 * The Owner's check of a benchmark set against its scan (open item B2; migration
 * 20270116000001): a line's figures corrected before the set is marked checked.
 * Pure: parses the correction form. The database checks again.
 */

export interface LineCorrection {
  respondents: number | null;
  modelPct: string | null;
  gpr: string | null;
  itRate: string | null;
  vatRate: string | null;
  confidence: "high" | "low";
  reason: string;
}

const RATE = /^\d{1,3}(\.\d{1,4})?$/;

/** A rate as printed (no % sign), 0–100, or blank. Kept as text so no digit is lost. */
function rateField(raw: unknown, label: string): { value: string | null } | { error: string } {
  const text = String(raw ?? "").trim().replace(/%$/, "").trim();
  if (text === "") return { value: null };
  if (!RATE.test(text) || Number(text) > 100) return { error: `${label}: enter a rate from 0 to 100 as printed, e.g. 33.70.` };
  return { value: text };
}

export function parseLineCorrection(form: FormData): { correction: LineCorrection } | { error: string } {
  const respText = String(form.get("respondents") ?? "").trim();
  if (respText !== "" && !/^\d{1,6}$/.test(respText)) return { error: "Respondents: enter a whole number." };
  const fields = [
    ["model_pct", "Model %"],
    ["gpr", "GPR"],
    ["it_rate", "IT rate"],
    ["vat_rate", "VAT rate"],
  ] as const;
  const out: Record<string, string | null> = {};
  for (const [key, label] of fields) {
    const r = rateField(form.get(key), label);
    if ("error" in r) return { error: r.error };
    out[key] = r.value;
  }
  const confidence = String(form.get("confidence") ?? "");
  if (confidence !== "high" && confidence !== "low") return { error: "Choose the confidence." };
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason) return { error: "Say what was corrected and why, e.g. checked against the scan: 3.87, not 3.81." };
  if (reason.length > 2000) return { error: "The reason is too long (2,000 characters at most)." };
  return {
    correction: {
      respondents: respText === "" ? null : Number(respText),
      modelPct: out.model_pct,
      gpr: out.gpr,
      itRate: out.it_rate,
      vatRate: out.vat_rate,
      confidence,
      reason,
    },
  };
}
