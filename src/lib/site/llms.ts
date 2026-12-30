/**
 * The text of /llms.txt: a short Markdown summary of the firm and its public pages for AI
 * assistants (format: llmstxt.org). Pure, so it can be tested; src/app/llms.txt/route.ts
 * reads the brand and the posts and serves it.
 *
 * OWNER REVIEW: public advertising by a CPA in public practice, under the same rules as
 * content.ts. It says only what the website already says. Services, FAQ topics and posts
 * come from the same source as the sitemap, so a new one shows up here by itself; a page
 * added to SITE_PAGES needs a line in PAGES below (llms.test.ts fails until it has one).
 */
import type { SiteBrand } from "./brand";
import { PRACTITIONER, siteUrl } from "./config";
import { FAQ_GROUPS, SERVICES } from "./content";
import type { Post } from "./insights/markdown";

type LlmsPage = { path: string; name: string; note: string };

const FIRM_PAGES: LlmsPage[] = [
  { path: "/", name: "Home", note: "What the firm does and how a receipt becomes a filed return." },
  { path: "/about", name: "About the firm", note: "Who leads the firm and the team." },
  { path: "/how-we-work", name: "How we work", note: "The monthly steps for bookkeeping and BIR compliance, from uploaded documents to filed returns." },
  { path: "/ai", name: "How we use AI", note: "What AI does and what people do at each step of the work." },
  { path: "/client-portal", name: "Client portal tour", note: "How clients upload documents, approve returns, pay statements and get their reports." },
  { path: "/faq", name: "FAQ", note: `Questions and answers, by topic: ${FAQ_GROUPS.map((g) => g.title).join("; ")}.` },
  { path: "/contact", name: "Contact and quotes", note: "Phone, email, office address and the way to the quote form." },
  { path: "/privacy", name: "Privacy notice", note: "How personal information is handled, including document reading by AI." },
];

const REFERENCE_PAGES: LlmsPage[] = [
  { path: "/resources", name: "Resources", note: "All the calendars and tables below on one page." },
  { path: "/resources/bir-tax-calendar-2027", name: "BIR tax calendar 2027", note: "Every 2027 BIR filing and payment deadline by month, with weekend and holiday dates already moved and the legal basis." },
  { path: "/bir-filing-calendar", name: "BIR filing calendar", note: "The usual due day of each return, for any year, and who files it." },
  { path: "/resources/withholding-tax-table", name: "BIR withholding tax table", note: "Tax to withhold from salaries for monthly, semi-monthly, weekly and daily payroll." },
  { path: "/resources/sss-contribution-table", name: "SSS contribution table", note: "Employer and employee shares for each salary bracket." },
];

const INSIGHTS_PAGE: LlmsPage = {
  path: "/insights",
  name: "All Insights posts",
  note: "Tax and compliance updates in plain English, each with the issuance it comes from.",
};

/** Every fixed page the file links. */
export const PAGES: LlmsPage[] = [
  { path: "/services", name: "All services", note: "The full list, with what each one covers." },
  ...FIRM_PAGES,
  ...REFERENCE_PAGES,
  INSIGHTS_PAGE,
];

/** Newest posts listed one by one; the rest are on /insights. */
export const MAX_POSTS = 20;

/** One line of plain text that cannot break the list or the link it sits in. */
const line = (s: string) => s.replace(/\s+/g, " ").trim();
const item = (name: string, path: string, note: string) => `- [${line(name).replace(/[[\]]/g, "")}](${siteUrl(path)}): ${line(note)}`;
const page = (p: LlmsPage) => item(p.name, p.path, p.note);

export function llmsText(brand: SiteBrand, posts: Pick<Post, "slug" | "title" | "summary" | "date">[]): string {
  const name = brand.displayName;
  const facts = [
    `Led by ${PRACTITIONER}, in public practice in Iloilo City.`,
    brand.legalName && brand.legalName !== name && `Registered name: ${brand.legalName}.`,
    "Serves businesses across the Philippines. Documents, approvals and payments go through an online client portal, and meetings can be held by video call.",
    "AI reads the documents clients upload and flags possible errors. Staff check the work, the client approves each return, and a CPA gives the final approval before it is filed. AI never files, pays, approves or signs anything.",
    "To stay independent, the firm does not audit financial statements it prepared or books it keeps.",
    brand.businessAddress && `Office: ${brand.businessAddress}.`,
    brand.phone && `Phone: ${brand.phone}.`,
    brand.email && `Email: ${brand.email}`,
  ].filter((f): f is string => Boolean(f));

  const sections: [title: string, items: string[]][] = [
    ["Services", [page(PAGES[0]), ...SERVICES.map((s) => item(s.name, `/services/${s.slug}`, s.summary))]],
    ["The firm", FIRM_PAGES.map(page)],
    ["BIR and payroll references", REFERENCE_PAGES.map(page)],
    ["Insights: The Bit and Credit", [page(INSIGHTS_PAGE), ...posts.slice(0, MAX_POSTS).map((p) => item(p.title, `/insights/${p.slug}`, `${p.summary} (${p.date})`))]],
  ];

  return [
    `# ${name}`,
    `> ${name} is an AI-native CPA firm in Iloilo City, Philippines, for bookkeeping, BIR tax compliance and audit, serving businesses nationwide.`,
    facts.map((f) => `- ${line(f)}`).join("\n"),
    "Tax pages and posts are general information, not advice for a particular taxpayer. BIR rules and deadlines change, so check the date on the page and the issuance it cites.",
    ...sections.map(([title, items]) => `## ${title}\n\n${items.join("\n")}`),
  ].join("\n\n") + "\n";
}
