/**
 * The rules every connector tool must keep (docs/AI-WORKFORCE.md §7.3). A new feature's
 * tools cannot be forgotten (every ai-tools.ts file must be collected) and cannot sign
 * anything off (read or draft only, no sign-off verbs in the name).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { STANDARD_WORKFORCE } from "@/lib/ai/workforce";
import { toolInfo } from "./handler";
import { toolByName, TOOLS } from "./registry";
import { CLIENT_DATA_EMPLOYEES, toolFor, WRITE_TOOLS } from "./tool";

const SRC = path.resolve(import.meta.dirname, "../..");
const KEYS = new Set(STANDARD_WORKFORCE.map((e) => e.key));
const MARKETING = new Set(STANDARD_WORKFORCE.filter((e) => !e.clientData).map((e) => e.key));
/** Words that mean signing something off: these stay with people. */
const SIGN_OFF = /(^|_)(approve|approval|sign|signoff|post|file|release|lock|unlock|reverse|pay|paid|remit|void|close|delete|grant|revoke)(_|$)/;

function aiToolFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return aiToolFiles(p);
    return name === "ai-tools.ts" ? [p] : [];
  });
}

describe("connector tool registry", () => {
  it("collects every ai-tools.ts file in the code", () => {
    const registry = readFileSync(path.join(SRC, "lib/mcp/registry.ts"), "utf8");
    const missing = aiToolFiles(SRC)
      .map((f) => path.relative(SRC, f).replace(/\.ts$/, ""))
      .filter((rel) => !registry.includes(`"@/${rel}"`) && !(rel === "lib/mcp/ai-tools" && registry.includes(`"./ai-tools"`)));
    expect(missing).toEqual([]);
  });

  it("has tools, each with a unique, valid name that can be granted", () => {
    expect(TOOLS.length).toBeGreaterThan(0);
    const names = TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_.]{1,80}$/);
  });

  it("names only real AI employees, and gives marketing no client-data tool", () => {
    for (const t of TOOLS) {
      if (t.employees === "all") continue;
      expect(t.employees.length, t.name).toBeGreaterThan(0);
      for (const k of t.employees) expect(KEYS.has(k), `${t.name}: ${k}`).toBe(true);
      if (/client|filing|trial|ledger|books/.test(t.name)) {
        for (const k of t.employees) expect(MARKETING.has(k), `${t.name} given to ${k}`).toBe(false);
      }
    }
  });

  it("keeps marketing's tools apart: a tool for a marketing employee is for marketing only, and tools for everyone touch no client data", () => {
    for (const t of TOOLS) {
      if (t.employees === "all") {
        // "playbooks" are firm reference, not a client's books.
        expect(t.name, t.name).not.toMatch(/client|filing|trial|ledger|(?<!play)books|document|receivable|return/);
        continue;
      }
      if (t.employees.some((k) => MARKETING.has(k))) {
        for (const k of t.employees) expect(MARKETING.has(k), `${t.name} shared between marketing and ${k}`).toBe(true);
      }
    }
    const team = TOOLS.filter((t) => t.employees !== "all" && t.employees.includes("marketing_team")).map((t) => t.name).sort();
    expect(team).toEqual(["draft_follow_up", "draft_proposal", "fee_schedule", "firm_profile", "lead", "leads_pipeline", "marketing_report", "website_pages"]);
  });

  it("gives the Research Assistant (no client data) its drafts and its lead reads (Q98), and the playbooks to everyone", () => {
    const own = TOOLS.filter((t) => t.employees !== "all" && t.employees.includes("research_assistant"));
    expect(own.map((t) => [t.name, t.effect, t.employees]).sort()).toEqual([
      ["prospect_briefs_needed", "read", ["research_assistant"]],
      ["read_lead", "read", ["research_assistant"]],
      ["save_audit_rule_draft", "draft", ["research_assistant"]],
      ["save_discovery_script", "draft", ["research_assistant"]],
      ["save_playbook_draft", "draft", ["research_assistant"]],
      ["save_prospect_brief", "draft", ["research_assistant"]],
    ]);
    expect(toolByName("save_prospect_brief")!.description).toMatch(/PUBLIC BUSINESS INFORMATION ONLY/);
    expect(toolByName("save_prospect_brief")!.description).toMatch(/Never profile people/);
    expect(toolByName("save_prospect_brief")!.description).toMatch(/ASSUMPTIONS TO CONFIRM/);
    expect(STANDARD_WORKFORCE.find((e) => e.key === "research_assistant")).toMatchObject({ department: "managing_partner", runsOn: "cowork", booksLevel: "none", clientData: false, allClients: false });
    const read = TOOLS.find((t) => t.name === "industry_playbooks")!;
    expect([read.effect, read.employees]).toEqual(["read", "all"]);
  });

  it("gives the Meeting Secretary its minutes and brief drafts, the meetings read to the minutes readers, and chart-of-accounts proposals", () => {
    // The Client Wiki tools are for every client-data AI employee but the Client Concierge (checked below).
    const own = TOOLS.filter((t) => t.employees !== "all" && t.employees.includes("meeting_secretary") && t.employees.length < CLIENT_DATA_EMPLOYEES.length && !t.name.startsWith("client_wiki_"));
    expect(own.map((t) => [t.name, t.effect]).sort()).toEqual([
      ["call_scripts", "read"],
      ["client_meetings", "read"],
      ["coa_rules", "read"],
      ["draft_client_brief", "draft"],
      ["propose_coa_rule", "draft"],
      ["save_meeting_minutes", "draft"],
    ]);
    for (const n of ["save_meeting_minutes", "draft_client_brief"]) expect(toolByName(n)!.employees, n).toEqual(["meeting_secretary"]);
    expect([...(toolByName("client_meetings")!.employees as string[])].sort()).toEqual(
      ["annual_reviewer", "chief_of_staff", "fs_preparer", "meeting_secretary", "onboarding_officer", "pre_review_assistant"],
    );
    // The shared client tools it needs to confirm a client and read the brief.
    for (const n of ["list_my_clients", "get_client", "client_brief", "whoami"]) expect(toolFor(toolByName(n)!, "meeting_secretary"), n).toBe(true);
    // No writing tool, whatever it is granted, and nothing for Marketing.
    expect(TOOLS.filter((t) => toolFor(t, "meeting_secretary")).every((t) => t.effect !== "write")).toBe(true);
    for (const n of ["save_meeting_minutes", "draft_client_brief", "client_meetings"]) {
      for (const k of MARKETING) expect(toolFor(toolByName(n)!, k), `${n} for ${k}`).toBe(false);
    }
    expect(toolByName("save_meeting_minutes")!.description).toMatch(/never draft minutes for liquidation, rehabilitation or receivership/);
    expect(STANDARD_WORKFORCE.find((e) => e.key === "meeting_secretary")).toMatchObject({ department: "client_services", runsOn: "cowork", booksLevel: "none", clientData: true, allClients: false });
  });

  it("gives the Onboarding Officer the kick-off agenda draft, and the kick-off readers the agenda, never Marketing (Q98)", () => {
    expect([toolByName("save_kickoff_agenda")!.effect, toolByName("save_kickoff_agenda")!.employees]).toEqual(["draft", ["onboarding_officer"]]);
    expect(toolByName("call_scripts")!.effect).toBe("read");
    expect([...(toolByName("call_scripts")!.employees as string[])].sort()).toEqual(["chief_of_staff", "meeting_secretary", "onboarding_officer"]);
    const template = toolByName("call_script_template")!;
    expect([template.effect, template.employees]).toEqual(["read", "all"]);
    for (const n of ["save_kickoff_agenda", "call_scripts", "save_discovery_script", "save_prospect_brief", "read_lead", "prospect_briefs_needed"]) {
      expect(toolFor(toolByName(n)!, "marketing_team"), `${n} for marketing`).toBe(false);
    }
  });

  it("gives the Firm Wiki to everyone and the Client Wiki to the client-data AI employees but the Client Concierge, read only (Second Memory step 12)", () => {
    for (const n of ["firm_wiki_index", "firm_wiki_read", "firm_wiki_search"]) expect([toolByName(n)!.effect, toolByName(n)!.employees], n).toEqual(["read", "all"]);
    for (const n of ["client_wiki_index", "client_wiki_read", "client_wiki_search"]) {
      const t = toolByName(n)!;
      expect(t.effect, n).toBe("read");
      expect([...(t.employees as string[])].sort(), n).toEqual(CLIENT_DATA_EMPLOYEES.filter((k) => k !== "client_concierge").sort());
      for (const k of [...MARKETING, "client_concierge"]) expect(toolFor(t, k), `${n} for ${k}`).toBe(false);
    }
  });

  it("only reads or drafts, and never signs anything off", () => {
    for (const t of TOOLS) {
      expect(["read", "draft", "write"]).toContain(t.effect);
      expect(t.name, t.name).not.toMatch(SIGN_OFF);
    }
  });

  it("writes only through Taskman's task tools, the Owner's written exception (AGENTS.md)", () => {
    const writers = TOOLS.filter((t) => t.effect === "write");
    expect(writers.map((t) => t.name).sort()).toEqual([...WRITE_TOOLS.tools].sort());
    for (const t of writers) {
      expect(t.employees, t.name).toEqual([WRITE_TOOLS.employee]);
      expect(t.description, t.name).toMatch(/Only call after the Owner approved/);
    }
    // Taskman's own tools are exactly these five; anything else it can use (the shared client tools) only reads or drafts.
    const own = TOOLS.filter((t) => t.employees !== "all" && t.employees.length === 1 && t.employees[0] === WRITE_TOOLS.employee).map((t) => t.name).sort();
    expect(own).toEqual(["add_task", "find_staff", "list_tasks", "set_task_status", "update_task"]);
    const shared = TOOLS.filter((t) => (t.employees === "all" || t.employees.includes(WRITE_TOOLS.employee)) && !own.includes(t.name));
    for (const t of shared) expect(t.effect, t.name).not.toBe("write");
  });

  it("describes each tool and gives it an object input schema", () => {
    for (const t of TOOLS) {
      expect(t.title.length, t.name).toBeGreaterThan(2);
      expect(t.description.length, t.name).toBeGreaterThan(20);
      expect(t.input).toBeInstanceOf(z.ZodObject);
      const info = toolInfo(t);
      expect(info.inputSchema.type, t.name).toBe("object");
      expect(info.annotations.readOnlyHint).toBe(t.effect === "read");
    }
  });
});
