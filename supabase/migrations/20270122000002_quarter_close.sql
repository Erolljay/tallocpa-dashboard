-- Quarterly close, step 1 (Owner, 1 December 2026): the reviewer closes a quarter.
--
-- From clients.quarterly_from the books close by the quarter of the client's taxable year.
-- The client's documents of a quarter are due on the 10th of the month after it; the firm
-- aims to close it by the 15th. A person closes it: the preparer asks once the checklist
-- is done, the client's reviewer or the Owner closes.
--
-- Closing a quarter locks its three months in books_month_locks, in one step, so every
-- check that reads the month lock (private.books_locked_by) keeps working as it does.
-- books_quarter_closes records the close itself: who, when, and whether a month of it was
-- unlocked since (the existing unlock request, month by month, reopens the quarter).
--
-- The quarter-close checklist (quarter_close_checks) is ticked by the staff who keep the
-- books; a step that does not apply to the client is marked so. The Inbox of each month
-- must be clear, which the app sees for itself.
--
-- Quarters close in order. A quarter counts as settled when it was closed here, when its
-- three months are locked anyway (returns filed), or when it falls in the client's
-- catch-up months.

create table public.books_quarter_closes (
  client_id uuid not null references public.clients (id) on delete cascade,
  quarter_start date not null check (extract(day from quarter_start) = 1),
  quarter_end date not null,
  requested_by uuid references auth.users (id),
  requested_at timestamptz,
  closed_by uuid references auth.users (id),
  closed_at timestamptz,
  note text,
  reopened_at timestamptz,
  primary key (client_id, quarter_start),
  check (quarter_end = (quarter_start + interval '3 months' - interval '1 day')::date),
  check (requested_at is not null or closed_at is not null),
  check (reopened_at is null or closed_at is not null)
);
comment on table public.books_quarter_closes is
  'The close of a quarter of a client''s books (migration 20270122000002). Closed: closed_at set and reopened_at null. The lock itself is the three rows in books_month_locks.';

create table public.quarter_close_checks (
  client_id uuid not null references public.clients (id) on delete cascade,
  quarter_start date not null check (extract(day from quarter_start) = 1),
  item text not null check (item in (
    'bank_reconciliation', 'tie_outs', 'review_notes', 'depreciation', 'accruals_prepayments', 'inventory', 'cwt_2307_received'
  )),
  state text not null default 'done' check (state in ('done', 'not_applicable')),
  done_at timestamptz not null default now(),
  done_by uuid not null references auth.users (id),
  note text,
  primary key (client_id, quarter_start, item)
);

create trigger audit after insert or update or delete on public.books_quarter_closes for each row execute function private.audit();
create trigger audit after insert or update or delete on public.quarter_close_checks for each row execute function private.audit();

alter table public.books_quarter_closes enable row level security;
alter table public.quarter_close_checks enable row level security;
create policy books_quarter_closes_read on public.books_quarter_closes for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy quarter_close_checks_read on public.quarter_close_checks for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));

-- AI employees read these with the client's records. Read-only: no write policy.
create policy ai_read on public.books_quarter_closes for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_read on public.quarter_close_checks for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));

-- ---------------------------------------------------------------------------
-- What a quarter is, and whether it is settled.
-- ---------------------------------------------------------------------------

/** "January to March 2027". */
create or replace function private.quarter_label(p_start date) returns text
language sql immutable as $$
  select to_char(p_start, 'FMMonth') || ' to ' || to_char(private.quarter_end(p_start), 'FMMonth YYYY')
$$;

/** The quarter starting p_start was closed and no month of it was unlocked since. */
create or replace function private.quarter_closed(p_client uuid, p_start date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.books_quarter_closes q
    where q.client_id = p_client and q.quarter_start = p_start and q.closed_at is not null and q.reopened_at is null
  )
$$;

/**
 * Nothing is left to close in the quarter starting p_start: closed here, its months locked
 * anyway (returns filed), before the books, or within the client's catch-up months.
 */
create or replace function private.quarter_settled(p_client uuid, p_start date) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.quarter_closed(p_client, p_start)
      or private.catch_up_covers(p_client, private.quarter_end(p_start))
      or coalesce((select private.quarter_end(p_start) < b.books_start from public.client_books b where b.client_id = p_client), true)
      or not exists (
        select 1 from generate_series(p_start, private.quarter_end(p_start), interval '1 month') g
        where private.books_locked_by(p_client, g::date) is null
      )
$$;

/** The quarter p_quarter (any day of it) can be closed by the quarter: checks and returns its first day. */
create or replace function private.books_close_quarter(p_client uuid, p_quarter date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
  b public.client_books;
  qs date;
begin
  if p_quarter is null then raise exception 'Choose the quarter' using errcode = '22023'; end if;
  select * into c from public.clients where id = p_client;
  select * into b from public.client_books where client_id = p_client;
  if b.client_id is null then raise exception 'Set up the books first' using errcode = 'P0002'; end if;
  qs := private.quarter_start(p_quarter, c.fiscal_year_end_month);
  if c.quarterly_from is null or qs < c.quarterly_from then
    raise exception '% is locked month by month', private.quarter_label(qs) using errcode = '22023';
  end if;
  if private.quarter_end(qs) < b.books_start then
    raise exception '% is before the books start', private.quarter_label(qs) using errcode = '22023';
  end if;
  return qs;
end;
$$;

-- ---------------------------------------------------------------------------
-- The checklist.
-- ---------------------------------------------------------------------------

/** Ticks a step of the quarter-close checklist ('done' or 'not_applicable'), or clears it (null). */
create or replace function public.set_quarter_close_check(p_client uuid, p_quarter date, p_item text, p_state text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  qs date;
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can tick the quarter-close checklist' using errcode = '42501';
  end if;
  qs := private.books_close_quarter(p_client, p_quarter);
  if private.quarter_closed(p_client, qs) then
    raise exception '% is closed', private.quarter_label(qs) using errcode = '22023';
  end if;
  if p_state is null then
    delete from public.quarter_close_checks where client_id = p_client and quarter_start = qs and item = p_item;
  else
    insert into public.quarter_close_checks (client_id, quarter_start, item, state, done_by, note)
    values (p_client, qs, p_item, p_state, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''))
    on conflict (client_id, quarter_start, item) do update set state = excluded.state, done_at = now(), done_by = auth.uid(), note = excluded.note;
  end if;
end;
$$;

/** Raises unless the quarter starting p_start is ready to close: ended, earlier quarters settled, Inbox clear, checklist done. */
create or replace function private.check_quarter_ready(p_client uuid, p_start date) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
  b public.client_books;
  g date;
  n integer;
begin
  select * into c from public.clients where id = p_client;
  select * into b from public.client_books where client_id = p_client;
  if private.quarter_end(p_start) >= (now() at time zone 'Asia/Manila')::date then
    raise exception '% has not ended yet', private.quarter_label(p_start) using errcode = '22023';
  end if;
  for g in select gs::date from generate_series(c.quarterly_from, p_start - interval '3 months', interval '3 months') gs loop
    if not private.quarter_settled(p_client, g) then
      raise exception 'Close % first', private.quarter_label(g) using errcode = '22023';
    end if;
  end loop;
  for g in select gs::date from generate_series(p_start, private.quarter_end(p_start), interval '1 month') gs loop
    if g >= date_trunc('month', b.books_start)::date then perform private.check_inbox_clear(p_client, g); end if;
  end loop;
  select 7 - count(*) into n from public.quarter_close_checks where client_id = p_client and quarter_start = p_start;
  if n > 0 then
    raise exception '% step% of the quarter-close checklist % not done yet', n, case when n = 1 then '' else 's' end, case when n = 1 then 'is' else 'are' end
      using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ask, and close.
-- ---------------------------------------------------------------------------

/** The preparer (any staff assigned to the client, or the Owner) asks the reviewer to close a quarter. */
create or replace function public.request_books_quarter_close(p_client uuid, p_quarter date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  qs date;
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(p_client) then
    raise exception 'Only staff assigned to this client can ask to close a quarter' using errcode = '42501';
  end if;
  qs := private.books_close_quarter(p_client, p_quarter);
  if private.quarter_closed(p_client, qs) then raise exception '% is already closed', private.quarter_label(qs) using errcode = '22023'; end if;
  if exists (select 1 from public.books_quarter_closes
             where client_id = p_client and quarter_start = qs and requested_at is not null and (closed_at is null or reopened_at is not null)) then
    raise exception 'Closing % is already requested', private.quarter_label(qs) using errcode = '22023';
  end if;
  perform private.check_quarter_ready(p_client, qs);
  insert into public.books_quarter_closes (client_id, quarter_start, quarter_end, requested_by, requested_at)
  values (p_client, qs, private.quarter_end(qs), auth.uid(), now())
  on conflict (client_id, quarter_start) do update set requested_by = auth.uid(), requested_at = now();
end;
$$;

/** The client's reviewer, or the Owner, closes a quarter of the Books: its three months lock. */
create or replace function public.close_books_quarter(p_client uuid, p_quarter date, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  qs date;
  b public.client_books;
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not (private.is_owner() or private.is_assigned(p_client, 'reviewer')) then
    raise exception 'Only the client''s reviewer or the Owner closes a quarter' using errcode = '42501';
  end if;
  qs := private.books_close_quarter(p_client, p_quarter);
  if private.quarter_closed(p_client, qs) then raise exception '% is already closed', private.quarter_label(qs) using errcode = '22023'; end if;
  perform private.check_quarter_ready(p_client, qs);
  select * into b from public.client_books where client_id = p_client;

  insert into public.books_month_locks (client_id, month, source, note)
  select p_client, g::date, 'reviewer', 'Quarter closed: ' || private.quarter_label(qs)
  from generate_series(qs, private.quarter_end(qs), interval '1 month') g
  where g::date >= date_trunc('month', b.books_start)::date
  on conflict (client_id, month) do nothing;

  insert into public.books_quarter_closes (client_id, quarter_start, quarter_end, closed_by, closed_at, note)
  values (p_client, qs, private.quarter_end(qs), auth.uid(), now(), nullif(btrim(p_note), ''))
  on conflict (client_id, quarter_start) do update
    set closed_by = auth.uid(), closed_at = now(), note = excluded.note, reopened_at = null;

  update public.books_lock_requests set status = 'approved', decided_by = auth.uid(), decided_at = now()
    where client_id = p_client and month between qs and private.quarter_end(qs) and kind = 'lock' and status = 'requested';
  -- A return's months reopened by an unlock are locked again once every month is.
  update public.ledger_amendments a
    set status = 'relocked', relocked_by = auth.uid(), relocked_at = now(),
        changes_note = coalesce(nullif(btrim(p_note), ''), 'Quarter closed again by the reviewer')
    where a.client_id = p_client and a.status = 'reopened'
      and not exists (
        select 1 from generate_series(date_trunc('month', a.period_start), a.period_end, interval '1 month') g
        where not exists (select 1 from public.books_month_locks l where l.client_id = p_client and l.month = g::date)
      );
end;
$$;

-- Unlocking a month of a closed quarter (the existing unlock request) reopens the quarter.
create or replace function private.reopen_quarter_on_unlock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.books_quarter_closes
    set reopened_at = now(), requested_by = null, requested_at = null
    where client_id = old.client_id and old.month between quarter_start and quarter_end
      and closed_at is not null and reopened_at is null;
  return null;
end;
$$;

create trigger reopen_quarter after delete on public.books_month_locks
  for each row execute function private.reopen_quarter_on_unlock();

-- ---------------------------------------------------------------------------
-- What the UI shows.
-- ---------------------------------------------------------------------------

/**
 * The four quarters of the client's taxable year that starts on p_year_start: open,
 * close_requested, closed or reopened ('monthly' before the quarterly close applies), the
 * documents still in the Inbox, the checklist steps done, the client's cutoff (the 10th)
 * and the close target (the 15th), and whether closing is late.
 */
create or replace function public.books_quarter_status(p_client uuid, p_year_start date)
returns table (
  quarter_start date, quarter_end date, status text, months_locked integer, waiting_documents integer,
  checks_done integer, cutoff date, close_target date, late boolean,
  requested_by uuid, requested_at timestamptz, closed_by uuid, closed_at timestamptz, note text, reopened_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with q as (
    select gs::date as qs, private.quarter_end(gs::date) as qe
    from generate_series(p_year_start, p_year_start + interval '9 months', interval '3 months') gs
  )
  select q.qs, q.qe,
         case when c.quarterly_from is null or q.qs < c.quarterly_from then 'monthly'
              when k.closed_at is not null and k.reopened_at is null then 'closed'
              when k.reopened_at is not null and k.requested_at is null then 'reopened'
              when k.requested_at is not null then 'close_requested'
              else 'open' end,
         (select count(*)::integer from generate_series(q.qs, q.qe, interval '1 month') g where private.books_locked_by(p_client, g::date) is not null),
         (select coalesce(sum(private.books_inbox_waiting(p_client, g::date)), 0)::integer from generate_series(q.qs, q.qe, interval '1 month') g),
         (select count(*)::integer from public.quarter_close_checks x where x.client_id = p_client and x.quarter_start = q.qs),
         (q.qe + 10)::date, (q.qe + 15)::date,
         (c.quarterly_from is not null and q.qs >= c.quarterly_from and not private.quarter_settled(p_client, q.qs)
          and (now() at time zone 'Asia/Manila')::date > (q.qe + 15)::date),
         k.requested_by, k.requested_at, k.closed_by, k.closed_at, k.note, k.reopened_at
  from q
  join public.clients c on c.id = p_client
  left join public.books_quarter_closes k on k.client_id = p_client and k.quarter_start = q.qs
  where private.is_staff() and private.can_access_client(p_client)
    and p_year_start = private.taxable_year_start(p_year_start, c.fiscal_year_end_month)
  order by q.qs
$$;

/**
 * Quarters that have ended and are not closed yet, for the clients the caller can see:
 * for the Filings page and the reminders. Late once the 15th has passed.
 */
create or replace function public.quarters_to_close(p_today date default null)
returns table (
  client_id uuid, client_name text, quarter_start date, quarter_end date, cutoff date, close_target date,
  late boolean, close_requested boolean, waiting_documents integer
)
language sql stable security definer set search_path = '' as $$
  with t as (select coalesce(p_today, (now() at time zone 'Asia/Manila')::date) as today),
  q as (
    select c.id, c.name, gs::date as qs, private.quarter_end(gs::date) as qe
    from public.clients c
    join public.client_books b on b.client_id = c.id
    cross join t
    cross join lateral generate_series(c.quarterly_from, t.today, interval '3 months') gs
    where c.quarterly_from is not null and private.is_staff() and private.can_access_client(c.id)
      and private.quarter_end(gs::date) < t.today
  )
  select q.id, q.name, q.qs, q.qe, (q.qe + 10)::date, (q.qe + 15)::date,
         t.today > (q.qe + 15)::date,
         coalesce(k.requested_at is not null, false),
         (select coalesce(sum(private.books_inbox_waiting(q.id, g::date)), 0)::integer from generate_series(q.qs, q.qe, interval '1 month') g)
  from q
  cross join t
  left join public.books_quarter_closes k on k.client_id = q.id and k.quarter_start = q.qs
  where not private.quarter_settled(q.id, q.qs)
  order by q.qe, q.name
$$;

revoke execute on function public.set_quarter_close_check(uuid, date, text, text, text) from public, anon;
revoke execute on function public.request_books_quarter_close(uuid, date) from public, anon;
revoke execute on function public.close_books_quarter(uuid, date, text) from public, anon;
revoke execute on function public.books_quarter_status(uuid, date) from public, anon;
revoke execute on function public.quarters_to_close(date) from public, anon;
grant execute on function public.set_quarter_close_check(uuid, date, text, text, text) to authenticated;
grant execute on function public.request_books_quarter_close(uuid, date) to authenticated;
grant execute on function public.close_books_quarter(uuid, date, text) to authenticated;
grant execute on function public.books_quarter_status(uuid, date) to authenticated;
grant execute on function public.quarters_to_close(date) to authenticated;
