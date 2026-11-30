import { NextResponse, type NextRequest } from "next/server";
import { requireOwner } from "@/lib/auth";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";
import { buildClientWiki, buildClientWikiIndex, clientFolders } from "@/lib/wiki/client-wiki";
import { loadClientWiki, loadClientWikiClients } from "@/lib/wiki/client-load";
import type { WikiPage } from "@/lib/wiki/markdown";
import { zipStore } from "@/lib/wiki/zip";

/** The folder the vault unzips into; open it in Obsidian as a vault. */
const VAULT_FOLDER = "Client Wiki";
/** Clients loaded at the same time (each is a few dozen small reads). */
const AT_ONCE = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Client Wiki as an Obsidian vault (docs/SECOND-MEMORY.md §4.1 and §5, build step 13):
 * a ZIP of Markdown pages, one section per client being worked for, plus Clients/Clients.md.
 * Owner only (Q86); read with the Owner's own session, so row-level security applies. The
 * app stays the source of truth. `?client=<id>` builds one client's section.
 */
export async function GET(request: NextRequest) {
  await requireOwner();
  const supabase = await supabaseServer();
  const now = new Date();
  const today = manilaToday(now);

  const all = await loadClientWikiClients(supabase);
  const folders = clientFolders(all);
  const asked = request.nextUrl.searchParams.get("client");
  let clients = all;
  if (asked !== null) {
    clients = UUID.test(asked) ? all.filter((c) => c.id === asked) : [];
    if (!clients.length) return NextResponse.json({ error: "No such client being worked for." }, { status: 404 });
  }

  const pages: WikiPage[] = buildClientWikiIndex(clients.map((c) => ({ ...c, folder: folders.get(c.id) })), today);
  for (let i = 0; i < clients.length; i += AT_ONCE) {
    const batch = await Promise.all(clients.slice(i, i + AT_ONCE).map((c) => loadClientWiki(supabase, c.id, today)));
    for (const input of batch) pages.push(...buildClientWiki({ ...input, folder: folders.get(input.client.id) }));
  }

  // ZIP keeps no time zone: write Manila wall-clock time (UTC+8, no daylight saving).
  const zip = zipStore(
    pages.map((p) => ({ path: `${VAULT_FOLDER}/${p.path}`, data: p.markdown })),
    new Date(now.getTime() + 8 * 3_600_000),
  );
  const name = asked !== null ? `client-wiki-${clients[0].code.replace(/[^A-Za-z0-9-]/g, "")}-${today}.zip` : `client-wiki-${today}.zip`;
  return new NextResponse(zip, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
