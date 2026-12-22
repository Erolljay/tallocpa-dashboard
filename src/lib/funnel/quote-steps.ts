/**
 * The website quote form's questions (src/app/(platform)/start/form.tsx), one card at a
 * time, and how the answers become the fields the quote calculator and the lead read
 * (requestQuoteAction in src/app/(platform)/start/actions.ts). Pure, so it is tested
 * without a browser.
 *
 * The cards follow the Owner's 2027 packages (19 Dec 2026): who the business is, its
 * business tax, its employees and withholding, bookkeeping, and where its filings stand.
 */
import type { StartPrefill } from "@/lib/site/intake";

export type QuestionId = "who" | "status" | "tax" | "staff" | "ewt" | "books";

export interface Choice {
  value: string;
  label: string;
  hint?: string;
}

export interface Question {
  id: QuestionId;
  title: string;
  hint?: string;
  choices: Choice[];
}

export type Answers = Partial<Record<QuestionId, string>> & {
  /** Employees, when "More than 50" was picked. */
  employees?: number;
  /** Months behind, when "Some filings are behind" was picked. */
  behind?: number;
};

export const QUESTIONS: readonly Question[] = [
  {
    id: "who",
    title: "Who is the business registered to?",
    choices: [
      { value: "individual", label: "Individual", hint: "Sole proprietor or professional" },
      { value: "non_individual", label: "Non-individual", hint: "Corporation, One Person Corporation, partnership or non-stock" },
    ],
  },
  {
    id: "status",
    title: "Is the business registered with the BIR?",
    choices: [
      { value: "current", label: "Yes, and our filings are up to date" },
      { value: "behind", label: "Yes, but some filings are behind", hint: "We catch them up for you" },
      { value: "new", label: "Not yet", hint: "Business registration is a separate service" },
    ],
  },
  {
    id: "tax",
    title: "What business tax do you pay?",
    hint: "Your Certificate of Registration (BIR Form 2303) lists it.",
    choices: [
      { value: "vat", label: "VAT", hint: "Quarterly VAT return (2550Q)" },
      { value: "percentage_tax", label: "Non-VAT: percentage tax", hint: "Quarterly percentage tax return (2551Q)" },
      { value: "none", label: "No business tax", hint: "8% income tax rate, or tax-exempt" },
    ],
  },
  {
    id: "staff",
    title: "How many employees do you have?",
    hint: "Up to 10 employees are covered by the withholding price, with SSS, PhilHealth and Pag-IBIG.",
    choices: [
      { value: "0", label: "None" },
      { value: "10", label: "1 to 10" },
      { value: "30", label: "11 to 30" },
      { value: "50", label: "31 to 50" },
      { value: "more", label: "More than 50" },
    ],
  },
  {
    id: "ewt",
    title: "Do you withhold tax on payments to suppliers or for rent?",
    hint: "Expanded withholding: 0619-E, 1601-EQ and the 2307s you issue.",
    choices: [
      { value: "none", label: "No" },
      { value: "rental", label: "Yes, on rent or contractors" },
      { value: "tamp_regular", label: "Yes, we are a Top Withholding Agent" },
    ],
  },
  {
    id: "books",
    title: "Should we keep your books too?",
    hint: "Count your sales invoices, receipts, purchases and 2307s in a month.",
    choices: [
      { value: "0", label: "No, BIR returns only" },
      { value: "150", label: "Yes, up to 150 documents a month" },
      { value: "300", label: "Yes, 151 to 300 documents a month" },
      { value: "400", label: "Yes, more than 300 documents a month" },
    ],
  },
];

/** Whether an answer completes its card: "More than 50" and "behind" also need their number. */
export function answered(id: QuestionId, a: Answers): boolean {
  const v = a[id];
  if (!v) return false;
  if (id === "staff" && v === "more") return Number.isInteger(a.employees) && (a.employees ?? 0) > 50;
  if (id === "status" && v === "behind") return Number.isInteger(a.behind) && (a.behind ?? 0) >= 1 && (a.behind ?? 0) <= 120;
  return true;
}

/** The answers the website's picker already gave, as preselected cards. */
export function answersFromPrefill(p?: StartPrefill): Answers {
  const a: Answers = {};
  if (!p) return a;
  if (p.who) a.who = p.who;
  if (p.status) a.status = p.status;
  if (p.tax && p.status !== "new") a.tax = p.tax;
  if (p.ewt) a.ewt = p.ewt;
  return a;
}

/**
 * The card the form opens on: the first one the picker did not answer, so a visitor
 * coming from a service page does not click through answers they already gave (Back
 * still shows them). A business not yet registered goes straight to the contact card
 * once "who" is known, as it does when picked in the form.
 */
export function firstOpenStep(a: Answers): number {
  if (registrationOnly(a) && answered("who", a)) return QUESTIONS.length;
  const i = QUESTIONS.findIndex((q) => !answered(q.id, a));
  return i === -1 ? QUESTIONS.length : i;
}

/** The form fields requestQuoteAction reads, from the answers. */
export function fieldsFrom(a: Answers): [string, string][] {
  // Monthly packages price every non-individual the same; staff confirm the exact type.
  const taxpayerType = a.who === "non_individual" ? "corporation" : "individual";
  // Not registered yet: Business Registration only, a separate service with its own proposal.
  if (registrationOnly(a)) return [["taxpayer_type", taxpayerType], ["services", "business_registration"], ["new_business", "1"]];
  const employees = a.staff === "more" ? (a.employees ?? 51) : Number(a.staff ?? 0);
  const documents = Number(a.books ?? 0);
  const f: [string, string][] = [
    ["taxpayer_type", taxpayerType],
    ["business_tax", a.tax ?? "percentage_tax"],
    ["ewt", a.ewt ?? "none"],
    ["employees", String(employees)],
    ["documents", String(documents)],
    ["branches", "0"],
    ["behind", a.status === "behind" ? String(a.behind ?? 0) : "0"],
    ["services", "tax_compliance"],
  ];
  // The withholding price covers SSS, PhilHealth and Pag-IBIG for the employees.
  if (employees > 0) f.push(["contributions", "1"]);
  if (documents > 0) f.push(["services", "bookkeeping"]);
  return f;
}

/** "Not yet" registered: the form ends there and asks only for contact details. */
export function registrationOnly(a: Answers): boolean {
  return a.status === "new";
}

/** A Philippine mobile number: 09XXXXXXXXX or +639XXXXXXXXX, spaces and dashes allowed. */
export function validMobile(s: string): boolean {
  const d = s.replace(/[\s-]/g, "");
  return /^(09\d{9}|\+639\d{9}|639\d{9})$/.test(d);
}
