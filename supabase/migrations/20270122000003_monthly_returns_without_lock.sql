-- Quarterly close, step 2 (Owner, 1 December 2026): the monthly returns no longer wait for
-- a Books lock, and lock only what they declare.
--
-- From clients.quarterly_from the Books close by the quarter, so the monthly 0619-E and
-- 1601-C are prepared while their month is still open:
--
--   ready to prepare   0619-E: no purchase of the month still waiting in the Inbox.
--                      1601-C: no payroll register of the month waiting, and the month's
--                      payroll posted to the Books.
--                      Every other return: its months locked, as before (the quarter closed).
--   what it locks      once filed, a 0619-E locks the purchases with EWT withheld of its
--                      month and a 1601-C the payroll of its month, declared or new. Every
--                      other entry of the month stays open until the quarter is closed.
--   what it declared   filing_items keeps the purchases or payroll entries a monthly
--                      return was worked out from. It is written when the worksheet is
--                      saved; if the Books change afterwards, the return cannot move on
--                      until the worksheet is worked out again.
--   late item          a purchase with EWT dated in a filed month is refused with the next
--                      open month (the existing "move to the next month"), or the return is
--                      amended: an amendment of a monthly return reopens only what that
--                      return locks, not the month.
--
-- A client whose taxable year does not end in March, June, September or December has
-- quarters that do not line up with the calendar quarter of the 1601-EQ: for that client
-- the 1601-EQ works like the monthly returns.
--
-- Nothing changes for months before quarterly_from, or for catch-up returns.

-- ---------------------------------------------------------------------------
-- Which returns lock by item.
-- ---------------------------------------------------------------------------

/** p_form locks only what it declares for this client (the quarterly close). */
create or replace function private.item_lock_form(p_client uuid, p_form text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_form in ('0619-E', '1601-C')
      or (p_form = '1601-EQ' and coalesce((select c.fiscal_year_end_month % 3 <> 0 from public.clients c where c.id = p_client), false))
$$;

/** The return locks only what it declares: an item-lock form, in the quarterly close, not a catch-up return. */
create or replace function private.item_lock_filing(p_filing uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select not f.catch_up and private.item_lock_form(f.client_id, f.form) and private.quarterly_applies(f.client_id, f.period_start)
    from public.filing_instances f where f.id = p_filing), false)
$$;

/** An item-lock return covers this kind of document: withheld purchases (0619-E, 1601-EQ) or payroll (1601-C). */
create or replace function private.item_lock_covers(p_form text, p_doc_type text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(case when p_form = '1601-C' then p_doc_type = 'payroll' else p_doc_type in ('purchase_receipt_ewt', 'bir_2307_issued') end, false)
$$;

-- ---------------------------------------------------------------------------
-- The lock: a monthly return locks its own kind of document, never the month.
-- ---------------------------------------------------------------------------

create or replace function private.locking_filing(p_client uuid, p_month date, p_doc_type text) returns uuid
language sql stable security definer set search_path = '' as $$
  select f.id from public.filing_instances f
  where f.client_id = p_client
    and f.status in ('filed', 'paid', 'proof_uploaded')
    and not (f.catch_up and private.in_catch_up(f.client_id))
    and (p_doc_type is null or f.form = any (private.book_lock_forms(p_doc_type)))
    and p_month between date_trunc('month', f.period_start)::date and f.period_end
    and (not private.item_lock_filing(f.id) or private.item_lock_covers(f.form, p_doc_type))
  order by f.period_end desc
  limit 1;
$$;

create or replace function private.books_locked_by(p_client uuid, p_date date, p_doc_type text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select string_agg(f.form || ' ' || f.period_label, ', ' order by f.period_start, f.form)
     from public.filing_instances f
     where f.client_id = p_client
       and f.form = any (private.book_lock_forms(p_doc_type))
       and p_date between f.period_start and f.period_end
       and f.status in ('filed', 'paid', 'proof_uploaded')
       and not (f.catch_up and private.in_catch_up(f.client_id))
       and (not private.item_lock_filing(f.id) or private.item_lock_covers(f.form, p_doc_type))
       and not exists (
         -- An amendment of a monthly return reopens that return only; any other amendment
         -- reopens every return of its months except the monthly ones.
         select 1 from public.ledger_amendments a
         where a.client_id = p_client and a.status = 'reopened' and p_date between a.period_start and a.period_end
           and case when private.item_lock_filing(f.id)
                    then a.filing_instance_id in (select x.id from public.filing_instances x
                                                  where x.obligation_id = f.obligation_id and x.period_end = f.period_end)
                    else not private.item_lock_filing(a.filing_instance_id) end
       )
       and (private.item_lock_filing(f.id) or not exists (
         -- An unlock decided after the lock row was removed reopens a filed month too.
         select 1 from public.books_lock_requests r
         where r.client_id = p_client and r.kind = 'unlock' and r.status = 'approved'
           and r.month = date_trunc('month', p_date)::date
           and not exists (select 1 from public.books_month_locks l where l.client_id = p_client and l.month = r.month)
       ))),
    (select 'locked by the reviewer' from public.books_month_locks l
     where l.client_id = p_client and l.month = date_trunc('month', p_date)::date))
$$;

-- A purchase entered straight in the Books (no Inbox document) has no document kind, so
-- the journal lock no longer sees the monthly return. This guards it: a purchase with EWT
-- withheld cannot be added to, changed in or taken out of a month whose return is filed.
create or replace function private.book_invoice_ewt_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  why text;
begin
  if tg_op = 'UPDATE' and old.document_id is null and old.kind = 'purchase' and old.journal_entry_id is not null and old.voided_at is null
     and (old.withholding > 0 or old.withholding_code_id is not null) and private.quarterly_applies(old.client_id, old.issue_date)
     and (new.issue_date, new.withholding, new.withholding_code_id, new.subtotal, new.journal_entry_id, new.voided_at)
         is distinct from (old.issue_date, old.withholding, old.withholding_code_id, old.subtotal, old.journal_entry_id, old.voided_at) then
    why := private.books_locked_by(old.client_id, old.issue_date, 'purchase_receipt_ewt');
    if why is not null and why <> 'locked by the reviewer' then
      raise exception 'This purchase was declared on the % return: amend that return to change it', why using errcode = '42501';
    end if;
  end if;
  if new.document_id is null and new.kind = 'purchase' and new.voided_at is null
     and (new.withholding > 0 or new.withholding_code_id is not null) and private.quarterly_applies(new.client_id, new.issue_date)
     and (tg_op = 'INSERT' or (new.issue_date, new.withholding, new.withholding_code_id, new.journal_entry_id)
                               is distinct from (old.issue_date, old.withholding, old.withholding_code_id, old.journal_entry_id)) then
    why := private.books_locked_by(new.client_id, new.issue_date, 'purchase_receipt_ewt');
    if why is not null and why <> 'locked by the reviewer' then
      raise exception 'The % return is already filed: date this purchase in the next month, or amend that return', why using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger ewt_lock before insert or update on public.book_invoices
  for each row execute function private.book_invoice_ewt_lock();

-- ---------------------------------------------------------------------------
-- What a monthly return declared.
-- ---------------------------------------------------------------------------

create table public.filing_items (
  id uuid primary key default gen_random_uuid(),
  filing_instance_id uuid not null references public.filing_instances (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  book_invoice_id uuid references public.book_invoices (id) on delete cascade,
  payroll_entry_id uuid references public.payroll_entries (id) on delete cascade,
  month date not null,
  -- Income payment or taxable compensation, and the tax withheld on it.
  base numeric(18, 2) not null default 0,
  tax numeric(18, 2) not null default 0,
  atc text,
  -- What the row looked like when the worksheet was worked out.
  fingerprint text not null,
  created_at timestamptz not null default now(),
  check ((book_invoice_id is null) <> (payroll_entry_id is null))
);
comment on table public.filing_items is
  'The purchases with EWT or the payroll entries a monthly return was worked out from (migration 20270122000003). Written when its worksheet is saved; kept once filed.';
create unique index filing_items_invoice_key on public.filing_items (filing_instance_id, book_invoice_id) where book_invoice_id is not null;
create unique index filing_items_payroll_key on public.filing_items (filing_instance_id, payroll_entry_id) where payroll_entry_id is not null;
create index filing_items_client_idx on public.filing_items (client_id, month);

alter table public.filing_items enable row level security;
create policy filing_items_read on public.filing_items for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
-- AI employees: with the Books at Full access (supplier and payroll amounts). Read-only.
create policy ai_books_read on public.filing_items for select to authenticated
  using (client_id = any ((select private.ai_full_books_client_ids())::uuid[]));

/** The rows a monthly return declares, from the Books as they are now. */
create or replace function private.filing_item_rows(p_filing uuid)
returns table (book_invoice_id uuid, payroll_entry_id uuid, month date, base numeric, tax numeric, atc text, fingerprint text)
language sql stable security definer set search_path = '' as $$
  select i.id, null::uuid, date_trunc('month', i.issue_date)::date, i.subtotal, i.withholding, w.atc,
         md5(concat_ws('|', i.issue_date, i.subtotal, i.withholding, coalesce(i.withholding_code_id::text, ''), coalesce(i.party_id::text, i.party_name)))
  from public.filing_instances f
  join public.book_invoices i on i.client_id = f.client_id and i.kind = 'purchase' and i.voided_at is null
    and (i.withholding > 0 or i.withholding_code_id is not null) and i.issue_date between f.period_start and f.period_end
  join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
  left join public.tax_codes w on w.id = i.withholding_code_id
  where f.id = p_filing and f.form in ('0619-E', '1601-EQ')
  union all
  select null::uuid, e.id, e.pay_month, e.taxable_compensation,
         coalesce(sum(l.amount) filter (where it.bir_category = 'withholding_tax'), 0) + e.adjustment, null::text,
         md5(concat_ws('|', e.pay_month, coalesce(e.pay_period_end::text, ''), e.taxable_compensation, e.adjustment,
                       coalesce(string_agg(l.item_id::text || ':' || l.amount::text, ',' order by l.item_id), '')))
  from public.filing_instances f
  join public.payroll_entries e on e.client_id = f.client_id and e.pay_month between date_trunc('month', f.period_start)::date and f.period_end
  left join public.payroll_entry_lines l on l.entry_id = e.id
  left join public.payroll_items it on it.id = l.item_id
  where f.id = p_filing and f.form = '1601-C'
  group by e.id
$$;

/** Rewrites what the return declares from the Books as they are now. */
create or replace function private.snapshot_filing_items(p_filing uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.filing_items where filing_instance_id = p_filing;
  insert into public.filing_items (filing_instance_id, client_id, book_invoice_id, payroll_entry_id, month, base, tax, atc, fingerprint)
  select p_filing, f.client_id, r.book_invoice_id, r.payroll_entry_id, r.month, r.base, r.tax, r.atc, r.fingerprint
  from private.filing_item_rows(p_filing) r
  join public.filing_instances f on f.id = p_filing;
end;
$$;

/** The Books still hold exactly what the return was worked out from. */
create or replace function private.filing_items_current(p_filing uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with kept as (select book_invoice_id, payroll_entry_id, fingerprint from public.filing_items where filing_instance_id = p_filing),
       now_rows as (select book_invoice_id, payroll_entry_id, fingerprint from private.filing_item_rows(p_filing))
  select not exists (select * from kept except select * from now_rows)
     and not exists (select * from now_rows except select * from kept)
$$;

-- Saving the worksheet records what it was worked out from.
create or replace function private.filing_items_on_worksheet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.result is not null and private.item_lock_filing(new.filing_instance_id) then
    perform private.snapshot_filing_items(new.filing_instance_id);
  end if;
  return null;
end;
$$;

create trigger filing_items after insert or update on public.return_worksheets
  for each row execute function private.filing_items_on_worksheet();

-- A monthly return moves on only while the Books still hold what it was worked out from.
create or replace function private.filing_items_on_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is not distinct from old.status or new.status not in ('prepared', 'reviewed', 'owner_approved', 'filed')
     or not private.item_lock_filing(new.id) then
    return new;
  end if;
  if exists (select 1 from public.return_worksheets w where w.filing_instance_id = new.id and w.result is not null) then
    if not private.filing_items_current(new.id) then
      raise exception 'The Books changed since this return''s worksheet was worked out: open the worksheet and work it out again' using errcode = '55000';
    end if;
  elsif new.status = 'filed' then
    perform private.snapshot_filing_items(new.id);
  end if;
  return new;
end;
$$;

create trigger filing_items_status before update of status on public.filing_instances
  for each row execute function private.filing_items_on_status();

-- ---------------------------------------------------------------------------
-- Ready to prepare.
-- ---------------------------------------------------------------------------

/** Why a monthly return cannot be prepared yet, or null when it can. */
create or replace function private.filing_not_ready(p_filing uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  f public.filing_instances;
  n integer;
begin
  select * into f from public.filing_instances where id = p_filing;
  if f.form = '1601-C' then
    select count(*) into n from public.payroll_submissions s
      where s.client_id = f.client_id and s.status = 'pending' and s.pay_month between date_trunc('month', f.period_start)::date and f.period_end;
    if n > 0 then
      return format('%s payroll register%s of %s still waiting: load or return %s first', n, case when n = 1 then '' else 's' end, f.period_label, case when n = 1 then 'it' else 'them' end);
    end if;
    if exists (
      select 1 from public.payroll_entries e
      where e.client_id = f.client_id and e.pay_month between date_trunc('month', f.period_start)::date and f.period_end
        and exists (select 1 from public.client_books b where b.client_id = f.client_id and b.books_start <= f.period_end)
        and not exists (select 1 from public.payroll_postings p join public.journal_entries j on j.id = p.entry_id and j.status = 'posted'
                        where p.client_id = e.client_id and p.period_end = coalesce(e.pay_period_end, e.pay_month))
    ) then
      return format('The payroll of %s is not posted to the Books yet: post it first', f.period_label);
    end if;
    return null;
  end if;
  select count(*) into n from public.documents d
    where d.client_id = f.client_id and d.doc_type = 'purchase_receipt' and d.status in ('received', 'under_review')
      and d.document_month between date_trunc('month', f.period_start)::date and f.period_end;
  if n > 0 then
    return format('%s purchase%s of %s still in the Inbox: approve or return %s first', n, case when n = 1 then '' else 's' end, f.period_label, case when n = 1 then 'it' else 'them' end);
  end if;
  return null;
end;
$$;

/** Every month of the return's period is locked in the Books, or, for a monthly return, its items are in (raises the reason when not). */
create or replace function private.filing_books_locked(p_filing uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  why text;
begin
  if private.item_lock_filing(p_filing) then
    why := private.filing_not_ready(p_filing);
    if why is not null then raise exception '%', why using errcode = '22023'; end if;
    return true;
  end if;
  return (
    select case
      when not (f.form = any (private.book_lock_forms())) then true
      when b.client_id is null then true
      else not exists (
        select 1 from generate_series(date_trunc('month', greatest(f.period_start, b.books_start)), date_trunc('month', f.period_end), interval '1 month') g
        where private.books_locked_by(f.client_id, g::date) is null)
    end
    from public.filing_instances f
    left join public.client_books b on b.client_id = f.client_id
    where f.id = p_filing);
end;
$$;

create or replace function private.return_worksheet_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
  target uuid := case when tg_op = 'DELETE' then old.filing_instance_id else new.filing_instance_id end;
  open_months text;
begin
  if tg_op = 'UPDATE' and new.filing_instance_id <> old.filing_instance_id then
    raise exception 'A worksheet stays with its filing' using errcode = '22023';
  end if;
  select * into f from public.filing_instances where id = target;
  if f.id is null then
    -- The filing is being deleted (cascade): let the worksheet go with it.
    if tg_op = 'DELETE' then return old; end if;
    raise exception 'Filing not found' using errcode = 'P0002';
  end if;
  if f.status in ('filed', 'paid', 'proof_uploaded') then
    raise exception 'This return has been filed; its worksheet is locked' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.result is not null and f.form = any (private.book_lock_forms()) then
    if private.item_lock_filing(f.id) then
      open_months := private.filing_not_ready(f.id);
      if open_months is not null then raise exception '%', open_months using errcode = '55000'; end if;
    else
      open_months := private.books_open_months(f.client_id, f.period_start, f.period_end);
      if open_months is not null then
        raise exception 'The Books are not locked for %: lock the months before saving the worksheet', open_months using errcode = '55000';
      end if;
    end if;
  end if;
  new.client_id := f.client_id;
  return new;
end;
$$;

create or replace function public.books_return_sources(p_filing uuid, p_from date default null)
returns table (
  invoice_id uuid, source text, month date, issue_date date, reference text, party_id uuid, party_name text, party_tin text,
  slp_category text, vatable numeric, vat_exempt numeric, zero_rated numeric, non_vat numeric, vat numeric, total numeric,
  atc text, tax_code text, withholding numeric, uncoded numeric, cwt_supported boolean, cwt_followed_up_at timestamptz, document_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
declare
  f public.filing_instances;
  v_from date;
  open_months text;
begin
  select * into f from public.filing_instances where id = p_filing;
  if f.id is null or not (private.is_staff() and private.can_access_client(f.client_id)) then
    raise exception 'Filing not found' using errcode = 'P0002';
  end if;
  v_from := least(coalesce(p_from, f.period_start), f.period_start);
  if private.item_lock_filing(f.id) then
    -- A monthly return is worked out from open months, once its own documents are in.
    open_months := private.filing_not_ready(f.id);
    if open_months is not null then raise exception '%', open_months using errcode = '55000'; end if;
  else
    open_months := private.books_open_months(f.client_id, v_from, f.period_end);
    if open_months is not null then
      raise exception 'The Books are not locked for %: a return is worked out only from locked months', open_months using errcode = '55000';
    end if;
  end if;

  return query
  select s.invoice_id, s.source, s.month, s.issue_date, s.reference, s.party_id, s.party_name, s.party_tin,
         s.slp_category, s.vatable, s.vat_exempt, s.zero_rated, s.non_vat, s.vat, s.total,
         s.atc, s.tax_code, s.withholding, s.uncoded, s.cwt_supported, s.cwt_followed_up_at, s.document_id
  from private.books_sources(f.client_id, v_from, f.period_end) s
  order by s.month, s.issue_date, s.invoice_id, s.source;
end;
$$;

create or replace function public.filing_books_ready(p_filing uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when f.id is null then null
    when not (f.form = any (private.book_lock_forms())) then true
    when b.client_id is null then true
    when private.catch_up_covers(f.client_id, f.period_end) then true
    when private.item_lock_filing(f.id) then private.filing_not_ready(f.id) is null
    else not exists (
      select 1 from generate_series(date_trunc('month', greatest(f.period_start, b.books_start)), date_trunc('month', f.period_end), interval '1 month') g
      where private.books_locked_by(f.client_id, g::date) is null)
  end
  from (select 1) one
  left join public.filing_instances f on f.id = p_filing
    and ((private.is_staff() and private.can_access_client(f.client_id)) or private.acting_sees_filing(f.id))
  left join public.client_books b on b.client_id = f.client_id
$$;

-- Books still open: the months locked one by one. A quarter that has ended and is not
-- closed is listed by quarters_to_close; a monthly return never waits on a month.
create or replace function public.books_still_open(p_today date default null)
returns table (
  client_id uuid, client_name text, month date, status text, nearest_due_date date,
  filing_id uuid, form text, period_label text, filings integer
)
language sql stable security definer set search_path = '' as $$
  with t as (select coalesce(p_today, (now() at time zone 'Asia/Manila')::date) as today),
  months as (
    select b.client_id, g::date as m
    from public.client_books b
    cross join t
    cross join lateral generate_series(date_trunc('month', b.books_start), date_trunc('month', t.today), interval '1 month') g
    where private.is_staff() and private.can_access_client(b.client_id)
  ),
  open_months as (
    select * from months
    where private.books_locked_by(months.client_id, months.m) is null and not private.quarterly_applies(months.client_id, months.m)
  ),
  cov as (
    select o.client_id, o.m, f.id, f.form, f.period_label, f.due_date,
           row_number() over (partition by o.client_id, o.m order by f.due_date, f.form) as rn,
           count(*) over (partition by o.client_id, o.m) as n
    from open_months o
    join public.filing_instances f on f.client_id = o.client_id and f.form = any (private.book_lock_forms())
      and o.m between date_trunc('month', f.period_start)::date and f.period_end
      and f.status not in ('filed', 'paid', 'proof_uploaded')
      and not private.catch_up_covers(f.client_id, f.period_end)
  )
  select c.client_id, cl.name, c.m,
         case when exists (select 1 from public.books_lock_requests r where r.client_id = c.client_id and r.month = c.m and r.kind = 'lock' and r.status = 'requested')
              then 'lock_requested' else 'open' end,
         c.due_date, c.id, c.form, c.period_label, c.n::integer
  from cov c
  join public.clients cl on cl.id = c.client_id
  where c.rn = 1
  order by c.due_date, cl.name, c.m
$$;

-- ---------------------------------------------------------------------------
-- Month locks give way to the quarter close.
-- ---------------------------------------------------------------------------

create or replace function private.books_lock_month(p_client uuid, p_month date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  b public.client_books;
begin
  if p_month is null then raise exception 'Choose the month' using errcode = '22023'; end if;
  select * into b from public.client_books where client_id = p_client;
  if b.client_id is null then raise exception 'Set up the books first' using errcode = 'P0002'; end if;
  if m < date_trunc('month', b.books_start)::date then raise exception '% is before the books start', to_char(m, 'FMMonth YYYY') using errcode = '22023'; end if;
  if m > date_trunc('month', now() at time zone 'Asia/Manila')::date then
    raise exception '% has not started yet', to_char(m, 'FMMonth YYYY') using errcode = '22023';
  end if;
  if private.quarterly_applies(p_client, m) then
    raise exception '% locks with its quarter: close the quarter instead', to_char(m, 'FMMonth YYYY') using errcode = '22023';
  end if;
  return m;
end;
$$;

-- Unlocking a month does not touch the monthly returns: they do not depend on the month lock.
create or replace function private.restart_returns_on_unlock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
begin
  for f in
    select * from public.filing_instances
    where client_id = old.client_id and form = any (private.book_lock_forms())
      and old.month between date_trunc('month', period_start)::date and period_end
      and status in ('prepared', 'reviewed', 'client_approved', 'owner_approved')
      and not private.item_lock_filing(id)
    for update
  loop
    update public.filing_instances set status = 'not_started', open_query = null where id = f.id;
    insert into public.filing_events (filing_instance_id, from_status, to_status, actor, note, action, data)
    values (f.id, f.status, 'not_started', auth.uid(),
            'The Books of ' || to_char(old.month, 'FMMonth YYYY') || ' were unlocked: prepare the return again once the month is locked',
            'restart', jsonb_build_object('month', old.month));
  end loop;
  return null;
end;
$$;

create or replace function private.books_unlock(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.books_lock_requests;
  b public.client_books;
  f public.filing_instances;
  g date;
begin
  select * into r from public.books_lock_requests where id = p_request;
  select * into b from public.client_books where client_id = r.client_id;
  for f in
    select fi.* from public.filing_instances fi
    where fi.client_id = r.client_id and fi.form = any (private.book_lock_forms())
      and r.month between date_trunc('month', fi.period_start)::date and fi.period_end
      and fi.status in ('filed', 'paid', 'proof_uploaded')
      -- A monthly return keeps what it declared: unlocking the month does not flag it.
      and not private.item_lock_filing(fi.id)
      and fi.amendment_no = (select max(x.amendment_no) from public.filing_instances x
                             where x.obligation_id = fi.obligation_id and x.period_end = fi.period_end and x.status in ('filed', 'paid', 'proof_uploaded'))
  loop
    -- The return's other months stay locked.
    for g in select gs::date from generate_series(date_trunc('month', greatest(f.period_start, b.books_start)), f.period_end, interval '1 month') gs loop
      if g <> r.month and private.books_locked_by(r.client_id, g) is not null then
        insert into public.books_month_locks (client_id, month, source, note, locked_by)
        values (r.client_id, g, 'filed', 'Return filed: ' || f.form || ' ' || f.period_label, null)
        on conflict (client_id, month) do nothing;
      end if;
    end loop;
    if exists (select 1 from public.ledger_amendments where filing_instance_id = f.id and status = 'requested') then
      update public.ledger_amendments set status = 'reopened', decided_by = auth.uid(), decided_at = now(), unlock_request_id = r.id
        where filing_instance_id = f.id and status = 'requested';
    elsif not exists (select 1 from public.ledger_amendments where filing_instance_id = f.id and status = 'reopened') then
      insert into public.ledger_amendments (client_id, filing_instance_id, period_start, period_end, reason, status, decided_by, decided_at, unlock_request_id)
      values (r.client_id, f.id, greatest(f.period_start, b.books_start), f.period_end, 'Month unlocked: ' || r.reason, 'reopened', auth.uid(), now(), r.id);
    end if;
  end loop;
  delete from public.books_month_locks where client_id = r.client_id and month = r.month;
end;
$$;

-- ---------------------------------------------------------------------------
-- Moving a document to a later month.
-- ---------------------------------------------------------------------------

-- In the quarterly close a document still waiting was not declared by any return, so it
-- can be moved out of a month whose return is filed (the late purchase carried to the next
-- month; the document of a closed quarter recorded in the open one).
create or replace function public.defer_document(p_document uuid, p_to date, p_reason text) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  v_to date := date_trunc('month', p_to)::date;
  filed text;
  locked text;
  kind text;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.can_access_client(d.client_id) then raise exception 'Document not found' using errcode = 'P0002'; end if;
  if not (private.is_owner() or private.is_assigned(d.client_id, 'reviewer')) then
    raise exception 'Only the client''s reviewer or the Owner can move a document to a later period' using errcode = '42501';
  end if;
  if d.doc_type not in ('sales_invoice', 'purchase_receipt') then
    raise exception 'Only a sale or purchase can be moved to a later period' using errcode = '22023';
  end if;
  if d.status not in ('received', 'under_review', 'posted') then
    raise exception 'Only a waiting or approved document can be moved (this one is %)', d.status using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give the reason' using errcode = '22023'; end if;
  kind := private.document_lock_kind(d.id);
  if v_to is null or v_to <= d.document_month then
    raise exception 'Choose a month after %', to_char(d.document_month, 'FMMonth YYYY') using errcode = '22023';
  end if;
  filed := private.filed_for(d.client_id, d.document_month, kind);
  if filed is not null and (d.status = 'posted' or not private.quarterly_applies(d.client_id, d.document_month)) then
    raise exception 'The % return already declared this document; amend that return instead', filed using errcode = '42501';
  end if;
  filed := private.filed_for(d.client_id, v_to, kind);
  if filed is not null then
    raise exception '% is already filed (%)', to_char(v_to, 'FMMonth YYYY'), filed using errcode = '42501';
  end if;
  locked := private.books_locked_by(d.client_id, v_to, kind);
  if locked is not null then
    raise exception 'The Books for % are locked (%)', to_char(v_to, 'FMMonth YYYY'), locked using errcode = '42501';
  end if;

  if d.status = 'posted' then
    perform private.unapprove_document(d.id, 'Moved to ' || to_char(v_to, 'FMMonth YYYY') || ': ' || btrim(p_reason));
  end if;
  -- The place_document trigger moves the review month past any closed cycle.
  update public.documents
    set deferred_from = coalesce(deferred_from, document_month), deferred_reason = btrim(p_reason),
        deferred_by = auth.uid(), deferred_at = now(),
        document_month = v_to, period = greatest(period, v_to)
    where id = d.id returning * into d;
  return d;
end;
$$;

revoke execute on function private.filing_books_locked(uuid) from public, anon, authenticated;
