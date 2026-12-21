import { NextResponse, type NextRequest } from "next/server";
import { moxieEnv } from "@/lib/env";
import { handleMoxieEvent } from "@/lib/moxie/handoff";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 30;

/**
 * Moxie's event webhook (docs/SETUP.md, "Moxie won deals"). Moxie sends the Bearer token
 * set on the webhook; anything else is refused. When a deal card moves into a won stage,
 * the client is created in TalloCPA OS in Onboarding (src/lib/moxie/handoff.ts). Billing
 * stays in TalloCPA OS. Answers 200 once checked, whatever came of the event, so Moxie
 * does not resend it; the outcome is kept in moxie_events.
 */
export async function POST(request: NextRequest) {
  const env = moxieEnv();
  if (!env || request.headers.get("authorization") !== `Bearer ${env.webhookSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const eventType = request.headers.get("x-event-type") ?? "";
  const body = await request.json().catch(() => null);
  const result = await handleMoxieEvent(supabaseAdmin(), env, eventType, body);
  if (result.outcome === "error") console.error("Moxie webhook:", result.detail);
  return NextResponse.json({ ok: true, outcome: result.outcome });
}
