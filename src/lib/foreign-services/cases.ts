import type { VatBy } from "./pesos";

/** The same made-up cases for pesoFigures() and the database's private.foreign_service_figures(), so the two never drift. */
export const FOREIGN_CASES: { name: string; input: { net: string; vat: string; vatBy: VatBy; claimVat: boolean; pesoPaid: string }; net: string; vat: string; total: string; slp: "services" | "exempt" }[] = [
  { name: "the client withholds the VAT and claims it", input: { net: "100.00", vat: "0.00", vatBy: "client", claimVat: true, pesoPaid: "5825.00" }, net: "5825.00", vat: "699.00", total: "6524.00", slp: "services" },
  { name: "a non-VAT client withholds it: part of the cost", input: { net: "100.00", vat: "0.00", vatBy: "client", claimVat: false, pesoPaid: "5825.00" }, net: "5825.00", vat: "699.00", total: "6524.00", slp: "exempt" },
  { name: "the supplier charged it, claimed once checked", input: { net: "100.00", vat: "12.00", vatBy: "supplier", claimVat: true, pesoPaid: "6524.00" }, net: "5825.00", vat: "699.00", total: "6524.00", slp: "services" },
  { name: "the supplier charged it, with centavos that do not divide", input: { net: "14.99", vat: "1.80", vatBy: "supplier", claimVat: false, pesoPaid: "985.37" }, net: "879.73", vat: "105.64", total: "985.37", slp: "exempt" },
  { name: "an exempt service", input: { net: "20.00", vat: "0.00", vatBy: "none", claimVat: false, pesoPaid: "1165.00" }, net: "1165.00", vat: "0.00", total: "1165.00", slp: "exempt" },
];
