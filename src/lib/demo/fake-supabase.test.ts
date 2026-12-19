import { describe, expect, it } from "vitest";
import { createFakeSupabase } from "./fake-supabase";
import { DEMO_CLIENT_ID, DEMO_USER, demoData } from "./sample";

const rows = [
  { id: "a", client_id: "c1", status: "posted", doc_type: "sales_invoice", month: "2026-11-01", n: 3, step: { status: "open" } },
  { id: "b", client_id: "c1", status: "returned", doc_type: "payment_proof", month: "2026-12-01", n: 1, step: { status: "done" } },
  { id: "c", client_id: "c2", status: "posted", doc_type: "sales_invoice", month: "2026-12-01", n: 2, step: null },
];
const db = createFakeSupabase({ documents: rows }, { hello: (a) => ({ said: a.p_name }) }, DEMO_USER);

describe("fake Supabase client for the portal demo", () => {
  it("filters, orders and limits like PostgREST", async () => {
    const { data } = await db.from("documents").select("id").eq("client_id", "c1").order("month", { ascending: false }).limit(5);
    expect((data as { id: string }[]).map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("supports in, not in and not is null", async () => {
    const { data } = await db.from("documents").select("id").in("client_id", ["c1", "c2"]).not("doc_type", "in", "(payment_proof,filed_return)").not("step", "is", null);
    expect((data as { id: string }[]).map((r) => r.id)).toEqual(["a"]);
  });

  it("compares dates and numbers, and filters on embedded objects", async () => {
    const { data } = await db.from("documents").select("id").gte("month", "2026-12-01").lte("n", 1);
    expect((data as { id: string }[]).map((r) => r.id)).toEqual(["b"]);
    const { data: nested } = await db.from("documents").select("id, step!inner(status)").eq("step.status", "open");
    expect((nested as { id: string }[]).map((r) => r.id)).toEqual(["a"]);
  });

  it("counts with head, and answers single rows", async () => {
    const { count, data } = await db.from("documents").select("id", { count: "exact", head: true }).eq("status", "posted");
    expect(count).toBe(2);
    expect(data).toBeNull();
    const { data: one } = await db.from("documents").select("id").eq("id", "zzz").maybeSingle();
    expect(one).toBeNull();
  });

  it("answers unknown tables empty, writes with nothing done, and calls sample functions", async () => {
    expect((await db.from("no_such_table").select("*")).data).toEqual([]);
    await db.from("documents").insert({ id: "x" });
    expect((await db.from("documents").select("id")).data).toHaveLength(3);
    expect((await db.rpc("hello", { p_name: "demo" })).data).toEqual({ said: "demo" });
    expect((await db.rpc("unknown")).data).toBeNull();
  });

  it("returns copies, so a page cannot change the sample data", async () => {
    const { data } = await db.from("documents").select("id").eq("id", "a").single();
    (data as { id: string }).id = "changed";
    expect((await db.from("documents").select("id").eq("id", "a").single()).data).toMatchObject({ id: "a" });
  });
});

describe("the demo business", () => {
  it("is the made-up sample business, signed in with full access", async () => {
    const { tables, rpcs } = demoData("2026-12-19");
    const identity = rpcs.current_identity({}) as { staff: unknown; clients: { client_id: string; access: string }[] };
    expect(identity.staff).toBeNull();
    expect(identity.clients).toEqual([expect.objectContaining({ client_id: DEMO_CLIENT_ID, access: "full" })]);
    expect(tables.clients).toEqual([expect.objectContaining({ id: DEMO_CLIENT_ID, name: "Sample Trading (demo)", tin: "000-000-000-00000" })]);
  });

  it("keeps every row on the sample business", () => {
    const { tables } = demoData("2026-12-19");
    for (const [name, list] of Object.entries(tables)) {
      for (const row of list) if ("client_id" in row) expect(row.client_id, name).toBe(DEMO_CLIENT_ID);
    }
  });

  it("works out its month from today", () => {
    const early = demoData("2027-03-04").tables.document_cycles.map((r) => r.period);
    const late = demoData("2027-03-20").tables.document_cycles.map((r) => r.period);
    expect(early).toContain("2027-02-01");
    expect(late).toContain("2027-03-01");
  });
});
