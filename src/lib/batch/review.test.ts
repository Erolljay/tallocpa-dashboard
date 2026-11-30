import { describe, expect, it } from "vitest";
import { nameKey, nameSimilarity, reviewBatch, SIMILAR, type ReviewData } from "./review";

const chart = [
  { id: "sales", code: "4010", name: "Sales", type: "revenue", control: null },
  { id: "service", code: "4020", name: "Service Income", type: "revenue", control: null },
  { id: "supplies", code: "6010", name: "Office Supplies", type: "expense", control: null },
  { id: "repairs", code: "6020", name: "Repairs and Maintenance", type: "expense", control: null },
];

function data(rows: ReviewData["rows"], over: Partial<ReviewData> = {}): ReviewData {
  const total = rows.reduce((s, r) => s + Number(r.fields.total ?? 0), 0);
  return {
    batch: { id: "b", client_id: "c", kind: "purchases", file_name: "jan.xlsx", status: "waiting_review", source: "portal", row_count: rows.length, total: total.toFixed(2), first_date: "2027-01-05", last_date: "2027-01-31", created_at: "" },
    books: true,
    rows,
    directory: [
      { tin: "111-222-333", branch: "00000", name: "Lapaz Foods Corporation", kind: "non_individual", verified: true, this_client: true },
      { tin: "444-555-666", branch: "00000", name: "Arevalo Hardware Inc.", kind: "non_individual", verified: false, this_client: true },
    ],
    client_parties: [
      { tin: "111-222-333", branch: "00000", name: "Lapaz Foods Corporation" },
      { tin: "444-555-666", branch: "00000", name: "Arevalo Hardware Inc." },
      { tin: "777-888-999", branch: "00000", name: "Molo Printing Services" },
    ],
    history: [
      { tin: "111222333", name: null, account_id: "supplies", times: 14, last_month: "2026-12-01" },
      { tin: "111222333", name: null, account_id: "repairs", times: 2, last_month: "2026-08-01" },
      { tin: "", name: "jaro water", account_id: "supplies", times: 3, last_month: "2026-11-01" },
    ],
    presets: [{ tin: "444-555-666", account_id: "repairs" }],
    chart,
    prior_months: [{ month: "2026-11-01", count: 40, total: "100000.00" }, { month: "2026-12-01", count: 44, total: "120000.00" }],
    ...over,
  };
}
const row = (n: number, name: string, tin: string | null, account: string | null, total = "1120.00") => ({
  row: n,
  fields: { date: "2027-01-05", number: `OR ${n}`, party_name: name, party_tin: tin, total },
  account_id: account,
});

describe("names", () => {
  it("compares names without punctuation or legal-form words", () => {
    expect(nameKey("LAPAZ FOODS CORP.")).toBe("lapaz foods");
    expect(nameKey("Lapaz Foods Corporation")).toBe("lapaz foods");
    expect(nameKey("Santos & Sons Co., Inc.")).toBe("santos sons");
    expect(nameSimilarity("Arevalo Hardware Inc.", "AREVALO HARDWARE")).toBe(1);
    expect(nameSimilarity("Arevalo Hardwares", "Arevalo Hardware Inc.")).toBeGreaterThanOrEqual(SIMILAR);
    expect(nameSimilarity("Jaro Bakeshop", "Arevalo Hardware Inc.")).toBeLessThan(0.3);
  });
});

describe("reviewBatch", () => {
  it("grades each party against the directory", () => {
    const f = reviewBatch(
      data([
        row(3, "LAPAZ FOODS CORP.", "111-222-333-00000", "supplies"),
        row(4, "Arevalo Hardwares", "444555666", "repairs"),
        row(5, "Jaro Bakeshop", "111-222-333", "supplies"),
        row(6, "Molo Printing Services", "123-123-123", "supplies"),
        row(7, "Brand New Trading", "222-333-444", "supplies"),
        row(8, "Jaro Water", null, "supplies"),
      ]),
    ).rows;
    expect(f.map((r) => r.party_status)).toEqual(["same", "similar", "different", "new", "new", "no_tin"]);
    expect(f[2].flags[0]).toBe("TIN 111-222-333 is Lapaz Foods Corporation in the directory, not Jaro Bakeshop: wrong TIN or wrong name?");
    expect(f[3].flags[0]).toBe("Molo Printing Services is in the directory under TIN 777-888-999, not 123-123-123: wrong TIN or a second branch?");
    expect(f[4].flags[0]).toBe("New supplier: TIN 222-333-444 is not in the directory yet.");
    expect(f[1].flags).toContain("Spelled differently from the directory (Arevalo Hardware Inc.).");
  });

  it("takes the preset, else the account used most, and compares the file's", () => {
    const f = reviewBatch(
      data([
        row(3, "Lapaz Foods Corporation", "111-222-333", "repairs"),
        row(4, "Arevalo Hardware Inc.", "444-555-666", "repairs"),
        row(5, "Lapaz Foods Corporation", "111-222-333", null),
        row(6, "Jaro Water", null, "supplies"),
        row(7, "Brand New Trading", "222-333-444", "supplies"),
      ]),
    ).rows;
    expect(f.map((r) => r.account_status)).toEqual(["differs", "usual", "missing", "usual", "no_history"]);
    expect(f[0].usual_account).toEqual({ id: "supplies", code: "6010", name: "Office Supplies", times: 14, preset: false });
    expect(f[1].usual_account).toMatchObject({ id: "repairs", preset: true });
    expect(f[0].flags).toContain("Account 6020 Repairs and Maintenance; usually 6010 Office Supplies (14×).");
    expect(f[2].flags).toContain("No account title; usually 6010 Office Supplies.");
  });

  it("flags a TIN or a name that varies within the file", () => {
    const f = reviewBatch(data([row(3, "Lapaz Foods Corporation", "111-222-333", "supplies"), row(4, "Lapaz Food Corp", "111-222-333", "supplies"), row(5, "Lapaz Foods Corporation", "999-111-222", "supplies")])).rows;
    expect(f[0].varies_in_file).toEqual(["TIN 111-222-333 has 2 different names in this file.", "Lapaz Foods Corporation has 2 different TINs in this file."]);
    expect(f[2].varies_in_file).toEqual(["Lapaz Foods Corporation has 2 different TINs in this file."]);
  });

  it("compares the month's total with the months before", () => {
    const big = reviewBatch(data([row(3, "Lapaz Foods Corporation", "111-222-333", "supplies", "300000.00")]));
    expect(big.months).toEqual([{ month: "2027-01-01", count: 1, total: 30_000_000, prior_average: 11_000_000, ratio: 2.73 }]);
    expect(big.notes[0]).toBe("January 2027: ₱300,000.00 is 273 % of the average month before (₱110,000.00). Check the file is complete and not doubled.");
    const normal = reviewBatch(data([row(3, "Lapaz Foods Corporation", "111-222-333", "supplies", "100000.00")]));
    expect(normal.notes).toEqual([]);
    expect(reviewBatch(data([row(3, "X", null, "supplies")], { prior_months: [] })).notes).toEqual(["No earlier months in the register to compare the totals with."]);
  });

  it("does without account history at less than Full books access", () => {
    const f = reviewBatch(data([row(3, "Lapaz Foods Corporation", "111-222-333", "supplies")], { books: false, history: null, presets: null, chart: null }));
    expect(f.rows[0].account_status).toBe("unknown");
    expect(f.notes).toContain("Account history needs Full books access.");
  });

  it("counts what needs a look", () => {
    const f = reviewBatch(data([row(3, "Jaro Bakeshop", "111-222-333", "repairs"), row(4, "Brand New Trading", "222-333-444", null), row(5, "Brand New Trading", "222-333-444", null)]));
    expect(f.counts).toMatchObject({ rows: 3, flagged: 3, new_parties: 1, name_differs: 1, account_differs: 1, account_missing: 2 });
  });
});

describe("POS sales against the Z-readings", () => {
  const pos = (z: NonNullable<ReviewData["pos"]>["z"], machines: NonNullable<ReviewData["pos"]>["machines"] = [{ min: "MIN-1", z_frequency: "daily", branch: null, active: true }, { min: "MIN-9", z_frequency: "monthly", branch: null, active: true }]): ReviewData["pos"] => ({ uses_pos: true, manual_invoices: true, machines, z });
  const sale = (n: number, date: string, total: string, extra: Record<string, string> = {}, posMin: string | null = null) => ({
    row: n,
    fields: { date, number: `Z-${n}`, party_name: "Various customers", party_tin: null, total, ...extra },
    account_id: "sales",
    pos_min: posMin,
  });
  const salesData = (rows: ReviewData["rows"], p: ReviewData["pos"]) => ({ ...data(rows, { pos: p }), batch: { ...data(rows).batch, kind: "sales" as const } });

  it("matches a POS day: row sales + SC/PWD discount = Z net sales", () => {
    const f = reviewBatch(salesData(
      [sale(3, "2027-01-05", "9800.00", { discount: "200.00" }, "MIN-1"), sale(4, "2027-01-06", "5000.00", {}, "MIN-1"), sale(5, "2027-01-07", "100.00", {}, "MIN-1")],
      pos([
        { min: "MIN-1", kind: "daily", start: "2027-01-05", end: "2027-01-05", net_sales: "10000.00", sc_pwd_discount: "200.00", voids: "0" },
        { min: "MIN-1", kind: "daily", start: "2027-01-06", end: "2027-01-06", net_sales: "5500.00", sc_pwd_discount: null, voids: "0" },
      ]),
    ));
    expect(f.rows.map((r) => r.z_status)).toEqual(["match", "differs", "no_z"]);
    expect(f.rows[1].flags[0]).toBe("Sales ₱5,000.00 = ₱5,000.00, but the Z-reading's net sales are ₱5,500.00 (difference -₱500.00).");
    expect(f.rows[2].flags).toContain("No confirmed Z-reading of MIN-1 for 2027-01-07.");
    expect(f.counts).toMatchObject({ pos_rows: 3, z_differs: 1, z_missing: 1 });
  });

  it("lists Z-readings with no row, and checks a monthly machine by month", () => {
    const f = reviewBatch(salesData(
      [sale(3, "2027-01-05", "1000.00", {}, "MIN-9"), sale(4, "2027-01-20", "2000.00", {}, "MIN-9")],
      pos([
        { min: "MIN-1", kind: "daily", start: "2027-01-08", end: "2027-01-08", net_sales: "750.00", sc_pwd_discount: null, voids: "0" },
        { min: "MIN-9", kind: "monthly", start: "2027-01-01", end: "2027-01-31", net_sales: "3500.00", sc_pwd_discount: null, voids: "0" },
      ]),
    ));
    expect(f.rows.map((r) => r.z_status)).toEqual([null, null]);
    expect(f.notes).toContain("MIN-9, January 2027: POS sales + SC/PWD ₱3,000.00 against the monthly report's net sales ₱3,500.00 (difference -₱500.00).");
    expect(f.notes).toContain("The Z-reading of MIN-1 for 2027-01-08 (net sales ₱750.00) has no row in this file.");
  });

  it("compares a day's manual invoices with the Z-readings' voids", () => {
    const z = (voids: string) => [{ min: "MIN-1", kind: "daily" as const, start: "2027-01-05", end: "2027-01-05", net_sales: "1000.00", sc_pwd_discount: null, voids }];
    const rows = [sale(3, "2027-01-05", "1000.00", {}, "MIN-1"), { ...sale(4, "2027-01-05", "560.00"), fields: { ...sale(4, "2027-01-05", "560.00").fields, number: "MI 0001", party_name: "Lapaz Foods Corporation", party_tin: "111-222-333" } }];
    expect(reviewBatch(salesData(rows, pos(z("560.00")))).notes.filter((n) => n.startsWith("2027-01-05"))).toEqual([]);
    expect(reviewBatch(salesData(rows, pos(z("0")))).notes).toContain("2027-01-05: manual invoices of ₱560.00 but no voids on the Z-readings. Was the POS invoice voided when the manual invoice was issued?");
    expect(reviewBatch(salesData(rows, pos(z("300.00")))).notes).toContain("2027-01-05: manual invoices ₱560.00 against voids ₱300.00 on the Z-readings.");
  });

  it("leaves purchases and clients without a POS alone", () => {
    const f = reviewBatch(data([row(3, "Lapaz Foods Corporation", "111-222-333", "supplies")], { pos: pos([]) }));
    expect(f.rows[0].z_status).toBeNull();
    expect(f.counts.pos_rows).toBe(0);
  });

  it("applies the client's active mapping rules before the history, and says why", () => {
    const rules = [
      { id: "r1", match_kind: "party_contains" as const, match_value: "lapaz", account_id: "repairs", note: "their invoices are for the oven repairs", priority: 10, status: "active" as const, account: { id: "repairs", code: "6020", name: "Repairs and Maintenance" } },
      { id: "r2", match_kind: "party_contains" as const, match_value: "jaro", account_id: "repairs", note: "", priority: 10, status: "retired" as const, account: null },
    ];
    const f = reviewBatch(
      data(
        [
          row(3, "Lapaz Foods Corporation", "111-222-333", "repairs"),
          row(4, "Lapaz Foods Corporation", "111-222-333", "supplies"),
          row(5, "Lapaz Foods Corporation", "111-222-333", null),
          row(6, "Jaro Water", null, "supplies"),
        ],
        { rules },
      ),
    ).rows;
    expect(f.map((r) => r.account_status)).toEqual(["usual", "differs", "missing", "usual"]);
    expect(f[0].rule?.account.code).toBe("6020");
    expect(f[0].usual_account?.id).toBe("supplies");
    expect(f[1].flags).toContain("Account 6010 Office Supplies. Rule: Supplier or customer name contains “lapaz” → 6020 Repairs and Maintenance — their invoices are for the oven repairs.");
    expect(f[2].flags[0]).toMatch(/^No account title\. Rule: /);
    // A retired rule is not applied: the history decides.
    expect(f[3].rule).toBeNull();
    // Without Full books access no rule is applied.
    expect(reviewBatch(data([row(3, "Lapaz Foods Corporation", "111-222-333", "repairs")], { rules, books: false })).rows[0].rule).toBeNull();
  });
});
