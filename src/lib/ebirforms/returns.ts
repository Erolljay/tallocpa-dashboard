/**
 * Return worksheet → eBIRForms save file, so staff open the return in eBIRForms instead of
 * typing it again (Owner, 25 December 2026). One mapping per form: worksheet lines (by key)
 * to the fields of layouts.ts. Filing stays with people: the file is a saved draft, which
 * they check, validate and submit in eBIRForms.
 *
 * The income tax returns are filed in whole pesos. As the program does, each figure entered
 * is rounded and the totals are worked out from the rounded figures, so a total can differ
 * from the worksheet's by a peso or two.
 */
import { bookIncome } from "@/lib/returns/forms/business/book-income";
import { booksCover } from "@/lib/returns/forms/business/income";
import { buildSawt } from "@/lib/returns/forms/business/sawt";
import { addMonths, docsWithin, monthEnd, quarterOf, taxableYear, tinDigits, withoutZip } from "@/lib/returns/forms/business/util";
import { applyRate } from "@/lib/returns/money";
import { eightPercentRate, graduatedIncomeTax, mcitRate } from "@/lib/returns/rates";
import type { Centavos, WorksheetContext, WorksheetResult } from "@/lib/returns/types";
import { LAYOUTS, type EbirForm } from "./layouts";
import { amount, escapeText, pesos, toPeso, writeSavefile, type EbirValues } from "./savefile";

/** Telephone and email for the return: the firm's (Settings → Brand), as on the returns it files. */
export interface EbirContact {
  phone: string | null;
  email: string | null;
}

export interface EbirFile {
  fileName: string;
  body: string;
  /** What the worksheet does not hold, to complete in eBIRForms. */
  notes: string[];
  /** The layout was checked against a file with the five-digit branch code. */
  branch5: boolean;
}

interface Mapped {
  /** The part of the file name after the TIN, e.g. "1601Cv2018-112026". */
  name: string;
  values: EbirValues;
  /** The total amount payable written in the file: it must agree with the worksheet's. */
  total: Centavos;
  notes?: string[];
  /** Tax was already remitted on an earlier filing of this return: it is an amended one. */
  amended?: boolean;
}

/** The worksheet as the mappings read it. */
interface Sheet {
  ctx: WorksheetContext;
  contact: EbirContact;
  /** A line's amount by key; refuses a worksheet without the line, rather than leave the item at zero. */
  a(key: string): Centavos;
  has(key: string): boolean;
  /** The same in whole pesos. */
  p(key: string): Centavos;
  tin: [string, string, string];
  branch: string;
  name: string;
  /** The name up to the first comma ("CRUZ" of "CRUZ, JUAN"): what page 2 of the 2550Q and of an individual's income tax returns shows. */
  shortName: string;
  address: string;
  /** The filing period's month, two digits, and year. */
  month: string;
  year: string;
  /** The taxable year's end: month, year and date. */
  yearEnd: { month: string; year: string; date: string };
  quarter: number;
}

/** The worksheet can't be turned into a file as it stands; the message is shown to staff. */
class CannotWrite extends Error {}

const yes = (v: boolean) => (v ? "true" : "false");
const sum = (xs: Centavos[]) => xs.reduce((a, b) => a + b, 0);

/** Upper case, with typographic quotes and dashes as typed on a keyboard: the program's files are in the Windows character set. */
const plain = (v: string) => v.trim().replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").toUpperCase();

function sheetOf(ctx: WorksheetContext, result: WorksheetResult, contact: EbirContact): Sheet {
  const amounts = new Map<string, Centavos>();
  for (const s of result.sections) for (const l of s.lines) amounts.set(l.key, l.amount ?? 0);
  const a = (key: string) => {
    const c = amounts.get(key);
    if (c == null) throw new CannotWrite("This worksheet was saved in an older layout, so its eBIRForms file cannot be made.");
    return c;
  };
  const digits = tinDigits(ctx.client.tin);
  const name = plain(ctx.client.name);
  const end = taxableYear(ctx.filing.periodStart, ctx.client.fiscalYearEndMonth).end;
  return {
    ctx,
    contact,
    a,
    has: (key) => amounts.has(key),
    p: (key) => toPeso(a(key)),
    tin: [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 9)],
    branch: digits.slice(9).padStart(5, "0"),
    name,
    shortName: name.split(",")[0].trim(),
    address: plain(withoutZip(ctx.client.registeredAddress ?? "", ctx.client.zipCode ?? "")),
    month: ctx.filing.periodStart.slice(5, 7),
    year: ctx.filing.periodStart.slice(0, 4),
    yearEnd: { month: end.slice(5, 7), year: end.slice(0, 4), date: end },
    quarter: quarterOf(ctx),
  };
}

/** TIN boxes named `<stem>1` to `<stem>3` and the branch code. */
const tinFields = (s: Sheet, stem: string, branch: string): EbirValues => ({ [`${stem}1`]: s.tin[0], [`${stem}2`]: s.tin[1], [`${stem}3`]: s.tin[2], [branch]: s.branch });
/** The 2nd page's heading: TIN and name, the name unescaped. */
const pageFields = (s: Sheet, name: string): EbirValues => ({ ...tinFields(s, "~txtPg2TIN", "~txtPg2BranchCode"), "~txtPg2TaxpayerName": name });
/** Four radio buttons or fewer, one of them on. */
const oneOf = (stem: string, count: number, on: number): EbirValues => Object.fromEntries(Array.from({ length: count }, (_, i) => [`${stem}${i + 1}`, yes(i + 1 === on)]));

const NOTE_BUSINESS = "Line of business";

// ── Withholding on compensation ────────────────────────────

function map1601C(s: Sheet): Mapped {
  const lines: [number, string][] = [
    [14, "total_compensation"], [15, "statutory_minimum_wage"], [16, "mwe_other_pay"], [17, "thirteenth_month"], [18, "de_minimis"], [19, "contributions"], [20, "other_non_taxable"],
    [21, "total_non_taxable"], [22, "total_taxable"], [23, "not_subject"], [24, "net_taxable"], [25, "taxes_withheld"], [26, "adjustment"], [27, "for_remittance"], [28, "previously_remitted"],
    [29, "other_remittances"], [30, "total_remittances"], [31, "tax_still_due"], [32, "surcharge"], [33, "interest"], [34, "compromise"], [35, "total_penalties"], [36, "total_amount_due"],
  ];
  const withheld = s.a("taxes_withheld") > 0;
  const notes = [NOTE_BUSINESS];
  if (s.a("adjustment") !== 0) notes.push("Schedule 1, for the adjustment on item 26");
  if (s.a("other_non_taxable") !== 0) notes.push("What the other non-taxable compensation is (item 20)");
  if (s.a("other_remittances") !== 0) notes.push("What the other remittances are (item 29)");
  return {
    name: `1601Cv2018-${s.month}${s.year}`,
    total: s.a("total_amount_due"),
    amended: s.a("previously_remitted") > 0,
    notes,
    values: {
      "~txtMonth": s.month,
      "~txtYear": s.year,
      ...oneOf("~TaxWithheld_", 2, withheld ? 1 : 2),
      ...tinFields(s, "~txtTIN", "~txtBranchCode"),
      "~txtRDOCode": s.ctx.client.rdoCode ?? "",
      "~txtTaxpayerName": escapeText(s.name),
      "~txtAddress": escapeText(s.address),
      "~txtZipCode": s.ctx.client.zipCode ?? "",
      "~txtTelNum": s.contact.phone ?? "",
      "~CatAgent_P": "true",
      "~CatAgent_G": "false",
      txtEmail: s.contact.email ?? "",
      "~SpecialTax_1": "false",
      "~SpecialTax_2": "true",
      ...Object.fromEntries(lines.map(([n, key]) => [`~txtTax${n}`, amount(s.a(key))])),
      ...pageFields(s, s.name),
    },
  };
}

function map1604C(s: Sheet, result: WorksheetResult): Mapped {
  const months = result.schedules.find((x) => x.columns.some((c) => c.key === "month") && x.columns.some((c) => c.key === "adjustment"))?.rows ?? [];
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const values: EbirValues = {
    "~txtYear": s.year,
    "~tinA": s.tin[0],
    "~tinB": s.tin[1],
    "~tinC": s.tin[2],
    "~branchCode": s.branch,
    "~rdoCode": s.ctx.client.rdoCode ?? "",
    "~registeredName": escapeText(s.name),
    "~registeredAddress": escapeText(s.address),
    "~zipCode": s.ctx.client.zipCode ?? "",
    "~categoryAgent_1": "true",
    "~categoryAgent_2": "false",
    "~topAgent_1": "false",
    "~topAgent_2": "true",
    "~telephoneNumber": s.contact.phone ?? "",
    txtEmail: s.contact.email ?? "",
    "~releasedOfFunds_1": "false",
    "~releasedOfFunds_2": "true",
  };
  months.forEach((m, i) => {
    values[`~txtSched1TaxWheld${i + 1}`] = amount(num(m.withheld));
    values[`~txtSched1Adj${i + 1}`] = amount(num(m.adjustment));
    values[`~txtSched1TotalAmt${i + 1}`] = amount(num(m.total));
  });
  values["~txtSched1TaxWheldTotal"] = amount(sum(months.map((m) => num(m.withheld))));
  values["~txtSched1AdjTotal"] = amount(sum(months.map((m) => num(m.adjustment))));
  values["~txtSched1Total"] = amount(sum(months.map((m) => num(m.total))));
  const remitted = months.some((m) => num(m.total) !== 0);
  return {
    name: `1604C-${s.year}`,
    total: sum(months.map((m) => num(m.total))),
    notes: [...(remitted ? ["Date, bank and TRA/eROR/eAR number of each month's 1601-C, and any penalties"] : []), "Whether the client is a top withholding agent, and any year-end refund released"],
    values,
  };
}

// ── Expanded withholding ───────────────────────────────────

function map0619E(s: Sheet): Mapped {
  const due = addMonths(`${s.year}-${s.month}`, 1);
  const lines: [string, string][] = [["14", "amount_of_remittance"], ["15", "previously_remitted"], ["16", "net_remittance"], ["17A", "surcharge"], ["17B", "interest"], ["17C", "compromise"], ["17D", "total_penalties"], ["18", "total_remittance"]];
  return {
    name: `0619E-${s.month}${s.year}`,
    total: s.a("total_remittance"),
    amended: s.a("previously_remitted") > 0,
    notes: [NOTE_BUSINESS],
    values: {
      "~txtMonth": s.month,
      "~txtYear": s.year,
      "~txtDueMonth": due.slice(5, 7),
      "~txtDueDay": "10",
      "~txtDueYear": due.slice(0, 4),
      "~optWithheld:Y": yes(s.a("amount_of_remittance") > 0),
      "~optWithheld:N": yes(s.a("amount_of_remittance") <= 0),
      ...tinFields(s, "~txtTIN", "~txtBranchCode"),
      "~txtRDOCode": s.ctx.client.rdoCode ?? "",
      "~txtTaxpayerName": escapeText(s.name),
      "~txtAddress": escapeText(s.address),
      "~txtZipCode": s.ctx.client.zipCode ?? "",
      "~txtTelNum": s.contact.phone ?? "",
      "~optCategory:P": "true",
      "~optCategory:G": "false",
      txtEmail: s.contact.email ?? "",
      ...Object.fromEntries(lines.map(([n, key]) => [`~txtTax${n}`, amount(s.a(key))])),
    },
  };
}

/** The ATC tick boxes seen on filed returns; the program numbers its whole list, which we do not have. */
const ATC_BOX_1601EQ: Record<string, number> = { WI158: 33, WC100: 68, WC158: 78 };

function map1601EQ(s: Sheet, result: WorksheetResult): Mapped {
  const rows = result.schedules.find((x) => x.columns.some((c) => c.key === "atc") && x.columns.some((c) => c.key === "count"))?.rows ?? [];
  const values: EbirValues = {
    "~txtYear": s.year,
    ...oneOf("~optQuarter:", 4, s.quarter),
    "~optWithheld:Y": yes(s.a("total_taxes_withheld") > 0),
    "~optWithheld:N": yes(s.a("total_taxes_withheld") <= 0),
    ...tinFields(s, "~txtTIN", "~txtBranchCode"),
    "~txtRDOCode": s.ctx.client.rdoCode ?? "",
    "~txtTaxpayerName": escapeText(s.name),
    "~txtAddress": escapeText(s.address),
    "~txtZipCode": s.ctx.client.zipCode ?? "",
    "~txtTelNum": s.contact.phone ?? "",
    "~optCategory:P": "true",
    "~optCategory:G": "false",
    txtEmail: s.contact.email ?? "",
  };
  const notes = [NOTE_BUSINESS];
  rows.slice(0, 6).forEach((r, i) => {
    const rate = Number(String(r.rate ?? "").replace("%", ""));
    values[`~txtAtcCd${i + 1}`] = String(r.atc ?? "");
    values[`~txtTaxBase${i + 1}`] = amount(Number(r.base ?? 0));
    values[`~txtTaxRate${i + 1}`] = Number.isFinite(rate) ? rate.toFixed(1) : "";
    values[`~txtTaxbeWithHeld${i + 1}`] = amount(Number(r.withheld ?? 0));
    const box = ATC_BOX_1601EQ[String(r.atc)];
    if (box) values[`AtcCode${box}`] = "true";
  });
  if (rows.some((r) => !ATC_BOX_1601EQ[String(r.atc)])) notes.push("The ATC list: tick the ATCs again if the program does not show them");
  if (rows.length > 6) notes.push(`The ATCs after the sixth (${rows.slice(6).map((r) => r.atc).join(", ")})`);
  if (s.a("other_payments") > 0) notes.push(`Other payments of ${amount(s.a("other_payments"))}: this version of the form has no item for them, so they are not deducted in the file`);
  // The program's form numbers its items one lower than the worksheet from the total remittances on: it has no "Other payments".
  const remitted = s.a("remitted_month1") + s.a("remitted_month2") + s.a("previously_filed") + s.a("prior_over_remittance");
  const due = s.a("total_taxes_withheld") - remitted;
  Object.assign(values, {
    "~txtTax19": amount(s.a("total_taxes_withheld")),
    "~txtTax20": amount(s.a("remitted_month1")),
    "~txtTax21": amount(s.a("remitted_month2")),
    "~txtTax22": amount(s.a("previously_filed")),
    "~txtTax23": amount(s.a("prior_over_remittance")),
    "~txtTax24": amount(remitted),
    "~txtTax25": amount(due),
    "~txtTax26": amount(s.a("surcharge")),
    "~txtTax27": amount(s.a("interest")),
    "~txtTax28": amount(s.a("compromise")),
    "~txtTax29": amount(s.a("total_penalties")),
    "~txtTax30": amount(due + s.a("total_penalties")),
  });
  if (due < 0) notes.push("What to do with the over-remittance (refund, tax credit certificate or carry over)");
  return { name: `1601EQ-${s.year}Q${s.quarter}`, total: due + s.a("total_penalties") - s.a("other_payments"), amended: s.a("previously_filed") > 0, values, notes };
}

// ── Business taxes ─────────────────────────────────────────

function map2551Q(s: Sheet, result: WorksheetResult): Mapped {
  const rows = result.schedules.find((x) => x.columns.some((c) => c.key === "taxable") && x.columns.some((c) => c.key === "due"))?.rows ?? [];
  const lines: [number, string][] = [
    [14, "total_tax_due"], [15, "creditable_pt_withheld"], [16, "amended_tax_paid"], [17, "other_credits"], [18, "total_credits"], [19, "tax_still_payable"],
    [20, "surcharge"], [21, "interest"], [22, "compromise"], [23, "total_penalties"], [24, "total_amount_payable"],
  ];
  const calendar = s.yearEnd.month === "12";
  const values: EbirValues = {
    "~forThe_1": yes(calendar),
    "~forThe_2": yes(!calendar),
    "~rtnMonth": s.yearEnd.month,
    "~txtYear": s.yearEnd.year,
    ...oneOf("~qtr_", 4, s.quarter),
    ...tinFields(s, "~txtTIN", "~txtBranchCode"),
    "~txtRDOCode": s.ctx.client.rdoCode ?? "",
    "~registeredName": escapeText(s.name),
    "~registeredAddress": escapeText(s.address),
    "~zipCode": s.ctx.client.zipCode ?? "",
    "~telNo": s.contact.phone ?? "",
    txtEmail: s.contact.email ?? "",
    "~taxTreaty_1": "false",
    "~taxTreaty_2": "true",
    // Item 13, asked at the first quarter only.
    "~taxRate1": yes(s.quarter === 1),
    "~taxRate2": "false",
    ...Object.fromEntries(lines.map(([n, key]) => [`~txt${n}`, amount(s.a(key))])),
    ...pageFields(s, s.name),
    txtTotalSched1: amount(s.a("total_tax_due")),
  };
  rows.slice(0, 6).forEach((r, i) => {
    values[`drpATC${i + 1}`] = "1"; // PT010, the first ATC in the program's list
    values[`txtATCAmt${i + 1}`] = amount(Number(r.taxable ?? 0));
    values[`txtATCRate${i + 1}`] = Number(String(r.rate ?? "0").replace("%", "")).toFixed(1);
    values[`txtATCDue${i + 1}`] = amount(Number(r.due ?? 0));
  });
  const notes: string[] = [];
  if (s.a("other_credits") > 0) {
    values["~txt17Specify"] = "PREVIOUS QUARTER OVERPAYMENT / OTHER CREDITS".replace(/ /g, "%20");
    notes.push("The wording of the other tax credit on item 17");
  }
  if (s.a("total_amount_payable") < 0) notes.push("What to do with the overpayment (refund or tax credit certificate)");
  return { name: `2551Qv2018-${s.yearEnd.month}${s.yearEnd.year}Q${s.quarter}`, total: s.a("total_amount_payable"), amended: s.a("amended_tax_paid") > 0, values, notes };
}

/** "2026-07-01" → "7/01/2026", as the program writes the 2550Q's period. */
const shortDate = (iso: string) => `${Number(iso.slice(5, 7))}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

function map2550Q(s: Sheet, today: string): Mapped {
  const calendar = s.yearEnd.month === "12";
  const lines: [string, string][] = [
    ["excessInputTax", "net_vat_payable_part2"], ["creditableVat", "creditable_vat_withheld"], ["advVatPayment", "advance_vat_payments"], ["vatPaidReturn", "amended_vat_paid"], ["otherCreditsNo19", "other_credits"],
    ["totalTaxCredits", "total_credits"], ["excessCredits", "tax_still_payable"], ["surcharge", "surcharge"], ["interest", "interest"], ["compromise", "compromise"], ["penalties", "total_penalties"], ["totalPayable", "total_amount_payable"],
    ["vatableSales", "vatable_sales"], ["outputVatSales", "output_tax"], ["zeroRatedSales", "zero_rated_sales"], ["exemptSales", "exempt_sales"], ["totalSales", "total_sales"], ["outputTaxDue", "total_output_tax"],
    ["lessOutputVat", "output_vat_uncollected"], ["addOutputVat", "output_vat_recovered"], ["totalAdjOutput", "adjusted_output_tax"],
    ["inputTaxCarried", "input_tax_carried_over"], ["inputTaxDeferred", "input_tax_deferred_prior"], ["transitionalInputTax", "transitional_input_tax"], ["presumptiveInputTax", "presumptive_input_tax"], ["otherSpecify42", "other_input_tax"], ["total43", "total_prior_input_tax"],
    ["domesticPurchase", "domestic_purchases"], ["domesticInputTax", "domestic_purchases_input_tax"], ["totalCurPurchase", "total_current_purchases"], ["totalCurInputTax", "total_current_input_tax"], ["totalAvailInputTax", "total_available_input_tax"],
    ["importCapitalInputTax", "input_tax_deferred_next"], ["inputTaxAttr", "input_tax_exempt_sales"], ["vatRefund", "vat_refund_tcc"], ["inputVatUnpaid", "input_vat_unpaid_payables"], ["otherSpecify56", "other_input_deductions"], ["totalDeductions", "total_input_deductions"],
    ["addInputVat", "input_vat_settled_payables"], ["adjDeductions", "adjusted_input_deductions"], ["totalAllowInputTax", "total_allowable_input_tax"], ["netVatPayable", "net_vat_payable"], ["sched2TotalSales", "total_sales"],
    // Item 45: on the worksheet only when there is one.
    ...(s.has("nonresident_services") ? ([["servicesPurchase", "nonresident_services"], ["serviceInputTax", "nonresident_services_input_tax"]] satisfies [string, string][]) : []),
  ];
  const notes = ["Taxpayer classification (micro, small, medium or large)"];
  if (s.a("creditable_vat_withheld") > 0) notes.push("Schedule 3, the withholding agents behind item 16");
  if (s.a("exempt_purchases") > 0) notes.push("Item 48 holds the VAT-exempt purchases too, since item 49 is for importations: move any exempt importation there");
  if (s.a("input_tax_exempt_sales") > 0) notes.push("Schedule 2, for the input tax on exempt sales (item 53)");
  if (s.a("input_tax_deferred_prior") + s.a("input_tax_deferred_next") > 0) notes.push("Schedule 1, for the deferred input tax on capital goods");
  if (s.a("other_credits") + s.a("other_input_tax") + s.a("other_input_deductions") > 0) notes.push("What the “others” on items 19, 42 and 56 are");
  return {
    name: `2550Qv2024-${s.yearEnd.month}${s.yearEnd.year}Q${s.quarter}`,
    total: s.a("total_amount_payable"),
    amended: s.a("amended_vat_paid") > 0,
    notes,
    values: {
      "~calendarNo1": yes(calendar),
      "~fiscalNo1": yes(!calendar),
      "~selectedMonthNo2": s.yearEnd.month,
      "~txtYearNo2": s.yearEnd.year,
      ...oneOf("~OptQuarter", 4, s.quarter),
      "~RtnPeriodFromNo4": shortDate(s.ctx.filing.periodStart),
      "~RtnPeriodToNo4": shortDate(s.ctx.filing.periodEnd),
      ...tinFields(s, "~txtTIN", "~branchCode"),
      "~txtRDOCode": s.ctx.client.rdoCode ?? "",
      "~taxpayerName": escapeText(s.name),
      "~taxpayerAddress": escapeText(s.address),
      "~taxpayerZip": s.ctx.client.zipCode ?? "",
      "~taxpayerContactNumber": s.contact.phone ?? "",
      "~taxpayerEmailAddress": s.contact.email ?? "",
      ...oneOf("~taxPayerClassification", 4, 0),
      "~internationalTreatyYn": "false",
      "~specialRateYn": "true",
      ...tinFields(s, "~txtPg2TIN", "~txtPg2BranchCode"),
      "~Pg2TaxPayer": s.shortName,
      ...Object.fromEntries(lines.map(([f, key]) => [`~${f}`, amount(s.a(key))])),
      "~domesticPurchaseNoTax": amount(s.a("zero_rated_purchases") + s.a("exempt_purchases")),
      dateFiled: today.replace(/-/g, "/"),
    },
  };
}

// ── Income tax, quarterly ──────────────────────────────────

/** Amounts on the taxpayer's own column ("A"), in whole pesos. */
const column = (stem: string, rows: Record<string, Centavos>): EbirValues => Object.fromEntries(Object.entries(rows).map(([n, c]) => [`${stem}${n}A`, amount(c)]));

const NOTE_INDIVIDUAL = "Business or profession, and its ATC";
const NOTE_PERSON = "Birth date and citizenship";

function map1701Q(s: Sheet): Mapped {
  const eight = s.has("tax_due_8pct");
  const osd = s.has("osd");
  const rows: Record<string, Centavos> = {};
  let tax: Centavos;
  if (eight) {
    rows[47] = s.p("sales");
    rows[48] = s.p("non_operating_income");
    rows[49] = rows[47] + rows[48];
    rows[50] = s.p("previous_quarters_income");
    rows[51] = rows[49] + rows[50];
    rows[52] = s.p("allowable_reduction");
    rows[53] = rows[51] - rows[52];
    tax = rows[54] = toPeso(applyRate(Math.max(0, rows[53]), eightPercentRate(s.yearEnd.date)));
  } else {
    rows[36] = s.p("sales");
    rows[37] = s.p("cost_of_sales");
    rows[38] = rows[36] - rows[37];
    rows[39] = osd ? 0 : s.p("itemized_deductions");
    rows[40] = osd ? s.p("osd") : 0;
    rows[41] = rows[38] - rows[39] - rows[40];
    rows[42] = s.p("previous_quarters_income");
    rows[43] = s.p("non_operating_income");
    rows[44] = s.p("gpp_share");
    rows[45] = rows[41] + rows[42] + rows[43] + rows[44];
    tax = rows[46] = toPeso(graduatedIncomeTax(rows[45], s.yearEnd.date));
  }
  ["prior_year_excess_credit", "prior_tax_payments", "cwt_previous_quarters", "cwt_this_quarter", "amended_tax_paid", "foreign_tax_credits", "other_credits"].forEach((k, i) => (rows[55 + i] = s.p(k)));
  rows[62] = sum([55, 56, 57, 58, 59, 60, 61].map((n) => rows[n]));
  rows[63] = tax - rows[62];
  ["surcharge", "interest", "compromise"].forEach((k, i) => (rows[64 + i] = s.p(k)));
  rows[67] = rows[64] + rows[65] + rows[66];
  rows[68] = rows[63] + rows[67];
  Object.assign(rows, { 26: tax, 27: rows[62], 28: rows[63], 29: rows[67], 30: rows[68] });
  const notes = [NOTE_INDIVIDUAL, NOTE_PERSON, NOTE_BUSINESS];
  const values: EbirValues = {
    "~txtYear": s.yearEnd.year,
    ...oneOf("~DateQuarter_", 3, s.quarter),
    ...tinFields(s, "~txtTIN", "~txtBranchCode"),
    "~txtRDOCode": s.ctx.client.rdoCode ?? "",
    ...oneOf("~optType_", 4, 0),
    ...oneOf("~optATC_", 6, 0),
    "~txtTaxpayerName": escapeText(s.name),
    "~txtAddress": escapeText(s.address),
    "~txtZipCode": s.ctx.client.zipCode ?? "",
    txtEmail: s.contact.email ?? "",
    "~optForeignTaxCredits_1": yes(rows[60] > 0),
    "~optForeignTaxCredits_2": yes(rows[60] <= 0),
    "~optTaxRate_1": yes(!eight),
    "~optTaxRate_2": yes(eight),
    "~optMethodOfDeduction:_1": yes(!eight && !osd),
    "~optMethodOfDeduction:_2": yes(osd),
    ...pageFields(s, s.shortName),
    ...column("~txt", rows),
    "~txt31": amount(rows[68]),
    "~txtTelno": s.contact.phone ?? "",
  };
  if (rows[43]) values["~txt43Desc"] = escapeText("NON-OPERATING INCOME");
  if (rows[61]) values["~txt61Desc"] = escapeText("OTHER TAX CREDITS");
  if (rows[48] || rows[43] || rows[61]) notes.push("The wording of the other income or credits (items 43, 48 and 61)");
  return { name: `1701Qv2018-${s.yearEnd.year}Q${s.quarter}`, total: rows[68], amended: rows[59] > 0, values, notes };
}

function map1702Q(s: Sheet, result: WorksheetResult): Mapped {
  const rate = rateOf(result, "income_tax_rate");
  const s2: Centavos[] = [0];
  s2[1] = s.p("sales");
  s2[2] = s.p("cost_of_sales");
  s2[3] = s2[1] - s2[2];
  s2[4] = s.p("non_operating_income");
  s2[5] = s2[3] + s2[4];
  s2[6] = s.p("deductions");
  s2[7] = s2[5] - s2[6];
  s2[8] = s.p("previous_quarters_income");
  s2[9] = s2[7] + s2[8];
  s2[11] = toPeso(applyRate(Math.max(0, s2[9]), rate));
  const mcitApplies = s.a("mcit_computed") > 0;
  const notes = [NOTE_BUSINESS];
  const values: EbirValues = {};
  // Schedule 3: the gross income of each quarter to date.
  const s3: Centavos[] = [0, 0, 0, 0];
  if (mcitApplies) {
    const earlier = [1, 2].filter((q) => q < s.quarter).map((q) => s.ctx.priorFigures[`1702Q@${addMonths(s.ctx.filing.periodStart, -3 * (s.quarter - q))}`]?.total_gross_income);
    const before = s.a("mcit_gross_income") - s.a("total_gross_income");
    if (s.quarter === 2) s3[1] = toPeso(before);
    else if (s.quarter === 3 && earlier.every((x) => x != null) && sum(earlier as Centavos[]) === before) earlier.forEach((x, i) => (s3[i + 1] = toPeso(x as Centavos)));
    else if (s.quarter === 3) {
      s3[1] = toPeso(before);
      notes.push("Schedule 3: the first two quarters' gross income is together on item 1; split it between items 1 and 2");
    }
    s3[s.quarter] = s2[5];
  }
  const s3total = s3[1] + s3[2] + s3[3];
  const mcitPct = mcitRate(s.yearEnd.date);
  s2[12] = mcitApplies ? toPeso(applyRate(Math.max(0, s3total), mcitPct)) : 0;
  s2[13] = Math.max(s2[11], s2[12]);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13]) values[`~Sched2:txtTax${n}`] = amount(s2[n]);
  values["~Sched2:txtTax10"] = rate.toFixed(2);
  if (mcitApplies) {
    [1, 2, 3].forEach((n) => (values[`~Sched3:txtTax${n}`] = amount(s3[n])));
    values["~Sched3:txtTax4"] = amount(s3total);
    values["~Sched3:txtTax5"] = mcitPct.toFixed(2);
    values["~Sched3:txtTax6"] = amount(s2[12]);
  }
  const credits = ["prior_year_excess_credit", "prior_regular_payments", "prior_mcit_payments", "cwt_previous_quarters", "cwt_this_quarter", "amended_tax_paid"].map((k) => s.p(k));
  credits.forEach((c, i) => (values[`~Sched4:txtTax${i + 1}`] = amount(c)));
  const other = s.p("other_credits");
  if (other) {
    values["~Sched4:txtOthrTxCrdts0"] = escapeText("OTHER TAX CREDITS");
    values["~Sched4:txtOthrTxCrdtAmnt0"] = amount(other);
    notes.push("The wording of the other tax credits in Schedule 4");
  }
  const totalCredits = sum(credits) + other;
  values["~Sched4:txtTax7"] = amount(totalCredits);
  const carry = s2[11] >= s2[12] ? Math.min(s.p("mcit_carryforward"), s2[13]) : 0;
  const due = s2[13] - carry;
  const pen = ["surcharge", "interest", "compromise"].map((k) => s.p(k));
  const net = due - totalCredits;
  const part2: Record<number, Centavos> = { 14: s2[13], 15: carry, 16: due, 17: 0, 18: due, 19: totalCredits, 20: net, 21: pen[0], 22: pen[1], 23: pen[2], 24: sum(pen), 25: net + sum(pen) };
  for (const [n, c] of Object.entries(part2)) values[`~txtTax${n}`] = amount(c);
  const osd = /optional standard deduction/i.test(labelOf(result, "deductions"));
  const calendar = s.yearEnd.month === "12";
  Object.assign(values, {
    "~rbForClndrFscl_1": yes(calendar),
    "~rbForClndrFscl_2": yes(!calendar),
    "~rbYrEndMonth": s.yearEnd.month,
    "~txtYrEndYear": s.yearEnd.year.slice(2),
    ...oneOf("~rbQuarter_", 3, s.quarter),
    // The minimum corporate income tax has its own ATC, when it is the one due.
    "~rbATC_1": yes(s2[12] > s2[11]),
    "~rbATC_2": yes(s2[12] <= s2[11]),
    "~cbATC_2": `IC010_${rate}%`,
    ...tinFields(s, "~txtTIN", "~txtBranchCode"),
    "~txtRDOCode": s.ctx.client.rdoCode ?? "",
    "~txtTaxpayerName1": escapeText(s.name),
    "~txtAddress": escapeText(s.address),
    "~txtZipCode": s.ctx.client.zipCode ?? "",
    "~txtTelNum": s.contact.phone ?? "",
    txtEmail: s.contact.email ?? "",
    "~rbMthdOfDdctns_1": yes(!osd),
    "~rbMthdOfDdctns_2": yes(osd),
    ...pageFields(s, s.name),
  });
  notes.push("The ATC, if the client is not an ordinary domestic corporation (IC010)");
  return { name: `1702Qv2018C-${s.yearEnd.year}Q${s.quarter}`, total: part2[25], amended: credits[5] > 0, values, notes };
}

const lineOf = (result: WorksheetResult, key: string) => result.sections.flatMap((x) => x.lines).find((l) => l.key === key);
const labelOf = (result: WorksheetResult, key: string) => lineOf(result, key)?.label ?? "";
/** "Applicable income tax rate: 25%" → 25. */
const rateOf = (result: WorksheetResult, key: string) => Number(/(\d+(?:\.\d+)?)%/.exec(labelOf(result, key))?.[1] ?? 0);

// ── Income tax, annual ─────────────────────────────────────

/** Creditable tax withheld for the year, split into the first three quarters and the fourth. */
function yearCwt(s: Sheet): [Centavos, Centavos] {
  const total = s.p("cwt_year");
  const lastQuarter = addMonths(s.yearEnd.date, -2);
  const q4 = Math.min(total, toPeso(buildSawt(docsWithin(s.ctx.documents, `${lastQuarter}-01`, s.yearEnd.date), ["income"]).total));
  return [total - q4, q4];
}

/** Schedule of ordinary allowable itemized deductions: item → BIR lines of the books. The rest goes under "others". */
const DEDUCTION_ITEMS: [item: string, lines: string[]][] = [
  ["1", ["ded_amortization"]], ["2", ["ded_bad_debts"]], ["3", ["ded_charitable"]], ["4", ["ded_depletion"]], ["5", ["ded_depreciation"]], ["6", ["ded_representation"]], ["7", ["ded_fringe_benefits"]], ["8", ["ded_interest"]], ["9", ["ded_losses"]],
  ["11", ["ded_rental"]], ["12", ["ded_research"]], ["13", ["ded_salaries"]], ["14", ["ded_contributions"]], ["15", ["ded_taxes_licenses"]], ["16", ["ded_transportation_travel"]], ["17a", ["ded_janitorial"]], ["17b", ["ded_professional_fees"]], ["17c", ["ded_security"]],
];

/** The deductions by item in whole pesos, adding up to `total`; everything under "others" (17d) without books. */
function deductionItems(ctx: WorksheetContext, total: Centavos): Record<string, Centavos> {
  const out: Record<string, Centavos> = {};
  if (ctx.ledger && booksCover(ctx)) {
    const byLine: Partial<Record<string, Centavos>> = { ...bookIncome(ctx.ledger.period).byLine };
    if (ctx.ledger.depreciation) byLine.ded_depreciation = ctx.ledger.depreciation.periodTax;
    for (const [item, keys] of DEDUCTION_ITEMS) {
      const c = toPeso(sum(keys.map((k) => byLine[k] ?? 0)));
      if (c > 0) out[item] = c;
    }
  }
  const rest = total - sum(Object.values(out));
  return rest < 0 ? { "17d": total } : { ...out, "17d": rest };
}

const OTHER_EXPENSES = "OTHER EXPENSES (PLEASE SEE ATTACHED FS)";
const NOTE_RECONCILIATION = "The reconciliation of net income per books with taxable income";

/** Item names of the schedule on the 1702-RT. */
const RT_DEDUCTION_FIELD: Record<string, string> = {
  "1": "I1Amortization", "2": "I2BadDebts", "3": "I3CharitableContributions", "4": "I4Depletion", "5": "I5Depreciation", "6": "I6Entertainment", "7": "I7FringeBenefits", "8": "I8Interest", "9": "I9Losses", "11": "I11Rental", "12": "I12Research",
  "13": "I13Salaries", "14": "I14Contributions", "15": "I15TaxesandLicenses", "16": "I16TransportationandTravel", "17a": "I17aJanitorial", "17b": "I17bProfessionalFees", "17c": "I17cSecurityServices", "17d": "I17dC2",
};

function map1702RT(s: Sheet, result: WorksheetResult): Mapped {
  const rate = rateOf(result, "income_tax_rate");
  const osd = /optional standard deduction/i.test(labelOf(result, "deductions"));
  const v: Record<string, Centavos> = {};
  v.I27Sales = s.p("sales");
  v.I29NetSales = v.I27Sales;
  v.I30LessCost = s.p("cost_of_sales");
  v.I31GrossIncome = v.I29NetSales - v.I30LessCost;
  v.I32AddOtherTaxable = s.p("non_operating_income");
  v.I33TotalGross = v.I31GrossIncome + v.I32AddOtherTaxable;
  const ded = s.p("deductions");
  v.I34OrdinaryAllowable = osd ? 0 : ded;
  v.I36Nolco = osd ? 0 : s.p("nolco");
  v.I37TotalItemized = v.I34OrdinaryAllowable + v.I36Nolco;
  v.I38OptionalStandard = osd ? ded : 0;
  v.I39NetTaxable = v.I33TotalGross - v.I37TotalItemized - v.I38OptionalStandard;
  v.I41IncomeTaxDue = toPeso(applyRate(Math.max(0, v.I39NetTaxable), rate));
  v.I42MinimumCorporate = s.a("mcit") > 0 ? toPeso(applyRate(Math.max(0, v.I33TotalGross), mcitRate(s.yearEnd.date))) : 0;
  v.I43TotalIncomeTax = Math.max(v.I41IncomeTaxDue, v.I42MinimumCorporate);
  v.I44ExcessCredits = s.p("prior_year_excess_credit");
  const paid = s.p("quarterly_payments");
  const mcitPaid = toPeso(s.ctx.priorFigures["1702Q"]?.mcit_payments_to_date ?? 0);
  v.I45IncomeTaxPaymentUnderMCIT = mcitPaid <= paid ? mcitPaid : 0;
  v.I46IncomeTaxUnderRegular = paid - v.I45IncomeTaxPaymentUnderMCIT;
  v.I47ExcessMCIT = s.p("mcit_carryforward");
  [v.I48CreditableTaxWithheldFromPrevious, v.I49CreditableTaxWithheldFor4thQuarter] = yearCwt(s);
  v.I53C2 = s.p("other_credits");
  const credits = sum([v.I44ExcessCredits, paid, v.I47ExcessMCIT, v.I48CreditableTaxWithheldFromPrevious, v.I49CreditableTaxWithheldFor4thQuarter, v.I53C2]);
  v.I55TotalTaxCredits = credits;
  v.I56NetTax = v.I43TotalIncomeTax - credits;
  const pen = ["surcharge", "interest", "compromise"].map((k) => s.p(k));
  const values: EbirValues = Object.fromEntries(Object.entries(v).map(([k, c]) => [`~txtPg2Pt4${k}`, pesos(c)]));
  Object.assign(values, {
    "~Pg2Pt4I40IncomeTaxRate": String(rate),
    "~txtPg1Pt2I14IncomeTax": pesos(v.I43TotalIncomeTax),
    "~txtPg1Pt2I15TotalTaxCredits": pesos(credits),
    "~txtPg1Pt2I16NetTax": pesos(v.I56NetTax),
    "~txtPg1Pt2I17Surcharge": pesos(pen[0]),
    "~txtPg1Pt2I18Interest": pesos(pen[1]),
    "~txtPg1Pt2I19Compromise": pesos(pen[2]),
    "~txtPg1Pt2I20TotalPenalties": pesos(sum(pen)),
    "~txtPg1Pt2I21TotalAmount": pesos(v.I56NetTax + sum(pen)),
  });
  const notes = ["Date of incorporation", "The income tax rate on item 40", NOTE_RECONCILIATION, "The ATC, if the client is not an ordinary domestic corporation (IC010)"];
  if (v.I53C2) values["~txtPg2Pt4I53C1"] = escapeText("OTHER TAX CREDITS");
  if (!osd) {
    for (const [item, c] of Object.entries(deductionItems(s.ctx, ded))) values[`~txtPg3Sc1${RT_DEDUCTION_FIELD[item]}`] = pesos(c);
    values["~txtPg3Sc1I17dC1"] = escapeText(OTHER_EXPENSES);
    values["~txtPg3Sc1I18TotalOrdinaryAllowable"] = pesos(ded);
    notes.push("The breakdown of the other expenses in Schedule 1");
  }
  if (v.I36Nolco) notes.push("Schedule 3, for the net operating loss carried over");
  if (v.I47ExcessMCIT) notes.push("Schedule 4, for the excess MCIT");
  if (v.I56NetTax + sum(pen) < 0) notes.push("What to do with the overpayment (refund, tax credit certificate or carry over)");
  const calendar = s.yearEnd.month === "12";
  Object.assign(values, {
    "~rdoPg1I1Calendar": yes(calendar),
    "~rdoPg1I1Fiscal": yes(!calendar),
    "~ddlPg1I2Month": s.yearEnd.month,
    "~txtPg1I2Year": s.yearEnd.year.slice(2),
    "~rdoPg1I4ShortPeriodYes": "false",
    "~rdoPg1I4ShortPeriodNo": "true",
    "~rdoPg1I5Atc": "true",
    "~rdoPg1I5AtcOther": "true",
    ...tinFields(s, "~txtPg1Pt1I6TIN", "~txtPg1Pt1I6TIN4"),
    BranchMaskP1: s.branch,
    "~txtRDO": s.ctx.client.rdoCode ?? "",
    "~drpPg1Pt1I7RDOCode": s.ctx.client.rdoCode ?? "",
    "~txtPg1Pt1I8Name1": escapeText(s.name),
    "~txtPg1Pt1I9Address1": escapeText(s.address),
    "~txtZIP": s.ctx.client.zipCode ?? "",
    "~txtPg1Pt1I11Contact": s.contact.phone ?? "",
    "~txtPg1Pt1I12Email": s.contact.email ?? "",
    "~rdoPg1Pt1I13ItemizedDeduction": yes(!osd),
    "~rdoPg1Pt1I13OptionalStandard": yes(osd),
  });
  for (const page of [2, 3, 4]) Object.assign(values, tinFields(s, `~txtPg${page}TIN`, `~txtPg${page}TIN4`), { [`txtBranchMaskP${page}`]: s.branch, [`~txtPg${page}RegisteredName`]: s.name });
  return { name: `1702RTv2018C-${s.yearEnd.month}${s.yearEnd.year}`, total: v.I56NetTax + sum(pen), values, notes };
}

/** Penalties and what is due on an individual's annual return, from the tax due and the credits. */
function annualDue(s: Sheet, tax: Centavos, credits: Centavos) {
  const pen = ["surcharge", "interest", "compromise"].map((k) => s.p(k));
  const net = tax - credits;
  return { pen, penalties: sum(pen), net, total: net + sum(pen) };
}

function map1701A(s: Sheet): Mapped {
  const eight = s.has("tax_8pct");
  const rows: Record<string, Centavos> = {};
  let tax: Centavos;
  if (eight) {
    rows[47] = rows[49] = s.p("sales");
    rows[50] = rows[52] = s.p("non_operating_income");
    rows[53] = rows[49] + rows[52];
    rows[54] = s.p("allowable_reduction");
    rows[55] = Math.max(0, rows[53] - rows[54]);
    tax = rows[56] = toPeso(applyRate(rows[55], eightPercentRate(s.yearEnd.date)));
  } else {
    rows[36] = rows[38] = s.p("sales");
    rows[39] = s.p("osd");
    rows[40] = rows[38] - rows[39];
    rows[41] = rows[44] = s.p("non_operating_income");
    rows[45] = rows[40] + rows[44];
    tax = rows[46] = toPeso(graduatedIncomeTax(rows[45], s.yearEnd.date));
  }
  const [cwt3, cwt4] = yearCwt(s);
  Object.assign(rows, { 57: s.p("prior_year_excess_credit"), 58: s.p("quarterly_payments"), 59: cwt3, 60: cwt4, 63: s.p("other_credits") });
  rows[64] = rows[57] + rows[58] + rows[59] + rows[60] + rows[63];
  const due = annualDue(s, tax, rows[64]);
  rows[65] = due.net;
  Object.assign(rows, { 20: tax, 21: rows[64], 22: due.net, 24: due.net, 25: due.pen[0], 26: due.pen[1], 27: due.pen[2], 28: due.penalties, 29: due.total });
  const values: EbirValues = {
    "~txtMonth": s.yearEnd.month,
    "~txtYear": s.yearEnd.year,
    ...tinFields(s, "~txtTIN", "~txtBranchCode"),
    "~txtRDOCode": s.ctx.client.rdoCode ?? "",
    ...oneOf("~optTaxType_", 2, 0),
    ...oneOf("~optATC_", 4, 0),
    ...oneOf("~optCivilStatus_", 4, 0),
    ...oneOf("~optFilingStatus_", 2, 0),
    "~txtTaxpayerName": escapeText(s.name),
    "~txtAddress": escapeText(s.address),
    "~txtZipCode": s.ctx.client.zipCode ?? "",
    txtEmail: s.contact.email ?? "",
    "~optForeignTaxCredits_1": "false",
    "~optForeignTaxCredits_2": "true",
    "~txtTelNum": s.contact.phone ?? "",
    "~optTaxRate_1": yes(!eight),
    "~optTaxRate_2": yes(eight),
    ...pageFields(s, s.shortName),
    ...column("~txt", rows),
    "~txt30": amount(due.total),
  };
  const notes = [NOTE_INDIVIDUAL, NOTE_PERSON, "Civil status, and the spouse's details if any", NOTE_BUSINESS];
  if (rows[41]) values["~txt41Desc"] = escapeText("OTHER NON-OPERATING INCOME");
  if (rows[50]) values["~txt50Desc"] = escapeText("OTHER NON-OPERATING INCOME");
  if (rows[63]) values["~txt63Desc"] = escapeText("OTHER TAX CREDITS");
  if (due.total < 0) notes.push("What to do with the overpayment (refund, tax credit certificate or carry over)");
  return { name: `1701A-${s.yearEnd.month}${s.yearEnd.year}`, total: due.total, values, notes };
}

function map1701(s: Sheet): Mapped {
  const osd = s.has("osd");
  const r: Record<string, Centavos> = {};
  r[8] = r[10] = s.p("sales");
  r[11] = s.p("cost_of_sales");
  r[12] = r[10] - r[11];
  r[13] = osd ? 0 : s.p("itemized_deductions");
  r[15] = s.p("nolco");
  r[16] = r[13] + r[15];
  r[17] = osd ? s.p("osd") : 0;
  r[18] = r[12] - r[16] - r[17];
  r[19] = r[22] = s.p("non_operating_income");
  r[23] = r[18] + r[22];
  const compensation = s.p("compensation_income");
  r[24] = r[23] + compensation;
  const tax = (r[25] = toPeso(graduatedIncomeTax(r[24], s.yearEnd.date)));
  const [cwt3, cwt4] = yearCwt(s);
  const c: Record<string, Centavos> = { 1: s.p("prior_year_excess_credit"), 2: s.p("quarterly_payments"), 3: cwt3, 4: cwt4, 5: s.p("compensation_tax_withheld"), 9: s.p("other_credits") };
  c[10] = sum(Object.values(c));
  const due = annualDue(s, tax, c[10]);
  const mixed = compensation > 0;
  const values: EbirValues = {
    "~txtPg1I1Month": s.yearEnd.month,
    "~txtPg1I1Year": s.yearEnd.year,
    ...tinFields(s, "~txtPg1I4TIN", "~txtPg1I4BranchCode"),
    "~txtPg1I5RDOCode": s.ctx.client.rdoCode ?? "",
    // The form opens on "single proprietor", II012 and "single": left for staff to choose, since the OS does not hold them.
    "~rdoPg1I6TaxpayerTypeS": "false",
    "~rdoPg1I6TaxpayerTypeC": yes(mixed),
    "~rdoPg1I7ATC_II012": "false",
    "~rdoPg1I7ATC_II013": yes(mixed),
    "~rdoPg1I16CivilStatusS": "false",
    "~txtPg1I8TaxpayerName": escapeText(s.name),
    "~txtPg1I9Address": escapeText(s.address),
    "~txtPg1I9AZipCode": s.ctx.client.zipCode ?? "",
    txtEmail: s.contact.email ?? "",
    "~rdoPg1I13ForeignTaxCreditsNo": "true",
    "~txtPg1I15TelNum": s.contact.phone ?? "",
    "~rdoPg1I19IncomeExemptNo": "true",
    "~rdoPg1I20IncomeSpecialNo": "true",
    "~rdoPg1I21TaxRateG": "true",
    "~rdoPg1I21AMethodDeductionI": yes(!osd),
    "~rdoPg1I21AMethodDeductionO": yes(osd),
    "~txtPg1I22ATaxDue": amount(tax),
    "~txtPg1I23A": amount(c[10]),
    "~txtPg1I24ATaxPayable": amount(due.net),
    "~txtPg1I26A": amount(due.net),
    "~txtPg1I27A": amount(due.pen[0]),
    "~txtPg1I28A": amount(due.pen[1]),
    "~txtPg1I29A": amount(due.pen[2]),
    "~txtPg1I30A": amount(due.penalties),
    "~txtPg1I31ATotalAmtPyble": amount(due.total),
    "~txtPg1I32AggregateAmtPyble": amount(due.total),
    ...column("~txtPg2IShed3_", r),
    "~txtPg4ISc6_1A": amount(tax),
    "~txtPg4ISc6_5A": amount(tax),
    ...column("~txtPg4IPart7_", c),
  };
  for (const page of ["2", "3", "4", "1m", "2m", "3m", "4m"]) Object.assign(values, tinFields(s, `~txtPg${page}TIN`, `~txtPg${page}BranchCode`), { [`~txtPg${page}TaxpayerName`]: s.shortName });
  const notes = [...(mixed ? [] : [NOTE_INDIVIDUAL]), NOTE_PERSON, "Civil status, and the spouse's details if any", NOTE_BUSINESS, NOTE_RECONCILIATION];
  if (mixed) {
    // The worksheet holds the taxable compensation only: gross and non-taxable are on the 2316.
    values["~txtPg2IShed2_4A"] = values["~txtPg2IShed2_6A"] = amount(compensation);
    values["~txtPg2IShed2_7A"] = amount(toPeso(graduatedIncomeTax(compensation, s.yearEnd.date)));
    notes.push("Schedules 1 and 2: each employer, and the gross and non-taxable compensation on the 2316");
  }
  if (!osd) {
    for (const [item, amt] of Object.entries(deductionItems(s.ctx, r[13]))) values[`~txtPg3IShed4_${item}A`] = amount(amt);
    values["~txtPg3IShed4_17dDesc"] = escapeText(OTHER_EXPENSES);
    values["~txtPg3IShed4_18A"] = amount(r[13]);
    notes.push("The breakdown of the other expenses in Schedule 4");
  }
  if (r[19]) values["~txtPg2IShed3_19Desc"] = escapeText("OTHER NON-OPERATING INCOME");
  if (c[9]) values["~txtPg4IPart7_9Specify"] = escapeText("OTHER TAX CREDITS");
  if (r[15]) notes.push("Schedule 6, for the net operating loss carried over");
  if (due.total < 0) notes.push("What to do with the overpayment (refund, tax credit certificate or carry over)");
  return { name: `1701v2018-${s.yearEnd.month}${s.yearEnd.year}`, total: due.total, values, notes };
}

// ── The file ───────────────────────────────────────────────

/** How each form marks an amended return: [yes, no]. */
const AMENDED: Partial<Record<EbirForm, [string, string]>> = {
  "0619-E": ["~optAmend:Y", "~optAmend:N"],
  "1601-C": ["~AmendedRtn_1", "~AmendedRtn_2"],
  "1601-EQ": ["~optAmend:Y", "~optAmend:N"],
  "2551Q": ["~amendedRtn_1", "~amendedRtn_2"],
  "2550Q": ["~amendedReturnYesNo5", "~amendedReturnNo5"],
  "1701Q": ["~AmendedRtn_1", "~AmendedRtn_2"],
  "1702Q": ["~rbAmendedRtn_1", "~rbAmendedRtn_2"],
};

/** The worksheet's line with the total payable, and how far the file's may be from it: the income tax returns are in whole pesos. */
const TOTAL: Record<EbirForm, [key: string, within: Centavos]> = {
  "0619-E": ["total_remittance", 0],
  "1601-C": ["total_amount_due", 0],
  "1601-EQ": ["total_amount_due", 0],
  "1604-C": ["total_remitted", 0],
  "2550Q": ["total_amount_payable", 0],
  "2551Q": ["total_amount_payable", 0],
  "1701Q": ["total_amount_payable", 1000],
  "1702Q": ["total_amount_payable", 1000],
  "1701": ["total_amount_payable", 1000],
  "1701A": ["total_amount_payable", 1000],
  "1702-RT": ["total_amount_payable", 1000],
};

/** The file, or why there is none: a message for staff. */
export type EbirOutcome = { file: EbirFile; problem: null } | { file: null; problem: string };

/**
 * The return as an eBIRForms save file. `today` ("YYYY-MM-DD") is the saving date the 2550Q
 * carries. The file is refused if its total payable does not agree with the worksheet's.
 */
export function ebirFile(ctx: WorksheetContext, result: WorksheetResult, contact: EbirContact, today: string): EbirOutcome {
  const none = (problem: string): EbirOutcome => ({ file: null, problem });
  const form = ctx.filing.form;
  if (!Object.hasOwn(LAYOUTS, form)) return none(`There is no eBIRForms file for the ${form} yet: we have no saved ${form} to copy the layout from.`);
  if (form === "1701" && result.sections.some((x) => x.lines.some((l) => l.key === "tax_8pct"))) return none("There is no eBIRForms file for a 1701 on the 8% rate yet: we have no filled-in sample of that part.");
  if (tinDigits(ctx.client.tin).length < 9) return none("Add the client's TIN to download the eBIRForms file: its name starts with the TIN.");
  const code = form as EbirForm;
  try {
    const s = sheetOf(ctx, result, contact);
    const mapped: Mapped = {
      "0619-E": () => map0619E(s),
      "1601-C": () => map1601C(s),
      "1601-EQ": () => map1601EQ(s, result),
      "1604-C": () => map1604C(s, result),
      "2551Q": () => map2551Q(s, result),
      "2550Q": () => map2550Q(s, today),
      "1701Q": () => map1701Q(s),
      "1702Q": () => map1702Q(s, result),
      "1701": () => map1701(s),
      "1701A": () => map1701A(s),
      "1702-RT": () => map1702RT(s, result),
    }[code]();
    const [key, within] = TOTAL[code];
    if (Math.abs(mapped.total - s.a(key)) > within) return none(`The eBIRForms file would show ${amount(mapped.total)} payable but the worksheet ${amount(s.a(key))}, so it is not offered. Type this return in eBIRForms.`);
    const flag = AMENDED[code];
    if (flag) Object.assign(mapped.values, { [flag[0]]: yes(!!mapped.amended), [flag[1]]: yes(!mapped.amended) });
    const notes = mapped.notes ?? [];
    const layout = LAYOUTS[code];
    return {
      file: {
        // eBIRForms finds a return by its file name: TIN, five-digit branch, form and period. It adds V1 to a first amendment.
        fileName: `${s.tin.join("")}${s.branch}-${mapped.name}${mapped.amended ? "V1" : ""}.xml`,
        body: writeSavefile(layout, mapped.values),
        notes: mapped.amended ? ["This is an amended return: for a second amendment, change V1 to V2 in the file name", ...notes] : notes,
        branch5: layout.branch5,
      },
      problem: null,
    };
  } catch (e) {
    if (e instanceof CannotWrite) return none(e.message);
    throw e;
  }
}
