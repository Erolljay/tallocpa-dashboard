-- Quarterly close, step 6 (Owner, 1 December 2026): a late payroll is carried to the next
-- month's 1601-C.
--
-- A payroll that arrives after its month's 1601-C is filed cannot go into that month: the
-- filed return locks it. It is loaded into a later month of the same calendar year as a run
-- of its own ("late payroll of October"), so that month's 1601-C declares it and the Books
-- carry it there. payroll_entries.carried_from keeps the month the pay belongs to.
--
--   contributions   SSS, PhilHealth and Pag-IBIG stay with the month the pay belongs to:
--                   the remittances read a carried run under carried_from, not the month it
--                   was loaded in.
--   the year        a late payroll is never carried across the calendar year (the 2316 and
--                   the alphalist are by year): a late December payroll means an amended
--                   1601-C.
--
-- A carried run is keyed like any run of part of a month, by a pay_period_end inside the
-- month it is loaded in (src/lib/payroll/periods.ts gives each origin month its own day).

alter table public.payroll_entries add column carried_from date
  check (carried_from is null or (
    extract(day from carried_from) = 1 and carried_from < pay_month
    and extract(year from carried_from) = extract(year from pay_month)
    and pay_period_end is not null));
comment on column public.payroll_entries.carried_from is
  'The month this pay belongs to, when it was loaded in a later month because its own 1601-C was filed (migration 20270122000007). Contributions are remitted for this month.';

create or replace function public.save_payroll_month(p_client uuid, p_month date, p_entries jsonb, p_submission uuid default null)
returns int
language plpgsql set search_path = '' as $$
declare
  n int := 0;
  x jsonb;
  e jsonb;
  new_id uuid;
begin
  if not private.can_payroll(p_client) then
    raise exception 'Only the Owner and staff assigned to this client can change its payroll.' using errcode = '42501';
  end if;
  for x in select distinct jsonb_build_object('employee_id', y ->> 'employee_id', 'pay_period_end', nullif(y ->> 'pay_period_end', '')) from jsonb_array_elements(p_entries) y loop
    if x ->> 'pay_period_end' is null then
      -- A whole-month save replaces the month's own runs; a late payroll carried in from an earlier month stays.
      delete from public.payroll_entries where client_id = p_client and employee_id = (x ->> 'employee_id')::uuid and pay_month = p_month
        and carried_from is null;
    else
      delete from public.payroll_entries where client_id = p_client and employee_id = (x ->> 'employee_id')::uuid and pay_month = p_month
        and pay_period_end = (x ->> 'pay_period_end')::date;
    end if;
    n := n + 1;
  end loop;
  for e in select y from jsonb_array_elements(p_entries) y loop
    if jsonb_array_length(coalesce(e -> 'lines', '[]'::jsonb)) = 0
       and coalesce((e ->> 'adjustment')::numeric, 0) = 0 and nullif(btrim(e ->> 'note'), '') is null then
      continue;
    end if;
    insert into public.payroll_entries (client_id, employee_id, pay_month, pay_period_end, carried_from, taxable_compensation, adjustment, note)
    values (p_client, (e ->> 'employee_id')::uuid, p_month, nullif(e ->> 'pay_period_end', '')::date, nullif(e ->> 'carried_from', '')::date,
            coalesce((e ->> 'taxable_compensation')::numeric, 0), coalesce((e ->> 'adjustment')::numeric, 0), nullif(btrim(e ->> 'note'), ''))
    returning id into new_id;
    insert into public.payroll_entry_lines (entry_id, client_id, item_id, amount)
    select new_id, p_client, (l ->> 'item_id')::uuid, sum((l ->> 'amount')::numeric)
    from jsonb_array_elements(coalesce(e -> 'lines', '[]'::jsonb)) l
    group by (l ->> 'item_id')::uuid
    having sum((l ->> 'amount')::numeric) <> 0;
  end loop;
  if p_submission is not null then
    update public.payroll_submissions set status = 'posted'
    where id = p_submission and client_id = p_client and pay_month = p_month;
    if not found then
      raise exception 'Payroll submission not found for this client and month.' using errcode = 'P0002';
    end if;
  end if;
  return n;
end;
$$;

create or replace function private.remittance_from_payroll(p_client uuid, p_kind text, p_month date)
returns table (ee numeric, er numeric, ec numeric, employees int)
language sql stable security definer set search_path = '' as $$
  with cats as (
    select case p_kind when 'sss' then 'sss_ee' when 'philhealth' then 'phic_ee' when 'pagibig' then 'hdmf_ee' when 'sss_loan' then 'sss_loan' else 'hdmf_loan' end as ee,
           case p_kind when 'sss' then 'sss_er' when 'philhealth' then 'phic_er' when 'pagibig' then 'hdmf_er' end as er,
           case p_kind when 'sss' then 'sss_ec' end as ec
  ),
  lines as (
    select e.employee_id, i.bir_category as cat, l.amount
    from public.payroll_entries e
    join public.payroll_postings p on p.client_id = e.client_id and p.period_end = coalesce(e.pay_period_end, e.pay_month)
    join public.journal_entries j on j.id = p.entry_id and j.status = 'posted'
    join public.payroll_entry_lines l on l.entry_id = e.id
    join public.payroll_items i on i.id = l.item_id
    cross join cats
    where e.client_id = p_client and coalesce(e.carried_from, e.pay_month) = p_month and i.bir_category in (cats.ee, cats.er, cats.ec)
  )
  select coalesce(sum(amount) filter (where cat = (select ee from cats)), 0)::numeric(18, 2),
         coalesce(sum(amount) filter (where cat = (select er from cats)), 0)::numeric(18, 2),
         coalesce(sum(amount) filter (where cat = (select ec from cats)), 0)::numeric(18, 2),
         (select count(*) from (select employee_id from lines group by employee_id having sum(amount) <> 0) x)::int
  from lines
$$;

create or replace function public.remittance_employees(p_id uuid)
returns table (employee_id uuid, employee_no text, last_name text, first_name text, middle_name text, agency_no text, ee numeric, er numeric, ec numeric, total numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.contribution_remittances;
begin
  select * into r from public.contribution_remittances where id = p_id;
  if r.id is null or not (private.is_staff() and private.can_access_client(r.client_id)) then
    raise exception 'Remittance not found' using errcode = 'P0002';
  end if;
  return query
    with cats as (
      select case r.kind when 'sss' then 'sss_ee' when 'philhealth' then 'phic_ee' when 'pagibig' then 'hdmf_ee' when 'sss_loan' then 'sss_loan' else 'hdmf_loan' end as ee,
             case r.kind when 'sss' then 'sss_er' when 'philhealth' then 'phic_er' when 'pagibig' then 'hdmf_er' end as er,
             case r.kind when 'sss' then 'sss_ec' end as ec
    ),
    lines as (
      select e.employee_id, i.bir_category as cat, l.amount
      from public.payroll_entries e
      join public.payroll_postings p on p.client_id = e.client_id and p.period_end = coalesce(e.pay_period_end, e.pay_month)
      join public.journal_entries j on j.id = p.entry_id and j.status = 'posted'
      join public.payroll_entry_lines l on l.entry_id = e.id
      join public.payroll_items i on i.id = l.item_id
      cross join cats
      where e.client_id = r.client_id and coalesce(e.carried_from, e.pay_month) = r.period_month and i.bir_category in (cats.ee, cats.er, cats.ec)
    ),
    s as (
      select lines.employee_id,
             coalesce(sum(amount) filter (where cat = (select cats.ee from cats)), 0) as ee,
             coalesce(sum(amount) filter (where cat = (select cats.er from cats)), 0) as er,
             coalesce(sum(amount) filter (where cat = (select cats.ec from cats)), 0) as ec
      from lines group by lines.employee_id
    )
    select em.id, em.employee_no, em.last_name, em.first_name, em.middle_name,
           case when r.kind like 'sss%' then em.sss_no when r.kind = 'philhealth' then em.philhealth_no else em.pagibig_no end,
           s.ee::numeric(18, 2), s.er::numeric(18, 2), s.ec::numeric(18, 2), (s.ee + s.er + s.ec)::numeric(18, 2)
    from s join public.employees em on em.id = s.employee_id
    where s.ee + s.er + s.ec <> 0
    order by em.last_name, em.first_name;
end;
$$;

-- A posted run brings the remittances in line for the month it is in and for the months its pay belongs to.
create or replace function private.sync_remittances_on_posting() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  m date;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform private.sync_remittances(r.client_id, r.pay_month);
  for m in select distinct e.carried_from from public.payroll_entries e
           where e.client_id = r.client_id and e.pay_month = r.pay_month and e.pay_period_end = r.period_end and e.carried_from is not null loop
    perform private.sync_remittances(r.client_id, m);
  end loop;
  return null;
end;
$$;

create or replace function private.sync_remittances_on_reversal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p record;
  m date;
begin
  for p in select client_id, pay_month, period_end from public.payroll_postings where entry_id = new.id loop
    perform private.sync_remittances(p.client_id, p.pay_month);
    for m in select distinct e.carried_from from public.payroll_entries e
             where e.client_id = p.client_id and e.pay_month = p.pay_month and e.pay_period_end = p.period_end and e.carried_from is not null loop
      perform private.sync_remittances(p.client_id, m);
    end loop;
  end loop;
  return null;
end;
$$;
