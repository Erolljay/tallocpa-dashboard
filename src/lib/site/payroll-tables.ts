/**
 * The two payroll tables on tallocpa.com/resources: the SSS contribution schedule for
 * employers and employees, and the BIR withholding tax table on compensation.
 *
 * OWNER REVIEW: checked Dec 22, 2026. Neither changes on its own: the SSS schedule took
 * effect January 1, 2025 (the last step-up under RA 11199) and the BIR table January 1,
 * 2023 (the last TRAIN step-down). Update this file if SSS or the BIR issues a new one.
 */

export const TABLES_CHECKED_ON = "2026-12-22";

/* ---------- SSS ---------- */

export const SSS = {
  effective: "January 1, 2025",
  circular: "SSS Circular No. 2024-006",
  law: "RA 11199 (Social Security Act of 2018)",
  rate: { total: 0.15, employer: 0.1, employee: 0.05 },
  minMsc: 5000,
  maxMsc: 35000,
  step: 500,
  /** The part of the MSC above this goes to the Mandatory Provident Fund (MySSS Pension Booster). */
  regularCap: 20000,
  /** Employees' Compensation, paid by the employer only. */
  ec: { below15k: 10, from15k: 30 },
} as const;

export interface SssRow {
  /** Lowest monthly compensation in the bracket; 0 for the first. */
  from: number;
  /** Highest monthly compensation in the bracket; null for "and over". */
  to: number | null;
  msc: number;
  regular: number;
  mpf: number;
  employer: number;
  employee: number;
  ec: number;
  /** Employer share plus EC. */
  employerTotal: number;
  total: number;
}

export const SSS_ROWS: SssRow[] = Array.from({ length: (SSS.maxMsc - SSS.minMsc) / SSS.step + 1 }, (_, i) => {
  const msc = SSS.minMsc + i * SSS.step;
  const employer = Math.round(msc * SSS.rate.employer * 100) / 100;
  const employee = Math.round(msc * SSS.rate.employee * 100) / 100;
  const ec = msc < 15000 ? SSS.ec.below15k : SSS.ec.from15k;
  return {
    from: i === 0 ? 0 : msc - SSS.step / 2,
    to: msc === SSS.maxMsc ? null : msc + SSS.step / 2 - 0.01,
    msc,
    regular: Math.min(msc, SSS.regularCap),
    mpf: Math.max(0, msc - SSS.regularCap),
    employer,
    employee,
    ec,
    employerTotal: employer + ec,
    total: employer + employee + ec,
  };
});

/** The row for a monthly compensation. */
export function sssRowFor(compensation: number): SssRow {
  return SSS_ROWS.find((r) => r.to === null || compensation <= r.to) as SssRow;
}

/* ---------- BIR withholding tax on compensation ---------- */

export const WITHHOLDING = {
  effective: "January 1, 2023 onwards",
  basis: "NIRC Sec. 24(A)(2), as amended by RA 10963 (TRAIN); RR 2-98 Sec. 2.79, as amended by RR 11-2018 (Annex E)",
} as const;

export type PayPeriod = "daily" | "weekly" | "semiMonthly" | "monthly";

export const PAY_PERIODS: Record<PayPeriod, string> = {
  daily: "Daily",
  weekly: "Weekly",
  semiMonthly: "Semi-monthly",
  monthly: "Monthly",
};

export interface Bracket {
  /** Compensation over this amount is taxed at `rate`; the first bracket has rate 0. */
  over: number;
  /** Highest compensation in the bracket, as the BIR prints it; null for "and above". */
  to: number | null;
  fixed: number;
  rate: number;
}

/** The BIR's table as printed (RR 11-2018 Annex E, 2023 onwards). */
export const WITHHOLDING_TABLE: Record<PayPeriod, Bracket[]> = {
  daily: [
    { over: 0, to: 685, fixed: 0, rate: 0 },
    { over: 685, to: 1095, fixed: 0, rate: 0.15 },
    { over: 1096, to: 2191, fixed: 61.65, rate: 0.2 },
    { over: 2192, to: 5478, fixed: 280.85, rate: 0.25 },
    { over: 5479, to: 21917, fixed: 1102.6, rate: 0.3 },
    { over: 21918, to: null, fixed: 6034.3, rate: 0.35 },
  ],
  weekly: [
    { over: 0, to: 4808, fixed: 0, rate: 0 },
    { over: 4808, to: 7691, fixed: 0, rate: 0.15 },
    { over: 7692, to: 15384, fixed: 432.6, rate: 0.2 },
    { over: 15385, to: 38461, fixed: 1971.2, rate: 0.25 },
    { over: 38462, to: 153845, fixed: 7740.45, rate: 0.3 },
    { over: 153846, to: null, fixed: 42355.65, rate: 0.35 },
  ],
  semiMonthly: [
    { over: 0, to: 10417, fixed: 0, rate: 0 },
    { over: 10417, to: 16666, fixed: 0, rate: 0.15 },
    { over: 16667, to: 33332, fixed: 937.5, rate: 0.2 },
    { over: 33333, to: 83332, fixed: 4270.7, rate: 0.25 },
    { over: 83333, to: 333332, fixed: 16770.7, rate: 0.3 },
    { over: 333333, to: null, fixed: 91770.7, rate: 0.35 },
  ],
  monthly: [
    { over: 0, to: 20833, fixed: 0, rate: 0 },
    { over: 20833, to: 33332, fixed: 0, rate: 0.15 },
    { over: 33333, to: 66666, fixed: 1875, rate: 0.2 },
    { over: 66667, to: 166666, fixed: 8541.8, rate: 0.25 },
    { over: 166667, to: 666666, fixed: 33541.8, rate: 0.3 },
    { over: 666667, to: null, fixed: 183541.8, rate: 0.35 },
  ],
};

/** Tax to withhold on taxable compensation (after SSS, PhilHealth, Pag-IBIG and other exclusions) for one pay period. */
export function withholdingFor(period: PayPeriod, taxable: number): number {
  const rows = WITHHOLDING_TABLE[period];
  let row = rows[0];
  for (const r of rows) if (taxable > r.over) row = r;
  if (row.rate === 0) return 0;
  return Math.round((row.fixed + row.rate * (taxable - row.over)) * 100) / 100;
}

export const peso = (n: number) => n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
