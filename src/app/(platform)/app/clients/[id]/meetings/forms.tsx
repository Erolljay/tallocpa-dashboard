"use client";

import { createClient } from "@supabase/supabase-js";
import { RiAddLine, RiCheckboxCircleLine, RiDeleteBinLine, RiFileUploadLine, RiLoader4Line } from "@remixicon/react";
import { useActionState, useMemo, useRef, useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { ScrollFade, useScrollFade } from "@/components/foundations/scroll-fade/scroll-fade";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { shrinkImage } from "@/lib/documents/shrink";
import {
  BECOMES,
  BECOMES_LABEL,
  CONSENT_LABEL,
  CONSENTS,
  LIMITS,
  MINUTES_FIELDS,
  parseTemplateMinutes,
  type ActionItem,
  type Becomes,
  type MeetingInitial,
} from "@/lib/meetings/minutes";
import { COURT_FLAG_BANNER, scopeTerms } from "@/lib/meetings/scope";
import {
  acceptMeetingAction,
  addMeetingAction,
  clearCourtFlagAction,
  finishMeetingUpload,
  rejectMeetingAction,
  rereadMeetingAction,
  startMeetingUpload,
  updateMeetingAction,
  type MeetingState,
} from "./actions";

export interface StaffOption {
  id: string;
  name: string;
}


type Mode = "paste" | "upload";
type Row = ActionItem & { key: number };

function Result({ state }: { state: MeetingState }) {
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  if (state.ok) return <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>;
  return null;
}

/** The action items: who · what · by when, and whether each becomes a staff task or a client request. */
function ActionItemsEditor({ rows, setRows, staff, disabled }: { rows: Row[]; setRows: (f: (r: Row[]) => Row[]) => void; staff: StaffOption[]; disabled?: boolean }) {
  const next = useRef(rows.length + 1);
  const set = (key: number, patch: Partial<ActionItem>) => setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1.5 text-body-medium text-text-primary">Action items (who · what · by when)</legend>
      {rows.length === 0 && <p className="text-body-regular text-text-secondary">None yet.</p>}
      <ol className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.key} className="grid gap-2 rounded-xl border border-separator-border p-3 sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)_minmax(0,9rem)]">
            <Field label="Who" htmlFor={`item-who-${r.key}`}>
              <Input id={`item-who-${r.key}`} name="item_who" value={r.who} maxLength={LIMITS.who} onChange={(e) => set(r.key, { who: e.target.value })} disabled={disabled} />
            </Field>
            <Field label="What" htmlFor={`item-what-${r.key}`}>
              <Input id={`item-what-${r.key}`} name="item_what" value={r.what} maxLength={LIMITS.what} onChange={(e) => set(r.key, { what: e.target.value })} disabled={disabled} />
            </Field>
            <Field label="By when" htmlFor={`item-due-${r.key}`}>
              <Input id={`item-due-${r.key}`} name="item_due" type="date" value={r.due_on ?? ""} onChange={(e) => set(r.key, { due_on: e.target.value || undefined })} disabled={disabled} />
            </Field>
            <Field label="On acceptance, becomes" htmlFor={`item-becomes-${r.key}`}>
              <Select id={`item-becomes-${r.key}`} name="item_becomes" value={r.becomes} onChange={(e) => set(r.key, { becomes: e.target.value as Becomes })} disabled={disabled}>
                {BECOMES.map((b) => <option key={b} value={b}>{BECOMES_LABEL[b]}</option>)}
              </Select>
            </Field>
            <div className={r.becomes === "task" ? "" : "hidden"}>
              <Field label="Task for" htmlFor={`item-user-${r.key}`} hint="Left empty: the person who accepts.">
                <Select id={`item-user-${r.key}`} name="item_who_user" value={r.who_user_id ?? ""} onChange={(e) => set(r.key, { who_user_id: e.target.value || undefined })} disabled={disabled}>
                  <option value="">The person who accepts</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            </div>
            <div className="flex items-end justify-end">
              <Button variant="ghost" size="sm" onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))} disabled={disabled} aria-label={`Remove action item ${i + 1}`}>
                <RiDeleteBinLine aria-hidden className="size-4" /> Remove
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || rows.length >= LIMITS.items}
          onClick={() => setRows((cur) => [...cur, { key: next.current++, who: "", what: "", becomes: "none" }])}
        >
          <RiAddLine aria-hidden className="size-4" /> Add an action item
        </Button>
      </div>
      <p className="text-caption-1-medium text-text-secondary">Tasks and client requests are created only when the meeting is accepted, through the usual Tasks and Requests.</p>
    </fieldset>
  );
}

/** Uploads the PDF or photo as an internal client document; the OCR reads it once the meeting is saved. */
function MinutesUpload({ clientId, onUploaded }: { clientId: string; onUploaded: (id: string | null) => void }) {
  const [state, setState] = useState<{ name: string; status: "sending" | "done" | "failed"; error?: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  async function send(file: File | undefined) {
    if (!file) return;
    onUploaded(null);
    setState({ name: file.name, status: "sending" });
    try {
      const f = await shrinkImage(file);
      const started = await startMeetingUpload(clientId, { fileName: f.name || "minutes.jpg", mimeType: f.type, size: f.size });
      if ("error" in started) throw new Error(started.error);
      const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      }).storage.from("documents");
      const { error } = await storage.uploadToSignedUrl(started.path, started.token, f, { contentType: f.type });
      if (error) throw new Error(error.message);
      const done = await finishMeetingUpload(started.documentId);
      if ("error" in done) throw new Error(done.error);
      onUploaded(started.documentId);
      setState({ name: file.name, status: "done" });
    } catch (e) {
      setState({ name: file.name, status: "failed", error: (e as Error).message });
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button variant="secondary" onClick={() => input.current?.click()} disabled={state?.status === "sending"}>
          <RiFileUploadLine aria-hidden className="size-4" /> Choose a PDF or photo
        </Button>
        <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => send(e.target.files?.[0])} />
      </div>
      {state && (
        <p role="status" className="flex items-center gap-2 text-body-regular text-text-primary">
          {state.status === "sending" ? (
            <RiLoader4Line aria-hidden className="size-4 animate-spin text-foreground-icon-tertiary" />
          ) : state.status === "done" ? (
            <RiCheckboxCircleLine aria-hidden className="size-4 text-status-lime-text" />
          ) : null}
          <span className="min-w-0 truncate">{state.name}</span>
          <span className={state.status === "failed" ? "text-text-error-primary" : "text-text-secondary"}>
            {state.status === "sending" ? "Sending…" : state.status === "done" ? "Received. The text is read once you save." : state.error}
          </span>
        </p>
      )}
      <p className="text-caption-1-medium text-text-secondary">Kept as an internal client document: never shown in the portal. The app&apos;s OCR reads it and the text appears on the meeting.</p>
    </div>
  );
}

/**
 * The minutes form (docs/SECOND-MEMORY.md §7): in "add" mode the source (Paste a TwinMind
 * summary or typed minutes, or Upload a PDF or photo), then the template's fields, the
 * action items and the recording consent. In "edit" mode, a draft's fields.
 */
export function MeetingForm({
  clientId,
  meetingId,
  staff,
  initial,
  mode,
  canEditSource = true,
  scriptId,
}: {
  clientId: string;
  meetingId?: string;
  staff: StaffOption[];
  initial: MeetingInitial;
  mode: "add" | "edit";
  canEditSource?: boolean;
  /** The kick-off agenda that pre-filled the form (Q98): the meeting is linked to it on saving. */
  scriptId?: string;
}) {
  const action = mode === "add" ? addMeetingAction.bind(null, clientId) : updateMeetingAction.bind(null, clientId, meetingId ?? "");
  const [state, formAction, pending] = useActionState(action, {} as MeetingState);
  const [source, setSource] = useState<Mode>("paste");
  const [pasteKind, setPasteKind] = useState<"twinmind_summary" | "staff_minutes">("staff_minutes");
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [sourceText, setSourceText] = useState(initial.source_text);
  const [attendees, setAttendees] = useState(initial.attendees);
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(MINUTES_FIELDS.map((f) => [f.key, initial.minutes[f.key]])));
  const [rows, setRows] = useState<Row[]>(() => initial.minutes.action_items.map((a, i) => ({ ...a, key: i + 1 })));
  const [filled, setFilled] = useState<string | null>(null);
  const e = state.fieldErrors ?? {};

  const allText = [sourceText, attendees, ...Object.values(fields), ...rows.map((r) => `${r.who} ${r.what}`)].join("\n");
  const terms = useMemo(() => scopeTerms(allText), [allText]);

  function fillFromTemplate() {
    const m = parseTemplateMinutes(sourceText);
    if (!m) {
      setFilled("No template headings found. Fill the fields below by hand.");
      return;
    }
    setFields(Object.fromEntries(MINUTES_FIELDS.map((f) => [f.key, m[f.key] || fields[f.key]])));
    if (m.attendees && !attendees) setAttendees(m.attendees);
    if (m.action_items.length) setRows(m.action_items.map((a, i) => ({ ...a, key: 1000 + i })));
    setFilled("Filled from the template. Check each field before saving.");
  }

  const sourceValue = mode === "add" ? (source === "upload" ? "upload" : pasteKind) : undefined;
  return (
    <form action={formAction} className="flex flex-col gap-5">
      {sourceValue && <input type="hidden" name="source" value={sourceValue} readOnly />}
      {documentId && <input type="hidden" name="source_document_id" value={documentId} readOnly />}
      {scriptId && <input type="hidden" name="script_id" value={scriptId} readOnly />}

      <div className="grid gap-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        <Field label="Date of the meeting" htmlFor="held_on" error={e.held_on}>
          <Input id="held_on" name="held_on" type="date" required defaultValue={initial.held_on} aria-invalid={Boolean(e.held_on) || undefined} />
        </Field>
        <Field label="Title" htmlFor="title" error={e.title}>
          <Input id="title" name="title" required maxLength={LIMITS.title} defaultValue={initial.title} placeholder="e.g. Quarterly review" aria-invalid={Boolean(e.title) || undefined} />
        </Field>
      </div>
      <Field label="Attendees" htmlFor="attendees" error={e.attendees}>
        <Input id="attendees" name="attendees" maxLength={LIMITS.attendees} value={attendees} onChange={(ev) => setAttendees(ev.target.value)} placeholder="Client's people and ours" />
      </Field>

      {mode === "add" && (
        <div className="flex flex-col gap-3">
          <SegmentedControl aria-label="How the minutes come in" selectedKeys={[source]} onSelectionChange={(keys) => { const v = [...keys][0]; if (v) setSource(v as Mode); }}>
            <SegmentedControlItem id="paste">Paste</SegmentedControlItem>
            <SegmentedControlItem id="upload">Upload</SegmentedControlItem>
          </SegmentedControl>
          {source === "paste" ? (
            <Field label="What is it?" htmlFor="paste_kind">
              <Select id="paste_kind" value={pasteKind} onChange={(ev) => setPasteKind(ev.target.value as typeof pasteKind)}>
                <option value="staff_minutes">Minutes typed by staff</option>
                <option value="twinmind_summary">A TwinMind summary</option>
              </Select>
            </Field>
          ) : (
            <>
              <MinutesUpload clientId={clientId} onUploaded={setDocumentId} />
              {e.upload && <p className="text-caption-1-medium text-text-error-primary">{e.upload}</p>}
            </>
          )}
        </div>
      )}

      {(mode === "edit" ? canEditSource : source === "paste") && (
        <div className="flex flex-col gap-2">
          <Field label={mode === "edit" ? "Source text" : "Paste the summary or the minutes"} htmlFor="source_text" error={e.source_text} hint={`${LIMITS.sourceText.toLocaleString("en-PH")} characters at most.`}>
            <Textarea id="source_text" name="source_text" rows={10} maxLength={LIMITS.sourceText} value={sourceText} onChange={(ev) => setSourceText(ev.target.value)} aria-invalid={Boolean(e.source_text) || undefined} />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="sm" onClick={fillFromTemplate} disabled={!sourceText.trim()}>Fill the fields from the template</Button>
            {filled && <span role="status" className="text-caption-1-regular text-text-secondary">{filled}</span>}
          </div>
        </div>
      )}

      {terms.length > 0 && (
        <Notice tone="blocked">
          {COURT_FLAG_BANNER} <span className="text-text-secondary">Mentions: {terms.join(", ")}.</span>
        </Notice>
      )}

      {MINUTES_FIELDS.map((f) => (
        <Field key={f.key} label={f.title} htmlFor={`m-${f.key}`} hint={"hint" in f ? f.hint : undefined}>
          <Textarea id={`m-${f.key}`} name={f.key} rows={3} maxLength={LIMITS.field} value={fields[f.key]} onChange={(ev) => setFields((cur) => ({ ...cur, [f.key]: ev.target.value }))} />
        </Field>
      ))}

      <ActionItemsEditor rows={rows} setRows={setRows} staff={staff} />

      <Field label="Recording consent" htmlFor="recording_consent" hint="Data Privacy Act: when a recording was used, whether the client consented.">
        <Select id="recording_consent" name="recording_consent" defaultValue={initial.recording_consent}>
          {CONSENTS.map((c) => <option key={c} value={c}>{CONSENT_LABEL[c]}</option>)}
        </Select>
      </Field>

      <p className="text-caption-1-medium text-text-secondary">Saved as a draft. Internal: never shown in the client portal.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || (mode === "add" && source === "upload" && !documentId)}>
          {pending ? "Saving…" : mode === "add" ? "Save draft" : "Save changes"}
        </Button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** Accept (action items become tasks and requests) or reject with the reason. */
export function DecideMeeting({ clientId, meetingId, blocked }: { clientId: string; meetingId: string; blocked: string | null }) {
  const [accepted, accept, accepting] = useActionState(async () => acceptMeetingAction(clientId, meetingId), {} as MeetingState);
  const [rejected, reject, rejecting] = useActionState(rejectMeetingAction.bind(null, clientId, meetingId), {} as MeetingState);
  return (
    <div className="flex flex-col gap-4">
      <form action={accept} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={accepting || Boolean(blocked)}>{accepting ? "Accepting…" : "Accept minutes"}</Button>
          <Result state={accepted} />
        </div>
        <p className="text-caption-1-medium text-text-secondary">{blocked ?? "Accepting creates the staff tasks and client requests the action items ask for."}</p>
      </form>
      <form action={reject} className="flex flex-col gap-2 border-t border-separator-border pt-4">
        <Field label="Reject, with the reason" htmlFor="reject-reason" error={rejected.fieldErrors?.reason}>
          <Input id="reject-reason" name="reason" maxLength={1000} required />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="secondary" disabled={rejecting}>{rejecting ? "Rejecting…" : "Reject"}</Button>
          {!rejected.fieldErrors && <Result state={rejected} />}
        </div>
      </form>
    </div>
  );
}

/** The Owner clears the scope flag when the meeting is ordinary work (e.g. a tax case at the Court of Tax Appeals). */
export function ClearFlagForm({ clientId, meetingId }: { clientId: string; meetingId: string }) {
  const [state, action, pending] = useActionState(clearCourtFlagAction.bind(null, clientId, meetingId), {} as MeetingState);
  return (
    <form action={action} className="mt-3 flex flex-col gap-2">
      <Field label="Owner: why this is ordinary work" htmlFor="clear-note">
        <Input id="clear-note" name="note" maxLength={1000} placeholder="e.g. A tax protest at the Court of Tax Appeals" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Clearing…" : "Clear the flag"}</Button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** Reads the uploaded minutes again after a failed reading. */
export function RereadButton({ clientId, meetingId }: { clientId: string; meetingId: string }) {
  const [state, action, pending] = useActionState(async () => rereadMeetingAction(clientId, meetingId), {} as MeetingState);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-3">
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Reading…" : "Read again"}</Button>
      <Result state={state} />
    </form>
  );
}

/** The meeting's source text in its own scroll region, the top edge softened once scrolled. */
export function SourceText({ text }: { text: string }) {
  const fade = useScrollFade();
  return (
    <div className="relative overflow-hidden rounded-xl bg-background-secondary-default">
      <div onScroll={fade.onScroll} tabIndex={0} aria-label="Source text" className="max-h-[70vh] overflow-y-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
        <p className="whitespace-pre-wrap break-words text-body-regular text-text-primary">{text}</p>
      </div>
      <ScrollFade progress={fade.progress} surfaceClassName="from-background-secondary-default" />
    </div>
  );
}
