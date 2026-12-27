import { describe, expect, it } from "vitest";
import { matchReceipts, missingEmail, namesSupplier, type Receipt } from "./match";
import { parseStatement, readDate, type PaidLine } from "./statement";

const lines = (text: string, kind: "bank" | "card" = "bank") => {
  const s = parseStatement(text, kind, 2026);
  if ("error" in s) throw new Error(s.error);
  return s.lines.map((l) => [l.date, l.description, l.amount]);
};

describe("parseStatement", () => {
  it("reads a bank's CSV with its own heading, debit and credit columns", () => {
    expect(lines(`Account name,Molo Bakeshop\nPeriod,Dec 2026\n\nTransaction Date,Description,Debit,Credit,Balance\n12/02/2026,"GLOBE TELECOM, INC",\"1,899.00\",,50000.00\n12/03/2026,CASH DEPOSIT,,5000.00,55000.00\nTotal,,1899.00,5000.00,`)).toEqual([["2026-12-02", "GLOBE TELECOM, INC", 189900]]);
  });
  it("reads cells pasted from Excel, day first when a day is over 12", () => {
    expect(lines("Date\tParticulars\tWithdrawal\tDeposit\n05/12/2026\tMERALCO\t3,200.50\t\n28/12/2026\tPLDT\t1,699.00\t")).toEqual([["2026-12-05", "MERALCO", 320050], ["2026-12-28", "PLDT", 169900]]);
  });
  it("takes the negatives of one Amount column on a bank account, the positives on a card", () => {
    expect(lines("Date,Description,Amount\nDec 5,SHELL,-1500\nDec 6,DEPOSIT,2000")).toEqual([["2026-12-05", "SHELL", 150000]]);
    expect(lines("Date,Description,Amount\nDec 5,CANVA,600\nDec 6,PAYMENT RECEIVED,-2000", "card")).toEqual([["2026-12-05", "CANVA", 60000]]);
  });
  it("follows a DR/CR column", () => {
    expect(lines("Date,Description,Amount,Type\n2026-12-05,SHELL,1500,DR\n2026-12-06,DEPOSIT,2000,CR")).toEqual([["2026-12-05", "SHELL", 150000]]);
  });
  it("says so when there is no table, and counts rows with an unreadable date", () => {
    expect(parseStatement("hello", "bank", 2026)).toHaveProperty("error");
    expect(parseStatement("Date,Description,Debit\nsoon,X,100\n12/05/2026,Y,200", "bank", 2026)).toMatchObject({ skipped: 1, lines: [{ amount: 20000 }] });
  });
  it("reads the usual printed dates", () => {
    expect(["2026-12-05", "12/05/26", "Dec 5, 2026", "05 Dec 2026", "05DEC26", "Dec 5"].map((d) => readDate(d, false, 2026))).toEqual(Array(6).fill("2026-12-05"));
    expect(readDate("02/30/2026", false, 2026)).toBeNull();
  });
});

const receipt = (id: string, supplier: string, date: string, total: number, more: Partial<Receipt> = {}): Receipt => ({ id, supplier, number: null, date, total, withheld: 0, foreign: false, ...more });
const paid = (row: number, date: string, description: string, amount: number): PaidLine => ({ row, date, description, amount });

describe("matchReceipts", () => {
  it("leaves only the payments with no receipt", () => {
    const m = matchReceipts(
      [paid(1, "2026-12-05", "GLOBE TELEC POS", 189900), paid(2, "2026-12-08", "SHELL MOLO", 150000), paid(3, "2026-12-09", "SERVICE CHARGE", 2500), paid(4, "2026-12-10", "INSTAPAY TRANSFER", 80000)],
      [receipt("a", "Globe Telecom, Inc.", "2026-12-01", 189900), receipt("b", "Iloilo Paper Trading", "2026-12-02", 40000)],
    );
    expect(m.matches).toMatchObject([{ by: "name", receipt: { id: "a" } }]);
    expect(m.missing.map((l) => [l.row, l.transfer])).toEqual([[2, false], [4, true]]);
    expect(m.none.map((l) => l.row)).toEqual([3]);
    expect(m.unpaid.map((r) => r.id)).toEqual(["b"]);
  });
  it("uses each receipt once, and prefers the one that names the supplier", () => {
    const m = matchReceipts([paid(1, "2026-12-05", "POS 1234", 50000), paid(2, "2026-12-06", "SHELL", 50000), paid(3, "2026-12-07", "SHELL", 50000)], [receipt("s", "Shell Station", "2026-12-06", 50000), receipt("x", "Ana's Eatery", "2026-12-05", 50000)]);
    expect(m.matches.map((p) => [p.line.row, p.receipt.id, p.by])).toEqual([[1, "x", "amount"], [2, "s", "name"]]);
    expect(m.missing.map((l) => l.row)).toEqual([3]);
  });
  it("matches a payment net of the tax withheld, within 60 days of the invoice", () => {
    const r = receipt("r", "JM Realty", "2026-11-01", 1120000, { withheld: 50000 });
    expect(matchReceipts([paid(1, "2026-12-05", "JM REALTY", 1070000)], [r]).matches).toHaveLength(1);
    expect(matchReceipts([paid(1, "2027-01-15", "JM REALTY", 1070000)], [r]).matches).toHaveLength(0);
  });
  it("finds the pesos of a dollar invoice by supplier and a believable rate", () => {
    const r = receipt("c", "Canva Pty Ltd", "2026-12-03", 1499, { foreign: true });
    expect(matchReceipts([paid(1, "2026-12-04", "CANVA* I04512", 87842)], [r]).matches).toMatchObject([{ by: "dollars", rate: 58.6004 }]);
    expect(matchReceipts([paid(1, "2026-12-04", "CANVA* I04512", 300000)], [r]).missing).toHaveLength(1);
  });
  it("knows a supplier cut short by the bank, not a word they share", () => {
    expect(namesSupplier("GLOBE TELECO 0917", "Globe Telecom, Inc.")).toBe(true);
    expect(namesSupplier("ILOILO SUPPLY", "Iloilo Paper Trading")).toBe(false);
  });
});

it("writes the email that asks for them", () => {
  const m = missingEmail({ client: "Molo Bakeshop", from: "Pia Preparer", period: "December 2026", due: "January 5, 2027", lines: [{ date: "December 8, 2026", description: "SHELL MOLO", amount: "1,500.00", transfer: false }, { date: "December 10, 2026", description: "INSTAPAY", amount: "800.00", transfer: true }] });
  expect(m.subject).toBe("Receipts we still need for December 2026");
  expect(m.body).toContain("2 payments still have none");
  expect(m.body).toContain("• December 10, 2026: INSTAPAY, ₱800.00 (please tell us what this was for)");
  expect(m.body).toContain("by January 5, 2027");
});
