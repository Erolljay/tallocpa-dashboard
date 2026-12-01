import { describe, expect, it } from "vitest";
import { estimateCards, type EstimatesRaw } from "./estimates";

const peso = (c: number) => `P${(c / 100).toFixed(2)}`;
const month = (m: string, o: Partial<EstimatesRaw["months"][number]> = {}) => ({ month: m, non_vat_sales: 0, ewt: 0, compensation: 0, ewt_filed: false, compensation_filed: false, ...o });
const raw = (o: Partial<EstimatesRaw> = {}): EstimatesRaw => ({
  quarter_start: "2027-01-01", quarter_end: "2027-03-31", vat: true, percentage_tax: false, output_vat: "1200.00", input_vat: "450.50", pending_documents: 0,
  months: [month("2027-01-01"), month("2027-02-01"), month("2027-03-01")], ...o,
});

describe("estimateCards", () => {
  it("shows the VAT of the quarter as output less input", () => {
    const [vat] = estimateCards(raw(), "2027-02-14", peso);
    expect(vat).toMatchObject({ key: "vat", title: "VAT to pay for the quarter", amount: 74950, basis: "VAT on sales P1200.00 less VAT on purchases P450.50" });
  });
  it("says so when input VAT is the larger", () => {
    const [vat] = estimateCards(raw({ output_vat: "100", input_vat: "300" }), "2027-02-14", peso);
    expect(vat).toMatchObject({ title: "Excess input VAT for the quarter", amount: 20000 });
  });
  it("shows percentage tax for a non-VAT client, at the rate of each month", () => {
    const cards = estimateCards(raw({ vat: false, percentage_tax: true, months: [month("2027-01-01", { non_vat_sales: "10000" }), month("2027-02-01", { non_vat_sales: "5000" }), month("2027-03-01")] }), "2027-02-14", peso);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ key: "percentage_tax", amount: 45000, basis: "On sales of P15000.00 so far" });
  });
  it("shows the earliest month's withholding not yet filed", () => {
    const cards = estimateCards(raw({
      months: [month("2027-01-01", { ewt: "200", ewt_filed: true, compensation: "900" }), month("2027-02-01", { ewt: "350" }), month("2027-03-01", { ewt: "999" })],
    }), "2027-02-14", peso);
    expect(cards.find((c) => c.key === "ewt")).toMatchObject({ title: "Withholding tax on purchases, February", amount: 35000 });
    expect(cards.find((c) => c.key === "compensation")).toMatchObject({ title: "Withholding tax on payroll, January", amount: 90000 });
  });
  it("shows net income only when the Owner turned it on", () => {
    expect(estimateCards(raw(), "2027-02-14", peso).some((c) => c.key === "net_income")).toBe(false);
    // Off: a figure sent by mistake is still not shown.
    expect(estimateCards(raw({ net_income_card: false, net_income_ytd: "500" }), "2027-02-14", peso).some((c) => c.key === "net_income")).toBe(false);
    const cards = estimateCards(raw({ net_income_card: true, net_income_ytd: "12345.67", net_income_from: "2027-01-01" }), "2027-02-14", peso);
    expect(cards.at(-1)).toEqual({
      key: "net_income", title: "Net income so far this year", amount: 1234567,
      basis: "Income less costs and expenses since January 2027", caveat: "Before income tax and before quarter-end adjustments.",
    });
  });
  it("calls a negative net income a loss, and shows it without any tax card", () => {
    const cards = estimateCards(raw({ vat: false, net_income_card: true, net_income_ytd: -250, net_income_from: "2026-07-01" }), "2027-02-14", peso);
    expect(cards).toEqual([expect.objectContaining({ key: "net_income", title: "Net loss so far this year", amount: 25000, basis: "Income less costs and expenses since July 2026" })]);
  });
  it("puts no tax amount on the net income card", () => {
    const card = estimateCards(raw({ net_income_card: true, net_income_ytd: "1000" }), "2027-02-14", peso).at(-1)!;
    expect(`${card.title} ${card.basis} ${card.caveat}`).not.toMatch(/tax (due|to pay)|P\d/);
  });
});
