"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { toCentavos, toDecimalString } from "@/lib/returns/money";
import { runFilingGeneration } from "@/lib/filings/run";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import type { VatBy } from "./pesos";

export type ForeignState = { ok?: string; error?: string };

export interface ForeignInput {
  currency: string;
  net: string;
  vat: string;
  vatBy: VatBy;
  claimVat: boolean;
  pesoPaid: string;
  paidOn: string;
}

/** Staff: enter an invoice's foreign currency and the pesos paid; its peso figures follow (migration 20270213000002). */
export async function saveForeignServiceAction(documentId: string, input: ForeignInput): Promise<ForeignState> {
  await requireStaff();
  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency) || currency === "PHP") return { error: "Enter the invoice's currency as three letters, like USD." };
  const net = toCentavos(input.net);
  const vat = input.vatBy === "supplier" ? toCentavos(input.vat) : 0;
  if (net == null || net <= 0) return { error: "Enter the amount before VAT, in the invoice's currency." };
  if (vat == null || (input.vatBy === "supplier" && vat <= 0)) return { error: "Enter the VAT the supplier charged." };
  const pesos = input.pesoPaid.trim() ? toCentavos(input.pesoPaid) : null;
  if (input.pesoPaid.trim() && (pesos == null || pesos <= 0)) return { error: "Enter the pesos paid as an amount." };
  if (input.paidOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn)) return { error: "Enter the date paid." };
  if (input.vatBy === "client" && pesos != null && !input.paidOn) return { error: "Enter the date paid: the VAT withheld goes on that month's 1600-VT." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_foreign_service", {
    p_document: documentId,
    p_currency: currency,
    p_net: toDecimalString(net),
    p_vat: toDecimalString(vat),
    p_vat_by: input.vatBy,
    p_claim_vat: input.claimVat && input.vatBy !== "none",
    p_peso_paid: pesos == null ? null : toDecimalString(pesos),
    p_paid_on: input.paidOn || null,
  });
  if (error) return { error: error.message };
  // The month's 1600-VT, if it is the first one. The nightly run creates it anyway.
  if (input.vatBy === "client" && pesos != null) after(() => runFilingGeneration(supabaseAdmin()).then(() => undefined, () => undefined));
  revalidatePath("/app/documents", "layout");
  return { ok: pesos == null ? "Saved. Add the pesos paid to finish it." : "Saved. The figures below are now in pesos." };
}

/** Staff: the invoice is in pesos after all. */
export async function removeForeignServiceAction(documentId: string): Promise<ForeignState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("remove_foreign_service", { p_document: documentId });
  if (error) return { error: error.message };
  revalidatePath("/app/documents", "layout");
  return { ok: "Removed. Read the document again to bring back its own figures." };
}
