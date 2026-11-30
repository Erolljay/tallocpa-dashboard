import { describe, expect, it } from "vitest";
import type { Queryable } from "@/lib/mcp/types";
import { pgRest, splitColumns } from "./pg-rest";

/** A stand-in connection: records every statement and answers the catalog lookups. */
function fake(fail?: RegExp) {
  const seen: { sql: string; params: unknown[] }[] = [];
  const db: Queryable = {
    async query(sql: string, params: unknown[] = []) {
      seen.push({ sql, params });
      if (fail?.test(sql)) throw new Error("permission denied");
      if (sql.includes("pg_constraint")) {
        // engagements.service_line → service_lines (the outer table holds the key); engagement_services → engagements (many).
        const many = String(params[1]).endsWith("engagement_services");
        return { rows: [{ j: [{ outer_holds: !many, child_col: many ? "engagement_id" : "service_line", parent_col: many ? "id" : "code" }] }] as never[] };
      }
      if (sql.includes("pg_proc")) return { rows: [{ j: params[0] === "books_month_status" }] as never[] };
      return { rows: [{ j: [{ ok: true }] }] as never[] };
    },
  };
  return { db, seen, statements: () => seen.map((s) => s.sql).filter((s) => !/savepoint/.test(s)) };
}

describe("splitColumns", () => {
  it("splits at top-level commas only", () => {
    expect(splitColumns("id, name, rel(a, b), other(x, deep(y, z))")).toEqual(["id", "name", "rel(a, b)", "other(x, deep(y, z))"]);
  });
});

describe("pgRest", () => {
  it("builds a filtered, ordered select as JSON, with embeds from the foreign keys", async () => {
    const f = fake();
    const r = await pgRest(f.db).from("engagements").select("id, service_lines(name), engagement_services(description)").eq("client_id", "c1").in("status", ["active", "ended"]).is("end_date", null).order("start_date", { ascending: false }).limit(5);
    expect(r).toEqual({ data: [{ ok: true }], error: null });
    const sql = f.statements().at(-1)!;
    expect(sql).toContain(`from public."engagements" t where t."client_id" = $1 and t."status"::text = any($2::text[]) and t."end_date" is null order by t."start_date" desc limit 5`);
    expect(sql).toContain(`(select row_to_json(x) from (select e0_1."name" from public."service_lines" e0_1 where e0_1."code" = t."service_line" limit 1) x) as "service_lines"`);
    expect(sql).toContain(`(select coalesce(json_agg(x), '[]'::json) from (select e0_2."description" from public."engagement_services" e0_2 where e0_2."engagement_id" = t."id") x) as "engagement_services"`);
    expect(f.seen.at(-1)!.params).toEqual([]);
    expect(f.seen.find((s) => s.sql.includes(`from public."engagements"`))!.params).toEqual(["c1", ["active", "ended"]]);
  });

  it("returns one row or null with maybeSingle", async () => {
    const f = fake();
    await pgRest(f.db).from("clients").select("id").eq("id", "x").maybeSingle();
    expect(f.statements().at(-1)).toMatch(/^select row_to_json\(x\) as j from \(select t\."id" from public\."clients" t where t\."id" = \$1 limit 1\) x$/);
  });

  it("calls a function with named arguments, as rows or as one value", async () => {
    const f = fake();
    const rest = pgRest(f.db);
    await rest.rpc("books_month_status", { p_client: "c1", p_year: 2026 });
    expect(f.statements().at(-1)).toBe(`select coalesce(json_agg(x), '[]'::json) as j from public."books_month_status"("p_client" => $1, "p_year" => $2) x`);
    await rest.rpc("benchmark_check_figures", { p_client: "c1", p_year: 2025 });
    expect(f.statements().at(-1)).toBe(`select to_json(public."benchmark_check_figures"("p_client" => $1, "p_year" => $2)) as j`);
  });

  it("turns an error into { error } inside a savepoint, so the transaction goes on", async () => {
    const f = fake(/ai_trial_balance/);
    const rest = pgRest(f.db);
    const r = await rest.rpc("ai_trial_balance", { p_client: "c1" });
    expect(r).toEqual({ data: null, error: { message: "permission denied" } });
    expect(f.seen.slice(-3).map((s) => s.sql)).toEqual([expect.stringContaining("ai_trial_balance"), expect.stringMatching(/^rollback to savepoint pgrest_\d+$/), expect.stringMatching(/^release savepoint pgrest_\d+$/)]);
    expect(await rest.from("clients").select("id")).toEqual({ data: [{ ok: true }], error: null });
  });

  it("refuses names that are not plain identifiers", async () => {
    const f = fake();
    expect((await pgRest(f.db).from("clients").select("id; drop table x")).error?.message).toMatch(/Not a plain name/);
    expect((await pgRest(f.db).rpc("x(); --")).error?.message).toMatch(/Not a plain name/);
    expect(f.statements()).toEqual([]);
  });
});
