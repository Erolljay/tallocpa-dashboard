/**
 * The codes the Document Clerk puts on a sale or purchase (Owner, 27 December 2026;
 * docs/AUTO-APPROVAL.md): an account title, a VAT category and, where tax is withheld, a
 * withholding code on each line. The AI employee chooses; this file says which VAT
 * categories the document allows, fills the ones it left out, checks that the lines add up,
 * and works out how each code is known, so a guess is always marked as one:
 *
 *   rule      the client's mapping rule, or the only code the document allows
 *   history   what people approved for the same client and supplier
 *   guess     neither: staff decide, and it is never approved automatically
 *
 * Pure: the connector tool and the tests share it. Amounts are pesos, net of VAT once built.
 *
 * Basis:
 *   goods / services          NIRC Sec. 106 (sale of goods), Sec. 108 (sale of services)
 *   input VAT needs a VAT-registered seller's VAT invoice   NIRC Sec. 110(A), 113
 *   no VAT on it → VEP        the Owner's rule; the Books already code it so for a VAT client
 *   withholding               RR 2-98 Sec. 2.57.2 as amended by RR 11-2018 and RR 14-2018:
 *                             a top withholding agent's 1% goods / 2% services apply only
 *                             where no other rate does (rent, professionals, contractors)
 */
import { splitInclusive } from "./invoice-figures";
import type { OcrFields, ReadItem } from "@/lib/ocr/fields";

export type Basis = "rule" | "history" | "guess";
export interface CodingAccount { id: string; code: string; name: string; template_key: string | null; fs_line: string | null }
export interface CodingTaxCode { id: string; code: string; name: string; kind: string }

/** public.document_coding: what the clerk may use to code one document. */
export interface DocumentCoding {
  client_vat_registered: boolean;
  /** Null: nobody has set it for this client yet. */
  top_withholding_agent: boolean | null;
  /** Purchases from this supplier this year and last (six or more: a regular supplier). */
  purchases_from_supplier: number;
  tax_codes: CodingTaxCode[];
  /** What people approved for this supplier and client; never what was booked automatically. */
  history: { account_code: string; tax_code: string | null; times: number; last: string }[];
  corrections: unknown[];
}

/** A line as the AI employee gives it. */
export interface ProposedLine { account_code: string; tax_code?: string; amount?: number; withholding_code?: string; what?: string }

export interface CodedLine {
  account_id: string;
  account_code: string;
  account: string;
  tax_code_id: string;
  tax_code: string;
  tax_name: string;
  /** Before VAT; null when the amounts were not read. */
  amount: string | null;
  account_basis: Basis;
  tax_basis: Basis;
  withholding_code: string | null;
  withholding_note: string | null;
  what: string | null;
}

const c = (v: string | number | null | undefined) => (v == null || String(v).trim() === "" || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100));
const money = (x: number) => (x / 100).toFixed(2);
const n = (x: number | null) => x ?? 0;

/** Accounts whose purchases are services when VATable (template keys of the firm's charts). */
const SERVICE_ACCOUNTS = new Set([
  "repairs_maintenance", "rent", "professional_fees", "management_fees", "outside_services", "security_services", "janitorial", "commissions", "communication",
  "advertising", "insurance", "freight_delivery", "transportation_travel", "training", "bank_charges", "light_water", "printing_documentation",
]);

export interface VatChoice { codes: string[]; /** What to use when the clerk gives none; null: it depends on the account. */ usual: string | null; /** The document leaves no other choice. */ certain: boolean; why: string }

/** The VAT categories this document allows, and the usual one. */
export function vatChoice(docType: string, coding: Pick<DocumentCoding, "client_vat_registered">, f: OcrFields): VatChoice {
  const vat = n(c(f.vat)), exempt = n(c(f.vat_exempt)), zero = n(c(f.zero_rated));
  if (docType === "sales_invoice") {
    if (!coding.client_vat_registered) return { codes: ["NVS"], usual: "NVS", certain: true, why: "The client is not VAT-registered." };
    const codes = [...(vat ? ["OVAT12"] : []), ...(exempt ? ["VES"] : []), ...(zero ? ["ZRS"] : [])];
    return codes.length ? { codes, usual: codes[0], certain: true, why: "As the invoice shows." } : { codes: ["OVAT12", "VES", "ZRS"], usual: "VES", certain: false, why: "The invoice shows no VAT breakdown." };
  }
  if (!coding.client_vat_registered) return { codes: ["NVP", "NR", "ND"], usual: "NVP", certain: true, why: "The client is not VAT-registered: all its purchases are Non-VAT Purchases." };
  if (vat) {
    return { codes: ["IVAT12-OG", "IVAT12-S", "IVAT12-CG", ...(exempt ? ["VEP"] : []), ...(zero ? ["ZRP"] : [])], usual: null, certain: false, why: "VAT is shown: capital goods, other goods or services, by what was bought." };
  }
  if (zero && !exempt) return { codes: ["ZRP"], usual: "ZRP", certain: true, why: "The receipt shows a zero-rated amount." };
  // No VAT on it: exempt (the Owner's rule). Certain when the receipt itself says so.
  const said = f.seller_non_vat === "1" || exempt > 0;
  return {
    codes: ["VEP", ...(zero ? ["ZRP"] : []), "NR", "ND"],
    usual: "VEP",
    certain: said,
    why: said ? "The seller is not VAT-registered, or the sale is exempt: there is no VAT on it." : "No VAT is shown, but the receipt does not say the seller is non-VAT.",
  };
}

const isService = (a: Pick<CodingAccount, "template_key">) => Boolean(a.template_key && SERVICE_ACCOUNTS.has(a.template_key));
const usualInput = (a: CodingAccount) => (a.fs_line === "ppe" ? "IVAT12-CG" : isService(a) ? "IVAT12-S" : "IVAT12-OG");

/** Payments with their own rate whoever pays (as private.withholding_kind). */
export function withholdingKind(key: string | null): "rent" | "professional" | "contractor" | null {
  if (key === "rent") return "rent";
  if (key && ["professional_fees", "management_fees", "commissions"].includes(key)) return "professional";
  if (key && ["outside_services", "security_services", "janitorial"].includes(key)) return "contractor";
  return null;
}

/** The withholding code a purchase line may need, or why none is given. Never applied by itself: staff decide. */
export function withholdingFor(a: CodingAccount, taxCode: string, coding: DocumentCoding, f: OcrFields, net: number | null): { code: string | null; note: string | null } {
  const w = f.party_kind === "individual" ? "WI" : "WC";
  const kind = withholdingKind(a.template_key);
  if (kind === "rent") return { code: `${w}100`, note: "Rent: 5%, if the client must withhold on it." };
  if (kind === "professional") return { code: `${w}010`, note: `Professional fees: staff confirm the rate from the payee's sworn declaration (${w === "WI" ? "5% or 10%" : "10% or 15%"}).` };
  if (kind === "contractor") return { code: null, note: `Contractors: 2% (ATC ${w}120), which is not among the app's withholding codes yet.` };
  if (coding.top_withholding_agent === false) return { code: null, note: null };
  const due = n(net) >= 1_000_000 || coding.purchases_from_supplier >= 6;
  if (!due) return { code: null, note: null };
  if (coding.top_withholding_agent == null) return { code: null, note: "Staff have not set whether the client is a top withholding agent." };
  const service = taxCode === "IVAT12-S" || (!taxCode.startsWith("IVAT12") && isService(a));
  return service ? { code: `${w}160`, note: "Top withholding agent: 2% on services, before VAT." } : { code: `${w}158`, note: "Top withholding agent: 1% on goods, before VAT." };
}

export class CodingError extends Error {}

export interface CodedDocument { lines: CodedLine[]; adds_up: boolean; issues: string[] }

/** Builds the lines: fills, checks and marks what the AI employee proposed. Throws CodingError on a code the document cannot take. */
export function codeDocument(input: {
  docType: string;
  fields: OcrFields;
  coding: DocumentCoding;
  accounts: CodingAccount[];
  /** The account of the client's mapping rule for this document, if one matches. */
  ruleAccount: string | null;
  proposed: ProposedLine[];
}): CodedDocument {
  const { docType, fields: f, coding, accounts, ruleAccount, proposed } = input;
  const choice = vatChoice(docType, coding, f);
  const taxOf = new Map(coding.tax_codes.map((t) => [t.code, t]));
  const issues: string[] = [];
  const vatClient = coding.client_vat_registered;
  // An old Non-VAT Purchases default never teaches a VAT client's document (the Owner's rule wins).
  const history = coding.history.filter((h) => !(vatClient && h.tax_code === "NVP"));

  const vat = vatClient ? n(c(f.vat)) : 0, exempt = n(c(f.vat_exempt)), zero = n(c(f.zero_rated)), total = c(f.total);
  const discount = docType === "sales_invoice" ? n(c(f.discount)) : 0;
  let vatable = c(f.vatable);
  if (vatClient && vatable == null && vat && total != null) vatable = total + discount - vat - exempt - zero;
  const parts = n(vatable) + exempt + zero;
  // Everything before VAT, as the Books take it.
  const net = total != null ? total - vat + discount : vatClient && parts ? parts : null;
  if (vatClient && total != null && parts && Math.abs(parts - n(net)) > 1) issues.push("The VATable, exempt and zero-rated amounts and the VAT do not add up to the total.");
  // Within a peso, as the review page's own check (ocr/checks.ts).
  if (vatClient && vat && n(vatable) && Math.abs(vat - n(vatable) * 0.12) > 100) issues.push("The VAT is not 12% of the VATable amount.");
  if (f.seller_non_vat === "1" && vat && docType === "purchase_receipt") issues.push("The receipt says the seller is non-VAT but shows VAT.");
  if (net == null) issues.push("The total could not be read.");

  const rows = proposed.map((p) => {
    const a = accounts.find((x) => x.code === p.account_code);
    if (!a) throw new CodingError(`No account ${p.account_code} in this client's chart, or your books access is not Full.`);
    const seen = history.filter((h) => h.account_code === a.code && h.tax_code && choice.codes.includes(h.tax_code));
    const code = p.tax_code ?? seen[0]?.tax_code ?? choice.usual ?? usualInput(a);
    if (!choice.codes.includes(code) || !taxOf.has(code)) throw new CodingError(`Tax code ${code} cannot go on this document: use ${choice.codes.filter((x) => taxOf.has(x)).join(", ")}. ${choice.why}`);
    return { p, a, code, amount: p.amount == null ? null : Math.round(p.amount * 100) };
  });

  // One line with no amount takes the whole document, one portion at a time.
  if (rows.length === 1 && rows[0].amount == null && vatClient && [n(vatable), exempt, zero].filter(Boolean).length > 1) {
    const sale = docType === "sales_invoice";
    const main = rows[0];
    const vatCode = main.code.startsWith("IVAT12") || main.code === "OVAT12" ? main.code : sale ? "OVAT12" : usualInput(main.a);
    const portions: [number, string][] = [[n(vatable), vatCode], [exempt, sale ? "VES" : "VEP"], [zero, sale ? "ZRS" : "ZRP"]];
    rows.splice(0, 1, ...portions.filter(([x]) => x).map(([amount, code]) => ({ p: main.p, a: main.a, code, amount })));
  } else if (rows.length === 1 && rows[0].amount == null) {
    rows[0].amount = net;
  } else {
    // Amounts as printed: with VAT or before it. The document's own figures say which.
    const taxed = rows.filter((r) => r.code.startsWith("IVAT12") || r.code === "OVAT12");
    const sum = (rs: typeof rows) => rs.reduce((t, r) => t + n(r.amount), 0);
    if (rows.some((r) => r.amount == null)) issues.push("A line has no amount.");
    const near = (x: number, y: number) => Math.abs(x - y) <= 5;
    if (taxed.length && !near(sum(taxed), n(vatable))) {
      if (near(sum(taxed), n(vatable) + vat)) {
        const nets = splitInclusive(vat, taxed.map((r) => n(r.amount))).net;
        taxed.forEach((r, i) => (r.amount = nets[i]));
      } else issues.push("The lines with VAT do not add up to the VATable amount.");
    }
    if (net != null && !near(sum(rows), net) && !issues.some((x) => x.startsWith("The lines"))) issues.push("The lines do not add up to the invoice.");
    for (const [code, want, label] of [["VEP", exempt, "exempt"], ["ZRP", zero, "zero-rated"]] as const) {
      const rs = rows.filter((r) => r.code === code);
      if (want && vat && !near(sum(rs), want)) issues.push(`The ${label} lines do not add up to the ${label} amount.`);
    }
  }

  const usualAccount = history[0]?.account_code ?? null;
  const lines = rows.map(({ p, a, code, amount }): CodedLine => {
    const t = taxOf.get(code)!;
    const pair = history.some((h) => h.account_code === a.code && h.tax_code === code);
    const w = docType === "purchase_receipt" ? withholdingFor(a, code, coding, f, amount) : { code: null, note: null };
    let wcode = w.code && taxOf.has(w.code) ? w.code : null;
    if (p.withholding_code) {
      if (taxOf.get(p.withholding_code)?.kind !== "withholding") throw new CodingError(`${p.withholding_code} is not one of the withholding codes: ${coding.tax_codes.filter((x) => x.kind === "withholding").map((x) => x.code).join(", ")}.`);
      wcode = p.withholding_code;
    }
    return {
      account_id: a.id, account_code: a.code, account: a.name,
      tax_code_id: t.id, tax_code: t.code, tax_name: t.name,
      amount: amount == null ? null : money(amount),
      account_basis: a.code === ruleAccount ? "rule" : (rows.length > 1 ? pair : a.code === usualAccount) ? "history" : "guess",
      tax_basis: choice.certain && code === choice.usual ? "rule" : pair ? "history" : "guess",
      withholding_code: wcode,
      withholding_note: w.note,
      what: p.what?.trim() || null,
    };
  });
  return { lines, adds_up: issues.length === 0, issues };
}

const BASIS_WORDS: Record<Basis, string> = { rule: "by rule", history: "as staff booked before", guess: "a guess" };

/** One line for the reviewer: "6100 Repairs and Maintenance (a guess) · Input VAT 12% (Services), a guess · 1,000.00 before VAT". */
export function lineWords(l: CodedLine): string {
  return [
    `${l.what ? `${l.what}: ` : ""}${l.account_code} ${l.account} (${BASIS_WORDS[l.account_basis]})`,
    `${l.tax_name} (${BASIS_WORDS[l.tax_basis]})`,
    l.amount ? `${Number(l.amount).toLocaleString("en-PH", { minimumFractionDigits: 2 })} before VAT` : null,
    l.withholding_code ? `withhold ${l.withholding_code}, if it applies` : null,
  ].filter(Boolean).join(" · ");
}

/** What was bought, for the clerk: "Labor | 1500.00 | service". */
export const itemWords = (items: ReadItem[]) => items.map((i) => [i.what, i.amount ?? "amount not read", i.type ?? "goods or service not clear"].join(" | "));
