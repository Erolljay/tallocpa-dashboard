-- Second Memory, build step 12 (docs/SECOND-MEMORY.md §13.1; AI-WORKFORCE §6): the
-- connector's Client Wiki tools (src/lib/wiki/ai-tools.ts) show an AI employee at Summary
-- or Full books access one page per books month, with the month's trial balance totals
-- (public.ai_trial_balance). public.books_month_status is for staff only, so this is the
-- AI employee's own: which months are in the books and whether each is locked. Nothing
-- else: no lock requests, no names, no entries. Read only; it refuses anyone else.

create or replace function public.ai_books_month_status(p_client uuid, p_year integer)
returns table (month date, status text, locked_at timestamptz, in_books boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.ai_books_level(auth.uid(), p_client) not in ('summary', 'full') then
    raise exception 'No books access for this client' using errcode = '42501';
  end if;
  return query
    with months as (
      select gs::date as m from generate_series(make_date(p_year, 1, 1), make_date(p_year, 12, 1), interval '1 month') gs
    ),
    x as (
      select ms.m,
             private.books_locked_by(p_client, ms.m) as why,
             l.locked_at as at,
             (select r.kind from public.books_lock_requests r where r.client_id = p_client and r.month = ms.m and r.status = 'requested'
              order by r.kind = 'unlock' desc, r.requested_at desc limit 1) as req
      from months ms
      left join public.books_month_locks l on l.client_id = p_client and l.month = ms.m
    )
    select x.m,
           case when x.req = 'unlock' then 'unlock_requested'
                when x.why is not null then 'locked'
                when x.req = 'lock' then 'lock_requested'
                else 'open' end,
           x.at,
           coalesce(x.m >= date_trunc('month', b.books_start)::date, false)
    from x
    left join public.client_books b on b.client_id = p_client
    order by x.m;
end;
$$;

revoke all on function public.ai_books_month_status(uuid, integer) from public, anon;
grant execute on function public.ai_books_month_status(uuid, integer) to authenticated;
