-- "I've sent everything" per kind of document (Owner's request, Dec 2026): the client
-- confirms Sales, Purchases and expenses, and Payroll of a month one by one, as the
-- portal's checklist shows them, instead of the whole month at once.
--
--  - document_cycle_streams: one row per confirmed kind of a month: everything is
--    sent (with how many), or there was none this month.
--  - confirm_stream_complete(): the Sales confirmation answers the missing invoice
--    numbers first (as confirm_month_complete did). Once every kind the month needs
--    is confirmed, the month is complete as before (client_confirmed_at), so the
--    deadlines, the staff queue and the preparer's email work unchanged. When every
--    kind was "none", the month is marked as having nothing to submit instead.
--  - undo_stream_complete(): the client until the kind's date, staff any time before
--    the close. Undoing one kind reopens the month.
--  - The books close by the quarter (quarterly close), so the client is not rushed each
--    month: for a client on the quarterly close, sales and purchases of any month of the
--    quarter can be confirmed, and undone, until the quarter's cutoff (the 10th after
--    it). Payroll keeps the month's own date: the monthly returns need it.
--  - A document sent for a kind the client already confirmed is marked late, as one
--    sent for a confirmed month is.
--
-- Payroll is needed for a month when the client has active employees or sent payroll
-- for it; otherwise the month is complete without it.

create table public.document_cycle_streams (
  client_id uuid not null references public.clients (id) on delete cascade,
  period date not null check (extract(day from period) = 1),
  stream text not null check (stream in ('sales', 'purchases', 'payroll')),
  -- True: the client said there was none of this kind this month.
  no_documents boolean not null default false,
  documents int not null default 0,
  confirmed_by uuid references auth.users (id) default auth.uid(),
  confirmed_at timestamptz not null default now(),
  primary key (client_id, period, stream)
);
create trigger audit after insert or update or delete on public.document_cycle_streams for each row execute function private.audit();
alter table public.document_cycle_streams enable row level security;
create policy document_cycle_streams_read on public.document_cycle_streams for select to authenticated
  using ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]));

/** The kind of document a submission is, as the portal groups them; null for anything else. */
create or replace function private.stream_of(doc_type text) returns text
language sql immutable as $$
  select case
    when doc_type in ('sales_invoice', 'z_reading', 'bir_2307_received') then 'sales'
    when doc_type in ('purchase_receipt', 'bir_2307_issued') then 'purchases'
    when doc_type = 'payroll' then 'payroll'
  end
$$;

/** How many documents of a kind were sent for the month (payroll counts its registers too). */
create or replace function private.stream_sent(p_client uuid, p_period date, p_stream text) returns int
language sql stable security definer set search_path = '' as $$
  select (
    select count(*) from public.documents d
    where d.client_id = p_client and d.document_month = p_period
      and d.status not in ('uploading', 'split', 'withdrawn') and private.stream_of(d.doc_type) = p_stream
  )::int + case when p_stream = 'payroll' then (
    select count(*) from public.payroll_submissions s where s.client_id = p_client and s.pay_month = p_period
  )::int else 0 end
$$;

/** The kinds the client confirms for a month: sales and purchases always; payroll with employees or payroll sent. */
create or replace function private.month_streams(p_client uuid, p_period date) returns text[]
language sql stable security definer set search_path = '' as $$
  select array['sales', 'purchases'] || case
    when exists (select 1 from public.employees e where e.client_id = p_client and e.active)
      or private.stream_sent(p_client, p_period, 'payroll') > 0 then array['payroll'] else array[]::text[] end
$$;

/**
 * Until when the client may undo a kind of a month: the quarter's cutoff for sales and
 * purchases of a client on the quarterly close, else the month's own cutoff.
 */
create or replace function private.stream_until(p_client uuid, p_period date, p_stream text) returns date
language sql stable security definer set search_path = '' as $$
  select case
    when p_stream <> 'payroll' and private.quarterly_applies(p_client, p_period) then
      (private.quarter_end(private.quarter_start(p_period, c.fiscal_year_end_month)) + 10)::date
    else (select y.cutoff_date from public.document_cycles y where y.client_id = p_client and y.period = p_period)
  end
  from public.clients c where c.id = p_client
$$;

/**
 * The client (or staff on the client's word) confirms one kind of document for the
 * month: everything is sent, or (`p_none`) there was none. `p_cancelled` answers the
 * missing sales invoice numbers, as for confirm_month_complete. Returns the kind's row
 * and whether the month is now complete.
 */
create or replace function public.confirm_stream_complete(
  p_client uuid, p_period date, p_stream text, p_none boolean default false, p_cancelled jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  y public.document_cycles;
  m date := date_trunc('month', p_period)::date;
  sent int;
  open_list text;
  needed text[];
  total int;
begin
  if not private.can_upload(p_client) then
    raise exception 'You cannot do this for this client' using errcode = '42501';
  end if;
  if p_stream is null or p_stream not in ('sales', 'purchases', 'payroll') then
    raise exception 'Choose sales, purchases or payroll' using errcode = '22023';
  end if;
  select * into y from public.document_cycles where client_id = p_client and period = m for update;
  if y.id is null then raise exception 'That month is not open for documents' using errcode = 'P0002'; end if;
  if y.closed_at is not null then raise exception 'That month is closed' using errcode = '22023'; end if;
  if y.nothing_to_submit_at is not null then
    raise exception 'This month was marked as having no transactions' using errcode = '22023';
  end if;

  sent := private.stream_sent(p_client, m, p_stream);
  if coalesce(p_none, false) and sent > 0 then
    raise exception 'You sent % document% of this kind for this month, so it is not “none”.', sent, case when sent = 1 then '' else 's' end using errcode = '22023';
  end if;
  if not coalesce(p_none, false) and sent = 0 then
    raise exception 'Nothing of this kind has been sent for this month. If there was none, say so instead.' using errcode = '22023';
  end if;

  if p_stream = 'sales' and not coalesce(p_none, false) then
    insert into public.cancelled_invoices (client_id, prefix, num, width, period)
    select p_client, g.prefix, g.num, g.width, m
    from private.missing_invoices(p_client, m) g
    join jsonb_array_elements(case when jsonb_typeof(p_cancelled) = 'array' then p_cancelled else '[]'::jsonb end) c
      on upper(coalesce(c ->> 'prefix', '')) = g.prefix and (c ->> 'num') ~ '^\d{1,15}$' and (c ->> 'num')::bigint = g.num
    on conflict do nothing;
    select string_agg(g.prefix || ' ' || lpad(g.num::text, g.width, '0'), ', ' order by g.prefix, g.num) into open_list
    from (select * from private.missing_invoices(p_client, m) limit 10) g;
    if open_list is not null then
      raise exception 'Answer the missing invoices first: %', open_list using errcode = '22023';
    end if;
  end if;

  insert into public.document_cycle_streams (client_id, period, stream, no_documents, documents)
  values (p_client, m, p_stream, coalesce(p_none, false), sent)
  on conflict (client_id, period, stream) do update
    set no_documents = excluded.no_documents, documents = excluded.documents, confirmed_by = auth.uid(), confirmed_at = now();

  -- Every kind the month needs is confirmed: the month is complete.
  needed := private.month_streams(p_client, m);
  if y.client_confirmed_at is null and not exists (
    select 1 from unnest(needed) k
    where not exists (select 1 from public.document_cycle_streams s where s.client_id = p_client and s.period = m and s.stream = k)
  ) then
    select count(*) into total from public.documents d
    where d.client_id = p_client and d.document_month = m and d.status not in ('uploading', 'split', 'withdrawn') and private.is_submission(d.doc_type);
    total := total + (select count(*) from public.payroll_submissions s where s.client_id = p_client and s.pay_month = m);
    if total = 0 then
      update public.document_cycles set nothing_to_submit_at = now(), nothing_to_submit_by = auth.uid() where id = y.id returning * into y;
    else
      update public.document_cycles set client_confirmed_at = now(), client_confirmed_by = auth.uid(), confirmed_documents = total
      where id = y.id returning * into y;
    end if;
    return jsonb_build_object('stream', p_stream, 'none', coalesce(p_none, false), 'documents', sent,
      'month_complete', y.client_confirmed_at is not null, 'nothing_to_submit', y.nothing_to_submit_at is not null,
      'confirmed_documents', y.confirmed_documents);
  end if;
  return jsonb_build_object('stream', p_stream, 'none', coalesce(p_none, false), 'documents', sent,
    'month_complete', y.client_confirmed_at is not null, 'nothing_to_submit', false, 'confirmed_documents', y.confirmed_documents);
end;
$$;

/** Undo one kind's confirmation (and so the month's): the client until the cutoff; staff any time before the close. */
create or replace function public.undo_stream_complete(p_client uuid, p_period date, p_stream text) returns public.document_cycles
language plpgsql security definer set search_path = '' as $$
declare
  y public.document_cycles;
  m date := date_trunc('month', p_period)::date;
begin
  if not private.can_upload(p_client) then
    raise exception 'You cannot do this for this client' using errcode = '42501';
  end if;
  select * into y from public.document_cycles where client_id = p_client and period = m for update;
  if y.id is null then raise exception 'That month is not open for documents' using errcode = 'P0002'; end if;
  if y.closed_at is not null then raise exception 'That month is closed' using errcode = '22023'; end if;
  if not exists (select 1 from public.document_cycle_streams s where s.client_id = p_client and s.period = m and s.stream = p_stream)
     and y.client_confirmed_at is null then
    raise exception 'That was not confirmed' using errcode = 'P0002';
  end if;
  if private.staff_role() is null and private.manila_today() > private.stream_until(p_client, m, p_stream) then
    raise exception 'The cutoff (%) has passed. Ask us to reopen the month.', to_char(private.stream_until(p_client, m, p_stream), 'FMMonth FMDD') using errcode = '22023';
  end if;
  delete from public.document_cycle_streams s where s.client_id = p_client and s.period = m and s.stream = p_stream;
  -- A month confirmed whole (before kinds were confirmed one by one) keeps its other kinds.
  if y.client_confirmed_at is not null then
    insert into public.document_cycle_streams (client_id, period, stream, documents, confirmed_by, confirmed_at)
    select p_client, m, k, private.stream_sent(p_client, m, k), y.client_confirmed_by, y.client_confirmed_at
    from unnest(private.month_streams(p_client, m)) k
    where k <> p_stream
    on conflict do nothing;
  end if;
  update public.document_cycles set client_confirmed_at = null, client_confirmed_by = null, confirmed_documents = null
  where id = y.id returning * into y;
  return y;
end;
$$;

/** For the portal: each kind of the month, whether the month needs it, how many were sent, its confirmation, and until when the client may undo it. */
create or replace function public.month_stream_status(p_client uuid, p_period date)
returns table (stream text, needed boolean, sent int, no_documents boolean, confirmed_at timestamptz, until date)
language plpgsql stable security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_period)::date;
  needed text[];
begin
  if not private.can_access_client(p_client) then
    raise exception 'You cannot see this client' using errcode = '42501';
  end if;
  needed := private.month_streams(p_client, m);
  return query
  select k.stream, k.stream = any(needed), private.stream_sent(p_client, m, k.stream), s.no_documents, s.confirmed_at,
         private.stream_until(p_client, m, k.stream)
  from unnest(array['sales', 'purchases', 'payroll']) with ordinality as k(stream, n)
  left join public.document_cycle_streams s on s.client_id = p_client and s.period = m and s.stream = k.stream
  order by k.n;
end;
$$;

-- Undoing the whole month clears its kinds too.
create or replace function public.undo_month_complete(p_client uuid, p_period date) returns public.document_cycles
language plpgsql security definer set search_path = '' as $$
declare
  y public.document_cycles;
begin
  if not private.can_upload(p_client) then
    raise exception 'You cannot do this for this client' using errcode = '42501';
  end if;
  select * into y from public.document_cycles where client_id = p_client and period = date_trunc('month', p_period)::date for update;
  if y.id is null or y.client_confirmed_at is null then raise exception 'That month was not confirmed' using errcode = 'P0002'; end if;
  if y.closed_at is not null then raise exception 'That month is closed' using errcode = '22023'; end if;
  if private.staff_role() is null and private.manila_today() > y.cutoff_date then
    raise exception 'The cutoff (%) has passed. Ask us to reopen the month.', to_char(y.cutoff_date, 'FMMonth FMDD') using errcode = '22023';
  end if;
  delete from public.document_cycle_streams s where s.client_id = p_client and s.period = y.period;
  update public.document_cycles set client_confirmed_at = null, client_confirmed_by = null, confirmed_documents = null
  where id = y.id returning * into y;
  return y;
end;
$$;

-- 20261231000003_split_bundled_pdfs.sql: also late when the document's kind was confirmed.
create or replace function private.mark_after_confirmation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bundle_id is not null then return new; end if;
  if new.source <> 'batch' and private.is_submission(new.doc_type) and not new.late and (
    exists (
      select 1 from public.document_cycles y
      where y.client_id = new.client_id and y.period = date_trunc('month', new.document_month)::date and y.client_confirmed_at is not null
    ) or exists (
      select 1 from public.document_cycle_streams s
      where s.client_id = new.client_id and s.period = date_trunc('month', new.document_month)::date and s.stream = private.stream_of(new.doc_type)
    )
  ) then
    new.late := true;
  end if;
  return new;
end;
$$;

revoke execute on function private.stream_of(text) from public, anon, authenticated;
revoke execute on function private.stream_sent(uuid, date, text) from public, anon, authenticated;
revoke execute on function private.month_streams(uuid, date) from public, anon, authenticated;
revoke execute on function private.stream_until(uuid, date, text) from public, anon, authenticated;
revoke execute on function public.confirm_stream_complete(uuid, date, text, boolean, jsonb) from public, anon;
revoke execute on function public.undo_stream_complete(uuid, date, text) from public, anon;
revoke execute on function public.month_stream_status(uuid, date) from public, anon;
grant execute on function public.month_stream_status(uuid, date) to authenticated;
grant execute on function public.confirm_stream_complete(uuid, date, text, boolean, jsonb) to authenticated;
grant execute on function public.undo_stream_complete(uuid, date, text) to authenticated;
