import "server-only";
/**
 * The automatic proposal (Owner, 19 Dec 2026): when the Owner has switched it on
 * (brands.auto_proposal), a website quote request that the fee schedule prices in
 * full gets its formal proposal by email at once, with a link to book the discovery
 * call on Google Meet (the lead's booking page, /book/[token]).
 *
 * Only a complete quote is sent this way: nothing on request, under the monthly cap,
 * schedule current. Anything else waits for staff on the lead page, as before. The
 * proposal carries the monthly retainer and catch-up; annual and ad hoc jobs stay
 * "not included" until staff send a fuller proposal. Never throws: the request is
 * already recorded, so a failure here only means staff send the proposal by hand.
 */
import { emailConfigured, sendBrandedEmail } from "@/lib/cycle/email";
import { loadEmailBrand, requestOrigin, siteOrigin } from "@/lib/email/brand";
import { buildProposalQuote } from "@/lib/fees/proposal";
import type { Quote } from "@/lib/fees/quote";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { proposalEmail } from "./proposal-email";
import { defaultTerms } from "./terms";

export interface AutoProposalResult {
  /** The proposal email went out. */
  sent: boolean;
  /** The discovery-call booking page, absolute when the app's address is known. */
  bookingUrl: string | null;
}

export async function autoProposal(leadId: string, quote: Quote, services: string[]): Promise<AutoProposalResult | null> {
  if (!quote.complete) return null;
  try {
    const admin = supabaseAdmin();
    const { data: lead } = await admin.from("leads").select("business_name, contact_name, brand_id, test").eq("id", leadId).maybeSingle();
    if (!lead) return null;
    const built = buildProposalQuote(quote, [], { monthly: null, catchUpFactor: null });
    if ("error" in built) return null;
    const brand = await loadEmailBrand(lead.brand_id, admin);
    const { data, error } = await admin.rpc("auto_proposal", {
      p_lead: leadId,
      p_quote: built.quote,
      p_terms: defaultTerms(brand.legalName, services),
      p_monthly: built.quote.monthlyRetainer,
      p_valid_until: quote.validUntil,
    });
    if (error || !data) return null;
    const made = data as { proposal_id: string; token: string; booking_token: string; to: string };
    const origin = siteOrigin() ?? (await requestOrigin());
    const bookingUrl = origin ? `${origin}/book/${made.booking_token}` : `/book/${made.booking_token}`;
    if (!origin || !emailConfigured()) return { sent: false, bookingUrl };

    const content = proposalEmail({
      brandName: brand.displayName,
      businessName: lead.business_name,
      contactName: lead.contact_name,
      monthlyRetainer: built.quote.monthlyRetainer,
      taxNote: built.quote.tax.note,
      validUntil: quote.validUntil,
      url: `${origin}/proposal/${made.token}`,
      bookingUrl,
      test: lead.test,
    });
    const sent = await sendBrandedEmail(made.to, content, { brand, footerNote: `you asked ${brand.displayName} for a quote`, hideSettings: true });
    if (sent !== "sent") return { sent: false, bookingUrl };
    await admin.rpc("record_auto_proposal_email", { p_proposal: made.proposal_id, p_to: made.to });
    return { sent: true, bookingUrl };
  } catch (e) {
    console.error("Automatic proposal not sent:", e instanceof Error ? e.message : e);
    return null;
  }
}
