-- Staff bill their own clients (Owner, 9 December 2026). Amends decision 16c.
--
-- The Owner's workflow: the staff member who handles a client creates that client's bill
-- and sends it. What changes:
--
-- 1. A new module, Billing, in Settings → Staff access. It starts at No access for
--    Reviewers and Staff in every brand, so nothing changes for anyone until the Owner
--    gives it to a role or a person.
--
-- 2. With Edit, a Reviewer or Staff member may, for the clients assigned to them only:
--    see Ready to bill, add a fee or charge (New Bill, Add a Fee or Charge), bill one
--    client now (public.run_billing with a client), and make or renew the statement's
--    share link to send to the client (public.soa_share_token).
--    With View: the same pages, read only.
--    Either way they read their assigned clients' statements, billed items, payments,
--    payment allocations and uploaded proofs of payment (read only), so they can follow up.
--
-- 3. Still the Owner's alone: recording and voiding payments, verifying or rejecting
--    proofs, applying credit, waiving an item, approving or waiving late-submission
--    surcharges, marking contributions remitted, cash for remittance, and "Run billing for
--    all ready" (public.run_billing without a client).
--
-- A staff member with client scope 'all' (attaches files for every client) still bills
-- only the clients assigned to them. AI employees have no staff_profiles row, so none of
-- this reaches them.

-- ---------------------------------------------------------------------------
-- The Billing module, closed by default.
-- ---------------------------------------------------------------------------

/** The modules a level can be set for. Keep in step with MODULES in src/lib/access/modules.ts. */
create or replace function private.access_modules() returns text[]
language sql immutable as $$
  select array[
    'tasks', 'calendar',
    'clients', 'contacts', 'parties', 'requests', 'registrations',
    'documents', 'books', 'payroll',
    'filings', 'review', 'remittances', 'bir_mail', 'audit',
    'leads', 'billing'
  ]
$$;

/** Modules that start at No access for Reviewers and Staff: the Owner opens them. */
create or replace function private.closed_modules() returns text[]
language sql immutable as $$
  select array['billing']
$$;

insert into public.staff_role_access (brand_id, role, module, level)
select b.id, r.role, 'billing', 'none'
from public.brands b
cross join (values ('reviewer'), ('staff')) r (role)
on conflict do nothing;

-- A new brand starts with the same defaults (as 20270123000001, plus Billing closed).
create or replace function private.seed_role_access() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff_role_access (brand_id, role, module, level)
  select new.id, r.role, m.module,
    case when m.module = any (private.closed_modules()) or (r.role = 'staff' and m.module = 'leads') then 'none' else 'edit' end
  from (values ('reviewer'), ('staff')) r (role) cross join unnest(private.access_modules()) m (module)
  on conflict do nothing;
  return new;
end;
$$;

/**
 * The signed-in person's level in a module (as 20270123000001): the Owner always 'edit';
 * Reviewers and Staff their own level, else their role's default, else 'edit' for a
 * module added later, except a closed one (Billing), which is 'none'.
 */
create or replace function private.module_level(p_module text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when sp.user_id is null then null
    when sp.role = 'owner' then 'edit'
    else coalesce(
      (select a.level from public.staff_module_access a where a.user_id = sp.user_id and a.module = p_module),
      (select r.level from public.staff_role_access r where r.brand_id = sp.brand_id and r.role = sp.role and r.module = p_module),
      case when p_module = any (private.closed_modules()) then 'none' else 'edit' end
    )
  end
  from (select 1) one
  left join public.staff_profiles sp on sp.user_id = auth.uid() and sp.active
$$;

-- ---------------------------------------------------------------------------
-- Who bills which client.
-- ---------------------------------------------------------------------------

/**
 * The clients the signed-in Reviewer or Staff member may see in Billing ('view') or bill
 * ('edit'): those assigned to them, when their Billing level allows it. Empty for the
 * Owner (who sees everything by private.is_owner()), client contacts and AI employees.
 */
create or replace function private.billing_client_ids(p_need text default 'view') returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case
    when private.module_level('billing') = 'edit' or (p_need = 'view' and private.module_level('billing') = 'view') then (
      select coalesce(array_agg(distinct sa.client_id), '{}'::uuid[])
      from public.staff_assignments sa
      join public.staff_profiles sp on sp.user_id = sa.user_id and sp.active and sp.role <> 'owner'
      where sa.user_id = auth.uid()
    )
    else '{}'::uuid[]
  end
$$;

/** True for the Owner, or a Reviewer or Staff member with Billing Edit assigned to the client. */
create or replace function private.can_bill(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner() or target = any (private.billing_client_ids('edit'))
$$;

revoke all on function private.closed_modules() from public, anon;
revoke all on function private.billing_client_ids(text) from public, anon;
revoke all on function private.can_bill(uuid) from public, anon;
grant execute on function private.closed_modules() to authenticated;
grant execute on function private.billing_client_ids(text) to authenticated;
grant execute on function private.can_bill(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reading: staff with Billing see their assigned clients' statements and payments.
-- Added beside the Owner's and the client's own read policies; nothing is writable.
-- ---------------------------------------------------------------------------
create policy soas_read_billing on public.soas for select to authenticated
  using (client_id = any ((select private.billing_client_ids('view'))::uuid[]));
create policy dues_read_billing on public.client_dues for select to authenticated
  using (client_id = any ((select private.billing_client_ids('view'))::uuid[]));
create policy deposits_read_billing on public.client_deposits for select to authenticated
  using (client_id = any ((select private.billing_client_ids('view'))::uuid[]));
create policy allocations_read_billing on public.payment_allocations for select to authenticated using (
  exists (select 1 from public.client_deposits d where d.id = deposit_id and d.client_id = any ((select private.billing_client_ids('view'))::uuid[]))
);
create policy payment_proofs_read_billing on public.payment_proofs for select to authenticated
  using (client_id = any ((select private.billing_client_ids('view'))::uuid[]));
create policy payment_proofs_files_read_billing on storage.objects for select to authenticated using (
  bucket_id = 'payment-proofs' and private.document_client(name) = any ((select private.billing_client_ids('view'))::uuid[])
);

-- ---------------------------------------------------------------------------
-- Ready to bill: the Owner sees every client; staff with Billing their assigned ones.
-- Same rows and order as 20261209000001.
-- ---------------------------------------------------------------------------
create or replace function public.ready_to_bill(p_date date default null)
returns table (
  client_id uuid,
  client_code text,
  client_name text,
  kind text,
  description text,
  amount numeric(18, 2),
  reason text,
  days_to_due integer,
  filing_instance_id uuid,
  due_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean := private.is_owner();
  mine uuid[] := private.billing_client_ids('view');
begin
  if not v_owner and coalesce(private.module_level('billing'), 'none') not in ('view', 'edit') then
    raise exception 'Billing is not open to you. Ask the Owner for Billing access.' using errcode = '42501';
  end if;
  return query
    select r.client_id, cl.code, cl.name, r.kind, r.description, r.amount, r.reason, r.days_to_due, r.filing_instance_id, r.due_id
    from private.ready_to_bill(coalesce(p_date, private.manila_today())) r
    join public.clients cl on cl.id = r.client_id
    where cl.status in ('onboarding', 'active')
      and (v_owner or cl.id = any (mine))
    order by cl.name, cl.code,
      case r.kind when 'retainer' then 0 when 'tax' then 1 else 2 end,
      r.period_month nulls last, r.days_to_due nulls last, r.description;
end;
$$;

-- ---------------------------------------------------------------------------
-- Running billing: one client by the Owner or a staff member who bills it; every
-- client ready ("Run billing for all ready") by the Owner only. As 20261208000001.
-- ---------------------------------------------------------------------------
create or replace function public.run_billing(p_billing_date date, p_client uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if p_billing_date is null then raise exception 'Choose the billing date' using errcode = '22023'; end if;
  if p_client is null then
    if not private.is_owner() then
      raise exception 'Only the Owner runs billing for all clients' using errcode = '42501';
    end if;
    return private.run_billing(p_billing_date);
  end if;
  if not private.can_bill(p_client) then
    raise exception 'You can bill only the clients assigned to you, with Billing access' using errcode = '42501';
  end if;
  return case when private.bill_client(p_client, p_billing_date) then 1 else 0 end;
end;
$$;

-- ---------------------------------------------------------------------------
-- A fee or charge: the Owner, or a staff member who bills the client. As 20261212000004.
-- ---------------------------------------------------------------------------
create or replace function public.add_client_charge(
  p_client uuid, p_kind text, p_description text, p_amount numeric, p_due_on date, p_contribution text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  c text := nullif(trim(coalesce(p_contribution, '')), '');
begin
  if not private.can_bill(p_client) then
    raise exception 'You can bill only the clients assigned to you, with Billing access' using errcode = '42501';
  end if;
  if p_kind not in ('contribution', 'other') then raise exception 'Choose the kind of charge' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_description, '')), '') is null then raise exception 'Describe the charge' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount' using errcode = '22023'; end if;
  if round(p_amount, 2) <> p_amount then raise exception 'Use at most two decimals' using errcode = '22023'; end if;
  if p_due_on is null then raise exception 'Enter the due date' using errcode = '22023'; end if;
  if not exists (select 1 from public.clients where id = p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if p_kind = 'other' and c is not null then raise exception 'Only a contribution names an agency' using errcode = '22023'; end if;
  if p_kind = 'contribution' then
    c := coalesce(c, private.contribution_of(p_description));
    if c is null then
      raise exception 'Enter one item per agency and kind: SSS, PhilHealth or Pag-IBIG contributions, SSS loans or Pag-IBIG loans' using errcode = '22023';
    end if;
    if c not in ('sss', 'philhealth', 'pagibig', 'sss_loan', 'pagibig_loan') then raise exception 'Unknown contribution' using errcode = '22023'; end if;
  end if;
  insert into public.client_dues (client_id, kind, description, amount, due_on, created_by, contribution)
  values (p_client, p_kind, trim(p_description), p_amount, p_due_on, auth.uid(), c)
  returning id into new_id;
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- The statement's share link: the Owner, or a staff member who bills the client.
-- As 20270105000001.
-- ---------------------------------------------------------------------------
create or replace function public.soa_share_token(p_soa uuid, p_renew boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t text;
  c uuid;
begin
  select share_token, client_id into t, c from public.soas where id = p_soa for update;
  if not found then
    -- Staff who may not bill learn nothing about the statement.
    if not private.is_owner() then
      raise exception 'Only the Owner or the client''s staff with Billing access share statements' using errcode = '42501';
    end if;
    raise exception 'Statement not found' using errcode = 'P0002';
  end if;
  if not private.can_bill(c) then
    raise exception 'Only the Owner or the client''s staff with Billing access share statements' using errcode = '42501';
  end if;
  if t is null or p_renew then
    update public.soas set share_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where id = p_soa returning share_token into t;
  end if;
  return t;
end;
$$;

comment on function public.run_billing(date, uuid) is
  'Bills one client (the Owner, or staff with Billing Edit assigned to it) or, without a client, every client ready (Owner only). 20270130000001.';
