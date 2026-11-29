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
 *   Accounts the account title the client used before for the party (its preset, else
 *            the one used most), against the file's.
 * Pure.
 */
import type { Centavos } from "@/lib/returns/types";
import { toCentavos } from "@/lib/returns/money";

export interface ReviewData {
  batch: { id: string; client_id: string; kind: "sales" | "purchases"; file_name: string; status: string; source: string; row_count: number; total: number | string; first_date: string | null; last_date: string | null; created_at: string };
  books: boolean;
  rows: { row: number; fields: Record<string, string | null | undefined>; account_id: string | null }[];
  directory: { tin: string; branch: string; name: string; kind: string; verified: boolean; this_client: boolean }[];
  client_parties: { tin: string; branch: string; name: string }[];
  history: { tin: string; name: string | null; account_id: string; times: number; last_month: string | null }[] | null;
  presets: { tin: string; account_id: string }[] | null;
  chart: { id: string; code: string; name: string; type: string; control: string | null }[] | null;
  prior_months: { month: string; count: number; total: number | string }[];
}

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
  counts: { rows: number; flagged: number; new_parties: number; name_differs: number; similar_names: number; other_tins: number; varies_in_file: number; account_differs: number; account_missing: number };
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
const money = (c: Centavos) => `₱${(c / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
    if (d.books) {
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
    const account_status: AccountStatus = !d.books
      ? "unknown"
      : !file_account
        ? "missing"
        : !usual_account
          ? "no_history"
          : usual_account.id === file_account.id
            ? "usual"
            : "differs";
    if (account_status === "missing") flags.push(usual_account ? `No account title; usually ${usual_account.code} ${usual_account.name}.` : "No account title.");
    if (account_status === "differs")
      flags.push(`Account ${file_account!.code} ${file_account!.name}; usually ${usual_account!.code} ${usual_account!.name}${usual_account!.preset ? " (preset)" : ` (${usual_account!.times}×)`}.`);

    return {
      row: r.row,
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

  const total = rows.reduce((s, r) => s + r.total, 0);
  const fileTotal = cents(d.batch.total);
  if (fileTotal !== total) notes.push(`The rows add up to ${money(total)}, but the file was saved with ${money(fileTotal)}.`);

  return {
    total,
    months,
    rows,
    counts: {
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
