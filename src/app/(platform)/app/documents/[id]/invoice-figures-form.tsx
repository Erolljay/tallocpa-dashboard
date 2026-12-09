"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RiAddLine, RiCheckLine, RiDeleteBinLine, RiErrorWarningLine, RiRefreshLine } from "@remixicon/react";
import { Button, Input, Notice, Select } from "@/components/ui";
import { Pick, PickInput } from "@/components/books/pick";
import type { AllocationPortion } from "@/lib/books/actions";
import { codesFor, postingChoices } from "@/lib/books/ui";
import {
  allocationTies,
  BOOKS_ONLY_LABEL,
  BOOKS_ONLY_MISSING,
  buildBooksCodes,
  computeFigures,
  defaultRows,
  FIG,
  figureWarnings,
  fromStoredFields,
  invoiceTotalFromStored,
  lineInputName,
  NO_TIN_LABELS,
  PURCHASE_CATEGORY_LABELS,
  storedWithholdings,
  taxLineOptions,
  vatableLines,
  withholdingIssues,
  withholdingTotal,
  type AllocationRow,
  type FigureInputs,
  type InvoiceSide,
  type NoTinTreatment,
  type VatableLine,
  type WithholdingEntry,
} from "@/lib/documents/invoice-figures";
import { LOW_CONFIDENCE, type FieldKey, type OcrConfidence, type OcrFields } from "@/lib/ocr/fields";
import { formatAmount, toCentavos } from "@/lib/returns/money";
import { cx } from "@/utils/cx";
import type { Booking } from "./review-form";

type TextKey = VatableLine | "exempt" | "zero" | "vat" | "gross" | "discount" | "vat_withheld" | "other_deduction";
/** One withholding row as typed: its code (Books clients) or ATC, and the amount. */
interface WithholdingState {
  key: string;
  codeId: string | null;
  atc: string;
  amount: string;
}
interface RowState {
  key: string;
  accountId: string | null;
  portion: AllocationPortion;
  /** Net of VAT, as typed. */
  amount: string;
}

const toText = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));
const parse = (s: string) => (s.trim() === "" ? null : toCentavos(s));
const bad = (s: string) => s.trim() !== "" && toCentavos(s) == null;
const NUMBER_HINT = "Enter a number like 1120.50.";
const W_TO_WV: Record<string, string> = { WC158: "WV010", WI158: "WV010", WC160: "WV020", WI160: "WV020" };

/**
 * The state of the invoice-style Figures (sales and purchases): the typed lines,
 * the VAT override, No invoice / no TIN, the withholding and VAT-withheld codes and
 * the account-title rows. Held by ReviewForm so the party fields and the approve
 * button can follow it.
 */
export function useInvoiceFigures(opts: { side: InvoiceSide; vatRegistered: boolean; fields: OcrFields; booking: Booking | null | undefined }) {
  const { side, vatRegistered, fields, booking } = opts;
  // Both readings of the stored figures: the VAT lines and the one gross line. The
  // date decides which shows (ReviewForm), and correcting it can switch between them.
  const [initial] = useState(() => fromStoredFields(fields, side, true));
  const [initialGross] = useState(() => fromStoredFields(fields, side, false).gross);
  const [text, setText] = useState<Record<TextKey, string>>(() => ({
    sales: toText(initial.vatable.sales),
    capital_goods: toText(initial.vatable.capital_goods),
    other_goods: toText(initial.vatable.other_goods),
    services: toText(initial.vatable.services),
    exempt: toText(initial.exempt),
    zero: toText(initial.zero),
    vat: toText(initial.vatOverride),
    gross: toText(initialGross),
    discount: toText(initial.discount),
    vat_withheld: toText(initial.vatWithheld),
    other_deduction: toText(initial.otherDeduction),
  }));
  const [vatEdited, setVatEdited] = useState(initial.vatOverride != null);
  const [noTin, setNoTin] = useState(initial.noTin);
  const [treatment, setTreatment] = useState<NoTinTreatment>(() => (booking?.postedCodes?.line_codes.includes("ND") ? "ND" : "NR"));
  const [rowsState, setRowsState] = useState<RowState[] | null>(() =>
    booking?.rows ? booking.rows.map((r, i) => ({ key: `p${i}`, accountId: r.accountId, portion: r.portion, amount: toText(toCentavos(r.amount)) })) : null,
  );
  const [nextKey, setNextKey] = useState(0);
  // The date moved the client into or out of VAT: rows typed for the other layout's portions start over.
  const [rowsFor, setRowsFor] = useState(vatRegistered);
  if (rowsFor !== vatRegistered) {
    setRowsFor(vatRegistered);
    if (!booking?.rows) setRowsState(null);
  }

  // Withholding rows (one per ATC) and the business-tax-withheld code: the suggestion (a party
  // default first), the posted invoice's, else the codes of the ATCs read.
  const kind = booking?.invoiceKind ?? null;
  const taxCodes = booking?.taxCodes ?? [];
  const invoiceCodes = kind ? codesFor(taxCodes, kind, "invoice") : [];
  const whCodes = invoiceCodes.filter((c) => c.kind === "withholding");
  // A VAT client: WV010 / WV020; a non-VAT client: WB080 (3% percentage tax, kind govt_pt_withheld).
  const vwCodes = taxCodes.filter((c) => c.active && (vatRegistered ? c.kind === "govt_vat_withheld" : (c.kind as string) === "govt_pt_withheld" || c.code === "WB080"));
  const atcRead = (fields.atc ?? "").trim().toUpperCase();
  const [whRows, setWhRows] = useState<WithholdingState[]>(() => {
    const codeOf = (atc: string | null) => whCodes.find((c) => atc && (c.atc ?? "").toUpperCase() === atc)?.id ?? null;
    const posted = booking?.postedCodes?.withholdings ?? [];
    if (posted.length > 1) {
      return posted.map((w, j) => ({ key: `w${j}`, codeId: w.tax_code_id, atc: taxCodes.find((c) => c.id === w.tax_code_id)?.atc ?? "", amount: toText(toCentavos(w.amount)) }));
    }
    const stored = storedWithholdings(fields);
    if (stored.length > 1) return stored.map((w, j) => ({ key: `w${j}`, codeId: codeOf(w.atc), atc: w.atc ?? "", amount: toText(w.amount) }));
    const codeId = booking?.codes?.withholding_code_id ?? booking?.postedCodes?.withholding_code_id ?? codeOf(atcRead);
    return [{ key: "w0", codeId, atc: (codeId ? taxCodes.find((c) => c.id === codeId)?.atc : null) ?? fields.atc ?? "", amount: toText(initial.withholding) }];
  });
  const [nextWh, setNextWh] = useState(0);
  const [vwChosen, setVw] = useState<string | null>(
    () => booking?.codes?.vat_withholding_code_id ?? booking?.postedCodes?.vat_withholding_code_id ?? vwCodes.find((c) => c.code === (W_TO_WV[atcRead] ?? atcRead))?.id ?? null,
  );
  // A code of the other kind (the date moved the client into or out of VAT) is not kept.
  const vwKind = taxCodes.find((c) => c.id === vwChosen)?.kind;
  const vw = vwKind && (vwKind === "govt_vat_withheld") !== vatRegistered ? null : vwChosen;
  const whEntries: WithholdingEntry[] = whRows.map((r) => ({ codeId: kind ? r.codeId : null, atc: (kind ? whCodes.find((c) => c.id === r.codeId)?.atc : r.atc) ?? null, amount: parse(r.amount) }));

  const inputs: FigureInputs = {
    side,
    vatRegistered,
    noTin,
    vatable: Object.fromEntries(vatableLines(side).map((l) => [l, parse(text[l])])),
    exempt: parse(text.exempt),
    zero: parse(text.zero),
    vatOverride: vatEdited ? parse(text.vat) : null,
    gross: parse(text.gross),
    discount: parse(text.discount),
    withholding: withholdingTotal(whEntries),
    vatWithheld: parse(text.vat_withheld),
    otherDeduction: parse(text.other_deduction),
    noTinTreatment: treatment,
  };
  const totals = computeFigures(inputs);
  const rows: RowState[] =
    rowsState ?? defaultRows(inputs, booking?.accountId ?? null).map((r, i) => ({ key: `d${i}`, accountId: r.accountId, portion: r.portion, amount: toText(r.amount) }));
  const allocRows: AllocationRow[] = rows.map((r) => ({ accountId: r.accountId, portion: r.portion, amount: parse(r.amount) }));
  const editRows = (f: (rs: RowState[]) => RowState[]) => setRowsState(f(rows));

  const byCode = new Map(taxCodes.filter((t) => t.active).map((t) => [t.code, t.id]));
  const built = kind ? buildBooksCodes(inputs, (code) => byCode.get(code) ?? null, { withholdingCodeId: whRows[0]?.codeId ?? null, vatWithholdingCodeId: vw, rows: allocRows, withholdings: whEntries }) : null;
  const blocking = [
    built?.missing.includes("BO") ? BOOKS_ONLY_MISSING : null,
    built && built.missing.some((c) => c !== "BO") ? `The tax code ${built.missing.filter((c) => c !== "BO").join(", ")} is not set up: ask the Owner.` : null,
  ].filter((x): x is string => Boolean(x));
  const warnings = [...withholdingIssues(whEntries, Boolean(kind)), ...figureWarnings(inputs, { readTotal: invoiceTotalFromStored(fields, side), rows: kind ? allocRows : null })];

  return {
    side,
    vatRegistered,
    atcRead: fields.atc ?? "",
    text,
    setField: (k: TextKey, v: string) => setText((t) => ({ ...t, [k]: v })),
    vatEdited,
    editVat: (v: string) => {
      setVatEdited(true);
      setText((t) => ({ ...t, vat: v }));
    },
    resetVat: () => {
      setVatEdited(false);
      setText((t) => ({ ...t, vat: "" }));
    },
    noTin,
    setNoTin,
    treatment,
    setTreatment,
    inputs,
    totals,
    rows,
    allocRows,
    setRow: (key: string, patch: Partial<RowState>) => editRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))),
    addRow: () => {
      editRows((rs) => [...rs, { key: `n${nextKey}`, accountId: null, portion: taxLineOptions(inputs)[0].portion, amount: "" }]);
      setNextKey((k) => k + 1);
    },
    removeRow: (key: string) => editRows((rs) => rs.filter((r) => r.key !== key)),
    whRows,
    whEntries,
    setWhRow: (key: string, patch: Partial<WithholdingState>) => setWhRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))),
    addWhRow: () => {
      setWhRows((rs) => [...rs, { key: `x${nextWh}`, codeId: null, atc: "", amount: "" }]);
      setNextWh((k) => k + 1);
    },
    removeWhRow: (key: string) => setWhRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs)),
    vw,
    setVw,
    whCodes,
    vwCodes,
    codes: built?.codes ?? null,
    blocking,
    warnings,
  };
}

export type InvoiceFiguresState = ReturnType<typeof useInvoiceFigures>;

/** One line of the figures: label on the start side, the amount right-aligned. */
function Line({ id, label, low, issue, extra, children }: { id: string; label: string; low?: number | null; issue?: string; extra?: ReactNode; children: ReactNode }) {
  const unsure = low != null && low < LOW_CONFIDENCE;
  return (
    <div className={cx("grid grid-cols-[minmax(0,1fr)_minmax(7rem,10rem)] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1", unsure && "bg-status-yellow-background")}>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} className="text-body-regular text-text-secondary">
          {label}
          {unsure && <span className="text-caption-1-regular text-text-tertiary"> · {Math.round((low ?? 0) * 100)}% sure</span>}
        </label>
        {extra}
      </div>
      {children}
      {issue && (
        <p className="col-span-2 flex items-start gap-1 text-caption-1-medium text-text-error-primary">
          <RiErrorWarningLine aria-hidden className="size-4 shrink-0" />
          {issue}
        </p>
      )}
    </div>
  );
}

/** A computed line (read-only). */
function Computed({ id, label, value, strong }: { id: string; label: string; value: number; strong?: boolean }) {
  return (
    <div className={cx("grid grid-cols-[minmax(0,1fr)_minmax(7rem,10rem)] items-center gap-x-3 px-2 py-1", strong && "border-t border-separator-border pt-2")}>
      <span id={id} className={strong ? "text-body-semibold text-text-primary" : "text-body-regular text-text-secondary"}>{label}</span>
      <output aria-labelledby={id} className={cx("pe-3 text-end tabular-nums", strong ? "text-body-semibold text-text-primary" : "text-body-medium text-text-primary")}>
        {formatAmount(value)}
      </output>
    </div>
  );
}

/**
 * The invoice-style Figures of a sale or purchase, in the order the invoice footer
 * reads, then (bookkeeping clients) the account titles, cash or charge and the cash
 * account. Hidden fields: fig_* (the server works the stored amounts out again),
 * `atc`, and for the Books `books_codes` (JSON) and `ledger_account` (the first row's account).
 */
export function InvoiceFigures({ fig, booking, canAct, mode, confidence, issueFor, terms: initialTerms, cashAccountId, otherAccountId }: {
  fig: InvoiceFiguresState;
  booking: Booking | null | undefined;
  canAct: boolean;
  mode: "approve" | "edit";
  confidence: OcrConfidence;
  issueFor: (k: string) => string;
  terms: "cash" | "charge";
  cashAccountId: string | null;
  otherAccountId: string | null;
}) {
  const { side, totals: t, text } = fig;
  const sale = side === "sales";
  const kind = booking?.invoiceKind ?? null;
  const disabled = !canAct;
  const conf = (k: FieldKey) => confidence[k] ?? null;
  const amount = (k: "sales" | "capital_goods" | "other_goods" | "services" | "exempt" | "zero" | "gross" | "discount" | "vat_withheld" | "other_deduction", name: string, isDisabled = false) => (
    <Input
      id={`fig-${k}`}
      name={name}
      inputMode="decimal"
      value={text[k]}
      onChange={(e) => fig.setField(k, e.target.value)}
      disabled={disabled || isDisabled}
      aria-invalid={bad(text[k]) || undefined}
      className="text-end tabular-nums"
    />
  );
  const numberIssue = (k: keyof typeof text, ocrKey?: string) => (bad(text[k]) ? NUMBER_HINT : ocrKey ? issueFor(ocrKey) || undefined : undefined);
  const several = fig.whRows.length > 1;
  const whTotal = fig.inputs.withholding;
  const [terms, setTerms] = useState(initialTerms);
  const [cash, setCash] = useState<string | null>(cashAccountId ?? booking?.cashAccounts[0]?.id ?? null);
  const options = taxLineOptions(fig.inputs);
  const ties = kind ? allocationTies(fig.inputs, fig.allocRows) : [];

  return (
    <div className="space-y-3">
      <input type="hidden" name={FIG.layout} value="invoice" />
      <input type="hidden" name={FIG.vatRegistered} value={fig.vatRegistered ? "1" : ""} />
      <input type="hidden" name={FIG.vat} value={fig.vatEdited ? text.vat : ""} />

      <section aria-labelledby="fig-lines" className="space-y-1 rounded-xl border border-separator-border p-2">
        <h3 id="fig-lines" className="px-2 pt-1 text-body-medium text-text-primary">{sale ? "Sales" : "Purchases / expenses"}</h3>

        {t.mode === "vat" && (
          <>
            {vatableLines(side).map((l) => (
              <Line key={l} id={`fig-${l}`} label={l === "sales" ? "VATable sales (VAT inclusive)" : `${PURCHASE_CATEGORY_LABELS[l]} (VAT inclusive)`} low={conf("vatable")} issue={numberIssue(l, "vatable")}>
                {amount(l, lineInputName(l))}
              </Line>
            ))}
            <Line id="fig-exempt" label={sale ? "VAT-exempt sales" : "VAT-exempt purchases"} low={conf("vat_exempt")} issue={numberIssue("exempt", "vat_exempt")}>
              {amount("exempt", FIG.exempt)}
            </Line>
            <Line id="fig-zero" label={sale ? "Zero-rated sales" : "Zero-rated purchases"} low={conf("zero_rated")} issue={numberIssue("zero", "zero_rated")}>
              {amount("zero", FIG.zero)}
            </Line>
            <Computed id="fig-total" label={sale ? "Total sales (VAT inclusive)" : "Total purchases (VAT inclusive)"} value={t.total} />
            <Line
              id="fig-vat"
              label="Less: VAT"
              low={conf("vat")}
              issue={bad(text.vat) ? NUMBER_HINT : issueFor("vat") || undefined}
              extra={
                fig.vatEdited ? (
                  <span className="flex flex-wrap items-center gap-2 text-caption-1-regular text-text-tertiary">
                    Typed over 12% ({formatAmount(t.computedVat)}).
                    {canAct && (
                      <Button size="sm" variant="ghost" onClick={fig.resetVat}>
                        <RiRefreshLine aria-hidden className="size-4" />
                        Use 12%
                      </Button>
                    )}
                  </span>
                ) : (
                  <span className="text-caption-1-regular text-text-tertiary">12% of the VATable lines; type to change.</span>
                )
              }
            >
              <Input
                id="fig-vat"
                inputMode="decimal"
                value={fig.vatEdited ? text.vat : toText(t.computedVat)}
                onChange={(e) => fig.editVat(e.target.value)}
                disabled={disabled}
                aria-invalid={bad(text.vat) || undefined}
                className="text-end tabular-nums"
              />
            </Line>
            <Computed id="fig-net-of-vat" label={sale ? "Sales net of VAT" : "Purchases net of VAT"} value={t.netOfVat} />
          </>
        )}

        {/* One amount, no VAT lines: OCR's "VATable + exempt + zero-rated + VAT" total check does not apply here. */}
        {t.mode === "non_vat" && (
          <Line id="fig-gross" label={sale ? "Gross sales" : "Gross purchases"} low={conf("total")} issue={numberIssue("gross")}>
            {amount("gross", FIG.gross)}
          </Line>
        )}

        {t.mode === "no_tin" && (
          <>
            <Line
              id="fig-gross"
              label={sale ? "Amount received" : "Amount paid"}
              low={conf("total")}
              issue={numberIssue("gross")}
              extra={
                <span className="text-caption-1-regular text-text-tertiary">
                  {sale
                    ? kind
                      ? "Not a sale for the BIR: it goes to the account titles below, Books only."
                      : "Not a sale for the BIR, and this client keeps no Books: nothing is reported."
                    : "No VAT lines: the supplier gave no invoice or has no TIN."}
                </span>
              }
            >
              {amount("gross", FIG.gross)}
            </Line>
            {!sale && kind && (
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,16rem)] items-center gap-x-3 px-2 py-1">
                <label htmlFor="fig-no-tin-code" className="text-body-regular text-text-secondary">Treatment</label>
                <Select id="fig-no-tin-code" name={FIG.noTinTreatment} value={fig.treatment} onChange={(e) => fig.setTreatment(e.target.value === "ND" ? "ND" : "NR")} disabled={disabled}>
                  <option value="NR">{NO_TIN_LABELS.NR}</option>
                  <option value="ND">{NO_TIN_LABELS.ND}</option>
                </Select>
              </div>
            )}
          </>
        )}

        {sale && (
          <Line id="fig-discount" label="Less: SC/PWD discount" low={conf("discount")} issue={numberIssue("discount", "discount")}>
            {amount("discount", "discount")}
          </Line>
        )}
        <div role="group" aria-label="Withholding tax by ATC" className="space-y-1">
          {/* What the action reads: the rows (one per ATC), their sum and the first row's ATC. */}
          <input type="hidden" name={FIG.withholdings} value={JSON.stringify(fig.whRows.map((r, j) => ({ code_id: kind ? r.codeId : null, atc: fig.whEntries[j]?.atc ?? null, amount: r.amount })))} />
          <input type="hidden" name="withholding" value={whTotal == null ? "" : toText(whTotal)} />
          <input type="hidden" name="atc" value={fig.whEntries[0]?.atc ?? ""} />
          {fig.whRows.map((r, j) => {
            const n = j + 1;
            const id = j === 0 ? "fig-withholding" : `fig-withholding-${r.key}`;
            return (
              <Line
                key={r.key}
                id={id}
                label={j === 0 ? "Less: Withholding tax" : `Withholding tax, ATC ${n}`}
                low={j === 0 ? conf("withholding") : null}
                issue={bad(r.amount) ? NUMBER_HINT : j === 0 ? issueFor("withholding") || issueFor("atc") || undefined : undefined}
                extra={
                  <div className="flex flex-wrap items-center gap-2">
                    {kind ? (
                      <Pick
                        ariaLabel={several ? `ATC (withholding code), row ${n}` : "ATC (withholding code)"}
                        size="sm"
                        value={r.codeId}
                        onChange={(x) => fig.setWhRow(r.key, { codeId: x })}
                        options={fig.whCodes.map((c) => ({ id: c.id, label: c.name }))}
                        noneLabel="No ATC"
                        isDisabled={disabled}
                        tone={several && !r.codeId ? "error" : "neutral"}
                      />
                    ) : (
                      <Input
                        aria-label={several ? `ATC, row ${n}` : "ATC"}
                        placeholder="ATC, e.g. WC158"
                        value={r.atc}
                        onChange={(e) => fig.setWhRow(r.key, { atc: e.target.value })}
                        className="max-w-40"
                        disabled={disabled}
                      />
                    )}
                    {several && canAct && (
                      <Button size="sm" variant="ghost" aria-label={`Remove ATC row ${n}`} onClick={() => fig.removeWhRow(r.key)} disabled={disabled}>
                        <RiDeleteBinLine aria-hidden className="size-4" />
                      </Button>
                    )}
                  </div>
                }
              >
                <Input
                  id={id}
                  inputMode="decimal"
                  value={r.amount}
                  onChange={(e) => fig.setWhRow(r.key, { amount: e.target.value })}
                  disabled={disabled}
                  aria-invalid={bad(r.amount) || undefined}
                  className="text-end tabular-nums"
                />
              </Line>
            );
          })}
          {canAct && (
            <div className="px-2">
              <Button size="sm" variant="ghost" onClick={fig.addWhRow}>
                <RiAddLine aria-hidden className="size-4" />
                Add ATC
              </Button>
            </div>
          )}
          {several && <Computed id="fig-withholding-total" label="Total withholding tax" value={whTotal ?? 0} />}
        </div>
        {sale && (
          <Line
            id="fig-vat-withheld"
            label="Less: Business tax withheld (government)"
            low={conf("vat_withheld")}
            issue={numberIssue("vat_withheld", "vat_withheld")}
            extra={
              kind ? (
                <Pick
                  ariaLabel={fig.vatRegistered ? "Business tax withheld code (WV010 / WV020)" : "Business tax withheld code (WB080)"}
                  size="sm"
                  value={fig.vw}
                  onChange={fig.setVw}
                  options={fig.vwCodes.map((c) => ({ id: c.id, label: c.name }))}
                  noneLabel={fig.vatRegistered ? "No WV code" : "No WB code"}
                  isDisabled={disabled}
                />
              ) : (
                <span className="text-caption-1-regular text-text-tertiary">{fig.vatRegistered ? "VAT withheld (WV010 / WV020)." : "Percentage tax withheld (WB080, 3%)."}</span>
              )
            }
          >
            {amount("vat_withheld", "vat_withheld")}
          </Line>
        )}
        <Line
          id="fig-other-deduction"
          label="Other deductions"
          low={conf("other_deduction")}
          issue={numberIssue("other_deduction", "other_deduction")}
          extra={
            booking ? (
              <PickInput ariaLabel="Account for the other deduction" size="sm" name="other_deduction_account" defaultValue={otherAccountId} options={booking.accounts} noneLabel="No account" isDisabled={disabled} />
            ) : undefined
          }
        >
          {amount("other_deduction", "other_deduction")}
        </Line>
        <Computed id="fig-net" label={sale ? "Net receipt" : "Net payment"} value={t.net} strong />
      </section>

      {fig.blocking.map((b) => (
        <Notice key={b} tone="blocked">{b}</Notice>
      ))}
      {fig.warnings.length > 0 && (
        <Notice tone="waiting">
          <ul className="space-y-1">
            {fig.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </Notice>
      )}

      {booking && kind && (
        <div className="space-y-3 rounded-xl bg-background-secondary-default p-3">
          {fig.codes && <input type="hidden" name="books_codes" value={JSON.stringify(fig.codes)} />}
          <input type="hidden" name="books_unconfirmed" value="0" />
          <input type="hidden" name="ledger_account" value={fig.rows[0]?.accountId ?? ""} />

          <fieldset className="space-y-2">
            <legend className="text-body-medium text-text-primary">Account titles (books)</legend>
            <p className="text-caption-1-regular text-text-tertiary">
              Amounts are net of VAT. What a tax line&rsquo;s rows leave out stays on the first account title. First row: {booking.source}
            </p>
            <div className="hidden grid-cols-[minmax(0,1fr)_13rem_9rem_2.25rem] gap-2 px-1 text-caption-1-medium text-text-tertiary sm:grid" aria-hidden>
              <span>Account title</span>
              <span>Tax line</span>
              <span className="text-end">Amount (net of VAT)</span>
              <span />
            </div>
            <ul className="space-y-2">
              {fig.rows.map((r, i) => {
                const n = i + 1;
                const own = options.some((o) => o.portion === r.portion) ? options : [...options, { portion: r.portion, label: "Not on this document" }];
                return (
                  <li key={r.key} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_13rem_9rem_2.25rem]">
                    <Pick ariaLabel={`Account title, row ${n}`} size="sm" value={r.accountId} onChange={(x) => fig.setRow(r.key, { accountId: x })} options={booking.accounts} isDisabled={disabled} tone={r.accountId ? "neutral" : "error"} />
                    <Select aria-label={`Tax line, row ${n}`} value={r.portion} onChange={(e) => fig.setRow(r.key, { portion: e.target.value as AllocationPortion })} disabled={disabled}>
                      {own.map((o) => <option key={o.portion} value={o.portion}>{o.label}</option>)}
                    </Select>
                    <Input
                      aria-label={`Amount net of VAT, row ${n}`}
                      inputMode="decimal"
                      value={r.amount}
                      onChange={(e) => fig.setRow(r.key, { amount: e.target.value })}
                      disabled={disabled}
                      aria-invalid={bad(r.amount) || undefined}
                      className="text-end tabular-nums"
                    />
                    <Button size="sm" variant="ghost" aria-label={`Remove row ${n}`} onClick={() => fig.removeRow(r.key)} disabled={disabled || fig.rows.length <= 1}>
                      <RiDeleteBinLine aria-hidden className="size-4" />
                    </Button>
                  </li>
                );
              })}
            </ul>
            {canAct && (
              <Button size="sm" variant="secondary" onClick={fig.addRow}>
                <RiAddLine aria-hidden className="size-4" />
                Add account title
              </Button>
            )}
            {ties.length > 0 && (
              <ul aria-label="Account titles by tax line" className="space-y-1 border-t border-separator-border pt-2">
                {ties.map((r) => (
                  <li key={r.portion} className="flex items-center justify-between gap-3 text-body-regular">
                    <span className="text-text-secondary">{r.label}</span>
                    <span className={cx("flex items-center gap-1 tabular-nums", r.ties ? "text-status-lime-text" : "text-status-yellow-text")}>
                      {formatAmount(r.allocated)}
                      {r.expected != null ? ` of ${formatAmount(r.expected)}` : ""}
                      {r.ties ? <RiCheckLine aria-label="Ties" className="size-4" /> : <RiErrorWarningLine aria-label="Does not tie" className="size-4" />}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {fig.rows.some((r) => r.portion === "books_only") && (
              <p className="text-caption-1-regular text-text-tertiary">{BOOKS_ONLY_LABEL}: posted to the Books and kept out of every BIR return and list.</p>
            )}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <Pick label="Goes to the Books as" name="payment_terms" value={terms} onChange={(x) => setTerms(x === "charge" ? "charge" : "cash")} options={postingChoices(kind).map((c) => ({ id: c.value, label: c.label }))} isDisabled={disabled} />
            {terms === "cash" && (
              <Pick label={kind === "sales" ? "Deposited to" : "Paid from"} name="payment_account" value={cash} onChange={setCash} options={booking.cashAccounts} isDisabled={disabled} tone={cash ? "neutral" : "error"} />
            )}
          </div>

          <p className="text-caption-1-regular text-text-tertiary">
            {booking.inBooks ? (
              <>
                In the Books: <Link href={booking.inBooks} className="hover:underline">{kind === "sales" ? "Sales Invoice" : "Purchase Invoice"}</Link>
                {mode === "edit" ? ". Approving again voids it and posts it again from these figures." : "."}
              </>
            ) : (
              `Approving posts it to the Books as ${postingChoices(kind).find((c) => c.value === terms)?.label}.`
            )}{" "}
            <Link href={booking.booksHref} className="hover:underline">Books</Link>
          </p>
        </div>
      )}
    </div>
  );
}
