/**
 * The Batch Reviewer's connector tools (docs/AI-WORKFORCE.md §3, §7.2). A client (or
 * staff) uploads a sales or purchases register; it waits for review (migration
 * 20270113000005_batch_review.sql). The Batch Reviewer reads each waiting file with the
 * app's findings (src/lib/batch/review.ts: totals against earlier months, every party's
 * TIN and name against the customer and supplier directory, the account title the
 * client used before for each party) and saves ONE draft per file: an account title and
 * a note for the rows that need one, and a memo. Staff choose and post; the AI never
 * posts, and figures come from the code, not from the AI.
 */
import { z } from "zod";
import { saveDraft } from "@/lib/ai/drafts";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import type { Queryable } from "@/lib/mcp/types";
import { COA_RULE_COLUMNS, ruleFromRow } from "@/lib/ledger/coa-rules";
import { reviewBatch, type ReviewData } from "./review";

const REVIEWER = ["batch_reviewer"] as const;
const batchId = z.string().uuid("Give the batch file's id (from batches_to_review).");
const money = (c: number) => (c / 100).toFixed(2);
/** A draft is at most 64 kB (public.ai_save_draft); leave room for the summary. */
const MAX_DRAFT_BYTES = 60_000;

async function loadReview(db: Queryable, id: string): Promise<ReviewData> {
  try {
    const { rows } = await db.query<{ d: ReviewData }>(`select public.batch_review_data($1) as d`, [id]);
    const d = rows[0].d;
    // The client's active chart-of-accounts mapping rules come before its history (readable at Full books access only).
    if (d.books) d.rules = (await db.query(`select ${COA_RULE_COLUMNS} from public.coa_mapping_rules where client_id = $1 and status = 'active'`, [d.batch.client_id])).rows.map(ruleFromRow);
    return d;
  } catch (e) {
    if (/not found/i.test(String((e as Error).message))) throw new ToolRefusal("No such batch file among your clients'.");
    throw e;
  }
}

export const batchesToReview = defineTool({
  name: "batches_to_review",
  title: "Batch files to review",
  description:
    "Your clients' batch files (sales or purchases registers uploaded by the client or staff) waiting for review, oldest first: client, register, file name, rows, total, dates, who uploaded it, and whether you already reviewed it. Files you already reviewed are left out and only counted unless include_reviewed. Optionally for one client.",
  input: z.object({
    client: clientRef.optional().describe("Only this client (id or code)"),
    limit: z.number().int().min(1).max(100).default(30).describe("At most this many files"),
    include_reviewed: z.boolean().default(false).describe("Also list files you already reviewed"),
  }),
  employees: REVIEWER,
  effect: "read",
  async run({ db, noteClient }, { client, limit, include_reviewed }) {
    let clientId: string | null = null;
    if (client) {
      const found = await findClient(db, client);
      if (!found) throw notYours(client);
      clientId = found.id;
      noteClient(found.id);
    }
    const { rows } = await db.query<{
      id: string; client_code: string; client: string; kind: string; file_name: string; row_count: number; total: string;
      first_date: string | null; last_date: string | null; source: string; created_at: Date; reviewed: string | null;
    }>(
      `with mine as (
         select distinct on (subject_id) subject_id, status from public.ai_drafts
         where ai_user_id = auth.uid() and subject_table = 'batch_uploads' and kind = 'batch_review' and status <> 'withdrawn'
         order by subject_id, created_at desc
       )
       select b.id, c.code as client_code, c.name as client, b.kind, b.file_name, b.row_count, b.total::text,
              b.first_date::text, b.last_date::text, b.source, b.created_at, m.status as reviewed
       from public.batch_uploads b join public.clients c on c.id = b.client_id
       left join mine m on m.subject_id = b.id
       where b.status = 'waiting_review' and ($1::uuid is null or b.client_id = $1) and ($3 or m.subject_id is null)
       order by b.created_at, b.id
       limit $2`,
      [clientId, limit, include_reviewed],
    );
    const { rows: done } = await db.query<{ n: number }>(
      `select count(*)::int n from public.batch_uploads b
       where b.status = 'waiting_review' and ($1::uuid is null or b.client_id = $1)
         and exists (select 1 from public.ai_drafts a where a.ai_user_id = auth.uid() and a.subject_table = 'batch_uploads' and a.subject_id = b.id and a.status <> 'withdrawn')`,
      [clientId],
    );
    return {
      already_reviewed: done[0]?.n ?? 0,
      files: rows.map((r) => ({
        id: r.id,
        client_code: r.client_code,
        client: r.client,
        register: r.kind,
        file_name: r.file_name,
        rows: r.row_count,
        total: r.total,
        dates: r.first_date ? `${r.first_date} to ${r.last_date}` : null,
        uploaded_by: r.source === "portal" ? "client (portal)" : "staff",
        uploaded_on: new Date(r.created_at).toISOString().slice(0, 10),
        my_review: r.reviewed ?? "none",
      })),
    };
  },
});

export const readBatch = defineTool({
  name: "read_batch",
  title: "Read a batch file",
  description:
    "One waiting batch file with the app's findings: totals by month against the six months before; for each row, the party's TIN and name against the firm's customer and supplier directory (same, similar spelling, different name, new TIN, same name under another TIN, varies within the file), the file's account title, the client's chart-of-accounts mapping rule that matches the row (applied first, with its reason) and the account the client used before for that party (Full books access); for a POS client, each POS day against its machine's confirmed Z-reading (row sales + SC/PWD discount = Z net sales), Z-readings with no row, and manual invoices against the day's voids; the client's chart of accounts. Rows come a page at a time (from_row, limit); only_flagged lists just the rows with findings.",
  input: z.object({
    batch_id: batchId,
    from_row: z.number().int().min(1).default(1).describe("First row number (as in the file) to list"),
    limit: z.number().int().min(1).max(250).default(150).describe("At most this many rows"),
    only_flagged: z.boolean().default(false).describe("Only rows with a finding"),
  }),
  employees: REVIEWER,
  effect: "read",
  async run({ db, noteClient }, { batch_id, from_row, limit, only_flagged }) {
    const data = await loadReview(db, batch_id);
    noteClient(data.batch.client_id);
    const f = reviewBatch(data);
    const listed = f.rows.filter((r) => r.row >= from_row && (!only_flagged || r.flags.length));
    const page = listed.slice(0, limit);
    return {
      file: { ...data.batch, register: data.batch.kind },
      totals: {
        rows: f.counts.rows,
        total: money(f.total),
        months: f.months.map((m) => ({ month: m.month, rows: m.count, total: money(m.total), prior_average: m.prior_average == null ? null : money(m.prior_average), ratio: m.ratio })),
      },
      counts: f.counts,
      notes: f.notes,
      books_access: data.books ? "full" : "not full: no account history or chart",
      rows: page.map((r) => ({
        row: r.row,
        date: r.date,
        number: r.number,
        party: r.party,
        tin: r.tin,
        total: money(r.total),
        party_status: r.party_status,
        directory_name: r.directory_name,
        other_tins: r.other_tins,
        file_account: r.file_account ? `${r.file_account.code} ${r.file_account.name}` : null,
        usual_account: r.usual_account ? `${r.usual_account.code} ${r.usual_account.name}${r.usual_account.preset ? " (preset)" : ` (${r.usual_account.times}×)`}` : null,
        mapping_rule: r.rule?.label ?? null,
        account_status: r.account_status,
        pos_machine: r.pos_min,
        z_reading: r.z_status ? { status: r.z_status, net_sales: r.z_net == null ? null : money(r.z_net) } : null,
        flags: r.flags,
      })),
      next_from_row: listed.length > page.length ? listed[page.length].row : null,
      chart_of_accounts: data.chart ? data.chart.filter((a) => !a.control).map((a) => ({ code: a.code, name: a.name, type: a.type })) : "Needs Full books access.",
    };
  },
});

export const suggestBatchReview = defineTool({
  name: "suggest_batch_review",
  title: "Suggest a batch review",
  description:
    "Save your review of one waiting batch file as ONE draft for staff: a memo on the file (totals, completeness, parties, anything odd), and the rows that need something — an account code from the client's chart where the file's is missing or, in your judgment, wrong (Full books access), and/or a short note on the party (wrong TIN, wrong name, possible duplicate supplier). Leave out rows you agree with: they keep the file's account title. Staff choose every account and post; nothing changes until a person acts. A new review of the same file replaces your earlier one.",
  input: z.object({
    batch_id: batchId,
    memo: z.string().trim().min(20, "Write a short memo on the file for staff.").max(2000).describe("Your memo on the whole file, for staff"),
    rows: z
      .array(
        z.object({
          row: z.number().int().min(1).describe("Row number as in the file"),
          account_code: z.string().trim().min(1).max(20).optional().describe("Suggested account code from the client's chart"),
          note: z.string().trim().min(3).max(240).optional().describe("Why, or what is wrong with the party"),
        }),
      )
      .max(500)
      .default([])
      .describe("Only the rows that need an account title or a note"),
  }),
  employees: REVIEWER,
  effect: "draft",
  async run({ db, noteClient }, { batch_id, memo, rows }) {
    const data = await loadReview(db, batch_id);
    noteClient(data.batch.client_id);
    if (data.batch.status !== "waiting_review") throw new ToolRefusal(`This file is ${data.batch.status.replace("_", " ")}; only files waiting for review take a review.`);
    const inFile = new Map(data.rows.map((r) => [r.row, r]));
    const chart = new Map((data.chart ?? []).filter((a) => !a.control).map((a) => [a.code, a]));
    const seen = new Set<number>();
    const out: { row: number; account_id?: string; account_code?: string; account?: string; note?: string }[] = [];
    for (const r of rows) {
      if (!inFile.has(r.row)) throw new ToolRefusal(`Row ${r.row} is not in this file.`);
      if (seen.has(r.row)) throw new ToolRefusal(`Row ${r.row} is listed twice.`);
      seen.add(r.row);
      if (!r.account_code && !r.note) throw new ToolRefusal(`Row ${r.row}: give an account_code, a note, or leave the row out.`);
      const item: (typeof out)[number] = { row: r.row };
      if (r.account_code) {
        if (!data.books) throw new ToolRefusal("Suggesting account titles needs Full books access.");
        const a = chart.get(r.account_code);
        if (!a) throw new ToolRefusal(`Row ${r.row}: no account ${r.account_code} in the client's chart (cash, bank and other control accounts are not booked from a register).`);
        Object.assign(item, { account_id: a.id, account_code: a.code, account: a.name });
      }
      if (r.note) item.note = r.note;
      out.push(item);
    }
    // Rows the file leaves without an account and the review leaves without one either.
    const missing = data.rows.filter((r) => !r.account_id && !out.find((o) => o.row === r.row && o.account_id)).map((r) => r.row);
    const f = reviewBatch(data);
    const summary = [
      { label: "File", value: `${data.batch.file_name} (${data.batch.kind}, ${data.batch.row_count} rows, ₱${money(f.total)})` },
      { label: "Account titles suggested", value: String(out.filter((o) => o.account_id).length) },
      { label: "Rows with a note", value: String(out.filter((o) => o.note).length) },
    ];
    if (missing.length) summary.push({ label: "Still without an account title", value: missing.slice(0, 40).join(", ") + (missing.length > 40 ? ` and ${missing.length - 40} more` : "") });
    const payload = { batch_id, rows: out };
    if (JSON.stringify(payload).length > MAX_DRAFT_BYTES) {
      throw new ToolRefusal("The review is too long for one draft: shorten the notes, and leave out rows whose account you agree with.");
    }
    const draft = await saveDraft(db, { kind: "batch_review", clientId: data.batch.client_id, subject: { table: "batch_uploads", id: batch_id }, summary, data: payload, note: memo });
    return { saved: true, draft_id: draft.id, status: draft.status, rows_in_review: out.length, still_without_account: missing.length, for_staff: summary };
  },
});
