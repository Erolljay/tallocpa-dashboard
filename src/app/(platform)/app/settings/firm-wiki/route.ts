import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";
import { buildFirmWiki } from "@/lib/wiki/firm-wiki";
import { loadFirmWiki } from "@/lib/wiki/load";
import { zipStore } from "@/lib/wiki/zip";

/** The folder the vault unzips into; open it in Obsidian as a vault. */
const VAULT_FOLDER = "Firm Wiki";

/**
 * The Firm Wiki as an Obsidian vault (docs/SECOND-MEMORY.md §4.1, build step 1): a
 * ZIP of Markdown pages, firm-level knowledge only. Owner only; read with the Owner's
 * own session, so row-level security applies. The app stays the source of truth.
 */
export async function GET() {
  const owner = await requireOwner();
  const supabase = await supabaseServer();
  const now = new Date();
  const today = manilaToday(now);
  const pages = buildFirmWiki(await loadFirmWiki(supabase, owner.staff.brandId, today));
  // ZIP keeps no time zone: write Manila wall-clock time (UTC+8, no daylight saving).
  const zip = zipStore(
    pages.map((p) => ({ path: `${VAULT_FOLDER}/${p.path}`, data: p.markdown })),
    new Date(now.getTime() + 8 * 3_600_000),
  );
  return new NextResponse(zip, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="firm-wiki-${today}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
