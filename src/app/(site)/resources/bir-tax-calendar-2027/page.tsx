import { H2, PageIntro, QuoteBand, Section, TextLink } from "@/components/site/blocks";
import { TaxCalendar2027 } from "@/components/site/tax-calendar-2027";
import { getSiteBrand } from "@/lib/site/brand";
import { pageMetadata } from "@/lib/site/metadata";
import { DEADLINES, HOLIDAYS, humanDate } from "@/lib/site/tax-calendar-2027";

/*
 * OWNER REVIEW: the dated 2027 calendar, built from src/lib/site/tax-calendar-2027.ts.
 * Primary search phrase: "BIR tax calendar 2027". Update the data file when the BIR
 * extends a date or the Eid holidays are proclaimed, and the "updated" date in SITE_PAGES.
 */
export const metadata = pageMetadata({
  title: "BIR Tax Calendar 2027: Deadlines by Month | Tallo CPA",
  description:
    "Every 2027 BIR filing and payment deadline, month by month, already moved for weekends and holidays, with the Tax Code section and BIR rule for each.",
  path: "/resources/bir-tax-calendar-2027",
});

const P = "max-w-[68ch] text-body-regular text-text-secondary";
const H3 = "text-title-2-semibold text-text-primary";

export default async function BirTaxCalendar2027Page() {
  const brand = await getSiteBrand();
  const moved = DEADLINES.filter((d) => d.moved).length;
  return (
    <>
      <PageIntro
        title="BIR tax calendar 2027"
        lede="Every BIR filing and payment deadline for 2027, month by month. Dates that land on a weekend or holiday are already moved to the next working day."
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Resources", path: "/resources" },
          { name: "BIR tax calendar 2027", path: "/resources/bir-tax-calendar-2027" },
        ]}
      />

      <Section labelledBy="months">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <h2 id="months" className={H2}>
              Month by month
            </h2>
            <p className={P}>
              For a business on the calendar year. Tap &ldquo;Rule and legal basis&rdquo; under any deadline to see the rule and
              the Tax Code section or BIR issuance behind it. {moved} of the {DEADLINES.length} dates below were moved because the
              date under the rule falls on a weekend or holiday.
            </p>
          </div>
          <TaxCalendar2027 />
        </div>
      </Section>

      <Section labelledBy="moves" tone="wash">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h2 id="moves" className={H2}>
              How we moved the dates
            </h2>
            <p className={P}>
              When a due date falls on a Saturday, Sunday or holiday, you file and pay on the next working day. The BIR says so in
              Revenue Memorandum Circular No. 65-2016, for eFPS, eBIRForms and manual filers alike. For holidays, the
              Administrative Code of 1987 (Book I, Chapter 7, Section 28) says the same thing.
            </p>
            <p className={P}>
              We suggest filing before the moved date when you can. The BIR systems are busiest on the last day, and a moved
              date gives you no extra room if something goes wrong.
            </p>
            <p className={P}>
              Eid&apos;l Fitr and Eid&apos;l Adha for 2027 have not been proclaimed yet. If either lands on a due date, that
              deadline moves too, and we will update this page.
            </p>
          </div>
          <div className="flex flex-col gap-4">
            <h3 className={H3}>2027 holidays that matter here</h3>
            <p className="text-body-2-regular text-text-secondary">Proclamation No. 1427, signed September 8, 2026.</p>
            <ul className="flex flex-col divide-y divide-separator-border">
              {HOLIDAYS.map((h) => (
                <li key={h.date} className="grid grid-cols-[11rem_minmax(0,1fr)] gap-4 py-2 text-body-2-regular">
                  <span className="figure text-text-primary">{humanDate(h.date)}</span>
                  <span className="text-text-secondary">
                    {h.name}
                    <span className="text-text-tertiary"> · {h.kind === "regular" ? "regular holiday" : "special non-working day"}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section labelledBy="changes">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h2 id="changes" className={H2}>
              What is new for 2027
            </h2>
            <ul className="flex max-w-[68ch] list-disc flex-col gap-3 ps-5 text-body-regular text-text-secondary">
              <li>
                <span className="text-text-primary">E-invoicing moved to April 30, 2027.</span> RMC No. 123-2026 gave covered
                taxpayers until then, instead of December 31, 2026.{" "}
                <TextLink href="/insights/rmc-123-2026-e-invoicing-deadline">Who is covered</TextLink>.
              </li>
              <li>
                <span className="text-text-primary">December 2026 DST is due January 8.</span> RMC No. 122-2026 moved the
                deadline for Forms 2000 and 2000-OT from January 5 to January 8, 2027.
              </li>
              <li>
                <span className="text-text-primary">No annual registration fee.</span> The Ease of Paying Taxes Act (RA 11976)
                removed the PHP 500 fee, so there is no Form 0605 to pay in January.
              </li>
              <li>
                <span className="text-text-primary">VAT stays quarterly.</span> There has been no monthly 2550M since 2023. You
                file the 2550Q four times a year.
              </li>
            </ul>
          </div>
          <div className="flex flex-col gap-4">
            <h3 className={H3}>What this calendar leaves out</h3>
            <ul className="flex max-w-[68ch] list-disc flex-col gap-3 ps-5 text-body-regular text-text-secondary">
              <li>
                Taxes due after a single event: capital gains tax on real property or shares (30 days after the sale), donor&apos;s
                tax (30 days after the gift) and estate tax (one year from death).
              </li>
              <li>Fiscal-year corporations, whose quarterly and annual dates follow their own year end.</li>
              <li>
                Extensions the BIR announces during the year. We add them here as they come out, and post them on{" "}
                <TextLink href="/insights">Insights</TextLink>.
              </li>
            </ul>
            <p className={P}>
              Want these dates kept for you? See our <TextLink href="/services/tax-compliance">BIR tax compliance service</TextLink>.
            </p>
          </div>
        </div>
      </Section>

      <QuoteBand brand={brand} />
    </>
  );
}
