/**
 * The findings on a staged batch file, from public.batch_review_data: the same for the
 * staff review page and the Batch Reviewer (an AI employee), so both look at one set
 * of facts. Figures and matches come from code; the AI only judges and suggests.
 *
 *   Totals   the file by month, against the register's six months before it.
 *   Parties  each row's TIN and name against the firm's customer and supplier directory:
 *            same name, a similar name (punctuation, Corp. / Corporation), a different
 *            name, a TIN not in the directory, the same name under another TIN of this
 *            client, and a TIN or name that varies within the file.
 *   Accounts the client's active chart-of-accounts mapping rule for the row, if one
 *            matches (src/lib/ledger/coa-rules.ts; applied first), else the account
 *            title the client used before for the party (its preset, else the one used
 *            most), against the file's. Staff still choose and post.
 * Pure.
 */
import type { Centavos } from "@/lib/returns/types";
import { toCentavos } from "@/lib/returns/money";
import { attachAccounts, batchDocType, matchRule, type CoaRule } from "@/lib/ledger/coa-rules";

export interface ReviewData {
  batch: { id: string; client_id: string; kind: "sales" | "purchases"; file_name: string; status: string; source: string; row_count: number; total: number | string; first_date: string | null; last_date: string | null; created_at: string };
  books: boolean;
  rows: { row: number; fields: Record<string, string | null | undefined>; account_id: string | null; pos_min?: string | null }[];
  directory: { tin: string; branch: string; name: string; kind: string; verified: boolean; this_client: boolean }[];
  client_parties: { tin: string; branch: string; name: string }[];
  history: { tin: string; name: string | null; account_id: string; times: number; last_month: string | null }[] | null;
  presets: { tin: string; account_id: string }[] | null;
  chart: { id: string; code: string; name: string; type: string; control: string | null }[] | null;
  prior_months: { month: string; count: number; total: number | string }[];
  /** The client's chart-of-accounts mapping rules (Full books access); only active ones apply. */
  rules?: CoaRule[] | null;
  /** POS clients: machines and the confirmed Z-readings over the file's dates (migration 20270113000004). */
  pos?: {
    uses_pos: boolean | null;
    manual_invoices: boolean | null;
    machines: { min: string; z_frequency: "daily" | "monthly"; branch: string | null; active: boolean }[];
    z: { min: string; kind: "daily" | "monthly"; start: string; end: string; net_sales: number | string; sc_pwd_discount: number | string | null; voids: number | string | null }[];
  };
}

export type ZStatus = "match" | "differs" | "no_z";

export type PartyStatus = "same" | "similar" | "different" | "new" | "no_tin";
export type AccountStatus = "usual" | "differs" | "no_history" | "missing" | "unknown";

export interface AccountRef {
  id: string;
  code: string;
  name: string;
}

export interface RowFinding {
  row: number;
  date: string | null;
  number: string | null;
  party: string;
  tin: string | null;
  total: Centavos;
  party_status: PartyStatus;
  /** The directory's name for the row's TIN. */
  directory_name: string | null;
  /** This client's parties with the same or a similar name under another TIN. */
  other_tins: { tin: string; name: string }[];
  /** The TIN appears in the file with another name, or the name with another TIN. */
  varies_in_file: string[];
  account_status: AccountStatus;
  file_account: AccountRef | null;
  usual_account: (AccountRef & { times: number; preset: boolean }) | null;
  /** The client's mapping rule that matches the row, applied before the history: its account and "Rule: … → … — reason". */
  rule: { id: string; label: string; account: AccountRef } | null;
  /** A POS day's machine; null for a manual invoice. */
  pos_min: string | null;
  /** A daily POS row against its Z-reading (row sales + SC/PWD discount = Z net sales); null otherwise. */
  z_status: ZStatus | null;
  z_net: Centavos | null;
  /** Short reasons for a reviewer, in order of weight. */
  flags: string[];
}

export interface MonthTotal {
  month: string;
  count: number;
  total: Centavos;
  /** Average monthly total of the register's six months before the file; null without history. */
  prior_average: Centavos | null;
  /** This month against the prior average, e.g. 2.4 = 240 %. */
  ratio: number | null;
}

export interface BatchFindings {
  total: Centavos;
  months: MonthTotal[];
  rows: RowFinding[];
  counts: { pos_rows: number; z_differs: number; z_missing: number; rows: number; flagged: number; new_parties: number; name_differs: number; similar_names: number; other_tins: number; varies_in_file: number; account_differs: number; account_missing: number };
  /** File-level notes for the reviewer. */
  notes: string[];
}

const LEGAL = new Set(["corporation", "corp", "inc", "incorporated", "co", "company", "ltd", "limited", "opc", "the", "and"]);

/** A name for comparing: lower case, no punctuation, no legal-form words ("Corp.", "Inc."). */
export function nameKey(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .split(" ")
    .filter((w) => w && !LEGAL.has(w))
    .join(" ");
}

/** Similarity of two names, 0 to 1 (Dice coefficient of letter pairs, after nameKey). */
export function nameSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const x = nameKey(a).replace(/ /g, "");
  const y = nameKey(b).replace(/ /g, "");
  if (!x || !y) return 0;
  if (x === y) return 1;
  const pairs = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const px = pairs(x);
  const py = pairs(y);
  let both = 0;
  for (const [k, n] of px) both += Math.min(n, py.get(k) ?? 0);
  return (2 * both) / (Math.max(1, x.length - 1) + Math.max(1, y.length - 1));
}

/** At or above this, two different spellings are taken as the same party ("similar"). */
export const SIMILAR = 0.8;

const tin9 = (v: string | null | undefined) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length >= 9 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6, 9)}` : null;
};
const cents = (v: number | string | null | undefined) => toCentavos(v == null ? null : String(v)) ?? 0;
const money = (c: Centavos) => `${c < 0 ? "-" : ""}₱${(Math.abs(c) / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monthLabel = (m: string) => new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m.slice(0, 7)}-01T00:00:00Z`));

export function reviewBatch(d: ReviewData): BatchFindings {
  const sales = d.batch.kind === "sales";
  const who = sales ? "customer" : "supplier";
  const chart = new Map((d.chart ?? []).map((a) => [a.id, a]));
  const ref = (id: string | null | undefined): AccountRef | null => {
    if (!id) return null;
    const a = chart.get(id);
    return a ? { id: a.id, code: a.code, name: a.name } : { id, code: "", name: "" };
  };
  const directory = new Map<string, ReviewData["directory"]>();
  for (const p of d.directory) directory.set(p.tin, [...(directory.get(p.tin) ?? []), p]);
  const presets = new Map((d.presets ?? []).map((p) => [p.tin, p.account_id]));
  const rules = attachAccounts(d.rules, d.chart);
  const historyBy = new Map<string, NonNullable<ReviewData["history"]>>();
  for (const h of d.history ?? []) {
    const key = h.tin ? `tin:${tin9(h.tin)}` : `name:${nameKey(h.name)}`;
    historyBy.set(key, [...(historyBy.get(key) ?? []), h]);
  }

  // Within the file: names per TIN and TINs per name.
  const namesByTin = new Map<string, Set<string>>();
  const tinsByName = new Map<string, Set<string>>();
  for (const r of d.rows) {
    const t = tin9(r.fields.party_tin);
    const k = nameKey(r.fields.party_name);
    if (t && k) {
      namesByTin.set(t, (namesByTin.get(t) ?? new Set()).add(k));
      tinsByName.set(k, (tinsByName.get(k) ?? new Set()).add(t));
    }
  }

  // Z-readings: daily by machine and day, monthly by machine and month.
  const freqOf = new Map((d.pos?.machines ?? []).map((m) => [m.min.toUpperCase(), m.z_frequency]));
  const dailyZ = new Map<string, NonNullable<ReviewData["pos"]>["z"][number]>();
  const monthlyZ = new Map<string, NonNullable<ReviewData["pos"]>["z"][number]>();
  for (const z of d.pos?.z ?? []) (z.kind === "monthly" ? monthlyZ : dailyZ).set(`${z.min.toUpperCase()}|${z.kind === "monthly" ? z.start.slice(0, 7) : z.start.slice(0, 10)}`, z);

  const rows: RowFinding[] = d.rows.map((r) => {
    const f = r.fields;
    const party = (f.party_name ?? "").trim();
    const tin = tin9(f.party_tin);
    const flags: string[] = [];

    // The party against the directory.
    let party_status: PartyStatus;
    let directory_name: string | null = null;
    if (!tin) party_status = "no_tin";
    else {
      const known = directory.get(tin) ?? [];
      if (!known.length) party_status = "new";
      else {
        const best = known.map((p) => ({ p, s: nameSimilarity(party, p.name) })).sort((a, b) => b.s - a.s)[0];
        directory_name = best.p.name;
        party_status = best.s === 1 ? "same" : best.s >= SIMILAR ? "similar" : "different";
      }
    }
    const other_tins = d.client_parties
      .filter((p) => p.tin !== tin && nameSimilarity(party, p.name) >= SIMILAR)
      .map((p) => ({ tin: p.tin, name: p.name }))
      .slice(0, 3);
    const varies_in_file: string[] = [];
    if (tin && (namesByTin.get(tin)?.size ?? 0) > 1) varies_in_file.push(`TIN ${tin} has ${namesByTin.get(tin)!.size} different names in this file.`);
    const k = nameKey(party);
    if (k && (tinsByName.get(k)?.size ?? 0) > 1) varies_in_file.push(`${party} has ${tinsByName.get(k)!.size} different TINs in this file.`);

    if (party_status === "different") flags.push(`TIN ${tin} is ${directory_name} in the directory, not ${party}: wrong TIN or wrong name?`);
    if (party_status === "new" && other_tins.length) flags.push(`${party} is in the directory under TIN ${other_tins[0].tin}, not ${tin}: wrong TIN or a second branch?`);
    else if (party_status === "new") flags.push(`New ${who}: TIN ${tin} is not in the directory yet.`);
    if (party_status === "no_tin") flags.push(sales ? "No customer TIN." : "No supplier TIN.");
    if (party_status === "no_tin" && other_tins.length) flags.push(`${party} is in the directory with TIN ${other_tins[0].tin}.`);
    flags.push(...varies_in_file);
    if (party_status === "similar") flags.push(`Spelled differently from the directory (${directory_name}).`);

    // The account title against the client's usual one for this party.
    let usual_account: RowFinding["usual_account"] = null;
    let rule: RowFinding["rule"] = null;
    if (d.books) {
      const m = matchRule({ party_name: party, party_tin: f.party_tin, atc: f.atc, doc_type: batchDocType(d.batch.kind) }, rules);
      if (m) {
        const a = ref(m.account.id)!;
        rule = { id: m.rule.id, label: m.label, account: a.code ? a : { ...a, code: m.account.code, name: m.account.name } };
      }
      const preset = tin ? presets.get(tin) : undefined;
      const hist = (tin ? historyBy.get(`tin:${tin}`) : undefined) ?? (k ? historyBy.get(`name:${k}`) : undefined) ?? [];
      const top = [...hist].sort((a, b) => b.times - a.times || String(b.last_month).localeCompare(String(a.last_month)))[0];
      const pick = preset ?? top?.account_id;
      if (pick) {
        const a = ref(pick)!;
        usual_account = { ...a, times: hist.find((h) => h.account_id === pick)?.times ?? 0, preset: Boolean(preset) };
      }
    }
    const file_account = ref(r.account_id);
    // A matching rule comes first; the client's history is the fallback.
    const expected = rule?.account ?? usual_account;
    const account_status: AccountStatus = !d.books
      ? "unknown"
      : !file_account
        ? "missing"
        : !expected
          ? "no_history"
          : expected.id === file_account.id
            ? "usual"
            : "differs";
    if (account_status === "missing")
      flags.push(rule ? `No account title. ${rule.label}.` : usual_account ? `No account title; usually ${usual_account.code} ${usual_account.name}.` : "No account title.");
    if (account_status === "differs")
      flags.push(
        rule
          ? `Account ${file_account!.code} ${file_account!.name}. ${rule.label}.`
          : `Account ${file_account!.code} ${file_account!.name}; usually ${usual_account!.code} ${usual_account!.name}${usual_account!.preset ? " (preset)" : ` (${usual_account!.times}×)`}.`,
      );

    // A POS day against its Z-reading.
    const pos_min = (r.pos_min ?? "").trim().toUpperCase() || null;
    let z_status: ZStatus | null = null;
    let z_net: Centavos | null = null;
    if (pos_min && f.date && freqOf.get(pos_min) !== "monthly") {
      const z = dailyZ.get(`${pos_min}|${f.date}`);
      const value = cents(f.total) + cents(f.discount);
      if (!z) {
        z_status = "no_z";
        flags.push(`No confirmed Z-reading of ${pos_min} for ${f.date}.`);
      } else {
        z_net = cents(z.net_sales);
        z_status = Math.abs(value - z_net) <= TOLERANCE ? "match" : "differs";
        if (z_status === "differs")
          flags.unshift(`Sales ${money(cents(f.total))}${cents(f.discount) ? ` + SC/PWD ${money(cents(f.discount))}` : ""} = ${money(value)}, but the Z-reading's net sales are ${money(z_net)} (difference ${money(value - z_net)}).`);
      }
    }

    return {
      row: r.row,
      pos_min,
      z_status,
      z_net,
      date: f.date ?? null,
      number: f.number ?? null,
      party,
      tin,
      total: cents(f.total),
      party_status,
      directory_name,
      other_tins,
      varies_in_file,
      account_status,
      file_account,
      usual_account,
      rule,
      flags,
    };
  });

  // Totals by month, against the register before the file.
  const byMonth = new Map<string, { count: number; total: Centavos }>();
  for (const r of rows) {
    if (!r.date) continue;
    const m = `${r.date.slice(0, 7)}-01`;
    const b = byMonth.get(m) ?? { count: 0, total: 0 };
    byMonth.set(m, { count: b.count + 1, total: b.total + r.total });
  }
  const prior = d.prior_months.map((p) => cents(p.total));
  const prior_average = prior.length ? Math.round(prior.reduce((s, x) => s + x, 0) / prior.length) : null;
  const months: MonthTotal[] = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, ...v, prior_average, ratio: prior_average ? Math.round((v.total / prior_average) * 100) / 100 : null }));

  const notes: string[] = [];
  for (const m of months) {
    if (m.ratio != null && (m.ratio >= 2 || m.ratio <= 0.5))
      notes.push(`${monthLabel(m.month)}: ${money(m.total)} is ${Math.round(m.ratio * 100)} % of the average month before (${money(m.prior_average!)}). Check the file is complete and not doubled.`);
  }
  if (!prior.length) notes.push("No earlier months in the register to compare the totals with.");
  if (!d.books) notes.push("Account history needs Full books access.");
  if (sales) notes.push(...zNotes(d, rows, dailyZ, monthlyZ));

  const total = rows.reduce((s, r) => s + r.total, 0);
  const fileTotal = cents(d.batch.total);
  if (fileTotal !== total) notes.push(`The rows add up to ${money(total)}, but the file was saved with ${money(fileTotal)}.`);

  return {
    total,
    months,
    rows,
    counts: {
      pos_rows: rows.filter((r) => r.pos_min).length,
      z_differs: rows.filter((r) => r.z_status === "differs").length,
      z_missing: rows.filter((r) => r.z_status === "no_z").length,
      rows: rows.length,
      flagged: rows.filter((r) => r.flags.length).length,
      new_parties: new Set(rows.filter((r) => r.party_status === "new").map((r) => r.tin)).size,
      name_differs: rows.filter((r) => r.party_status === "different").length,
      similar_names: rows.filter((r) => r.party_status === "similar").length,
      other_tins: rows.filter((r) => r.other_tins.length && r.party_status !== "same" && r.party_status !== "similar").length,
      varies_in_file: rows.filter((r) => r.varies_in_file.length).length,
      account_differs: rows.filter((r) => r.account_status === "differs").length,
      account_missing: rows.filter((r) => r.account_status === "missing").length,
    },
    notes,
  };
}

const TOLERANCE = 100; // ₱1, as everywhere else in the register (Owner's decision 7)

type Z = NonNullable<ReviewData["pos"]>["z"][number];

/**
 * File notes from the Z-readings (POS clients): a monthly machine's month against its
 * report; Z-readings with no row in the file; and, as a manual invoice voids the POS
 * invoice it replaces, each day's manual invoices against that day's voids.
 */
function zNotes(d: ReviewData, rows: RowFinding[], dailyZ: Map<string, Z>, monthlyZ: Map<string, Z>): string[] {
  const notes: string[] = [];
  if (!d.pos || (!d.pos.uses_pos && !rows.some((r) => r.pos_min))) return notes;
  const monthly = new Set(d.pos.machines.filter((m) => m.z_frequency === "monthly").map((m) => m.min.toUpperCase()));
  // Monthly machines: the month's POS rows against the month's report.
  const byMachineMonth = new Map<string, Centavos>();
  for (const r of rows) {
    if (!r.pos_min || !r.date || !monthly.has(r.pos_min)) continue;
    const k = `${r.pos_min}|${r.date.slice(0, 7)}`;
    byMachineMonth.set(k, (byMachineMonth.get(k) ?? 0) + r.total + cents(d.rows.find((x) => x.row === r.row)?.fields.discount));
  }
  for (const [k, value] of byMachineMonth) {
    const z = monthlyZ.get(k);
    const [min, month] = k.split("|");
    if (!z) notes.push(`${min}: no confirmed monthly report for ${monthLabel(month)} to check its ${money(value)} of POS sales against.`);
    else if (Math.abs(value - cents(z.net_sales)) > TOLERANCE)
      notes.push(`${min}, ${monthLabel(month)}: POS sales + SC/PWD ${money(value)} against the monthly report's net sales ${money(cents(z.net_sales))} (difference ${money(value - cents(z.net_sales))}).`);
  }
  // Z-readings with no row in the file.
  const rowDays = new Set(rows.filter((r) => r.pos_min && r.date).map((r) => `${r.pos_min}|${r.date}`));
  const rowMonths = new Set(rows.filter((r) => r.pos_min && r.date).map((r) => `${r.pos_min}|${r.date!.slice(0, 7)}`));
  for (const [k, z] of dailyZ) if (!rowDays.has(k)) notes.push(`The Z-reading of ${z.min} for ${z.start} (net sales ${money(cents(z.net_sales))}) has no row in this file.`);
  for (const [k, z] of monthlyZ) if (!rowMonths.has(k)) notes.push(`The monthly report of ${z.min} for ${monthLabel(z.start)} (net sales ${money(cents(z.net_sales))}) has no rows in this file.`);
  // Manual invoices against the day's voids (a manual invoice voids the POS invoice).
  if (d.pos.uses_pos) {
    const manualByDay = new Map<string, Centavos>();
    for (const r of rows) if (!r.pos_min && r.date) manualByDay.set(r.date, (manualByDay.get(r.date) ?? 0) + r.total + cents(d.rows.find((x) => x.row === r.row)?.fields.discount));
    const voidsByDay = new Map<string, Centavos>();
    for (const z of dailyZ.values()) voidsByDay.set(z.start.slice(0, 10), (voidsByDay.get(z.start.slice(0, 10)) ?? 0) + cents(z.voids));
    for (const [day, manual] of [...manualByDay].sort(([a], [b]) => a.localeCompare(b))) {
      if (!voidsByDay.has(day)) continue;
      const voids = voidsByDay.get(day)!;
      if (voids === 0) notes.push(`${day}: manual invoices of ${money(manual)} but no voids on the Z-readings. Was the POS invoice voided when the manual invoice was issued?`);
      else if (Math.abs(manual - voids) > TOLERANCE) notes.push(`${day}: manual invoices ${money(manual)} against voids ${money(voids)} on the Z-readings.`);
    }
  }
  return notes;
}
