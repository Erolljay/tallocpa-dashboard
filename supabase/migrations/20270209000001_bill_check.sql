-- The Owner checks every bill before the client sees it (Owner, 26 December 2026).
--
-- Staff still make and send their clients' bills (20270130000001). What changes: an item
-- put on a statement by staff, or by "Run billing for all ready", waits for the Owner's
-- check. Until then the client sees nothing of it: not on the portal (Home, Billing, the
-- statement), not through the share link, and no notice or email goes out.
--
--   client_dues.checked_at    when the Owner checked the item; null on a statement = held.
--   client_dues.sent_amount   the amount the client was shown, to tell when it changed.
--   soas.released_at          when the client first saw the statement.
--   bill_returns              the Owner sent the bill back to the pod, with a note. A table
--                             of its own, so the client's login never reads the note.
--
-- The hold is per item, because a client has one statement a month: items added to a
-- statement already sent wait on their own, and what the client saw before stays. An item
-- whose amount, wording or statement changes after the check waits again.
--
-- A bill the Owner makes for one client (Run billing on that client, New Bill) is checked
-- by making it. Everything already on a statement when this runs was sent: it counts as
-- checked.

alter table public.client_dues
  add column checked_at timestamptz,
  add column checked_by uuid references auth.users (id),
  add column sent_amount numeric(18, 2);
alter table public.soas
  add column released_at timestamptz;

create table public.bill_returns (
  soa_id uuid primary key references public.soas (id) on delete cascade,
  note text not null check (length(btrim(note)) between 1 and 500),
  returned_by uuid references auth.users (id),
  returned_at timestamptz not null default now()
);
create trigger audit after insert or update or delete on public.bill_returns for each row execute function private.audit();
alter table public.bill_returns enable row level security;
-- Read only, the Owner and the client's staff with Billing; changed by the functions below.
create policy bill_returns_read on public.bill_returns for select to authenticated
  using (private.is_owner() or exists (select 1 from public.soas s where s.id = soa_id and s.client_id = any ((select private.billing_client_ids('view'))::uuid[])));

update public.client_dues set checked_at = created_at, sent_amount = amount where soa_id is not null;
update public.soas set released_at = created_at;

create index client_dues_held_idx on public.client_dues (soa_id) where soa_id is not null and checked_at is null and waived_at is null;

-- The view with the check at the end (a replaced view keeps its first columns).
create or replace view public.due_balances with (security_invoker = true) as
select
  d.id, d.client_id, d.soa_id, d.kind, d.description, d.amount, d.due_on, d.period_month, d.filing_instance_id,
  d.waived_at, d.waived_by, d.waive_reason, d.created_by, d.created_at,
  coalesce(p.paid, 0)::numeric(18, 2) as paid,
  (case when d.waived_at is not null then 0 else d.amount - coalesce(p.paid, 0) end)::numeric(18, 2) as open_amount,
  d.checked_at
from public.client_dues d
left join (select due_id, sum(amount) as paid from public.payment_allocations group by due_id) p on p.due_id = d.id;

/** A checked item that changes waits for the Owner's check again. */
create or replace function private.recheck_changed_due() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.checked_at is not null and new.checked_at is not distinct from old.checked_at
     and (new.amount, new.description, new.soa_id) is distinct from (old.amount, old.description, old.soa_id) then
    new.checked_at := null;
    new.checked_by := null;
  end if;
  return new;
end;
$$;
create trigger recheck_changed_due before update on public.client_dues
  for each row execute function private.recheck_changed_due();

/** Whether the client has anything to see on this statement. */
create or replace function private.bill_shown(p_soa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soas s where s.id = p_soa and s.released_at is not null)
    and exists (select 1 from public.client_dues d where d.soa_id = p_soa and d.checked_at is not null)
$$;
revoke all on function private.recheck_changed_due() from public, anon, authenticated;
revoke all on function private.bill_shown(uuid) from public, anon;
grant execute on function private.bill_shown(uuid) to authenticated;

-- The client reads only what is checked. The Owner's and the staff's own policies stay.
drop policy soas_read on public.soas;
create policy soas_read on public.soas for select to authenticated
  using (private.is_owner() or (released_at is not null and private.is_client_user(client_id) and private.bill_shown(id)));
drop policy dues_read on public.client_dues;
create policy dues_read on public.client_dues for select to authenticated
  using (private.is_owner() or (checked_at is not null and private.is_client_user(client_id)));

-- ---------------------------------------------------------------------------
-- Billing no longer tells the client; the check does.
-- ---------------------------------------------------------------------------
drop trigger notify on public.soas;
drop function private.notify_statement();

/** The client's credit, oldest due first (as 20261201000001), leaving held items alone. */
create or replace function private.apply_credit(p_client uuid) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  due record;
  dep record;
  take numeric(18, 2);
  need numeric(18, 2);
  applied numeric(18, 2) := 0;
begin
  for due in
    select id, open_amount from public.due_balances
    where client_id = p_client and open_amount > 0
      -- Not on an item the client has not been shown yet.
      and (soa_id is null or checked_at is not null)
    order by due_on, created_at, id
  loop
    need := due.open_amount;
    for dep in
      select id, unallocated from public.deposit_balances
      where client_id = p_client and unallocated > 0
      order by received_on, created_at, id
    loop
      exit when need <= 0;
      take := least(need, dep.unallocated);
      insert into public.payment_allocations (deposit_id, due_id, amount, created_by, from_credit) values (dep.id, due.id, take, auth.uid(), true);
      need := need - take;
      applied := applied + take;
    end loop;
  end loop;
  return applied;
end;
$$;

/** One client's billing run, as 20270129000001 without the notice to the client. */
create or replace function private.bill_client(p_client uuid, p_billing_date date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  s public.soas;
  changed integer := 0;
  added integer := 0;
  issued boolean := false;
  n integer;
begin
  select cl.id, cl.code, cl.payment_mode, b.soa_payment_days into c
    from public.clients cl join public.brands b on b.id = cl.brand_id
    where cl.id = p_client;
  if c.id is null then raise exception 'Client not found' using errcode = 'P0002'; end if;

  -- Any client: a return of a client who pays the BIR directly can be billed when the Owner
  -- chose so on the return (its BIR payment).
  if true then
    -- A return re-prepared with a different tax due updates its due, if no more than that is paid.
    update public.client_dues d set amount = f.tax_due
      from public.filing_instances f, public.due_balances b
      where d.filing_instance_id = f.id and b.id = d.id and d.client_id = c.id and d.waived_at is null
        and f.tax_due > 0 and d.amount <> f.tax_due and f.tax_due >= b.paid;
    get diagnostics n = row_count;
    changed := changed + n;
  end if;

  -- The month's statement (the latest one, for months issued before monthly statements).
  select * into s from public.soas
    where client_id = c.id and billing_month = p_billing_date - (extract(day from p_billing_date)::integer - 1)
    order by billing_date desc, created_at desc
    limit 1
    for update;
  -- A statement only when there is something on it.
  if s.id is null and exists (select 1 from private.ready_to_bill(p_billing_date, c.id)) then
    insert into public.soas (client_id, billing_date, reference, due_on, created_by)
    values (c.id, p_billing_date, c.code || '-' || to_char(p_billing_date, 'YYYY-MM'), p_billing_date + c.soa_payment_days, auth.uid())
    returning * into s;
    changed := changed + 1;
    issued := true;
  end if;
  if s.id is null then
    return changed > 0;
  end if;

  -- Billed later in the month: the statement is paid by the latest billing date + payment days.
  if not issued and p_billing_date + c.soa_payment_days > s.due_on then
    update public.soas set due_on = p_billing_date + c.soa_payment_days where id = s.id returning * into s;
  end if;

  -- Every retainer month not yet billed goes on the statement, each its own due.
  insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on, period_month, created_by)
  select c.id, s.id, 'retainer', r.description, r.amount, s.due_on, r.period_month, auth.uid()
  from private.ready_to_bill(p_billing_date, c.id) r
  where r.kind = 'retainer'
  order by r.period_month;
  get diagnostics n = row_count;
  added := added + n;

  insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on, filing_instance_id, created_by)
  select c.id, s.id, 'tax', r.description, r.amount, f.due_date, f.id, auth.uid()
  from private.ready_to_bill(p_billing_date, c.id) r
  join public.filing_instances f on f.id = r.filing_instance_id
  where r.kind = 'tax';
  get diagnostics n = row_count;
  added := added + n;

  -- Contributions and other charges entered since the last billing.
  update public.client_dues set soa_id = s.id where client_id = c.id and soa_id is null and waived_at is null;
  get diagnostics n = row_count;
  added := added + n;
  changed := changed + added;

  -- Nobody is told here: the client hears about it when the Owner has checked the bill
  -- (private.release_bill).

  if private.apply_credit(c.id) > 0 then changed := changed + 1; end if;
  return changed > 0;
end;
$$;

/**
 * Shows the items to the client: marks them checked, tells the client, and uses any
 * credit on them. With p_pay_days the pay-by date counts from today, so a bill that
 * waited still gives the client the brand's payment days; a tax keeps its BIR deadline.
 */
create or replace function private.release_bill(p_soa uuid, p_dues uuid[], p_pay_days boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  s public.soas;
  shown boolean := private.bill_shown(p_soa);
  pay_by date;
  total numeric;
  n integer;
begin
  select * into s from public.soas where id = p_soa for update;
  if s.id is null then raise exception 'Statement not found' using errcode = 'P0002'; end if;
  pay_by := s.due_on;
  if p_pay_days then
    select greatest(s.due_on, private.manila_today() + b.soa_payment_days) into pay_by
      from public.clients c join public.brands b on b.id = c.brand_id where c.id = s.client_id;
  end if;
  update public.client_dues
    set checked_at = now(), checked_by = auth.uid(), sent_amount = amount,
        due_on = case when kind = 'retainer' then greatest(due_on, pay_by) else due_on end
    where soa_id = s.id and id = any (p_dues) and checked_at is null and waived_at is null;
  get diagnostics n = row_count;
  if n = 0 then return 0; end if;
  update public.soas
    set released_at = coalesce(released_at, now()), due_on = pay_by
    where id = s.id returning * into s;
  delete from public.bill_returns where soa_id = s.id;
  select coalesce(sum(amount), 0) into total from public.client_dues where soa_id = s.id and checked_at is not null and waived_at is null;
  perform private.notify(private.client_portal_ids(s.client_id), 'statement_issued',
    case when shown then 'Statement of account updated: ₱' else 'New statement of account: ₱' end || to_char(total, 'FM999,999,999,990.00'),
    case when shown then 'New items were added to statement ' else 'Statement ' end || s.reference || ', due ' || to_char(s.due_on, 'FMMonth FMDD, YYYY')
      || '. Pay through any channel in Billing and upload the proof.',
    '/portal/billing/' || s.id, s.client_id);
  perform private.apply_credit(s.client_id);
  return n;
end;
$$;
revoke all on function private.release_bill(uuid, uuid[], boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Running billing: as 20270130000001; the Owner's bill for one client is checked at once.
-- ---------------------------------------------------------------------------
create or replace function public.run_billing(p_billing_date date, p_client uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  waiting uuid[];
  touched boolean;
  s record;
begin
  if p_billing_date is null then raise exception 'Choose the billing date' using errcode = '22023'; end if;
  if p_client is null then
    if not private.is_owner() then
      raise exception 'Only the Owner runs billing for all clients' using errcode = '42501';
    end if;
    return private.run_billing(p_billing_date);
  end if;
  if not private.can_bill(p_client) then
    raise exception 'You can bill only the clients assigned to you, with Billing access' using errcode = '42501';
  end if;
  select coalesce(array_agg(id), '{}') into waiting from public.client_dues
    where client_id = p_client and soa_id is not null and checked_at is null and waived_at is null;
  touched := private.bill_client(p_client, p_billing_date);
  if private.is_owner() then
    -- The Owner billed this one client, seeing its items: they are checked. What staff
    -- billed before still waits.
    for s in
      select soa_id, array_agg(id) as dues from public.client_dues
      where client_id = p_client and soa_id is not null and checked_at is null and waived_at is null and id <> all (waiting)
      group by soa_id
    loop
      perform private.release_bill(s.soa_id, s.dues, false);
    end loop;
  end if;
  return case when touched then 1 else 0 end;
end;
$$;

/** The statement's share link, as 20270130000002: only once the Owner has checked the bill. */
create or replace function public.soa_share_token(p_soa uuid, p_renew boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t text;
  c uuid;
begin
  select share_token, client_id into t, c from public.soas where id = p_soa for update;
  if not found then
    if not private.is_owner() then
      raise exception 'Only the Owner or the client''s staff with Billing access share statements' using errcode = '42501';
    end if;
    raise exception 'Statement not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or c = any (private.billing_client_ids('view'))) then
    raise exception 'Only the Owner or the client''s staff with Billing access share statements' using errcode = '42501';
  end if;
  if not private.bill_shown(p_soa) then
    raise exception 'This bill waits for the Owner''s check. The link is ready once it is checked' using errcode = '22023';
  end if;
  if t is null or p_renew then
    update public.soas set share_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where id = p_soa returning share_token into t;
  end if;
  return t;
end;
$$;

/** Nightly notices to the Owner, as 20270130000002, plus tax on a bill not checked yet. */
create or replace function public.run_unbilled_tax_alerts(p_date date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d date := coalesce(p_date, private.manila_today());
  u record;
  n integer := 0;
  v_href text;
begin
  for u in
    select x.*, cl.name as client_name
    from private.unbilled_taxes(d) x
    join public.clients cl on cl.id = x.client_id
    where x.urgent and cl.status in ('onboarding', 'active')
    order by x.due_date, cl.name
  loop
    v_href := '/app/collections/' || u.client_id || '#tax-' || u.filing_instance_id;
    continue when exists (select 1 from public.notifications nt where nt.kind = 'tax_unbilled' and nt.href = v_href);
    perform private.notify(
      private.owner_ids(), 'tax_unbilled',
      'Tax not billed: ' || u.form || ' ' || u.period_label || ', ' || u.client_name,
      case
        when u.status in ('owner_approved', 'filed') then
          'The return is ' || case u.status when 'filed' then 'filed' else 'approved' end || ' but its tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00')
          || ' is not on a statement. Bill the client from Billing.'
        when u.days_to_due < 0 then
          'The BIR deadline was ' || to_char(u.due_date, 'FMMonth FMDD, YYYY') || ' and the tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00') || ' is not on a statement.'
        else
          'The BIR deadline is ' || to_char(u.due_date, 'FMMonth FMDD, YYYY') || ' and the tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00') || ' is not on a statement yet.'
      end,
      v_href, u.client_id);
    n := n + 1;
  end loop;

  -- Tax on a bill the Owner has not checked, two days or less from its BIR deadline: the
  -- client cannot pay what they have not seen.
  for u in
    select d2.id as due_id, d2.amount, f.form, f.period_label, f.due_date, cl.id as client_id, cl.name as client_name, d2.soa_id
    from public.client_dues d2
    join public.filing_instances f on f.id = d2.filing_instance_id
    join public.clients cl on cl.id = d2.client_id
    where d2.soa_id is not null and d2.checked_at is null and d2.waived_at is null
      and f.due_date - d <= 2 and cl.status in ('onboarding', 'active')
    order by f.due_date, cl.name
  loop
    v_href := '/app/approvals/bills#item-' || u.due_id;
    continue when exists (select 1 from public.notifications nt where nt.kind = 'tax_unbilled' and nt.href = v_href);
    perform private.notify(
      private.owner_ids(), 'tax_unbilled',
      'Bill waiting for your check: ' || u.form || ' ' || u.period_label || ', ' || u.client_name,
      'The BIR deadline ' || case when u.due_date < d then 'was ' else 'is ' end || to_char(u.due_date, 'FMMonth FMDD, YYYY')
        || ' and the client has not seen the tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00') || ' yet.',
      v_href, u.client_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Bills held: the Collections Clerk and the scores leave them out.
-- ---------------------------------------------------------------------------
create or replace function public.ai_receivables()
returns table (
  client_id uuid,
  client_code text,
  client_name text,
  client_status text,
  due_id uuid,
  statement text,
  statement_date date,
  kind text,
  description text,
  due_on date,
  amount numeric(18, 2),
  paid numeric(18, 2),
  open_amount numeric(18, 2),
  client_credit numeric(18, 2),
  proof_waiting boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_collections_caller();
begin
  if me.user_id is null then
    raise exception 'Only the switched-on Collections Clerk can read receivables' using errcode = '42501';
  end if;
  return query
    select c.id, c.code, c.name, c.status, d.id, s.reference, s.billing_date, d.kind, d.description, d.due_on,
           d.amount, d.paid, d.open_amount,
           coalesce((select sum(b.unallocated) from public.deposit_balances b where b.client_id = c.id), 0)::numeric(18, 2),
           exists (select 1 from public.payment_proofs p where p.soa_id = s.id and p.status = 'for_verification')
    from public.due_balances d
    join public.soas s on s.id = d.soa_id
    join public.clients c on c.id = d.client_id
    where d.client_id = any (private.ai_client_ids()) and d.open_amount > 0
      -- Only what the client has been shown: never a reminder for a bill not checked yet.
      and d.checked_at is not null
    order by d.due_on, c.name, s.reference, d.description;
end;
$$;

create or replace function public.ai_client_payments(p_client uuid, p_since date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_collections_caller();
  out jsonb;
begin
  if me.user_id is null then
    raise exception 'Only the switched-on Collections Clerk can read payment history' using errcode = '42501';
  end if;
  if not (p_client = any (private.ai_client_ids())) then
    raise exception 'Not one of your clients' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'billed', coalesce((
      select jsonb_agg(jsonb_build_object(
        'statement', s.reference, 'statement_date', s.billing_date, 'kind', d.kind, 'description', d.description,
        'due_on', d.due_on, 'amount', d.amount, 'paid', d.paid, 'open', d.open_amount, 'waived', d.waived_at is not null,
        'paid_in_full_on', case when d.waived_at is null and d.open_amount = 0 then (
          select max(dep.received_on) from public.payment_allocations a
          join public.client_deposits dep on dep.id = a.deposit_id
          where a.due_id = d.id and dep.voided_at is null
        ) end
      ) order by d.due_on, s.reference, d.description)
      from public.due_balances d join public.soas s on s.id = d.soa_id
      where d.client_id = p_client and s.billing_date >= p_since and d.checked_at is not null
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('received_on', dep.received_on, 'amount', dep.amount, 'method', dep.method, 'voided', dep.voided_at is not null)
        order by dep.received_on, dep.created_at)
      from public.client_deposits dep
      where dep.client_id = p_client and dep.received_on >= p_since
    ), '[]'::jsonb),
    'credit', coalesce((select sum(b.unallocated) from public.deposit_balances b where b.client_id = p_client), 0),
    'proofs_waiting', (select count(*) from public.payment_proofs p where p.client_id = p_client and p.status = 'for_verification')
  ) into out;
  return out;
end;
$$;

/** As 20261231000003; an item the client has not been shown is not late. */
create or replace function public.client_scorecard(p_from date, p_to date, p_today date default null)
returns table (client_id uuid, month date, cycles_due int, cycles_missed int, documents int, documents_returned int, documents_late int, dues_due int, dues_late int, filings_due int, filings_late int, late_client int)
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := coalesce(p_today, private.manila_today());
  from_m date := date_trunc('month', p_from)::date;
  to_end date := (date_trunc('month', p_to) + interval '1 month - 1 day')::date;
begin
  perform private.require_owner_scores();
  return query
  with cyc as (
    select y.client_id, y.period as m, count(*)::int as due, count(*) filter (where y.missed_cutoff)::int as missed
    from public.document_cycles y
    where y.cutoff_date < today and y.period between from_m and to_end
    group by 1, 2
  ),
  docs as (
    select d.client_id, d.document_month as m, count(*)::int as n,
           count(*) filter (where d.return_reason is not null)::int as returned,
           count(*) filter (where d.late)::int as late
    from public.documents d
    where private.is_submission(d.doc_type) and not d.prior_year and d.status not in ('uploading', 'split')
      and d.document_month between from_m and to_end
    group by 1, 2
  ),
  dues as (
    select du.client_id, date_trunc('month', du.due_on)::date as m, count(*)::int as due,
           count(*) filter (where du.amount > coalesce((
             select sum(a.amount) from public.payment_allocations a
             join public.client_deposits dep on dep.id = a.deposit_id
             where a.due_id = du.id and dep.voided_at is null and dep.received_on <= du.due_on
           ), 0))::int as late
    from public.client_dues du
    where du.waived_at is null and (du.soa_id is null or du.checked_at is not null) and du.due_on < today and du.due_on between from_m and to_end
    group by 1, 2
  ),
  fil as (
    select fi.client_id, date_trunc('month', fi.due_date)::date as m, count(*)::int as due
    from public.filing_instances fi
    where fi.due_date < today and fi.due_date between from_m and to_end
    group by 1, 2
  ),
  lf as (
    select l.client_id, date_trunc('month', l.due_date)::date as m, count(*)::int as late,
           count(*) filter (where l.cause = 'client')::int as by_client
    from private.late_filing_causes(from_m, to_end, today) l
    group by 1, 2
  ),
  k as (
    select c.client_id, c.m from cyc c union select d.client_id, d.m from docs d
    union select u.client_id, u.m from dues u union select f.client_id, f.m from fil f
  )
  select k.client_id, k.m,
         coalesce(cyc.due, 0), coalesce(cyc.missed, 0),
         coalesce(docs.n, 0), coalesce(docs.returned, 0), coalesce(docs.late, 0),
         coalesce(dues.due, 0), coalesce(dues.late, 0),
         coalesce(fil.due, 0), coalesce(lf.late, 0), coalesce(lf.by_client, 0)
  from k
  left join cyc on cyc.client_id = k.client_id and cyc.m = k.m
  left join docs on docs.client_id = k.client_id and docs.m = k.m
  left join dues on dues.client_id = k.client_id and dues.m = k.m
  left join fil on fil.client_id = k.client_id and fil.m = k.m
  left join lf on lf.client_id = k.client_id and lf.m = k.m
  order by k.client_id, k.m;
end;
$$;

/** As 20270104000001; tax the client was not shown before the deadline is not the client's delay. */
create or replace function private.late_filing_causes(p_from date, p_to date, p_today date)
returns table (
  filing_id uuid, client_id uuid, form text, period_label text, period_end date, due_date date, filed_on date,
  status text, preparer uuid, missed_cutoff boolean, late_documents boolean, waited_for_client boolean, unpaid_tax boolean, cause text
)
language sql stable security definer set search_path = '' as $$
  with f as (
    select fi.*, date_trunc('month', fi.period_end)::date as last_month
    from public.filing_instances fi
    where fi.due_date between p_from and p_to
      and fi.due_date < p_today
      and (fi.filed_on > fi.due_date or (fi.filed_on is null and fi.status not in ('filed', 'paid', 'proof_uploaded')))
      -- An amended return has no statutory deadline of its own: not scored as late.
      and fi.amendment_no = 0
      -- Catch-up returns were filed before the client came to the app: not scored.
      and not fi.catch_up
      and not private.catch_up_covers(fi.client_id, fi.period_end)
  ),
  x as (
    select
      f.*,
      coalesce(y.missed_cutoff, false) as missed,
      coalesce(y.cutoff_date is not null and exists (
        select 1 from public.documents d
        where d.client_id = f.client_id
          and d.document_month between date_trunc('month', f.period_start)::date and f.last_month
          and private.is_submission(d.doc_type) and not d.prior_year and d.status <> 'uploading'
          and (d.created_at at time zone 'Asia/Manila')::date > y.cutoff_date
      ), false) as late_docs,
      (
        exists (select 1 from public.filing_events e where e.filing_instance_id = f.id and e.action = 'review'
                and (e.created_at at time zone 'Asia/Manila')::date <= f.due_date)
        and not exists (select 1 from public.filing_events e where e.filing_instance_id = f.id and e.action = 'client_approve'
                and (e.created_at at time zone 'Asia/Manila')::date <= f.due_date)
      ) as waited,
      exists (
        select 1 from public.client_dues du
        where du.filing_instance_id = f.id and du.waived_at is null
          -- Not the client's doing while the bill waited for the Owner's check.
          and (du.soa_id is null or (du.checked_at at time zone 'Asia/Manila')::date <= f.due_date)
          and du.amount > coalesce((
            select sum(a.amount) from public.payment_allocations a
            join public.client_deposits dep on dep.id = a.deposit_id
            where a.due_id = du.id and dep.voided_at is null and dep.received_on <= f.due_date
          ), 0)
      ) as unpaid,
      coalesce(
        (select e.actor from public.filing_events e where e.filing_instance_id = f.id and e.action = 'prepare'
         order by e.created_at desc, e.id desc limit 1),
        (select sa.user_id from public.staff_assignments sa where sa.client_id = f.client_id and sa.role = 'preparer'
         order by sa.created_at, sa.user_id limit 1)
      ) as prep
    from f
    left join public.document_cycles y on y.client_id = f.client_id and y.period = f.last_month
  )
  select id, client_id, form, period_label, period_end, due_date, filed_on, status, prep,
         missed, late_docs, waited, unpaid,
         case when missed or late_docs or waited or unpaid then 'client' else 'staff' end
  from x
$$;

-- ---------------------------------------------------------------------------
-- The pod's side of a held bill.
-- ---------------------------------------------------------------------------

/** Takes a fee or charge typed by hand off a bill that is still held, so it can be entered again. */
create or replace function public.remove_held_charge(p_due uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.client_dues;
begin
  select * into d from public.client_dues where id = p_due for update;
  if d.id is null or not private.can_bill(d.client_id) then
    raise exception 'Only the Owner or the client''s staff with Billing access change a bill' using errcode = '42501';
  end if;
  if d.soa_id is null or d.checked_at is not null or d.waived_at is not null then
    raise exception 'Only an item still waiting for the Owner''s check can be taken off' using errcode = '22023';
  end if;
  if d.kind not in ('other', 'contribution')
     or d.sent_amount is not null
     or exists (select 1 from public.contribution_remittances r where r.due_id = d.id)
     or exists (select 1 from public.staff_tasks t where t.due_id = d.id)
     or exists (select 1 from public.late_surcharges l where l.due_id = d.id)
     or exists (select 1 from public.payment_allocations a where a.due_id = d.id) then
    raise exception 'This item comes from the return, retainer, task or remittance behind it, or was already sent or paid: correct it there, or ask the Owner' using errcode = '22023';
  end if;
  delete from public.client_dues where id = d.id;
end;
$$;

/** The pod corrected a bill the Owner sent back: it waits for the check again. */
create or replace function public.resubmit_bill(p_soa uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.soas;
begin
  select * into s from public.soas where id = p_soa for update;
  if s.id is null or not private.can_bill(s.client_id) then
    raise exception 'Only the Owner or the client''s staff with Billing access change a bill' using errcode = '42501';
  end if;
  delete from public.bill_returns where soa_id = s.id;
  if not found then raise exception 'This bill was not sent back' using errcode = '22023'; end if;
end;
$$;

revoke all on function public.remove_held_charge(uuid) from public, anon;
revoke all on function public.resubmit_bill(uuid) from public, anon;
grant execute on function public.remove_held_charge(uuid) to authenticated;
grant execute on function public.resubmit_bill(uuid) to authenticated;
