/**
 * The 2027 BIR tax calendar (/resources/bir-tax-calendar-2027): every recurring BIR filing and
 * payment deadline that falls in calendar year 2027, already moved for weekends and
 * holidays, with the legal basis for each. The evergreen /bir-filing-calendar stays
 * year-free and is built from src/lib/site/calendar.ts.
 *
 * OWNER REVIEW: checked Dec 22, 2026 against firm and news copies of the issuances
 * named below (the BIR site had no 2027 calendar yet). Watch for:
 *  - Eid'l Fitr and Eid'l Adha 2027, not yet proclaimed. When they are, add them to
 *    HOLIDAYS and the dates that land on them move by themselves.
 *  - BIR circulars that extend a deadline. Put the new date in `override` with the
 *    circular's number, the way January's DST date carries RMC 122-2026.
 *  - The BIR's 2027 guidelines for the annual income tax return (eAFS window).
 * eFPS group dates are left out on purpose (Jay, Dec 22, 2026): every date here is the
 * standard deadline for the form.
 */

export const CALENDAR_YEAR = 2027;
export const CHECKED_ON = "2026-12-22";

export type HolidayKind = "regular" | "special";

/** Proclamation No. 1427 (signed Sept 8, 2026). Eid'l Fitr and Eid'l Adha are not yet proclaimed. */
export const HOLIDAYS: { date: string; name: string; kind: HolidayKind }[] = [
  { date: "2027-01-01", name: "New Year's Day", kind: "regular" },
  { date: "2027-02-06", name: "Chinese New Year", kind: "special" },
  { date: "2027-03-25", name: "Maundy Thursday", kind: "regular" },
  { date: "2027-03-26", name: "Good Friday", kind: "regular" },
  { date: "2027-03-27", name: "Black Saturday", kind: "special" },
  { date: "2027-04-09", name: "Araw ng Kagitingan", kind: "regular" },
  { date: "2027-05-01", name: "Labor Day", kind: "regular" },
  { date: "2027-06-12", name: "Independence Day", kind: "regular" },
  { date: "2027-08-21", name: "Ninoy Aquino Day", kind: "special" },
  { date: "2027-08-30", name: "National Heroes Day", kind: "regular" },
  { date: "2027-11-01", name: "All Saints' Day", kind: "special" },
  { date: "2027-11-02", name: "All Souls' Day", kind: "special" },
  { date: "2027-11-30", name: "Bonifacio Day", kind: "regular" },
  { date: "2027-12-08", name: "Feast of the Immaculate Conception", kind: "special" },
  { date: "2027-12-24", name: "Christmas Eve", kind: "special" },
  { date: "2027-12-25", name: "Christmas Day", kind: "regular" },
  { date: "2027-12-30", name: "Rizal Day", kind: "regular" },
  { date: "2027-12-31", name: "Last Day of the Year", kind: "special" },
];

export type Category = "withholding" | "business" | "income" | "annual" | "dst";

export const CATEGORIES: Record<Category, { label: string; blurb: string }> = {
  withholding: { label: "Withholding tax", blurb: "Tax withheld from salaries and from payments to suppliers, and the certificates you give payees." },
  business: { label: "VAT and percentage tax", blurb: "The quarterly business tax return, VAT for VAT-registered businesses and percentage tax for the rest." },
  income: { label: "Income tax", blurb: "Quarterly income tax returns and the annual return for 2026." },
  annual: { label: "Year-start and annual", blurb: "Alphalists, employee certificates, books, the inventory list and e-invoicing." },
  dst: { label: "Documentary stamp tax", blurb: "DST on loans, shares, leases and other taxable documents." },
};

interface Rule {
  id: string;
  code: string;
  title: string;
  who: string;
  category: Category;
  /** The due-date rule in words. */
  rule: string;
  basis: string;
  note?: string;
  /** Each due date before any move: the date the rule gives and the period it covers. */
  dates: { due: string; period: string; override?: { date: string; by: string } }[];
}

const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (month: number, day: number, year = CALENDAR_YEAR) => `${year}-${pad(month)}-${pad(day)}`;
const QUARTER_BEFORE = ["October to December 2026", "January to March 2027", "April to June 2027", "July to September 2027"];
const QUARTER_NAME = ["fourth quarter of 2026", "first quarter of 2027", "second quarter of 2027", "third quarter of 2027"];
const prevMonth = (month: number) => (month === 1 ? "December 2026" : `${M[month - 2]} ${CALENDAR_YEAR}`);

export const RULES: Rule[] = [
  {
    id: "1601-c",
    code: "1601-C",
    title: "Monthly withholding tax on compensation",
    who: "Employers",
    category: "withholding",
    rule: "On or before the 10th of the following month. December's return is due January 15.",
    basis: "NIRC Sec. 58(A) and 81; RR 2-98 Sec. 2.58(A), as amended by RR 11-2018",
    dates: Array.from({ length: 12 }, (_, i) => ({ due: iso(i + 1, i === 0 ? 15 : 10), period: prevMonth(i + 1) })),
  },
  {
    id: "0619",
    code: "0619-E / 0619-F",
    title: "Monthly remittance of expanded and final withholding tax",
    who: "Withholding agents",
    category: "withholding",
    rule: "On or before the 10th of the following month, for the first two months of each quarter.",
    basis: "NIRC Sec. 58(A); RR 2-98, as amended by RR 11-2018",
    dates: [2, 3, 5, 6, 8, 9, 11, 12].map((m) => ({ due: iso(m, 10), period: prevMonth(m) })),
  },
  {
    id: "2307",
    code: "2307",
    title: "Certificate of creditable tax withheld, to your payees",
    who: "Withholding agents",
    category: "withholding",
    rule: "Within 20 days after the close of each quarter.",
    basis: "RR 2-98 Sec. 2.58(B), as amended",
    dates: [1, 4, 7, 10].map((m, q) => ({ due: iso(m, 20), period: QUARTER_BEFORE[q] })),
  },
  {
    id: "1601-eq",
    code: "1601-EQ / 1601-FQ",
    title: "Quarterly expanded and final withholding tax return",
    who: "Withholding agents",
    category: "withholding",
    rule: "On or before the last day of the month after the quarter. The 1601-EQ goes with the Quarterly Alphalist of Payees (QAP).",
    basis: "NIRC Sec. 58(A); RR 2-98, as amended by RR 11-2018",
    note: "Banks (1602Q) and employers that pay fringe benefits (1603Q) file on the same dates.",
    dates: [
      { due: iso(1, 31), period: QUARTER_BEFORE[0] },
      { due: iso(4, 30), period: QUARTER_BEFORE[1] },
      { due: iso(7, 31), period: QUARTER_BEFORE[2] },
      { due: iso(10, 31), period: QUARTER_BEFORE[3] },
    ],
  },
  {
    id: "2550q-2551q",
    code: "2550Q / 2551Q",
    title: "Quarterly VAT or percentage tax return",
    who: "VAT-registered businesses (2550Q) and non-VAT businesses (2551Q)",
    category: "business",
    rule: "Within 25 days after the close of each quarter. VAT filers send the Summary List of Sales and Purchases (SLSP) by the same date.",
    basis: "NIRC Sec. 114(A) and 128(A), as amended by RA 10963 (TRAIN); SLSP under RR 16-2005, as amended by RR 1-2012",
    dates: [1, 4, 7, 10].map((m, q) => ({ due: iso(m, 25), period: QUARTER_BEFORE[q] })),
  },
  {
    id: "1701q",
    code: "1701Q",
    title: "Quarterly income tax return, individuals",
    who: "Self-employed individuals and professionals, including mixed-income earners",
    category: "income",
    rule: "May 15, August 15 and November 15, for the first three quarters.",
    basis: "NIRC Sec. 74(A), as amended by RA 10963 (TRAIN)",
    dates: [5, 8, 11].map((m, q) => ({ due: iso(m, 15), period: QUARTER_BEFORE[q + 1] })),
  },
  {
    id: "1702q",
    code: "1702Q",
    title: "Quarterly income tax return, corporations",
    who: "Corporations, partnerships and one person corporations",
    category: "income",
    rule: "Within 60 days after the close of each of the first three quarters.",
    basis: "NIRC Sec. 75 and 77(B)",
    dates: [
      { due: iso(5, 30), period: QUARTER_BEFORE[1] },
      { due: iso(8, 29), period: QUARTER_BEFORE[2] },
      { due: iso(11, 29), period: QUARTER_BEFORE[3] },
    ],
  },
  {
    id: "annual-itr",
    code: "1700 / 1701 / 1701A / 1702",
    title: "Annual income tax return for 2026",
    who: "Individuals and corporations on the calendar year",
    category: "income",
    rule: "On or before April 15. Fiscal-year corporations file on the 15th day of the fourth month after their year ends.",
    basis: "NIRC Sec. 51(C)(1) and 77(B)",
    dates: [{ due: iso(4, 15), period: "Calendar year 2026" }],
  },
  {
    id: "eafs",
    code: "eAFS",
    title: "Audited financial statements and attachments to the annual return",
    who: "Annual income tax return filers who submit through eAFS",
    category: "income",
    rule: "Within 15 days after the deadline for the annual return.",
    basis: "BIR guidelines for the 2025 annual returns (RMC 20-2026). The 2027 guidelines are not out yet.",
    dates: [{ due: iso(4, 30), period: "Calendar year 2026" }],
  },
  {
    id: "1604-c-f",
    code: "1604-C / 1604-F",
    title: "Annual information returns on compensation and final withholding, with alphalists",
    who: "Employers and final withholding agents",
    category: "annual",
    rule: "On or before January 31.",
    basis: "NIRC Sec. 58(C) and 83(B); RR 2-98, as amended by RR 11-2018",
    dates: [{ due: iso(1, 31), period: "Calendar year 2026" }],
  },
  {
    id: "2316-issue",
    code: "2316",
    title: "Certificate of compensation, to each employee",
    who: "Employers",
    category: "annual",
    rule: "On or before January 31.",
    basis: "NIRC Sec. 83(A); RR 2-98 Sec. 2.83.1, as amended by RR 11-2018",
    dates: [{ due: iso(1, 31), period: "Calendar year 2026" }],
  },
  {
    id: "2316-bir",
    code: "2316",
    title: "Signed 2316 copies of substituted filers, to the BIR",
    who: "Employers",
    category: "annual",
    rule: "On or before February 28.",
    basis: "RR 2-2015, as amended by RR 11-2018",
    dates: [{ due: iso(2, 28), period: "Calendar year 2026" }],
  },
  {
    id: "1604-e",
    code: "1604-E",
    title: "Annual information return on expanded withholding, with alphalist of payees",
    who: "Withholding agents",
    category: "annual",
    rule: "On or before March 1.",
    basis: "NIRC Sec. 58(C); RR 2-98, as amended by RR 11-2018",
    dates: [{ due: iso(3, 1), period: "Calendar year 2026" }],
  },
  {
    id: "loose-leaf",
    code: "Books",
    title: "Bound loose-leaf books of accounts",
    who: "Businesses with loose-leaf books",
    category: "annual",
    rule: "Within 15 days after the end of the taxable year.",
    basis: "NIRC Sec. 232; RMC 3-2023",
    dates: [{ due: iso(1, 15), period: "Calendar year 2026" }],
  },
  {
    id: "computerized-books",
    code: "Books",
    title: "Computerized books of accounts",
    who: "Businesses with computerized books",
    category: "annual",
    rule: "Within 30 days after the end of the taxable year.",
    basis: "NIRC Sec. 232; RMC 3-2023",
    dates: [{ due: iso(1, 30), period: "Calendar year 2026" }],
  },
  {
    id: "inventory",
    code: "Inventory",
    title: "Annual inventory list",
    who: "Businesses that carry inventory",
    category: "annual",
    rule: "Within 30 days after the end of the taxable year.",
    basis: "RR V-1 Sec. 13; RMC 57-2015",
    dates: [
      {
        due: iso(1, 30),
        period: "As of December 31, 2026",
        override: {
          date: iso(1, 29),
          by: "The 30 days end on Saturday, January 30, and the BIR's weekend rule covers returns and payments, so submit by Friday, January 29",
        },
      },
    ],
  },
  {
    id: "e-invoicing",
    code: "E-invoicing",
    title: "Start issuing electronic invoices",
    who: "Taxpayers covered by RR 11-2025, as amended (not micro taxpayers)",
    category: "annual",
    rule: "Covered taxpayers have until April 30, 2027 to comply, moved from December 31, 2026.",
    basis: "NIRC Sec. 237, as amended by RA 11976 (EOPT); RR 11-2025, as amended by RR 26-2025; RMC 123-2026",
    dates: [{ due: iso(4, 30), period: "Deadline for covered taxpayers" }],
  },
  {
    id: "dst",
    code: "2000 / 2000-OT",
    title: "Documentary stamp tax return",
    who: "Parties to taxable documents (loans, shares, leases and others)",
    category: "dst",
    rule: "Within five days after the close of the month the document was made, signed or transferred.",
    basis: "NIRC Sec. 200(B), as amended by RA 10963 (TRAIN)",
    dates: Array.from({ length: 12 }, (_, i) => ({
      due: iso(i + 1, 5),
      period: prevMonth(i + 1),
      ...(i === 0 ? { override: { date: iso(1, 8), by: "RMC 122-2026 moved it from January 5 to January 8" } } : {}),
    })),
  },
];

const HOLIDAY_BY_DATE = new Map(HOLIDAYS.map((h) => [h.date, h]));
const parse = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const weekday = (date: string) => WEEKDAY[parse(date).getUTCDay()];

/** Why a date is not a working day, or null when it is one. */
export function nonWorkingReason(date: string): string | null {
  const h = HOLIDAY_BY_DATE.get(date);
  if (h) return `${h.name} (${h.kind === "regular" ? "regular holiday" : "special non-working day"})`;
  const day = parse(date).getUTCDay();
  if (day === 0 || day === 6) return WEEKDAY[day];
  return null;
}

/** The next working day on or after `date`, with the reason it moved (RMC 65-2016). */
export function rollForward(date: string): { date: string; movedBecause: string[] } {
  const movedBecause: string[] = [];
  let d = parse(date);
  for (let reason = nonWorkingReason(fmt(d)); reason; reason = nonWorkingReason(fmt(d))) {
    movedBecause.push(`${fmt(d)}: ${reason}`);
    d = new Date(d.getTime() + 86_400_000);
  }
  return { date: fmt(d), movedBecause };
}

export interface Deadline {
  key: string;
  /** The date to file or pay by, after weekend and holiday moves. */
  date: string;
  /** The date the rule gives, before any move. */
  ruleDate: string;
  code: string;
  title: string;
  who: string;
  category: Category;
  period: string;
  rule: string;
  basis: string;
  note?: string;
  /** Why the date differs from the rule's date, in plain words. */
  moved?: string;
}

const monthDay = (d: string) => `${M[parse(d).getUTCMonth()]} ${parse(d).getUTCDate()}`;

/** "October 31 is a Sunday and November 1 is All Saints' Day, so it moves to Wednesday, November 3" */
function movedText(movedBecause: string[], to: string): string {
  const parts = movedBecause.map((m) => {
    const [d, reason] = m.split(": ");
    const isWeekend = reason === "Saturday" || reason === "Sunday";
    return `${monthDay(d)} is ${isWeekend ? "a " : ""}${reason}`;
  });
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  return `${list}, so it moves to ${humanDate(to)}`;
}

function humanDate(d: string) {
  const x = parse(d);
  return `${WEEKDAY[x.getUTCDay()]}, ${M[x.getUTCMonth()]} ${x.getUTCDate()}`;
}

/** Every deadline in 2027, earliest first. */
export const DEADLINES: Deadline[] = RULES.flatMap((r) =>
  r.dates.map((d) => {
    const start = d.override?.date ?? d.due;
    const { date, movedBecause } = rollForward(start);
    const reasons: string[] = [];
    if (d.override) reasons.push(d.override.by);
    if (movedBecause.length) reasons.push(movedText(movedBecause, date));
    return {
      key: `${r.id}-${d.due}`,
      date,
      ruleDate: d.due,
      code: r.code,
      title: r.title,
      who: r.who,
      category: r.category,
      period: d.period,
      rule: r.rule,
      basis: r.basis,
      note: r.note,
      moved: reasons.length ? reasons.join(". ") : undefined,
    };
  }),
).sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));

export const MONTHS = M;

/** The deadlines in a month (1 to 12), earliest first. */
export const deadlinesInMonth = (month: number) => DEADLINES.filter((d) => parse(d.date).getUTCMonth() === month - 1);

export const dayOf = (date: string) => parse(date).getUTCDate();
export { humanDate };
