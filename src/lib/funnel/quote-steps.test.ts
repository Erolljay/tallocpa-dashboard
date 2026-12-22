import { describe, expect, it } from "vitest";
import { OWNER_SETTINGS } from "@/lib/fees/owner-prices.fixture";
import { PACKAGE_CAP, PACKAGE_ITEMS } from "@/lib/fees/packages.fixture";
import { profileFromQuery } from "@/lib/fees/params";
import { buildQuote } from "@/lib/fees/quote";
import { QUESTIONS, answered, answersFromPrefill, fieldsFrom, firstOpenStep, registrationOnly, validMobile, type Answers } from "./quote-steps";

/** The fields as requestQuoteAction reads them (quoteFields), priced with the 2027 packages. */
function retainer(a: Answers) {
  const f = fieldsFrom(a);
  const one = (k: string) => f.find(([key]) => key === k)?.[1] ?? "";
  const services = f.filter(([k]) => k === "services").map(([, v]) => v);
  const q: Record<string, string | string[]> = {};
  for (const k of ["taxpayer_type", "business_tax", "ewt", "employees", "contributions", "documents", "branches", "behind"]) q[k] = one(k);
  q.books = services.includes("bookkeeping") ? "1" : "0";
  q.complexity = [];
  const { profile } = profileFromQuery(q);
  return buildQuote({ profile, items: PACKAGE_ITEMS, settings: { ...OWNER_SETTINGS, monthlyCap: PACKAGE_CAP }, taxOnFee: "percentage_tax_3", quoteDate: "2026-12-19" }).monthlyRetainer;
}

const base: Answers = { who: "individual", status: "current", tax: "percentage_tax", staff: "0", ewt: "none", books: "0" };

describe("quote form cards", () => {
  it("asks one question per card, each with answers to tap", () => {
    expect(QUESTIONS.map((q) => q.id)).toEqual(["who", "status", "tax", "staff", "ewt", "books"]);
    for (const q of QUESTIONS) expect(q.choices.length).toBeGreaterThanOrEqual(2);
  });

  it("prices the packages from the answers, the same as the calculator", () => {
    expect(retainer({ ...base, tax: "none" })).toBe(1000);
    expect(retainer(base)).toBe(2000);
    expect(retainer({ ...base, tax: "vat" })).toBe(2500);
    expect(retainer({ ...base, who: "non_individual", tax: "vat", ewt: "rental" })).toBe(5500);
    expect(retainer({ ...base, who: "non_individual" })).toBe(3000);
    // Up to 10 employees are covered by the withholding price; then the payroll bands.
    expect(retainer({ ...base, staff: "10" })).toBe(3000);
    expect(retainer({ ...base, staff: "30" })).toBe(3500);
    expect(retainer({ ...base, staff: "more", employees: 80 })).toBe(5000);
    // Bookkeeping only when they take it.
    expect(retainer({ ...base, books: "150" })).toBe(3500);
    expect(retainer({ ...base, books: "300" })).toBe(4500);
  });

  it("sends employees with contributions, and bookkeeping as a service", () => {
    const f = fieldsFrom({ ...base, staff: "10", books: "150" });
    expect(f).toContainEqual(["contributions", "1"]);
    expect(f.filter(([k]) => k === "services")).toEqual([["services", "tax_compliance"], ["services", "bookkeeping"]]);
    expect(fieldsFrom({ ...base, status: "behind", behind: 6 })).toContainEqual(["behind", "6"]);
    expect(fieldsFrom(base)).not.toContainEqual(["contributions", "1"]);
  });

  it("asks only Individual or Non-individual first", () => {
    expect(QUESTIONS[0].choices.map((c) => c.value)).toEqual(["individual", "non_individual"]);
    expect(fieldsFrom({ ...base, who: "non_individual" })).toContainEqual(["taxpayer_type", "corporation"]);
  });

  it("ends at Business Registration when the business is not registered yet", () => {
    const a = { who: "non_individual", status: "new" };
    expect(registrationOnly(a)).toBe(true);
    expect(fieldsFrom(a)).toEqual([["taxpayer_type", "corporation"], ["services", "business_registration"], ["new_business", "1"]]);
    expect(registrationOnly(base)).toBe(false);
  });

  it("needs the number with More than 50 and Behind", () => {
    expect(answered("staff", { staff: "more" })).toBe(false);
    expect(answered("staff", { staff: "more", employees: 50 })).toBe(false);
    expect(answered("staff", { staff: "more", employees: 51 })).toBe(true);
    expect(answered("status", { status: "behind" })).toBe(false);
    expect(answered("status", { status: "behind", behind: 3 })).toBe(true);
    expect(answered("tax", {})).toBe(false);
  });

  it("preselects what the website's picker already said", () => {
    expect(answersFromPrefill({ who: "non_individual", status: "current", tax: "vat", ewt: "rental", services: [] })).toEqual({ who: "non_individual", status: "current", tax: "vat", ewt: "rental" });
    expect(answersFromPrefill({ who: "individual", status: "new", tax: "vat", services: [] })).toEqual({ who: "individual", status: "new" });
    expect(answersFromPrefill(undefined)).toEqual({});
  });

  it("opens on the first card the picker left open", () => {
    expect(firstOpenStep({})).toBe(0);
    expect(firstOpenStep({ who: "individual", status: "current", tax: "vat" })).toBe(3);
    expect(firstOpenStep({ who: "individual", status: "behind", tax: "vat" })).toBe(1);
    expect(firstOpenStep({ who: "individual", status: "new" })).toBe(QUESTIONS.length);
    expect(firstOpenStep({ status: "new" })).toBe(0);
  });

  it("accepts a Philippine mobile number only", () => {
    expect(["09171354486", "0917 135 4486", "+639171354486", "639171354486"].every(validMobile)).toBe(true);
    expect(["0917135448", "1234", "", "+6328123456"].some(validMobile)).toBe(false);
  });
});
