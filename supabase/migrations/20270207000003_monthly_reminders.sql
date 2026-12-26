-- The monthly document reminders (Owner, 26 December 2026): the maker's first, on the 20th
-- of the month itself, for the documents of the first and second week; the approver's second,
-- shortly before the cutoff, when documents are still missing. The cutoff stays each client's
-- own submission_cutoff_day.
--
--   When                          To        Only if                         How
--   the 20th of the month         maker     always                          bell, phone, email
--   3 days before the cutoff      approver  documents are still missing     bell, phone, email
--   the day before the cutoff     maker     nothing came in at all          email (as before)
--
-- The first two are ordinary notifications (private.notify), so the person's own switches,
-- Telegram and the routing by side (20270207000002) apply. Before, the request was an email
-- on the 1st of the next month. Nobody gets two reminders for one thing: the app leaves out
-- of the last email whoever got the approver's (lastReminderTo in src/lib/cycle/recipients.ts).
--
-- "Still missing" for the approver: nothing came in; or, for a client on the monthly close,
-- nothing since the month ended and the client has not confirmed the month. On the quarterly
-- close the rest is due with the quarter, and a missing payroll has its own reminder.

alter table public.document_cycles add column approver_reminded_at timestamptz;

do $$
declare def text;
begin
  select pg_get_constraintdef(c.oid) into def
  from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  if def is not null and position('documents_missing' in def) = 0 then
    execute 'alter table public.notifications drop constraint notifications_kind_check';
    execute 'alter table public.notifications add constraint notifications_kind_check '
      || replace(def, 'ARRAY[', 'ARRAY[''documents_requested''::text, ''documents_missing''::text, ');
  end if;
end;
$$;

create or replace function public.cycle_notices_due(p_today date)
returns table (cycle_id uuid, client_id uuid, kind text, period date, cutoff_date date)
language sql stable security definer set search_path = '' as $$
  with y as (
    select c.*, private.quarterly_applies(c.client_id, c.period) as quarterly,
           (c.requested_at at time zone 'Asia/Manila')::date < p_today as asked_before,
           d.any_doc, d.since_month_end, d.other_than_payroll, d.payroll
    from public.document_cycles c
    join public.clients k on k.id = c.client_id and k.status = 'active'
    cross join lateral (
      select coalesce(bool_or(private.is_submission(d.doc_type)), false) as any_doc,
             coalesce(bool_or(private.is_submission(d.doc_type)
               and (d.created_at at time zone 'Asia/Manila')::date >= (c.period + interval '1 month')::date), false) as since_month_end,
             coalesce(bool_or(private.is_submission(d.doc_type) and d.doc_type <> 'payroll'), false) as other_than_payroll,
             coalesce(bool_or(d.doc_type = 'payroll'), false) as payroll
      from public.documents d
      where d.client_id = c.client_id and d.document_month = c.period and d.status not in ('uploading', 'withdrawn')
    ) d
    where c.closed_at is null and p_today <= c.cutoff_date
  )
  -- The maker's, from the 20th of the month itself.
  select y.id, y.client_id, 'request', y.period, y.cutoff_date from y
  where y.requested_at is null and p_today >= y.period + 19
  union all
  -- The approver's, from three days before the cutoff, never the same day as the request.
  select y.id, y.client_id, case when y.any_doc then 'approver_rest' else 'approver_missing' end, y.period, y.cutoff_date from y
  where y.approver_reminded_at is null and y.asked_before and p_today >= y.cutoff_date - 3
    and y.nothing_to_submit_at is null and y.client_confirmed_at is null
    and (not y.any_doc or (not y.quarterly and not y.since_month_end))
  union all
  -- The last email, the day before the cutoff, when nothing came in.
  select y.id, y.client_id, 'reminder', y.period, y.cutoff_date from y
  where y.reminded_at is null and y.asked_before and p_today >= y.cutoff_date - 1
    and y.nothing_to_submit_at is null and not y.any_doc
  union all
  -- Or when, on the quarterly close, something came in but no payroll did.
  select y.id, y.client_id, 'payroll_reminder', y.period, y.cutoff_date from y
  where y.reminded_at is null and y.asked_before and p_today >= y.cutoff_date - 1
    and y.nothing_to_submit_at is null and y.quarterly and y.other_than_payroll and not y.payroll
    and exists (select 1 from public.employees e where e.client_id = y.client_id and e.active)
    and not exists (select 1 from public.payroll_submissions s where s.client_id = y.client_id and s.pay_month = y.period)
$$;

/**
 * Sends the maker's request or the approver's reminder of a month as a notification, once
 * (server only; the wording is src/lib/cycle/messages.ts). False when it had already gone.
 */
create or replace function public.send_cycle_notice(p_cycle uuid, p_kind text, p_title text, p_body text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
begin
  if p_kind = 'request' then
    update public.document_cycles set requested_at = now() where id = p_cycle and requested_at is null returning client_id into who;
  elsif p_kind = 'approver_reminder' then
    update public.document_cycles set approver_reminded_at = now() where id = p_cycle and approver_reminded_at is null returning client_id into who;
  else
    raise exception 'Unknown notice %', p_kind using errcode = '22023';
  end if;
  if who is null then return false; end if;
  perform private.notify(private.client_portal_ids(who), case p_kind when 'request' then 'documents_requested' else 'documents_missing' end,
    p_title, p_body, '/portal/upload', who);
  return true;
end;
$$;
revoke execute on function public.send_cycle_notice(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.send_cycle_notice(uuid, text, text, text) to service_role;
