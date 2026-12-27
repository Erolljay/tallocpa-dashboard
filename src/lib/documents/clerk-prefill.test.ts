import { describe, expect, it } from "vitest";
import { withClerkCategories, type ClerkLine } from "./clerk-prefill";
import { computeFigures, fromStoredFields, portionCodes } from "./invoice-figures";

const line = (tax_code: string, amount: string): ClerkLine => ({ account_id: "a", tax_code_id: `t-${tax_code}`, tax_code, amount, account_basis: "guess", tax_basis: "guess" });
const read = { vatable: "5000.00", vat: "600.00", total: "5600.00" };

describe("withClerkCategories", () => {
  it("shares a parts and labor invoice between goods and services; the VAT and the total stay as read", () => {
    const f = withClerkCategories(read, [line("IVAT12-OG", "3000.00"), line("IVAT12-S", "2000.00")], "purchase_receipt");
    expect(f).toMatchObject({ ...read, slp_category: null, vatable_goods: "3000.00", vatable_services: "2000.00" });
    const i = fromStoredFields(f, "purchase", true);
    expect(computeFigures(i)).toMatchObject({ total: 560000, vat: 60000 });
    expect(portionCodes(i)).toEqual([{ portion: "vatable_goods", code: "IVAT12-OG" }, { portion: "vatable_services", code: "IVAT12-S" }]);
  });
  it("puts a repair shop's invoice on services", () => {
    const i = fromStoredFields(withClerkCategories(read, [line("IVAT12-S", "5000.00")], "purchase_receipt"), "purchase", true);
    expect(portionCodes(i)).toEqual([{ portion: "vatable_services", code: "IVAT12-S" }]);
  });
  it("leaves a sale, an exempt purchase and a category already chosen as they are", () => {
    expect(withClerkCategories(read, [line("OVAT12", "5000.00")], "sales_invoice")).toBe(read);
    expect(withClerkCategories(read, [line("VEP", "5000.00")], "purchase_receipt")).toBe(read);
    const chosen = { ...read, slp_category: "capital_goods" };
    expect(withClerkCategories(chosen, [line("IVAT12-S", "5000.00")], "purchase_receipt")).toBe(chosen);
  });
});
