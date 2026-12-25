import { NextResponse, type NextRequest } from "next/server";
import { requireStaff } from "@/lib/auth";
import { ebirFile } from "@/lib/ebirforms/returns";
import { manilaToday } from "@/lib/filings/run";
import { LOCKED_STATUSES, loadWorksheet } from "@/lib/returns/load";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Downloads the return as an eBIRForms save file, from the figures the worksheet page
 * shows. The same access as the worksheet: staff only, and row-level security decides
 * which filings they can see. Refused while the worksheet has errors. Nothing is stored.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/app/filings/[id]/worksheet/ebirforms-xml">) {
  const { id } = await ctx.params;
  const me = await requireStaff();
  const supabase = await supabaseServer();
  const loaded = await loadWorksheet(id, supabase);
  if (loaded?.notReady) return new NextResponse(`${loaded.notReady}.`, { status: 409 });
  if (!loaded?.module || !loaded.ctx) return new NextResponse("Not found", { status: 404 });

  const locked = LOCKED_STATUSES.includes(loaded.filing.status);
  const result = locked && loaded.saved?.result ? loaded.saved.result : loaded.module.compute(loaded.ctx);
  if (result.errors.length) return new NextResponse("The worksheet has problems to fix first; see the worksheet page.", { status: 409 });

  // The firm's telephone and email go on the return, as on those it files.
  const { data: brand, error } = await supabase.from("brands").select("phone, reply_to_email").eq("id", me.staff.brandId).single();
  if (error) throw new Error(`Could not read the firm's contact details: ${error.message}`);
  const { file, problem } = ebirFile(loaded.ctx, result, { phone: brand.phone, email: brand.reply_to_email }, manilaToday());
  if (!file) return new NextResponse(problem, { status: 409 });

  return new NextResponse(new Uint8Array(Buffer.from(file.body, "latin1")), {
    headers: {
      // Not well-formed XML, so not sent as XML: the browser only has to save it.
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
