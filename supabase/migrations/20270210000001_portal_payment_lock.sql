-- Portal payment lock (Owner, 26 December 2026): while a bill is past due, the client's
-- portal does not show
--
--   filed returns         the scanned copy (the return, the proof of payment and its
--                         attachments) and the BIR's validation report, wherever the portal
--                         offers them (Reports and Returns), and the same files attached to a
--                         return as documents before filing_files existed;
--   finished statements   the financial statements of closed quarters and years, and the
--                         reports released to the client.
--
-- Everything else stays open: portal Home, returns waiting for the client's approval,
-- Billing and proofs of payment, uploads, requests, the 2307s and 2316s, the loose-leaf
-- books, the SSS / PhilHealth / Pag-IBIG remittances, and the open quarter's provisional
-- statements (without the finished quarters beside it).
--
--   past due     an item on a statement of account, not fully paid nor waived, whose own due
--                date and whose statement's due date have both passed. A bill issued but not
--                yet due locks nothing, nor does a charge not billed yet. The client's unused
--                credit counts as paid.
--   opens        as soon as the Owner verifies the payment (or records it, or waives the
--                item): the lock is worked out on every read, nothing is stored or scheduled.
--   by hand      the Owner opens one client's portal until a date, with a reason.
--
-- Two switches on the brand, one for each kind, both OFF: applying this migration changes
-- nothing until the Owner turns them on. The lock holds in the database (row-level security,
-- the storage policies and the portal_* functions), not only on the page. Staff see
-- everything as before.

alter table public.brands
  add column portal_lock_filed_returns boolean not null default false,
  add column portal_lock_statements boolean not null default false;
comment on column public.brands.portal_lock_filed_returns is 'While a client''s bill is past due, the portal holds their filed returns'' copies (Owner''s switch).';
comment on column public.brands.portal_lock_statements is 'While a client''s bill is past due, the portal holds their finished financial statements (Owner''s switch).';

-- The Owner's exception for one client: open until this date, though a bill is past due.
create table public.portal_lock_openings (
  client_id uuid primary key references public.clients (id) on delete cascade,
  open_until date not null,
  reason text not null check (btrim(reason) <> ''),
  opened_by uuid references auth.users (id) default auth.uid(),
  opened_at timestamptz not null default now()
);
create trigger audit after insert or update or delete on public.portal_lock_openings for each row execute function private.audit();
alter table public.portal_lock_openings enable row level security;
create policy portal_lock_openings_read on public.portal_lock_openings for select to authenticated using ((select private.is_owner()));

-- ---------------------------------------------------------------------------
-- What is past due, and what is locked.
-- ---------------------------------------------------------------------------

/** The client's past due items, one row each: on a statement, still open, and both its own due date and the statement's have passed. */
create or replace function private.past_due_items(p_client uuid)
returns table (soa_id uuid, reference text, due_on date, open_amount numeric)
language sql stable security definer set search_path = '' as $$
  select s.id, s.reference, greatest(s.due_on, d.due_on), d.amount - coalesce(p.paid, 0)
  from public.client_dues d
  join public.soas s on s.id = d.soa_id
  left join lateral (select sum(a.amount) as paid from public.payment_allocations a where a.due_id = d.id) p on true
  where d.client_id = p_client and d.waived_at is null
    -- A bill the Owner has not checked yet (client_dues.checked_at, 20270209000001) is not
    -- shown to the client, so it never counts. Read through jsonb because that column may
    -- come before or after this migration: without it, every billed item was sent.
    and (to_jsonb(d) -> 'checked_at') is distinct from 'null'::jsonb
    and d.amount > coalesce(p.paid, 0)
    and greatest(s.due_on, d.due_on) < private.manila_today()
$$;

/** What the client owes past due, less any credit not used yet (0 when nothing is). */
create or replace function private.past_due_amount(p_client uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when i.total is null then 0 else greatest(i.total - coalesce((
    select sum(dep.amount - coalesce(a.used, 0))
    from public.client_deposits dep
    left join lateral (select sum(x.amount) as used from public.payment_allocations x where x.deposit_id = dep.id) a on true
    where dep.client_id = p_client and dep.voided_at is null), 0), 0) end
  from (select sum(open_amount) as total from private.past_due_items(p_client)) i
$$;

/** Whether the portal holds this part for the client now: 'filed_returns' or 'statements'. Ignores who is asking. */
create or replace function private.portal_payment_locked(p_client uuid, p_part text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p_part when 'filed_returns' then b.portal_lock_filed_returns when 'statements' then b.portal_lock_statements else false end
      and not exists (select 1 from public.portal_lock_openings o where o.client_id = c.id and o.open_until >= private.manila_today())
      and private.past_due_amount(c.id) > 0
    from public.clients c join public.brands b on b.id = c.brand_id
    where c.id = p_client), false)
$$;

/**
 * The caller's own businesses for which the portal holds this part. Empty for staff, and
 * for AI employees (they have no client_users row). Used by the policies below as a
 * sub-select, so it is worked out once per query and not once per row.
 */
create or replace function private.portal_locked_client_ids(p_part text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when private.is_staff() then '{}'::uuid[] else (
    select coalesce(array_agg(cu.client_id), '{}'::uuid[])
    from public.client_users cu
    where cu.user_id = auth.uid() and private.portal_payment_locked(cu.client_id, p_part)) end
$$;

/** Whether a stored document is a filed return or proof of payment held for the caller (files attached to a return before filing_files). */
create or replace function private.portal_file_held(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  held uuid[] := private.portal_locked_client_ids('filed_returns');
begin
  if cardinality(held) = 0 then return false; end if;
  return exists (
    select 1 from public.documents d
    where d.client_id = any (held) and d.doc_type in ('filed_return', 'payment_proof') and d.storage_path = p_name);
end;
$$;

-- ---------------------------------------------------------------------------
-- Filed returns: the rows, and through them the stored files.
-- (filing_files_object_read opens an object only when its filing_files row can be read.)
-- ---------------------------------------------------------------------------
alter policy filing_files_read_client on public.filing_files using (
  kind in ('filed_copy', 'validation_report') and replaced_at is null
  and private.is_client_user(client_id)
  and client_id <> all ((select private.portal_locked_client_ids('filed_returns'))::uuid[])
  and exists (select 1 from public.filing_instances f where f.id = filing_instance_id and f.status = 'filed')
);

alter policy documents_read on public.documents using (
  ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]))
  and (doc_type <> 'meeting_minutes' or (select private.is_staff()))
  and (doc_type not in ('filed_return', 'payment_proof') or client_id <> all ((select private.portal_locked_client_ids('filed_returns'))::uuid[]))
);

alter policy documents_files_read on storage.objects using (
  bucket_id = 'documents' and private.can_access_client(private.document_client(name))
  and (split_part(name, '/', 2) <> 'meetings' or private.is_staff())
  and not private.portal_file_held(name)
);

-- ---------------------------------------------------------------------------
-- Finished statements.
-- ---------------------------------------------------------------------------
alter policy client_reports_read on public.client_reports using (
  (private.is_staff() and private.can_access_client(client_id))
  or (private.is_client_user(client_id) and client_id <> all ((select private.portal_locked_client_ids('statements'))::uuid[]))
);

/** The trial balance of a range whose months are all closed: for a client user, none held for their approval, and no bill past due. */
create or replace function public.portal_trial_balance(p_client uuid, p_from date, p_to date, p_kind text default 'monthly')
returns table (account_id uuid, code text, name text, type text, normal_side text, fs_line text, bir_line text, control text, cash_flow text,
               opening numeric, debit numeric, credit numeric, closing numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_portal_statements(p_client, p_from, p_to, p_kind);
  if p_client = any (private.portal_locked_client_ids('statements')) then
    raise exception 'The finished statements open once the past due bill is paid' using errcode = '42501';
  end if;
  return query select * from public.trial_balance(p_client, p_from, p_to);
end;
$$;

/**
 * The trial balance of a period in the quarterly close as the books stand now, for the
 * portal's provisional statements. While a bill is past due, a client user gets the open
 * quarter alone: no earlier period, and nothing from which its accounts could be read:
 *   income and expense accounts   their movement since the quarter began;
 *   balance sheet accounts        their balance only (no opening, no movement);
 *   one extra line                the income of the earlier periods, as a single total, so
 *                                 that the balance sheet still balances.
 */
create or replace function public.portal_trial_balance_live(p_client uuid, p_from date, p_to date)
returns table (account_id uuid, code text, name text, type text, normal_side text, fs_line text, bir_line text, control text, cash_flow text,
               opening numeric, debit numeric, credit numeric, closing numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  qs date;
  earlier numeric;
begin
  if p_client is null or not private.can_read_portal_books(p_client) then
    raise exception 'Client not found' using errcode = '42501';
  end if;
  if not private.quarterly_applies(p_client, p_to) then
    raise exception 'The statements for % appear once its books are closed', to_char(p_to, 'FMMonth YYYY') using errcode = '42501';
  end if;
  if not (p_client = any (private.portal_locked_client_ids('statements'))) then
    return query select * from public.trial_balance(p_client, p_from, p_to);
    return;
  end if;

  qs := private.client_open_quarter(p_client);
  if qs is null or p_from is null or p_from < qs or p_to > private.quarter_end(qs) then
    raise exception 'The finished statements open once the past due bill is paid' using errcode = '42501';
  end if;
  return query
    select t.account_id, t.code, t.name, t.type, t.normal_side, t.fs_line, t.bir_line, t.control, t.cash_flow,
           case when x.pnl then t.opening - q.opening else 0 end,
           case when x.pnl then t.debit else 0 end,
           case when x.pnl then t.credit else 0 end,
           case when x.pnl then t.closing - q.opening else t.closing end
    from public.trial_balance(p_client, p_from, p_to) t
    join public.trial_balance(p_client, qs, p_to) q on q.account_id = t.account_id
    cross join lateral (select t.type in ('revenue', 'other_income', 'cost', 'expense', 'income_tax') as pnl) x
    order by t.code;
  select coalesce(sum(q.opening), 0) into earlier from public.trial_balance(p_client, qs, p_to) q
    where q.type in ('revenue', 'other_income', 'cost', 'expense', 'income_tax');
  if earlier <> 0 then
    return query select null::uuid, ''::text, 'Income of earlier periods'::text, 'revenue'::text, 'credit'::text, 'revenue'::text, null::text, null::text, null::text,
                        earlier, 0::numeric, 0::numeric, earlier;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- What the portal and Collections show about it.
-- ---------------------------------------------------------------------------

/**
 * The lock of one client: what is held now, and the bill behind it (the oldest statement
 * past due), for the client's own users, the Owner and the client's staff with Billing.
 *   { filed_returns, statements, past_due, statement_id, reference, due_on, checking, open_until, reason }
 * `checking`: a proof of payment waits for the Owner. `open_until` and `reason`: the Owner's
 * own exception (staff side only).
 */
create or replace function public.portal_payment_lock(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  firm boolean := private.is_owner() or p_client = any (private.billing_client_ids('view'));
  bill record;
begin
  if p_client is null or not (firm or private.is_client_user(p_client)) then
    raise exception 'Client not found' using errcode = '42501';
  end if;
  select i.soa_id, i.reference, i.due_on into bill from private.past_due_items(p_client) i order by i.due_on, i.reference limit 1;
  return jsonb_build_object(
    'filed_returns', private.portal_payment_locked(p_client, 'filed_returns'),
    'statements', private.portal_payment_locked(p_client, 'statements'),
    'past_due', private.past_due_amount(p_client),
    'statement_id', bill.soa_id, 'reference', bill.reference, 'due_on', bill.due_on,
    'checking', exists (select 1 from public.payment_proofs p where p.client_id = p_client and p.status = 'for_verification')
  ) || case when firm then coalesce((
    select jsonb_build_object('open_until', o.open_until, 'reason', o.reason) from public.portal_lock_openings o
    where o.client_id = p_client and o.open_until >= private.manila_today()), '{}'::jsonb) else '{}'::jsonb end;
end;
$$;

-- ---------------------------------------------------------------------------
-- The Owner's switches and exceptions.
-- ---------------------------------------------------------------------------
create or replace function public.set_portal_payment_lock(p_filed_returns boolean, p_statements boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner can change the payment lock' using errcode = '42501'; end if;
  update public.brands set portal_lock_filed_returns = coalesce(p_filed_returns, false), portal_lock_statements = coalesce(p_statements, false)
    where id = (select brand_id from public.staff_profiles where user_id = auth.uid());
end;
$$;

/** Opens one client's portal until a date though a bill is past due (again: replaces the date and reason). */
create or replace function public.open_portal_lock(p_client uuid, p_until date, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner can open a client''s lock' using errcode = '42501'; end if;
  if not exists (select 1 from public.clients where id = p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if p_until is null or p_until < private.manila_today() then raise exception 'Choose the last day it stays open, today or later' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Say why it is opened' using errcode = '22023'; end if;
  insert into public.portal_lock_openings (client_id, open_until, reason, opened_by, opened_at)
  values (p_client, p_until, btrim(p_reason), auth.uid(), now())
  on conflict (client_id) do update
    set open_until = excluded.open_until, reason = excluded.reason, opened_by = excluded.opened_by, opened_at = excluded.opened_at;
end;
$$;

/** Ends the exception: the lock applies again if a bill is past due. */
create or replace function public.close_portal_lock(p_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner can close a client''s lock' using errcode = '42501'; end if;
  delete from public.portal_lock_openings where client_id = p_client;
end;
$$;

revoke execute on function private.past_due_items(uuid) from public, anon, authenticated;
revoke execute on function private.past_due_amount(uuid) from public, anon, authenticated;
revoke execute on function private.portal_payment_locked(uuid, text) from public, anon, authenticated;
-- Used inside the policies, so the caller needs them; each answers only for the caller.
revoke execute on function private.portal_locked_client_ids(text) from public, anon;
grant execute on function private.portal_locked_client_ids(text) to authenticated;
revoke execute on function private.portal_file_held(text) from public, anon;
grant execute on function private.portal_file_held(text) to authenticated;
revoke execute on function public.portal_payment_lock(uuid) from public, anon;
revoke execute on function public.set_portal_payment_lock(boolean, boolean) from public, anon;
revoke execute on function public.open_portal_lock(uuid, date, text) from public, anon;
revoke execute on function public.close_portal_lock(uuid) from public, anon;
grant execute on function public.portal_payment_lock(uuid) to authenticated;
grant execute on function public.set_portal_payment_lock(boolean, boolean) to authenticated;
grant execute on function public.open_portal_lock(uuid, date, text) to authenticated;
grant execute on function public.close_portal_lock(uuid) to authenticated;
