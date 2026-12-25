import { Card } from "@/components/ui";
import type { EbirOutcome } from "@/lib/ebirforms/returns";

const link = "text-body-medium text-button-ghost-foreground hover:underline";

/**
 * Files made from the worksheet, at the top of the page (Owner, 25 December 2026): the
 * return for eBIRForms, so it is not typed again, and the DAT files that go with it.
 */
export function WorksheetDownloads({ filingId, ebir, dats, blocked }: { filingId: string; ebir: EbirOutcome; dats: { kind: string; label: string }[]; blocked: boolean }) {
  return (
    <div className="mb-6">
      <Card title="Files for the BIR">
        {blocked ? (
          <p className="text-body-regular text-text-secondary">{ebir.file || dats.length ? "Fix the problems below to download the files of this return." : ebir.problem}</p>
        ) : (
          <div className="space-y-5 text-body-regular">
            {ebir.file ? (
              <div className="space-y-3">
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
            ) : (
              <p className="text-text-secondary">{ebir.problem}</p>
            )}
            {dats.length > 0 && (
              <div className="space-y-2">
                <ul className="flex flex-wrap gap-x-6 gap-y-2">
                  {dats.map((d) => (
                    <li key={d.kind}><a href={`/app/filings/${filingId}/worksheet/${d.kind}`} className={link} download>{d.label}</a></li>
                  ))}
                </ul>
                <p className="text-text-secondary">Run each DAT file through the BIR&rsquo;s validation module before sending it. Their layout was compared with accepted files, but these have not been through the module yet.</p>
                {dats.some((d) => d.kind.endsWith("_xlsx")) && (
                  <p className="text-text-secondary">
                    The Excel files hold the same rows, laid out like the BIR&rsquo;s own exports.
                    {dats.some((d) => d.kind === "sawt_xlsx") && " The SAWT one has not been compared with a real export yet."}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
