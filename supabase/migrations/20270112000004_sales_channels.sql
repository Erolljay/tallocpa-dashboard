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

-- The Onboarding Officer sees the same new checklist item as staff.
create or replace function public.ai_onboarding_facts(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_caller_with_client_data();
  facts jsonb;
begin
  if me.user_id is null then
    raise exception 'Only a switched-on AI employee with client data can read onboarding facts' using errcode = '42501';
  end if;
  if not (p_client = any (private.ai_client_ids())) then
    raise exception 'Not one of your clients' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'client_id', c.id,
    'status', c.status,
    'fiscal_year_end_month', c.fiscal_year_end_month,
    'files', jsonb_build_object(
      'proposal', (select count(*) from public.client_files f where f.client_id = c.id and f.kind = 'proposal') + (case when acc.id is null then 0 else 1 end),
      'contract', (select count(*) from public.client_files f where f.client_id = c.id and f.kind = 'contract') + (case when acc.id is null then 0 else 1 end),
      'contract_signed', acc.id is not null or exists (select 1 from public.client_files f where f.client_id = c.id and f.kind = 'contract' and f.signed_on is not null)
    ),
    'engagement_active', exists (select 1 from public.engagements e where e.client_id = c.id and e.status = 'active'),
    'engagements', coalesce((
      select jsonb_agg(jsonb_build_object('service_line', e.service_line, 'monthly_retainer', e.monthly_retainer, 'status', e.status, 'start_date', e.start_date) order by e.start_date)
      from public.engagements e where e.client_id = c.id
    ), '[]'::jsonb),
    'accepted_proposal', case when acc.id is null then null else jsonb_build_object('accepted_on', acc.accepted_at::date, 'monthly_retainer', acc.monthly_retainer) end,
    'tax_types', coalesce(reg.tax_types, '[]'::jsonb),
    'registration_date', reg.registration_date,
    'obligations', (select count(*) from public.obligations o where o.client_id = c.id),
    'has_payroll_obligation', exists (select 1 from public.obligations o where o.client_id = c.id and o.form = '1601-C'),
    'preparer', exists (select 1 from public.staff_assignments a where a.client_id = c.id and a.role = 'preparer'),
    'reviewer', exists (select 1 from public.staff_assignments a where a.client_id = c.id and a.role = 'reviewer'),
    'portal_users', (select count(*) from public.client_users u where u.client_id = c.id),
    'portal_signed_in', exists (select 1 from public.client_users u join auth.users au on au.id = u.user_id where u.client_id = c.id and au.last_sign_in_at is not null),
    'books_start', (select b.books_start from public.client_books b where b.client_id = c.id),
    'opening_posted', exists (select 1 from public.journal_entries j where j.client_id = c.id and j.source = 'opening' and j.status = 'posted'),
    'batch_uploads', (select count(*) from public.batch_uploads bu where bu.client_id = c.id),
    'uses_pos', c.uses_pos,
    'manual_invoices', c.manual_invoices,
    'pos_machines', (select count(*) from public.client_pos_machines m where m.client_id = c.id and m.active),
    'employees', (select count(*) from public.employees em where em.client_id = c.id),
    'ticks', coalesce((select jsonb_agg(jsonb_build_object('item', t.item, 'at', t.done_at::date, 'note', t.note)) from public.onboarding_ticks t where t.client_id = c.id), '[]'::jsonb)
  )
  into facts
  from public.clients c
  left join lateral (
    select p.id, p.accepted_at, p.monthly_retainer
    from public.proposals p join public.leads l on l.id = p.lead_id
    where l.client_id = c.id and p.status = 'accepted'
    order by p.accepted_at desc limit 1
  ) acc on true
  left join lateral (
    select r.tax_types, r.registration_date from public.client_registrations r where r.client_id = c.id order by r.created_at desc limit 1
  ) reg on true
  where c.id = p_client;
  return facts;
end;
$$;
