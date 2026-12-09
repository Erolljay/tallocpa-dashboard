import { describe, expect, it } from "vitest";
import { clientAreaOf, clientIdOfPath, clientSubsFor, isClientId, switchClientHref } from "./switch";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const REC = "33333333-3333-4333-8333-333333333333";

describe("switchClientHref", () => {
  it("keeps the screen and the period", () => {
    expect(switchClientHref(`/app/clients/${A}/books/sales-invoices`, "month=2026-11&view=quarter", B)).toBe(`/app/clients/${B}/books/sales-invoices?month=2026-11&view=quarter`);
    expect(switchClientHref(`/app/clients/${A}/returns`, "", B)).toBe(`/app/clients/${B}/returns`);
    expect(switchClientHref(`/app/clients/${A}/year-end`, "year=2025-12-31", B)).toBe(`/app/clients/${B}/year-end?year=2025-12-31`);
    expect(switchClientHref(`/app/clients/${A}/books`, null, B)).toBe(`/app/clients/${B}/books`);
  });

  it("drops one record's sub-path back to the module", () => {
    expect(switchClientHref(`/app/clients/${A}/books/sales-invoices/${REC}`, "month=2026-11", B)).toBe(`/app/clients/${B}/books/sales-invoices?month=2026-11`);
    expect(switchClientHref(`/app/clients/${A}/books/sales-invoices/${REC}/edit`, "", B)).toBe(`/app/clients/${B}/books/sales-invoices`);
    expect(switchClientHref(`/app/clients/${A}/books/journal/new`, "month=2026-10", B)).toBe(`/app/clients/${B}/books/journal?month=2026-10`);
    expect(switchClientHref(`/app/clients/${A}/books/reports/2307/print`, "month=2026-10&form=x", B)).toBe(`/app/clients/${B}/books/reports/2307?month=2026-10`);
  });

  it("keeps screens below a module that every client has", () => {
    expect(switchClientHref(`/app/clients/${A}/books/reports/statements`, "month=2026-09", B)).toBe(`/app/clients/${B}/books/reports/statements?month=2026-09`);
    expect(switchClientHref(`/app/clients/${A}/books/months`, "year=2026", B)).toBe(`/app/clients/${B}/books/months?year=2026`);
  });

  it("drops query that names one client's records", () => {
    const q = new URLSearchParams({ month: "2026-11", q: "acme", party: "name:acme", invoice: REC, supplier: REC, other: REC });
    expect(switchClientHref(`/app/clients/${A}/books/receipts/new`, q, B)).toBe(`/app/clients/${B}/books/receipts?month=2026-11`);
  });

  it("opens the client's overview for any other path", () => {
    expect(switchClientHref("/app/books", "", B)).toBe(`/app/clients/${B}`);
    expect(switchClientHref("/app/clients/new", "", B)).toBe(`/app/clients/${B}`);
  });
});

describe("clientAreaOf", () => {
  it("finds the area on entry pages and client pages", () => {
    expect(clientAreaOf("/app/books")).toBe("books");
    expect(clientAreaOf("/app/returns")).toBe("returns");
    expect(clientAreaOf("/app/year-end")).toBe("year-end");
    expect(clientAreaOf(`/app/clients/${A}/books/sales-invoices/${REC}`)).toBe("books");
    expect(clientAreaOf(`/app/clients/${A}/returns`)).toBe("returns");
    expect(clientAreaOf(`/app/clients/${A}/year-end`)).toBe("year-end");
  });

  it("is null elsewhere", () => {
    expect(clientAreaOf(`/app/clients/${A}`)).toBeNull();
    expect(clientAreaOf(`/app/clients/${A}/brief`)).toBeNull();
    expect(clientAreaOf("/app/clients")).toBeNull();
    expect(clientAreaOf("/app/bookshelf")).toBeNull();
    expect(clientAreaOf("/app/registrations")).toBeNull();
  });
});

describe("clientIdOfPath and isClientId", () => {
  it("reads the client id", () => {
    expect(clientIdOfPath(`/app/clients/${A}/books`)).toBe(A);
    expect(clientIdOfPath("/app/clients/new")).toBeNull();
    expect(clientIdOfPath("/app/clients")).toBeNull();
    expect(isClientId(A)).toBe(true);
    expect(isClientId("abc")).toBe(false);
    expect(isClientId(undefined)).toBe(false);
  });
});

describe("clientSubsFor", () => {
  it("gives the Owner everything", () => {
    expect(clientSubsFor({ owner: true, assigned: false, levels: null })).toEqual(["books", "returns", "year-end", "registrations", "billing"]);
  });

  it("gives work areas only to staff assigned to a client", () => {
    expect(clientSubsFor({ owner: false, assigned: true, levels: { billing: "none" } })).toEqual(["books", "returns", "year-end", "registrations"]);
    expect(clientSubsFor({ owner: false, assigned: false, levels: { billing: "none" } })).toEqual(["registrations"]);
  });

  it("follows Settings → Staff access", () => {
    expect(clientSubsFor({ owner: false, assigned: true, levels: { books: "none", filings: "view", registrations: "none", billing: "view" } })).toEqual(["returns", "billing"]);
    expect(clientSubsFor({ owner: false, assigned: true, levels: { filings: "none" } })).toEqual(["books", "year-end", "registrations"]);
  });

  it("keeps Billing closed when the access cannot be read", () => {
    expect(clientSubsFor({ owner: false, assigned: true, levels: null })).toEqual(["books", "returns", "year-end", "registrations"]);
  });
});
