/**
 * Reading a won Moxie deal into what TalloCPA OS needs (migration
 * 20270206000001_moxie_won_handoff.sql). Pure: no network, no database.
 *
 * Only the won stages below hand a client over. Moxie also counts its "Complete" stage
 * as won; that is the end of an engagement, not a new client, so it is left out.
 */

/** Won stages of the Moxie "Sales pipeline" → the service each one means (null: read the deal's services field). */
export const MOXIE_WON_STAGES: Record<string, { label: string; service: string | null }> = {
  "e113ad24-3b6b-4ef1-842f-56ecef089e2c": { label: "Tax Compliance Clients", service: "tax_compliance" },
  "5b66d04c-8d5c-402f-9328-0f1d39cabef3": { label: "Bookkeeping Clients", service: "bookkeeping" },
  // Payroll withholding and contributions are filed under tax compliance in TalloCPA OS.
  "898f393e-7b80-47b5-b68c-093156d572c1": { label: "Payroll Outsourcing Clients", service: "tax_compliance" },
  "a0d237ab-cb1a-49ed-aa40-b4345945ae51": { label: "Onboarding", service: null },
};

/** The deal's "Service Interested" checkbox field in Moxie, and how its options map to service lines. */
export const MOXIE_SERVICES_FIELD = "20de1611-f879-4702-8cc8-a4f57df47425";
const SERVICE_OPTIONS: Record<string, string> = {
  "tax compliance": "tax_compliance",
  bookkeeping: "bookkeeping",
};

export interface MoxieContact {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  defaultContact?: boolean | null;
}

export interface MoxieOpportunity {
  id: string;
  name?: string | null;
  description?: string | null;
  value?: number | null;
  statusId?: string | null;
  clientId?: string | null;
  wonOn?: string | null;
  actualCloseDate?: string | null;
  formData?: Record<string, unknown> | null;
  customValues?: Array<{ fieldId?: string; mappingKey?: string; value?: unknown }> | null;
}

export interface MoxieClient {
  id: string;
  name?: string | null;
  contacts?: MoxieContact[] | null;
}

/** What moxie_won_handoff takes. */
export interface WonDeal {
  opportunity_id: string;
  moxie_client_id: string | null;
  business_name: string;
  contact_name: string | null;
  email: string | null;
  mobile: string | null;
  services: string[];
  monthly_retainer: number;
  won_on: string | null;
  note: string;
}

/** The deal's id from a Moxie event body, wherever the event puts it. */
export function opportunityIdFromEvent(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const nested = (k: string) => (b[k] && typeof b[k] === "object" ? (b[k] as Record<string, unknown>).id : undefined);
  const id = b.id ?? b.opportunityId ?? nested("opportunity") ?? nested("data") ?? nested("payload");
  return typeof id === "string" && /^[A-Za-z0-9_-]{6,100}$/.test(id) ? id : null;
}

/** True when the deal sits in one of the won stages that hand a client over. */
export function isHandoffStage(statusId: string | null | undefined): boolean {
  return !!statusId && Object.hasOwn(MOXIE_WON_STAGES, statusId);
}

/** The service lines the deal was won for: its stage, plus what its services field ticks. */
export function servicesOf(opp: MoxieOpportunity): string[] {
  const out = new Set<string>();
  const stage = opp.statusId ? MOXIE_WON_STAGES[opp.statusId] : undefined;
  if (stage?.service) out.add(stage.service);
  for (const cv of opp.customValues ?? []) {
    if (cv.fieldId !== MOXIE_SERVICES_FIELD && cv.mappingKey !== "services") continue;
    const values = Array.isArray(cv.value) ? cv.value : typeof cv.value === "string" ? [cv.value] : [];
    for (const v of values) {
      const code = typeof v === "string" ? SERVICE_OPTIONS[v.trim().toLowerCase()] : undefined;
      if (code) out.add(code);
    }
  }
  if (out.size === 0) out.add("tax_compliance");
  return [...out];
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The deal as moxie_won_handoff takes it. The card's value is the monthly retainer. */
export function wonDeal(opp: MoxieOpportunity, client: MoxieClient | null): WonDeal {
  const contacts = client?.contacts ?? [];
  const contact = contacts.find((c) => c.defaultContact && text(c.email)) ?? contacts.find((c) => text(c.email)) ?? contacts[0] ?? null;
  const form = opp.formData ?? {};
  const contactName = contact ? [text(contact.firstName), text(contact.lastName)].filter(Boolean).join(" ") || null : null;
  const formName = [text(form.firstName), text(form.lastName)].filter(Boolean).join(" ") || text(form.name);
  const business = text(client?.name) ?? text(form.businessName) ?? text(opp.name?.split(" / ")[0]) ?? "Unnamed client";
  const won = text(opp.wonOn) ?? text(opp.actualCloseDate);
  const stage = opp.statusId ? MOXIE_WON_STAGES[opp.statusId]?.label : undefined;
  return {
    opportunity_id: opp.id,
    moxie_client_id: text(opp.clientId),
    business_name: business,
    contact_name: contactName ?? formName,
    email: text(contact?.email) ?? text(form.email),
    mobile: text(contact?.mobile) ?? text(contact?.phone) ?? text(form.phone),
    services: servicesOf(opp),
    monthly_retainer: typeof opp.value === "number" && opp.value > 0 ? opp.value : 0,
    won_on: won ? won.slice(0, 10) : null,
    note: `Won in Moxie${stage ? ` (stage: ${stage})` : ""}: ${text(opp.name) ?? opp.id}`,
  };
}
