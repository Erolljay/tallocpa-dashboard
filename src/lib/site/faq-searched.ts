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
          "It depends on the volume of your documents and on the taxes you file. At Tallo CPA, bookkeeping starts at PHP 1,500 a month for up to 150 documents, and is PHP 2,500 for 151 to 300. We quote larger volumes separately.",
          "We count your sales invoices, receipts, purchases and 2307s. Our base fee and the returns you file, such as VAT or percentage tax, are added to the bookkeeping fee, and the quote form works out the total for you.",
        ],
        link: { href: "/services/bookkeeping", label: "What our bookkeeping covers" },
      },
    ],
  },
  {
    title: "BIR records and registration",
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
    ],
  },
];
