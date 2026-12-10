-- Edit, Delete and reviewer-approved reversals (Owner, 10 December 2026).
--
-- While a month is open (see private.books_month_closed in 20270204000001), a
-- transaction is corrected in place:
--   * Edit   a manual journal entry is replaced by the corrected one; the old one
--            is superseded (kept, with who, when and why, but out of the books);
--   * Delete a manual journal entry is superseded, with the reason.
-- Invoices, receipts and payments keep their own Edit, and their Void becomes a
-- Delete in an open month (the entry is superseded, as 20270204000001 does).
--
-- Once the month is closed (a return covering it approved by the Owner or filed,
-- the reviewer locked it, or it was reopened), nothing is edited or deleted: staff
-- request a reversal with the date and the reason, and the client's reviewer
-- approves it (never the one who asked) or rejects it with a note. Only then is
-- the reversal posted. The Owner may decide any request, and the Owner's own
-- request is approved at once, as with a month's unlock.
--
-- Every step is in the audit log; public.transaction_history reads it back as a
-- transaction's history (who, when, what changed and why).

-- ---------------------------------------------------------------------------
-- Reversal requests.
-- ---------------------------------------------------------------------------

create table public.entry_reversal_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  entry_id uuid not null references public.journal_entries (id),
  reversal_date date not null,
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected')),
  requested_by uuid references auth.users (id) default auth.uid(),
  requested_at timestamptz not null default now(),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decision_note text,
  reversal_id uuid references public.journal_entries (id),
  check ((status = 'requested') = (decided_at is null)),
  check (status <> 'rejected' or btrim(coalesce(decision_note, '')) <> '')
);
create unique index entry_reversal_requests_one_open on public.entry_reversal_requests (entry_id) where status = 'requested';
create index entry_reversal_requests_client_idx on public.entry_reversal_requests (client_id, status);

create trigger audit after insert or update or delete on public.entry_reversal_requests for each row execute function private.audit();

-- Staff of the client read them; changes only through the functions below.
-- Closed to AI employees (no policy for them): they never reverse anything.
alter table public.entry_reversal_requests enable row level security;
create policy entry_reversal_requests_read on public.entry_reversal_requests for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));

comment on table public.entry_reversal_requests is
  'A reversal of a posted entry in a closed month: asked by staff with the reason, approved or rejected by the client''s reviewer (or the Owner).';

-- ---------------------------------------------------------------------------
-- An invoice, receipt or payment: reversed on the request's date when one runs.
-- ---------------------------------------------------------------------------

/** Reverses an entry of the Books (an edit or a void), dated the entry's own date, or the approved request's date. */
create or replace function private.book_reverse(p_entry uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  j public.journal_entries;
begin
  select * into j from public.journal_entries where id = p_entry;
  if j.id is null or j.status <> 'posted' then return; end if;
  perform set_config('books.reversing', 'on', true);
  perform public.reverse_journal_entry(
    p_entry, greatest(j.entry_date, coalesce(nullif(current_setting('books.reversal_date', true), '')::date, j.entry_date)), p_reason);
  perform set_config('books.reversing', 'off', true);
end;
$$;

-- Editing or voiding an invoice, receipt or payment of a closed month needs an
-- approved reversal request. Rewritten in place (the only change).
do $$
declare
  fn regprocedure;
  def text;
  fixed text;
  pairs text[][] := array[
    array['public.save_book_invoice(uuid, jsonb)', 'perform private.book_reverse(inv.journal_entry_id, ''Invoice edited'');',
          'perform private.require_reversal_approval(inv.journal_entry_id);' || chr(10) || '    perform private.book_reverse(inv.journal_entry_id, ''Invoice edited'');'],
    array['public.save_book_settlement(uuid, jsonb)', 'perform private.book_reverse(s.journal_entry_id, initcap(s.kind) || '' edited'');',
          'perform private.require_reversal_approval(s.journal_entry_id);' || chr(10) || '    perform private.book_reverse(s.journal_entry_id, initcap(s.kind) || '' edited'');'],
    -- A void tries first, so a lock of its own (a declared purchase) explains itself.
    array['public.void_book_invoice(uuid, text)', 'perform private.book_void_invoice(p_invoice, p_reason);',
          'if private.needs_reversal_approval(inv.journal_entry_id) then' || chr(10)
          || '    perform private.book_void_invoice(p_invoice, p_reason);' || chr(10)
          || '    perform private.refuse_closed_month();' || chr(10)
          || '  end if;' || chr(10) || '  perform private.book_void_invoice(p_invoice, p_reason);'],
    array['public.void_book_settlement(uuid, text)', 'perform private.book_void_settlement(p_settlement, btrim(p_reason));',
          'if private.needs_reversal_approval(s.journal_entry_id) then' || chr(10)
          || '    perform private.book_void_settlement(p_settlement, btrim(p_reason));' || chr(10)
          || '    perform private.refuse_closed_month();' || chr(10)
          || '  end if;' || chr(10) || '  perform private.book_void_settlement(p_settlement, btrim(p_reason));']
  ];
  i int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    fn := pairs[i][1]::regprocedure;
    def := pg_get_functiondef(fn);
    fixed := replace(def, pairs[i][2], pairs[i][3]);
    if fixed = def then raise exception 'Could not find the reversal in %', fn; end if;
    execute fixed;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Edit and Delete in an open month (manual journal entries).
-- ---------------------------------------------------------------------------

/** The checks before a manual entry is edited or deleted in its open month. */
create or replace function private.check_entry_correction(p_entry uuid, p_reason text) returns public.journal_entries
language plpgsql stable security definer set search_path = '' as $$
declare
  j public.journal_entries;
begin
  select * into j from public.journal_entries where id = p_entry;
  if j.id is null or not private.can_access_client(j.client_id) then raise exception 'Journal entry not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(j.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can change its entries' using errcode = '42501';
  end if;
  if j.status <> 'posted' then raise exception 'Only a posted entry can be changed' using errcode = '22023'; end if;
  if j.source <> 'manual' or private.is_closing(j) then
    raise exception 'Only a manual journal entry is edited or deleted here: change an invoice, receipt, payment, payslip or document where it was entered'
      using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give the reason' using errcode = '22023'; end if;
  if not private.supersedes(p_entry, j.entry_date) then
    raise exception 'The books of % are closed: request a reversal with the reason, for the client''s reviewer to approve',
      to_char(j.entry_date, 'FMMonth YYYY') using errcode = '42501';
  end if;
  return j;
end;
$$;

/** Deletes a manual journal entry of an open month: it is taken out of the books (superseded), with the reason. */
create or replace function public.delete_journal_entry(p_entry uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_entry_correction(p_entry, p_reason);
  perform private.supersede_entry(p_entry, 'Deleted: ' || btrim(p_reason));
end;
$$;

/**
 * Edits a manual journal entry of an open month: the corrected entry is posted
 * and the old one is taken out of the books, linked to it (replaced_by). An
 * adjustment keeps its kind, reason and support. Returns the new entry's id.
 */
create or replace function public.edit_journal_entry(
  p_entry uuid, p_date date, p_memo text, p_reference text, p_lines jsonb, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  j public.journal_entries;
  adj public.adjustments;
  n uuid;
begin
  j := private.check_entry_correction(p_entry, p_reason);
  if p_date is null or private.books_month_closed(j.client_id, p_date, null) then
    raise exception 'Date the corrected entry in a month that is still open' using errcode = '22023';
  end if;
  select * into adj from public.adjustments where entry_id = p_entry;
  n := public.post_journal_entry(j.client_id, p_date, p_memo, p_reference, p_lines);
  perform private.supersede_entry(p_entry, 'Edited: ' || btrim(p_reason), n);
  if adj.entry_id is not null then
    insert into public.adjustments (entry_id, client_id, entry_date, kind, reason, document_id)
    values (n, j.client_id, p_date, adj.kind, adj.reason, adj.document_id);
  end if;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reversal requests: asked, decided, run.
-- ---------------------------------------------------------------------------

/** Runs an approved request: voids its invoice, receipt or payment, else reverses the entry. */
create or replace function private.run_entry_reversal(p_request uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.entry_reversal_requests;
  inv uuid;
  st uuid;
  rev uuid;
begin
  select * into r from public.entry_reversal_requests where id = p_request;
  perform set_config('books.reversal_approved', 'on', true);
  perform set_config('books.reversal_date', r.reversal_date::text, true);
  select id into inv from public.book_invoices where journal_entry_id = r.entry_id and voided_at is null;
  select id into st from public.book_settlements where journal_entry_id = r.entry_id and voided_at is null;
  if inv is not null then
    perform private.book_void_invoice(inv, r.reason);
  elsif st is not null then
    perform private.book_void_settlement(st, r.reason);
  else
    perform public.reverse_journal_entry(r.entry_id, r.reversal_date, r.reason);
  end if;
  perform set_config('books.reversal_date', '', true);
  perform set_config('books.reversal_approved', 'off', true);
  select id into rev from public.journal_entries where reverses = r.entry_id;
  update public.entry_reversal_requests set reversal_id = rev where id = p_request;
  return rev;
end;
$$;

/**
 * Staff ask to reverse a posted entry of a closed month, with the reversal's date
 * and the reason. The Owner's own request is approved and posted at once.
 */
create or replace function public.request_entry_reversal(p_entry uuid, p_date date, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  j public.journal_entries;
  r uuid;
begin
  select * into j from public.journal_entries where id = p_entry;
  if j.id is null or not private.can_access_client(j.client_id) then raise exception 'Journal entry not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(j.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can ask to reverse its entries' using errcode = '42501';
  end if;
  if j.status <> 'posted' then raise exception 'Only a posted entry can be reversed' using errcode = '22023'; end if;
  if j.source in ('opening', 'reversal') then raise exception 'This entry is not reversed this way' using errcode = '22023'; end if;
  if exists (select 1 from public.book_invoices where journal_entry_id = p_entry and voided_at is null and document_id is not null)
     or exists (select 1 from public.book_settlements where journal_entry_id = p_entry and voided_at is null and document_id is not null) then
    raise exception 'Posted from an approved document: open the source document in the Inbox' using errcode = '22023';
  end if;
  if not private.entry_month_closed(p_entry) then
    raise exception 'The month is open: edit or delete the transaction instead' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give the reason for the reversal' using errcode = '22023'; end if;
  if p_date is null or p_date < j.entry_date then
    raise exception 'The reversal cannot be dated before the entry (%)', j.entry_date using errcode = '22023';
  end if;
  if exists (select 1 from public.entry_reversal_requests where entry_id = p_entry and status = 'requested') then
    raise exception 'A reversal of this entry is already waiting for the reviewer' using errcode = '22023';
  end if;
  insert into public.entry_reversal_requests (client_id, entry_id, reversal_date, reason)
  values (j.client_id, p_entry, p_date, btrim(p_reason)) returning id into r;
  if private.is_owner() then
    update public.entry_reversal_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = r;
    perform private.run_entry_reversal(r);
  end if;
  return r;
end;
$$;

/**
 * The client's reviewer (or the Owner) approves a reversal request, which posts
 * the reversal, or rejects it with a note. No one decides their own request,
 * except the Owner.
 */
create or replace function public.decide_entry_reversal(p_request uuid, p_approve boolean, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.entry_reversal_requests;
begin
  select * into r from public.entry_reversal_requests where id = p_request for update;
  if r.id is null or not (private.is_staff() and private.can_access_client(r.client_id)) then
    raise exception 'Reversal request not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(r.client_id, 'reviewer')) then
    raise exception 'Only the client''s reviewer or the Owner approves a reversal' using errcode = '42501';
  end if;
  if r.requested_by = auth.uid() and not private.is_owner() then
    raise exception 'Someone other than the one who asked approves a reversal' using errcode = '42501';
  end if;
  if r.status <> 'requested' then raise exception 'This request was already decided' using errcode = '22023'; end if;
  if not coalesce(p_approve, false) and coalesce(btrim(p_note), '') = '' then
    raise exception 'Give the reason for rejecting it' using errcode = '22023';
  end if;
  update public.entry_reversal_requests
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(p_note), '')
   where id = p_request;
  if p_approve then return private.run_entry_reversal(p_request); end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- What the UI shows.
-- ---------------------------------------------------------------------------

/**
 * How a posted entry is corrected now: open (Edit / Delete) or closed (request a
 * reversal), the waiting request if any, and whether the caller may decide it.
 */
create or replace function public.entry_correction(p_entry uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'closed', private.entry_month_closed(j.id),
    'request', (
      select jsonb_build_object(
        'id', r.id, 'reversal_date', r.reversal_date, 'reason', r.reason, 'requested_at', r.requested_at,
        'requested_by', (select p.full_name from public.staff_profiles p where p.user_id = r.requested_by),
        'can_decide', (private.is_owner() or private.is_assigned(r.client_id, 'reviewer'))
                      and (r.requested_by is distinct from auth.uid() or private.is_owner()))
      from public.entry_reversal_requests r where r.entry_id = j.id and r.status = 'requested')
  )
  from public.journal_entries j
  where j.id = p_entry and private.is_staff() and private.can_access_client(j.client_id)
$$;

/** Reversal requests waiting for the caller's decision (the clients they review; every client for the Owner). */
create or replace function public.entry_reversals_to_decide() returns table (
  id uuid, client_id uuid, client_name text, entry_id uuid, entry_date date, memo text, amount numeric,
  reversal_date date, reason text, requested_by text, requested_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.client_id, c.name, j.id, j.entry_date, j.memo,
         (select coalesce(sum(l.debit), 0) from public.journal_lines l where l.entry_id = j.id),
         r.reversal_date, r.reason,
         (select p.full_name from public.staff_profiles p where p.user_id = r.requested_by), r.requested_at
  from public.entry_reversal_requests r
  join public.journal_entries j on j.id = r.entry_id
  join public.clients c on c.id = r.client_id
  where r.status = 'requested' and private.is_staff()
    and (private.is_owner() or (private.is_assigned(r.client_id, 'reviewer') and r.requested_by is distinct from auth.uid()))
  order by r.requested_at
$$;

/**
 * A transaction's history, oldest first: posted, edited (with the old and new
 * amounts), deleted, reversal asked, approved or rejected, reversed; who, when and
 * why. p_kind is 'entry' (a journal entry, with the entries it replaced),
 * 'invoice' or 'settlement'.
 */
create or replace function public.transaction_history(p_kind text, p_id uuid) returns table (
  at timestamptz, actor text, event text, detail text, amount_before numeric, amount_after numeric
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_client uuid;
  entries uuid[];
begin
  if p_kind = 'entry' then
    select client_id into v_client from public.journal_entries where id = p_id;
    -- The entry and every entry it replaced, back to the first.
    with recursive chain(id) as (
      select p_id
      union
      select o.id from public.journal_entries o join chain c on o.replaced_by = c.id
    )
    select array_agg(id) into entries from chain;
  elsif p_kind = 'invoice' then
    select client_id into v_client from public.book_invoices where id = p_id;
    select array_agg(distinct x) into entries from (
      select (a.new_row ->> 'journal_entry_id')::uuid x from public.audit_log a
      where a.table_name = 'book_invoices' and a.row_pk = p_id::text and a.new_row ->> 'journal_entry_id' is not null
      union select journal_entry_id from public.book_invoices where id = p_id and journal_entry_id is not null) e;
  elsif p_kind = 'settlement' then
    select client_id into v_client from public.book_settlements where id = p_id;
    select array_agg(distinct x) into entries from (
      select (a.new_row ->> 'journal_entry_id')::uuid x from public.audit_log a
      where a.table_name = 'book_settlements' and a.row_pk = p_id::text and a.new_row ->> 'journal_entry_id' is not null
      union select journal_entry_id from public.book_settlements where id = p_id and journal_entry_id is not null) e;
  else
    raise exception 'Unknown kind of transaction' using errcode = '22023';
  end if;
  if v_client is null or not (private.is_staff() and private.can_access_client(v_client)) then
    raise exception 'Transaction not found' using errcode = 'P0002';
  end if;
  entries := coalesce(entries, array[]::uuid[]);

  return query
  with tot as (
    select j.id, j.posted_at, j.posted_by, j.status, j.superseded_at, j.superseded_by, j.supersede_reason, j.replaced_by, j.entry_date,
           (select coalesce(sum(l.debit), 0) from public.journal_lines l where l.entry_id = j.id) amount
    from public.journal_entries j where j.id = any (entries)
  ),
  ev as (
    -- Posted: the first entry of the chain only; a replacement is told as "Edited".
    select t.posted_at at, t.posted_by who, 'Posted'::text event, null::text detail, null::numeric before, t.amount after
    from tot t where t.posted_at is not null and not exists (select 1 from tot o where o.replaced_by = t.id)
      and (p_kind = 'entry' or t.posted_at = (select min(x.posted_at) from tot x))
    union all
    -- Edited (a journal entry replaced by another).
    select t.superseded_at, t.superseded_by, 'Edited', regexp_replace(t.supersede_reason, '^Edited: ', ''), t.amount, n.amount
    from tot t join tot n on n.id = t.replaced_by
    union all
    -- Edited (an invoice, receipt or payment posted again) or deleted / withdrawn.
    select t.superseded_at, t.superseded_by,
           case when t.supersede_reason ~ '^Deleted: ' or not exists (select 1 from tot n where n.posted_at >= t.superseded_at and n.id <> t.id)
                then 'Deleted' else 'Edited' end,
           regexp_replace(t.supersede_reason, '^(Deleted|Edited): ', ''), t.amount,
           (select n.amount from tot n where n.id <> t.id and n.posted_at >= t.superseded_at order by n.posted_at limit 1)
    from tot t where t.status = 'superseded' and t.replaced_by is null
    union all
    -- Reversed (in a closed month, or before this rule).
    select r.posted_at, r.posted_by, 'Reversed', regexp_replace(r.memo, '^Reversal: ', '') || ' (dated ' || to_char(r.entry_date, 'FMMonth FMDD, YYYY') || ')', t.amount, null
    from tot t join public.journal_entries r on r.reverses = t.id and r.status in ('posted', 'reversed')
    union all
    select q.requested_at, q.requested_by, 'Reversal requested', q.reason, null, null
    from public.entry_reversal_requests q where q.entry_id = any (entries)
    union all
    select q.decided_at, q.decided_by, case q.status when 'approved' then 'Reversal approved' else 'Reversal rejected' end, q.decision_note, null, null
    from public.entry_reversal_requests q where q.entry_id = any (entries) and q.status <> 'requested'
  )
  select ev.at, coalesce((select p.full_name from public.staff_profiles p where p.user_id = ev.who), 'System'), ev.event, ev.detail, ev.before, ev.after
  from ev where ev.at is not null
  order by ev.at, case ev.event when 'Reversal requested' then 0 when 'Reversal approved' then 1 else 2 end;
end;
$$;

revoke execute on function private.book_reverse(uuid, text) from public, anon, authenticated;
revoke execute on function private.check_entry_correction(uuid, text) from public, anon, authenticated;
revoke execute on function private.run_entry_reversal(uuid) from public, anon, authenticated;
revoke execute on function public.delete_journal_entry(uuid, text) from public, anon;
revoke execute on function public.edit_journal_entry(uuid, date, text, text, jsonb, text) from public, anon;
revoke execute on function public.request_entry_reversal(uuid, date, text) from public, anon;
revoke execute on function public.decide_entry_reversal(uuid, boolean, text) from public, anon;
revoke execute on function public.entry_correction(uuid) from public, anon;
revoke execute on function public.entry_reversals_to_decide() from public, anon;
revoke execute on function public.transaction_history(text, uuid) from public, anon;
grant execute on function public.delete_journal_entry(uuid, text) to authenticated;
grant execute on function public.edit_journal_entry(uuid, date, text, text, jsonb, text) to authenticated;
grant execute on function public.request_entry_reversal(uuid, date, text) to authenticated;
grant execute on function public.decide_entry_reversal(uuid, boolean, text) to authenticated;
grant execute on function public.entry_correction(uuid) to authenticated;
grant execute on function public.entry_reversals_to_decide() to authenticated;
grant execute on function public.transaction_history(text, uuid) to authenticated;
