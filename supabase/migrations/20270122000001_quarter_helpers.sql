-- Quarterly close, step 0 (Owner, 1 December 2026): quarters of the taxable year, and the
-- date each client's books start closing by the quarter.
--
-- From October 2026 the books are closed and locked by the quarter of the client's taxable year,
-- not by the month, and the monthly 0619-E and 1601-C no longer wait for a books lock.
-- This migration only adds what the later steps stand on; nothing behaves differently yet.
--
--   clients.quarterly_from   the first day of the first quarter closed the new way: the
--                            first quarter of the client's taxable year that starts on or
--                            after 1 October 2026. Months before it keep the month lock,
--                            and catch-up is untouched.
--
-- Quarters follow the client's taxable year (clients.fiscal_year_end_month). The
-- withholding returns stay on calendar quarters. Mirrors src/lib/periods/quarter.ts.

/** The first day of the taxable year (ending in fye_month) that holds d. */
create or replace function private.taxable_year_start(d date, fye_month int) returns date
language sql immutable as $$
  select make_date(extract(year from d)::int - case when extract(month from d)::int >= (fye_month % 12) + 1 then 0 else 1 end,
                   (fye_month % 12) + 1, 1)
$$;

/** The first day of the quarter of the taxable year (ending in fye_month) that holds d. */
create or replace function private.quarter_start(d date, fye_month int) returns date
language sql immutable as $$
  select (private.taxable_year_start(d, fye_month)
          + make_interval(months => (((extract(year from d)::int - extract(year from private.taxable_year_start(d, fye_month))::int) * 12
                                      + extract(month from d)::int - extract(month from private.taxable_year_start(d, fye_month))::int) / 3) * 3))::date
$$;

/** The last day of the quarter that starts on p_start. */
create or replace function private.quarter_end(p_start date) returns date
language sql immutable as $$
  select (p_start + interval '3 months' - interval '1 day')::date
$$;

/** The first quarter of the taxable year (ending in fye_month) that starts on or after d. */
create or replace function private.first_quarter_on_or_after(d date, fye_month int) returns date
language sql immutable as $$
  select case when private.quarter_start(d, fye_month) >= d then private.quarter_start(d, fye_month)
              else (private.quarter_start(d, fye_month) + interval '3 months')::date end
$$;

/** The first day of the client's quarter that holds p_date. */
create or replace function private.client_quarter_start(p_client uuid, p_date date) returns date
language sql stable security definer set search_path = '' as $$
  select private.quarter_start(p_date, c.fiscal_year_end_month) from public.clients c where c.id = p_client
$$;

/**
 * The firm starts closing by the quarter with October to December 2026 (Owner, 1 December
 * 2026): months of that quarter already locked stay locked, and December closes with it.
 */
create or replace function private.quarterly_start() returns date
language sql immutable as $$ select date '2026-10-01' $$;

alter table public.clients add column quarterly_from date
  check (quarterly_from is null or quarterly_from = date_trunc('month', quarterly_from)::date);
comment on column public.clients.quarterly_from is
  'The first day of the first quarter whose books close by the quarter (migration 20270122000001). Months before it keep the month lock. Null: never.';

update public.clients set quarterly_from = private.first_quarter_on_or_after(private.quarterly_start(), fiscal_year_end_month);

-- A new client starts on the quarterly close; a changed year end moves the date with it.
-- Only the Owner changes the date by hand.
create or replace function private.set_quarterly_from() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.quarterly_from is null then
      new.quarterly_from := private.first_quarter_on_or_after(private.quarterly_start(), new.fiscal_year_end_month);
    end if;
    return new;
  end if;
  if new.quarterly_from is distinct from old.quarterly_from then
    if auth.uid() is not null and not private.is_owner() then
      raise exception 'Only the Owner changes when a client''s books start closing by the quarter' using errcode = '42501';
    end if;
    if new.quarterly_from is not null and new.quarterly_from <> private.quarter_start(new.quarterly_from, new.fiscal_year_end_month) then
      raise exception 'The quarterly close starts on the first day of a quarter of the client''s taxable year' using errcode = '22023';
    end if;
  elsif new.fiscal_year_end_month is distinct from old.fiscal_year_end_month and new.quarterly_from is not null then
    new.quarterly_from := private.first_quarter_on_or_after(new.quarterly_from, new.fiscal_year_end_month);
  end if;
  return new;
end;
$$;

create trigger set_quarterly_from before insert or update of quarterly_from, fiscal_year_end_month on public.clients
  for each row execute function private.set_quarterly_from();

/** p_date falls in the months the client's books close by the quarter. */
create or replace function private.quarterly_applies(p_client uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p_date >= c.quarterly_from from public.clients c where c.id = p_client), false)
$$;
