/**
 * The eBIRForms download: who is refused, and what a staff member gets. Auth is the real
 * requireStaff on a pretend session; that a staff member without the client cannot read
 * the filing at all is row-level security's (supabase/tests/worksheets.test.ts).
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { form2551Q } from "@/lib/returns/forms/business/percentage";
import { ctxFor, sale } from "@/lib/returns/forms/business/testing";

const session = vi.hoisted(() => ({ claims: null as object | null, identity: null as object | null, tables: [] as string[] }));
const load = vi.hoisted(() => ({ loadWorksheet: vi.fn(), LOCKED_STATUSES: ["filed", "paid"] }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("@/lib/returns/load", () => load);
vi.mock("@/lib/filings/run", () => ({ manilaToday: () => "2026-04-20" }));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: { getClaims: async () => ({ data: session.claims ? { claims: session.claims } : null }) },
    rpc: async () => ({ data: session.identity, error: null }),
    from: (table: string) => {
      session.tables.push(table);
      return { select: () => ({ eq: () => ({ single: async () => ({ data: { phone: "0335550000", reply_to_email: "books@example.com" }, error: null }) }) }) };
    },
  }),
}));

const { GET } = await import("./route");

const get = () => GET(new NextRequest("https://app.example.invalid/app/filings/f1/worksheet/ebirforms-xml"), { params: Promise.resolve({ id: "f1" }) });
const staff = { user_id: "u1", staff: { full_name: "Staff", role: "staff", brand_id: "b1" }, clients: [] };
const ctx = ctxFor({
  form: "2551Q", periodStart: "2026-01-01", periodEnd: "2026-03-31",
  client: { name: "Peña Trading", tin: "123-456-789-00000", rdoCode: "074" }, documents: [sale({ month: "2026-01", total: 200_000 })],
});
const loaded = (over: object = {}) => ({ filing: { id: "f1", clientId: "c1", clientName: "", form: "2551Q", periodLabel: "Q1 2026", status: "preparing" }, module: form2551Q, ctx, saved: null, documents: [], ...over });

beforeEach(() => {
  vi.clearAllMocks();
  session.claims = { sub: "u1" };
  session.identity = staff;
  session.tables = [];
  load.loadWorksheet.mockResolvedValue(loaded());
});

describe("GET /app/filings/[id]/worksheet/ebirforms-xml", () => {
  it("sends a signed-out visitor to sign in, reading nothing", async () => {
    session.claims = null;
    await expect(get()).rejects.toThrow("redirect /login");
    expect(load.loadWorksheet).not.toHaveBeenCalled();
  });

  it("sends a client user to the portal, reading nothing", async () => {
    session.identity = { user_id: "u2", staff: null, clients: [{ client_id: "c1", full_name: "Client", client_name: "Peña Trading" }] };
    await expect(get()).rejects.toThrow("redirect /portal");
    expect(load.loadWorksheet).not.toHaveBeenCalled();
  });

  it("answers 404 to a staff member who cannot see the filing", async () => {
    load.loadWorksheet.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not found");
    expect(session.tables).toEqual([]);
  });

  it("gives assigned staff the file under its eBIRForms name, never cached", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="12345678900000-2551Qv2018-122026Q1.xml"');
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    // Read through the caller's own session.
    expect(load.loadWorksheet.mock.calls[0][0]).toBe("f1");
    // One byte per character: the ñ is a single 0xD1.
    const body = Buffer.from(await res.arrayBuffer()).toString("latin1");
    expect(body.startsWith("<?xml version='1.0'?>")).toBe(true);
    expect(body).toContain("txtPg2TaxpayerName=PEÑA TRADINGfrm");
    expect(body).toContain("txtEmail=books@example.comtxtEmail=");
  });

  it("refuses while the Books are open or the worksheet has problems", async () => {
    load.loadWorksheet.mockResolvedValue(loaded({ ctx: null, notReady: "March 2026 is not locked" }));
    expect((await get()).status).toBe(409);
    load.loadWorksheet.mockResolvedValue(loaded({ ctx: { ...ctx, client: { ...ctx.client, taxpayerType: "individual" } } }));
    const res = await get();
    expect(res.status).toBe(409);
    expect(await res.text()).toMatch(/problems to fix first/);
  });

  it("uses the figures a filed return was saved with", async () => {
    const saved = form2551Q.compute({ ...ctx, documents: [sale({ month: "2026-01", total: 100_000 })] });
    load.loadWorksheet.mockResolvedValue(loaded({ filing: { ...loaded().filing, status: "filed" }, saved: { inputs: {}, result: saved, computedAt: null, computedBy: null } }));
    expect(await (await get()).text()).toContain("txtATCAmt1=100,000.00txtATCAmt1=");
  });
});
