import type { Faq } from "./content";

/**
 * Questions people type into search engines, answered by the Owner. Add a question
 * here only when it was seen in Google Search Console or in a search engine's own
 * suggestions, and only with an answer the Owner has given or confirmed.
 *
 * OWNER REVIEW: tax answers name the Tax Code section and the BIR issuance they rest
 * on. Fees here must match the active fee schedule (the quote form reads it live;
 * this page does not), so update both together.
 */
export const SEARCHED_FAQ_GROUPS: { title: string; items: Faq[] }[] = [
  {
    title: "Bookkeeping",
    items: [
      {
        q: "How much is monthly bookkeeping in the Philippines?",
        a: [
          "It depends on the volume of your documents and on the taxes you file. If you only need tax compliance, our fee starts at PHP 2,000 a month. If you also need bookkeeping, it starts at PHP 3,500 a month for up to 150 documents, and PHP 4,500 for 151 to 300. We quote larger volumes separately.",
          "Your monthly and quarterly BIR returns are included in both. The fee is higher if you are VAT-registered, withhold taxes or have employees, and the quote form works out your monthly total.",
          "For the volume, we count your sales invoices, receipts, purchases and 2307s.",
        ],
        link: { href: "/services/bookkeeping", label: "What our bookkeeping covers" },
      },
    ],
  },
  {
    title: "BIR, SSS and registration",
    items: [
      {
        q: "Where can I get a copy of my income tax return?",
        a: [
          "If you are an employee, ask your employer for your BIR Form 2316, the certificate of your pay and the tax withheld for the year. If you had only one employer, no other income and the right tax was withheld, you do not file a return of your own, and the 2316 your employer files takes its place (Section 51-A of the Tax Code).",
          "If you have a business or practice a profession, you file the return yourself, so your copy is where you filed it: the copy you saved in eBIRForms with the BIR's confirmation email, or your eFPS account.",
          "We can also prepare and file your returns for you. Our clients open their filed returns in our client portal.",
        ],
        link: { href: "/client-portal", label: "See the client portal" },
      },
      {
        q: "How do I check if a BIR Letter of Authority is legit?",
        a: [
          "Open REVIE, the chatbot on the BIR website, and choose the LOA Verifier. Enter your TIN, your registered name and the LOA case number exactly as they appear on the letter (RMC No. 5-2026).",
          "If the result is LOA NOT FOUND, do not pay anyone or hand over your books yet. Send a copy to the BIR for manual checking, and call us so we can look at it with you. LOA FOUND means the letter is in the BIR's records. It does not settle every question about the audit.",
        ],
        link: { href: "/insights/revie-bir-chatbot", label: "How to use REVIE, step by step" },
      },
      {
        q: "How do I check my BIR open cases online?",
        a: [
          "We know of no BIR page where you can see your own open cases online. Go to the Revenue District Office (RDO) where you are registered and ask at the information desk inside.",
          "Tallo CPA can also help you check.",
        ],
        link: { href: "/contact", label: "Ask us to help" },
      },
      {
        q: "What is the BIR penalty for late filing?",
        a: [
          "Only the BIR can set the penalties, so an amount that you or anyone else works out is just an estimate. Go to your RDO, have the penalties computed there, then pay at any authorized agent bank (RMC No. 87-2024).",
          "As a guide, if tax is due the surcharge is 25% of the tax (Section 248 of the Tax Code), plus interest of 12% a year until you pay (Section 249). Micro and small taxpayers, with gross sales below PHP 20 million a year, pay a 10% surcharge and 6% interest under RR No. 6-2024. The surcharge is 50% for willful neglect to file or a fraudulent return.",
          "The BIR usually adds a compromise penalty from its schedule in RMO No. 7-2015, even when no tax is due.",
        ],
      },
      {
        q: "Do I still pay the BIR annual registration fee?",
        a: [
          "No. The Ease of Paying Taxes Act (RA 11976) ended the PHP 500 annual registration fee, and the BIR stopped collecting it on January 22, 2024 (RMC No. 14-2024). You no longer file Form 0605 for it every January.",
          "Form 0605 itself is still used for some other BIR payments.",
        ],
      },
      {
        q: "What do I need to start a business in the Philippines?",
        a: [
          "If you are on your own as a sole proprietor, register your business name with the DTI. A corporation or a partnership registers with the SEC.",
          "You also need to register with the city or municipal hall where the business is located, for your mayor's permit, and with the BIR on or before the day you start (Section 236 of the Tax Code).",
          "Tallo CPA can help you with these registrations.",
        ],
        link: { href: "/start?status=new", label: "Ask us to help you register" },
      },
      {
        q: "How do I change from non-VAT to VAT?",
        a: [
          "Update your BIR registration by filing Form 1905 with your RDO. You must register for VAT once your gross sales go over PHP 3 million in the past 12 months, or when you have good reason to expect that they will in the next 12 months (Section 236(F) of the Tax Code).",
          "Update within the month after the month you go over. VAT applies from the first day of that month (RR No. 8-2018), so get your VAT invoices ready. If you do not register, you still owe the VAT, without the input tax on your purchases for that period.",
          "Tallo CPA can process the update for you.",
        ],
        link: { href: "/contact", label: "Ask us to process it" },
      },
      {
        q: "Should I choose the 8% income tax rate or the graduated rates?",
        a: [
          "It depends on your industry and on the services or goods you sell. For a consultation, message us.",
          "You can choose 8% only if you are self-employed or a professional, not VAT-registered, with gross sales of PHP 3 million or less. You choose on your first quarter return, and you cannot change it for that year (Section 24(A)(2)(b) of the Tax Code and RR No. 8-2018).",
        ],
        link: { href: "/contact", label: "Message us" },
      },
      {
        q: "When are audited financial statements required?",
        a: [
          "For the BIR, when your gross sales or revenue for the year is more than PHP 3 million. Your books then have to be audited every year by an independent CPA (Section 232 of the Tax Code). This covers sole proprietors as well as corporations.",
          "Corporations also follow the SEC's own limit, which is on total assets or total liabilities. If either is more than PHP 3 million, the SEC requires audited financial statements. If both are PHP 3 million or less, the corporation submits its financial statements with a Statement of Management's Responsibility signed under oath instead. This applies to fiscal years ending on or after December 31, 2025 (SEC Memorandum Circular No. 4, series of 2026).",
          "The two limits are separate. A corporation under the SEC limit still needs an audit for the BIR if its sales are more than PHP 3 million. Groups A, B and C under SRC Rule 68, and corporations that the SEC treats as vested with public interest, are audited at any size.",
        ],
        link: { href: "/services/audit", label: "Our audit service" },
      },
      {
        q: "How do I close my business in the BIR?",
        a: [
          "File BIR Form 1905 with the RDO where you are registered. You can file in person, by email from your BIR-registered address, or online through ORUS or the TRRA Portal (RMC No. 47-2026). Bring your unused invoices with a list of them, and your Certificate of Registration and other BIR permits. If you are VAT-registered, add a list of your ending inventory.",
          "Then file your final returns up to the closing date and pay any tax due. Micro taxpayers with no open cases get their tax clearance within three working days, without a mandatory audit.",
          "If you stop operating without filing the closure, you stay liable for the returns and the penalties. Tallo CPA can process the closure for you.",
        ],
        link: { href: "/contact", label: "Ask us to process it" },
      },
      {
        q: "How do I register my books of accounts in ORUS?",
        a: [
          "Log in to ORUS, the BIR's online registration system, open Secondary Registration and choose Register Book of Account. Enter the details of each book and submit. ORUS then gives you a QR stamp, which you paste on the first page of a manual or loose-leaf book (RMC No. 3-2023).",
          "New businesses register manual books before the deadline of their first quarterly or annual income tax return, whichever comes first. After that, you register a new set before the pages run out, not every year. Loose-leaf books are registered within 15 days after your taxable year ends, and computerized books within 30 days.",
          "If ORUS is down, you can register at your RDO with the BIR's advisory or a screenshot of the error (RMC No. 4-2026). Tallo CPA can help you register your books.",
        ],
        link: { href: "https://bir-cdn.bir.gov.ph/local/pdf/RMC%20No.%203-2023%20Attachment.pdf", label: "The BIR's own ORUS guide (PDF)" },
      },
      {
        q: "How much is the SSS contribution for voluntary members and OFWs?",
        a: [
          "It depends on the monthly salary credit you pay on. SSS has a separate table for voluntary members and another for land-based OFWs, and the tables in effect since January 2025 are on its website.",
        ],
        link: { href: "https://www.sss.gov.ph/sss-contribution-table/", label: "SSS contribution table (sss.gov.ph)" },
      },
    ],
  },
  {
    title: "Cloud accounting and automation",
    items: [
      {
        q: "What is cloud accounting, and how does it help a small business?",
        a: [
          "Cloud accounting keeps your books online, so you can see your sales, expenses and cash in real time from any device. For a small business, that means fewer surprises at tax time and faster decisions, and your accountant works on the same up-to-date books.",
          "Tallo CPA sets up cloud accounting for businesses in Iloilo.",
        ],
      },
      {
        q: "How do I move my books from Excel to QuickBooks?",
        a: [
          "Choose a start date and save your Excel lists as CSV files. Import your chart of accounts first, then your customers and suppliers, your products and services, and your unpaid invoices and bills. Enter your opening balances as of the start date.",
          "Before you move, decide who will keep the new books updated. Cloud accounting is no use if your staff do not use it.",
          "This is why we suggest automation. Your team keeps working the usual way, the automation gets the data from your receipts and invoices and prepares the entries, and a person approves them before they are posted. Nobody has to type each entry into software or a spreadsheet.",
        ],
        guide: { href: "https://quickbooks.intuit.com/learn-support/en-global/help-article/import-export-files/import-data-software-quickbooks-online/L6LbxyKFZ_ROW_en", label: "QuickBooks' own guide to importing your data" },
        link: { href: "/services/ai-and-business-automation", label: "AI and business automation" },
      },
      {
        q: "Which accounting work can I automate with AI?",
        a: [
          "Data entry, which means recording and classifying your transactions. AI reads your receipts and invoices, gets the details for each entry and suggests the account it belongs to, so your staff do not type them in one by one.",
          "AI can also prepare your subsidiary ledgers, match your bank transactions with your books for the bank reconciliation, and flag what does not match.",
          "Keep a person in the loop. An accountant reviews each entry before it is posted to your books, and checks the ledgers and the reconciliation.",
          "Tallo CPA can review your current workflow and show you how to integrate AI into it. We can then help you design your automation and set it up.",
        ],
        link: { href: "/services/ai-and-business-automation", label: "AI and business automation" },
      },
    ],
  },
];
