import { describe, expect, it } from "vitest";
import { PACKAGE_CAP, PACKAGE_ITEMS } from "./packages.fixture";
import { profileFromQuery } from "./params";
import { buildQuote, matches } from "./quote";
import { OWNER_SETTINGS } from "./owner-prices.fixture";
import type { ClientProfile } from "./types";

const settings = { ...OWNER_SETTINGS, monthlyCap: PACKAGE_CAP };
const base: ClientProfile = {
  taxpayerType: "individual", vatRegistered: false, percentageTax: true, ewt: "none", employees: 0, remitsContributions: false,
  documentsPerMonth: 40, complexity: [], branches: 0, monthsBehind: 0, keepsBooks: false,
};
const retainer = (p: Partial<ClientProfile>) =>
  buildQuote({ profile: { ...base, ...p }, items: PACKAGE_ITEMS, settings, taxOnFee: "percentage_tax_3", quoteDate: "2026-12-19" }).monthlyRetainer;

const TAX = { none: { vatRegistered: false, percentageTax: false }, nonvat: { vatRegistered: false, percentageTax: true }, vat: { vatRegistered: true } } as const;

describe("the Owner's packages (19 Dec 2026)", () => {
  it("prices the six packages, without and with withholding", () => {
    const table = (["individual", "corporation"] as const).map((t) =>
      (["none", "nonvat", "vat"] as const).map((k) => [retainer({ taxpayerType: t, ...TAX[k] }), retainer({ taxpayerType: t, ...TAX[k], ewt: "rental" })]),
    );
    expect(table).toEqual([
      [[1000, 2000], [2000, 3000], [2500, 3500]],
      [[2000, 3500], [3000, 4500], [4000, 5500]],
    ]);
  });

  it("charges withholding once, for expanded withholding or employees or both", () => {
    expect(retainer({ employees: 4 })).toBe(3000);
    expect(retainer({ ewt: "tamp_regular", employees: 10 })).toBe(3000);
  });

  it("adds payroll from 11 employees: +500, +1,000, then +1,000 for each further 50", () => {
    expect([10, 11, 30, 31, 50, 51, 100, 101, 150].map((n) => retainer({ employees: n }) - 3000)).toEqual([0, 500, 500, 1000, 1000, 2000, 2000, 3000, 3000]);
  });

  it("adds bookkeeping only when the client takes it, by documents a month", () => {
    expect(retainer({ keepsBooks: true, documentsPerMonth: 150 })).toBe(3500);
    expect(retainer({ keepsBooks: true, documentsPerMonth: 151 })).toBe(4500);
    expect(retainer({ keepsBooks: false, documentsPerMonth: 151 })).toBe(2000);
  });

  it("quotes above the ₱8,000 cap: Business VAT with withholding, 151–300 documents, sits exactly on it", () => {
    const q = (p: Partial<ClientProfile>) =>
      buildQuote({ profile: { ...base, taxpayerType: "corporation", vatRegistered: true, ewt: "rental", keepsBooks: true, ...p }, items: PACKAGE_ITEMS, settings, taxOnFee: "percentage_tax_3", quoteDate: "2026-12-19" });
    expect(q({ documentsPerMonth: 200 })).toMatchObject({ monthlyRetainer: 8000, overCap: false });
    expect(q({ documentsPerMonth: 200, employees: 11 })).toMatchObject({ monthlyRetainer: 8500, overCap: true });
  });

  it("puts every profile in at most one base line, one tax line and one withholding line", () => {
    for (const taxpayerType of ["individual", "opc", "partnership", "corporation", "non_stock"] as const) {
      for (const k of ["none", "nonvat", "vat"] as const) {
        const p = { ...base, taxpayerType, ...TAX[k], ewt: "rental" as const };
        const comp = (c: string) => PACKAGE_ITEMS.filter((i) => i.code[0] === c && matches(i.conditions, p)).length;
        expect([comp("A") + comp("B"), comp("C")]).toEqual([k === "none" ? 1 : 2, 1]);
      }
    }
  });
});

describe("profiles from before 19 Dec 2026 keep their old reading", () => {
  it("a non-VAT client without the new answers files percentage tax and takes bookkeeping", () => {
    const { profile } = profileFromQuery({ vat: "", documents: "20" });
    expect(retainer({ ...profile, percentageTax: profile.percentageTax, keepsBooks: profile.keepsBooks })).toBe(3500);
  });

  it("reads the new answers from the form", () => {
    expect(profileFromQuery({ business_tax: "none", books: "0" }).profile).toMatchObject({ vatRegistered: false, percentageTax: false, keepsBooks: false });
    expect(profileFromQuery({ business_tax: "vat", vat: "", books: "1" }).profile).toMatchObject({ vatRegistered: true, keepsBooks: true });
    expect(profileFromQuery({ business_tax: "percentage_tax" }).profile).toMatchObject({ vatRegistered: false, percentageTax: true });
    expect(profileFromQuery({ business_tax: "bogus", vat: "1" }).profile.vatRegistered).toBe(true);
  });
});
