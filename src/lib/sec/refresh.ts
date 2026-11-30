import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows } from "@/lib/supabase/all-rows";
import { manilaToday } from "@/lib/filings/run";
import { secFilingStepsFor, stepsPayload } from "@/lib/registration/steps";
import type { TaxpayerType } from "@/lib/clients/obligations";
import { buildSecDeadlineRows, isSecRegistrant, nationalHolidays, shouldAutoOpen, yearsFor, type AfsSchedule, type SecClient, type SecProfileRow } from "./deadlines";

/**
 * Stores the SEC GIS and AFS due dates (public.sec_deadline_dates) for this year and next,
 * computed by src/lib/sec/deadlines.ts: for every current SEC registrant, or one client
 * after its profile or meeting changed. Needs the service-role client.
 */
export async function refreshSecDeadlines(admin: SupabaseClient, opts: { clientId?: string; today?: string } = {}) {
  const today = opts.today ?? manilaToday();
  const years = yearsFor(today);
  const one = opts.clientId;
  const [clients, profiles, meetings, schedules, holidays] = await Promise.all([
    every<SecClient>("clients", (from, to) => {
      const q = admin.from("clients").select("id, taxpayer_type, status");
      return (one ? q.eq("id", one) : q).order("id").range(from, to);
    }),
    every<SecProfileRow>("SEC profiles", (from, to) => {
      const q = admin.from("client_sec_profiles").select("client_id, sec_registration_no, meeting_kind, meeting_month, meeting_day, meeting_nth, meeting_weekday, bylaws_reference");
      return (one ? q.eq("client_id", one) : q).order("client_id").range(from, to);
    }),
    every<{ client_id: string; year: number; held: boolean; actual_meeting_on: string | null }>("annual meetings", (from, to) => {
      const q = admin.from("client_annual_meetings").select("client_id, year, held, actual_meeting_on").in("year", years);
      return (one ? q.eq("client_id", one) : q).order("client_id").order("year").range(from, to);
    }),
    loadAfsSchedules(admin, years),
    every<{ date: string; kind: string }>("holidays", (from, to) => admin.from("holidays").select("date, kind").order("id").range(from, to)),
  ]);
  const rows = buildSecDeadlineRows({ clients, profiles, meetings, schedules, holidays: nationalHolidays(holidays), years });
  const { data, error } = await admin.rpc("put_sec_deadlines", { p_years: years, p_client: opts.clientId ?? null, p_rows: rows });
  if (error) throw new Error(`Saving SEC deadlines: ${error.message}`);
  return { years, stored: (data as number | null) ?? rows.length };
}

async function every<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await allRows(page);
  if (error) throw new Error(`Reading ${what}: ${error.message}`);
  return data as T[];
}

export async function loadAfsSchedules(db: SupabaseClient, years: number[]): Promise<AfsSchedule[]> {
  const { data, error } = await db.from("sec_afs_schedules").select("year, due_dates, source, approved_at").in("year", years);
  if (error) throw new Error(`Reading the SEC filing schedules: ${error.message}`);
  return ((data ?? []) as { year: number; due_dates: string[]; source: string; approved_at: string | null }[]).map((s) => ({
    year: s.year,
    dueDates: s.due_dates.map((d) => String(d).slice(0, 10)),
    approved: s.approved_at != null,
    source: s.source,
  }));
}

/**
 * Opens the year's SEC annual filings case (GIS and AFS ticked, target = the GIS due date)
 * for each current SEC registrant 45 days before its GIS due date, when none exists
 * (public.open_sec_filing_case_auto; idempotent). Needs the service-role client.
 */
export async function autoOpenSecFilingCases(admin: SupabaseClient, today = manilaToday()) {
  const { data, error } = await admin
    .from("sec_deadlines")
    .select("client_id, year, due_on, case_id, client_status")
    .eq("kind", "gis")
    .is("case_id", null)
    .in("client_status", ["active", "onboarding"]);
  if (error) throw new Error(`Reading SEC deadlines: ${error.message}`);
  const due = ((data ?? []) as { client_id: string; year: number; due_on: string }[]).filter((d) => shouldAutoOpen(d.due_on, today));
  if (due.length === 0) return { opened: 0, skipped: [] as string[] };
  const { data: types, error: typeError } = await admin.from("clients").select("id, taxpayer_type").in("id", [...new Set(due.map((d) => d.client_id))]);
  if (typeError) throw new Error(`Reading clients: ${typeError.message}`);
  const typeOf = new Map(((types ?? []) as { id: string; taxpayer_type: TaxpayerType }[]).map((c) => [c.id, c.taxpayer_type]));
  let opened = 0;
  const skipped: string[] = [];
  for (const d of due) {
    const t = typeOf.get(d.client_id);
    if (!t || !isSecRegistrant(t)) continue;
    const { data: r, error: e } = await admin.rpc("open_sec_filing_case_auto", {
      p_client: d.client_id,
      p_year: d.year,
      p_target: d.due_on,
      p_steps: stepsPayload(secFilingStepsFor(t, { gis: true, afs: true })),
    });
    if (e) skipped.push(`${d.client_id} ${d.year}: ${e.message}`);
    else if ((r as { result: string }).result === "opened") opened += 1;
    else if ((r as { result: string }).result === "other_open") skipped.push(`${d.client_id} ${d.year}: another SEC filings case is still open`);
  }
  return { opened, skipped };
}

/** The nightly step: refresh every client's dates, then open the cases due. */
export async function runSecDeadlines(admin: SupabaseClient, today = manilaToday()) {
  const refreshed = await refreshSecDeadlines(admin, { today });
  const cases = await autoOpenSecFilingCases(admin, today);
  return { ...refreshed, ...cases };
}
