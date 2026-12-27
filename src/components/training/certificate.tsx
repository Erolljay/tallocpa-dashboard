import { Mark } from "@/components/brand/mark";

const day = (iso: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "long", timeZone: "Asia/Manila" }).format(new Date(iso));

/**
 * The firm's own certificate for finishing the staff training. Not a PRC or CPD document,
 * and it says so. It carries no signature: the number is checked against the app.
 */
export function Certificate({ name, title, text, track, number, issuedAt, sample = false }: { name: string; title: string; text: string; track: string; number: string; issuedAt: string; sample?: boolean }) {
  return (
    <article aria-label={sample ? `${title}, sample` : title} className="relative overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default p-2 print:break-inside-avoid print:rounded-none">
      <div className="flex flex-col items-center gap-6 rounded-2xl border-2 border-accent-600 px-6 py-10 text-center sm:px-12 sm:py-14">
        <div className="flex flex-col items-center gap-3">
          <Mark className="size-14 rounded-xl" />
          <div>
            <p className="font-display text-title-3-semibold text-text-primary">Tallo CPA</p>
            <p className="text-caption-1-regular text-text-tertiary">Clear Numbers. Clean Compliance.</p>
          </div>
        </div>
        <h2 className="font-display text-title-1-semibold text-text-primary">{title}</h2>
        <div className="flex flex-col items-center gap-2">
          <p className="text-body-regular text-text-secondary">This certifies that</p>
          <p className="border-b border-separator-border px-6 pb-2 font-display text-title-1-semibold text-accent-600">{name}</p>
          <p className="max-w-lg text-body-regular text-text-secondary">{text}</p>
        </div>
        <dl className="flex flex-wrap justify-center gap-x-10 gap-y-3 text-body-regular">
          <div><dt className="text-text-tertiary">Track</dt><dd className="text-body-medium text-text-primary">{track}</dd></div>
          <div><dt className="text-text-tertiary">Date</dt><dd className="text-body-medium text-text-primary">{day(issuedAt)}</dd></div>
          <div><dt className="text-text-tertiary">Certificate no.</dt><dd className="text-body-medium text-text-primary">{number}</dd></div>
        </dl>
        <p className="max-w-lg text-caption-1-regular text-text-tertiary">Internal training record of Tallo CPA (EJ Tallo Cloud Accounting and Auditing Service). Not a PRC or CPD certificate.</p>
        {sample && <p className="text-caption-1-semibold text-text-secondary">Sample only: not issued to anyone.</p>}
      </div>
    </article>
  );
}
