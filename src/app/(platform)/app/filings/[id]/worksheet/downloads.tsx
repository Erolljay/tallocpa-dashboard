import { Card } from "@/components/ui";
import type { EbirOutcome } from "@/lib/ebirforms/returns";

const link = "text-body-medium text-button-ghost-foreground hover:underline";

/**
 * Files made from the worksheet, at the top of the page (Owner, 25 December 2026): the
 * return for eBIRForms, so it is not typed again.
 */
export function WorksheetDownloads({ filingId, ebir, blocked }: { filingId: string; ebir: EbirOutcome; blocked: boolean }) {
  return (
    <div className="mb-6">
      <Card title="For eBIRForms">
        {!ebir.file ? (
          <p className="text-body-regular text-text-secondary">{ebir.problem}</p>
        ) : blocked ? (
          <p className="text-body-regular text-text-secondary">Fix the problems below to download the return for eBIRForms.</p>
        ) : (
          <div className="space-y-3 text-body-regular">
            <div>
              <a href={`/app/filings/${filingId}/worksheet/ebirforms-xml`} className={link} download={ebir.file.fileName}>Download the return for eBIRForms (XML)</a>
              <span className="block break-all text-caption-1-regular text-text-tertiary">{ebir.file.fileName}</span>
            </div>
            <p className="text-text-secondary">
              Copy it to the savefile folder of eBIRForms without renaming it, then open the return there, check every figure and submit it from the program.{" "}
              {ebir.file.branch5
                ? "Not yet opened in the updated eBIRForms: its layout was checked against returns filed with the five-digit branch code."
                : "Untested: its layout comes from returns filed with the old three-digit branch code, and it has not been opened in the updated eBIRForms yet."}
            </p>
            {ebir.file.notes.length > 0 && (
              <div className="text-text-secondary">
                <p>Complete in eBIRForms, since the worksheet does not hold them:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">{ebir.file.notes.map((n) => <li key={n}>{n}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
