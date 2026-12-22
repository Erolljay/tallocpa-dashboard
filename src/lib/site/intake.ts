/**
 * The "Tell us about your business" picker on the service pages, and how /start
 * preselects its cards from it. The picker asks the quote form's first questions
 * (src/lib/funnel/quote-steps.ts) in the same words, so the visitor's answers carry
 * over card for card:
 *
 *   who      → "Who is the business registered to?" (individual, non_individual)
 *   status   → "Is the business registered with the BIR?" (current, behind, new);
 *              "new" ends the form at Business Registration, as the form itself does
 *   tax      → "What business tax do you pay?" (vat, percentage_tax, none)
 *   industry → a short editable note sent with the request, because the quote form
 *              has no industry question
 *   service  → which service page the visitor came from
 *
 * Every other service (audit, AUP, outsourcing, automation) has no package price, so
 * its page shows a simple request instead: the service and a message, sent on to
 * /start as request= and note=, where the visitor adds their contact details.
 *
 * Links made by the earlier picker (taxpayer_type=, tax=vat|pt|ewt) still preselect
 * what they can. Nothing is submitted for the visitor: these are answers they can change.
 */
import type { EwtKind } from "@/lib/fees/types";
import { SERVICES } from "./content";

export const INDUSTRIES = [
  { id: "retail", label: "Retail or trading" },
  { id: "food", label: "Food and restaurants" },
  { id: "professional", label: "Professional services" },
  { id: "construction", label: "Construction" },
  { id: "manufacturing", label: "Manufacturing" },
  { id: "real_estate", label: "Real estate" },
  { id: "online", label: "Online selling" },
  { id: "other", label: "Others" },
] as const;
export type IndustryId = (typeof INDUSTRIES)[number]["id"];

/** The quote form's "Who is the business registered to?" card. */
export const WHO_CHOICES = [
  { id: "individual", label: "Individual (sole proprietor or professional)" },
  { id: "non_individual", label: "Non-individual (corporation, OPC, partnership or non-stock)" },
] as const;
export type WhoChoice = (typeof WHO_CHOICES)[number]["id"];

/** The quote form's "Is the business registered with the BIR?" card. */
export const STATUS_CHOICES = [
  { id: "current", label: "Yes, and our filings are up to date" },
  { id: "behind", label: "Yes, but some filings are behind" },
  { id: "new", label: "Not yet" },
] as const;
export type StatusChoice = (typeof STATUS_CHOICES)[number]["id"];

/** The quote form's "What business tax do you pay?" card. */
export const TAX_CHOICES = [
  { id: "vat", label: "VAT (2550Q)" },
  { id: "percentage_tax", label: "Non-VAT: percentage tax (2551Q)" },
  { id: "none", label: "No business tax (8% income tax rate, or tax-exempt)" },
] as const;
export type TaxChoice = (typeof TAX_CHOICES)[number]["id"];

export const PICKER_SERVICES = ["tax_compliance", "bookkeeping"] as const;
export type PickerService = (typeof PICKER_SERVICES)[number];

/** The service pages priced by the quote form's packages; every other service page takes a simple request. */
export const PACKAGE_PAGES: Readonly<Record<string, PickerService>> = { "tax-compliance": "tax_compliance", bookkeeping: "bookkeeping" };

/** What a simple request can ask for: every service without a package price, then "something else". */
export const REQUEST_SERVICES: readonly { id: string; label: string }[] = [
  ...SERVICES.filter((s) => !(s.slug in PACKAGE_PAGES)).map((s) => ({ id: s.slug, label: s.name })),
  { id: "other", label: "Something else" },
];
export const requestServiceLabel = (id: string) => REQUEST_SERVICES.find((s) => s.id === id)?.label ?? null;

/** A request's message is kept to this length in the link and the lead. */
export const NOTE_MAX = 1000;

/** The /start link for a simple request (attribution is added by the CTA link). */
export function requestHref(service: string, note: string): string {
  const q = new URLSearchParams({ request: service });
  const n = note.trim().slice(0, NOTE_MAX);
  if (n) q.set("note", n);
  return `/start?${q.toString()}`;
}

type Query = Record<string, string | string[] | undefined>;
const all = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const first = (v: string | string[] | undefined) => all(v)[0] ?? "";
const known = <T extends string>(ids: readonly T[], v: string): v is T => (ids as readonly string[]).includes(v);
const ids = <T extends string>(list: readonly { id: T }[]) => list.map((c) => c.id);

export interface PickerAnswers {
  industry: IndustryId | null;
  who: WhoChoice | null;
  status: StatusChoice | null;
  tax: TaxChoice | null;
  service: PickerService | null;
}

/** The /start URL for a picker's answers (attribution is added by the CTA link). A business not yet registered has no tax to send. */
export function startHref(a: PickerAnswers): string {
  const q = new URLSearchParams();
  if (a.service) q.set("service", a.service);
  if (a.who) q.set("who", a.who);
  if (a.status) q.set("status", a.status);
  if (a.tax && a.status !== "new") q.set("tax", a.tax);
  if (a.industry) q.set("industry", a.industry);
  const qs = q.toString();
  return qs ? `/start?${qs}` : "/start";
}

export interface StartPrefill {
  who?: WhoChoice;
  status?: StatusChoice;
  tax?: TaxChoice;
  /** The withholding card's answer (src/lib/fees/types.ts EwtKind), from older picker links only. */
  ewt?: EwtKind;
  services: PickerService[];
  message?: string;
  /** A simple request: the service page it came from, and the visitor's message. */
  request?: string;
  note?: string;
}

/** Older picker links: taxpayer_type and tax=vat|pt|ewt. */
const OLD_NON_INDIVIDUAL = ["opc", "partnership", "corporation"];
const OLD_TAX: Record<string, TaxChoice> = { pt: "percentage_tax" };

/** Reads /start's query string into preselected answers for its cards; unknown values are ignored. */
export function prefillFromQuery(q: Query): StartPrefill {
  const out: StartPrefill = { services: [] };

  const request = first(q.request);
  if (requestServiceLabel(request)) {
    out.request = request;
    const note = first(q.note).trim().slice(0, NOTE_MAX);
    if (note) out.note = note;
    return out;
  }

  const who = first(q.who);
  const oldType = first(q.taxpayer_type);
  if (known(ids(WHO_CHOICES), who)) out.who = who;
  else if (oldType === "individual") out.who = "individual";
  else if (OLD_NON_INDIVIDUAL.includes(oldType)) out.who = "non_individual";

  const status = first(q.status);
  if (known(ids(STATUS_CHOICES), status)) out.status = status;

  const taxes = all(q.tax);
  if (out.status !== "new") {
    const tax = taxes.map((t) => OLD_TAX[t] ?? t).find((t): t is TaxChoice => known(ids(TAX_CHOICES), t));
    if (tax) out.tax = tax;
  }
  // Older links ticked expanded withholding; the picker cannot tell rent from suppliers, so the broader answer.
  if (taxes.includes("ewt")) out.ewt = "rental";

  const service = first(q.service);
  if (known(PICKER_SERVICES, service)) out.services.push(service);

  const industry = INDUSTRIES.find((i) => i.id === first(q.industry));
  if (industry) out.message = `Industry: ${industry.label}.`;
  return out;
}
