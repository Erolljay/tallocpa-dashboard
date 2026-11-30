-- Second Memory, step 4 (docs/SECOND-MEMORY.md §3, §7, §13; Q87, Q89): Meetings.
--
-- A meeting always starts with a person (or, from step 5, the Meeting Secretary) choosing
-- a client that already exists: public.meetings.client_id is required and must be a real
-- client. The minutes come in three ways (meetings.source):
--   * 'twinmind_summary': a TwinMind summary pasted in (no TwinMind connector, Q89);
--   * 'staff_minutes': minutes a staff member typed (on the §7 template or not);
--   * 'upload': a PDF or photo of the minutes, kept as an INTERNAL client document
--     (documents.doc_type 'meeting_minutes', stored under <client>/meetings/...) and read
--     by the app's OCR; the text it reads fills source_text (meeting_source_read).
-- The structured minutes follow the §7 template: purpose, what the client asked,
-- decisions, action items (who · what · by when, and whether each becomes a staff task, a
-- client request or nothing), new information about the client, documents received / to
-- follow, and the recording-consent line (Data Privacy Act).
--
-- Life of a meeting: 'draft' → 'accepted' or 'rejected'. Staff with access to the client
-- add and edit drafts; the Owner or staff assigned to the client (preparer or reviewer,
-- the rule of the Client Brief and of the other drafts on a client) accept or reject.
-- Accepting creates each action item marked 'task' through public.create_staff_task and
-- each marked 'request' through public.create_client_request (the existing staff paths,
-- run as the person accepting) and stores the created row's id on the item.
--
-- Scope rule (§3, Q87): liquidation, rehabilitation and receivership stay outside
-- TalloCPA OS. private.meeting_scope_terms() checks a meeting's text for the words of
-- court-appointed work; a trigger runs it on EVERY insert and update of public.meetings,
-- whatever the path. A flagged meeting cannot be accepted until the Owner clears the flag
-- (clear_meeting_court_flag), and a change of text that brings new terms flags it again.
-- Rejecting a flagged meeting the Owner has not cleared also empties its text and
-- minutes: what concerns court-appointed work is not kept in the app (the audit log
-- keeps the change, as for every row).
--
-- AI employees (AGENTS.md): no insert, update or delete policy. They read, through
-- private.ai_client_ids() (so Marketing, client_data = false, reads nothing), the
-- ACCEPTED meetings of their clients and the drafts they prepared themselves. They write
-- only drafts, through public.ai_save_meeting_draft (status 'draft', prepared_by_ai), and
-- can never accept, reject, clear a flag or create a task or request. The Meeting
-- Secretary's tools, workforce entry and desk come in step 5. The same goes for the
-- Client Brief: public.ai_save_client_brief_draft writes the reserved draft columns of
-- step 3, and staff accept (applied through public.save_client_brief, so the history of
-- versions is kept) or reject it. Taskman's write exception is not widened.
--
-- Accepted meetings join the client's Notes timeline (client_notes_timeline, source
-- 'meeting'); the view keeps its columns.

-- ── The internal document type for uploaded minutes ──────────

alter table public.documents drop constraint documents_doc_type_check;
alter table public.documents add constraint documents_doc_type_check check (doc_type in (
  'sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued', 'payroll', 'cor',
  'filed_return', 'payment_proof', 'other', 'z_reading', 'meeting_minutes'
));

-- Meeting minutes are internal: the client's portal contacts never read the row or the
-- file, and AI employees never read the raw upload (they read the accepted meeting).
alter policy documents_read on public.documents
  using ((((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]))) and (doc_type <> 'meeting_minutes' or (select private.is_staff())));
alter policy ai_documents_read on public.documents
  using (client_id = any ((select private.ai_client_ids())::uuid[]) and doc_type <> 'meeting_minutes');

-- Files of uploaded minutes sit under <client>/meetings/<document>/<file>: staff only.
-- (The insert policy keeps the contact-access rule of 20270102000001_contact_access.sql.)
drop policy documents_files_read on storage.objects;
drop policy documents_files_insert on storage.objects;
create policy documents_files_read on storage.objects for select to authenticated using (
  bucket_id = 'documents' and private.can_access_client(private.document_client(name))
  and (split_part(name, '/', 2) <> 'meetings' or private.is_staff())
);
create policy documents_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'documents' and private.can_upload(private.document_client(name)) and private.client_may(private.document_client(name), 'act')
  and (split_part(name, '/', 2) <> 'meetings' or private.is_staff())
);

-- The ordinary upload path never takes the internal type.
create or replace function private.refuse_meeting_minutes_type() returns trigger
language plpgsql as $$
begin
  if new.doc_type = 'meeting_minutes' and coalesce(current_setting('app.meeting_upload', true), '') <> 'on' then
    raise exception 'Meeting minutes are added from the client''s Meetings tab' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger refuse_meeting_minutes_type before insert or update of doc_type on public.documents
  for each row execute function private.refuse_meeting_minutes_type();

-- ── Meetings ─────────────────────────────────────────────────

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  held_on date not null,
  title text not null check (btrim(title) <> '' and length(title) <= 200),
  attendees text not null default '' check (length(attendees) <= 2000),
  source text not null check (source in ('twinmind_summary', 'staff_minutes', 'upload')),
  -- The pasted text, or the text OCR read from the upload.
  source_text text not null default '' check (length(source_text) <= 60000),
  source_document_id uuid references public.documents (id),
  -- Reading the upload: 'none' (pasted), 'reading', 'read' or 'failed' (with the error).
  source_read_status text not null default 'none' check (source_read_status in ('none', 'reading', 'read', 'failed')),
  source_read_error text check (length(source_read_error) <= 1000),
  -- The structured minutes (§7 template).
  purpose text not null default '' check (length(purpose) <= 20000),
  client_asked text not null default '' check (length(client_asked) <= 20000),
  decisions text not null default '' check (length(decisions) <= 20000),
  -- [{who, who_user_id, what, due_on, becomes: 'task'|'request'|'none', created_id}]
  action_items jsonb not null default '[]'::jsonb check (jsonb_typeof(action_items) = 'array'),
  new_information text not null default '' check (length(new_information) <= 20000),
  documents_noted text not null default '' check (length(documents_noted) <= 20000),
  recording_consent text not null default 'not_recorded' check (recording_consent in ('yes', 'no', 'not_recorded')),
  status text not null default 'draft' check (status in ('draft', 'accepted', 'rejected')),
  -- Who prepared it: a person, or an AI employee (exactly one).
  prepared_by_user uuid references auth.users (id),
  prepared_by_ai uuid references public.ai_employees (user_id),
  prepared_at timestamptz not null default now(),
  edited_by uuid references auth.users (id),
  edited_at timestamptz,
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  rejected_by uuid references auth.users (id),
  rejected_at timestamptz,
  rejected_reason text check (length(rejected_reason) <= 1000),
  -- Scope rule (§3): set by the trigger, never by a caller.
  court_flag boolean not null default false,
  court_flag_reason text,
  cleared_by uuid references auth.users (id),
  cleared_at timestamptz,
  cleared_note text check (length(cleared_note) <= 1000),
  created_at timestamptz not null default now(),
  constraint meetings_prepared_by_one check (num_nonnulls(prepared_by_user, prepared_by_ai) = 1),
  constraint meetings_upload_document check ((source = 'upload') = (source_document_id is not null)),
  constraint meetings_accepted check ((status = 'accepted') = (accepted_at is not null)),
  constraint meetings_rejected check ((status = 'rejected') = (rejected_at is not null)),
  constraint meetings_cleared check (cleared_at is null or court_flag)
);
create index meetings_client_idx on public.meetings (client_id, held_on desc);
create index meetings_drafts_idx on public.meetings (client_id) where status = 'draft';
create index meetings_document_idx on public.meetings (source_document_id) where source_document_id is not null;
create trigger audit after insert or update or delete on public.meetings for each row execute function private.audit();

-- ── Scope rule (§3, Q87) ─────────────────────────────────────

/**
 * The terms of court-appointed work a text mentions (labels, in list order), or none.
 * Case-insensitive, whole words only. The list is written to catch liquidation,
 * rehabilitation and receivership cases without flagging everyday bookkeeping words:
 *   court             "court", "courts", "court-appointed", "Court of Tax Appeals";
 *                     not "courtesy", "courtyard", "Courtney"; "food court" (a mall
 *                     location) is ignored.
 *   receiver          "receiver", "receivers"; not "receivable(s)", "received".
 *   receivership
 *   rehabilitation    only as "corporate / financial rehabilitation", "rehabilitation
 *                     plan / proceeding(s) / petition / case / court / receiver",
 *                     "under rehabilitation", "petition for rehabilitation"; not a
 *                     construction client's "road rehabilitation project".
 *   liquidation       only as "voluntary / involuntary / corporate / judicial
 *                     liquidation", "liquidation proceeding(s) / petition / plan /
 *                     court / order", "petition for / order of liquidation", "under /
 *                     in liquidation"; not "liquidation of cash advances", "liquidate".
 *   liquidator        "liquidator", "liquidators".
 *   creditors' committee   with or without the apostrophe; "committee of creditors".
 *   stay order        "stay order", "stay or suspension order".
 *   commencement order    (FRIA's first order).
 *   FRIA              the Financial Rehabilitation and Insolvency Act (R.A. 10142).
 *   insolvency        "insolvency", "insolvent".
 *   bankruptcy        "bankrupt", "bankruptcy".
 * src/lib/meetings/scope.ts holds the same list for the app; the tests check both agree.
 */
create or replace function private.meeting_scope_terms(p_text text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  t text := regexp_replace(coalesce(p_text, ''), '\mfood\s+courts?\M', ' ', 'gi');
  found text[] := '{}';
  r record;
begin
  if btrim(t) = '' then return found; end if;
  for r in
    select * from (values
      (1, 'court', '\mcourts?\M'),
      (2, 'receiver', '\mreceivers?\M'),
      (3, 'receivership', '\mreceiverships?\M'),
      (4, 'rehabilitation', '\m(corporate|financial)\s+rehabilitation\M|\mrehabilitation\s+(plans?|proceedings?|petitions?|cases?|courts?|receivers?)\M|\munder\s+rehabilitation\M|\mpetitions?\s+for\s+rehabilitation\M'),
      (5, 'liquidation', '\m(voluntary|involuntary|corporate|judicial)\s+liquidation\M|\mliquidation\s+(proceedings?|petitions?|plans?|courts?|orders?)\M|\m(petitions?\s+for|orders?\s+of)\s+liquidation\M|\m(under|in)\s+liquidation\M'),
      (6, 'liquidator', '\mliquidators?\M'),
      (7, 'creditors'' committee', '\mcreditors?[''’]?\s+committees?\M|\mcommittees?\s+of\s+creditors\M'),
      (8, 'stay order', '\mstay\s+(or\s+suspension\s+)?orders?\M'),
      (9, 'commencement order', '\mcommencement\s+orders?\M'),
      (10, 'FRIA', '\mfria\M'),
      (11, 'insolvency', '\minsolven(cy|t)\M'),
      (12, 'bankruptcy', '\mbankrupt(cy|cies)?\M')
    ) as x(n, label, pattern)
    order by n
  loop
    if t ~* r.pattern then found := found || r.label; end if;
  end loop;
  return found;
end;
$$;

/** All of a meeting's words the scope rule reads: title, attendees, source text and minutes. */
create or replace function private.meeting_text(m public.meetings) returns text
language sql immutable set search_path = '' as $$
  select concat_ws(E'\n', m.title, m.attendees, m.source_text, m.purpose, m.client_asked, m.decisions, m.new_information, m.documents_noted,
    (select string_agg(concat_ws(' ', i ->> 'who', i ->> 'what'), E'\n') from jsonb_array_elements(m.action_items) i))
$$;

/** Runs the scope check on every write of a meeting. New or different terms need the Owner again. */
create or replace function private.meeting_scope_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  terms text[] := private.meeting_scope_terms(private.meeting_text(new));
  reason text := case when cardinality(terms) > 0 then 'Mentions: ' || array_to_string(terms, ', ') end;
begin
  new.court_flag := reason is not null;
  new.court_flag_reason := reason;
  if reason is null or tg_op = 'INSERT' or old.court_flag_reason is distinct from reason then
    new.cleared_by := null;
    new.cleared_at := null;
    new.cleared_note := null;
  end if;
  return new;
end;
$$;
create trigger meeting_scope_check before insert or update on public.meetings
  for each row execute function private.meeting_scope_check();

-- ── Shared checks ────────────────────────────────────────────

/**
 * Checks and tidies the action items: at most 50; each an object with what (required,
 * 500 characters at most), who (200), who_user_id (a person on staff, for a task),
 * due_on (YYYY-MM-DD) and becomes ('task', 'request' or 'none'). created_id is never
 * taken from a caller: only accepting sets it.
 */
create or replace function private.meeting_action_items(p_items jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  out jsonb := '[]'::jsonb;
  i jsonb;
  what text;
  who text;
  becomes text;
  due date;
  who_user uuid;
begin
  if p_items is null or p_items = 'null'::jsonb then return out; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Action items must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'At most 50 action items' using errcode = '22023'; end if;
  for i in select x from jsonb_array_elements(p_items) x loop
    if jsonb_typeof(i) <> 'object' then raise exception 'Each action item is who · what · by when' using errcode = '22023'; end if;
    what := btrim(coalesce(i ->> 'what', ''));
    who := btrim(coalesce(i ->> 'who', ''));
    becomes := coalesce(nullif(btrim(coalesce(i ->> 'becomes', '')), ''), 'none');
    if what = '' then raise exception 'Say what each action item is' using errcode = '22023'; end if;
    if length(what) > 500 then raise exception 'Keep each action item under 500 characters' using errcode = '22023'; end if;
    if length(who) > 200 then raise exception 'Keep who under 200 characters' using errcode = '22023'; end if;
    if becomes not in ('task', 'request', 'none') then raise exception 'An action item becomes a task, a client request or nothing' using errcode = '22023'; end if;
    begin
      due := nullif(btrim(coalesce(i ->> 'due_on', '')), '')::date;
      who_user := nullif(btrim(coalesce(i ->> 'who_user_id', '')), '')::uuid;
    exception when others then
      raise exception 'An action item has a date or person the app cannot read' using errcode = '22023';
    end;
    if who_user is not null and not exists (select 1 from public.staff_profiles where user_id = who_user and active) then
      raise exception 'Choose who does it from the staff list' using errcode = '22023';
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'who', who, 'who_user_id', who_user, 'what', what, 'due_on', due, 'becomes', becomes
    )));
  end loop;
  return out;
end;
$$;

/** The structured minutes from a JSON object: keys left out are empty. */
create or replace function private.meeting_minutes_field(p_minutes jsonb, p_key text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb := coalesce(p_minutes, '{}'::jsonb) -> p_key;
  s text;
begin
  if v is null or v = 'null'::jsonb then return ''; end if;
  if jsonb_typeof(v) <> 'string' then raise exception 'Minutes field % must be text', p_key using errcode = '22023'; end if;
  s := btrim(v #>> '{}');
  if length(s) > 20000 then raise exception 'Minutes field % is too long (20,000 characters at most)', p_key using errcode = '22023'; end if;
  return s;
end;
$$;

/** Common checks of a meeting's own fields. */
create or replace function private.meeting_check(p_held_on date, p_title text, p_attendees text, p_source_text text, p_consent text, p_minutes jsonb)
returns void
language plpgsql stable set search_path = '' as $$
declare
  k text;
begin
  if p_held_on is null then raise exception 'Enter the date of the meeting' using errcode = '22023'; end if;
  if p_held_on > private.manila_today() then raise exception 'The meeting date is in the future' using errcode = '22023'; end if;
  if p_held_on < date '2000-01-01' then raise exception 'Check the meeting date' using errcode = '22023'; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'Give the meeting a title' using errcode = '22023'; end if;
  if length(btrim(p_title)) > 200 then raise exception 'Keep the title under 200 characters' using errcode = '22023'; end if;
  if length(coalesce(p_attendees, '')) > 2000 then raise exception 'The attendees list is too long' using errcode = '22023'; end if;
  if length(coalesce(p_source_text, '')) > 60000 then raise exception 'The pasted text is too long (60,000 characters at most)' using errcode = '22023'; end if;
  if coalesce(p_consent, 'not_recorded') not in ('yes', 'no', 'not_recorded') then raise exception 'Choose the recording consent' using errcode = '22023'; end if;
  if p_minutes is not null and jsonb_typeof(p_minutes) <> 'object' then raise exception 'The minutes must be a JSON object' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(p_minutes, '{}'::jsonb)) loop
    if k not in ('purpose', 'client_asked', 'decisions', 'action_items', 'new_information', 'documents_noted') then
      raise exception 'Unknown minutes field: %', k using errcode = '22023';
    end if;
  end loop;
end;
$$;

/** Staff who can work on the client: the client must exist and the caller be staff with access. */
create or replace function private.meeting_staff_client(p_client uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_client is null or not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ── Staff writes ─────────────────────────────────────────────

/**
 * Staff with access to the client add a meeting as a draft, from the Add minutes form.
 * An upload names its document (register_meeting_document); OCR fills the text later.
 */
create or replace function public.add_meeting_minutes(
  p_client uuid,
  p_held_on date,
  p_title text,
  p_attendees text,
  p_source text,
  p_source_text text,
  p_source_document uuid,
  p_minutes jsonb,
  p_recording_consent text default 'not_recorded'
) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
  d public.documents;
begin
  perform private.meeting_staff_client(p_client);
  perform private.meeting_check(p_held_on, p_title, p_attendees, p_source_text, p_recording_consent, p_minutes);
  if p_source not in ('twinmind_summary', 'staff_minutes', 'upload') then raise exception 'Choose where the minutes come from' using errcode = '22023'; end if;
  if p_source = 'upload' then
    select * into d from public.documents where id = p_source_document;
    if d.id is null or d.client_id <> p_client or d.doc_type <> 'meeting_minutes' then
      raise exception 'Upload the minutes for this client first' using errcode = '22023';
    end if;
    if exists (select 1 from public.meetings where source_document_id = d.id) then
      raise exception 'Those minutes are already on a meeting' using errcode = '22023';
    end if;
  elsif p_source_document is not null then
    raise exception 'Only uploaded minutes have a document' using errcode = '22023';
  elsif coalesce(btrim(p_source_text), '') = '' and p_minutes is null then
    raise exception 'Paste the summary or write the minutes' using errcode = '22023';
  end if;

  insert into public.meetings (client_id, held_on, title, attendees, source, source_text, source_document_id, source_read_status,
                               purpose, client_asked, decisions, action_items, new_information, documents_noted,
                               recording_consent, prepared_by_user)
  values (p_client, p_held_on, btrim(p_title), btrim(coalesce(p_attendees, '')), p_source, btrim(coalesce(p_source_text, '')), d.id,
          case when p_source <> 'upload' then 'none' when coalesce(btrim(p_source_text), '') = '' then 'reading' else 'read' end,
          private.meeting_minutes_field(p_minutes, 'purpose'), private.meeting_minutes_field(p_minutes, 'client_asked'),
          private.meeting_minutes_field(p_minutes, 'decisions'), private.meeting_action_items(p_minutes -> 'action_items'),
          private.meeting_minutes_field(p_minutes, 'new_information'), private.meeting_minutes_field(p_minutes, 'documents_noted'),
          coalesce(p_recording_consent, 'not_recorded'), auth.uid())
  returning * into m;
  return m;
end;
$$;

/** Staff with access to the client change a draft (theirs or an AI employee's). */
create or replace function public.update_meeting_draft(
  p_meeting uuid,
  p_held_on date,
  p_title text,
  p_attendees text,
  p_source_text text,
  p_minutes jsonb,
  p_recording_consent text
) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting for update;
  if m.id is null or not (private.is_staff() and private.can_access_client(m.client_id)) then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  if m.status <> 'draft' then raise exception 'This meeting was already %; only a draft changes', m.status using errcode = '22023'; end if;
  perform private.meeting_check(p_held_on, p_title, p_attendees, p_source_text, p_recording_consent, p_minutes);
  update public.meetings set
    held_on = p_held_on,
    title = btrim(p_title),
    attendees = btrim(coalesce(p_attendees, '')),
    source_text = case when p_source_text is null then source_text else btrim(p_source_text) end,
    purpose = private.meeting_minutes_field(p_minutes, 'purpose'),
    client_asked = private.meeting_minutes_field(p_minutes, 'client_asked'),
    decisions = private.meeting_minutes_field(p_minutes, 'decisions'),
    action_items = private.meeting_action_items(p_minutes -> 'action_items'),
    new_information = private.meeting_minutes_field(p_minutes, 'new_information'),
    documents_noted = private.meeting_minutes_field(p_minutes, 'documents_noted'),
    recording_consent = coalesce(p_recording_consent, 'not_recorded'),
    edited_by = auth.uid(),
    edited_at = now()
  where id = m.id
  returning * into m;
  return m;
end;
$$;

/** Who decides a meeting: the Owner, or staff assigned to the client (preparer or reviewer). */
create or replace function private.meeting_for_decision(p_meeting uuid) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting for update;
  if m.id is null or not (private.is_staff() and private.can_access_client(m.client_id)) then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(m.client_id)) then
    raise exception 'Only the Owner or staff assigned to this client accept or reject its meetings' using errcode = '42501';
  end if;
  if m.status <> 'draft' then raise exception 'This meeting was already %', m.status using errcode = '22023'; end if;
  return m;
end;
$$;

/**
 * Accepts a draft. Refused while the scope flag stands (the Owner clears it first).
 * Each action item marked 'task' becomes a staff task (assigned to its person, or to the
 * one accepting), each marked 'request' a request to the client, through the existing
 * staff functions; the item keeps the created id.
 */
create or replace function public.accept_meeting(p_meeting uuid) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings := private.meeting_for_decision(p_meeting);
  items jsonb := '[]'::jsonb;
  i jsonb;
  t public.staff_tasks;
  r public.client_requests;
  what text;
  note text;
begin
  if m.court_flag and m.cleared_at is null then
    raise exception 'This meeting may concern court-appointed work (liquidation, rehabilitation or receivership), which stays outside TalloCPA OS. The Owner clears the flag before it can be accepted.' using errcode = '42501';
  end if;
  if m.source = 'upload' and m.source_read_status = 'reading' then
    raise exception 'The upload is still being read. Wait for the text, then accept' using errcode = '22023';
  end if;
  if btrim(m.purpose || m.client_asked || m.decisions || m.new_information || m.documents_noted) = '' and jsonb_array_length(m.action_items) = 0 then
    raise exception 'Write the minutes before accepting' using errcode = '22023';
  end if;
  note := 'From the meeting on ' || to_char(m.held_on, 'FMMon FMDD, YYYY') || ': ' || m.title;
  for i in select x from jsonb_array_elements(m.action_items) x loop
    what := i ->> 'what';
    if i ->> 'becomes' = 'task' and i ->> 'created_id' is null then
      t := public.create_staff_task(
        p_title => left(what, 200),
        p_assignee => coalesce((i ->> 'who_user_id')::uuid, auth.uid()),
        p_due => (i ->> 'due_on')::date,
        p_notes => case when length(what) > 200 then what || E'\n\n' || note else note end,
        p_client => m.client_id
      );
      i := i || jsonb_build_object('created_id', t.id);
    elsif i ->> 'becomes' = 'request' and i ->> 'created_id' is null then
      r := public.create_client_request(m.client_id, left(what, 200), case when length(what) > 200 then what end, (i ->> 'due_on')::date, null);
      i := i || jsonb_build_object('created_id', r.id);
    end if;
    items := items || jsonb_build_array(i);
  end loop;
  update public.meetings
  set status = 'accepted', accepted_by = auth.uid(), accepted_at = now(), action_items = items
  where id = m.id
  returning * into m;
  return m;
end;
$$;

/**
 * Rejects a draft, with the reason. A flagged meeting the Owner has not cleared loses its
 * text and minutes on rejection: court-appointed work is not kept in the app (§3).
 */
create or replace function public.reject_meeting(p_meeting uuid, p_reason text) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings := private.meeting_for_decision(p_meeting);
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  purge boolean := m.court_flag and m.cleared_at is null;
begin
  if reason is null then raise exception 'Say why the meeting is rejected' using errcode = '22023'; end if;
  update public.meetings
  set status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejected_reason = left(reason, 1000),
      title = case when purge then 'Removed under the scope rule: outside TalloCPA OS' else title end,
      attendees = case when purge then '' else attendees end,
      source_text = case when purge then '' else source_text end,
      purpose = case when purge then '' else purpose end,
      client_asked = case when purge then '' else client_asked end,
      decisions = case when purge then '' else decisions end,
      action_items = case when purge then '[]'::jsonb else action_items end,
      new_information = case when purge then '' else new_information end,
      documents_noted = case when purge then '' else documents_noted end
  where id = m.id
  returning * into m;
  return m;
end;
$$;

/** The Owner clears the scope flag of a draft: it is ordinary work (e.g. a tax case at the Court of Tax Appeals). */
create or replace function public.clear_meeting_court_flag(p_meeting uuid, p_note text default null) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting for update;
  if m.id is null or not (private.is_staff() and private.can_access_client(m.client_id)) then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  if not private.is_owner() then raise exception 'Only the Owner clears this flag' using errcode = '42501'; end if;
  if not m.court_flag then raise exception 'This meeting is not flagged' using errcode = '22023'; end if;
  if m.status <> 'draft' then raise exception 'This meeting was already %', m.status using errcode = '22023'; end if;
  update public.meetings
  set cleared_by = auth.uid(), cleared_at = now(), cleared_note = left(nullif(btrim(coalesce(p_note, '')), ''), 1000)
  where id = m.id
  returning * into m;
  return m;
end;
$$;

/**
 * Uploaded minutes, step 1: an internal client document (doc_type 'meeting_minutes'),
 * stored under <client>/meetings/<document>/<file>. Staff with access to the client;
 * then the file is sent to storage and confirmed with public.confirm_document.
 */
create or replace function public.register_meeting_document(p_client uuid, p_file_name text, p_mime_type text, p_size bigint)
returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  new_id uuid := gen_random_uuid();
  m date := date_trunc('month', private.manila_today())::date;
  safe_name text := left(regexp_replace(coalesce(nullif(btrim(p_file_name), ''), 'minutes'), '[^A-Za-z0-9._-]+', '_', 'g'), 120);
begin
  perform private.meeting_staff_client(p_client);
  if not private.can_upload(p_client) then raise exception 'You cannot add documents for this client' using errcode = '42501'; end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf') then
    raise exception 'Upload a PDF or a photo (JPEG, PNG, HEIC)' using errcode = '22023';
  end if;
  if p_size is null or p_size <= 0 or p_size > 20971520 then raise exception 'The file must be under 20 MB' using errcode = '22023'; end if;
  perform set_config('app.meeting_upload', 'on', true);
  insert into public.documents (id, client_id, uploaded_by, source, doc_type, period, document_month, late, prior_year,
                                file_name, mime_type, size_bytes, storage_path)
  values (new_id, p_client, auth.uid(), 'staff', 'meeting_minutes', m, m, false, false,
          coalesce(nullif(btrim(p_file_name), ''), 'minutes'), p_mime_type, p_size,
          p_client || '/meetings/' || new_id || '/' || safe_name)
  returning * into d;
  perform set_config('app.meeting_upload', 'off', true);
  return d;
end;
$$;

/** The app's OCR saves the text it read from uploaded minutes (server only). */
create or replace function public.meeting_source_read(p_meeting uuid, p_text text, p_error text default null) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting for update;
  if m.id is null or m.source <> 'upload' then raise exception 'Meeting not found' using errcode = 'P0002'; end if;
  if m.status <> 'draft' then return m; end if;
  if p_error is not null then
    update public.meetings set source_read_status = 'failed', source_read_error = left(p_error, 1000) where id = m.id returning * into m;
  else
    update public.meetings
    set source_text = left(btrim(coalesce(p_text, '')), 60000), source_read_status = 'read', source_read_error = null
    where id = m.id returning * into m;
  end if;
  return m;
end;
$$;

-- ── The AI draft path (for the Meeting Secretary, step 5) ────

/** The calling AI employee, when switched on and allowed client data; else an empty row. */
create or replace function private.ai_drafting_caller() returns public.ai_employees
language sql stable security definer set search_path = '' as $$
  select e.* from public.ai_employees e where e.user_id = auth.uid() and e.enabled and e.client_data
$$;

/**
 * An AI employee saves the minutes it structured as a DRAFT for a person to accept.
 * Callable only by a switched-on AI employee allowed client data, for a client it may
 * read (private.ai_client_ids()). p_minutes: {purpose, client_asked, decisions,
 * action_items, new_information, documents_noted}. p_meeting, when given, redrafts a
 * draft the same AI employee prepared. The scope check runs as on every write; while a
 * meeting is flagged and not cleared by the Owner, only the text is kept and the
 * structured minutes stay empty (§3: flagged to the Owner instead of drafted). It never
 * accepts, rejects, clears a flag or creates a task or request.
 */
create or replace function public.ai_save_meeting_draft(
  p_client uuid,
  p_held_on date,
  p_title text,
  p_attendees text,
  p_source text,
  p_source_text text,
  p_minutes jsonb,
  p_recording_consent text default 'not_recorded',
  p_meeting uuid default null
) returns public.meetings
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_drafting_caller();
  m public.meetings;
begin
  if me.user_id is null then raise exception 'Only a switched-on AI employee with client access can save a meeting draft' using errcode = '42501'; end if;
  if p_client is null or not exists (select 1 from public.clients where id = p_client) or not (p_client = any (private.ai_client_ids())) then
    raise exception 'Not one of your clients' using errcode = '42501';
  end if;
  if p_source not in ('twinmind_summary', 'staff_minutes') then raise exception 'An AI draft comes from a pasted summary or staff minutes' using errcode = '22023'; end if;
  perform private.meeting_check(p_held_on, p_title, p_attendees, p_source_text, p_recording_consent, p_minutes);
  if coalesce(btrim(p_source_text), '') = '' then raise exception 'Give the text the minutes were drafted from' using errcode = '22023'; end if;

  if p_meeting is null then
    insert into public.meetings (client_id, held_on, title, attendees, source, source_text, recording_consent, prepared_by_ai)
    values (p_client, p_held_on, btrim(p_title), btrim(coalesce(p_attendees, '')), p_source, btrim(p_source_text),
            coalesce(p_recording_consent, 'not_recorded'), me.user_id)
    returning * into m;
  else
    select * into m from public.meetings where id = p_meeting for update;
    if m.id is null or m.prepared_by_ai is distinct from me.user_id or m.client_id <> p_client then
      raise exception 'Meeting not found' using errcode = 'P0002';
    end if;
    if m.status <> 'draft' then raise exception 'This meeting was already %', m.status using errcode = '22023'; end if;
    update public.meetings
    set held_on = p_held_on, title = btrim(p_title), attendees = btrim(coalesce(p_attendees, '')), source = p_source,
        source_text = btrim(p_source_text), recording_consent = coalesce(p_recording_consent, 'not_recorded')
    where id = m.id
    returning * into m;
  end if;

  -- The structured minutes only when the text is in scope (or the Owner cleared it).
  if not m.court_flag or m.cleared_at is not null then
    update public.meetings set
      purpose = private.meeting_minutes_field(p_minutes, 'purpose'),
      client_asked = private.meeting_minutes_field(p_minutes, 'client_asked'),
      decisions = private.meeting_minutes_field(p_minutes, 'decisions'),
      action_items = private.meeting_action_items(p_minutes -> 'action_items'),
      new_information = private.meeting_minutes_field(p_minutes, 'new_information'),
      documents_noted = private.meeting_minutes_field(p_minutes, 'documents_noted')
    where id = m.id
    returning * into m;
    -- Minutes that bring terms of their own are flagged by the trigger, like any write.
  end if;
  return m;
end;
$$;

-- ── Client Brief drafts (step 3's reserved columns) ──────────

alter table public.client_briefs
  add column draft_note text check (length(draft_note) <= 2000),
  -- The brief version the draft was written against: the page warns when it moved on.
  add column draft_base_version int,
  add column draft_rejected_by uuid references auth.users (id),
  add column draft_rejected_at timestamptz,
  add column draft_reject_reason text check (length(draft_reject_reason) <= 1000);
-- A version saved by accepting a draft names who drafted it.
alter table public.client_brief_versions add column drafted_by uuid references auth.users (id);
create trigger audit after insert or update or delete on public.client_briefs for each row execute function private.audit();

/** Checks brief sections: known keys, text, 20,000 characters each; at least one. */
create or replace function private.check_brief_sections(p_sections jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  keys constant text[] := array['wants', 'business', 'working_with_us', 'coa_notes', 'tax_notes', 'watch_outs', 'decisions'];
  k text;
begin
  if p_sections is null or jsonb_typeof(p_sections) <> 'object' or p_sections = '{}'::jsonb then
    raise exception 'Nothing to draft' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p_sections) loop
    if not (k = any (keys)) then raise exception 'Unknown brief section: %', k using errcode = '22023'; end if;
    if jsonb_typeof(p_sections -> k) <> 'string' then raise exception 'Brief section % must be text', k using errcode = '22023'; end if;
    if length(p_sections ->> k) > 20000 then raise exception 'Brief section % is too long (20,000 characters at most)', k using errcode = '22023'; end if;
  end loop;
end;
$$;

/**
 * An AI employee proposes a redraft of the Client Brief: the sections it would change
 * (keys left out keep their text), with a short note for the reviewer. Callable only by
 * a switched-on AI employee allowed client data, for a client it may read. A newer
 * draft replaces one still waiting. Nothing changes in the brief until a person accepts.
 */
create or replace function public.ai_save_client_brief_draft(p_client uuid, p_sections jsonb, p_note text default null)
returns public.client_briefs
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_drafting_caller();
  b public.client_briefs;
begin
  if me.user_id is null then raise exception 'Only a switched-on AI employee with client access can draft a brief' using errcode = '42501'; end if;
  if p_client is null or not exists (select 1 from public.clients where id = p_client) or not (p_client = any (private.ai_client_ids())) then
    raise exception 'Not one of your clients' using errcode = '42501';
  end if;
  perform private.check_brief_sections(p_sections);
  insert into public.client_briefs (client_id) values (p_client) on conflict (client_id) do nothing;
  update public.client_briefs
  set draft_status = 'awaiting_acceptance', draft = p_sections, draft_by = me.user_id, draft_at = now(),
      draft_note = left(nullif(btrim(coalesce(p_note, '')), ''), 2000), draft_base_version = version,
      draft_rejected_by = null, draft_rejected_at = null, draft_reject_reason = null
  where client_id = p_client
  returning * into b;
  return b;
end;
$$;

/**
 * The Owner or staff assigned to the client accept the waiting draft: it is saved
 * through public.save_client_brief as the next version (the history keeps every
 * version, and this one names who drafted it). Returns the brief's version.
 */
create or replace function public.accept_client_brief_draft(p_client uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  b public.client_briefs;
  v int;
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client accept a brief draft' using errcode = '42501';
  end if;
  select * into b from public.client_briefs where client_id = p_client for update;
  if b.client_id is null or b.draft_status <> 'awaiting_acceptance' then raise exception 'No draft is waiting' using errcode = 'P0002'; end if;
  v := public.save_client_brief(p_client, b.draft, b.version);
  if v > b.version then
    update public.client_brief_versions set drafted_by = b.draft_by where client_id = p_client and version = v;
  end if;
  update public.client_briefs
  set draft_status = 'none', draft = null, accepted_by = auth.uid(), accepted_at = now()
  where client_id = p_client;
  return v;
end;
$$;

/** The Owner or staff assigned to the client reject the waiting draft, with the reason. */
create or replace function public.reject_client_brief_draft(p_client uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.client_briefs;
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client reject a brief draft' using errcode = '42501';
  end if;
  select * into b from public.client_briefs where client_id = p_client for update;
  if b.client_id is null or b.draft_status <> 'awaiting_acceptance' then raise exception 'No draft is waiting' using errcode = 'P0002'; end if;
  update public.client_briefs
  set draft_status = 'none', draft = null, draft_rejected_by = auth.uid(), draft_rejected_at = now(),
      draft_reject_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 1000)
  where client_id = p_client;
end;
$$;

-- ── Grants ───────────────────────────────────────────────────

revoke all on function private.refuse_meeting_minutes_type() from public;
revoke all on function private.meeting_scope_terms(text) from public;
revoke all on function private.meeting_text(public.meetings) from public;
revoke all on function private.meeting_scope_check() from public;
revoke all on function private.meeting_action_items(jsonb) from public;
revoke all on function private.meeting_minutes_field(jsonb, text) from public;
revoke all on function private.meeting_check(date, text, text, text, text, jsonb) from public;
revoke all on function private.meeting_staff_client(uuid) from public;
revoke all on function private.meeting_for_decision(uuid) from public;
revoke all on function private.ai_drafting_caller() from public;
revoke all on function private.check_brief_sections(jsonb) from public;
-- The scope check is also offered to the app (it reads the same list in TypeScript).
grant execute on function private.meeting_scope_terms(text) to authenticated;

revoke all on function public.add_meeting_minutes(uuid, date, text, text, text, text, uuid, jsonb, text) from public, anon;
revoke all on function public.update_meeting_draft(uuid, date, text, text, text, jsonb, text) from public, anon;
revoke all on function public.accept_meeting(uuid) from public, anon;
revoke all on function public.reject_meeting(uuid, text) from public, anon;
revoke all on function public.clear_meeting_court_flag(uuid, text) from public, anon;
revoke all on function public.register_meeting_document(uuid, text, text, bigint) from public, anon;
revoke all on function public.meeting_source_read(uuid, text, text) from public, anon, authenticated;
revoke all on function public.ai_save_meeting_draft(uuid, date, text, text, text, text, jsonb, text, uuid) from public, anon;
revoke all on function public.ai_save_client_brief_draft(uuid, jsonb, text) from public, anon;
revoke all on function public.accept_client_brief_draft(uuid) from public, anon;
revoke all on function public.reject_client_brief_draft(uuid, text) from public, anon;
grant execute on function public.add_meeting_minutes(uuid, date, text, text, text, text, uuid, jsonb, text) to authenticated;
grant execute on function public.update_meeting_draft(uuid, date, text, text, text, jsonb, text) to authenticated;
grant execute on function public.accept_meeting(uuid) to authenticated;
grant execute on function public.reject_meeting(uuid, text) to authenticated;
grant execute on function public.clear_meeting_court_flag(uuid, text) to authenticated;
grant execute on function public.register_meeting_document(uuid, text, text, bigint) to authenticated;
grant execute on function public.meeting_source_read(uuid, text, text) to service_role;
grant execute on function public.ai_save_meeting_draft(uuid, date, text, text, text, text, jsonb, text, uuid) to authenticated;
grant execute on function public.ai_save_client_brief_draft(uuid, jsonb, text) to authenticated;
grant execute on function public.accept_client_brief_draft(uuid) to authenticated;
grant execute on function public.reject_client_brief_draft(uuid, text) to authenticated;

-- ── Row-level security ───────────────────────────────────────

alter table public.meetings enable row level security;
-- Staff with access to the client read its meetings; portal contacts never (is_staff()).
create policy meetings_read on public.meetings for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
-- AI employees: their clients' accepted meetings, and the drafts they prepared. Read only.
create policy meetings_ai_read on public.meetings for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]) and (status = 'accepted' or prepared_by_ai = (select auth.uid())));
revoke insert, update, delete on public.meetings from authenticated, anon;
grant select on public.meetings to authenticated;

-- ── The Notes timeline: accepted meetings join it ────────────

create or replace view public.client_notes_timeline with (security_invoker = true) as
  select n.client_id, n.source, n.source_id::text as source_id, n.at, n.author, n.body, n.details
  from public.lead_notes n where n.client_id is not null
  union all
  select t.client_id, 'onboarding', t.item, t.done_at, t.done_by, t.note, jsonb_build_object('item', t.item)
  from public.onboarding_ticks t
  union all
  select n.client_id, 'note', n.id::text, n.created_at, n.created_by, n.body,
         jsonb_strip_nulls(jsonb_build_object(
           'kind', n.kind,
           'pinned', n.pinned,
           'edited_at', n.updated_at,
           'edited_by', n.updated_by,
           'anchor', case
             when n.filing_instance_id is not null then jsonb_build_object('type', 'filing', 'id', n.filing_instance_id, 'label', f.form || ' ' || f.period_label)
             when n.books_month is not null then jsonb_build_object('type', 'books_month', 'id', to_char(n.books_month, 'YYYY-MM'))
             when n.journal_entry_id is not null then jsonb_build_object('type', 'journal_entry', 'id', n.journal_entry_id, 'label', coalesce(nullif(e.reference, ''), to_char(e.entry_date, 'YYYY-MM-DD')))
             when n.request_id is not null then jsonb_build_object('type', 'request', 'id', n.request_id, 'label', r.subject)
           end
         ))
  from public.client_notes n
  left join public.filing_instances f on f.id = n.filing_instance_id
  left join public.journal_entries e on e.id = n.journal_entry_id
  left join public.client_requests r on r.id = n.request_id
  union all
  select m.client_id, 'meeting', m.id::text, m.accepted_at, m.accepted_by,
         nullif(btrim(concat_ws(E'\n\n', nullif(m.purpose, ''), nullif(m.decisions, ''))), ''),
         jsonb_strip_nulls(jsonb_build_object(
           'title', m.title,
           'held_on', m.held_on,
           'source', m.source,
           'action_items', jsonb_array_length(m.action_items),
           'href', '/app/clients/' || m.client_id || '/meetings/' || m.id
         ))
  from public.meetings m
  where m.status = 'accepted';
