-- A late payroll carried into a month stands beside the month's own payroll.
--
-- post_payroll refused the month's whole payroll once any other run of the month was in
-- the Books, because editing the month merges its half-month runs into one. A carried late
-- payroll (payroll_entries.carried_from, migration 20270122000007) is never merged: the
-- month's grid, register and save leave it alone. So it no longer stands in the way, and
-- its entry in the Books is named for the month the pay belongs to.

create or replace function public.post_payroll(p_client uuid, p_month date, p_period_end date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  -- The run's key: its pay period's end, or the month's first day for the whole month.
  k date := coalesce(p_period_end, date_trunc('month', p_month)::date);
  dated date := coalesce(p_period_end, (date_trunc('month', p_month) + interval '1 month - 1 day')::date);
  r jsonb;
  e uuid;
  -- The month the pay belongs to, when this run is a late payroll carried into the month.
  late date := (select min(c.carried_from) from public.payroll_entries c
                where c.client_id = p_client and c.pay_month = date_trunc('month', p_month)::date and c.pay_period_end = p_period_end);
begin
  if not private.can_keep_books(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can post to its books' using errcode = '42501';
  end if;
  -- Everything dated in a month grosses up to the month (as taxify): editing the grid merges the
  -- month's runs into one. Posting that whole-month run on top of runs already in the books would
  -- book the pay twice.
  if p_period_end is null and exists (
    select 1 from public.payroll_postings p join public.journal_entries j on j.id = p.entry_id
    where p.client_id = p_client and p.pay_month = m and p.period_end <> k and j.status <> 'reversed'
      -- A late payroll carried in from an earlier month is never merged into the month: it does not stand in the way.
      and not exists (select 1 from public.payroll_entries c
                      where c.client_id = p.client_id and c.pay_month = p.pay_month and c.pay_period_end = p.period_end and c.carried_from is not null)
  ) then
    raise exception 'Payroll runs of this month are already in the books; reverse them first, or book the change by journal entry' using errcode = '22023';
  end if;
  if exists (select 1 from public.payroll_postings p join public.journal_entries j on j.id = p.entry_id
             where p.client_id = p_client and p.period_end = k and j.status <> 'reversed') then
    raise exception 'This payroll is already in the books; reverse its entry to post it again' using errcode = '22023';
  end if;
  r := public.payroll_run(p_client, m, p_period_end);
  if jsonb_array_length(r -> 'problems') > 0 then raise exception '%', r -> 'problems' ->> 0 using errcode = '22023'; end if;
  if jsonb_array_length(r -> 'lines') < 2 then raise exception 'There is no payroll to post for this period' using errcode = '22023'; end if;
  e := private.insert_entry(p_client, dated, 'cash_disbursements', 'manual',
         case when late is not null then 'Late payroll of ' || to_char(late, 'FMMonth YYYY') || ', in ' || to_char(m, 'FMMonth YYYY')
              else 'Payroll ' || case when p_period_end is null then to_char(m, 'FMMonth YYYY') else to_char(m, 'FMMonth') || ' ' || case when extract(day from k) <= 15 then '1' else '16' end || '–' || to_char(k, 'FMDD, YYYY') end end,
         'PAY ' || to_char(dated, 'YYYY-MM-DD') || case when p_period_end is null then ' (month)' else '' end,
         (select jsonb_agg(jsonb_build_object('account_id', x ->> 'account_id', 'debit', x ->> 'debit', 'credit', x ->> 'credit', 'description', 'Payroll')) from jsonb_array_elements(r -> 'lines') x),
         null, null);
  perform public.confirm_journal_entry(e);
  insert into public.payroll_postings (client_id, pay_month, period_end, entry_id) values (p_client, m, k, e)
  on conflict (client_id, period_end) do update set entry_id = excluded.entry_id, posted_by = auth.uid(), posted_at = now();
  return e;
end;
$$;
