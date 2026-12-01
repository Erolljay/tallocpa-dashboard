-- A reminder when the payroll is the one thing missing (Owner, 1 December 2026).
--
-- The day-before reminder went only to a client who had sent nothing for the month. In the
-- quarterly close the month's payroll is needed by the monthly cutoff for the 1601-C, so a
-- client with employees who sent receipts but no payroll is reminded too: kind
-- 'payroll_reminder'. It is sent once, as the month's reminder (mark_cycle_notice with
-- 'reminder'). Months before clients.quarterly_from, and clients with no active employee,
-- are as before.

/**
 * Cycles that need an email today (service role only): the request once the month has
 * ended; a reminder the day before the cutoff if nothing has come in yet; and, in the
 * quarterly close, a payroll reminder when other documents came in but the payroll did not.
 */
create or replace function public.cycle_notices_due(p_today date)
returns table (cycle_id uuid, client_id uuid, kind text, period date, cutoff_date date)
language sql stable security definer set search_path = '' as $$
  select y.id, y.client_id, 'request', y.period, y.cutoff_date
  from public.document_cycles y join public.clients c on c.id = y.client_id and c.status = 'active'
  where y.requested_at is null and y.closed_at is null
    and p_today >= (y.period + interval '1 month')::date and p_today <= y.cutoff_date
  union all
  select y.id, y.client_id, 'reminder', y.period, y.cutoff_date
  from public.document_cycles y join public.clients c on c.id = y.client_id and c.status = 'active'
  where y.reminded_at is null and y.requested_at is not null and y.closed_at is null
    and (y.requested_at at time zone 'Asia/Manila')::date < p_today
    and p_today >= y.cutoff_date - 1 and p_today <= y.cutoff_date
    and y.nothing_to_submit_at is null
    and not exists (
      select 1 from public.documents d
      where d.client_id = y.client_id and d.document_month = y.period and d.status <> 'uploading' and private.is_submission(d.doc_type)
    )
  union all
  select y.id, y.client_id, 'payroll_reminder', y.period, y.cutoff_date
  from public.document_cycles y join public.clients c on c.id = y.client_id and c.status = 'active'
  where y.reminded_at is null and y.requested_at is not null and y.closed_at is null
    and (y.requested_at at time zone 'Asia/Manila')::date < p_today
    and p_today >= y.cutoff_date - 1 and p_today <= y.cutoff_date
    and y.nothing_to_submit_at is null
    and private.quarterly_applies(y.client_id, y.period)
    and exists (select 1 from public.employees e where e.client_id = y.client_id and e.active)
    -- Something else came in (otherwise the reminder above goes), but no payroll did.
    and exists (
      select 1 from public.documents d
      where d.client_id = y.client_id and d.document_month = y.period and d.status <> 'uploading' and private.is_submission(d.doc_type)
        and d.doc_type <> 'payroll'
    )
    and not exists (
      select 1 from public.documents d
      where d.client_id = y.client_id and d.document_month = y.period and d.status <> 'uploading' and d.doc_type = 'payroll'
    )
    and not exists (select 1 from public.payroll_submissions s where s.client_id = y.client_id and s.pay_month = y.period)
$$;

revoke execute on function public.cycle_notices_due(date) from public, anon, authenticated;
