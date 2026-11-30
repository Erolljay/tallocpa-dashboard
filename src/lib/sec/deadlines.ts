/**
 * SEC General Information Sheet (GIS) and Annual Financial Statements (AFS) as
 * per-corporation deadlines (Owner decision Q100, 30 Nov 2026). Pure: every date is
 * worked out here, by code, and stored in public.sec_deadline_dates for the deadline
 * lists (migration 20270120000001_sec_gis_afs_deadlines.sql).
 *
 *   GIS  due 30 days after that year's annual meeting: the actual date staff recorded,
 *        else the by-laws date (a fixed month and day, or a rule such as "second Tuesday
 *        of May"). A meeting marked not held still makes the GIS due 30 days after the
 *        by-laws date, flagged "Meeting not held — confirm with client". No by-laws date
 *        (and no actual date): no computed date, and a prompt to set it in the profile.
 *   AFS  due on the date the Owner's approved SEC filing schedule for the year gives for
 *        the last digit of the client's SEC registration number. No approved schedule for
 *        the year: no computed date.
 *
 * A last day on a Saturday, Sunday or holiday moves to the next working day
 * (nextWorkingDay, as the BIR filing deadlines), and the basis says so. The rule cards
 * sec-gis-30-days and sec-afs-filing-schedule hold the sources for the Owner to approve;
 * computing the dates does not wait on them (Q100).
 */
import { addDays, isWeekend, lastDayOfMonth, parseIso, ymd, type IsoDate } from "@/lib/deadlines/dates";
import { nextWorkingDay } from "@/lib/deadlines/engine";
import type { TaxpayerType } from "@/lib/clients/obligations";

/** Days after the annual meeting the GIS is due. */
export const GIS_DAYS = 30;
/** The year's SEC annual filings case opens this many days before the GIS due date. */
export const AUTO_OPEN_DAYS = 45;
export const NOT_HELD_FLAG = "Meeting not held — confirm with client";

export type SecDeadlineKind = "gis" | "afs";
export const SEC_DEADLINE_LABEL: Record<SecDeadlineKind, string> = { gis: "SEC – GIS", afs: "SEC – AFS" };
/** The step of the SEC annual filings case that files each. */
export const SEC_STEP_OF: Record<SecDeadlineKind, "sec_gis" | "sec_afs"> = { gis: "sec_gis", afs: "sec_afs" };

/** Partnerships and corporations (incl. OPCs and non-stock) register with the SEC; sole proprietors with DTI. */
export const isSecRegistrant = (t: TaxpayerType | string) => t !== "individual";

// ── The by-laws annual meeting ───────────────────────────────────

/** 1 = Monday … 7 = Sunday (ISO). */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** 1st to 4th, or -1 for the last. */
export type Nth = 1 | 2 | 3 | 4 | -1;

export type MeetingRule =
  | { kind: "fixed"; month: number; day: number }
  | { kind: "rule"; month: number; nth: Nth; weekday: Weekday };

export const WEEKDAYS: Record<Weekday, string> = { 1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday", 7: "Sunday" };
export const NTHS: Record<string, string> = { "1": "First", "2": "Second", "3": "Third", "4": "Fourth", "-1": "Last" };
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The profile row (public.client_sec_profiles) as stored. */
export interface SecProfileRow {
  client_id: string;
  sec_registration_no: string | null;
  meeting_kind: "fixed" | "rule" | null;
  meeting_month: number | null;
  meeting_day: number | null;
  meeting_nth: number | null;
  meeting_weekday: number | null;
  bylaws_reference: string | null;
}

/** The by-laws meeting of a stored profile, or null when not set. */
export function meetingRuleOf(p: Pick<SecProfileRow, "meeting_kind" | "meeting_month" | "meeting_day" | "meeting_nth" | "meeting_weekday"> | null | undefined): MeetingRule | null {
  if (!p || !p.meeting_kind || !p.meeting_month) return null;
  if (p.meeting_kind === "fixed") return p.meeting_day ? { kind: "fixed", month: p.meeting_month, day: p.meeting_day } : null;
  if (!p.meeting_nth || !p.meeting_weekday) return null;
  return { kind: "rule", month: p.meeting_month, nth: p.meeting_nth as Nth, weekday: p.meeting_weekday as Weekday };
}

/** Why a by-laws meeting is not valid, or null. The database checks the same. */
export function meetingRuleError(r: MeetingRule): string | null {
  if (!Number.isInteger(r.month) || r.month < 1 || r.month > 12) return "Choose the month of the annual meeting.";
  if (r.kind === "fixed") {
    // 29 February is allowed (it falls on the 28th in other years).
    const max = r.month === 2 ? 29 : lastDayOfMonth(2025, r.month);
    if (!Number.isInteger(r.day) || r.day < 1 || r.day > max) return `The day must be between 1 and ${max} for ${MONTHS[r.month - 1]}.`;
    return null;
  }
  if (![1, 2, 3, 4, -1].includes(r.nth)) return "Choose first, second, third, fourth or last.";
  if (!Number.isInteger(r.weekday) || r.weekday < 1 || r.weekday > 7) return "Choose the day of the week.";
  return null;
}

/** "15 May", "Second Tuesday of May", "Last Friday of April". */
export function describeMeetingRule(r: MeetingRule): string {
  const month = MONTHS[r.month - 1];
  if (r.kind === "fixed") return `${r.day} ${month}${r.month === 2 && r.day === 29 ? " (28 February in other years)" : ""}`;
  return `${NTHS[String(r.nth)]} ${WEEKDAYS[r.weekday]} of ${month}`;
}

/** The by-laws meeting date in a year. A fixed 29 February falls on the 28th in other years. */
export function meetingDateFor(r: MeetingRule, year: number): IsoDate {
  if (r.kind === "fixed") return ymd(year, r.month, Math.min(r.day, lastDayOfMonth(year, r.month)));
  const isoDow = (d: IsoDate) => ((parseIso(d).getUTCDay() + 6) % 7) + 1;
  if (r.nth === -1) {
    const last = ymd(year, r.month, lastDayOfMonth(year, r.month));
    return addDays(last, -((isoDow(last) - r.weekday + 7) % 7));
  }
  const first = ymd(year, r.month, 1);
  return addDays(first, (r.weekday - isoDow(first) + 7) % 7 + (r.nth - 1) * 7);
}

// ── Rolling past non-working days ─────────────────────────────────

/** Moves a last day off a Saturday, Sunday or holiday, with the note that says so. */
export function rollToWorkingDay(date: IsoDate, holidays: ReadonlySet<IsoDate>): { date: IsoDate; note: string | null } {
  if (!isWeekend(date) && !holidays.has(date)) return { date, note: null };
  const moved = nextWorkingDay(date, holidays);
  const why = holidays.has(date) ? "a holiday" : "a Saturday or Sunday";
  return { date: moved, note: `The last day, ${date}, falls on ${why}; moved to the next working day, ${moved}.` };
}

// ── The GIS ───────────────────────────────────────────────────────

/** The year's actual meeting, as staff recorded it (public.client_annual_meetings). */
export interface MeetingRecord {
  held: boolean;
  actualOn: IsoDate | null;
}

export type SecDue =
  | { dueOn: IsoDate; lastDay: IsoDate; meetingOn: IsoDate | null; basis: string; flag: string | null; missing: null }
  | { dueOn: null; lastDay: null; meetingOn: IsoDate | null; basis: string; flag: string | null; missing: string };

export const SET_MEETING_PROMPT = "Set the annual meeting (by-laws date or rule) in the client's profile to compute the GIS due date.";

export function computeGis(rule: MeetingRule | null, meeting: MeetingRecord | null, year: number, holidays: ReadonlySet<IsoDate>): SecDue {
  let meetingOn: IsoDate;
  let from: string;
  let flag: string | null = null;
  if (meeting?.held && meeting.actualOn) {
    meetingOn = meeting.actualOn;
    from = `Annual meeting held ${meetingOn} (actual date recorded)`;
  } else if (rule) {
    meetingOn = meetingDateFor(rule, year);
    from = `Annual meeting ${meetingOn} by the by-laws (${describeMeetingRule(rule)})`;
    if (meeting && !meeting.held) {
      flag = NOT_HELD_FLAG;
      from = `Meeting marked not held; the GIS is still due 30 days after the by-laws date, ${meetingOn} (${describeMeetingRule(rule)})`;
    }
  } else {
    return { dueOn: null, lastDay: null, meetingOn: null, basis: "", flag: meeting && !meeting.held ? NOT_HELD_FLAG : null, missing: SET_MEETING_PROMPT };
  }
  const lastDay = addDays(meetingOn, GIS_DAYS);
  const rolled = rollToWorkingDay(lastDay, holidays);
  return {
    dueOn: rolled.date,
    lastDay,
    meetingOn,
    basis: `${from} + ${GIS_DAYS} days = ${lastDay} (Owner decision Q100: GIS due 30 days after the annual meeting).${rolled.note ? ` ${rolled.note}` : ""}`,
    flag,
    missing: null,
  };
}

// ── The AFS ───────────────────────────────────────────────────────

/** The Owner's SEC AFS filing schedule for a year (public.sec_afs_schedules). */
export interface AfsSchedule {
  year: number;
  /** Index = last digit of the SEC registration number, 0–9. */
  dueDates: IsoDate[];
  approved: boolean;
  source: string;
}

/** The last digit of an SEC registration number (e.g. "CS201912345" → 5), or null. */
export function lastDigit(secNo: string | null | undefined): number | null {
  const m = /(\d)\D*$/.exec(secNo ?? "");
  return m ? Number(m[1]) : null;
}

export function computeAfs(secNo: string | null, schedule: AfsSchedule | null, year: number, holidays: ReadonlySet<IsoDate>): SecDue {
  const none = (missing: string): SecDue => ({ dueOn: null, lastDay: null, meetingOn: null, basis: "", flag: null, missing });
  const digit = lastDigit(secNo);
  if (!secNo?.trim()) return none("Enter the SEC registration number in the client's profile to find its AFS date.");
  if (digit == null) return none("The SEC registration number has no digit to read the AFS schedule by.");
  if (!schedule) return none(`No SEC AFS filing schedule for ${year} is entered yet: no computed date.`);
  if (!schedule.approved) return none(`The SEC AFS filing schedule for ${year} is not approved by the Owner: no computed date.`);
  const lastDay = schedule.dueDates[digit];
  if (!lastDay) return none(`The SEC AFS filing schedule for ${year} has no date for last digit ${digit}.`);
  const rolled = rollToWorkingDay(lastDay, holidays);
  return {
    dueOn: rolled.date,
    lastDay,
    meetingOn: null,
    basis: `SEC registration no. ${secNo.trim()} ends in ${digit}: ${lastDay} by the SEC AFS filing schedule for ${year} approved by the Owner (${schedule.source}).${rolled.note ? ` ${rolled.note}` : ""}`,
    flag: null,
    missing: null,
  };
}

// ── The rows the nightly job stores ──────────────────────────────

export interface SecDeadlineRow {
  client_id: string;
  year: number;
  kind: SecDeadlineKind;
  due_on: IsoDate | null;
  last_day: IsoDate | null;
  meeting_on: IsoDate | null;
  basis: string;
  flag: string | null;
  missing: string | null;
}

export interface SecClient {
  id: string;
  taxpayer_type: string;
  status: string;
}

/** The years computed on a day: this year and next (earlier years keep what was stored). */
export const yearsFor = (today: IsoDate) => [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1];

/** National non-working days (eFAST filing is not tied to an RDO, so local holidays do not count). */
export const nationalHolidays = (rows: { date: string; kind: string }[]) => new Set(rows.filter((h) => h.kind !== "local").map((h) => String(h.date).slice(0, 10)));

/** GIS and AFS rows for every current SEC-registered client, for the given years. */
export function buildSecDeadlineRows(input: {
  clients: SecClient[];
  profiles: SecProfileRow[];
  meetings: { client_id: string; year: number; held: boolean; actual_meeting_on: string | null }[];
  schedules: AfsSchedule[];
  holidays: ReadonlySet<IsoDate>;
  years: number[];
}): SecDeadlineRow[] {
  const profileOf = new Map(input.profiles.map((p) => [p.client_id, p]));
  const meetingOf = new Map(input.meetings.map((m) => [`${m.client_id}|${m.year}`, { held: m.held, actualOn: m.actual_meeting_on ? String(m.actual_meeting_on).slice(0, 10) : null }]));
  const scheduleOf = new Map(input.schedules.map((s) => [s.year, s]));
  const rows: SecDeadlineRow[] = [];
  for (const c of input.clients) {
    if (!isSecRegistrant(c.taxpayer_type) || !["active", "onboarding"].includes(c.status)) continue;
    const p = profileOf.get(c.id) ?? null;
    for (const year of input.years) {
      const gis = computeGis(meetingRuleOf(p), meetingOf.get(`${c.id}|${year}`) ?? null, year, input.holidays);
      const afs = computeAfs(p?.sec_registration_no ?? null, scheduleOf.get(year) ?? null, year, input.holidays);
      for (const [kind, d] of [["gis", gis], ["afs", afs]] as const) {
        rows.push({ client_id: c.id, year, kind, due_on: d.dueOn, last_day: d.lastDay, meeting_on: d.meetingOn, basis: d.basis, flag: d.flag, missing: d.missing });
      }
    }
  }
  return rows;
}

/** Whether the year's SEC annual filings case should be open by today: 45 days before the GIS due date. */
export const opensOn = (gisDue: IsoDate) => addDays(gisDue, -AUTO_OPEN_DAYS);
export const shouldAutoOpen = (gisDue: IsoDate, today: IsoDate) => today >= opensOn(gisDue);
