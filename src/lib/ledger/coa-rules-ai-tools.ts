/**
 * Chart-of-accounts mapping rules for AI employees (docs/SECOND-MEMORY.md §9, §13;
 * migration 20270117000003_coa_mapping_rules.sql). They read a client's rules and
 * propose new ones from patterns in past entries or from a meeting; a proposal is a
 * draft ('proposed') until the client's preparer, reviewer or the Owner accepts it. AI
 * employees never make a rule active, and a rule never posts anything: staff choose the
 * account and post. Both tools need Full books access (a rule names an account of the
 * chart) and start ungranted.
 */
import { z } from "zod";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import { COA_MATCH_KINDS, COA_RULE_DOC_TYPES, COA_RULE_SOURCES, COA_RULE_STATUSES, matchText, type CoaMatchKind } from "./coa-rules";

/**
 * The AI employees whose work suggests account titles. The Meeting Secretary proposes
 * rules agreed in a meeting (source 'meeting', with the meeting's id); it starts at books
 * None, so its proposals are refused until the Owner raises it to Full.
 */
const RULE_EMPLOYEES = ["document_clerk", "batch_reviewer", "onboarding_officer", "meeting_secretary"] as const;

const fullBooks = (level: string) => {
  if (level !== "full") throw new ToolRefusal("Chart-of-accounts rules need Full books access.");
};

export const coaRules = defineTool({
  name: "coa_rules",
  title: "Read a client's chart-of-accounts rules",
  description:
    "One of your clients' chart-of-accounts mapping rules: what each matches (the supplier or customer, words in their name, the document type or the withholding ATC), the account it maps to, its reason, priority (1 is applied first), source and status. Active rules guide your account suggestions before the client's history; proposed ones wait for the preparer. Needs Full books access.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    include_retired: z.boolean().default(false).describe("Also list retired and rejected rules"),
  }),
  employees: RULE_EMPLOYEES,
  effect: "read",
  async run({ db, caller, noteClient }, { client, include_retired }) {
    fullBooks(caller.booksLevel);
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows } = await db.query<{
      id: string; match_kind: CoaMatchKind; match_value: string; code: string | null; name: string | null; note: string; priority: number;
      status: keyof typeof COA_RULE_STATUSES; source: keyof typeof COA_RULE_SOURCES; by_ai: boolean; accepted_at: Date | null; retired_reason: string | null;
    }>(
      `select r.id, r.match_kind, r.match_value, la.code, la.name, r.note, r.priority, r.status, r.source,
              (r.proposed_by_ai is not null) as by_ai, r.accepted_at, r.retired_reason
       from public.coa_mapping_rules r
       left join public.ledger_accounts la on la.id = r.account_id
       where r.client_id = $1 and ($2 or r.status <> 'retired')
       order by case r.status when 'active' then 0 when 'proposed' then 1 else 2 end, r.priority, r.match_kind, r.match_value`,
      [found.id, include_retired],
    );
    return {
      client: { code: found.code, name: found.name },
      rules: rows.map((r) => ({
        id: r.id,
        match: matchText(r),
        match_kind: r.match_kind,
        match_value: r.match_value,
        account_code: r.code,
        account: r.name,
        reason: r.note || null,
        priority: r.priority,
        status: r.status === "retired" && !r.accepted_at ? "rejected" : r.status,
        source: COA_RULE_SOURCES[r.source],
        proposed_by_ai: r.by_ai,
        retired_reason: r.retired_reason,
      })),
      how_rules_apply: "Active rules are tried in priority order (1 first) before the client's history; a rule only suggests an account: staff choose and post.",
    };
  },
});

const PG_REFUSALS = new Set(["22023", "42501", "23505", "23503", "P0002"]);

export const proposeCoaRule = defineTool({
  name: "propose_coa_rule",
  title: "Propose a chart-of-accounts rule",
  description:
    "Propose a mapping rule for one of your clients, for the preparer to accept or reject: what it matches (party = a supplier or customer's TIN or exact name; party_contains = words in their name, at least 3 letters; document_kind = sales_invoice, purchase_receipt, bir_2307_received or bir_2307_issued; atc = a withholding ATC like WC158), the account code from the client's chart, and the reason in plain words (e.g. \"gross of commission; commission goes to 6150\"). Propose only what past entries or a meeting show. It stays proposed until a person accepts it; it never changes or posts an entry. Needs Full books access.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    match_kind: z.enum(Object.keys(COA_MATCH_KINDS) as [CoaMatchKind, ...CoaMatchKind[]]).describe("What the rule matches"),
    match_value: z.string().trim().min(1).max(200).describe("The TIN or name, words in the name, the document type or the ATC"),
    account_code: z.string().trim().min(1).max(20).describe("The account code from the client's chart"),
    reason: z.string().trim().min(10, "Give the rule's reason for the preparer.").max(2000).describe("Why: the pattern in past entries or what was agreed"),
    priority: z.number().int().min(1).max(999).default(100).describe("1 is applied first"),
    source: z.enum(["ai_pattern", "meeting"]).default("ai_pattern").describe("A pattern in past entries, or a meeting"),
    meeting_id: z.string().uuid().optional().describe("The meeting it came from, when source is meeting"),
  }),
  employees: RULE_EMPLOYEES,
  effect: "draft",
  async run({ db, caller, noteClient }, input) {
    fullBooks(caller.booksLevel);
    const found = await findClient(db, input.client);
    if (!found) throw notYours(input.client);
    noteClient(found.id);
    if (input.match_kind === "document_kind" && !(COA_RULE_DOC_TYPES as string[]).includes(input.match_value.toLowerCase())) {
      throw new ToolRefusal(`A document-type rule names one of: ${COA_RULE_DOC_TYPES.join(", ")}.`);
    }
    if (input.source === "meeting") {
      // The meeting must be one of this client's that the AI employee can read (accepted, or its own draft).
      if (!input.meeting_id) throw new ToolRefusal("A rule from a meeting names the meeting (meeting_id, from client_meetings).");
      const { rows: m } = await db.query(`select 1 from public.meetings where id = $1 and client_id = $2`, [input.meeting_id, found.id]);
      if (!m[0]) throw new ToolRefusal(`No meeting ${input.meeting_id} you can read for ${found.name}.`);
    }
    const { rows: acct } = await db.query<{ id: string; code: string; name: string; active: boolean }>(
      `select id, code, name, active from public.ledger_accounts where client_id = $1 and upper(code) = upper($2) limit 1`,
      [found.id, input.account_code],
    );
    if (!acct[0]) throw new ToolRefusal(`No account ${input.account_code} in ${found.name}'s chart.`);
    if (!acct[0].active) throw new ToolRefusal(`Account ${acct[0].code} ${acct[0].name} is inactive.`);
    try {
      const { rows } = await db.query<{ id: string; status: string; match_value: string }>(
        `select id, status, match_value from public.ai_propose_coa_rule($1, $2, $3, $4, $5, $6, $7, $8)`,
        [found.id, input.match_kind, input.match_value, acct[0].id, input.reason, input.priority, input.source, input.meeting_id ?? null],
      );
      const r = rows[0];
      return {
        saved: true,
        rule_id: r.id,
        status: r.status,
        for_preparer: `${matchText({ match_kind: input.match_kind, match_value: r.match_value })} → ${acct[0].code} ${acct[0].name} — ${input.reason}`,
        next: "The client's preparer, reviewer or the Owner accepts or rejects it in the client's chart of accounts.",
      };
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code && PG_REFUSALS.has(code)) throw new ToolRefusal((e as Error).message);
      throw e;
    }
  },
});
