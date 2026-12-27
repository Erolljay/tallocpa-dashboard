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
 *   tax shown as withheld     its code is the ATC (src/lib/returns/atc.ts), kept apart from
 *                             the VAT category (Owner, 27 December 2026)
 */
import { splitInclusive } from "./invoice-figures";
import type { OcrFields, ReadItem } from "@/lib/ocr/fields";
import { ATC_MASTER } from "@/lib/returns/atc";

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

/** Income tax the document itself shows as withheld, and its code (the ATC), apart from the VAT category. */
export interface Withheld {
  /** As printed; null when only the ATC was read. */
  amount: string | null;
  /** One row a code; empty when the app cannot tell which, and staff choose. */
  rows: { atc: string; name: string; tax_code_id: string; amount: string | null }[];
  /** `printed`: the ATC is on the document. `rate`: worked out from the amount withheld. `clerk`: the AI employee chose it. */
  basis: "printed" | "rate" | "clerk" | null;
  note: string | null;
}
type Net = { a: CodingAccount; code: string; amount: number | null };

const rateOf = (atc: string) => ATC_MASTER[atc]?.rate ?? null;
const atcWords = (atc: string) => `${atc} ${ATC_MASTER[atc].desc}, ${ATC_MASTER[atc].rate}%`;

/**
 * The code for tax the document shows as withheld. The ATC as printed; else the one whose
 * rate gives the amount withheld on the lines' amounts before VAT. More than one fits, or
 * none: no code, and a note says why. `payee` is who receives the income: the supplier on a
 * purchase, the client itself on a sale.
 */
export function withheldOn(f: OcrFields, coding: Pick<DocumentCoding, "tax_codes">, lines: Net[], sale: boolean, payee: "individual" | "non_individual" | null, chosen: (string | null)[] = []): Withheld | null {
  const withheld = c(f.withholding);
  const atc = (f.atc ?? "").toUpperCase().replace(/[\s-]/g, "");
  const printed = ATC_MASTER[atc] ? atc : null;
  if (!(n(withheld) > 0) && !printed) return null;
  const amount = n(withheld) > 0 ? n(withheld) : null;
  const inApp = new Map(coding.tax_codes.filter((t) => t.kind === "withholding").map((t) => [t.code, t]));
  const row = (code: string, x: number | null) => ({ atc: code, name: inApp.get(code)!.name, tax_code_id: inApp.get(code)!.id, amount: x == null ? null : money(x) });
  const none = (note: string): Withheld => ({ amount: amount == null ? null : money(amount), rows: [], basis: null, note });
  const known = lines.length > 0 && lines.every((l) => l.amount != null);
  const net = lines.reduce((t, l) => t + n(l.amount), 0);
  // Rounding by hand: within a peso, less on a small amount.
  const near = (x: number, y: number) => Math.abs(x - y) <= Math.min(100, Math.max(2, y * 0.05));

  // One code for each line (null: nothing withheld on it) → the rows, one a code, adding up to the amount shown.
  const rowsOf = (codes: (string | null)[]) => {
    const by = new Map<string, number>();
    codes.forEach((code, i) => code && by.set(code, (by.get(code) ?? 0) + (n(lines[i].amount) * rateOf(code)!) / 100));
    const out = [...by].map(([code, x]) => [code, Math.round(x)] as const);
    const sum = out.reduce((t, [, x]) => t + x, 0);
    return { out, sum, rows: () => out.map(([code, x], i) => row(code, amount == null ? null : i === out.length - 1 ? x + amount - sum : x)) };
  };

  // What the AI employee chose, for tax this document shows.
  if (chosen.some(Boolean) && lines.length === chosen.length) {
    const r = rowsOf(chosen);
    const one = r.out.length === 1;
    const fits = amount == null || (known && near(r.sum, amount));
    if (!fits && !one) return none("The codes suggested do not give the tax withheld on the document. Staff choose them.");
    return { amount: amount == null ? null : money(amount), rows: one ? [row(r.out[0][0], amount)] : r.rows(), basis: "clerk", note: fits ? null : "The rate of this code does not give the tax withheld on the document: check it." };
  }

  if (printed) {
    if (!inApp.has(printed)) return none(`The document shows ${atcWords(printed)}, which is not among the app's withholding codes yet.`);
    const checks = [
      payee && ATC_MASTER[printed].payee !== payee ? `it is for ${payee === "individual" ? "a corporation or other entity" : "an individual"}, not this payee` : null,
      amount != null && known && !near((net * rateOf(printed)!) / 100, amount) && lines.length === 1 ? `${rateOf(printed)}% of the amount before VAT is not the tax withheld` : null,
    ].filter(Boolean);
    return { amount: amount == null ? null : money(amount), rows: [row(printed, amount)], basis: "printed", note: checks.length ? `Check the code: ${checks.join("; ")}.` : null };
  }

  if (!known || !net || amount == null) return none("The amounts before VAT were not read, so staff choose the code.");
  const w = (code: string) => (payee == null ? [`WI${code}`, `WC${code}`] : [`${payee === "individual" ? "WI" : "WC"}${code}`]);
  const canBe = (l: Net): string[] => {
    // A sale does not say what the customer took it for: any of the usual codes.
    if (sale) return ["158", "160", "100", "120", "010", "011"].flatMap(w);
    const kind = withholdingKind(l.a.template_key);
    if (kind === "rent") return w("100");
    if (kind === "professional") return [...w("010"), ...w("011")];
    if (kind === "contractor") return w("120");
    return l.code === "IVAT12-S" || (!l.code.startsWith("IVAT12") && isService(l.a)) ? w("160") : w("158");
  };
  // Every line withheld on, or only some of them (tax on the labor, none on the parts).
  const each = lines.map(canBe);
  const options = [...new Set(each.flat())];
  const tries: (string | null)[][] = [
    ...options.map((o) => each.map((e) => (e.includes(o) ? o : null))),
    ...(lines.length > 1 && !sale && each.every((e) => e.length === 1) ? [each.map((e) => e[0])] : []),
  ];
  const fits = [...new Map(tries.filter((t) => t.some(Boolean) && near(rowsOf(t).sum, amount)).map((t) => [t.join(), t])).values()];
  const rate = `${Number(((amount / net) * 100).toFixed(2))}% of the amount before VAT`;
  const usable = fits.filter((t) => t.every((code) => !code || inApp.has(code)));
  if (usable.length === 1) {
    const others = [...new Set(fits.filter((t) => t !== usable[0]).flat())].filter((x): x is string => Boolean(x));
    return { amount: money(amount), rows: rowsOf(usable[0]).rows(), basis: "rate", note: `Worked out from the rate (${rate}): check it.${others.length ? ` It can also be ${others.map(atcWords).join(" or ")}, not among the app's codes yet.` : ""}` };
  }
  if (usable.length) return none(`The tax withheld is ${rate}, which fits ${[...new Set(usable.flat())].filter((x): x is string => Boolean(x)).map(atcWords).join(" or ")}. Staff choose.`);
  if (fits.length) return none(`The tax withheld is ${rate}: ${[...new Set(fits.flat())].filter((x): x is string => Boolean(x)).map(atcWords).join(" or ")}, not among the app's withholding codes yet.`);
  return none(`The tax withheld is ${rate}, which fits no usual code for what was ${sale ? "sold" : "bought"}. Staff choose.`);
}

/** For the reviewer: "₱1,000.00 withheld · WC158 Top withholding agent, goods 1%. Worked out from the rate (1% …): check it." */
export function withheldWords(w: Withheld): string {
  const peso = (x: string) => `₱${Number(x).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`;
  const codes = w.rows.map((r) => (w.rows.length > 1 && r.amount ? `${r.name} ${peso(r.amount)}` : r.name)).join(" and ") || "no code yet";
  const known = w.basis === "printed" ? " (as printed)" : "";
  return `${w.amount ? `${peso(w.amount)} withheld` : "Amount not read"} · ${codes}${known}${w.note ? `. ${w.note}` : ""}`;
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

export interface CodedDocument { lines: CodedLine[]; adds_up: boolean; issues: string[]; /** Tax the document shows as withheld; null when it shows none. */ withheld: Withheld | null }

/** Builds the lines: fills, checks and marks what the AI employee proposed. Throws CodingError on a code the document cannot take. */
export function codeDocument(input: {
  docType: string;
  fields: OcrFields;
  coding: DocumentCoding;
  accounts: CodingAccount[];
  /** The account of the client's mapping rule for this document, if one matches. */
  ruleAccount: string | null;
  proposed: ProposedLine[];
  /** The client is an individual: the payee of its own sales. */
  clientIndividual?: boolean | null;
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

  for (const p of proposed) {
    if (p.withholding_code && taxOf.get(p.withholding_code)?.kind !== "withholding") {
      throw new CodingError(`${p.withholding_code} is not one of the withholding codes: ${coding.tax_codes.filter((x) => x.kind === "withholding").map((x) => x.code).join(", ")}.`);
    }
  }
  const sale = docType === "sales_invoice";
  const payee = sale ? (input.clientIndividual == null ? null : input.clientIndividual ? "individual" : "non_individual") : f.party_kind === "individual" || f.party_kind === "non_individual" ? f.party_kind : null;
  // Tax is withheld on the amount before VAT, also for a client that keeps the VAT in its cost.
  const inCost = vatClient ? 0 : n(c(f.vat));
  const base = (x: number | null) => (x == null || !inCost || !net ? x : Math.round((x * (net - inCost)) / net));
  const withheld = withheldOn(f, coding, rows.map((r) => ({ ...r, amount: base(r.amount) })), sale, payee, rows.map((r) => r.p.withholding_code ?? null));
  // The document says what was withheld: that is the code, on the lines it fits, not a rule of thumb.
  const lineCode = (r: Net) => {
    if (!withheld) return null;
    const codes = withheld.rows.map((x) => x.atc);
    return codes.length === 1 && rows.length === 1 ? codes[0] : codes.find((x) => withholdingFor(r.a, r.code, { ...coding, top_withholding_agent: true, purchases_from_supplier: 6 }, f, r.amount).code === x) ?? null;
  };

  const usualAccount = history[0]?.account_code ?? null;
  const lines = rows.map(({ p, a, code, amount }): CodedLine => {
    const t = taxOf.get(code)!;
    const pair = history.some((h) => h.account_code === a.code && h.tax_code === code);
    const w = docType === "purchase_receipt" && !withheld ? withholdingFor(a, code, coding, f, base(amount)) : { code: null, note: null };
    const wcode = withheld ? (p.withholding_code ?? lineCode({ a, code, amount })) : (p.withholding_code ?? (w.code && taxOf.has(w.code) ? w.code : null));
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
  return { lines, adds_up: issues.length === 0, issues, withheld };
}

const BASIS_WORDS: Record<Basis, string> = { rule: "by rule", history: "as staff booked before", guess: "a guess" };

/** One line for the reviewer: "6100 Repairs and Maintenance (a guess) · Input VAT 12% (Services), a guess · 1,000.00 before VAT". */
export function lineWords(l: CodedLine, withheld = false): string {
  return [
    `${l.what ? `${l.what}: ` : ""}${l.account_code} ${l.account} (${BASIS_WORDS[l.account_basis]})`,
    `${l.tax_name} (${BASIS_WORDS[l.tax_basis]})`,
    l.amount ? `${Number(l.amount).toLocaleString("en-PH", { minimumFractionDigits: 2 })} before VAT` : null,
    l.withholding_code ? (withheld ? `tax withheld under ${l.withholding_code}` : `withhold ${l.withholding_code}, if it applies`) : null,
  ].filter(Boolean).join(" · ");
}

/** What was bought, for the clerk: "Labor | 1500.00 | service". */
export const itemWords = (items: ReadItem[]) => items.map((i) => [i.what, i.amount ?? "amount not read", i.type ?? "goods or service not clear"].join(" | "));
