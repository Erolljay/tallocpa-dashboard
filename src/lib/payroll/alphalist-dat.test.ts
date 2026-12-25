/**
 * The 1604-C alphalist DAT against the rules of the BIR's own Alphalist Data Entry and
 * Validation Module, restated here field by field. Everything in the test is made up. The same
 * checks were run outside the repository on files the module had accepted, and passed.
 */
import { describe, expect, it } from "vitest";
import { alphalistDat, alphalistRegion, buildAlphalist } from "./alphalist";
import { emptyAmounts, type Employee, type PayAmounts, type PayrollEntry } from "./types";
import { buildYear } from "./year";

const P = (pesos: number) => Math.round(pesos * 100);

const employee = (over: Partial<Employee>): Employee => ({
  id: "e1", employeeNo: "001", lastName: "Dela Cruz", firstName: "Juan", middleName: "Santos",
  tin: "111-222-333", tinBranch: "00000", birthDate: null, address: null, zipCode: null, region: "Region VI",
  nationality: "FILIPINO", employmentStatus: "R", isMwe: false, mweDailyRate: null, mweMonthlyRate: null,
  hireDate: null, separationDate: null, separationReason: null, substitutedFiling: true, active: true, needsDetails: false,
  ...over,
});

const months = (id: string, from: number, to: number, over: Partial<Record<keyof PayAmounts, number>>): PayrollEntry[] =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const a = emptyAmounts();
    for (const [k, v] of Object.entries(over)) a[k as keyof PayAmounts] = P(v!);
    return { employeeId: id, payMonth: `2026-${String(from + i).padStart(2, "0")}-01`, note: null, ...a };
  });

/** Fields as the module reads them: detail01, detail02… */
const read = (line: string) => ["", ...line.split(",").map((v) => v.replace(/^"|"$/g, ""))];

/** What the module would report on one line; [] when it accepts it. */
function problems(line: string): string[] {
  const d = read(line);
  const out: string[] = [];
  const n = (i: number) => Math.trunc(Number(d[i]));
  const add = (...is: number[]) => Math.trunc(is.reduce((a, i) => a + Number(d[i]), 0));
  const check = (ok: boolean, what: string) => void (ok || out.push(what));
  if (d[1] !== "D1" && d[1] !== "D2") return out;
  const two = d[1] === "D2";
  check(d.length - 1 === (two ? 58 : 49), "number of fields");
  check(/^\d{9}$/.test(d[7]) && /^\d{4}$/.test(d[8]), "TIN and branch");
  for (const i of [9, 10, 11]) check(!/[^\x20-\x7e]|["&',|]/.test(d[i]), `name ${i}`);
  check(["I", "II", "III", "IV-A", "IV-B", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "NCR", "ARMM", "CAR"].includes(d[12]), "region");
  const [from, to] = two ? [27, 28] : [24, 25];
  check(/^\d\d\/\d\d\/\d{4}$/.test(d[from]) && /^\d\d\/\d\d\/\d{4}$/.test(d[to]) && d[from] <= d[to], "employment dates");
  for (let i = 13; i <= (two ? 53 : 44); i++) if (i !== from && i !== to) check(/^\d+\.\d\d$/.test(d[i]), `amount ${i}`);
  if (two) {
    check(Number(d[19]) <= 90000 && Number(d[38]) <= 90000, "13th month over the ceiling");
    check(Number(d[30]) > 0, "daily wage");
    // The module does not check these sums; the form does.
    check(n(29) === add(42, 45), "present gross");
    check(n(42) === add(34, 35, 36, 37, 38, 39, 40, 41), "present non-taxable");
    check(n(45) === add(43, 44), "present taxable");
    check(n(46) === add(26, 45), "taxable, both employers");
    return out;
  }
  check(Number(d[15]) <= 90000, "previous 13th month");
  check(n(13) === add(19, 23), "previous gross");
  check(n(19) === add(14, 15, 16, 17, 18), "previous non-taxable");
  check(n(23) === add(20, 21, 22), "previous taxable");
  check(n(26) === add(32, 36), "present gross");
  check(n(32) === add(27, 28, 29, 30, 31), "present non-taxable");
  check(n(36) === add(33, 34, 35), "present taxable");
  check(n(37) === add(23, 36) && n(37) === n(38), "taxable, both employers");
  check(n(44) === n(39), "tax due");
  const before = Number(d[40]) + Number(d[41]) + Number(d[49]);
  check(n(42) === 0 || n(42) === Math.trunc(Number(d[39]) - before + 1e-9), "withheld in December");
  check(Math.trunc(before - Number(d[39])) < 0 || n(43) === Math.trunc(before - Number(d[39]) + 1e-9), "refunded");
  check(n(44) === Math.trunc(before - Number(d[43]) + 1e-9) || n(44) === Math.trunc(before + Number(d[42]) + 1e-9), "as adjusted");
  check(!!d[45] && !!d[46] && !!d[47] && /^[YN]$/.test(d[48]), "nationality, status, reason, substituted filing");
  return out;
}

const agent = { tin: "123-456-789-00000", name: "Sample Trading, Inc." };
const monthly = { basic: 40000, sssEmployee: 1750, philhealthEmployee: 1000, pagibigEmployee: 200 };

/** Withheld 1,500 a month to November, then the rest in December; a refund; a leaver with a previous employer; two minimum wage earners. */
const staff = [
  employee({ id: "a" }),
  employee({ id: "b", lastName: "Peña", firstName: "Ma. Luisa", middleName: "O'Hara", tin: "222-333-444", region: "NCR", hireDate: "2019-06-01" }),
  employee({ id: "c", lastName: "Abad", firstName: "Ben", middleName: null, tin: "333-444-555", tinBranch: "00002", hireDate: "2026-04-16", separationDate: "2026-09-30", separationReason: "T", substitutedFiling: false }),
  employee({ id: "m", lastName: "Bautista", firstName: "Maria", tin: "444-555-666", isMwe: true, mweDailyRate: P(500), mweMonthlyRate: P(13041.67) }),
  employee({ id: "n", lastName: "Reyes", firstName: "Leo", tin: "555-666-777", isMwe: true, mweDailyRate: P(500), region: "6" }),
];
const entries = [
  ...months("a", 1, 11, { ...monthly, taxWithheld: 1500 }),
  ...months("a", 12, 12, { ...monthly, thirteenthMonth: 40000, deMinimis: 2000, taxWithheld: 20000 }),
  ...months("b", 1, 11, { ...monthly, taxWithheld: 9000 }),
  ...months("b", 12, 12, { ...monthly, thirteenthMonth: 100000, overtime: 5000, adjustment: -1000 }),
  ...months("c", 4, 9, { ...monthly, taxWithheld: 3000 }),
  ...months("m", 1, 12, { basic: 13000, holidayPay: 500, overtime: 750.25, nightDifferential: 100, hazardPay: 50, sssEmployee: 650, philhealthEmployee: 325, pagibigEmployee: 200 }),
  ...months("n", 1, 12, { basic: 13000, sssEmployee: 650 }),
];
const list = buildAlphalist(
  buildYear({ year: 2026, throughMonth: 12, employees: staff, entries, priorEmployers: [{ employeeId: "c", year: 2026, name: "Old Co.", tin: "666-777-888", address: null, zipCode: null, nonTaxable: P(30000), taxable: P(120000), withheld: P(2000) }] }),
  2026,
);
const lines = alphalistDat(list, agent, 2026).body.trimEnd().split("\r\n");
const line = (kind: string, seq: number) => read(lines.find((l) => l.startsWith(`${kind},1604C,123456789,0000,12/31/2026,${seq},`))!);

describe("1604-C alphalist DAT", () => {
  it("lists Schedule 1 then Schedule 2, each numbered from 1 and closed by its control line", () => {
    expect(lines[0]).toBe("H1604C,123456789,0000,12/31/2026");
    expect(lines.slice(1).map((l) => [l.split(",")[0], l.split(",").length])).toEqual([["D1", 49], ["D1", 49], ["D1", 49], ["C1", 36], ["D2", 58], ["D2", 58], ["C2", 44]]);
    expect(lines.filter((l) => l.startsWith("D")).map((l) => l.split(",")[5])).toEqual(["1", "2", "3", "1", "2"]);
  });

  it("passes the module's checks on every line", () => {
    for (const l of lines) expect(problems(l)).toEqual([]);
  });

  it("puts each tax figure in its own column, the last month's apart", () => {
    // Field 39 tax due, 40 previous employer, 41 before the last pay, 42 in December, 43 refunded, 44 as adjusted.
    const juan = line("D1", 2);
    expect(juan[9]).toBe("DELA CRUZ");
    expect(juan.slice(37, 39)).toEqual(["444600.00", "444600.00"]);
    expect(juan.slice(39, 45)).toEqual(["31420.00", "0.00", "16500.00", "14920.00", "0.00", "31420.00"]);
    // Pena was over-withheld by November: the difference is refunded.
    const pena = line("D1", 3);
    expect(pena.slice(9, 12)).toEqual(["PENA", "MA. LUISA", "OHARA"]);
    expect(Number(pena[41])).toBe(99000);
    expect(Number(pena[41]) - Number(pena[43])).toBe(Number(pena[39]));
    // Someone who left: the previous employer's figures, and the last salary is September's.
    const abad = line("D1", 1);
    expect(abad.slice(13, 24)).toEqual(["150000.00", "0.00", "0.00", "0.00", "0.00", "30000.00", "30000.00", "0.00", "0.00", "120000.00", "120000.00"]);
    expect([abad[8], abad[24], abad[25], abad[47]]).toEqual(["0002", "04/16/2026", "09/30/2026", "T"]);
    expect(abad.slice(40, 42)).toEqual(["2000.00", "15000.00"]);
  });

  it("splits taxable pay into salary net of contributions, 13th month over the ceiling and the rest", () => {
    // Present employer, fields 26 to 36.
    expect(line("D1", 3).slice(26, 37)).toEqual(["585000.00", "0.00", "90000.00", "0.00", "35400.00", "0.00", "125400.00", "444600.00", "10000.00", "5000.00", "459600.00"]);
    // Hired in an earlier year: employed from January 1.
    expect(line("D1", 3)[24]).toBe("01/01/2026");
  });

  it("lists minimum wage earners in Schedule 2 with their premium pay and wage rates", () => {
    // 29 gross, 30 to 33 wage per day, month and year and days a year, 34 to 42 non-taxable pay.
    const maria = line("D2", 1);
    expect(maria.slice(29, 34)).toEqual(["172803.00", "500.00", "13041.67", "156500.04", "313.00"]);
    expect(maria.slice(34, 43)).toEqual(["6000.00", "9003.00", "1200.00", "600.00", "0.00", "0.00", "14100.00", "141900.00", "172803.00"]);
    expect(maria.slice(43, 54)).toEqual(Array(11).fill("0.00"));
    expect(line("D2", 2).slice(30, 34)).toEqual(["500.00", "0.00", "0.00", "0.00"]);
  });

  it("totals each amount in the control lines", () => {
    for (const [kind, last] of [["1", 44], ["2", 53]] as const) {
      const dates = kind === "1" ? [24, 25] : [27, 28];
      const amountsAt = Array.from({ length: last - 12 }, (_, i) => i + 13).filter((i) => !dates.includes(i) && !(kind === "2" && i === 33));
      const rows = lines.filter((l) => l.startsWith(`D${kind},`)).map(read);
      const control = read(lines.find((l) => l.startsWith(`C${kind},`))!);
      expect(control.slice(6, 6 + amountsAt.length)).toEqual(amountsAt.map((i) => (rows.reduce((a, r) => a + P(Number(r[i])), 0) / 100).toFixed(2)));
    }
  });

  it("writes regions as the module's list has them", () => {
    expect(["Region VI", "REGION VI", "VI", "6", "Region IV-A", "MIMAROPA", "Caraga", "BARMM", "NCR"].map(alphalistRegion)).toEqual(["VI", "VI", "VI", "VI", "IV-A", "IV-B", "XIII", "ARMM", "NCR"]);
    expect(["NIR", "Region IV", "", null, "14"].map(alphalistRegion)).toEqual([null, null, null, null, null]);
  });
});
