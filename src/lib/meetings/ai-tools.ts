/**
 * The Meeting Secretary's connector tools (docs/SECOND-MEMORY.md §3, §7, §8, §13.2;
 * migration 20270117000001_meetings.sql). It structures a pasted TwinMind summary or
 * staff minutes into the §7 minutes and saves them as a DRAFT on a client that already
 * exists (public.ai_save_meeting_draft), and drafts Client Brief updates
 * (public.ai_save_client_brief_draft). The Owner or the client's assigned staff accept,
 * edit or reject every draft; accepting is what creates tasks and client requests.
 *
 * Scope rule (§3, Q87): nothing about liquidation, rehabilitation or receivership is
 * drafted. The database flags such text on every write and, while the Owner has not
 * cleared it, keeps only the text: the minutes stay empty.
 *
 * Every tool starts ungranted. `client_meetings` is also for the AI employees §13.1 says
 * read minutes; row-level security shows each one its clients' accepted meetings and the
 * drafts it prepared itself.
 */
import { z } from "zod";
import { BRIEF_SECTION_MAX, BRIEF_SECTIONS, type BriefKey } from "@/lib/clients/brief";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import { actionItemsFromRow, BECOMES, CONSENTS, LIMITS, type Becomes, type Consent } from "./minutes";

export const MEETING_SECRETARY = ["meeting_secretary"] as const;

/** Who reads minutes (§13.1): the Secretary, and the client-data employees that work from them. */
export const MEETING_READERS = ["meeting_secretary", "chief_of_staff", "onboarding_officer", "pre_review_assistant", "annual_reviewer", "fs_preparer"] as const;

const PG_REFUSALS = new Set(["22023", "42501", "P0002"]);
const refuseFromDb = (e: unknown): never => {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  if (PG_REFUSALS.has(code)) throw new ToolRefusal((e as Error).message);
  throw e;
};

const isoDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const field = (what: string) => z.string().trim().max(LIMITS.field).default("").describe(what);

/** One action item, as the §7 template asks: who · what · by when, and what it becomes on acceptance. */
export const actionItemInput = z.strictObject({
  who: z.string().trim().max(LIMITS.who).default("").describe("Who does it, as said in the meeting (a staff member, 'client', 'Owner'); empty if not said"),
  what: z.string().trim().min(1, "Say what the action item is.").max(LIMITS.what).describe("What is to be done"),
  due_on: isoDate.optional().describe("By when, YYYY-MM-DD, only when a date was said"),
  becomes: z.enum(BECOMES as unknown as [Becomes, ...Becomes[]]).default("none").describe("task = work for staff; request = something the client must send or do; none = just noted"),
});

/** The §7 minutes. Keys left out stay empty; never invent figures or dates. */
export const minutesInput = z.strictObject({
  purpose: field("Purpose of the meeting"),
  client_asked: field("What the client asked / wants"),
  decisions: field("Decisions made"),
  action_items: z.array(actionItemInput).max(LIMITS.items).default([]).describe("Action items (who · what · by when)"),
  new_information: field("New information about the client: business, people, accounts, tax"),
  documents_noted: field("Documents received / to follow"),
});

export const saveMeetingMinutes = defineTool({
  name: "save_meeting_minutes",
  title: "Save meeting minutes as a draft",
  description:
    "Save the minutes of a meeting with one of your clients as a DRAFT on that client, for the Owner or the client's assigned staff to accept, edit or reject. Give the text you drafted from (the pasted TwinMind summary or staff minutes) and the minutes on the standard template: purpose, what the client asked, decisions, action items (who · what · by when, and whether each becomes a staff task, a client request or nothing), new information about the client, documents received or to follow, and the recording consent. Only what the text says: never invent figures, names or dates. Accepting creates the tasks and requests; you never do. To redraft your own draft, pass its meeting_id. SCOPE RULE: never draft minutes for liquidation, rehabilitation or receivership work (court, receiver, creditors, rehabilitation plan). If the text mentions it, flag it to the Owner instead: the app keeps only the text, the minutes stay empty, and the Owner decides. A meeting that mixes both is flagged, never split.",
  input: z.object({
    client: clientRef.describe("The client's id or code (from list_my_clients); never guess"),
    held_on: isoDate.describe("The date of the meeting, YYYY-MM-DD"),
    title: z.string().trim().min(1, "Give the meeting a title.").max(LIMITS.title).describe("A short title, e.g. 'Kickoff with Mr. Tan'"),
    attendees: z.string().trim().max(LIMITS.attendees).default("").describe("Who attended, as named in the text"),
    source: z.enum(["twinmind_summary", "staff_minutes"]).default("twinmind_summary").describe("twinmind_summary (pasted by the Owner) or staff_minutes"),
    source_text: z.string().trim().min(1, "Give the text the minutes were drafted from.").max(LIMITS.sourceText).describe("The text exactly as pasted"),
    minutes: minutesInput.describe("The structured minutes (§7 template)"),
    recording_consent: z.enum(CONSENTS as unknown as [Consent, ...Consent[]]).default("not_recorded").describe("not_recorded (no recording used), yes (recorded with the client's consent) or no (recorded, consent not given)"),
    meeting_id: z.string().uuid().optional().describe("Your own draft to redraft"),
  }),
  employees: MEETING_SECRETARY,
  effect: "draft",
  async run({ db, noteClient, today }, i) {
    if (i.held_on > today) throw new ToolRefusal(`The meeting date ${i.held_on} is in the future; check it with the Owner.`);
    const found = await findClient(db, i.client);
    if (!found) throw notYours(i.client);
    noteClient(found.id);
    let row: { id: string; status: string; court_flag: boolean; court_flag_reason: string | null; cleared_at: Date | null; action_items: unknown; purpose: string };
    try {
      const { rows } = await db.query<typeof row>(
        `select id, status, court_flag, court_flag_reason, cleared_at, action_items, purpose
         from public.ai_save_meeting_draft($1, $2::date, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
        [found.id, i.held_on, i.title, i.attendees, i.source, i.source_text, JSON.stringify(i.minutes), i.recording_consent, i.meeting_id ?? null],
      );
      row = rows[0];
    } catch (e) {
      return refuseFromDb(e);
    }
    const held = row.court_flag && !row.cleared_at;
    return {
      saved: true,
      meeting_id: row.id,
      client: { code: found.code, name: found.name },
      status: row.status,
      court_flag: row.court_flag,
      court_flag_reason: row.court_flag_reason,
      minutes_saved: !held,
      action_items: held ? 0 : actionItemsFromRow(row.action_items).length,
      where: `Client ${found.code} → Meetings → ${i.title} (/app/clients/${found.id}/meetings/${row.id})`,
      next: held
        ? `Flagged to the Owner (${row.court_flag_reason}): the text may concern court-appointed work, which stays outside TalloCPA OS. Only the text was kept; no minutes were drafted. Tell the Owner, and do not redraft it unless the Owner clears the flag.`
        : "A draft for the Owner or the client's assigned staff to accept, edit or reject. Accepting creates the tasks and client requests.",
    };
  },
});

export const clientMeetings = defineTool({
  name: "client_meetings",
  title: "Read a client's meetings",
  description:
    "One of your clients' meetings, newest first: the accepted minutes (purpose, what the client asked, decisions, action items with what each became, new information, documents) and any drafts you prepared yourself, with their status and whether a draft is flagged for the Owner (court-appointed work). Give meeting_id to read one meeting in full, with the text it was drafted from. Minutes are internal: never quote them to a client.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    meeting_id: z.string().uuid().optional().describe("One meeting to read in full"),
    since: isoDate.optional().describe("Only meetings held on or after this date"),
    limit: z.number().int().min(1).max(50).default(20).describe("At most this many meetings"),
  }),
  employees: MEETING_READERS,
  effect: "read",
  async run({ db, caller, noteClient }, { client, meeting_id, since, limit }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const { rows } = await db.query<{
      id: string; held_on: string; title: string; attendees: string; source: string; status: string; mine: boolean;
      purpose: string; client_asked: string; decisions: string; action_items: unknown; new_information: string; documents_noted: string;
      recording_consent: string; court_flag: boolean; court_flag_reason: string | null; cleared: boolean; accepted_at: Date | null; source_text: string | null;
    }>(
      `select id, held_on::text as held_on, title, attendees, source, status, (prepared_by_ai = $5) as mine,
              purpose, client_asked, decisions, action_items, new_information, documents_noted, recording_consent,
              court_flag, court_flag_reason, (cleared_at is not null) as cleared, accepted_at,
              case when $2::uuid is not null then source_text end as source_text
       from public.meetings
       where client_id = $1 and ($2::uuid is null or id = $2) and ($3::date is null or held_on >= $3::date)
       order by held_on desc, created_at desc
       limit $4`,
      [found.id, meeting_id ?? null, since ?? null, limit, caller.userId],
    );
    if (meeting_id && !rows[0]) throw new ToolRefusal(`No meeting ${meeting_id} you can read for ${found.name}.`);
    return {
      client: { code: found.code, name: found.name },
      meetings: rows.map((m) => ({
        id: m.id,
        held_on: m.held_on,
        title: m.title,
        attendees: m.attendees || null,
        source: m.source,
        status: m.status === "draft" ? (m.mine ? "your draft, waiting for staff" : "draft") : m.status,
        flagged_for_owner: m.court_flag && !m.cleared ? m.court_flag_reason : null,
        purpose: m.purpose,
        client_asked: m.client_asked,
        decisions: m.decisions,
        action_items: actionItemsFromRow(m.action_items).map((a) => ({
          who: a.who || null,
          what: a.what,
          due_on: a.due_on ?? null,
          becomes: a.becomes,
          ...(m.status === "accepted" && a.becomes !== "none" ? { created: Boolean(a.created_id) } : {}),
        })),
        new_information: m.new_information,
        documents_noted: m.documents_noted,
        recording_consent: m.recording_consent,
        ...(m.source_text !== null ? { source_text: m.source_text } : {}),
      })),
      note: rows.length ? "Accepted minutes are the record; drafts are not yet accepted." : "No meetings you can read for this client.",
    };
  },
});

const sectionKeys = BRIEF_SECTIONS.map((s) => s.key) as [BriefKey, ...BriefKey[]];
const briefSections = z
  .strictObject(
    Object.fromEntries(BRIEF_SECTIONS.map((s) => [s.key, z.string().trim().min(1).max(BRIEF_SECTION_MAX).optional().describe(`${s.title}: ${s.hint}`)])) as Record<BriefKey, z.ZodOptional<z.ZodString>>,
  )
  .refine((o) => sectionKeys.some((k) => o[k] !== undefined), "Draft at least one section.");

export const draftClientBrief = defineTool({
  name: "draft_client_brief",
  title: "Draft a Client Brief update",
  description:
    "Propose a redraft of one of your clients' Client Brief, for the client's assigned staff or the Owner to accept or reject. Give only the sections you would change, each as its full new text (sections left out keep their text): wants (what they want from us), business, working_with_us, coa_notes (chart of accounts notes), tax_notes (tax profile notes), watch_outs, decisions (decisions log, with the meeting date). Read client_brief first and keep what is still true. Only facts from accepted minutes or the client's records: leave a section out rather than guess. A newer draft replaces one still waiting. Nothing changes in the brief until a person accepts.",
  input: z.object({
    client: clientRef.describe("The client's id or code"),
    sections: briefSections.describe("The sections to change, each its full new text"),
    note: z.string().trim().max(2000).optional().describe("For the reviewer: where it comes from (e.g. 'From the minutes of 2026-11-12 and 2026-11-26')"),
  }),
  employees: MEETING_SECRETARY,
  effect: "draft",
  async run({ db, noteClient }, { client, sections, note }) {
    const found = await findClient(db, client);
    if (!found) throw notYours(client);
    noteClient(found.id);
    const drafted = Object.fromEntries(Object.entries(sections).filter(([, v]) => v !== undefined));
    try {
      const { rows } = await db.query<{ draft_status: string; version: number }>(
        `select draft_status, version from public.ai_save_client_brief_draft($1, $2::jsonb, $3)`,
        [found.id, JSON.stringify(drafted), note ?? null],
      );
      return {
        saved: true,
        client: { code: found.code, name: found.name },
        status: rows[0].draft_status,
        sections: Object.keys(drafted),
        based_on_version: rows[0].version,
        where: `Client ${found.code} → Brief (/app/clients/${found.id}/brief)`,
        next: "Waiting for the client's assigned staff or the Owner to accept or reject it.",
      };
    } catch (e) {
      return refuseFromDb(e);
    }
  },
});
