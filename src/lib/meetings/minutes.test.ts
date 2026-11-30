import { describe, expect, it } from "vitest";
import { actionItemsFromForm, actionItemsFromRow, minutesFromForm, minutesPayload, MINUTES_TEMPLATE, parseActionItemLine, parseTemplateMinutes } from "./minutes";
import { parseTranscript } from "./transcript";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("one action-item line (who · what · by when)", () => {
  it("reads who, what and the due date", () => {
    expect(parseActionItemLine("Joy · collect the 2307s from Molo Foods · Dec 5, 2026")).toEqual({ who: "Joy", what: "collect the 2307s from Molo Foods", due_on: "2026-12-05", becomes: "none" });
  });
  it("takes other separators, bullets and 'by'", () => {
    expect(parseActionItemLine("- Client | send the bank statements | by 12/15/2026")).toEqual({ who: "Client", what: "send the bank statements", due_on: "2026-12-15", becomes: "none" });
    expect(parseActionItemLine("2) Owner - review the engagement letter - 2026-12-01")).toEqual({ who: "Owner", what: "review the engagement letter", due_on: "2026-12-01", becomes: "none" });
  });
  it("leaves out a date it cannot read, keeping the text", () => {
    expect(parseActionItemLine("Joy · call the client · next week")).toEqual({ who: "Joy", what: "call the client · next week", becomes: "none" });
  });
  it("a lone part is the what", () => {
    expect(parseActionItemLine("Send the 2316s")).toEqual({ who: "", what: "Send the 2316s", becomes: "none" });
  });
  it("does not split a hyphenated word", () => {
    expect(parseActionItemLine("Joy · follow-up on the e-invoicing setup")).toEqual({ who: "Joy", what: "follow-up on the e-invoicing setup", becomes: "none" });
  });
  it("ignores empty lines", () => {
    expect(parseActionItemLine("   ")).toBeNull();
    expect(parseActionItemLine("- ")).toBeNull();
  });
});

describe("minutes typed on the §7 template", () => {
  it("fills each field from its heading", () => {
    const text = `Client: Jaro Hardware     Date: Nov 28, 2026     Attendees: Mr. Tan, Joy, the Owner
Purpose of meeting: Quarterly review
What the client asked / wants:
They want the VAT figures before the 20th.
Decisions made:
- Switch to monthly 2307 collection.
Action items (who · what · by when):
- Joy · collect the 2307s · Dec 5, 2026
- Client · send the bank statements · by 12/10/2026
New information about the client (business, people, accounts, tax):
Opening a second branch in Mandurriao.
Documents received / to follow:
October bank statement received.`;
    const m = parseTemplateMinutes(text)!;
    expect(m.attendees).toBe("Mr. Tan, Joy, the Owner");
    expect(m.purpose).toBe("Quarterly review");
    expect(m.client_asked).toBe("They want the VAT figures before the 20th.");
    expect(m.decisions).toBe("- Switch to monthly 2307 collection.");
    expect(m.action_items).toEqual([
      { who: "Joy", what: "collect the 2307s", due_on: "2026-12-05", becomes: "none" },
      { who: "Client", what: "send the bank statements", due_on: "2026-12-10", becomes: "none" },
    ]);
    expect(m.new_information).toBe("Opening a second branch in Mandurriao.");
    expect(m.documents_noted).toBe("October bank statement received.");
  });
  it("the blank template gives empty fields", () => {
    const m = parseTemplateMinutes(MINUTES_TEMPLATE)!;
    expect(m).toMatchObject({ purpose: "", client_asked: "", decisions: "", new_information: "", documents_noted: "", action_items: [] });
  });
  it("free text (a TwinMind summary) is not template minutes", () => {
    expect(parseTemplateMinutes("We discussed the VAT. The client will send receipts.")).toBeNull();
  });
});

describe("action items from the form", () => {
  it("reads the rows, drops empty ones and keeps the person for a task", () => {
    const r = actionItemsFromForm(form([
      ["item_who", "Joy"], ["item_who_user", "00000000-0000-0000-0000-000000000001"], ["item_what", " Collect 2307s "], ["item_due", "2026-12-05"], ["item_becomes", "task"],
      ["item_who", ""], ["item_who_user", ""], ["item_what", ""], ["item_due", ""], ["item_becomes", "none"],
      ["item_who", "Client"], ["item_who_user", "not-a-uuid"], ["item_what", "Send statements"], ["item_due", ""], ["item_becomes", "weird"],
    ]));
    expect(r).toEqual({ items: [
      { who: "Joy", who_user_id: "00000000-0000-0000-0000-000000000001", what: "Collect 2307s", due_on: "2026-12-05", becomes: "task" },
      { who: "Client", what: "Send statements", becomes: "none" },
    ] });
  });
  it("refuses a bad date and an overlong item", () => {
    expect(actionItemsFromForm(form([["item_who", ""], ["item_who_user", ""], ["item_what", "x"], ["item_due", "Dec 5"], ["item_becomes", "none"]]))).toEqual({ error: "Check the date of action item 1." });
    expect("error" in actionItemsFromForm(form([["item_who", ""], ["item_who_user", ""], ["item_what", "x".repeat(501)], ["item_due", ""], ["item_becomes", "none"]]))).toBe(true);
  });
  it("reads the minutes with their items; created ids never go back to the database", () => {
    const r = minutesFromForm(form([["purpose", "  Review \r\n"], ["decisions", "Go"], ["item_who", "Joy"], ["item_who_user", ""], ["item_what", "Call"], ["item_due", ""], ["item_becomes", "request"]]));
    expect(r).toEqual({ minutes: { purpose: "  Review", client_asked: "", decisions: "Go", new_information: "", documents_noted: "", action_items: [{ who: "Joy", what: "Call", becomes: "request" }] } });
    const payload = minutesPayload({ purpose: "", client_asked: "", decisions: "", new_information: "", documents_noted: "", action_items: [{ who: "", what: "Call", becomes: "task", created_id: "abc" }] });
    expect(payload.action_items).toEqual([{ who: "", what: "Call", becomes: "task" }]);
  });
});

describe("the OCR reply for uploaded minutes", () => {
  it("keeps the text, normalised and within the limit", () => {
    expect(parseTranscript({ text: " Purpose: review\r\nDecisions: go \n" })).toBe("Purpose: review\nDecisions: go");
    expect(parseTranscript({ text: "x".repeat(70000) })).toHaveLength(60000);
    expect(() => parseTranscript({ fields: {} })).toThrow(/no text/);
  });
});

describe("action items from a stored row", () => {
  it("is tolerant of odd values", () => {
    expect(actionItemsFromRow(null)).toEqual([]);
    expect(actionItemsFromRow([{ what: "Call", becomes: "task", created_id: "t1", due_on: "2026-12-01" }, { who: "x" }, 3])).toEqual([
      { who: "", what: "Call", due_on: "2026-12-01", becomes: "task", created_id: "t1" },
    ]);
  });
});
