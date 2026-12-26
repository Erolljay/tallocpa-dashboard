import { describe, expect, it } from "vitest";
import { cycleMessage, cycleQuarter } from "./messages";

describe("cycleMessage", () => {
  const p = { clientName: "Client A", period: "2026-11-01", cutoff: "2026-12-05", portalUrl: "https://os.example/portal" };

  it("asks for the month's documents with the cutoff day", () => {
    const m = cycleMessage("request", p);
    expect(m.subject).toBe("November 2026 documents for Client A — due Saturday, December 5");
    expect(m.bodyText).toContain("Please send Client A's November 2026 documents by Saturday, December 5.");
    expect(m.action).toEqual({ label: "Upload documents", url: "https://os.example/portal" });
  });

  it("reminds the day before", () => {
    const m = cycleMessage("reminder", p);
    expect(m.subject).toBe("Reminder: November 2026 documents are due tomorrow");
    expect(m.bodyText).toContain("due tomorrow, Saturday, December 5");
  });

  it("keeps the monthly wording when no quarter is given", () => {
    expect(cycleMessage("request", { ...p, quarter: null })).toEqual(cycleMessage("request", p));
    expect(cycleMessage("reminder", { ...p, quarter: null }).bodyText).toContain("Documents sent after the cutoff are counted in the next month");
  });
});

describe("cycleMessage on the quarterly close", () => {
  const quarter = cycleQuarter("2026-11-01", "2026-10-01", 12);
  const p = { clientName: "Client A", period: "2026-11-01", cutoff: "2026-12-05", portalUrl: "https://os.example/portal", quarter };

  it("works out the quarter of the cycle month, only from the client's first quarterly month", () => {
    expect(quarter).toEqual({ name: "October to December 2026", cutoff: "2027-01-10" });
    expect(cycleQuarter("2026-09-01", "2026-10-01", 12)).toBeNull();
    expect(cycleQuarter("2026-11-01", null, 12)).toBeNull();
    // A taxable year ending in June has the same quarters as the calendar.
    expect(cycleQuarter("2026-11-01", "2026-10-01", 6)).toEqual({ name: "October to December 2026", cutoff: "2027-01-10" });
    // A taxable year ending in January: its quarters start in February, May, August and November.
    expect(cycleQuarter("2026-11-01", "2026-11-01", 1)).toEqual({ name: "November to January 2027", cutoff: "2027-02-10" });
  });

  it("asks with the two dates", () => {
    const m = cycleMessage("request", p);
    expect(m.subject).toBe("November 2026 documents for Client A: payroll and withholding tax purchases by Saturday, December 5");
    expect(m.bodyText).toContain(
      "Payroll and purchases with withholding tax for November 2026 are needed by Saturday, December 5. Other documents of the quarter (October to December 2026) are due by Sunday, January 10.",
    );
    expect(m.bodyText).toContain("this is a reminder, not a deadline");
    expect(m.bodyText).not.toContain("late-submission fee");
    expect(m.bodyText).not.toContain("—");
    expect(m.action).toEqual({ label: "Upload documents", url: "https://os.example/portal" });
  });

  it("reminds the day before the monthly date, and still names the quarter's date", () => {
    const m = cycleMessage("reminder", p);
    expect(m.subject).toBe("Reminder: November 2026 payroll and withholding tax purchases are needed tomorrow");
    expect(m.bodyText).toContain("We have not received Client A's November 2026 documents yet.");
    expect(m.bodyText).toContain("are needed by tomorrow, Saturday, December 5. Other documents of the quarter (October to December 2026) are due by Sunday, January 10.");
  });

  it("keeps both dates in the month after the quarter ends", () => {
    const dec = { ...p, period: "2026-12-01", cutoff: "2027-01-05", quarter: cycleQuarter("2026-12-01", "2026-10-01", 12) };
    expect(cycleMessage("request", dec).bodyText).toContain(
      "Payroll and purchases with withholding tax for December 2026 are needed by Tuesday, January 5. Other documents of the quarter (October to December 2026) are due by Sunday, January 10.",
    );
  });
});

describe("the payroll reminder", () => {
  it("says the other documents arrived and the payroll is still needed", () => {
    const m = cycleMessage("payroll_reminder", { clientName: "Client A", period: "2026-11-01", cutoff: "2026-12-05", portalUrl: "https://x/portal/upload" });
    expect(m.subject).toBe("Reminder: November 2026 payroll for Client A is needed by Saturday, December 5");
    expect(m.preheader).toBe("We have Client A's other November 2026 documents. The payroll for November 2026 is still needed by Saturday, December 5.");
    expect(m.bodyText).toContain("1601-C");
    expect(m.action).toEqual({ label: "Send the payroll", url: "https://x/portal/upload" });
  });
});

describe("the maker's reminder on the 20th", () => {
  const p = { clientName: "Client A", period: "2026-12-01", cutoff: "2027-01-05", portalUrl: "https://x/portal/upload" };

  it("asks for the first and second week while the month is still running", () => {
    const m = cycleMessage("request", { ...p, today: "2026-12-20" });
    expect(m.subject).toBe("Time to send Client A's December 2026 documents");
    expect(m.preheader).toBe("Please send Client A's December 2026 documents from the first and second week now. The rest are due by Tuesday, January 5.");
    expect(m.bodyText).toContain("You do not need to wait for the month to end.");
    expect(m.bodyText).toContain("If the month ends with no transactions");
  });

  it("asks for the whole month once it has ended", () => {
    expect(cycleMessage("request", { ...p, today: "2027-01-01" })).toEqual(cycleMessage("request", p));
  });

  it("keeps the two dates on the quarterly close", () => {
    const m = cycleMessage("request", { ...p, today: "2026-12-20", quarter: cycleQuarter("2026-12-01", "2026-10-01", 12) });
    expect(m.bodyText).toContain("needed by Tuesday, January 5. Other documents of the quarter (October to December 2026) are due by Sunday, January 10.");
    expect(m.bodyText).toContain("You do not need to wait for the month to end.");
  });
});

describe("the approver's reminder three days before the cutoff", () => {
  const p = { clientName: "Client A", period: "2026-12-01", cutoff: "2027-01-05", portalUrl: "https://x/portal/upload" };

  it("says nothing came in, without a fee or a demand", () => {
    const m = cycleMessage("approver_missing", p);
    expect(m.subject).toBe("Client A's December 2026 documents have not come in yet");
    expect(m.preheader).toBe("We have not received Client A's December 2026 documents yet. They are due by Tuesday, January 5.");
    expect(m.bodyText).toContain("Nothing to submit");
    expect(m.bodyText).not.toMatch(/fee|—/);
  });

  it("asks for the rest when some came in", () => {
    const m = cycleMessage("approver_rest", p);
    expect(m.subject).toBe("Some of Client A's December 2026 documents may still be missing");
    expect(m.bodyText).toContain("by Tuesday, January 5");
    expect(m.bodyText).toContain("If everything is in");
  });

  it("names both dates on the quarterly close", () => {
    const m = cycleMessage("approver_missing", { ...p, quarter: cycleQuarter("2026-12-01", "2026-10-01", 12) });
    expect(m.bodyText).toContain("Payroll and purchases with withholding tax for December 2026 are needed by Tuesday, January 5.");
    expect(m.bodyText).toContain("due by Sunday, January 10");
  });
});
