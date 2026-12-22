import Link from "next/link";
import { H2, PageIntro, QuoteBand, Section } from "@/components/site/blocks";
import { getSiteBrand } from "@/lib/site/brand";
import { pageMetadata } from "@/lib/site/metadata";

/* OWNER REVIEW: the Resources hub. Each card is a page under /resources (or the evergreen calendar). */
export const metadata = pageMetadata({
  title: "Resources: BIR Calendar, SSS and Tax Tables | Tallo CPA",
  description:
    "Free references for Philippine businesses: the 2027 BIR tax calendar, the SSS contribution table and the BIR withholding tax table for payroll.",
  path: "/resources",
});

const ITEMS = [
  {
    href: "/resources/bir-tax-calendar-2027",
    title: "BIR tax calendar 2027",
    body: "Every BIR filing and payment deadline for 2027, month by month, with weekend and holiday dates already moved.",
  },
  {
    href: "/resources/withholding-tax-table",
    title: "BIR withholding tax table",
    body: "The tax to withhold from salaries, for monthly, semi-monthly, weekly and daily payroll.",
  },
  {
    href: "/resources/sss-contribution-table",
    title: "SSS contribution table",
    body: "The employer and employee shares for each salary bracket, from MSC 5,000 to 35,000.",
  },
  {
    href: "/bir-filing-calendar",
    title: "BIR filing calendar",
    body: "The usual due day of each return, for any year, and who files which return.",
  },
];

export default async function ResourcesPage() {
  const brand = await getSiteBrand();
  return (
    <>
      <PageIntro
        title="Resources"
        lede="The references we use every day for BIR filings and payroll, kept current for our clients and anyone who needs them."
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Resources", path: "/resources" },
        ]}
      />
      <Section labelledBy="list">
        <h2 id="list" className={H2}>
          Calendars and tables
        </h2>
        <ul className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
          {ITEMS.map((i) => (
            <li key={i.href}>
              <Link
                href={i.href}
                className="flex h-full flex-col gap-2 rounded-3xl border border-border-button-default p-6 outline-none hover:border-border-button-hover hover:bg-background-secondary-default focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <span className="text-title-2-semibold text-text-primary">{i.title}</span>
                <span className="text-body-regular text-text-secondary">{i.body}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <QuoteBand brand={brand} />
    </>
  );
}
