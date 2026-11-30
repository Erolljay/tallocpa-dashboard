/**
 * Meeting minutes (docs/SECOND-MEMORY.md §7): the standard template, the labels, and
 * the parsing of action items and of minutes typed on the template. Pure: no database,
 * no React. Migration 20270117000001_meetings.sql holds the same limits.
 */
import { parsePrintedDate } from "@/lib/ocr/dates";

/** The template for staff minutes, as §7 prints it (also on the Add page and in the Firm Wiki). */
export const MINUTES_TEMPLATE = `Client:            Date:            Attendees:
Purpose of meeting:
What the client asked / wants:
Decisions made:
Action items (who · what · by when):
New information about the client (business, people, accounts, tax):
Documents received / to follow:`;

export const MEETING_SOURCES = ["twinmind_summary", "staff_minutes", "upload"] as const;
export type MeetingSource = (typeof MEETING_SOURCES)[number];
export const SOURCE_LABEL: Record<MeetingSource, string> = {
  twinmind_summary: "TwinMind summary",
  staff_minutes: "Staff minutes",
  upload: "Upload (PDF or photo)",
};

export const CONSENTS = ["not_recorded", "yes", "no"] as const;
export type Consent = (typeof CONSENTS)[number];
export const CONSENT_LABEL: Record<Consent, string> = {
  not_recorded: "Not recorded (no recording used)",
  yes: "Recorded, with the client's consent",
  no: "Recorded, consent not given",
};

export const MEETING_STATUSES = ["draft", "accepted", "rejected"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];
export const STATUS_LABEL: Record<MeetingStatus, string> = { draft: "Draft", accepted: "Accepted", rejected: "Rejected" };
export const STATUS_TONE = { draft: "waiting", accepted: "done", rejected: "neutral" } as const satisfies Record<MeetingStatus, string>;

/** The structured minutes' text fields, in template order. Keys are the meetings columns. */
export const MINUTES_FIELDS = [
  { key: "purpose", title: "Purpose of meeting" },
  { key: "client_asked", title: "What the client asked / wants" },
  { key: "decisions", title: "Decisions made" },
  { key: "new_information", title: "New information about the client", hint: "Business, people, accounts, tax." },
  { key: "documents_noted", title: "Documents received / to follow" },
] as const;
export type MinutesKey = (typeof MINUTES_FIELDS)[number]["key"];

export const BECOMES = ["none", "task", "request"] as const;
export type Becomes = (typeof BECOMES)[number];
export const BECOMES_LABEL: Record<Becomes, string> = { none: "Nothing", task: "Staff task", request: "Client request" };

export interface ActionItem {
  who: string;
  /** The person on staff a task is given to (a task only); empty for the one accepting. */
  who_user_id?: string;
  what: string;
  /** YYYY-MM-DD. */
  due_on?: string;
  becomes: Becomes;
  /** The task or request created on acceptance. */
  created_id?: string;
}

export interface Minutes {
  purpose: string;
  client_asked: string;
  decisions: string;
  new_information: string;
  documents_noted: string;
  action_items: ActionItem[];
}

export const EMPTY_MINUTES: Minutes = { purpose: "", client_asked: "", decisions: "", new_information: "", documents_noted: "", action_items: [] };

/** What the minutes form starts from: empty for a new meeting, the draft's fields to edit one. */
export interface MeetingInitial {
  held_on: string;
  title: string;
  attendees: string;
  source_text: string;
  recording_consent: Consent;
  minutes: Minutes;
}

export const emptyMeeting = (today: string): MeetingInitial => ({ held_on: today, title: "", attendees: "", source_text: "", recording_consent: "not_recorded", minutes: EMPTY_MINUTES });

/** The database's limits. */
export const LIMITS = { title: 200, attendees: 2000, sourceText: 60000, field: 20000, what: 500, who: 200, items: 50 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isBecomes = (v: unknown): v is Becomes => typeof v === "string" && (BECOMES as readonly string[]).includes(v);

/** Action items from a stored row (jsonb), tolerant of anything odd. */
export function actionItemsFromRow(v: unknown): ActionItem[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    const what = typeof o.what === "string" ? o.what : "";
    if (!what) return [];
    return [{
      who: typeof o.who === "string" ? o.who : "",
      ...(typeof o.who_user_id === "string" ? { who_user_id: o.who_user_id } : {}),
      what,
      ...(typeof o.due_on === "string" ? { due_on: o.due_on } : {}),
      becomes: isBecomes(o.becomes) ? o.becomes : "none",
      ...(typeof o.created_id === "string" ? { created_id: o.created_id } : {}),
    }];
  });
}

/**
 * The action-item rows posted by the minutes form (item_who, item_who_user, item_what,
 * item_due, item_becomes; one value per row). Rows with no "what" are dropped.
 */
export function actionItemsFromForm(form: FormData): { items: ActionItem[] } | { error: string } {
  const col = (k: string) => form.getAll(k).map((v) => (typeof v === "string" ? v : ""));
  const who = col("item_who");
  const whoUser = col("item_who_user");
  const what = col("item_what");
  const due = col("item_due");
  const becomes = col("item_becomes");
  const items: ActionItem[] = [];
  for (let i = 0; i < what.length; i++) {
    const w = what[i].trim();
    if (!w) continue;
    if (w.length > LIMITS.what) return { error: `Action item ${items.length + 1} is too long (${LIMITS.what} characters at most).` };
    const person = (who[i] ?? "").trim();
    if (person.length > LIMITS.who) return { error: `Who, on action item ${items.length + 1}, is too long.` };
    const d = (due[i] ?? "").trim();
    if (d && !ISO.test(d)) return { error: `Check the date of action item ${items.length + 1}.` };
    const b = becomes[i];
    const user = (whoUser[i] ?? "").trim();
    items.push({
      who: person,
      ...(user && UUID.test(user) ? { who_user_id: user } : {}),
      what: w,
      ...(d ? { due_on: d } : {}),
      becomes: isBecomes(b) ? b : "none",
    });
  }
  if (items.length > LIMITS.items) return { error: `At most ${LIMITS.items} action items.` };
  return { items };
}

/**
 * One action-item line as the template asks for it: "who · what · by when". The parts may
 * be split by "·", "|", " - " or ";". A last part that reads as a date ("by Dec 5, 2026",
 * "12/05/2026", "2026-12-05") is the due date; a lone part is the what. A leading bullet
 * or number is dropped. Returns null for an empty line.
 */
export function parseActionItemLine(line: string): ActionItem | null {
  const s = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
  if (!s) return null;
  const parts = s.split(/\s*[·|;]\s*|\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  let due: string | undefined;
  const last = parts[parts.length - 1];
  const asDate = parsePrintedDate(last.replace(/^(by|due|on|before)\s+/i, ""));
  if (parts.length > 1 && asDate) {
    due = asDate;
    parts.pop();
  }
  const [who, ...rest] = parts.length > 1 ? parts : ["", ...parts];
  const what = rest.join(" · ").slice(0, LIMITS.what);
  if (!what) return null;
  return { who: who.slice(0, LIMITS.who), what, ...(due ? { due_on: due } : {}), becomes: "none" };
}

/** The template's headings, matched loosely at the start of a line, with the field each fills. */
const HEADINGS: { re: RegExp; key: MinutesKey | "action_items" | "attendees" | "skip" }[] = [
  { re: /^purpose(?:\s+of\s+(?:the\s+)?meeting)?\s*:/i, key: "purpose" },
  { re: /^what\s+the\s+client\s+(?:asked|wants)(?:\s*\/\s*wants)?\s*:/i, key: "client_asked" },
  { re: /^decisions?(?:\s+made)?\s*:/i, key: "decisions" },
  { re: /^action\s+items?(?:\s*\([^)]*\))?\s*:/i, key: "action_items" },
  { re: /^new\s+information(?:\s+about\s+the\s+client)?(?:\s*\([^)]*\))?\s*:/i, key: "new_information" },
  { re: /^documents?\s+received(?:\s*\/\s*to\s+follow)?\s*:/i, key: "documents_noted" },
  { re: /^attendees\s*:/i, key: "attendees" },
];

/**
 * Minutes typed on the §7 template → the structured fields (and the attendees, when the
 * first line names them). Text before the first heading is ignored; a heading with
 * nothing under it stays empty. Returns null when no heading of the template is found,
 * so free text (a TwinMind summary) is left for a person or the Meeting Secretary.
 */
export function parseTemplateMinutes(text: string): (Minutes & { attendees: string }) | null {
  const out: Record<string, string[]> = {};
  let current: string | null = null;
  let found = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    // The first line: "Client: …   Date: …   Attendees: …".
    const att = line.match(/attendees\s*:\s*(.*)$/i);
    if (att && /^client\s*:/i.test(line)) {
      (out.attendees ??= []).push(att[1].trim());
      found = true;
      current = null;
      continue;
    }
    const h = HEADINGS.find((x) => x.re.test(line));
    if (h) {
      found = true;
      current = h.key;
      const restOfLine = line.replace(h.re, "").trim();
      if (restOfLine) (out[current] ??= []).push(restOfLine);
      continue;
    }
    if (current) (out[current] ??= []).push(raw.trimEnd());
  }
  if (!found) return null;
  const block = (k: string) => (out[k] ?? []).join("\n").replace(/^\s*\n|\s+$/g, "").slice(0, LIMITS.field);
  const items = (out.action_items ?? []).map(parseActionItemLine).filter((x): x is ActionItem => x !== null).slice(0, LIMITS.items);
  return {
    purpose: block("purpose"),
    client_asked: block("client_asked"),
    decisions: block("decisions"),
    new_information: block("new_information"),
    documents_noted: block("documents_noted"),
    action_items: items,
    attendees: block("attendees").slice(0, LIMITS.attendees),
  };
}

/** The minutes as the database functions take them (p_minutes). */
export function minutesPayload(m: Minutes): Record<string, unknown> {
  return {
    purpose: m.purpose,
    client_asked: m.client_asked,
    decisions: m.decisions,
    new_information: m.new_information,
    documents_noted: m.documents_noted,
    action_items: m.action_items.map((a) => {
      const rest = { ...a };
      delete rest.created_id;
      return rest;
    }),
  };
}

/** The minutes' text fields posted by the form, trimmed; too long → error. */
export function minutesFromForm(form: FormData): { minutes: Minutes } | { error: string } {
  const items = actionItemsFromForm(form);
  if ("error" in items) return items;
  const m: Minutes = { ...EMPTY_MINUTES, action_items: items.items };
  for (const f of MINUTES_FIELDS) {
    const v = String(form.get(f.key) ?? "").replace(/\r\n?/g, "\n").replace(/^\s*\n|\s+$/g, "");
    if (v.length > LIMITS.field) return { error: `${f.title} is too long (${LIMITS.field.toLocaleString("en-PH")} characters at most).` };
    m[f.key] = v;
  }
  return { minutes: m };
}
