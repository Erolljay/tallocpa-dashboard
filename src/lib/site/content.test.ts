import { describe, expect, it } from "vitest";
import { SERVICES, SERVICE_GROUPS, serviceBySlug } from "./content";

describe("services", () => {
  it("links every related service to a page that exists, never to itself", () => {
    for (const s of SERVICES) {
      for (const r of s.related) {
        expect(serviceBySlug(r), `${s.slug} -> ${r}`).not.toBeNull();
        expect(r).not.toBe(s.slug);
      }
    }
  });
  it("keeps titles within 60 characters and descriptions within 155", () => {
    for (const s of SERVICES) {
      expect(s.seoTitle.length, s.slug).toBeLessThanOrEqual(60);
      expect(s.metaDescription.length, s.slug).toBeLessThanOrEqual(155);
    }
  });
  it("has at least one service in each group", () => {
    for (const g of Object.keys(SERVICE_GROUPS)) expect(SERVICES.some((s) => s.group === g), g).toBe(true);
  });
  it("states the independence and CAS limits on every advisory page", () => {
    const advisory = SERVICES.filter((s) => s.group === "advisory");
    expect(advisory.map((s) => s.slug)).toEqual(["cloud-accounting", "business-process-automation"]);
    for (const s of advisory) {
      expect(s.notes?.join(" ")).toContain("financial statements we audit");
      expect(s.notes?.join(" ")).toContain("does not cover registering a computerized accounting system (CAS)");
    }
  });
});
