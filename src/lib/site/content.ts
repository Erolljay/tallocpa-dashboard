/**
 * Copy for the public website. OWNER REVIEW: every line here is public advertising
 * by a CPA in public practice and falls under the BOA Code of Ethics. It is kept
 * factual on purpose: no testimonials, client names, rankings, statistics, years of
 * experience or prices (fees are shown only by the instant-quote calculator and in
 * the bookkeeping price answer in faq-searched.ts, whose wording the Owner approved).
 * Check the BIR references (form numbers, due dates) against current issuances
 * before each filing season; they change by revenue regulation.
 */

import { SEARCHED_FAQ_GROUPS } from "./faq-searched";

export interface Service {
  slug: string;
  name: string;
  /** A shorter name where space is tight (footer). */
  shortName?: string;
  /** A few words for the home page index. */
  short: string;
  /** One line for lists and link previews. */
  summary: string;
  /** The opening paragraph of the service page. */
  intro: string;
  /** What the engagement covers. */
  includes: string[];
  /** How the engagement runs, in order (advisory services). */
  steps?: { title: string; body: string }[];
  /** Who usually engages it. */
  forWhom: string;
  /** Plain notes that matter (scope limits, independence). */
  notes?: string[];
  /** Where AI helps on this service: only what the firm's system does today. */
  aiHelps: string[];
  /** What stays with people on this service. */
  peopleDo: string[];
  /** SEO: the page's primary search phrase, its title (60 characters at most), meta description (155 at most) and H1. */
  keyword: string;
  seoTitle: string;
  metaDescription: string;
  h1: string;
  /** The opening paragraph under the H1, carrying the keyword naturally. */
  opening: string;
  /** Services linked from this one. */
  related: string[];
  group: ServiceGroup;
}

export type ServiceGroup = "accounting" | "advisory" | "assurance";
export const SERVICE_GROUPS: Record<ServiceGroup, string> = {
  accounting: "Accounting and tax",
  advisory: "Advisory",
  assurance: "Assurance",
};

export const SERVICES: Service[] = [
  {
    slug: "bookkeeping",
    keyword: "bookkeeping services Philippines",
    seoTitle: "Bookkeeping Services in the Philippines | Tallo CPA",
    metaDescription: "Bookkeeping services from our Iloilo City office, for businesses in Iloilo and nationwide: books of accounts kept in BIR form, reconciled monthly.",
    h1: "Bookkeeping services",
    opening: "Bookkeeping services for Philippine businesses: your sales, purchases and bank activity recorded every month, in books of accounts kept the way the BIR requires.",
    related: ["tax-compliance", "cloud-accounting", "accounting-outsourcing"],
    group: "accounting",
    short: "Monthly books, kept current",
    name: "Bookkeeping",
    summary: "Books of accounts kept current every month, ready for your returns and your decisions.",
    intro:
      "We record your sales, purchases, expenses and bank activity each month and keep your books of accounts in the form the BIR requires, so your returns are filed from records that agree with them.",
    includes: [
      "Monthly recording of sales, purchases, expenses and payroll from your documents",
      "Bank and e-wallet reconciliation",
      "Journals and ledgers in manual, loose-leaf or computerized form",
      "Monthly financial reports: income statement and balance sheet",
      "Year-end closing and the schedules your annual return needs",
    ],
    forWhom: "Self-employed professionals, sole proprietors, partnerships and corporations that want the books kept by a CPA firm rather than in-house.",
    aiHelps: [
      "Reads each receipt and invoice you upload and flags a wrong TIN, a VAT that is not 12%, a total that does not add up, a duplicate or an odd date.",
      "Suggests the account title for each entry from your own history.",
    ],
    peopleDo: [
      "Staff check each flag and accept the document, fix it or return it to you.",
      "Staff post the entries. Posted entries cannot be changed.",
    ],
  },
  {
    slug: "tax-compliance",
    keyword: "BIR tax compliance services",
    seoTitle: "BIR Tax Compliance Services | Tallo CPA",
    metaDescription: "BIR tax compliance services: VAT or percentage tax, withholding, income tax and annual information returns, prepared from your books and filed for you.",
    h1: "BIR tax compliance services",
    opening: "BIR tax compliance services from our office in Iloilo City, for businesses in Iloilo and nationwide: we prepare each return from your books, you approve it in the client portal, and we file it on the BIR's schedule.",
    related: ["bookkeeping", "accounting-outsourcing", "audit"],
    group: "accounting",
    short: "VAT, withholding and income tax returns",
    name: "Tax compliance",
    summary: "BIR returns prepared and filed on time: VAT or percentage tax, withholding, income tax and annual information returns.",
    intro:
      "We prepare and file the returns your registration requires, on the BIR's schedule, and keep the alphalists and eSubmission files that go with them. You approve each return in the client portal before it is filed.",
    includes: [
      "VAT (2550Q) or percentage tax (2551Q) returns",
      "Withholding on compensation and expanded withholding (1601-C, 0619-E, 1601-EQ)",
      "Quarterly and annual income tax returns (1701Q, 1701, 1702Q, 1702)",
      "Annual information returns and alphalists (1604-C, 1604-E) by eSubmission",
      "Certificates of withholding (2307, 2316)",
      "A filing calendar built from your Certificate of Registration",
    ],
    forWhom: "Any registered taxpayer: individuals in business, OPCs, partnerships, corporations and non-stock organizations.",
    aiHelps: [
      "Compares each return with earlier months, your 2307s and the VAT threshold, and drafts a review memo.",
      "Matches BIR confirmations, BIR notices and bank payment emails to the right return.",
    ],
    peopleDo: [
      "A reviewer reviews each return, you approve it in the client portal, and the CPA gives the final approval.",
      "Staff attach the proof of filing and payment. The firm files and pays.",
    ],
  },
  {
    slug: "accounting-outsourcing",
    keyword: "accounting outsourcing Philippines",
    seoTitle: "Accounting Outsourcing in the Philippines | Tallo CPA",
    metaDescription: "Accounting outsourcing for Philippine businesses: monthly close, payables, receivables and payroll records, and management reports, run by a CPA firm.",
    h1: "Accounting outsourcing",
    opening: "Accounting outsourcing for Philippine businesses: we run the records, reconciliations, monthly close and reports, so you need not build an accounting team.",
    related: ["bookkeeping", "tax-compliance", "business-process-automation"],
    group: "accounting",
    short: "Your accounting function, run for you",
    name: "Accounting outsourcing",
    summary: "The accounting function run for you: books, payables and receivables records, payroll records and reports.",
    intro:
      "For businesses that would rather not build an accounting team, we run the function end to end: the records, the reconciliations, the monthly close and the reports management needs, alongside your tax compliance.",
    includes: [
      "Monthly close and management reports",
      "Accounts payable and receivable records and aging",
      "Payroll computation records and the government remittance schedules",
      "Fixed asset register and depreciation",
      "Coordination with your auditor at year-end",
    ],
    forWhom: "Growing businesses and corporations that need a complete accounting function without hiring for each role.",
    aiHelps: [
      "Reads the documents you upload and flags problems such as a wrong TIN, a duplicate or a total that does not add up.",
      "Suggests the account title for each entry from your own history.",
    ],
    peopleDo: [
      "Staff check each flag and post the entries. Posted entries cannot be changed.",
      "Staff do the reconciliations, the monthly close and the reports.",
    ],
  },
  {
    slug: "cloud-accounting",
    keyword: "cloud accounting Iloilo",
    seoTitle: "Cloud Accounting in Iloilo City | Tallo CPA",
    metaDescription: "Cloud accounting setup in Iloilo City on Xero, QuickBooks or Tallo Cloud Books: books moved online, balances checked, your team trained.",
    h1: "Cloud accounting setup in Iloilo",
    opening: "We are a digital-first accounting firm in Iloilo City. We move your books from notebooks, spreadsheets or older software to an online accounting system, for businesses in Iloilo and across the Philippines.",
    related: ["business-process-automation", "bookkeeping", "accounting-outsourcing"],
    group: "advisory",
    short: "Your books, moved online",
    name: "Cloud accounting setup",
    shortName: "Cloud accounting",
    summary: "Your books moved from notebooks, spreadsheets or older software to an online accounting system, with your team trained to use it.",
    intro:
      "We look at how you keep your books today, set up an online accounting system around your business, bring in your opening balances and train the people who will use it.",
    includes: [
      "Review of how you keep your books today, on paper, in spreadsheets or in older software",
      "Setup on Xero, QuickBooks or Tallo Cloud Books, whichever suits your business",
      "A chart of accounts set up for your business and the returns you file",
      "Opening balances brought in and checked against your last closed records",
      "A way to send receipts, invoices and bank statements online, by photo or by file",
      "Financial reports you can open online",
      "Training for the people who will use it",
    ],
    steps: [
      { title: "Review", body: "We go through your current records and how they reach your accountant." },
      { title: "Set up", body: "You choose the software with us, then we build the chart of accounts and agree on who gets access." },
      { title: "Move", body: "We bring in your opening balances and check them against your last closed records." },
      { title: "Train", body: "Your team learns to send documents and read the reports." },
    ],
    forWhom: "Businesses in Iloilo and nationwide that still keep their books on paper or in spreadsheets, or whose records sit on one computer in the office.",
    notes: [
      "Tallo Cloud Books is a service of our firm: we set it up for you and support you while you use it.",
      "We scope and quote each setup after we see how you keep your books today.",
      "This service does not cover registering a computerized accounting system (CAS) with the BIR.",
      "To stay independent, we do not design or run the systems behind financial statements we audit.",
    ],
    aiHelps: [
      "Drafts the setup checklist, with the chart of accounts and opening balances, for our staff to complete.",
      "Reads the receipts and invoices you send us and flags what looks wrong.",
      "When we keep your books, suggests the account title for each entry from your own history.",
    ],
    peopleDo: [
      "People review your records and check the opening balances.",
      "Staff check each flag before an entry is posted.",
      "People train your team.",
    ],
  },
  {
    slug: "business-process-automation",
    keyword: "business process automation Iloilo",
    seoTitle: "Business Process Automation in Iloilo | Tallo CPA",
    metaDescription: "Business process automation by a CPA firm in Iloilo City: we map how your work runs, then automate the repeated accounting and office steps.",
    h1: "Business process automation",
    opening: "We map how the work around your accounting runs today, then automate the steps your team repeats every month. A person still approves what matters. We work with businesses in Iloilo and across the Philippines.",
    related: ["cloud-accounting", "accounting-outsourcing", "bookkeeping"],
    group: "advisory",
    short: "Your process mapped, the repeated steps automated",
    name: "Business process automation",
    summary: "Your process mapped step by step, then the repeated work automated, with a person approving what matters.",
    intro:
      "We map how your work runs today, agree with you which repeated steps to automate, and build them with the same kind of tools we run in our own firm. A person stays in charge of every approval.",
    includes: [
      "A map of how the work runs today: each step, who does it and where it waits",
      "A list of the steps worth automating and the steps that should stay with a person",
      "Document intake: receipts and invoices sent by photo, read by OCR and AI, checked by a person before they are recorded",
      "Matching of payment emails and bank records to the invoices and bills they settle",
      "Scheduled reminders for documents, deadlines and collections",
      "AI assistants that draft routine work for a person to approve",
      "Training for the people who will use it",
    ],
    steps: [
      { title: "Map", body: "We go through the work with your team and write down each step as it is done today." },
      { title: "Choose", body: "You decide with us which repeated steps to automate first." },
      { title: "Build and test", body: "We build each automation, and people test it before your team relies on it." },
      { title: "Train", body: "Your team learns to run it and to check its work." },
    ],
    forWhom: "Businesses whose teams repeat the same steps every month: collecting receipts, chasing documents, matching payments and sending reminders.",
    notes: [
      "We scope and quote each automation after we see how your work runs today.",
      "This service does not cover registering a computerized accounting system (CAS) with the BIR.",
      "To stay independent, we do not design or run the systems behind financial statements we audit.",
    ],
    aiHelps: [
      "Reads the receipts and invoices you send and flags what looks wrong.",
      "Matches payment emails and bank records to the invoices and bills they settle.",
      "Drafts routine messages, such as document requests and payment reminders, for a person to approve.",
    ],
    peopleDo: [
      "People map your process and decide which steps to automate.",
      "People test each automation before your team uses it.",
      "People train your staff, and a person approves anything that goes out in your name.",
    ],
  },
  {
    slug: "audit",
    keyword: "auditor in Iloilo City",
    seoTitle: "Auditor in Iloilo City | Financial Statement Audit",
    metaDescription: "Financial statement audit by an independent auditor in Iloilo City, under the Philippine Standards on Auditing, for your BIR return and SEC filing.",
    h1: "Financial statement audit",
    opening: "A financial statement audit under the Philippine Standards on Auditing, by an independent auditor in Iloilo City, with the auditor's report for your annual income tax return and SEC filing.",
    related: ["agreed-upon-procedures", "accounting-outsourcing", "tax-compliance"],
    group: "assurance",
    short: "Financial statements, audited",
    name: "Audit",
    summary: "Audit of financial statements under the Philippine Standards on Auditing, for filing with the BIR and the SEC.",
    intro:
      "We audit annual financial statements under the Philippine Standards on Auditing and issue the auditor's report that accompanies your annual income tax return and, for corporations, your filing with the SEC.",
    includes: [
      "Planning and risk assessment",
      "Testing of balances and transactions",
      "Auditor's report on the financial statements",
      "The supplementary schedules the BIR and SEC require",
    ],
    forWhom: "Businesses whose gross sales or receipts require audited financial statements, and organizations that need an audit for lenders or members.",
    notes: ["To stay independent, we do not audit financial statements we prepared or books we keep."],
    aiHelps: [
      "Helps read and organize the documents you provide.",
      "Helps prepare the working papers from them.",
    ],
    peopleDo: [
      "People plan the audit and perform the audit procedures.",
      "The CPA applies professional judgment, forms the opinion and signs the auditor's report.",
    ],
  },
  {
    slug: "agreed-upon-procedures",
    keyword: "agreed-upon procedures engagement",
    seoTitle: "Agreed-Upon Procedures Engagements | Tallo CPA",
    metaDescription: "Agreed-upon procedures engagements: specific procedures on specific figures or controls, reported as factual findings for a lender, grantor or regulator.",
    h1: "Agreed-upon procedures",
    opening: "An agreed-upon procedures engagement answers a narrow question: we perform the procedures you and the report's users agree on and report factual findings.",
    related: ["audit", "accounting-outsourcing", "tax-compliance"],
    group: "assurance",
    short: "Specific checks, factual findings",
    name: "Agreed-upon procedures",
    summary: "Specific procedures performed on specific information, reported as factual findings.",
    intro:
      "An agreed-upon procedures engagement answers a narrow question: we perform the procedures you and the report's users agree on and report what we found, without giving an opinion. It suits checks a lender, grantor, franchisor or regulator asks for.",
    includes: [
      "Agreeing the procedures and the subject matter with you and the intended users",
      "Performing the procedures on the records",
      "A report of factual findings, under the Philippine standard on related services",
    ],
    forWhom: "Organizations asked by a lender, grantor, franchisor, landlord or regulator for a report on specific figures or controls.",
    aiHelps: [
      "Helps read and organize the records the procedures cover.",
      "Helps prepare the working papers from them.",
    ],
    peopleDo: [
      "People agree the procedures with you and the intended users, and perform them.",
      "The CPA reviews the findings and issues the report of factual findings.",
    ],
  },
];

export const serviceBySlug = (slug: string) => SERVICES.find((s) => s.slug === slug) ?? null;


export interface Faq {
  q: string;
  a: string[];
  /** A page on this site with more on the answer, linked under it. */
  link?: { href: string; label: string };
  /** The software maker's own instructions, linked above it. */
  guide?: { href: string; label: string };
}

/** OWNER REVIEW: answers are general information, not advice for a particular taxpayer. */
export const FAQ_GROUPS: { title: string; items: Faq[] }[] = [
  {
    title: "What we do",
    items: [
      {
        q: "What services does Tallo CPA offer?",
        a: [
          "We offer cloud accounting, bookkeeping, BIR tax compliance, accounting outsourcing, business process automation, financial statement audits and agreed-upon procedures. We also do one-off jobs such as registrations and permits.",
          "Our office is in Iloilo City, and we serve businesses across the Philippines.",
        ],
        link: { href: "/services", label: "See all our services" },
      },
      {
        q: "How do you file my BIR returns?",
        a: [
          "We prepare each return from your books, and a reviewer on our team checks it. You approve it in the client portal, the CPA gives the final approval, and then we file it with the BIR. We do not file a return until you approve it.",
          "We set up your filing calendar from your Certificate of Registration (Form 2303), so you know which returns are due and when.",
        ],
        link: { href: "/services/tax-compliance", label: "What our tax compliance covers" },
      },
      {
        q: "Can you keep my books and audit them too?",
        a: [
          "No. To stay independent, we do not audit financial statements we prepared or books we keep.",
          "If we keep your books, another CPA has to audit them, and in accounting outsourcing we coordinate with that auditor at year-end. If you want us to be your auditor, someone else has to keep the books and prepare the financial statements.",
        ],
        link: { href: "/services/audit", label: "Our audit service" },
      },
      {
        q: "What does accounting outsourcing include?",
        a: [
          "We do the monthly close and management reports, keep your payables and receivables records, prepare your payroll records and government remittance schedules, and maintain your fixed asset register. We also coordinate with your auditor at year-end.",
          "It is for a business that needs a complete accounting function without hiring for each role. If you only need your books recorded every month, bookkeeping is enough.",
        ],
        link: { href: "/services/accounting-outsourcing", label: "What outsourcing covers" },
      },
      {
        q: "Do you act as a court-appointed liquidator or receiver?",
        a: [
          "Yes. Our practice lead, Eroll Jay C. Tallo, CPA, serves as a court-appointed liquidator and receiver.",
          "The court makes the appointment, so this work does not go through our quote form. If you have a question about it, message us.",
        ],
        link: { href: "/contact", label: "Message us" },
      },
    ],
  },
  ...SEARCHED_FAQ_GROUPS,
  {
    title: "BIR deadlines",
    items: [
      {
        q: "When are monthly withholding taxes due?",
        a: [
          "Withholding on compensation (1601-C) and expanded withholding for the first two months of a quarter (0619-E) are due on the 10th of the following month for manual and eBIRForms filers. eFPS filers file on staggered dates set by their industry group.",
          "The withholding on compensation for December is due on January 15.",
        ],
      },
      {
        q: "When are quarterly VAT and percentage tax returns due?",
        a: ["The quarterly VAT return (2550Q) and the quarterly percentage tax return (2551Q) are due on the 25th day after the close of each taxable quarter."],
      },
      {
        q: "When can I file my income tax return in 2027?",
        a: [
          "The return you file in 2027 covers your 2026 income and is due on or before April 15, 2027. The Tax Code sets only the last day, so you can file as soon as your 2026 records and withholding certificates are complete.",
          "The return for your 2027 income comes a year later. It is due on April 15, 2028, which is a Saturday, so it moves to the next working day, Monday, April 17, 2028.",
          "Corporations on a fiscal year file on or before the 15th day of the fourth month after their year ends. Check your BIR Certificate of Registration (Form 2303) too, because it lists the taxes you are registered for and when each return is due.",
          "The rules are in Sections 51(C)(1) and 77(B) of the Tax Code, and RMC No. 65-2016 for due dates that fall on a weekend or holiday.",
        ],
        link: { href: "/resources/bir-tax-calendar-2027", label: "See every 2027 BIR deadline" },
      },
      {
        q: "When are quarterly income tax returns due?",
        a: [
          "Quarterly returns for individuals (1701Q) are due on May 15, August 15 and November 15. Quarterly returns for corporations (1702Q) are due 60 days after the close of each of the first three quarters.",
        ],
      },
      {
        q: "What are the annual information returns?",
        a: [
          "Employers file the annual information return of income taxes withheld on compensation (1604-C) with its alphalist by January 31. Withholding agents file the annual information return of creditable and final withholding (1604-E) by March 1. Alphalists are sent to the BIR through eSubmission.",
        ],
      },
      {
        q: "What happens if a deadline falls on a weekend or holiday?",
        a: ["The return is due on the next working day. The BIR also extends deadlines from time to time by revenue memorandum circular; we file on the date in force."],
      },
    ],
  },
  {
    title: "Working with us",
    items: [
      {
        q: "How do I get a quote?",
        a: ["Press Get a quote and tell us your industry, how your business is registered, and the taxes you file: VAT or percentage tax, 1601-C, 0619-E and 1601-EQ, and income tax. The quote form works out the fee for those answers from our fee schedule and sends your request to us.", "The quote shows your monthly fee, and a one-time catch-up if your books and returns are behind. Annual work (your annual income tax return with financial statements, 1604-C, 1604-E, SAWT) and one-off jobs such as registrations and permits are priced in your proposal."],
      },
      {
        q: "What do you need to start?",
        a: [
          "For a quote, only your answers: industry, how you are registered and the taxes you file. No documents yet.",
          "Once you engage us, we ask for your Certificate of Registration (Form 2303) and the last returns filed, and set up your filing calendar from them.",
        ],
      },
      {
        q: "We are behind on filings. Can you help?",
        a: ["Yes. We list what is open with the BIR, file the missing returns in order, and explain the penalties the late filings carry before they are filed."],
      },
      {
        q: "How do I send documents and approve returns?",
        a: [
          "Through the client portal. You upload receipts and statements there, approve each return before it is filed, and see the filed returns, your statements of account and your payments in one place.",
        ],
      },
      {
        q: "How do I pay?",
        a: ["Your statement of account in the client portal shows the amount due and a QR code you can pay with your bank or e-wallet app."],
      },
      {
        q: "Do you work with businesses outside our city?",
        a: ["Yes. We serve businesses across the Philippines. Documents, approvals and payments all go through the client portal, and meetings can be held by video call."],
      },
    ],
  },
  {
    title: "AI and your records",
    items: [
      {
        q: "Does AI file my returns?",
        a: [
          "No. AI reads the documents you upload and flags possible errors. Our staff check the work and prepare each return, you approve it in the portal, and a CPA gives the final approval before it is filed.",
          "AI never files, pays, approves or signs anything, and it never sets a tax due, deadline or total. Those come from tested calculations in our system.",
        ],
      },
      {
        q: "Who sees my documents?",
        a: [
          "You see your own business only. Our staff access is set by role and enforced by the database. The OCR and AI services that read documents act only on our instructions, to do your work. Our privacy notice explains how your information is handled.",
        ],
      },
      {
        q: "Can I ask that a person, not AI, reads my documents?",
        a: ["Yes, you can ask. Send a data privacy request, as our privacy notice explains, and we will agree with you how your documents are handled."],
      },
      {
        q: "What happens if AI gets something wrong?",
        a: [
          "Every AI suggestion is checked by our staff before it reaches your books, and every return is reviewed before you see it. If you spot something wrong, ask us under Requests in the portal and we will review it.",
        ],
      },
    ],
  },
];

/**
 * What AI does and what people do, step by step (the /ai page; the first rows on the
 * home page). OWNER REVIEW: describes TalloCPA OS as it works today; keep each row true.
 */
export const AI_SPLIT: { step: string; ai: string; people: string }[] = [
  {
    step: "Documents you upload",
    ai: "Reads each receipt and invoice, and flags a wrong TIN, a VAT that is not 12%, a total that does not add up, a duplicate or an odd date.",
    people: "Our staff check each flag and accept, fix or return the document to you.",
  },
  {
    step: "Your books",
    ai: "Suggests the account title from your own history.",
    people: "Our staff post the entries. Posted entries cannot be changed.",
  },
  {
    step: "Your returns",
    ai: "Compares the return with earlier months, your 2307s and the VAT threshold, and drafts a review memo.",
    people: "A reviewer reviews it, you approve it, and a CPA gives the final approval.",
  },
  {
    step: "BIR mail and payments",
    ai: "Matches BIR confirmations, notices and bank payment emails to the right return, and flags urgent notices such as a Letter of Authority.",
    people: "Our staff attach the proof. We file and pay.",
  },
  {
    step: "Billing",
    ai: "Drafts payment reminders.",
    people: "The CPA approves every reminder before it is sent.",
  },
  {
    step: "New clients",
    ai: "Drafts the setup checklist for a new client: engagement, chart of accounts and opening balances.",
    people: "Our staff check and complete each draft before it is used.",
  },
  {
    step: "BIR registration",
    ai: "Drafts the registration forms (1901, 1903 or 1905), lists the requirements still missing, and tracks how long each step is taking.",
    people: "Our staff check the forms before anything is submitted.",
  },
  {
    step: "Figures",
    ai: "Never types a tax due, deadline or total.",
    people: "Tax due, deadlines and totals come from tested calculations in our system.",
  },
];

/**
 * The /ai swimlane: one month of work in order, each step in the lane of whoever does it.
 * OWNER REVIEW: every step restates AI_SPLIT or HOW_STEPS above; keep them in step.
 * `signoff` marks the two approvals a return needs before it is filed.
 */
export type AiFlowLane = "you" | "ai" | "team";
export const AI_FLOW: { phase: string; steps: { lane: AiFlowLane; text: string; signoff?: boolean }[] }[] = [
  {
    phase: "Your documents",
    steps: [
      { lane: "you", text: "Upload receipts and invoices from your phone, any time before the monthly cutoff." },
      { lane: "ai", text: "Reads each one and flags a wrong TIN, a VAT that isn't 12%, a total that doesn't add up, a duplicate or an odd date." },
      { lane: "team", text: "Checks each flag, then accepts, fixes or returns the document to you." },
    ],
  },
  {
    phase: "Your books",
    steps: [
      { lane: "ai", text: "Suggests the account title from your own history." },
      { lane: "team", text: "Posts the entries. Posted entries can't be changed." },
      { lane: "you", text: "Confirm the month when everything is in." },
      { lane: "team", text: "Locks the month. Its books are final." },
    ],
  },
  {
    phase: "Your return",
    steps: [
      { lane: "ai", text: "Compares the return with earlier months, your 2307s and the VAT threshold, and drafts a memo for our reviewer." },
      { lane: "team", text: "A reviewer reviews the return." },
      { lane: "you", text: "Approve the return, or ask a question first.", signoff: true },
      { lane: "team", text: "The CPA gives the final approval.", signoff: true },
    ],
  },
  {
    phase: "Filing and proof",
    steps: [
      { lane: "team", text: "We file and pay before the BIR deadline." },
      { lane: "ai", text: "Matches the BIR confirmation and the bank payment email to the right return." },
      { lane: "team", text: "Attaches the proof. The filed copy lands in your portal." },
    ],
  },
];

/**
 * The /client-portal tour: the portal's screens in the order a client meets them, each
 * opened in the demo (src/lib/demo). OWNER REVIEW: describes the portal as it works today.
 */
export const PORTAL_TOUR: { href: string; title: string; body: string }[] = [
  { href: "/portal", title: "Home", body: "Everything that needs you this month in one list: returns to approve, what we asked you for, what you owe, and how your books stand." },
  { href: "/portal/upload", title: "Upload", body: "Snap a receipt or choose a file, or send it by Telegram. AI reads it; our staff check it." },
  { href: "/portal/billing", title: "Billing", body: "Your statement, paid by bank or e-wallet. Upload your proof and we match it to your statement." },
  { href: "/portal/returns", title: "Returns", body: "Each return waits for your approval before we file it. Filed returns and SSS, PhilHealth and Pag-IBIG contributions are here too." },
  { href: "/portal/reports", title: "Reports", body: "Your financial statements, books of account in the BIR loose-leaf format, 2307s, 2316s and filed returns, ready when you need them." },
  { href: "/portal/requests", title: "Requests", body: "Questions go here, and so do our requests to you, instead of a long email thread." },
];

/** How the platform works, from receipt to filed return. OWNER REVIEW: describes the portal as it works today. */
export const PLATFORM_FLOW: { verb: string; body: string }[] = [
  { verb: "Upload", body: "Receipts and bank statements, from your phone." },
  { verb: "Record", body: "Posted to your books every month." },
  { verb: "Prepare", body: "Returns and alphalists, from your books." },
  { verb: "Approve", body: "You approve each return, then a CPA gives the final approval." },
  { verb: "File", body: "Filed with the BIR, the copy in your portal." },
];

/** Security and privacy: factual statements only. OWNER REVIEW: keep each one true. */
export const SAFEGUARDS: { title: string; body: string }[] = [
  { title: "Data Privacy Act", body: "Personal information is handled under Republic Act No. 10173." },
  { title: "Access by role", body: "You see your own business only. Staff access is set by role and enforced by the database." },
  { title: "Private storage", body: "Uploaded documents are kept in private storage, never on public links." },
  { title: "Encrypted connections", body: "The site and the portal are served over HTTPS only." },
];

/**
 * The /how-we-work page: how bookkeeping and BIR compliance run each month, from data
 * intake to the filed return. OWNER REVIEW: describes the portal as it works today
 * (src/app/portal/**); keep each step true.
 */
/** A How we work step. `ai` says in one or two short sentences what AI does in the step (left out where it does nothing worth saying); `tour` links the matching client portal screen. */
export type HowStep = { id: string; title: string; body: string; ai?: string; tour?: string };

export const HOW_STEPS: HowStep[] = [
  { id: "calendar", title: "We set up your filing calendar", body: "We read your Certificate of Registration and set up every return you file, with its BIR deadline.", ai: "AI does not set your deadlines. They come from tested calculations." },
  { id: "upload", title: "You upload as the month goes", body: "Snap or choose files by category, any time in the month before the cutoff.", ai: "AI reads each receipt and invoice and flags a wrong TIN, a VAT that isn't 12%, a total that doesn't add up, a duplicate or an odd date.", tour: "/client-portal" },
  { id: "check", title: "We check and record", body: "We check each document and post it to your books. If something needs fixing, we ask you under Requests.", ai: "AI suggests the account title from your history. Our staff check each flag, then accept, fix or return the document, and post the entries themselves.", tour: "/client-portal" },
  { id: "confirm", title: "You confirm the month", body: "When everything is in, tap “I've sent everything”. The portal shows anything still missing first.", tour: "/client-portal" },
  { id: "lock", title: "The books are locked", body: "Once the month is checked and confirmed, we lock it. Its books are final." },
  { id: "approve", title: "You approve each return", body: "Each return waits under Returns with its tax due. Approve it, or ask a question first.", ai: "AI compares each return with earlier months, your 2307s and the VAT threshold and drafts a memo for our reviewer. After you approve, the CPA gives the final approval.", tour: "/client-portal" },
  { id: "file", title: "We file and pay before the BIR deadline", body: "Every approval and filing is scheduled months ahead, each with its BIR deadline. The filed copy lands in your portal.", ai: "AI matches BIR confirmations, notices and bank payment emails to the right return. Our staff attach the proof; AI never files or pays." },
  { id: "reports", title: "Your reports stay current", body: "Financial position, the last six months, loose-leaf books, filed returns, and your 2307s and 2316s.", tour: "/client-portal" },
  { id: "billing", title: "You pay by QR", body: "Your statement comes to the portal. Pay with your bank or e-wallet app and upload the proof.", ai: "AI drafts payment reminders. The CPA approves every reminder before it goes.", tour: "/client-portal" },
];
