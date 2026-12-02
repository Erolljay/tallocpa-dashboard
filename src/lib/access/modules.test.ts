import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { allows, MODULE_KEYS, moduleForPath, parseModuleAccess, requestAllowed } from "./modules";

describe("staff access modules", () => {
  it("lists the same modules as private.access_modules()", () => {
    const sql = readFileSync(path.resolve(import.meta.dirname, "../../../supabase/migrations/20270123000001_staff_module_access.sql"), "utf8");
    const body = sql.match(/function private\.access_modules\(\)[\s\S]*?array\[([\s\S]*?)\]/)![1];
    const inDb = [...body.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...MODULE_KEYS].sort()).toEqual(inDb.sort());
  });

  it("maps pages to their module, the most specific path first", () => {
    expect(moduleForPath("/app/clients")).toBe("clients");
    expect(moduleForPath("/app/clients/abc")).toBe("clients");
    expect(moduleForPath("/app/clients/abc/books/quarters")).toBe("books");
    expect(moduleForPath("/app/clients/abc/payroll/month/2026-11")).toBe("payroll");
    expect(moduleForPath("/app/clients/abc/returns")).toBe("filings");
    expect(moduleForPath("/app/clients/abc/batch")).toBe("documents");
    expect(moduleForPath("/app/settings/audit-rules")).toBe("audit");
    expect(moduleForPath("/app/bir-mail")).toBe("bir_mail");
    expect(moduleForPath("/app/leads/xyz")).toBe("leads");
    // Not modules: open to every staff member, or the Owner's own pages.
    expect(moduleForPath("/app")).toBeNull();
    expect(moduleForPath("/app/work")).toBeNull();
    expect(moduleForPath("/app/settings")).toBeNull();
    expect(moduleForPath("/app/clientsx")).toBeNull();
  });

  it("orders the levels", () => {
    expect(allows("edit", "view")).toBe(true);
    expect(allows("view", "view")).toBe(true);
    expect(allows("view", "edit")).toBe(false);
    expect(allows("none", "view")).toBe(false);
  });

  it("reads the database's answer, keeping Edit for a module it does not list", () => {
    expect(parseModuleAccess(null)).toBeNull();
    const a = parseModuleAccess({ role: "staff", client_scope: "all", levels: { books: "none", leads: "view" } })!;
    expect(a.clientScope).toBe("all");
    expect([a.levels.books, a.levels.leads, a.levels.filings]).toEqual(["none", "view", "edit"]);
    const owner = parseModuleAccess({ role: "owner", client_scope: "all", levels: { books: "none" } })!;
    expect(owner.levels.books).toBe("edit");
  });

  it("lets a request through by level: View reads, Edit changes", () => {
    const a = parseModuleAccess({ role: "staff", client_scope: "assigned", levels: { books: "view", leads: "none" } })!;
    expect(requestAllowed(a, "/app/clients/x/books", false)).toBeNull();
    expect(requestAllowed(a, "/app/clients/x/books", true)).toEqual({ module: "books", need: "edit" });
    expect(requestAllowed(a, "/app/leads", false)).toEqual({ module: "leads", need: "view" });
    expect(requestAllowed(a, "/app/work", true)).toBeNull();
  });
});
