-- Late payroll, step 2 (Owner, 1 December 2026): a reason on every late payroll, and a late
-- payroll sent through the portal is loaded in one step.
--
--   the reason      payroll_entries.carried_reason says why the pay was loaded in a later
--                   month ("Client sent it late", "Client's decision to defer"). The policy:
--                   the client was late, so the pay goes to the next month's 1601-C; when the
--                   firm made the error, the 1601-C of the month is amended instead.
--   the portal      a client's register for a month whose 1601-C is filed is loaded into the
--                   next open month of the same year as a carried run, and that load marks
--                   the submission posted: save_payroll_month accepts a submission of the
--                   month the entries are carried from, not only of the month it saves into.

alter table public.payroll_entries add column carried_reason text;
comment on column public.payroll_entries.carried_reason is
  'Why this pay was loaded in a later month than its own (set with carried_from; migration 20270122000008).';

-- Late payrolls loaded before the reason was asked for. The filed-month lock is off for this one statement.
alter table public.payroll_entries disable trigger lock_filed_month;
update public.payroll_entries set carried_reason = 'Not recorded' where carried_from is not null;
alter table public.payroll_entries enable trigger lock_filed_month;

alter table public.payroll_entries add constraint payroll_entries_carried_reason_check
  check ((carried_from is null) = (carried_reason is null) and (carried_reason is null or btrim(carried_reason) <> ''));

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
    insert into public.payroll_entries (client_id, employee_id, pay_month, pay_period_end, carried_from, carried_reason, taxable_compensation, adjustment, note)
    values (p_client, (e ->> 'employee_id')::uuid, p_month, nullif(e ->> 'pay_period_end', '')::date, nullif(e ->> 'carried_from', '')::date, nullif(btrim(e ->> 'carried_reason'), ''),
            coalesce((e ->> 'taxable_compensation')::numeric, 0), coalesce((e ->> 'adjustment')::numeric, 0), nullif(btrim(e ->> 'note'), ''))
    returning id into new_id;
    insert into public.payroll_entry_lines (entry_id, client_id, item_id, amount)
    select new_id, p_client, (l ->> 'item_id')::uuid, sum((l ->> 'amount')::numeric)
    from jsonb_array_elements(coalesce(e -> 'lines', '[]'::jsonb)) l
    group by (l ->> 'item_id')::uuid
    having sum((l ->> 'amount')::numeric) <> 0;
  end loop;
  if p_submission is not null then
    -- A submission is posted into its own month, or (a late payroll) into the month its rows are carried to.
    update public.payroll_submissions set status = 'posted'
    where id = p_submission and client_id = p_client
      and (pay_month = p_month
           or pay_month in (select nullif(y ->> 'carried_from', '')::date from jsonb_array_elements(p_entries) y));
    if not found then
      raise exception 'Payroll submission not found for this client and month.' using errcode = 'P0002';
    end if;
  end if;
  return n;
end;
$$;
