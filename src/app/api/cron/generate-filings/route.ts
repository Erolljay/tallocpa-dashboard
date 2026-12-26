import { NextResponse, type NextRequest } from "next/server";
import { runActingDigest } from "@/lib/acting/run";
import { runDocumentCycles } from "@/lib/cycle/run";
import { manilaToday, runFilingGeneration } from "@/lib/filings/run";
import { runPendingOcr } from "@/lib/ocr/run";
import { runSecDeadlines } from "@/lib/sec/refresh";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Nightly job (vercel.json, 02:00 Manila): creates the next 120 days of filings for every
 * client and the month's SSS, PhilHealth and Pag-IBIG remittances, runs the monthly document cycle (opening months, missed cutoffs,
 * closing months, spec §3.10; the reminders go in the morning job), reads any uploaded documents OCR has not read yet (or failed
 * on, up to 3 tries), stores the SEC GIS and AFS due dates and opens the year's SEC annual filings
 * case 45 days before the GIS due date (Q100; src/lib/sec/refresh.ts), then emails the Owner the acting approver's approvals of the day before (Q58).
 * It issues no statements: billing is run from Billing, Ready to bill (docs/REWORK.md, 16c). It tells the Owner of any
 * return whose tax is still not billed the day before its BIR deadline, or once approved or filed (20270130000002).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = supabaseAdmin();
  const result = await runFilingGeneration(admin);
  const remittances = await admin.rpc("generate_contribution_remittances", {}).then((r) => (r.error ? { error: r.error.message } : { remittances: r.data as number }));
  const cycle = await runDocumentCycles(admin, manilaToday()).catch((e: Error) => ({ error: e.message }));
  const sec = await runSecDeadlines(admin, manilaToday()).catch((e: Error) => ({ error: e.message }));
  const ocr = await runPendingOcr(admin).catch((e: Error) => ({ error: e.message }));
  const acting = await runActingDigest(admin, manilaToday(), new URL(request.url).origin).catch((e: Error) => ({ error: e.message }));
  const unbilledTax = await admin.rpc("run_unbilled_tax_alerts", { p_date: manilaToday() }).then((r) => (r.error ? { error: r.error.message } : { notified: r.data as number }));
  return NextResponse.json({ ...result, missingRules: result.missingRules.length, remittances, cycle, sec, ocr, acting, unbilledTax });
}
