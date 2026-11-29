-- Client access checked once per query, not once per row.
--
-- The read policies written as
--     private.is_staff() and private.can_access_client(client_id)
--     private.can_access_client(client_id)
-- call can_access_client, which looks up the caller's assignment, for every row a
-- query touches. For a client with 5,000 entries a month the trial balance reads
-- 180,000 journal lines a year: with these policies it took 18 seconds after one
-- year and 37 after two (the API stops a statement at 8), against 0.3 seconds for
-- the same query without them.
--
-- The same rule, evaluated once: the Owner sees every client; anyone else sees the
-- clients in private.my_client_ids() (computed once per statement as an InitPlan).
-- The rows each person can read do not change. Policies of any other shape are
-- left as they are.
--
-- Also: books_return_sources_all and books_parallel_run_all, the same rows as
-- books_return_sources and books_parallel_run in one value, so the API's row cap
-- cannot cut a return's sources short (below).

/**
 * The clients private.can_access_client() lets the caller into, other than through
 * being the Owner: assigned (with an active staff profile), or the client user of
 * a client whose portal is not closed. Same rule as can_access_client.
 */
create or replace function private.my_client_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.client_id), '{}'::uuid[])
  from (
    select sa.client_id
    from public.staff_assignments sa
    join public.staff_profiles sp on sp.user_id = sa.user_id and sp.active
    where sa.user_id = auth.uid()
    union
    select cu.client_id
    from public.client_users cu
    where cu.user_id = auth.uid() and private.client_portal_state(cu.client_id) <> 'closed'
  ) x
$$;
revoke all on function private.my_client_ids() from public;
grant execute on function private.my_client_ids() to authenticated;

do $$
declare
  p record;
  staff_only constant text := '(private.is_staff() AND private.can_access_client(client_id))';
  anyone constant text := 'private.can_access_client(client_id)';
  fast_access constant text := '((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]))';
  changed int := 0;
begin
  for p in
    select tablename, policyname, qual from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual in (staff_only, anyone)
  loop
    execute format(
      'alter policy %I on public.%I using (%s)',
      p.policyname, p.tablename,
      case when p.qual = staff_only then '(select private.is_staff()) and ' || fast_access else fast_access end
    );
    changed := changed + 1;
  end loop;
  -- Fewer would mean the policies are written differently than expected: stop here
  -- rather than leave the books slow without anyone noticing.
  if changed < 39 then
    raise exception 'Expected at least 39 client read policies to rewrite, found %', changed;
  end if;
end $$;

-- Every row of a return's sources in one value. The API returns at most "Max rows"
-- rows (1,000 by default) of a function returning a table and drops the rest
-- without an error, so a quarter with more invoices than that understated the
-- return. One jsonb value is not cut. Same rows, same order, same refusals: these
-- run under the caller's rights and call the functions they wrap.
create or replace function public.books_return_sources_all(p_filing uuid, p_from date default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) - 'ordinality' order by s.ordinality), '[]'::jsonb)
  from public.books_return_sources(p_filing, p_from) with ordinality s
$$;
revoke execute on function public.books_return_sources_all(uuid, date) from public, anon;
grant execute on function public.books_return_sources_all(uuid, date) to authenticated;

create or replace function public.books_parallel_run_all(p_client uuid, p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) - 'ordinality' order by s.ordinality), '[]'::jsonb)
  from public.books_parallel_run(p_client, p_from, p_to) with ordinality s
$$;
revoke execute on function public.books_parallel_run_all(uuid, date, date) from public, anon;
grant execute on function public.books_parallel_run_all(uuid, date, date) to authenticated;
