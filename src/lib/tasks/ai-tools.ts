/**
 * Taskman's connector tools: the Owner's task assistant (Owner-only desk in Cowork).
 *
 * The one written exception to "AI employees only draft" (AGENTS.md "AI employees"):
 * add_task, update_task and set_task_status write staff tasks directly. Each is called
 * only after the Owner approved that exact task in the Cowork chat, and Cowork itself asks
 * the Owner before every call (the desk sets these tools to "Ask every time"). Nothing but
 * staff tasks is written; the rules are in the database (migration
 * 20270113000001_ai_taskman.sql): the client must be one Taskman may read, the person must
 * work on it, and Taskman changes only tasks it created or the Owner's own, never a
 * billable job or one in review.
 */
import { z } from "zod";
import { clientRef, findClient, notYours } from "@/lib/clients/ai-tools";
import { defineTool, ToolRefusal } from "@/lib/mcp/tool";
import type { Queryable } from "@/lib/mcp/types";

const TASKMAN = ["taskman"] as const;
const APPROVED = "Only call after the Owner approved this exact task in the chat (show it as a draft first and wait for the Owner's go).";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const staffId = z.string().regex(UUID, "Give the person's id from find_staff.");
const taskId = z.string().regex(UUID, "Give the task's id from list_tasks.");
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const month = z.string().regex(/^\d{4}-\d{2}-01$/, "Use the first of the month, YYYY-MM-01.");
const priority = z.enum(["low", "normal", "high"]);

/** The database's own refusals (who may, which client, which task) come back as refusals, not errors. */
const REFUSAL_CODES = new Set(["42501", "22023", "P0002", "23514", "23505"]);

export async function asRefusal<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code && REFUSAL_CODES.has(err.code)) throw new ToolRefusal(err.message ?? "Refused");
    throw e;
  }
}

interface TaskRow extends Record<string, unknown> {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  stage: string;
  priority: string;
  due_date: string | null;
  period_month: string | null;
  assignee_id: string;
  assignee: string;
  client_id: string | null;
  client_code: string | null;
  client_name: string | null;
  job: string | null;
  created_by_taskman: boolean;
  href: string;
}

const TASK_COLUMNS = `id, title, notes, status, stage, priority, due_date::text, period_month::text, assignee_id, assignee,
  client_id, client_code, client_name, job, created_by_taskman, href`;

async function resolveClient(db: Queryable, ref: string | undefined, noteClient: (id: string) => void): Promise<string | null> {
  if (!ref) return null;
  const found = await findClient(db, ref);
  if (!found) throw notYours(ref);
  noteClient(found.id);
  return found.id;
}

async function openTask(db: Queryable, id: string): Promise<TaskRow> {
  const { rows } = await db.query<TaskRow>(`select ${TASK_COLUMNS} from public.ai_tasks(null, null, 'open', null, 300) where id = $1`, [id]);
  if (!rows[0]) throw new ToolRefusal("No open task with that id among the firm's tasks.");
  return rows[0];
}

export const findStaff = defineTool({
  name: "find_staff",
  title: "Find staff",
  description: "The firm's active staff a task can be given to (the Owner first): id, name, role and how many clients each works on. Optionally filtered by part of the name. Use the id in add_task.",
  input: z.object({ name: z.string().trim().max(80).optional().describe("Part of the person's name") }),
  employees: TASKMAN,
  effect: "read",
  async run({ db }, { name }) {
    const { rows } = await db.query(
      `select user_id as id, full_name as name, role, is_owner_for_taskman as is_owner, client_count
       from public.ai_staff_directory() where $1::text is null or full_name ilike '%' || $1 || '%'`,
      [name || null],
    );
    return { staff: rows };
  },
});

export const listTasks = defineTool({
  name: "list_tasks",
  title: "List tasks",
  description: "The firm's staff tasks, earliest due first: what, who, which client and month, due date, priority, stage, and whether Taskman created it. Filter by person (id from find_staff), client (id or code), status (open by default) and due on or before a date.",
  input: z.object({
    assignee: staffId.optional().describe("Only this person's tasks"),
    client: clientRef.optional().describe("Only this client's tasks (id or code)"),
    status: z.enum(["open", "done", "cancelled", "any"]).default("open"),
    due_before: isoDay.optional().describe("Due on or before this day"),
    limit: z.number().int().min(1).max(300).default(100),
  }),
  employees: TASKMAN,
  effect: "read",
  async run({ db, noteClient }, { assignee, client, status, due_before, limit }) {
    const clientId = await resolveClient(db, client, noteClient);
    const { rows } = await db.query<TaskRow>(
      `select ${TASK_COLUMNS} from public.ai_tasks($1, $2, $3, $4::date, $5)`,
      [assignee ?? null, clientId, status === "any" ? null : status, due_before ?? null, limit],
    );
    return { tasks: rows, count: rows.length };
  },
});

export const addTask = defineTool({
  name: "add_task",
  title: "Add a task",
  description: `Create a staff task in TalloCPA OS for the Owner or a staff member (id from find_staff), optionally for a client (id or code) and month, with a due date, priority and notes. The person is notified. The client must be one the person works on. ${APPROVED}`,
  input: z.object({
    title: z.string().trim().min(3).max(200).describe("What needs doing"),
    assignee: staffId.describe("Who does it (id from find_staff; the Owner's own id for the Owner)"),
    client: clientRef.optional().describe("The client it is for (id or code)"),
    month: month.optional().describe("The month it is for, YYYY-MM-01 (needs a client)"),
    due: isoDay.optional().describe("Due date, YYYY-MM-DD"),
    priority: priority.default("normal"),
    notes: z.string().trim().max(3500).optional().describe("Details for the person"),
  }),
  employees: TASKMAN,
  effect: "write",
  async run({ db, noteClient }, { title, assignee, client, month, due, priority, notes }) {
    const clientId = await resolveClient(db, client, noteClient);
    const { rows } = await asRefusal(() =>
      db.query<{ id: string; title: string }>(`select id, title from public.ai_task_create($1, $2, $3::date, $4, $5, $6, $7::date)`, [
        title,
        assignee,
        due ?? null,
        priority,
        notes ?? null,
        clientId,
        month ?? null,
      ]),
    );
    const t = (await openTask(db, rows[0].id)) as TaskRow;
    return { created: true, task: t, link: t.href };
  },
});

export const updateTask = defineTool({
  name: "update_task",
  title: "Change a task",
  description: `Change an open task Taskman created or one of the Owner's own: what, who, due date, priority, month or notes (only the fields you give change). Not a billable job, and not one waiting on the client or the reviewer. ${APPROVED}`,
  input: z.object({
    task: taskId,
    title: z.string().trim().min(3).max(200).optional(),
    assignee: staffId.optional().describe("Give it to someone else (id from find_staff)"),
    due: isoDay.nullable().optional().describe("New due date, or null to clear it"),
    priority: priority.optional(),
    month: month.nullable().optional().describe("The month, YYYY-MM-01, or null to clear it"),
    notes: z.string().trim().max(3500).nullable().optional().describe("Replaces the notes"),
  }),
  employees: TASKMAN,
  effect: "write",
  async run({ db, noteClient }, input) {
    const t = await openTask(db, input.task);
    if (t.client_id) noteClient(t.client_id);
    const pick = <K extends keyof typeof input>(k: K, current: unknown) => (input[k] === undefined ? current : input[k]);
    await asRefusal(() =>
      db.query(`select id from public.ai_task_update($1, $2, $3, $4::date, $5, $6, $7::date)`, [
        t.id,
        pick("title", t.title),
        pick("assignee", t.assignee_id),
        pick("due", t.due_date),
        pick("priority", t.priority),
        pick("notes", t.notes),
        pick("month", t.period_month),
      ]),
    );
    const after = await openTask(db, t.id);
    return { changed: true, task: after, link: after.href };
  },
});

export const setTaskStatus = defineTool({
  name: "set_task_status",
  title: "Mark a task done or cancelled",
  description: `Mark an open task done or cancelled, with an optional note: only a task Taskman created or one of the Owner's own, never a billable job (a person does that in the app, because it bills the client) or one waiting on the client or the reviewer. ${APPROVED}`,
  input: z.object({
    task: taskId,
    status: z.enum(["done", "cancelled"]),
    note: z.string().trim().max(1000).optional().describe("Why, for the record"),
  }),
  employees: TASKMAN,
  effect: "write",
  async run({ db, noteClient }, { task, status, note }) {
    const t = await openTask(db, task);
    if (t.client_id) noteClient(t.client_id);
    const { rows } = await asRefusal(() =>
      db.query<{ id: string; status: string }>(`select id, status from public.ai_task_set_status($1, $2, $3)`, [t.id, status, note ?? null]),
    );
    return { task: { id: rows[0].id, title: t.title, status: rows[0].status }, link: t.href };
  },
});
