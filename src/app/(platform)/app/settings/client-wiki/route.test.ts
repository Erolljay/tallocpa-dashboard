/**
 * The Owner's Client Wiki download (docs/SECOND-MEMORY.md §4.1, build step 13): Owner
 * only, read with the Owner's own session, a ZIP that unzips into "Client Wiki/".
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixture } from "@/lib/wiki/client-wiki.fixture";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ requireOwner: vi.fn() }));
const load = vi.hoisted(() => ({ loadClientWiki: vi.fn(), loadClientWikiClients: vi.fn() }));
const session = vi.hoisted(() => ({ supabaseServer: vi.fn(async () => ({ session: "owner" })) }));
vi.mock("@/lib/auth", () => auth);
vi.mock("@/lib/wiki/client-load", () => load);
vi.mock("@/lib/supabase/server", () => session);
vi.mock("@/lib/filings/run", () => ({ manilaToday: () => "2026-11-30" }));

const { GET } = await import("./route");

const C1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const C2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const req = (q = "") => new NextRequest(`https://app.example.invalid/app/settings/client-wiki${q}`);

beforeEach(() => {
  vi.clearAllMocks();
  auth.requireOwner.mockResolvedValue({ userId: "owner", staff: { role: "owner" } });
  load.loadClientWikiClients.mockResolvedValue([
    { id: C1, name: "ABC Trading: Corp?", code: "C-0001", status: "Active" },
    { id: C2, name: "Delta Corp", code: "C-0002", status: "Onboarding" },
  ]);
  load.loadClientWiki.mockImplementation(async (_db: unknown, id: string) => {
    const f = fixture();
    return id === C1 ? f : { ...f, client: { ...f.client, id: C2, name: "Delta Corp", code: "C-0002" } };
  });
});

describe("GET /app/settings/client-wiki", () => {
  it("refuses anyone but the Owner before reading anything", async () => {
    const refused = new Error("NEXT_REDIRECT /app?error=owner_only");
    auth.requireOwner.mockRejectedValue(refused);
    await expect(GET(req())).rejects.toBe(refused);
    expect(session.supabaseServer).not.toHaveBeenCalled();
    expect(load.loadClientWikiClients).not.toHaveBeenCalled();
    expect(load.loadClientWiki).not.toHaveBeenCalled();
  });

  it("zips every client being worked for, read with the Owner's session", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="client-wiki-2026-11-30.zip"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(load.loadClientWiki).toHaveBeenCalledTimes(2);
    for (const call of load.loadClientWiki.mock.calls) expect(call[0]).toEqual({ session: "owner" });
    // Stored, not compressed: the file names are in the archive as written.
    const bytes = Buffer.from(await res.arrayBuffer()).toString("latin1");
    for (const name of ["Client Wiki/Home.md", "Client Wiki/Clients/Clients.md", "Client Wiki/Clients/ABC Trading Corp/Client Brief.md", "Client Wiki/Clients/Delta Corp/Profile.md"]) expect(bytes).toContain(name);
  });

  it("builds one client's section with ?client=", async () => {
    const res = await GET(req(`?client=${C2}`));
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="client-wiki-C-0002-2026-11-30.zip"');
    expect(load.loadClientWiki).toHaveBeenCalledTimes(1);
    expect(load.loadClientWiki.mock.calls[0][1]).toBe(C2);
    const bytes = Buffer.from(await res.arrayBuffer()).toString("latin1");
    expect(bytes).toContain("Client Wiki/Clients/Delta Corp/Deadlines.md");
    expect(bytes).not.toContain("ABC Trading Corp/");
  });

  it("answers 404 for a client the Owner's list does not have", async () => {
    for (const q of ["?client=not-a-uuid", `?client=${"c".repeat(8)}-cccc-4ccc-8ccc-cccccccccccc`]) {
      const res = await GET(req(q));
      expect(res.status).toBe(404);
    }
    expect(load.loadClientWiki).not.toHaveBeenCalled();
  });
});
