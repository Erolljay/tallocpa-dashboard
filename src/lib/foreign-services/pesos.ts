/**
 * A foreign digital service in pesos (migration 20270213000002). The rate is the actual one:
 * the pesos the card or bank took, over what was paid the supplier (or that day's rate, typed). Mirrors
 * private.foreign_service_figures(); both are tested on the same cases.
 *
 * Who accounts for the VAT (RA 12023, Tax Code Sec. 114(D); RR 3-2025 Sec. 6(B)(1)):
 *   client    the supplier charged none: a client in business, VAT-registered or not,
 *             withholds 12% on top and remits it with BIR Form 1600-VT (ATC WV080) within 10
 *             days after the end of the month of withholding.
 *   supplier  the invoice already shows the 12%.
 *   none      an exempt service.
 * Amounts are centavos, or hundredths of the foreign currency.
 */
import { roundHalfAway } from "@/lib/returns/money";
import type { Centavos } from "@/lib/returns/types";

export type VatBy = "supplier" | "client" | "none";
/** Who accounted for the VAT, in lists. */
export const VAT_BY_LABEL: Record<VatBy, string> = { supplier: "Supplier", client: "Client, withheld", none: "None (exempt)" };
export interface ForeignService {
  currency: string;
  net: number;
  vat: number;
  vatBy: VatBy;
  claimVat: boolean;
  pesoPaid: Centavos | null;
  paidOn: string | null;
}

export interface PesoFigures {
  /** Pesos for one unit of the foreign currency, to four decimals. */
  rate: number;
  net: Centavos;
  vat: Centavos;
  total: Centavos;
  /** On the SLP: a VATable purchase of services, or all of it with no input VAT. */
  slp: "services" | "exempt";
}

export function pesoFigures(f: ForeignService): PesoFigures | null {
  const paid = f.net + f.vat;
  if (f.pesoPaid == null || f.pesoPaid <= 0 || paid <= 0) return null;
  const net = roundHalfAway((f.net * f.pesoPaid) / paid);
  const vat = f.vatBy === "supplier" ? f.pesoPaid - net : f.vatBy === "client" ? roundHalfAway(net * 0.12) : 0;
  return { rate: Math.round((f.pesoPaid / paid) * 10_000) / 10_000, net, vat, total: net + vat, slp: f.claimVat && f.vatBy !== "none" ? "services" : "exempt" };
}

/** The pesos for a foreign amount at a rate typed by staff; null until the rate is a number above zero. */
export function pesosAt(rate: string, foreign: number): Centavos | null {
  const n = Number(rate.replace(/,/g, "").trim() || NaN);
  return n > 0 && foreign > 0 ? roundHalfAway(foreign * n) : null;
}

/** The 10th of the month after the payment: when the withheld VAT is due on the 1600-VT. */
export function remitBy(paidOn: string): string {
  const [y, m] = paidOn.split("-").map(Number);
  return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-10`;
}

/** What the panel starts with: the figures OCR read, which on a foreign invoice are in its own currency. */
export function startFrom(fields: { vatable?: string | null; vat?: string | null; total?: string | null }, toCents: (v: string | null | undefined) => number | null): Pick<ForeignService, "net" | "vat" | "vatBy"> {
  const vat = toCents(fields.vat) ?? 0;
  const total = toCents(fields.total) ?? 0;
  const net = toCents(fields.vatable) ?? Math.max(total - vat, 0);
  return { net, vat, vatBy: vat > 0 ? "supplier" : "client" };
}
