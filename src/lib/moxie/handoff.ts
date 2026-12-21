import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MoxieEnv } from "@/lib/env";
import { isHandoffStage, opportunityIdFromEvent, wonDeal, type MoxieClient, type MoxieOpportunity } from "./deal";

/** The Moxie events that can mean a card moved into a won stage. */
export const HANDOFF_EVENTS = new Set(["OpportunityUpdate", "OpportunityCreate"]);

async function moxieGet<T>(env: MoxieEnv, path: string, params: Record<string, string>): Promise<T> {
  const url = `${env.apiBase}/public/action/${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { "X-API-KEY": env.apiKey, accept: "application/json" }, cache: "no-store" });
  if (!res.ok) throw new Error(`Moxie ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

export interface HandoffResult {
  outcome: "ignored" | "onboarding" | "already_client" | "needs_review" | "error";
  detail: string;
  lead_id?: string | null;
  client_id?: string | null;
}

/**
 * Handles one Moxie event. The event body is only a pointer: the deal is read back from
 * Moxie's API, and a client is made only when Moxie itself says the deal is won and it
 * sits in one of the handoff stages. Every opportunity event is logged in moxie_events.
 */
export async function handleMoxieEvent(db: SupabaseClient, env: MoxieEnv, eventType: string, body: unknown): Promise<HandoffResult> {
  if (!HANDOFF_EVENTS.has(eventType)) return { outcome: "ignored", detail: `Event ${eventType} is not used.` };
  const oppId = opportunityIdFromEvent(body);
  let result: HandoffResult;
  try {
    if (!oppId) {
      result = { outcome: "needs_review", detail: "The event carried no deal id." };
    } else {
      const won = await moxieGet<MoxieOpportunity[]>(env, "opportunities/search", { id: oppId, status: "WON" });
      const opp = won[0];
      if (!opp || !isHandoffStage(opp.statusId)) {
        result = { outcome: "ignored", detail: "The deal is not in a won stage that hands a client over." };
      } else {
        const clients = opp.clientId ? await moxieGet<MoxieClient[]>(env, "clients/search", { id: opp.clientId }) : [];
        const deal = wonDeal(opp, clients[0] ?? null);
        const { data, error } = await db.rpc("moxie_won_handoff", { p_deal: deal });
        if (error) throw new Error(error.message);
        result = data as HandoffResult;
      }
    }
  } catch (e) {
    result = { outcome: "error", detail: e instanceof Error ? e.message.slice(0, 500) : "Unknown error" };
  }
  const { error } = await db.from("moxie_events").insert({
    event_type: eventType,
    opportunity_id: oppId,
    outcome: result.outcome,
    detail: result.detail,
    lead_id: result.lead_id ?? null,
    client_id: result.client_id ?? null,
    payload: body && typeof body === "object" ? body : {},
  });
  if (error) console.error("Moxie event log:", error.message);
  return result;
}
