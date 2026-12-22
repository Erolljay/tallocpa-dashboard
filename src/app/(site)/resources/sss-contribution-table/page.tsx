import { H2, PageIntro, QuoteBand, Section, TextLink } from "@/components/site/blocks";
import { getSiteBrand } from "@/lib/site/brand";
import { pageMetadata } from "@/lib/site/metadata";
import { SSS, SSS_ROWS, peso } from "@/lib/site/payroll-tables";
import { cx } from "@/utils/cx";

/* OWNER REVIEW: built from src/lib/site/payroll-tables.ts. Primary search phrase: "SSS contribution table". */
export const metadata = pageMetadata({
  title: "SSS Contribution Table 2027 | Tallo CPA",
  description:
    "The current SSS contribution table: 15% of the monthly salary credit, 10% from the employer and 5% from the employee, with EC, for MSC 5,000 to 35,000.",
  path: "/resources/sss-contribution-table",
});

const P = "max-w-[68ch] text-body-regular text-text-secondary";
const TH = "border-b border-border-table px-3 py-2 text-start text-caption-1-semibold text-text-secondary";
const TD = "border-b border-border-table px-3 py-2 figure text-body-2-regular text-text-primary";

export default async function SssTablePage() {
  const brand = await getSiteBrand();
  return (
    <>
      <PageIntro
        title="SSS contribution table"
        lede={`For employers and employees, in effect since ${SSS.effective} with no change announced for 2027. The total is 15% of the monthly salary credit: 10% from the employer and 5% from the employee.`}
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Resources", path: "/resources" },
          { name: "SSS contribution table", path: "/resources/sss-contribution-table" },
        ]}
      />

      <Section labelledBy="how">
        <div className="flex flex-col gap-4">
          <h2 id="how" className={H2}>
            How to read it
          </h2>
          <p className={P}>
            Find the employee&apos;s monthly compensation in the first column. The row gives the monthly salary credit (MSC) and
            what each side pays. The employer also pays the Employees&apos; Compensation (EC) premium: PHP 10 when the MSC is
            below PHP 15,000, and PHP 30 from PHP 15,000 up.
          </p>
          <p className={P}>
            The part of the MSC above PHP 20,000 goes to the Mandatory Provident Fund (the MySSS Pension Booster). It is
            already inside the shares below, so you pay the same total.
          </p>
        </div>
      </Section>

      <Section labelledBy="table" tone="wash">
        <h2 id="table" className={H2}>
          Employer and employee shares
        </h2>
        <div className="mt-8 overflow-x-auto rounded-3xl border border-border-button-default bg-background-primary-default">
          <table className="w-full min-w-[44rem] border-collapse">
            <caption className="sr-only">SSS monthly contributions by compensation bracket, in pesos.</caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>Monthly compensation</th>
                <th scope="col" className={TH}>MSC</th>
                <th scope="col" className={TH}>Of which MPF</th>
                <th scope="col" className={TH}>Employer</th>
                <th scope="col" className={TH}>EC</th>
                <th scope="col" className={TH}>Employee</th>
                <th scope="col" className={TH}>Total</th>
              </tr>
            </thead>
            <tbody>
              {SSS_ROWS.map((r) => (
                <tr key={r.msc}>
                  <th scope="row" className={cx(TD, "text-start")}>
                    {r.from === 0 ? `Below ${peso((r.to ?? 0) + 0.01)}` : r.to === null ? `${peso(r.from)} and over` : `${peso(r.from)} to ${peso(r.to)}`}
                  </th>
                  <td className={TD}>{peso(r.msc)}</td>
                  <td className={TD}>{r.mpf ? peso(r.mpf) : "-"}</td>
                  <td className={TD}>{peso(r.employer)}</td>
                  <td className={TD}>{peso(r.ec)}</td>
                  <td className={TD}>{peso(r.employee)}</td>
                  <td className={cx(TD, "text-body-2-semibold")}>{peso(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section labelledBy="others">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h2 id="others" className={H2}>
              Other members
            </h2>
            <p className={P}>
              Self-employed, voluntary and OFW members pay the full 15% of their chosen MSC themselves. Land-based OFWs start at
              an MSC of PHP 8,000. Kasambahay contributions follow their own SSS circular.
            </p>
          </div>
          <div className="flex flex-col gap-4">
            <h3 className="text-title-2-semibold text-text-primary">Legal basis</h3>
            <p className={P}>
              {SSS.law}, which set the 15% rate from 2025, and {SSS.circular} on the schedule for employers and employees.
            </p>
            <p className={P}>
              Running payroll? See the <TextLink href="/resources/withholding-tax-table">BIR withholding tax table</TextLink> for
              the tax side.
            </p>
          </div>
        </div>
      </Section>

      <QuoteBand brand={brand} />
    </>
  );
}
