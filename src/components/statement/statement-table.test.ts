import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Statement } from "@/lib/ledger/statements";
import { StatementTable } from "./statement-table";

const income: Statement = {
  title: "Profit and Loss",
  columns: ["Q1", "Q2", "Q3", "Q4", "Total"],
  lines: [{ label: "Revenue", kind: "line", amounts: [100, 200, 300, 400, 1000] }],
} as Statement;
const position: Statement = {
  title: "Balance Sheet",
  columns: ["Q1", "Q2", "Q3", "Balance for the year"],
  lines: [{ label: "Cash", kind: "line", amounts: [100, 200, 300, 400] }],
} as Statement;

const cells = (html: string, tag: "th" | "td") => [...html.matchAll(new RegExp(`<${tag}[ >]`, "g"))].length;

describe("StatementTable slots", () => {
  it("lines the balance sheet up under the profit and loss", () => {
    const pl = renderToStaticMarkup(createElement(StatementTable, { s: income, layout: "summary", slots: 5 }));
    const bs = renderToStaticMarkup(createElement(StatementTable, { s: position, layout: "summary", slots: 5 }));
    // The same number of columns, the same fixed widths.
    expect(cells(bs, "th")).toBe(cells(pl, "th"));
    expect(cells(bs, "td")).toBe(cells(pl, "td"));
    expect(bs).toContain("table-fixed");
    // The blank slot sits before the year's column, so it lands under Total.
    expect(bs.indexOf("aria-hidden")).toBeLessThan(bs.indexOf("Balance for the year"));
    expect(bs.indexOf("Q3")).toBeLessThan(bs.indexOf("aria-hidden"));
  });
  it("leaves a statement as it was without slots", () => {
    const bs = renderToStaticMarkup(createElement(StatementTable, { s: position, layout: "summary" }));
    expect(cells(bs, "th")).toBe(5);
    expect(bs).not.toContain("table-fixed");
  });
});
