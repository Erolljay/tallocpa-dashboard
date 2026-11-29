import { NextResponse, type NextRequest } from "next/server";
import { runOcrBatch } from "@/lib/ocr/batch";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** Instant fall-back readings can take a few minutes. */
export const maxDuration = 300;

/**
 * The night's OCR batch (vercel.json; migration 20270112000002): 11 PM Manila sends the
 * day's client uploads to Gemini's Batch API; 5 AM and 8 AM collect the replies and save
 * them, and send anything uploaded since. Same secret as the other cron jobs.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runOcrBatch(supabaseAdmin()));
}
