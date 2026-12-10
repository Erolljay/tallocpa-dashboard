-- Correct in place while the month is open; reverse only once it is locked.
--
-- Until now every correction of a posted entry (a document's figures corrected,
-- a payroll redone, a document moved to a later month, a manual Reverse) left
-- the original in the books with a reversal beside it, even in a month whose
-- returns were not yet filed. While a month is open its books are still a
-- draft, so a correction now takes the entry out instead: it becomes
-- `superseded`. It keeps its lines and the audit log keeps who, when and why,
-- but it no longer counts anywhere (every balance, book, statement and return
-- reads only `posted` and `reversed` entries) and no reversal is posted.
--
-- An entry is superseded rather than reversed only when all of these hold:
--   * the correction is dated in the entry's own month (a reversal dated in a
--     later month, such as an accrual reversed on the 1st, is a real entry);
--   * the month is not locked, for this kind of entry or by any filed return;
--   * the month was never reopened (no amendment or approved unlock for it);
--   * the entry is not an opening balance or a year-end closing entry.
-- Otherwise the entry is reversed as before.

-- ── The status ─────────────────────────────────────────────────────────────
alter table public.journal_entries drop constraint journal_entries_status_check;
alter table public.journal_entries add constraint journal_entries_status_check
  check (status in ('suggested', 'posted', 'reversed', 'superseded'));

alter table public.journal_entries
  add column superseded_at timestamptz,
  add column superseded_by uuid,
  add column supersede_reason text;

comment on column public.journal_entries.superseded_at is
  'When a correction in its still-open month took the entry out of the books (status superseded).';

-- A posted entry still never changes, except to be reversed or, by the functions
-- below only, superseded (an existing reversal pair is collapsed the same way).
create or replace function private.journal_entries_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'suggested' then return old; end if;
    if old.source = 'opening' and current_setting('ledger.replace_opening', true) = 'on' then return old; end if;
    if not exists (select 1 from public.clients where id = old.client_id) then return old; end if;
    raise exception 'A posted journal entry cannot be deleted; reverse it instead' using errcode = '42501';
  end if;
  if new.client_id <> old.client_id then
    raise exception 'An entry stays with its client' using errcode = '22023';
  end if;
  if old.status = 'suggested' then
    if new.status in ('reversed', 'superseded') then raise exception 'Post the entry before reversing it' using errcode = '22023'; end if;
    return new;
  end if;
  if old.status in ('posted', 'reversed') and new.status = 'superseded'
     and current_setting('books.superseding', true) = 'on'
     and (to_jsonb(new) - array['status', 'updated_at', 'period', 'superseded_at', 'superseded_by', 'supersede_reason'])
       = (to_jsonb(old) - array['status', 'updated_at', 'period', 'superseded_at', 'superseded_by', 'supersede_reason']) then
    return new;
  end if;
  if not (old.status = 'posted' and new.status = 'reversed')
     -- period is generated after BEFORE triggers run, so NEW does not carry it yet.
     or (to_jsonb(new) - array['status', 'updated_at', 'period']) <> (to_jsonb(old) - array['status', 'updated_at', 'period']) then
    raise exception 'A posted journal entry cannot be changed; reverse it instead' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── The rule ───────────────────────────────────────────────────────────────
/** True when a correction of `p_entry` dated `p_date` takes it out instead of reversing it. */
create or replace function private.supersedes(p_entry uuid, p_date date) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  j public.journal_entries;
  m date;
begin
  select * into j from public.journal_entries where id = p_entry;
  if j.id is null or j.status <> 'posted' or j.source in ('opening', 'closing', 'reversal') or private.is_closing(j) then
    return false;
  end if;
  m := date_trunc('month', j.entry_date)::date;
  if p_date is null or date_trunc('month', p_date)::date <> m then return false; end if;
  return private.books_locked_by(j.client_id, j.entry_date) is null
    and private.books_locked_by(j.client_id, j.entry_date, private.entry_doc_type(j.document_id, j.reverses)) is null
    and not exists (
      select 1 from public.ledger_amendments a
      where a.client_id = j.client_id and j.entry_date between a.period_start and a.period_end)
    and not exists (
      select 1 from public.books_lock_requests r
      where r.client_id = j.client_id and r.kind = 'unlock' and r.status = 'approved' and r.month = m);
end;
$$;

/** Takes a posted entry out of the books (see private.supersedes), undoing its receivables and payables. */
create or replace function private.supersede_entry(p_entry uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.undo_subledger(p_entry);
  perform set_config('books.superseding', 'on', true);
  update public.journal_entries
     set status = 'superseded', superseded_at = now(), superseded_by = auth.uid(), supersede_reason = btrim(p_reason)
   where id = p_entry;
  perform set_config('books.superseding', 'off', true);
end;
$$;

revoke execute on function private.supersedes(uuid, date) from public, anon;
revoke execute on function private.supersede_entry(uuid, text) from public, anon;

-- ── The two ways an entry is reversed ──────────────────────────────────────
-- Both return the reversal's id, or null when the entry was superseded instead.
create or replace function public.reverse_journal_entry(p_entry uuid, p_date date, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  j public.journal_entries;
  lines jsonb;
  r uuid;
begin
  select * into j from public.journal_entries where id = p_entry;
  if j.id is null then raise exception 'Journal entry not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(j.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can reverse its entries' using errcode = '42501';
  end if;
  if j.status <> 'posted' then raise exception 'Only a posted entry can be reversed' using errcode = '22023'; end if;
  if j.source = 'opening' then raise exception 'Correct the opening balances by importing them again' using errcode = '22023'; end if;
  if p_date is null or p_date < j.entry_date then
    raise exception 'The reversal cannot be dated before the entry (%)', j.entry_date using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give the reason for the reversal' using errcode = '22023'; end if;
  if current_setting('books.reversing', true) is distinct from 'on' and (
    exists (select 1 from public.book_invoices where journal_entry_id = p_entry and voided_at is null)
    or exists (select 1 from public.book_settlements where journal_entry_id = p_entry and voided_at is null)
  ) then
    raise exception 'This entry is an invoice, receipt or payment in the Books: edit or void it there' using errcode = '22023';
  end if;

  if private.supersedes(p_entry, p_date) then
    perform private.supersede_entry(p_entry, p_reason);
    return null;
  end if;

  perform private.undo_subledger(p_entry);
  select jsonb_agg(jsonb_build_object('account_id', account_id, 'party_id', party_id, 'party_name', party_name, 'description', description, 'debit', credit, 'credit', debit) order by line_no)
    into lines from public.journal_lines where entry_id = p_entry;
  r := private.post_entry(j.client_id, p_date, 'general_journal', 'reversal', 'Reversal: ' || btrim(p_reason), j.reference, lines, p_entry);
  update public.journal_entries set status = 'reversed' where id = p_entry;
  return r;
end;
$$;

create or replace function private.reverse_entry_quietly(p_entry uuid, p_date date, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  j public.journal_entries;
  lines jsonb;
  r uuid;
begin
  select * into j from public.journal_entries where id = p_entry;
  if j.id is null or j.status <> 'posted' then return null; end if;
  if private.supersedes(p_entry, greatest(p_date, j.entry_date)) then
    perform private.supersede_entry(p_entry, p_reason);
    return null;
  end if;
  perform private.undo_subledger(p_entry);
  select jsonb_agg(jsonb_build_object('account_id', account_id, 'party_id', party_id, 'party_name', party_name, 'description', description, 'debit', credit, 'credit', debit) order by line_no)
    into lines from public.journal_lines where entry_id = p_entry;
  r := private.post_entry(j.client_id, greatest(p_date, j.entry_date), 'general_journal', 'reversal', 'Reversal: ' || btrim(p_reason), j.reference, lines, p_entry);
  update public.journal_entries set status = 'reversed' where id = p_entry;
  return r;
end;
$$;

-- ── "Already posted" checks: a superseded run is not posted ────────────────
-- post_payroll and run_depreciation treat a reversed run as gone so it can be
-- posted again; a superseded one is gone too. Rewritten in place (the only change).
do $$
declare
  fn regprocedure;
  def text;
  fixed text;
begin
  foreach fn in array array['public.post_payroll(uuid, date, date)'::regprocedure, 'public.run_depreciation(uuid, date)'::regprocedure] loop
    def := pg_get_functiondef(fn);
    fixed := replace(def, 'j.status <> ''reversed''', 'j.status not in (''reversed'', ''superseded'')');
    if fixed = def then raise exception 'No reversed check found in %', fn; end if;
    execute fixed;
  end loop;
end;
$$;

-- ── Existing corrections in months still open ──────────────────────────────
-- A reversal pair already posted in a month that is still open (and was never
-- reopened), dated in the original's month, is collapsed: the original and its
-- reversal are both superseded, so the month's books show only what stands.
-- A pair nets to nil, so no balance, statement or return changes. Only pairs
-- from November 2026 on: earlier months' loose-leaf pages may already be
-- printed, so their reversals stay as printed.
do $$
declare
  p record;
begin
  perform set_config('books.superseding', 'on', true);
  for p in
    select o.id as original, r.id as reversal, r.memo
    from public.journal_entries r
    join public.journal_entries o on o.id = r.reverses
    where r.status = 'posted' and o.status = 'reversed'
      and o.entry_date >= date '2026-11-01'
      and date_trunc('month', r.entry_date) = date_trunc('month', o.entry_date)
      and o.source not in ('opening', 'closing')
      and private.books_locked_by(o.client_id, o.entry_date) is null
      and private.books_locked_by(o.client_id, o.entry_date, private.entry_doc_type(o.document_id, o.reverses)) is null
      and not exists (select 1 from public.ledger_amendments a
                      where a.client_id = o.client_id and o.entry_date between a.period_start and a.period_end)
      and not exists (select 1 from public.books_lock_requests q
                      where q.client_id = o.client_id and q.kind = 'unlock' and q.status = 'approved'
                        and q.month = date_trunc('month', o.entry_date)::date)
  loop
    update public.journal_entries
       set status = 'superseded', superseded_at = now(), supersede_reason = regexp_replace(p.memo, '^Reversal: ', '')
     where id in (p.original, p.reversal);
  end loop;
  perform set_config('books.superseding', 'off', true);
end;
$$;
