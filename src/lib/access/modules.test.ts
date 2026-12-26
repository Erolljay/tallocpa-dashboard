import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { allows, CLOSED_MODULES, MODULE_KEYS, moduleForPath, parseModuleAccess, requestAllowed } from "./modules";

describe("staff access modules", () => {
  // The latest migration that defines a function is the one the database runs.
  const latest = (fn: string) => {
    const dir = path.resolve(import.meta.dirname, "../../../supabase/migrations");
    const pattern = new RegExp(`function private\\.${fn}\\(\\)[\\s\\S]*?array\\[([\\s\\S]*?)\\]`);
    const file = readdirSync(dir).sort().reverse().find((f) => pattern.test(readFileSync(path.join(dir, f), "utf8")))!;
    const body = readFileSync(path.join(dir, file), "utf8").match(pattern)![1];
    return [...body.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  };

  it("lists the same modules as private.access_modules()", () => {
    expect([...MODULE_KEYS].sort()).toEqual(latest("access_modules"));
  });

  it("closes the same modules as private.closed_modules()", () => {
    expect([...CLOSED_MODULES].sort()).toEqual(latest("closed_modules"));
    expect(CLOSED_MODULES).toEqual(["billing"]);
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
    expect(moduleForPath("/app/collections")).toBe("billing");
    expect(moduleForPath("/app/collections/statements/abc")).toBe("billing");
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
    // Billing is closed until the Owner opens it.
    expect(a.levels.billing).toBe("none");
    expect(parseModuleAccess({ role: "staff", client_scope: "assigned", levels: { billing: "edit" } })!.levels.billing).toBe("edit");
    const owner = parseModuleAccess({ role: "owner", client_scope: "all", levels: { books: "none" } })!;
    expect(owner.levels.books).toBe("edit");
    expect(owner.levels.billing).toBe("edit");
  });

  it("holds back only staff the database says must finish their training", () => {
    const training = (role: string, given?: unknown) => parseModuleAccess({ role, client_scope: "assigned", levels: {}, training: given })!.training;
    expect(training("staff", { open: true, blocked: true })).toEqual({ open: true, blocked: true });
    expect(training("owner", { open: false, blocked: true })).toEqual({ open: true, blocked: false });
    // Before the migration there is no answer: nobody is held back.
    expect(training("reviewer")).toEqual({ open: false, blocked: false });
  });

  it("lets a request through by level: View reads, Edit changes", () => {
    const a = parseModuleAccess({ role: "staff", client_scope: "assigned", levels: { books: "view", leads: "none" } })!;
    expect(requestAllowed(a, "/app/clients/x/books", false)).toBeNull();
    expect(requestAllowed(a, "/app/clients/x/books", true)).toEqual({ module: "books", need: "edit" });
    expect(requestAllowed(a, "/app/leads", false)).toEqual({ module: "leads", need: "view" });
    expect(requestAllowed(a, "/app/work", true)).toBeNull();
  });
});
