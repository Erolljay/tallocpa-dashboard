/**
 * The worksheet's DAT and CSV downloads: who is refused, and what a staff member gets.
 * Auth is the real requireStaff on a pretend session; that a staff member without the
 * client cannot read the filing at all is row-level security's (supabase/tests/worksheets.test.ts).
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ctxFor, sale } from "@/lib/returns/forms/business/testing";
import { form2550Q } from "@/lib/returns/forms/business/vat";

const session = vi.hoisted(() => ({ claims: null as object | null, identity: null as object | null }));
const load = vi.hoisted(() => ({ loadWorksheet: vi.fn(), LOCKED_STATUSES: ["filed", "paid"] }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("@/lib/returns/load", () => load);
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: { getClaims: async () => ({ data: session.claims ? { claims: session.claims } : null }) },
    rpc: async () => ({ data: session.identity, error: null }),
  }),
}));

const { GET } = await import("./route");

const get = (kind = "sls_dat_2026-01") => GET(new NextRequest(`https://app.example.invalid/app/filings/f1/worksheet/${kind}`), { params: Promise.resolve({ id: "f1", kind }) });
const ctx = ctxFor({
  form: "2550Q", periodStart: "2026-01-01", periodEnd: "2026-03-31", client: { name: "Sample Trading", tin: "123-456-789-00000", vatRegistered: true },
  documents: [sale({ month: "2026-01", partyName: "Walk-in", total: 11_200 })],
});

beforeEach(() => {
  vi.clearAllMocks();
  session.claims = { sub: "u1" };
  session.identity = { user_id: "u1", staff: { full_name: "Staff", role: "staff", brand_id: "b1" }, clients: [] };
  load.loadWorksheet.mockResolvedValue({ filing: { id: "f1", clientId: "c1", clientName: "", form: "2550Q", periodLabel: "Q1 2026", status: "preparing" }, module: form2550Q, ctx, saved: null, documents: [] });
});

describe("GET /app/filings/[id]/worksheet/[kind]", () => {
  it("sends a signed-out visitor to sign in and a client user to the portal, reading nothing", async () => {
    session.claims = null;
    await expect(get()).rejects.toThrow("redirect /login");
    session.claims = { sub: "u2" };
    session.identity = { user_id: "u2", staff: null, clients: [{ client_id: "c1", full_name: "Client", client_name: "Sample Trading" }] };
    await expect(get()).rejects.toThrow("redirect /portal");
    expect(load.loadWorksheet).not.toHaveBeenCalled();
  });

  it("answers 404 to a staff member who cannot see the filing, and for a file the return does not have", async () => {
    expect((await get("sls_dat_2026-02")).status).toBe(404);
    load.loadWorksheet.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it("refuses the Excel list the same way", async () => {
    session.claims = null;
    await expect(get("sls_xlsx")).rejects.toThrow("redirect /login");
    session.claims = { sub: "u2" };
    session.identity = { user_id: "u2", staff: null, clients: [{ client_id: "c1", full_name: "Client", client_name: "Sample Trading" }] };
    await expect(get("sls_xlsx")).rejects.toThrow("redirect /portal");
    expect(load.loadWorksheet).not.toHaveBeenCalled();
    session.identity = { user_id: "u1", staff: { full_name: "Staff", role: "staff", brand_id: "b1" }, clients: [] };
    load.loadWorksheet.mockResolvedValue(null);
    expect((await get("sls_xlsx")).status).toBe(404);
  });

  it("gives assigned staff the Excel list as a workbook, never cached", async () => {
    const res = await get("sls_xlsx");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="SLS_2026-01_2026-03.xlsx"');
    expect(res.headers.get("Content-Type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    // An .xlsx file is a zip archive.
    expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 2)]).toEqual([0x50, 0x4b]);
  });

  it("gives assigned staff the file, never cached", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="123456789S012026.DAT"');
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.text()).toContain('D,S,"","VARIOUS CUSTOMERS"');
  });
});
