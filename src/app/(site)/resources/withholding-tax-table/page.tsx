import { H2, PageIntro, QuoteBand, Section, TextLink } from "@/components/site/blocks";
import { getSiteBrand } from "@/lib/site/brand";
import { pageMetadata } from "@/lib/site/metadata";
import { PAY_PERIODS, WITHHOLDING, WITHHOLDING_TABLE, peso, type PayPeriod } from "@/lib/site/payroll-tables";
import { cx } from "@/utils/cx";

/* OWNER REVIEW: built from src/lib/site/payroll-tables.ts. Primary search phrase: "BIR withholding tax table". */
export const metadata = pageMetadata({
  title: "BIR Withholding Tax Table 2027 | Tallo CPA",
  description:
    "The BIR withholding tax table on compensation from 2023 onwards, for monthly, semi-monthly, weekly and daily payroll, with a worked example.",
  path: "/resources/withholding-tax-table",
});

const P = "max-w-[68ch] text-body-regular text-text-secondary";
const TH = "border-b border-border-table px-3 py-2 text-start text-caption-1-semibold text-text-secondary";
const TD = "border-b border-border-table px-3 py-2 figure text-body-2-regular text-text-primary";
const ORDER: PayPeriod[] = ["monthly", "semiMonthly", "weekly", "daily"];

export default async function WithholdingTablePage() {
  const brand = await getSiteBrand();
  return (
    <>
      <PageIntro
        title="BIR withholding tax table"
        lede="The tax to withhold from employees' salaries, in effect from January 1, 2023 and still the table for 2027. Pick the table for how often you pay."
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Resources", path: "/resources" },
          { name: "BIR withholding tax table", path: "/resources/withholding-tax-table" },
        ]}
      >
        <nav aria-label="Jump to a table">
          <ul className="flex flex-wrap gap-2">
            {ORDER.map((p) => (
              <li key={p}>
                <a
                  href={`#${p}`}
                  className="inline-flex rounded-full border border-accent-500 px-3 py-1 text-body-2-medium text-text-white outline-none hover:bg-accent-800 focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {PAY_PERIODS[p]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </PageIntro>

      <Section labelledBy="how">
        <div className="flex flex-col gap-4">
          <h2 id="how" className={H2}>
            How to use it
          </h2>
          <ol className="flex max-w-[68ch] list-decimal flex-col gap-2 ps-5 text-body-regular text-text-secondary">
            <li>Start with the employee&apos;s gross pay for the pay period.</li>
            <li>
              Take out the non-taxable parts: the employee&apos;s share of SSS, PhilHealth and Pag-IBIG, de minimis benefits, and
              13th month pay and other benefits within the PHP 90,000 yearly limit.
            </li>
            <li>Find the bracket for what is left in the table for your pay period.</li>
            <li>Withhold the fixed amount, plus the rate times the excess over the bracket&apos;s starting amount.</li>
          </ol>
          <p className={P}>
            Example: monthly taxable pay of PHP 50,000 falls in the PHP 33,333 to PHP 66,666 bracket. The tax is PHP 1,875.00
            plus 20% of PHP 16,667, which is PHP 5,208.40 for the month.
          </p>
        </div>
      </Section>

      {ORDER.map((p, i) => (
        <Section key={p} id={p} labelledBy={`${p}-h`} tone={i % 2 === 0 ? "wash" : "plain"}>
          <h2 id={`${p}-h`} className={H2}>
            {PAY_PERIODS[p]}
          </h2>
          <div className="mt-8 overflow-x-auto rounded-3xl border border-border-button-default bg-background-primary-default">
            <table className="w-full min-w-[36rem] border-collapse">
              <caption className="sr-only">{PAY_PERIODS[p]} withholding tax on compensation, in pesos.</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>Taxable compensation</th>
                  <th scope="col" className={TH}>Tax to withhold</th>
                </tr>
              </thead>
              <tbody>
                {WITHHOLDING_TABLE[p].map((b, j) => (
                  <tr key={b.over}>
                    <th scope="row" className={cx(TD, "text-start")}>
                      {j === 0 ? `${peso(b.to as number)} and below` : b.to === null ? `${peso(b.over)} and above` : `${peso(b.over)} to ${peso(b.to)}`}
                    </th>
                    <td className={TD}>
                      {b.rate === 0 ? "0.00" : `${peso(b.fixed)} + ${Math.round(b.rate * 100)}% of the excess over ${peso(b.over)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ))}

      <Section labelledBy="basis">
        <div className="flex flex-col gap-4">
          <h2 id="basis" className={H2}>
            Legal basis
          </h2>
          <p className={P}>
            {WITHHOLDING.basis}. The TRAIN law set lower income tax rates from 2023, and this table carries them into payroll.
            Minimum wage earners are exempt on their minimum wage, holiday, overtime, night shift and hazard pay.
          </p>
          <p className={P}>
            The monthly tax goes on the <TextLink href="/resources/bir-tax-calendar-2027">1601-C, due by the 10th</TextLink> of
            the following month. For the employer side of payroll, see the{" "}
            <TextLink href="/resources/sss-contribution-table">SSS contribution table</TextLink>.
          </p>
        </div>
      </Section>

      <QuoteBand brand={brand} />
    </>
  );
}
