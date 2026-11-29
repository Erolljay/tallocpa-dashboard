import { NextResponse, type NextRequest } from "next/server";
import { getIdentity } from "@/lib/auth";
import type { BatchAccount } from "@/lib/batch/register";
import { buildBatchTemplate, XLSX_TYPE } from "@/lib/batch/xlsx";
import { supabaseServer } from "@/lib/supabase/server";

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "").trim().replace(/\s+/g, "_");

/** The batch template for a contact's own business: ?client=<id>&kind=sales|purchases, with its chart in the dropdowns. */
export async function GET(request: NextRequest) {
  const clientId = request.nextUrl.searchParams.get("client") ?? "";
  const kind = request.nextUrl.searchParams.get("kind");
  if (kind !== "sales" && kind !== "purchases") return new NextResponse("Unknown register", { status: 400 });
  const id = await getIdentity();
  const link = id.clients.find((c) => c.clientId === clientId);
  if (id.staff || !link) return new NextResponse("Not found", { status: 404 });
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("batch_upload_context", { p_client: clientId, p_kind: kind });
  if (error) return new NextResponse("Not found", { status: 404 });
  const accounts = (data as { accounts: BatchAccount[] }).accounts;
  const buf = await buildBatchTemplate(kind, link.clientName, accounts);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${kind === "sales" ? "Sales" : "Purchases"}_Register_${safe(link.clientName)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
