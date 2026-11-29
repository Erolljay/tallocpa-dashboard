-- How a client issues its invoices, asked at onboarding (Owner, 29 November 2026).
--
-- A client with a POS sends Z-readings (daily per machine, or a monthly report) as the
-- control total of its POS sales; a client may also issue manual invoices to customers
-- who ask for one. Recording which, and each machine, tells the app which Z-readings to
-- expect and how the sales register is checked.
--
--   clients.uses_pos, clients.manual_invoices   null until asked at onboarding
--   client_pos_machines   each machine: MIN, serial, PTU, branch, daily or monthly Z-reading;
--                         a machine no longer used is made inactive, never deleted
--
-- Staff who keep the client's books record them (save_sales_channels). Contacts and the
-- client's AI employees read them; no AI employee writes them.

alter table public.clients
  add column uses_pos boolean,
  add column manual_invoices boolean;

create table public.client_pos_machines (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  -- Machine Identification Number from the BIR Permit to Use.
  min text not null check (btrim(min) <> '' and length(min) <= 40),
  serial_no text check (length(serial_no) <= 60),
  ptu_number text check (length(ptu_number) <= 60),
  branch text check (length(branch) <= 120),
  z_frequency text not null default 'daily' check (z_frequency in ('daily', 'monthly')),
  active boolean not null default true,
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, min)
);
create trigger audit after insert or update or delete on public.client_pos_machines for each row execute function private.audit();
alter table public.client_pos_machines enable row level security;
create policy pos_machines_read on public.client_pos_machines for select to authenticated
  using ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]));
create policy ai_pos_machines_read on public.client_pos_machines for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));

-- Record how the client issues invoices. p_machines: [{min, serial_no, ptu_number, branch, z_frequency}],
-- the machines in use now; any other machine of the client is made inactive.
create or replace function public.save_sales_channels(p_client uuid, p_uses_pos boolean, p_manual_invoices boolean, p_machines jsonb default '[]'::jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m jsonb;
  v_min text;
  mins text[] := '{}';
begin
  if not private.can_keep_books(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can record how it issues invoices' using errcode = '42501';
  end if;
  if p_uses_pos is null or p_manual_invoices is null then raise exception 'Answer both: POS, and manual invoices' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_machines, '[]'::jsonb)) <> 'array' then raise exception 'The machines must be a list' using errcode = '22023'; end if;
  if p_uses_pos and jsonb_array_length(coalesce(p_machines, '[]'::jsonb)) = 0 then
    raise exception 'List at least one POS machine (its MIN from the Permit to Use)' using errcode = '22023';
  end if;
  if not p_uses_pos and not p_manual_invoices then
    raise exception 'A business issues invoices by POS, by hand, or both' using errcode = '22023';
  end if;

  update public.clients set uses_pos = p_uses_pos, manual_invoices = p_manual_invoices where id = p_client;
  if p_uses_pos then
    for m in select value from jsonb_array_elements(p_machines) loop
      v_min := upper(btrim(m ->> 'min'));
      if coalesce(v_min, '') = '' then raise exception 'Each machine needs its MIN' using errcode = '22023'; end if;
      if v_min = any (mins) then raise exception 'MIN % is listed twice', v_min using errcode = '22023'; end if;
      if coalesce(m ->> 'z_frequency', 'daily') not in ('daily', 'monthly') then raise exception 'Z-reading: daily or monthly' using errcode = '22023'; end if;
      mins := mins || v_min;
      insert into public.client_pos_machines (client_id, min, serial_no, ptu_number, branch, z_frequency, active)
      values (p_client, v_min, nullif(btrim(m ->> 'serial_no'), ''), nullif(btrim(m ->> 'ptu_number'), ''), nullif(btrim(m ->> 'branch'), ''),
              coalesce(m ->> 'z_frequency', 'daily'), true)
      on conflict (client_id, min) do update
        set serial_no = excluded.serial_no, ptu_number = excluded.ptu_number, branch = excluded.branch,
            z_frequency = excluded.z_frequency, active = true, updated_at = now();
    end loop;
  end if;
  update public.client_pos_machines set active = false, updated_at = now()
    where client_id = p_client and active and not (min = any (mins));
end;
$$;
revoke execute on function public.save_sales_channels(uuid, boolean, boolean, jsonb) from public, anon;
grant execute on function public.save_sales_channels(uuid, boolean, boolean, jsonb) to authenticated;

-- The Onboarding Officer sees the same new checklist item as staff. Built on the
-- wrapper of migration 20270112000001_upload_links.sql (private.ai_onboarding_facts_base),
-- keeping its upload_link fact.
create or replace function public.ai_onboarding_facts(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  facts jsonb := private.ai_onboarding_facts_base(p_client);
begin
  return facts || jsonb_build_object(
    'upload_link', exists (select 1 from public.upload_links l where l.client_id = p_client),
    'uses_pos', (select c.uses_pos from public.clients c where c.id = p_client),
    'manual_invoices', (select c.manual_invoices from public.clients c where c.id = p_client),
    'pos_machines', (select count(*) from public.client_pos_machines m where m.client_id = p_client and m.active)
  );
end;
$$;
revoke all on function public.ai_onboarding_facts(uuid) from public;
grant execute on function public.ai_onboarding_facts(uuid) to authenticated;
