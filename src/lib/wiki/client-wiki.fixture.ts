/** A client with something on every page, for the Client Wiki tests. */
import { EMPTY_BRIEF } from "@/lib/clients/brief";
import type { ClientWikiInput, WikiMeeting, WikiRegistrationStep } from "./client-wiki";

const F1 = "11111111-1111-4111-8111-111111111111";
const F2 = "22222222-2222-4222-8222-222222222222";
const F3 = "33333333-3333-4333-8333-333333333333";
const F4 = "44444444-4444-4444-8444-444444444444";
const R1 = "55555555-5555-4555-8555-555555555555";
const R2 = "66666666-6666-4666-8666-666666666666";

export const meeting = (over: Partial<WikiMeeting>): WikiMeeting => ({
  id: "m0",
  heldOn: "2026-11-20",
  title: "Kickoff",
  attendees: "Owner; Ms. Cruz (client)",
  source: "Staff minutes",
  purpose: "Start the engagement.",
  clientAsked: "Monthly books and VAT.",
  decisions: "Documents by the 5th.",
  newInformation: "Opens a second store in March.",
  documentsNoted: "COR, last year's AFS.",
  actionItems: [{ who: "Preparer", what: "Send the document list", dueOn: "2026-11-25", becomes: "Client request" }],
  recordingConsent: "Not recorded (no recording used)",
  status: "accepted",
  courtFlag: false,
  cleared: false,
  acceptedAt: "2026-11-21T02:00:00Z",
  ...over,
});

export const fixture = (): ClientWikiInput => ({
  generatedOn: "2026-11-30",
  client: {
    id: "c1",
    code: "C-0001",
    name: "ABC Trading: Corp?",
    status: "Active",
    taxpayerType: "Corporation",
    tin: "123-456-789-00000",
    rdoCode: "074",
    address: "Iloilo City",
    registeredOn: "2018-03-01",
    taxTypes: ["Income Tax", "Value-Added Tax"],
    fiscalYearEnd: "December",
    filingChannel: "eBIRForms",
    bookType: "Loose-leaf books",
    paymentMode: "The client pays directly",
    submissionCutoffDay: 5,
    branch: "Iloilo",
  },
  contacts: [{ name: "Maria Cruz", position: "Owner", primary: true }],
  team: [{ name: "Ana Preparer", role: "Preparer" }],
  engagements: [{ service: "Bookkeeping", status: "active", startDate: "2026-01-01", endDate: null, monthlyRetainer: 5000, notes: null, services: [{ description: "Monthly books", monthlyFee: 5000, annualFee: 0 }] }],
  industries: ["Retail"],
  benchmarkLine: { label: "23. HARDWARE (NON-IND.) · PSIC 5143", gpr: 18.5, itRate: 1.2, vatRate: 2, source: "RMO 5-2012 Annex B, Metro Manila, as of 2012-06-30", verified: false },
  audit: { history: "Never audited", signal: "More than 5 years in operation (8) and never audited." },
  brief: {
    sections: { ...EMPTY_BRIEF, wants: "Clean VAT returns. See [[Some Page]] for details.", watch_outs: "Sends 2307s late." },
    version: 3,
    savedAt: "2026-11-22T03:00:00Z",
    savedBy: "Owner",
  },
  coaRules: [{ match: "Party “Globe Telecom”", account: "6150 Communication", note: "Phone and internet.", priority: 10 }],
  benchmarkCheck: { yearLabel: "2025", metrics: [{ label: "Gross profit rate", actual: "15.00%", benchmark: "18.50%", gap: "18.92% below", rmoClass: "Middle", source: "1702-RT FY2025", reason: null }] },
  benchmarkCheckError: null,
  riskCheck: {
    yearLabel: "2025",
    rows: [
      { key: "benchmark_gap", label: "Below the industry benchmark", status: "amber", value: "18.92%", reason: "GPR 18.92% below.", source: "1702-RT FY2025", amberText: "above 15%", redText: "above 30%", explanation: { text: "Price war with the mall store.", documents: "Price lists", accepted: true, preparedOn: "2026-11-10T00:00:00Z", acceptedOn: "2026-11-11T00:00:00Z" } },
      { key: "income_tax_ratio", label: "Income tax ÷ gross sales", status: "green", value: "2.10%", reason: "Above 2%.", source: null, amberText: "Off", redText: "below 2%", explanation: null },
    ],
  },
  riskCheckError: null,
  obligations: [
    { form: "2550Q", frequency: "quarterly", startDate: "2018-03-01", endDate: null },
    { form: "1601-EQ", frequency: "quarterly", startDate: "2018-03-01", endDate: null },
  ],
  filings: [
    { id: F1, form: "2550Q", periodLabel: "2026-Q3", periodStart: "2026-07-01", periodEnd: "2026-09-30", dueDate: "2026-10-27", statutoryDueDate: "2026-10-25", status: "filed", amendmentNo: 0, taxDue: 12500.5, filedOn: "2026-10-20", filingReference: "REF-1", paidOn: "2026-10-20", paymentReference: "PAY-1", catchUp: false, files: [{ kind: "payment_proof", name: "proof.pdf" }, { kind: "filed_copy", name: "2550Q.pdf" }], paymentMail: [{ paidOn: "2026-10-20", paymentReference: "UB-77", birReference: "BIR-9" }] },
    { id: F2, form: "2550Q", periodLabel: "2026-Q3", periodStart: "2026-07-01", periodEnd: "2026-09-30", dueDate: "2026-10-27", statutoryDueDate: "2026-10-25", status: "prepared", amendmentNo: 1, taxDue: 13000, filedOn: null, filingReference: null, paidOn: null, paymentReference: null, catchUp: false, files: [], paymentMail: [] },
    { id: F3, form: "1601-EQ", periodLabel: "2026-Q4", periodStart: "2026-10-01", periodEnd: "2026-12-31", dueDate: "2027-01-31", statutoryDueDate: "2027-01-31", status: "not_started", amendmentNo: 0, taxDue: null, filedOn: null, filingReference: null, paidOn: null, paymentReference: null, catchUp: false, files: [], paymentMail: [] },
    { id: F4, form: "1601-EQ", periodLabel: "2026-Q3", periodStart: "2026-07-01", periodEnd: "2026-09-30", dueDate: "2026-10-31", statutoryDueDate: "2026-10-31", status: "not_started", amendmentNo: 0, taxDue: null, filedOn: null, filingReference: null, paidOn: null, paymentReference: null, catchUp: false, files: [], paymentMail: [] },
  ],
  birMail: [
    { receivedAt: "2026-10-20T05:00:00Z", subject: "Filing confirmation 2550Q", kind: "Filing confirmation", filingId: F1 },
    { receivedAt: "2026-11-02T05:00:00Z", subject: "eLA for 2025", kind: "Notice (LOA)", filingId: null },
  ],
  books: [
    { month: "2026-09", status: "Locked", lockedOn: "2026-10-15T02:00:00Z", totals: { debits: 250000, credits: 250000, revenue: 180000, costsAndExpenses: 150000, netIncome: 30000, assets: 900000, liabilities: 300000, equity: 570000 } },
    { month: "2026-10", status: "Open", lockedOn: null, totals: { debits: 120000, credits: 120000, revenue: 90000, costsAndExpenses: 85000, netIncome: 5000, assets: 910000, liabilities: 305000, equity: 600000 } },
  ],
  requests: [
    { id: R1, subject: "Bank statements for October", direction: "to_client", status: "open", dueDate: "2026-11-05", createdAt: "2026-11-01T00:00:00Z", closedAt: null, standing: "Monthly bank statements for 2026-10" },
    { id: R2, subject: "Question on VAT", direction: "from_client", status: "closed", dueDate: null, createdAt: "2026-10-01T00:00:00Z", closedAt: "2026-10-03T00:00:00Z", standing: null },
  ],
  meetings: [
    meeting({ id: "m1" }),
    meeting({ id: "m2", title: "Rejected minutes", decisions: "REJECTED-SECRET", status: "rejected", acceptedAt: null }),
    meeting({ id: "m3", title: "Draft minutes", decisions: "DRAFT-SECRET", status: "draft", acceptedAt: null }),
    meeting({ id: "m4", title: "Creditors meeting", decisions: "FLAGGED-SECRET about the receiver", courtFlag: true, cleared: false }),
    meeting({ id: "m5", heldOn: "2026-11-25", title: "Store opening", decisions: "Cleared by the Owner.", courtFlag: true, cleared: true }),
    meeting({ id: "m6", heldOn: "2026-11-26", title: "Plain title", decisions: "UNFLAGGED-SECRET: the rehabilitation court approved the plan." }),
  ],
  notes: [
    { id: "n1", at: "2026-11-02T01:00:00Z", author: "Owner", kind: "Habit", pinned: true, body: "Always sends 2307s late. Discount 10%% %%% if paid early.", anchor: null },
    { id: "n2", at: "2026-11-03T01:00:00Z", author: "Ana Preparer", kind: "General", pinned: false, body: "Note on the September month.", anchor: { type: "books_month", id: "2026-09" } },
    { id: "n3", at: "2026-11-04T01:00:00Z", author: "Ana Preparer", kind: "General", pinned: false, body: "Note on the return.", anchor: { type: "filing", id: F1, label: "2550Q 2026-Q3" } },
    { id: "n4", at: "2026-11-05T01:00:00Z", author: null, kind: "General", pinned: false, body: "Note on the request.", anchor: { type: "request", id: R1, label: "Bank statements" } },
    { id: "n5", at: "2026-11-06T01:00:00Z", author: "Owner", kind: "Decision", pinned: false, body: "Reclassed JV-12 to rent.", anchor: { type: "journal_entry", id: "77777777-7777-4777-8777-777777777777", label: "JV-12" } },
    { id: "n6", at: "2026-11-07T01:00:00Z", author: "Owner", kind: "General", pinned: false, body: "A note on a month with no books.", anchor: { type: "books_month", id: "2025-01" } },
  ],
  firstContact: [{ at: "2026-01-02T00:00:00Z", label: "Website inquiry", author: null, body: null, answers: [{ question: "Business", answer: "ABC Trading" }] }],
  auditCases: [
    { id: "a1", year: 2025, authority: "eLA (electronic Letter of Authority)", authorityNo: "eLA-001", issuedOn: "2026-11-01", receivedOn: "2026-11-02", taxesCovered: ["Income tax", "VAT"], periods: "2025", status: "open", notes: "First audit.", events: [{ kind: "Authority received (records requested)", due: "Records for the eLA", receivedOn: "2026-11-02", dueOn: "2026-11-12", dueBasis: "10 calendar days (RMO 22-2026 V(4)(a))", doneOn: null, notes: "" }] },
  ],
  kickoffScripts: [{ status: "Ready", preparedAt: "2026-11-18T00:00:00Z", bodyMd: "# Kick-off agenda\n\n1. Introductions" }],
  registrations: [
    // Open: SEC done in 3 days (normal), the mayor's permit in 10 (amber), the COR at the BIR for 15 so far (red).
    {
      id: "k1",
      kind: "New business",
      title: "New business",
      details: ["City / municipality: Iloilo City"],
      status: "open",
      openedAt: "2026-11-02T01:00:00Z",
      openedBy: "Owner",
      closedAt: null,
      closedBy: null,
      targetDate: "2026-11-28",
      notes: "Rush: the client signs a lease on 1 December.",
      cancelReason: null,
      steps: [
        regStep({ id: "s1", code: "sec", agency: "SEC", label: "SEC registration", referenceLabel: "SEC reg. no.", sortOrder: 1, status: "done", referenceNo: "CS2026-1111", doneOn: "2026-11-05", governmentFee: 2000, notes: "Name verified first.", statusChangedAt: "2026-11-05T06:30:00Z", files: ["SEC certificate.pdf", "Articles.pdf"] }),
        regStep({ id: "s2", code: "barangay", agency: "Barangay", label: "Barangay clearance", sortOrder: 2, status: "not_applicable", notes: "The client gets it.", statusChangedAt: "2026-11-02T01:00:00Z" }),
        regStep({ id: "s3", code: "mayors_permit", agency: "City Hall", label: "Mayor's permit", referenceLabel: "Permit no.", sortOrder: 3, status: "done", referenceNo: "MP-77", doneOn: "2026-11-15", governmentFee: 1500.5, statusChangedAt: "2026-11-15T03:00:00Z" }),
        regStep({ id: "s4", code: "bir_cor", agency: "BIR", label: "COR (Form 2303)", referenceLabel: "TIN", sortOrder: 4, status: "waiting_agency", notes: "Filed at RDO 074; | pipe in a note.", statusChangedAt: "2026-11-20T02:15:00Z" }),
        regStep({ id: "s5", code: "sss", agency: "SSS", label: "SSS employer number", sortOrder: 5, status: "waiting_client", notes: "Waiting for the signed R-1.", statusChangedAt: "2026-11-25T00:00:00Z" }),
      ],
    },
    {
      id: "k2",
      kind: "Annual renewal",
      title: "Annual renewal 2025",
      details: [],
      status: "completed",
      openedAt: "2025-01-05T01:00:00Z",
      openedBy: "Owner",
      closedAt: "2025-01-20T08:00:00Z",
      closedBy: "Ana Preparer",
      targetDate: "2025-01-20",
      notes: null,
      cancelReason: null,
      steps: [
        regStep({ id: "s6", code: "barangay", agency: "Barangay", label: "Barangay clearance", sortOrder: 1, status: "done", doneOn: "2025-01-08", governmentFee: 500, statusChangedAt: "2025-01-08T02:00:00Z" }),
        regStep({ id: "s7", code: "mayors_permit", agency: "City Hall", label: "Mayor's permit", sortOrder: 2, status: "done", doneOn: "2025-01-15", governmentFee: 3000, statusChangedAt: "2025-01-15T02:00:00Z" }),
      ],
    },
    {
      id: "k3",
      kind: "BIR update / SEC amendment",
      title: "BIR update / SEC amendment",
      details: ["Effective 2026-06-01", "Changes: Change of address (same city / RDO)"],
      status: "cancelled",
      openedAt: "2026-06-01T02:00:00Z",
      openedBy: null,
      closedAt: "2026-06-03T02:00:00Z",
      closedBy: "Owner",
      targetDate: null,
      notes: null,
      cancelReason: "The client stayed at the old address.",
      steps: [regStep({ id: "s8", code: "bir_1905", agency: "BIR", label: "Form 1905 filed", sortOrder: 1, status: "pending", statusChangedAt: "2026-06-01T02:00:00Z" })],
    },
  ],
});

/** A registration step, with the optional fields empty. */
export const regStep = (over: Partial<WikiRegistrationStep> & Pick<WikiRegistrationStep, "id" | "code" | "agency" | "label" | "sortOrder" | "status" | "statusChangedAt">): WikiRegistrationStep => ({
  referenceLabel: "Reference no.",
  referenceNo: null,
  doneOn: null,
  governmentFee: null,
  notes: null,
  files: [],
  ...over,
});

