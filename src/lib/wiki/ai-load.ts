import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BooksLevel } from "@/lib/ai/workforce";
import { ToolRefusal } from "@/lib/mcp/tool";
import type { Queryable } from "@/lib/mcp/types";
import { loadClientWiki, loadClientWikiClients, type ClientWikiLoadOptions } from "./client-load";
import { clientFolders, type ClientWikiIndexEntry, type ClientWikiInput } from "./client-wiki";
import type { FirmWikiInput } from "./firm-wiki";
import { loadFirmWiki } from "./load";
import { pgRest } from "./pg-rest";
import { scrubContact } from "./search";

/**
 * The Second Memory as an AI employee reads it (docs/SECOND-MEMORY.md §13.1, build step
 * 12). The very loaders the Owner's download uses (load.ts, client-load.ts) run on the
 * connector's connection through pgRest, so every row is read as the AI employee under
 * row-level security: only its clients (private.ai_client_ids()), their books only at
 * Full access, and nothing of any client for an AI employee without client data. On top:
 *
 *   - books access None: no Books pages, no benchmark check, no Audit Risk Check
 *     (booksWithheld); Summary or Full: month totals from public.ai_trial_balance, which
 *     checks the access again (AI-WORKFORCE §6). Never entries;
 *   - the website inquiry's contact details (name, email, mobile) are left out of the
 *     "First contact" notes, even if a policy ever let the row through;
 *   - the Client Concierge, which answers clients, reads no client wiki at all.
 */

export interface WikiReader {
  key: string;
  name: string;
  brandId: string;
  clientData: boolean;
  booksLevel: BooksLevel;
}

/** AI employees that never read a client's wiki, whatever they are granted. */
export const NO_CLIENT_WIKI = ["client_concierge"] as const;

/** The calling AI employee as the database knows it (its own row, under RLS). Refuses a switched-off one. */
export async function wikiReader(db: Queryable): Promise<WikiReader> {
  const { rows } = await db.query<{ key: string; name: string; brand_id: string; enabled: boolean; client_data: boolean; books_level: BooksLevel }>(
    `select key, name, brand_id, enabled, client_data, books_level from public.ai_employees where user_id = auth.uid()`,
  );
  const me = rows[0];
  if (!me?.enabled) throw new ToolRefusal("You are switched off. The Owner switches you on in TalloCPA OS → Settings → AI employees.");
  return { key: me.key, name: me.name, brandId: me.brand_id, clientData: me.client_data, booksLevel: me.books_level };
}

/** Refuses an AI employee that may not read any client's wiki. */
/** The Firm Wiki holds the firm's internal plans and decisions: not for the client-facing Client Concierge (Owner, Q99). */
export const NO_FIRM_WIKI = ["client_concierge"] as const;

export function mayReadFirmWiki(r: WikiReader): void {
  if ((NO_FIRM_WIKI as readonly string[]).includes(r.key)) throw new ToolRefusal("The Firm Wiki is not for the Client Concierge.");
}

export function mayReadClientWiki(r: WikiReader): void {
  if (!r.clientData) throw new ToolRefusal("You do not read client data: only the Firm Wiki (firm_wiki_index, firm_wiki_read, firm_wiki_search).");
  if ((NO_CLIENT_WIKI as readonly string[]).includes(r.key)) throw new ToolRefusal("The Client Wiki is not for the Client Concierge.");
}

const asSupabase = (db: Queryable) => pgRest(db) as unknown as SupabaseClient;

/** The firm documents ship with the connector's function (next.config.ts outputFileTracingIncludes). */
export async function loadAiFirmWiki(db: Queryable, reader: WikiReader, today: string, root = process.cwd()): Promise<FirmWikiInput> {
  const input = await loadFirmWiki(asSupabase(db) as never, reader.brandId, today, root);
  return {
    ...input,
    withheld: {
      feeSchedule: "The fee schedule is not in your copy of the Firm Wiki.",
    },
  };
}

/** The clients being worked for that this AI employee reads, with their wiki folders (alphabetical). */
export async function aiWikiClients(db: Queryable): Promise<(ClientWikiIndexEntry & { id: string; folder: string })[]> {
  const clients = await loadClientWikiClients(asSupabase(db));
  const folders = clientFolders(clients);
  return clients.map((c) => ({ ...c, folder: folders.get(c.id)! }));
}

/** The options for this reader: books totals at Summary or Full through its own functions, nothing at None. */
export function aiLoadOptions(reader: WikiReader, light = false): ClientWikiLoadOptions {
  const books = reader.booksLevel === "none" ? "withheld" : light ? "months" : "totals";
  return { books, checks: !light, functions: { monthStatus: "ai_books_month_status", trialBalance: "ai_trial_balance" } };
}

/** The inquiry answer that holds the contact's name, email and mobile (src/lib/leads/notes.ts inquiryAnswers). */
const CONTACT_QUESTION = "Contact";

/** One client's ClientWikiInput as the AI employee may read it. `light` skips the totals and the checks (for searching many clients). */
export async function loadAiClientWiki(db: Queryable, reader: WikiReader, client: { id: string; folder: string }, today: string, light = false): Promise<ClientWikiInput> {
  mayReadClientWiki(reader);
  const input = await loadClientWiki(asSupabase(db), client.id, today, aiLoadOptions(reader, light));
  return {
    ...input,
    folder: client.folder,
    firstContact: input.firstContact.map((e) => ({ ...e, body: e.body === null ? null : scrubContact(e.body), answers: e.answers.filter((a) => a.question !== CONTACT_QUESTION).map((a) => ({ ...a, answer: scrubContact(a.answer) })) })),
  };
}
