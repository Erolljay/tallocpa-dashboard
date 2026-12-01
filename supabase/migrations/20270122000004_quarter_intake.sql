-- Quarterly close, step 3 (Owner, 1 December 2026): the quarter the client works in.
--
-- In the portal the client works in one quarter: the open one. It moves on when the firm
-- closes it. A document dated after it is still accepted and waits for its own quarter; a
-- document dated in a closed quarter is accepted too, and staff decide (reopen the quarter,
-- or record it in the open one with "move to a later period").
--
-- Where a document is counted does not change: it keeps its own month and is posted on its
-- own date. The monthly cutoff stays as the soft reminder for every document, and as the
-- required date for payroll and purchases with withholding (the monthly returns need them).

/**
 * The first day of the quarter the client works in now, or null before the quarterly close
 * applies to it. With Books: the quarter after the last one closed (never before the Books
 * or the catch-up months). Without Books nothing is ever closed, so the quarter follows the
 * calendar: the one just ended until its cutoff (the 10th), then the current one.
 */
create or replace function private.client_open_quarter(p_client uuid) returns date
language sql stable security definer set search_path = '' as $$
  with t as (select (now() at time zone 'Asia/Manila')::date as today),
  c as (
    select cl.quarterly_from, cl.fiscal_year_end_month as fye, cl.catch_up_through, b.books_start,
           private.quarter_start(t.today, cl.fiscal_year_end_month) as this_q, t.today
    from public.clients cl
    cross join t
    left join public.client_books b on b.client_id = cl.id
    where cl.id = p_client
  )
  select case
    when c.quarterly_from is null or c.today < c.quarterly_from then null
    when c.books_start is null then
      greatest(c.quarterly_from,
               case when c.today <= (c.this_q + 9) then (c.this_q - interval '3 months')::date else c.this_q end)
    else least(c.this_q, greatest(
      c.quarterly_from,
      private.quarter_start(c.books_start, c.fye),
      coalesce(private.quarter_start(c.catch_up_through + 1, c.fye), c.quarterly_from),
      coalesce((select (max(q.quarter_start) + interval '3 months')::date from public.books_quarter_closes q
                where q.client_id = p_client and q.closed_at is not null), c.quarterly_from)))
  end
  from c
$$;

/** The quarter the client works in now, with its document cutoff (the 10th) and close target (the 15th). No row before the quarterly close applies. */
create or replace function public.client_open_quarter(p_client uuid)
returns table (quarter_start date, quarter_end date, cutoff date, close_target date, quarterly_from date)
language sql stable security definer set search_path = '' as $$
  select q.qs, private.quarter_end(q.qs), (private.quarter_end(q.qs) + 10)::date, (private.quarter_end(q.qs) + 15)::date,
         (select c.quarterly_from from public.clients c where c.id = p_client)
  from (select private.client_open_quarter(p_client) as qs) q
  where q.qs is not null and private.can_access_client(p_client)
$$;

revoke execute on function public.client_open_quarter(uuid) from public, anon;
grant execute on function public.client_open_quarter(uuid) to authenticated;
