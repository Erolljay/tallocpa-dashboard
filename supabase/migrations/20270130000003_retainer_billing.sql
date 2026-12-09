-- Retainers billed in advance or in arrears, per client (Owner, 9 December 2026).
--
-- clients.retainer_billing:
--   advance  (the default, as before): a month's retainer is ready to bill from the 1st of
--            that month, so January's retainer is billed in January.
--   arrears  a month's retainer is ready to bill once the month has ended, from the 1st of
--            the next month: January's retainer is billed in February, February's in March.
-- Either way a run still bills every earlier month not yet billed, each as its own item,
-- and never a month before the engagement's start or after its end.
--
-- Every client existing at the time is set to arrears; new clients start in advance.
-- Only the Owner changes it (public.set_retainer_billing), as with engagements: staff who
-- may edit a client's details cannot change how its retainer is billed.

alter table public.clients
  add column retainer_billing text not null default 'advance' check (retainer_billing in ('advance', 'arrears'));

-- Every client at the time of this change pays in arrears (Owner, 9 December 2026);
-- a client added later starts in advance.
update public.clients set retainer_billing = 'arrears';

comment on column public.clients.retainer_billing is
  'advance: a month''s retainer is billed from the 1st of that month. arrears: from the 1st of the next month (20270130000003).';

/** Only the Owner changes how a client's retainer is billed (a signed-in non-Owner is refused). */
create or replace function private.retainer_billing_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.retainer_billing is distinct from old.retainer_billing and auth.uid() is not null and not private.is_owner() then
    raise exception 'Only the Owner changes how a client''s retainer is billed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger retainer_billing_guard before update of retainer_billing on public.clients
  for each row execute function private.retainer_billing_guard();

/** Owner: bill this client's retainer in advance or in arrears. */
create or replace function public.set_retainer_billing(p_client uuid, p_mode text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v text;
begin
  perform private.require_owner();
  if p_mode not in ('advance', 'arrears') then raise exception 'Choose in advance or in arrears' using errcode = '22023'; end if;
  update public.clients set retainer_billing = p_mode where id = p_client returning retainer_billing into v;
  if v is null then raise exception 'Client not found' using errcode = 'P0002'; end if;
  return v;
end;
$$;

revoke all on function private.retainer_billing_guard() from public, anon, authenticated;
revoke all on function public.set_retainer_billing(uuid, text) from public, anon;
grant execute on function public.set_retainer_billing(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- What is ready to bill: as 20270129000001, with the retainer's latest billable month
-- following the client's retainer_billing. Unchanged otherwise.
-- ---------------------------------------------------------------------------
create or replace function private.ready_to_bill(p_date date, p_client uuid default null)
returns table (
  client_id uuid,
  kind text,
  description text,
  amount numeric(18, 2),
  reason text,
  days_to_due integer,
  filing_instance_id uuid,
  due_id uuid,
  period_month date
)
language sql stable security definer set search_path = '' as $$
  -- Every retainer month up to the latest billable month not yet billed (or waived):
  -- the billing month for a client billed in advance, the month before it for a client
  -- billed in arrears (20270130000003).
  select rm.client_id, 'retainer', 'Monthly retainer, ' || trim(to_char(rm.first_day, 'FMMonth YYYY')),
         rm.amount, case when rm.first_day = rm.latest_month then 'retainer' else 'retainer_unbilled' end,
         null::integer, null::uuid, null::uuid, rm.first_day
  from (
    select e.client_id, m.first_day::date as first_day, t.latest_month, sum(e.monthly_retainer)::numeric(18, 2) as amount
    from public.engagements e
    join public.clients cl on cl.id = e.client_id
    cross join lateral (
      select case when cl.retainer_billing = 'arrears'
                  then (date_trunc('month', p_date) - interval '1 month')::date
                  else date_trunc('month', p_date)::date end as latest_month
    ) t
    cross join lateral generate_series(
      date_trunc('month', e.start_date),
      least(date_trunc('month', coalesce(e.end_date, p_date)), t.latest_month::timestamp),
      interval '1 month'
    ) as m (first_day)
    where (p_client is null or e.client_id = p_client)
      and (e.status = 'active' or e.end_date is not null)
      and e.start_date <= p_date
    group by e.client_id, m.first_day, t.latest_month
    having sum(e.monthly_retainer) > 0
  ) rm
  where not exists (
    select 1 from public.client_dues d where d.client_id = rm.client_id and d.kind = 'retainer' and d.period_month = rm.first_day
  )

  union all

  -- Returns the firm remits (this return's BIR payment: the client pays us, or the firm
  -- advances it): approved by the client, or reviewed and two days or less from the BIR deadline.
  -- Catch-up returns were paid when they were filed: never billed.
  select f.client_id, 'tax', 'Tax due, ' || f.form || ' ' || f.period_label, f.tax_due::numeric(18, 2),
         case when f.status = 'reviewed' then 'due_soon' else 'client_approved' end,
         (f.due_date - p_date)::integer, f.id, null::uuid, null::date
  from public.filing_instances f
  join public.clients cl on cl.id = f.client_id
  where (p_client is null or f.client_id = p_client)
    and coalesce(f.bir_payment, private.default_bir_payment(cl.payment_mode)) <> 'client_pays_bir'
    and coalesce(f.tax_due, 0) > 0
    and (f.status in ('client_approved', 'owner_approved', 'filed') or (f.status = 'reviewed' and p_date >= f.due_date - 2))
    and not f.catch_up
    and not private.catch_up_covers(f.client_id, f.period_end)
    and not exists (select 1 from public.client_dues d where d.filing_instance_id = f.id)

  union all

  -- Contributions and other charges entered and not yet on a statement.
  select d.client_id, d.kind, d.description, d.amount, 'charge', null::integer, null::uuid, d.id, null::date
  from public.client_dues d
  where (p_client is null or d.client_id = p_client) and d.soa_id is null and d.waived_at is null
$$;


revoke execute on function private.ready_to_bill(date, uuid) from public, anon, authenticated;
