/**
 * The demo business shown on the website's portal tour: "Sample Trading (demo)", a
 * made-up non-VAT sole proprietorship. Every name, number and amount here is invented.
 * No real client's data may ever be copied into this file.
 *
 * Dates are worked out from "today" so the demo always shows a current month.
 * OWNER REVIEW: the sample figures and labels.
 */
import { buildStatements, type StatementRow } from "@/lib/ledger/statements";
import type { Rpcs, Tables } from "./fake-supabase";

export const DEMO_CLIENT_ID = "00000000-0000-4000-8000-0000000d0001";
export const DEMO_USER = { id: "00000000-0000-4000-8000-0000000d00a1", email: "demo@sample.invalid" };
export const DEMO_BUSINESS = "Sample Trading (demo)";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
/** First day of the month `back` months before the month of `day` (YYYY-MM-DD). */
const monthStart = (day: string, back = 0) => iso(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - back, 1);
const monthEnd = (day: string, back = 0) => iso(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - back + 1, 0);
const addDays = (day: string, n: number) => iso(Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10)) + n);
const monthName = (day: string) => new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** A trial-balance line in pesos, for the sample statements (amounts are kept in centavos). */
const tb = (code: string, name: string, fsLine: string, opening: number, debit: number, credit: number): StatementRow => ({
  code, name, fsLine, opening: opening * 100, debit: debit * 100, credit: credit * 100, closing: (opening + debit - credit) * 100,
});

/** The demo's released quarterly financial statements: a small, balanced set of made-up books. */
function sampleStatements(periodEnd: string) {
  const periodStart = monthStart(periodEnd, 2);
  return buildStatements({
    kind: "quarterly",
    periodStart,
    periodEnd,
    yearStart: `${periodEnd.slice(0, 4)}-01-01`,
    client: { name: DEMO_BUSINESS, tin: "000-000-000-00000", address: "Sample address, Iloilo City" },
    year: [
      tb("1010", "Cash in bank", "cash_and_equivalents", 300000, 1200000, 1013500),
      tb("1100", "Accounts receivable", "receivables", 0, 74200, 0),
      tb("1500", "Store equipment", "ppe", 215000, 0, 0),
      tb("2010", "Accounts payable", "accounts_payable", 0, 0, 58300),
      tb("2100", "Accrued expenses", "accrued_liabilities", 0, 0, 21400),
      tb("3000", "Owner's capital", "owners_capital", -515000, 0, 0),
      tb("4000", "Sales", "revenue", 0, 0, 1274200),
      tb("5000", "Operating expenses", "operating_expenses", 0, 1093200, 0),
    ],
  });
}

/** The demo's 2307 lines: two made-up suppliers with expanded withholding tax. */
function sample2307Rows(months: string[]) {
  const supplier = (n: number, name: string, kind: "individual" | "non_individual") => ({
    tin: `00000000${n}`, branch_code: "00000", kind, name, registered_address: "Sample address, Iloilo City", zip_code: "5000",
  });
  return months.flatMap((m, i) => [
    {
      invoice_id: `ewt-${m}-a`, issue_date: `${m.slice(0, 8)}12`, reference: `SI-${1040 + i}`, party_id: "sup-a", party_name: "Sample Supplier A (demo)", party_tin: "000-000-000-00000",
      atc: "WI158", tax_code: "WI158", tax_code_name: "Income payments made by top withholding agents to local suppliers of goods", tax_code_rate: "1",
      income_payment: String(48000 + i * 2500), withholding: String((48000 + i * 2500) / 100), payee: supplier(1, "Sample Supplier A (demo)", "individual"),
    },
    {
      invoice_id: `ewt-${m}-b`, issue_date: `${m.slice(0, 8)}20`, reference: `OR-${220 + i}`, party_id: "sup-b", party_name: "Sample Services Inc. (demo)", party_tin: "000-000-000-00000",
      atc: "WC160", tax_code: "WC160", tax_code_name: "Income payments made by top withholding agents to local suppliers of services", tax_code_rate: "2",
      income_payment: String(15000), withholding: String(300), payee: supplier(2, "Sample Services Inc. (demo)", "non_individual"),
    },
  ]);
}

/** The demo's books_2307_data(): only the two locked months have invoices, as a client user sees it. */
function sample2307(from: string, to: string, locked: string[]) {
  const months: string[] = [];
  for (let m = monthStart(from); m <= to; m = monthStart(monthEnd(m), -1)) months.push(m);
  return {
    client: { id: DEMO_CLIENT_ID, name: DEMO_BUSINESS, tin: "000-000-000-00000", rdo_code: "074", registered_address: "Sample address, Iloilo City", taxpayer_type: "individual" },
    settings: { zip_code: "5000", signatory_name: "Sample Owner", signatory_title: "Owner" },
    books_start: locked[0] ?? null,
    months: months.map((m) => ({ month: m, locked: locked.includes(m) })),
    locked_months: locked.map((m) => m.slice(0, 7)),
    rows: sample2307Rows(locked.filter((m) => m >= monthStart(from) && m <= to)),
  };
}

/** The sample tables and database functions, as of `today` (YYYY-MM-DD, Manila). */
export function demoData(today: string): { tables: Tables; rpcs: Rpcs } {
  const c = DEMO_CLIENT_ID;
  // The month the client is sending documents for: last month until the 5th, then this month's documents start.
  const period = Number(today.slice(8, 10)) <= 5 ? monthStart(today, 1) : monthStart(today, 0);
  const lastMonth = monthStart(period, 1);
  const cutoff = iso(Number(period.slice(0, 4)), Number(period.slice(5, 7)) + 1, 5);
  const q = Math.floor((Number(period.slice(5, 7)) - 1) / 3);
  const quarterStart = iso(Number(period.slice(0, 4)), q * 3 + 1, 1);
  const quarterEnd = iso(Number(period.slice(0, 4)), q * 3 + 4, 0);

  const docs = (month: string, type: string, n: number, status: string) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${type}-${month}-${i}`, client_id: c, document_month: month, period: month, doc_type: type, status, filing_instance_id: null, late: false,
      file_name: `${type === "sales_invoice" ? "Sales invoice" : "Receipt"} ${String(i + 1).padStart(4, "0")}.jpg`, bundle_count: null, bundle_pages: null, bundle_index: null, bundle_page: null,
      return_reason: null, client_reply: null, created_at: `${month.slice(0, 8)}${pad(Math.min(28, 2 + (i % 26)))}T08:00:00Z`,
    }));
  const twoBack = monthStart(period, 2);

  const filing = (id: string, form: string, label: string, start: string, end: string, due: string, status: string, extra: Record<string, unknown> = {}) => ({
    id, client_id: c, form, period_label: label, period_start: start, period_end: end, due_date: due, status, filing_reference: status === "filed" ? `SAMPLE-${id.toUpperCase()}` : null, ...extra,
  });

  const tables: Tables = {
    clients: [
      {
        id: c, name: DEMO_BUSINESS, code: "DEMO", tin: "000-000-000-00000", taxpayer_type: "individual", registered_address: "Sample address, Iloilo City",
        book_type: "loose_leaf", fiscal_year_end_month: 12, submission_cutoff_day: 5, payment_mode: "firm_remits", telegram_enabled: true, status: "active", brand_id: "b-demo",
      },
    ],
    document_cycles: [
      { client_id: c, period, cutoff_date: cutoff, nothing_to_submit_at: null, closed_at: null, client_confirmed_at: null, confirmed_documents: null },
      { client_id: c, period: twoBack, cutoff_date: iso(Number(twoBack.slice(0, 4)), Number(twoBack.slice(5, 7)) + 1, 5), nothing_to_submit_at: null, closed_at: `${lastMonth}T00:00:00Z`, client_confirmed_at: `${lastMonth}T00:00:00Z`, confirmed_documents: 53 },
      { client_id: c, period: lastMonth, cutoff_date: iso(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5, 7)) + 1, 5), nothing_to_submit_at: null, closed_at: `${period}T00:00:00Z`, client_confirmed_at: `${period}T00:00:00Z`, confirmed_documents: 61 },
    ],
    document_cycle_streams: [],
    documents: [
      ...docs(period, "sales_invoice", 38, "posted"),
      ...docs(period, "purchase_receipt", 21, "posted"),
      ...docs(lastMonth, "sales_invoice", 41, "posted"),
      ...docs(lastMonth, "purchase_receipt", 19, "posted"),
      ...docs(twoBack, "sales_invoice", 36, "posted"),
      ...docs(twoBack, "purchase_receipt", 17, "posted"),
    ],
    payroll_submissions: [
      { id: "p1", client_id: c, pay_month: lastMonth, status: "posted", file_name: "Payroll.xlsx", late: false, created_at: `${period}T02:00:00Z` },
      { id: "p2", client_id: c, pay_month: twoBack, status: "posted", file_name: "Payroll.xlsx", late: false, created_at: `${lastMonth}T02:00:00Z` },
    ],
    filing_instances: [
      filing("d1", "0619-E", monthName(period), period, monthEnd(period), iso(Number(period.slice(0, 4)), Number(period.slice(5, 7)) + 1, 10), "reviewed"),
      filing("d2", "1601-C", monthName(period), period, monthEnd(period), iso(Number(period.slice(0, 4)), Number(period.slice(5, 7)) + 1, 10), "reviewed"),
      filing("d3", "0619-E", monthName(lastMonth), lastMonth, monthEnd(lastMonth), iso(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5, 7)) + 1, 10), "filed"),
      filing("d4", "1601-C", monthName(lastMonth), lastMonth, monthEnd(lastMonth), iso(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5, 7)) + 1, 10), "filed"),
      filing("d5", "2551Q", "Previous quarter", monthStart(quarterStart, 3), monthEnd(quarterStart, 1), iso(Number(quarterStart.slice(0, 4)), Number(quarterStart.slice(5, 7)), 25), "filed"),
    ],
    filing_files: [],
    client_requests: [
      {
        id: "r1", client_id: c, subject: `Bank statement for ${monthName(period)}`, status: "open", direction: "to_client", period, due_date: cutoff, standing_kind: null,
        registration_step_id: null, registration_steps: null, created_at: `${period}T09:00:00Z`, updated_at: `${period}T09:00:00Z`,
      },
      {
        id: "r2", client_id: c, subject: "Can we add a second branch next year?", status: "closed", direction: "from_client", period: lastMonth, due_date: null, standing_kind: null,
        registration_step_id: null, registration_steps: null, created_at: `${lastMonth}T03:00:00Z`, updated_at: `${lastMonth.slice(0, 8)}12T03:00:00Z`,
      },
    ],
    client_request_messages: [],
    due_balances: [
      {
        id: "db1", client_id: c, soa_id: "s1", kind: "fee", description: `Monthly tax compliance, ${monthName(period)}`, due_on: addDays(today, 10),
        amount: "4500.00", paid: "0.00", open_amount: "4500.00", waived_at: null,
      },
    ],
    deposit_balances: [],
    soas: [
      { id: "s1", reference: "SOA-DEMO-0002", billing_date: period, billing_month: period, due_on: addDays(today, 10), client_id: c, created_at: `${period}T00:00:00Z` },
    ],
    brands: [
      {
        id: "b-demo", code: "TC", display_name: "Tallo CPA", legal_name: "EJ Tallo Cloud Accounting and Auditing Service", tin: "000-000-000", tin_branch_code: "00000",
        registered_address: "Iloilo City", business_address: "Iloilo City", phone: null, reply_to_email: null, tax_on_fee: "percentage_tax_3", logo_path: null, soa_payment_days: 10,
      },
    ],
    brand_payment_accounts: [
      { id: "pa1", brand_id: "b-demo", active: true, kind: "bank", institution: "Sample Bank (demo)", account_name: "Tallo CPA", account_number: "0000 0000 0000", purpose: "fees", instructions: null, qr_path: null, sort_order: 1 },
    ],
    payment_proofs: [],
    contribution_remittances: (["sss", "philhealth", "pagibig"] as const).map((kind, i) => ({
      id: `cr${i}`, client_id: c, kind, period_month: lastMonth, due_date: addDays(today, kind === "sss" ? 12 : 6),
      status: "approved", total: ["3600.00", "1250.00", "800.00"][i], prn: null, remitted_on: null, remit_reference: null, due_id: null,
      clients: { name: DEMO_BUSINESS, payment_mode: "firm_remits" }, created_at: `${period}T00:00:00Z`,
    })),
    contribution_remittance_files: [],
    registration_cases: [],
    registration_steps: [],
    registration_step_files: [],
    client_reports: [{ id: "fs1", client_id: c, kind: "quarterly", period_end: monthEnd(quarterStart, 1), note: null, released_at: `${quarterStart}T00:00:00Z`, statements: sampleStatements(monthEnd(quarterStart, 1)) }],
    payroll_2316_releases: [],
    client_meetings: [],
    telegram_links: [],
    holidays: [],
    notifications: [],
    batch_uploads: [],
  };

  // Six months of sales and expenses for the Home chart, in pesos.
  const months = Array.from({ length: 6 }, (_, i) => monthStart(today, 5 - i)).flatMap((m, i) => [
    { month: m, type: "revenue", debit: 0, credit: 182000 + i * 9500 },
    { month: m, type: "expense", debit: 131000 + i * 4200, credit: 0 },
  ]);

  const rpcs: Rpcs = {
    current_identity: () => ({
      user_id: DEMO_USER.id,
      staff: null,
      clients: [{ client_id: c, full_name: "Sample Owner", client_name: DEMO_BUSINESS, access: "full", access_ends_on: null }],
    }),
    month_check: () => ({ missing: [], cwt: [], reading: 0 }),
    month_stream_status: () => [
      { stream: "sales", needed: true, sent: 38, no_documents: null, confirmed_at: null },
      { stream: "purchases", needed: true, sent: 21, no_documents: null, confirmed_at: null },
      { stream: "payroll", needed: true, sent: 0, no_documents: null, confirmed_at: null },
    ],
    missing_2307s: () => [],
    portal_books_summary: () => ({
      as_of: today,
      has_books: true,
      balances: [
        { type: "asset", control: "bank", debit: 486500, credit: 0 },
        { type: "asset", control: "ar", debit: 74200, credit: 0 },
        { type: "asset", control: null, debit: 215000, credit: 0 },
        { type: "liability", control: "ap", debit: 0, credit: 58300 },
        { type: "liability", control: null, debit: 0, credit: 21400 },
      ],
      months,
      locked: [monthStart(period, 1), monthStart(period, 2)],
    }),
    portal_client_team: () => [
      { role: "preparer", full_name: "Tallo CPA bookkeeper", email: null, photo_url: null },
      { role: "reviewer", full_name: "Tallo CPA reviewer", email: null, photo_url: null },
    ],
    portal_meeting_host: () => null,
    portal_payment_lock: () => null,
    books_2307_data: (args) => sample2307(String(args.p_from), String(args.p_to), [twoBack, lastMonth]),
    payroll_2316_data: () => ({
      client: { id: c, name: DEMO_BUSINESS, tin: "000-000-000-00000", rdo_code: "074", registered_address: "Sample address, Iloilo City" },
      settings: { employer_zip_code: "5000", signatory_name: "Sample Owner", signatory_title: "Owner" },
      release: null,
      employees: [],
      items: [],
      entries: [],
      prior_employers: [],
    }),
    portal_tax_estimates: () => ({
      quarter_start: quarterStart,
      quarter_end: quarterEnd,
      vat: false,
      percentage_tax: true,
      output_vat: 0,
      input_vat: 0,
      pending_documents: 0,
      months: [{ month: period, non_vat_sales: 191500, ewt: 1850, compensation: 2400, ewt_filed: false, compensation_filed: false }],
    }),
    client_open_quarter: () => [
      { quarter_start: quarterStart, quarter_end: quarterEnd, cutoff: iso(Number(quarterEnd.slice(0, 4)), Number(quarterEnd.slice(5, 7)) + 1, 10), close_target: iso(Number(quarterEnd.slice(0, 4)), Number(quarterEnd.slice(5, 7)) + 1, 15), quarterly_from: null },
    ],
  };

  return { tables, rpcs };
}
