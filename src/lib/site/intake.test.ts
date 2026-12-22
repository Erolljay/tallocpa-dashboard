import { describe, expect, it } from "vitest";
import { REQUEST_SERVICES, prefillFromQuery, requestHref, startHref } from "./intake";

const none = { industry: null, who: null, status: null, tax: null, service: null };

describe("startHref", () => {
  it("builds the /start link from the picker's answers", () => {
    expect(startHref({ industry: "retail", who: "non_individual", status: "current", tax: "vat", service: "tax_compliance" })).toBe(
      "/start?service=tax_compliance&who=non_individual&status=current&tax=vat&industry=retail",
    );
  });
  it("sends no business tax for a business not registered yet", () => {
    expect(startHref({ ...none, who: "individual", status: "new", tax: "vat" })).toBe("/start?who=individual&status=new");
  });
  it("is plain /start with no answers", () => {
    expect(startHref(none)).toBe("/start");
  });
});

describe("prefillFromQuery", () => {
  it("reads the picker's answers as the quote form's cards", () => {
    const p = prefillFromQuery({ who: "non_individual", status: "behind", tax: "percentage_tax", industry: "retail", service: "bookkeeping" });
    expect(p).toEqual({ who: "non_individual", status: "behind", tax: "percentage_tax", services: ["bookkeeping"], message: "Industry: Retail or trading." });
  });
  it("drops the business tax when the business is not registered yet", () => {
    expect(prefillFromQuery({ who: "individual", status: "new", tax: "vat" })).toEqual({ who: "individual", status: "new", services: [] });
  });
  it("still reads links made by the earlier picker", () => {
    expect(prefillFromQuery({ taxpayer_type: "opc", tax: ["pt", "ewt", "it"] })).toEqual({ who: "non_individual", tax: "percentage_tax", ewt: "rental", services: [] });
    expect(prefillFromQuery({ taxpayer_type: "individual", tax: "vat" })).toEqual({ who: "individual", tax: "vat", services: [] });
  });
  it("ignores unknown values", () => {
    expect(prefillFromQuery({ who: "alien", status: "x", industry: "<script>", tax: ["x"], service: "audit", request: "tax-compliance" })).toEqual({ services: [] });
  });
});

describe("simple requests", () => {
  it("offers every service without a package price, then something else", () => {
    const ids = REQUEST_SERVICES.map((s) => s.id);
    expect(ids).not.toContain("tax-compliance");
    expect(ids).not.toContain("bookkeeping");
    expect(ids).toContain("audit");
    expect(ids.at(-1)).toBe("other");
  });
  it("carries the service and message to /start", () => {
    expect(requestHref("audit", "  Audit for 2026  ")).toBe("/start?request=audit&note=Audit+for+2026");
    expect(requestHref("audit", "")).toBe("/start?request=audit");
    expect(prefillFromQuery({ request: "audit", note: "Audit for 2026", who: "individual" })).toEqual({ services: [], request: "audit", note: "Audit for 2026" });
  });
  it("keeps the message to 1,000 characters", () => {
    expect(prefillFromQuery({ request: "other", note: "x".repeat(1500) }).note).toHaveLength(1000);
  });
});
