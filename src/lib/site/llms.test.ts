import { describe, expect, it } from "vitest";
import type { SiteBrand } from "./brand";
import { siteUrl } from "./config";
import { SERVICES } from "./content";
import { MAX_POSTS, PAGES, llmsText } from "./llms";
import { SITE_PAGES } from "./metadata";

/* brand.ts is server-only (it reads the database); the test builds a brand of its own. */
const BRAND: SiteBrand = {
  displayName: "Tallo CPA",
  legalName: null,
  businessAddress: null,
  registeredAddress: null,
  phone: null,
  email: null,
  website: null,
  facebookUrl: null,
  cpaLicenseNo: null,
  boaFirmAccreditationNo: null,
  boaIndividualAccreditationNo: null,
  birTaxAgentAccreditationNo: null,
  funnelLive: false,
};

const post = (n: number) => ({ slug: `post-${n}`, title: `Post [${n}]`, summary: "One line.\nAnother line.", date: "2026-12-30" });

describe("llmsText", () => {
  it("opens with the firm's name and a one-line summary", () => {
    const lines = llmsText(BRAND, []).split("\n");
    expect(lines[0]).toBe("# Tallo CPA");
    expect(lines[2]).toMatch(/^> Tallo CPA is /);
  });

  it("links every page in the sitemap and every service, once each", () => {
    expect(PAGES.map((p) => p.path).sort()).toEqual(SITE_PAGES.map((p) => p.path).sort());
    const text = llmsText(BRAND, []);
    for (const path of [...SITE_PAGES.map((p) => p.path), ...SERVICES.map((s) => `/services/${s.slug}`)]) {
      expect(text.split(`](${siteUrl(path)})`).length - 1, path).toBe(1);
    }
  });

  it("keeps each post on one line and lists only the newest", () => {
    const text = llmsText(BRAND, Array.from({ length: MAX_POSTS + 5 }, (_, i) => post(i)));
    expect(text).toContain(`- [Post 0](${siteUrl("/insights/post-0")}): One line. Another line. (2026-12-30)`);
    expect(text.match(/\/insights\/post-/g)).toHaveLength(MAX_POSTS);
  });

  it("prints contact details only when the brand has them", () => {
    expect(llmsText(BRAND, [])).not.toMatch(/Phone:|Email:|Office:|null/);
    expect(llmsText({ ...BRAND, phone: "0917 000 0000" }, [])).toContain("- Phone: 0917 000 0000.");
  });
});
