/**
 * Connector tools on the Second Memory (docs/SECOND-MEMORY.md §2, §13.1; build step 12):
 * the Firm Wiki and the Client Wiki, page by page, as Markdown. Read only; they start
 * ungranted.
 *
 * Two sets, because the registry keeps Marketing's tools apart from client data
 * (registry.test.ts): a tool for everyone may touch no client data, and a tool for a
 * Marketing employee is for Marketing only. So:
 *
 *   - firm_wiki_index / firm_wiki_read / firm_wiki_search are for every AI employee,
 *     Marketing and the Research Assistant included: firm knowledge, no client data;
 *   - client_wiki_index / client_wiki_read / client_wiki_search are for the AI employees
 *     with client data, except the Client Concierge (it answers clients).
 *
 * Every page is built from rows read as the AI employee under row-level security, with
 * the Owner's own loaders (ai-load.ts): only its clients, books totals only at Summary
 * or Full access, never entries; contact details from the website inquiry left out.
 * A page it may not read is "not found", the same as a page that does not exist.
 */
import { z } from "zod";
import { CLIENT_DATA_EMPLOYEES, defineTool, ToolRefusal, type ToolContext } from "@/lib/mcp/tool";
import { buildClientWiki, buildClientWikiIndex, buildClientWikiPage, CLIENTS_INDEX_PATH, clientIndexPath, clientWikiPagePaths } from "./client-wiki";
import { buildFirmWiki, HOME_PATH } from "./firm-wiki";
import type { WikiPage } from "./markdown";
import { clientFolderOf, findPage, normalizeWikiPath, pageBody, pageMeta, SEARCH_LIMIT, searchWiki, type SearchDoc } from "./search";

/** Clients searched when client_wiki_search is not given one: the first this many, alphabetically. Name a client to search the others. */
export const CROSS_CLIENT_SEARCH = 10;

/** The page types searched in full when searching many clients at once; the other pages by title only. */
const CROSS_CLIENT_TYPES = ["client-brief", "notes"];

/** Not the Client Concierge: it answers clients, and reads no client wiki. */
export const CLIENT_WIKI_EMPLOYEES = CLIENT_DATA_EMPLOYEES.filter((k) => k !== "client_concierge");

const load = () => import("./ai-load");

const pathInput = z.string().trim().min(1).max(400);
const queryInput = z.string().trim().min(2, "Search for at least two characters.").max(120);
const limitInput = z.number().int().min(1).max(SEARCH_LIMIT.max).default(SEARCH_LIMIT.default).describe(`How many results (default ${SEARCH_LIMIT.default}, at most ${SEARCH_LIMIT.max})`);
const clientInput = z.string().trim().min(1).max(60);

const notFound = (path: string) => new ToolRefusal(`No page "${path}" among the wiki pages you can read. Use the index tool for the paths.`);
const notYourClient = (ref: string) => new ToolRefusal(`No client "${ref}" in the Client Wiki among the clients assigned to you.`);

async function firmPages(ctx: ToolContext): Promise<WikiPage[]> {
  const { wikiReader, mayReadFirmWiki, loadAiFirmWiki } = await load();
  const reader = await wikiReader(ctx.db);
  mayReadFirmWiki(reader);
  return buildFirmWiki(await loadAiFirmWiki(ctx.db, reader, ctx.today));
}

const docOf = (p: WikiPage, full = true): SearchDoc => ({ path: p.path, ...pageMeta(p), body: full ? pageBody(p.markdown) : "" });

export const firmWikiIndex = defineTool({
  name: "firm_wiki_index",
  title: "Firm Wiki: list of pages",
  description:
    "Every page of the Firm Wiki (the firm's SOPs, house rules, the AI workforce, BIR audit rule cards, audit risk thresholds, Industry Playbooks, chart-of-accounts templates, the minutes template and the firm documents) with its path, title and type. Firm knowledge only, no client data. Read a page with firm_wiki_read.",
  input: z.object({}),
  employees: "all",
  effect: "read",
  async run(ctx) {
    const pages = await firmPages(ctx);
    return { home: HOME_PATH, pages: pages.map((p) => ({ path: p.path, ...pageMeta(p) })) };
  },
});

export const firmWikiRead = defineTool({
  name: "firm_wiki_read",
  title: "Firm Wiki: read a page",
  description: `One Firm Wiki page as Markdown, by its path from firm_wiki_index or firm_wiki_search (e.g. "${HOME_PATH}" or "AI/House rules.md"; ".md" may be left out). [[Links]] in the page are other page paths.`,
  input: z.object({ path: pathInput.describe("The page's path") }),
  employees: "all",
  effect: "read",
  async run(ctx, { path }) {
    const p = normalizeWikiPath(path);
    if (!p) throw notFound(path);
    const page = findPage(await firmPages(ctx), p);
    if (!page) throw notFound(path);
    return { path: page.path, ...pageMeta(page), markdown: page.markdown };
  },
});

export const firmWikiSearch = defineTool({
  name: "firm_wiki_search",
  title: "Firm Wiki: search",
  description: `Searches the Firm Wiki for pages containing every word of the query (ignoring case); title matches first. Returns path, title, type and a short snippet; at most ${SEARCH_LIMIT.max} results (${SEARCH_LIMIT.default} by default). Read a result with firm_wiki_read.`,
  input: z.object({ query: queryInput.describe("Words to find"), limit: limitInput }),
  employees: "all",
  effect: "read",
  async run(ctx, { query, limit }) {
    const pages = await firmPages(ctx);
    return { query, results: searchWiki(pages.map((p) => docOf(p)), query, limit) };
  },
});

/** The reader, refused unless it may read client wikis, and the clients it reads. */
async function clientReader(ctx: ToolContext) {
  const { wikiReader, mayReadClientWiki, aiWikiClients, loadAiClientWiki } = await load();
  const reader = await wikiReader(ctx.db);
  mayReadClientWiki(reader);
  const clients = await aiWikiClients(ctx.db);
  return { reader, clients, loadClient: (c: (typeof clients)[number], light = false) => loadAiClientWiki(ctx.db, reader, c, ctx.today, light) };
}

const findClientRef = <C extends { id: string; code: string }>(clients: readonly C[], ref: string) => clients.find((c) => c.id === ref || c.code.toLowerCase() === ref.toLowerCase()) ?? null;

export const clientWikiIndex = defineTool({
  name: "client_wiki_index",
  title: "Client Wiki: list of pages",
  description:
    "Without a client: your clients in the Client Wiki (those being worked for), each with the path of its index page. With a client (id or code): every page of that client's section (Client Brief, Profile, Deadlines, Requests, Notes, Audit Risk, Timeline, each started return, each books month, each accepted meeting, audit cases) with path, title and type. Books pages only at Summary or Full books access. Read a page with client_wiki_read.",
  input: z.object({ client: clientInput.optional().describe("The client's id or code") }),
  employees: CLIENT_WIKI_EMPLOYEES,
  effect: "read",
  async run(ctx, { client }) {
    const { clients, loadClient } = await clientReader(ctx);
    if (!client) {
      return { index: CLIENTS_INDEX_PATH, clients: clients.map((c) => ({ code: c.code, name: c.name, status: c.status, path: clientIndexPath(c.folder) })) };
    }
    const c = findClientRef(clients, client);
    if (!c) throw notYourClient(client);
    ctx.noteClient(c.id);
    const input = await loadClient(c, true);
    return { client: { code: c.code, name: c.name }, pages: clientWikiPagePaths(input) };
  },
});

export const clientWikiRead = defineTool({
  name: "client_wiki_read",
  title: "Client Wiki: read a page",
  description: `One Client Wiki page as Markdown, by its path from client_wiki_index or client_wiki_search (e.g. "Clients/<client>/Client Brief.md"; ".md" may be left out), or "${CLIENTS_INDEX_PATH}" for your clients. Only your clients' pages; books pages (month totals, never entries) only at Summary or Full books access. Read the Client Brief before working on a client.`,
  input: z.object({ path: pathInput.describe("The page's path") }),
  employees: CLIENT_WIKI_EMPLOYEES,
  effect: "read",
  async run(ctx, { path }) {
    const p = normalizeWikiPath(path);
    if (!p) throw notFound(path);
    const { clients, loadClient } = await clientReader(ctx);
    if (p.toLowerCase() === CLIENTS_INDEX_PATH.toLowerCase()) {
      const page = buildClientWikiIndex(clients, ctx.today).find((x) => x.path === CLIENTS_INDEX_PATH)!;
      return { path: page.path, ...pageMeta(page), markdown: page.markdown };
    }
    const folder = clientFolderOf(p);
    const c = folder ? clients.find((x) => x.folder.toLowerCase() === folder.toLowerCase()) : undefined;
    if (!c) throw notFound(path);
    ctx.noteClient(c.id);
    const input = await loadClient(c);
    const ref = findPage(clientWikiPagePaths(input), p);
    const page = ref && buildClientWikiPage(input, ref.path);
    if (!ref || !page) throw notFound(path);
    return { path: page.path, title: ref.title, type: ref.type, client: { code: c.code, name: c.name }, markdown: page.markdown };
  },
});

export const clientWikiSearch = defineTool({
  name: "client_wiki_search",
  title: "Client Wiki: search",
  description: `Searches your clients' Client Wiki pages for every word of the query (ignoring case); title matches first. With a client (id or code): every page of that client. Without: the page titles, Client Brief and Notes of your first ${CROSS_CLIENT_SEARCH} clients alphabetically (the result says if more were not searched: name the client to search them). Returns path, title, type, client and a short snippet; at most ${SEARCH_LIMIT.max} results (${SEARCH_LIMIT.default} by default).`,
  input: z.object({ query: queryInput.describe("Words to find"), client: clientInput.optional().describe("The client's id or code"), limit: limitInput }),
  employees: CLIENT_WIKI_EMPLOYEES,
  effect: "read",
  async run(ctx, { query, client, limit }) {
    const { clients, loadClient } = await clientReader(ctx);
    let targets = clients.slice(0, CROSS_CLIENT_SEARCH);
    if (client) {
      const c = findClientRef(clients, client);
      if (!c) throw notYourClient(client);
      ctx.noteClient(c.id);
      targets = [c];
    }
    const docs: (SearchDoc & { client: { code: string; name: string } })[] = [];
    for (const c of targets) {
      const input = await loadClient(c, !client);
      for (const p of buildClientWiki(input)) docs.push({ ...docOf(p, Boolean(client) || CROSS_CLIENT_TYPES.includes(pageMeta(p).type)), client: { code: c.code, name: c.name } });
    }
    const clientOf = new Map(docs.map((d) => [d.path, d.client]));
    const results = searchWiki(docs, query, limit).map((r) => ({ ...r, client: clientOf.get(r.path)! }));
    return {
      query,
      results,
      searched: client ? { client: targets[0].code } : { clients: targets.length, of: clients.length, ...(clients.length > targets.length ? { note: `Only the first ${CROSS_CLIENT_SEARCH} clients were searched, by titles, Client Brief and Notes; name a client to search all of its pages.` } : {}) },
    };
  },
});
