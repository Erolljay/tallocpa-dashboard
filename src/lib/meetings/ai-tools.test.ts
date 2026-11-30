import { describe, expect, it } from "vitest";
import { ToolRefusal, type ToolContext } from "@/lib/mcp/tool";
import { clientMeetings, draftClientBrief, saveMeetingMinutes } from "./ai-tools";

const base = {
  client: "TC-0012",
  held_on: "2026-11-26",
  title: "Kickoff with Mr. Tan",
  source_text: "Pinag-usapan ang VAT registration. Mr. Tan will send the 2025 AFS by Dec 5.",
  minutes: { purpose: "Kickoff", action_items: [{ who: "Client", what: "Send the 2025 AFS", due_on: "2026-12-05", becomes: "request" }] },
};

describe("save_meeting_minutes input", () => {
  it("reads the §7 minutes with their defaults", () => {
    const r = saveMeetingMinutes.input.parse(base);
    expect(r).toMatchObject({ source: "twinmind_summary", recording_consent: "not_recorded", attendees: "" });
    expect(r.minutes).toEqual({
      purpose: "Kickoff", client_asked: "", decisions: "", new_information: "", documents_noted: "",
      action_items: [{ who: "Client", what: "Send the 2025 AFS", due_on: "2026-12-05", becomes: "request" }],
    });
  });

  it("refuses fields outside the template, a bad date, an empty text, an unknown 'becomes' and uploads", () => {
    const bad = (patch: Record<string, unknown>) => expect(saveMeetingMinutes.input.safeParse({ ...base, ...patch }).success, JSON.stringify(patch)).toBe(false);
    bad({ minutes: { purpose: "x", summary: "not a field" } });
    bad({ held_on: "26/11/2026" });
    bad({ source_text: "   " });
    bad({ title: "" });
    bad({ source: "upload" });
    bad({ recording_consent: "maybe" });
    bad({ minutes: { action_items: [{ what: "x", becomes: "approve" }] } });
    bad({ minutes: { action_items: [{ who: "Ana" }] } });
    bad({ minutes: { action_items: [{ what: "x", due_on: "Dec 5" }] } });
    bad({ minutes: { action_items: Array.from({ length: 51 }, () => ({ what: "x" })) } });
    bad({ meeting_id: "not-a-uuid" });
  });

  it("refuses a meeting dated in the future before asking the database", async () => {
    const ctx = { db: { query: async () => { throw new Error("not reached"); } }, today: "2026-11-30", noteClient() {} } as unknown as ToolContext;
    await expect(saveMeetingMinutes.run(ctx, saveMeetingMinutes.input.parse({ ...base, held_on: "2026-12-01" }))).rejects.toBeInstanceOf(ToolRefusal);
  });

  it("refuses a client it cannot find, never creating one", async () => {
    const queries: string[] = [];
    const ctx = { db: { query: async (sql: string) => (queries.push(sql), { rows: [] }) }, today: "2026-11-30", noteClient() {} } as unknown as ToolContext;
    await expect(saveMeetingMinutes.run(ctx, saveMeetingMinutes.input.parse(base))).rejects.toThrow(/No client "TC-0012"/);
    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/insert/i);
  });
});

describe("draft_client_brief input", () => {
  it("takes only the brief's sections, at least one, each with text", () => {
    expect(draftClientBrief.input.parse({ client: "TC-1", sections: { business: "Hardware store in Jaro" } }).sections).toEqual({ business: "Hardware store in Jaro" });
    for (const sections of [{}, { business: "" }, { audit: "x" }, { business: 5 }]) {
      expect(draftClientBrief.input.safeParse({ client: "TC-1", sections }).success, JSON.stringify(sections)).toBe(false);
    }
  });
});

describe("client_meetings input", () => {
  it("defaults to the 20 newest and caps at 50", () => {
    expect(clientMeetings.input.parse({ client: "TC-1" })).toMatchObject({ limit: 20 });
    expect(clientMeetings.input.safeParse({ client: "TC-1", limit: 51 }).success).toBe(false);
  });
});
