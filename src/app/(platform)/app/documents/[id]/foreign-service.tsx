"use client";

import { useState, useTransition } from "react";
import { Button, Card, Field, Input, Notice, Select } from "@/components/ui";
import { removeForeignServiceAction, saveForeignServiceAction, type ForeignInput, type ForeignState } from "@/lib/foreign-services/actions";
import { pesoFigures, pesosAt, remitBy, type VatBy } from "@/lib/foreign-services/pesos";
import { formatAmount, toCentavos, toDecimalString } from "@/lib/returns/money";
import { showDate } from "@/lib/filings/labels";

const VAT_BY: Record<VatBy, string> = {
  supplier: "The supplier charged it on this invoice",
  client: "Not on the invoice: the client withholds it",
  none: "None: an exempt service",
};

/**
 * A purchase billed in a foreign currency (Google, Zoom, Canva…): the invoice's own amounts,
 * and the pesos the card or bank took. Saving puts the pesos in the figures to approve, so
 * the purchase goes to the SLP like any other; the foreign side stays here behind it.
 */
export function ForeignServicePanel({ documentId, initial, saved, vatRegistered, hasTin, asked }: { documentId: string; initial: ForeignInput; saved: boolean; vatRegistered: boolean; hasTin: boolean; asked: boolean }) {
  const [v, setV] = useState(initial);
  const [state, setState] = useState<ForeignState>({});
  const [pending, start] = useTransition();
  // Staff type the pesos the card took, or that day's rate; the rate then works out the pesos.
  const [rate, setRate] = useState("");
  const set = (patch: Partial<ForeignInput>, withRate = rate) =>
    setV((cur) => {
      const next = { ...cur, ...patch };
      const pesos = pesosAt(withRate, (toCentavos(next.net) ?? 0) + (next.vatBy === "supplier" ? (toCentavos(next.vat) ?? 0) : 0));
      return pesos == null ? next : { ...next, pesoPaid: toDecimalString(pesos) };
    });
  const supplier = v.vatBy === "supplier";
  const figures = pesoFigures({
    currency: v.currency,
    net: toCentavos(v.net) ?? 0,
    vat: supplier ? (toCentavos(v.vat) ?? 0) : 0,
    vatBy: v.vatBy,
    claimVat: v.claimVat && vatRegistered,
    pesoPaid: toCentavos(v.pesoPaid),
    paidOn: v.paidOn || null,
  });

  return (
    <details open={saved || asked} className="mb-4">
      <summary className="cursor-pointer text-body-medium text-button-ghost-foreground">Billed in a foreign currency?</summary>
      <Card className="mt-3" title="Foreign digital service">
        <p className="mb-4 text-body-regular text-text-secondary">
          Enter the invoice in its own currency, then the pesos the card or bank took for it, or the rate on the day it was paid. The figures to approve then change to pesos and go to the SLP as a purchase of services.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Currency" htmlFor="fx_currency">
            <Input id="fx_currency" value={v.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
          </Field>
          <Field label={`Amount before VAT (${v.currency || "foreign"})`} htmlFor="fx_net">
            <Input id="fx_net" inputMode="decimal" value={v.net} onChange={(e) => set({ net: e.target.value })} />
          </Field>
          <Field label="The 12% VAT" htmlFor="fx_by">
            <Select id="fx_by" value={v.vatBy} onChange={(e) => set({ vatBy: e.target.value as VatBy })}>
              {(Object.keys(VAT_BY) as VatBy[]).map((k) => <option key={k} value={k}>{VAT_BY[k]}</option>)}
            </Select>
          </Field>
          {supplier && (
            <Field label={`VAT charged (${v.currency || "foreign"})`} htmlFor="fx_vat">
              <Input id="fx_vat" inputMode="decimal" value={v.vat} onChange={(e) => set({ vat: e.target.value })} />
            </Field>
          )}
          <Field label="Pesos paid" hint="From the card or bank statement" htmlFor="fx_pesos">
            <Input id="fx_pesos" inputMode="decimal" value={v.pesoPaid} onChange={(e) => { setRate(""); set({ pesoPaid: e.target.value }, ""); }} />
          </Field>
          <Field label="Or the rate that day" hint={`Pesos for 1 ${v.currency || "unit"}; it fills in the pesos`} htmlFor="fx_rate">
            <Input id="fx_rate" inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); set({}, e.target.value); }} />
          </Field>
          <Field label="Date paid" hint="It can differ from the invoice's date" htmlFor="fx_on">
            <Input id="fx_on" type="date" value={v.paidOn} onChange={(e) => set({ paidOn: e.target.value })} />
          </Field>
        </div>

        <div className="mt-4 space-y-3">
          {v.vatBy === "client" && (
            <Notice tone="waiting">
              The supplier charged no VAT. By the rules the client withholds the 12% and remits it on BIR Form 1600-VT (ATC WV080){v.paidOn ? `, due ${showDate(remitBy(v.paidOn))}` : ", within 10 days after the month it was withheld"}, non-VAT clients in business too (RR 3-2025, Sec. 6(B)(1); RMC 47-2025, Q18). Saving opens that month&apos;s 1600-VT under Filings, and the Books show the VAT as owed to the BIR, not to the supplier.
            </Notice>
          )}
          {supplier && vatRegistered && (
            <Notice tone="waiting">
              The supplier charged the VAT itself. The rules name the filed 1600-VT as the proof for input VAT (RR 3-2025, Sec. 7(C)), and we found none for this case. Check with the reviewer before claiming it.
            </Notice>
          )}
          {!vatRegistered && v.vatBy !== "none" && <Notice tone="waiting">This client is not VAT-registered: no input VAT, so the VAT is part of the cost.</Notice>}
          {vatRegistered && v.vatBy !== "none" && (
            <label className="flex items-start gap-2 text-body-regular text-text-primary">
              <input type="checkbox" className="mt-0.5 size-4 accent-accent-600" checked={v.claimVat} onChange={(e) => set({ claimVat: e.target.checked })} />
              {v.vatBy === "client" ? "Claim it as input VAT. The 2550Q takes it only once the 1600-VT is filed" : "Claim it as input VAT. Tick only once the reviewer agrees"}
            </label>
          )}
          {vatRegistered && !hasTin && <Notice tone="waiting">No TIN read yet. The SLP needs the supplier&apos;s, so add its Philippine TIN below if the invoice shows one.</Notice>}
          {figures && (
            <dl className="grid gap-2 rounded-2xl bg-background-secondary-default p-4 text-body-regular sm:grid-cols-4">
              {[
                ["Rate used", `₱${figures.rate.toFixed(4)}`],
                ["Before VAT", `₱${formatAmount(figures.net)}`],
                ["VAT", `₱${formatAmount(figures.vat)}`],
                [figures.slp === "services" ? "On the SLP as services" : "On the SLP, no input VAT", `₱${formatAmount(figures.total)}`],
              ].map(([k, x]) => (
                <div key={k}>
                  <dt className="text-caption-1-regular text-text-secondary">{k}</dt>
                  <dd className="text-body-medium text-text-primary tabular-nums">{x}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={pending} onClick={() => start(async () => setState(await saveForeignServiceAction(documentId, { ...v, claimVat: v.claimVat && vatRegistered })))}>
              {pending ? "Saving…" : "Use these pesos"}
            </Button>
            {saved && (
              <Button variant="ghost" disabled={pending} onClick={() => start(async () => setState(await removeForeignServiceAction(documentId)))}>
                It is in pesos after all
              </Button>
            )}
          </div>
          {state.error && <Notice tone="blocked">{state.error}</Notice>}
          {state.ok && <Notice tone="done">{state.ok}</Notice>}
        </div>
      </Card>
    </details>
  );
}
