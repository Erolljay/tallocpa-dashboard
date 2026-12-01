-- Owner deletes: a client, a return (filing instance) or a registration case entered by
-- mistake. Only the Owner, and only work that has not gone to the BIR or been completed:
--
--   delete_filing(id, reason)       a return not yet filed (not filed, paid or proof uploaded),
--                                   with no amended return after it and not billed. The
--                                   period is remembered in filing_dismissals so the daily
--                                   filing run does not create it again.
--   delete_registration_case(id)    an open or cancelled case (a completed one is history).
--   delete_client(id)               a client with no filed returns, no journal entries, and
--                                   none of the records kept on file (documents, payroll,
--                                   registers, batch uploads, audit cases: those foreign keys
--                                   restrict). Archive such a client instead.
--
-- Each returns the storage objects of the rows it removed (bucket, path), so the app can
-- remove the files too. The rows' own audit triggers log the deletes.
--
-- AI employees: no policy here, and the functions refuse anyone but the Owner.

create table public.filing_dismissals (
  obligation_id uuid not null references public.obligations (id) on delete cascade,
  period_end date not null,
  client_id uuid not null references public.clients (id) on delete cascade,
  form text not null,
  period_label text not null,
  reason text not null check (btrim(reason) <> ''),
  dismissed_by uuid references auth.users (id),
  dismissed_at timestamptz not null default now(),
  primary key (obligation_id, period_end)
);

alter table public.filing_dismissals enable row level security;
create policy filing_dismissals_owner_read on public.filing_dismissals for select to authenticated using (private.is_owner());

create or replace function public.delete_filing(p_filing uuid, p_reason text)
returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
begin
  if not private.is_owner() then raise exception 'Only the Owner deletes a return.'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Give the reason for deleting the return.'; end if;
  select * into f from public.filing_instances where id = p_filing for update;
  if not found then raise exception 'Return not found.'; end if;
  if f.status in ('filed', 'paid', 'proof_uploaded') then
    raise exception 'This return was filed with the BIR. A filed return cannot be deleted; file an amended return instead.';
  end if;
  if exists (select 1 from public.filing_instances a where a.amends = f.id) then
    raise exception 'An amended return follows this one. Delete the amended return first.';
  end if;
  if exists (select 1 from public.client_dues d where d.filing_instance_id = f.id) then
    raise exception 'This return is billed to the client. Remove the charge first.';
  end if;

  return query select 'filing-files'::text, ff.storage_path from public.filing_files ff where ff.filing_instance_id = f.id;

  -- The original return of a period would come back on the next filing run.
  if f.amendment_no = 0 then
    insert into public.filing_dismissals (obligation_id, period_end, client_id, form, period_label, reason, dismissed_by)
    values (f.obligation_id, f.period_end, f.client_id, f.form, f.period_label, btrim(p_reason), auth.uid())
    on conflict (obligation_id, period_end) do update set reason = excluded.reason, dismissed_by = excluded.dismissed_by, dismissed_at = now();
  end if;
  delete from public.filing_instances where id = f.id;
end;
$$;

create or replace function public.delete_registration_case(p_case uuid)
returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
declare
  k public.registration_cases;
begin
  if not private.is_owner() then raise exception 'Only the Owner deletes a registration.'; end if;
  select * into k from public.registration_cases where id = p_case for update;
  if not found then raise exception 'Registration not found.'; end if;
  if k.status = 'completed' then
    raise exception 'This registration is completed and stays on file. It cannot be deleted.';
  end if;
  return query select 'registration-files'::text, sf.storage_path from public.registration_step_files sf where sf.case_id = k.id;
  delete from public.registration_cases where id = k.id;
end;
$$;

create or replace function public.delete_client(p_client uuid)
returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  ref record;
  kept boolean;
begin
  if not private.is_owner() then raise exception 'Only the Owner deletes a client.'; end if;
  select * into c from public.clients where id = p_client for update;
  if not found then raise exception 'Client not found.'; end if;
  if exists (select 1 from public.filing_instances fi where fi.client_id = c.id and fi.status in ('filed', 'paid', 'proof_uploaded')) then
    raise exception 'This client has returns filed with the BIR. Their records must be kept: archive the client instead.';
  end if;
  if exists (select 1 from public.journal_entries je where je.client_id = c.id) then
    raise exception 'This client has entries in its books. Their records must be kept: archive the client instead.';
  end if;

  return query
    select 'filing-files'::text, ff.storage_path from public.filing_files ff join public.filing_instances fi on fi.id = ff.filing_instance_id where fi.client_id = c.id
    union all
    select 'registration-files'::text, sf.storage_path from public.registration_step_files sf where sf.client_id = c.id;

  -- Records kept on file: any table whose foreign key to clients does not cascade
  -- (documents, payroll, registers, batch uploads, audit cases, ...). Checked up front
  -- so the Owner gets this message, not a foreign key error.
  for ref in
    select con.conrelid::regclass as tbl, att.attname as col
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
    where con.contype = 'f' and con.confrelid = 'public.clients'::regclass and con.confdeltype in ('r', 'a')
  loop
    execute format('select exists (select 1 from %s where %I = $1)', ref.tbl, ref.col) into kept using c.id;
    if kept then
      raise exception 'This client has documents, payroll or other records kept on file (%). Archive the client instead.', ref.tbl;
    end if;
  end loop;

  delete from public.clients where id = c.id;
end;
$$;

revoke all on function public.delete_filing(uuid, text) from public, anon;
revoke all on function public.delete_registration_case(uuid) from public, anon;
revoke all on function public.delete_client(uuid) from public, anon;
grant execute on function public.delete_filing(uuid, text) to authenticated;
grant execute on function public.delete_registration_case(uuid) to authenticated;
grant execute on function public.delete_client(uuid) to authenticated;
