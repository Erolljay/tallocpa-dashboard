import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { LinkButton } from "@/components/ui";

/** The taxable year in the Books header, for pages that show the year rather than a month. */
export type YearChoice = {
  /** "2026", or "FY ending Jun 2027" for a fiscal year. */
  label: string;
  /** How far the figures go ("Jan – Dec 2026"). */
  detail?: string;
  prevHref: string | null;
  nextHref: string | null;
};

/**
 * The Summary's header (Owner, December 2026): previous / next taxable year, no month to
 * pick. The quarters in the statements say how far into the year the books go.
 */
export function YearSelect({ label, detail, prevHref, nextHref }: YearChoice) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        {prevHref ? (
          <LinkButton href={prevHref} variant="secondary" size="sm" aria-label="Previous year" className="px-1.5">
            <RiArrowLeftSLine aria-hidden className="size-4 rtl:-scale-x-100" />
          </LinkButton>
        ) : null}
        <span className="rounded-xl bg-background-secondary-default px-3 py-1.5 text-body-medium text-text-primary tabular-nums">
          <span className="sr-only">Taxable year </span>
          {label}
        </span>
        {nextHref ? (
          <LinkButton href={nextHref} variant="secondary" size="sm" aria-label="Next year" className="px-1.5">
            <RiArrowRightSLine aria-hidden className="size-4 rtl:-scale-x-100" />
          </LinkButton>
        ) : null}
      </div>
      {detail && <span className="text-caption-1-regular text-text-tertiary">{detail}</span>}
    </div>
  );
}
