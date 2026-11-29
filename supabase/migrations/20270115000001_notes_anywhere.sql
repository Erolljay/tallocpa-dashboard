-- Second Memory, step 2: Notes anywhere (docs/SECOND-MEMORY.md §6, §13.3).
--
-- The client's notes (public.client_notes, migration 20261129000001) grow, in place:
--   * a note may be attached to ONE of: a filing (return), a books month, a ledger
--     entry (transaction) or a client request, besides its client. One anchor at most
--     (check constraint), and the anchor must belong to the note's client (trigger);
--   * an optional kind (general, habit, preference, decision, watch out) and a pin;
--   * the author, or the Owner, edits or deletes the note; an edit keeps updated_at and
--     updated_by, and the audit trigger keeps every version.
--
-- Access:
--   * staff who can work on the client read and add notes, as before (no change);
--   * clients (portal users) never read them: the read policy needs private.is_staff();
--   * AI employees read the notes of their clients, read-only (private.ai_client_ids(),
--     so Marketing, with client_data = false, reads none). A note on a ledger entry is a
--     transaction note: it also needs Full books access (private.ai_full_books_client_ids()),
--     the same as the entry itself. There is no insert, update or delete policy for
--     anyone: every write goes through the functions below, which refuse AI employees
--     (they are not staff).
--
-- The Notes timeline (view client_notes_timeline) keeps its columns; a written note's
-- details now carry its kind, pin, last edit and anchor (type, id, label) for the link.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.client_notes
  add column kind text not null default 'general'
    check (kind in ('general', 'habit', 'preference', 'decision', 'watch_out')),
  add column pinned boolean not null default false,
  -- The anchors. A deleted filing, entry or request leaves the note on the client.
  add column filing_instance_id uuid references public.filing_instances (id) on delete set null,
  -- A books month is the client and the first day of the month (as books_month_locks.month).
  add column books_month date check (books_month is null or extract(day from books_month) = 1),
  add column journal_entry_id uuid references public.journal_entries (id) on delete set null,
  add column request_id uuid references public.client_requests (id) on delete set null,
  add column updated_at timestamptz,
  add column updated_by uuid references auth.users (id),
  add constraint client_notes_one_anchor
    check (num_nonnulls(filing_instance_id, books_month, journal_entry_id, request_id) <= 1);

create index client_notes_filing_idx on public.client_notes (filing_instance_id, created_at desc) where filing_instance_id is not null;
create index client_notes_month_idx on public.client_notes (client_id, books_month) where books_month is not null;
create index client_notes_entry_idx on public.client_notes (journal_entry_id, created_at desc) where journal_entry_id is not null;
create index client_notes_request_idx on public.client_notes (request_id, created_at desc) where request_id is not null;

-- ---------------------------------------------------------------------------
-- The anchor belongs to the note's client
-- ---------------------------------------------------------------------------
create or replace function private.client_note_anchor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_client uuid;
begin
  if new.filing_instance_id is not null then
    select client_id into v_client from public.filing_instances where id = new.filing_instance_id;
    if v_client is distinct from new.client_id then raise exception 'The return is not this client''s' using errcode = '22023'; end if;
  elsif new.journal_entry_id is not null then
    select client_id into v_client from public.journal_entries where id = new.journal_entry_id;
    if v_client is distinct from new.client_id then raise exception 'The entry is not in this client''s books' using errcode = '22023'; end if;
  elsif new.request_id is not null then
    select client_id into v_client from public.client_requests where id = new.request_id;
    if v_client is distinct from new.client_id then raise exception 'The request is not this client''s' using errcode = '22023'; end if;
  end if;
  return new;
end;
$$;

create trigger client_note_anchor before insert or update of client_id, filing_instance_id, journal_entry_id, request_id
  on public.client_notes for each row execute function private.client_note_anchor();

-- ---------------------------------------------------------------------------
-- Read policies
-- ---------------------------------------------------------------------------
-- Staff: unchanged (client_notes_read: private.is_staff() and private.can_access_client()).
-- AI employees: their clients' notes, read-only; transaction notes at Full books access.
create policy client_notes_ai_read on public.client_notes for select to authenticated using (
  client_id = any ((select private.ai_client_ids())::uuid[])
  and (journal_entry_id is null or client_id = any ((select private.ai_full_books_client_ids())::uuid[]))
);

-- ---------------------------------------------------------------------------
-- The Notes timeline: a written note's details carry its kind, pin, edit and anchor
-- ---------------------------------------------------------------------------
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
  left join public.client_requests r on r.id = n.request_id;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------

-- The old two-argument form becomes the new function's defaults.
drop function public.add_client_note(uuid, text);

/** Staff who can work on the client add a note, on the client or on one of its returns, books months, entries or requests. */
create or replace function public.add_client_note(
  p_client uuid,
  p_body text,
  p_kind text default 'general',
  p_pinned boolean default false,
  p_filing uuid default null,
  p_books_month date default null,
  p_entry uuid default null,
  p_request uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if coalesce(btrim(p_body), '') = '' then raise exception 'Write the note' using errcode = '22023'; end if;
  if num_nonnulls(p_filing, p_books_month, p_entry, p_request) > 1 then raise exception 'Attach the note to one place only' using errcode = '22023'; end if;
  insert into public.client_notes (client_id, body, kind, pinned, filing_instance_id, books_month, journal_entry_id, request_id, created_by)
  values (
    p_client, left(btrim(p_body), 4000), coalesce(p_kind, 'general'), coalesce(p_pinned, false),
    p_filing, date_trunc('month', p_books_month)::date, p_entry, p_request, auth.uid()
  )
  returning id into v_id;
  return v_id;
end;
$$;

/** The note's author, or the Owner, changes its text, kind or pin. The anchor stays. */
create or replace function public.update_client_note(p_note uuid, p_body text, p_kind text, p_pinned boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n public.client_notes;
begin
  select * into n from public.client_notes where id = p_note for update;
  if n.id is null or not (private.is_staff() and private.can_access_client(n.client_id)) then raise exception 'Note not found' using errcode = 'P0002'; end if;
  if not (n.created_by = auth.uid() or private.is_owner()) then raise exception 'Only the note''s author or the Owner can change it' using errcode = '42501'; end if;
  if coalesce(btrim(p_body), '') = '' then raise exception 'Write the note' using errcode = '22023'; end if;
  update public.client_notes
     set body = left(btrim(p_body), 4000), kind = coalesce(p_kind, n.kind), pinned = coalesce(p_pinned, n.pinned),
         updated_at = now(), updated_by = auth.uid()
   where id = n.id;
end;
$$;

/** The note's author, or the Owner, deletes it (the audit log keeps it). */
create or replace function public.delete_client_note(p_note uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n public.client_notes;
begin
  select * into n from public.client_notes where id = p_note for update;
  if n.id is null or not (private.is_staff() and private.can_access_client(n.client_id)) then raise exception 'Note not found' using errcode = 'P0002'; end if;
  if not (n.created_by = auth.uid() or private.is_owner()) then raise exception 'Only the note''s author or the Owner can delete it' using errcode = '42501'; end if;
  delete from public.client_notes where id = n.id;
end;
$$;

revoke all on function private.client_note_anchor() from public;
revoke execute on function public.add_client_note(uuid, text, text, boolean, uuid, date, uuid, uuid) from public, anon;
grant execute on function public.add_client_note(uuid, text, text, boolean, uuid, date, uuid, uuid) to authenticated;
revoke execute on function public.update_client_note(uuid, text, text, boolean) from public, anon;
grant execute on function public.update_client_note(uuid, text, text, boolean) to authenticated;
revoke execute on function public.delete_client_note(uuid) from public, anon;
grant execute on function public.delete_client_note(uuid) to authenticated;
