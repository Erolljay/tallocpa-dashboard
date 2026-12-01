-- A lead can be a new business: one that is not registered yet (Owner, 1 Dec 2026).
--
-- Before, a won lead could only become a client as an existing business
-- (public.convert_lead), and a business still to be registered had to go through
-- Registrations → New registration, outside the funnel and without a proposal.
-- Now the lead says whether the business is new: the website's quote form asks
-- ("Not registered yet"), and the Owner or the lead's reviewer can switch it on the
-- lead. A won new-business lead becomes the client through its registration case
-- (public.convert_lead_new_business): the client in Onboarding with no TIN, the
-- Business Registration engagement and the case's checklist, as
-- public.open_registration_case makes them, plus the monthly engagements from the
-- accepted proposal and the client's preparer and reviewer, as public.convert_lead
-- makes them. Completing the case later ends only the Business Registration
-- engagement, so the monthly services carry on.

alter table public.leads add column new_business boolean not null default false;
comment on column public.leads.new_business is 'The business is not registered yet: the lead becomes the client through a new-business registration case.';

-- The website's quote request: as in 20261214000001_lead_attribution.sql, plus
-- p_lead.new_business. A new business always asks for Business Registration.
create or replace function public.submit_lead(p_brand_code text, p_lead jsonb, p_quote jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b public.brands;
  v_staff boolean := private.is_staff();
  v_id uuid;
  a jsonb := case when jsonb_typeof(p_lead -> 'attribution') = 'object' then p_lead -> 'attribution' else '{}'::jsonb end;
  ml public.marketing_links;
  v_landing text := private.clean_text(a ->> 'landing_path', 200);
  v_touch timestamptz;
  v_new boolean := coalesce(p_lead ->> 'new_business', '') = 'true';
  v_services text[];
begin
  select * into b from public.brands where code = p_brand_code;
  if b.id is null or not (b.funnel_open or v_staff) then raise exception 'Not found' using errcode = 'P0002'; end if;

  select * into ml from public.marketing_links where brand_id = b.id and code = lower(private.clean_text(a ->> 'ref', 40));
  if v_landing is not null and (v_landing !~ '^/' or v_landing ~ '^//' or v_landing ~ '\s') then v_landing := null; end if;
  begin
    v_touch := (a ->> 'first_touch_at')::timestamptz;
  exception when others then
    v_touch := null;
  end;
  if v_touch is null or v_touch > now() or v_touch < now() - interval '1 year' then v_touch := now(); end if;

  v_services := coalesce((select array_agg(s) from jsonb_array_elements_text(p_lead -> 'services') s
                          where s in ('tax_compliance', 'bookkeeping', 'business_registration')), '{}');
  if v_new and not ('business_registration' = any (v_services)) then v_services := array_append(v_services, 'business_registration'); end if;

  insert into public.leads (brand_id, business_name, contact_name, email, mobile, taxpayer_type, services, profile, quote, message, source, test, created_by,
    utm_source, utm_medium, utm_campaign, utm_content, referrer, landing_path, marketing_link_id, first_touch_at, new_business)
  values (
    b.id, btrim(p_lead ->> 'business_name'), btrim(p_lead ->> 'contact_name'), lower(btrim(p_lead ->> 'email')),
    nullif(btrim(p_lead ->> 'mobile'), ''), p_lead ->> 'taxpayer_type',
    v_services,
    coalesce(p_lead -> 'profile', '{}'::jsonb), p_quote, left(nullif(btrim(p_lead ->> 'message'), ''), 2000),
    case when v_staff and (p_lead ->> 'source') = 'staff' then 'staff' else 'website' end,
    not b.funnel_open, auth.uid(),
    coalesce(lower(private.clean_text(a ->> 'utm_source')), ml.platform),
    coalesce(lower(private.clean_text(a ->> 'utm_medium')), ml.utm_medium),
    coalesce(private.clean_text(a ->> 'utm_campaign'), ml.campaign),
    coalesce(private.clean_text(a ->> 'utm_content'), ml.content),
    private.referrer_host(left(a ->> 'referrer', 2000)),
    v_landing, ml.id, v_touch, v_new
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.submit_lead(text, jsonb, jsonb) from public;
grant execute on function public.submit_lead(text, jsonb, jsonb) to anon, authenticated;

-- The Owner or the lead's reviewer marks the lead a new business (or not) while it is
-- open or won. Switching it on adds Business Registration to the services asked for;
-- switching it off leaves the services as they are.
create or replace function public.set_lead_new_business(p_lead uuid, p_new boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_work_lead(p_lead) then raise exception 'Only the Owner or the lead''s reviewer can change this lead' using errcode = '42501'; end if;
  if p_new is null then raise exception 'Say whether the business is new' using errcode = '22023'; end if;
  update public.leads
  set new_business = p_new,
      services = case when p_new and not ('business_registration' = any (services)) then array_append(services, 'business_registration') else services end
  where id = p_lead and stage in ('lead', 'prospect', 'won');
  if not found then raise exception 'Lead not found, or it is already onboarding or lost' using errcode = '22023'; end if;
end;
$$;
revoke execute on function public.set_lead_new_business(uuid, boolean) from public, anon;
grant execute on function public.set_lead_new_business(uuid, boolean) to authenticated;

-- An existing business: as in 20261129000001_leads_pipeline.sql, but a new-business
-- lead is refused, so it cannot become a client without its registration case.
create or replace function public.convert_lead(p_lead uuid, p_start date, p_preparer uuid default null, p_reviewer uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  p public.proposals;
  c uuid;
  s text;
  first boolean := true;
begin
  if not private.is_owner() then raise exception 'Only the Owner can convert a lead' using errcode = '42501'; end if;
  select * into l from public.leads where id = p_lead for update;
  if l.id is null then raise exception 'Lead not found' using errcode = 'P0002'; end if;
  if l.client_id is not null then raise exception 'This lead is already a client' using errcode = '22023'; end if;
  if l.new_business then raise exception 'This lead is a new business: open its registration from the lead' using errcode = '22023'; end if;
  if l.stage <> 'won' then raise exception 'Only a won lead becomes a client' using errcode = '22023'; end if;
  select * into p from public.proposals where lead_id = l.id and status = 'accepted' order by accepted_at desc limit 1;
  if p.id is null then raise exception 'The lead has not accepted a proposal yet' using errcode = '22023'; end if;
  if p_start is null then raise exception 'Choose the date the services start' using errcode = '22023'; end if;
  if p_preparer is not null and not exists (select 1 from public.staff_profiles where user_id = p_preparer and active) then
    raise exception 'Choose an active staff member as preparer' using errcode = '22023';
  end if;
  if p_reviewer is not null and not exists (select 1 from public.staff_profiles where user_id = p_reviewer and active and role in ('owner', 'reviewer')) then
    raise exception 'Choose a reviewer for the client' using errcode = '22023';
  end if;

  insert into public.clients (brand_id, code, name, taxpayer_type, status)
  values (l.brand_id, private.next_client_code(l.brand_id), l.business_name, l.taxpayer_type, 'onboarding')
  returning id into c;
  insert into public.client_registrations (client_id, registration_date, tax_types) values (c, null, '[]'::jsonb);
  foreach s in array (case when cardinality(l.services) = 0 then array['tax_compliance'] else l.services end) loop
    insert into public.engagements (client_id, service_line, monthly_retainer, start_date, notes)
    values (c, s, case when first then p.monthly_retainer else 0 end, p_start, 'From proposal accepted ' || to_char(p.accepted_at at time zone 'Asia/Manila', 'YYYY-MM-DD'));
    first := false;
  end loop;
  if p_preparer is not null then insert into public.staff_assignments (client_id, user_id, role) values (c, p_preparer, 'preparer'); end if;
  if p_reviewer is not null then insert into public.staff_assignments (client_id, user_id, role) values (c, p_reviewer, 'reviewer'); end if;
  update public.leads set stage = 'onboarding', client_id = c where id = l.id;
  return c;
end;
$$;
revoke execute on function public.convert_lead(uuid, date, uuid, uuid) from public, anon;
grant execute on function public.convert_lead(uuid, date, uuid, uuid) to authenticated;

-- A won new-business lead becomes the client through its registration case.
--   p_start   the day the monthly services start (the proposal's retainer); not the registration
--   p_client  { branch_id, registered_address, fiscal_year_end_month } (the name and kind come from the lead)
--   p_case    { lgu_served, employer, lgu, start_date, target_date, notes }, as for public.open_registration_case
--   p_steps   the checklist (src/lib/registration/steps.ts stepsFor), as for public.open_registration_case
-- Returns { client_id, case_id }.
create or replace function public.convert_lead_new_business(
  p_lead uuid, p_start date, p_preparer uuid, p_reviewer uuid, p_client jsonb, p_case jsonb, p_steps jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  p public.proposals;
  c public.clients;
  r public.registration_cases;
  svc text;
  first boolean := true;
  v_monthly text[];
begin
  if not private.is_owner() then raise exception 'Only the Owner can convert a lead' using errcode = '42501'; end if;
  select * into l from public.leads where id = p_lead for update;
  if l.id is null then raise exception 'Lead not found' using errcode = 'P0002'; end if;
  if l.client_id is not null then raise exception 'This lead is already a client' using errcode = '22023'; end if;
  if not l.new_business then raise exception 'This lead is an existing business: make the client without a registration' using errcode = '22023'; end if;
  if l.stage <> 'won' then raise exception 'Only a won lead becomes a client' using errcode = '22023'; end if;
  select * into p from public.proposals where lead_id = l.id and status = 'accepted' order by accepted_at desc limit 1;
  if p.id is null then raise exception 'The lead has not accepted a proposal yet' using errcode = '22023'; end if;
  if p_start is null then raise exception 'Choose the date the monthly services start' using errcode = '22023'; end if;
  if p_preparer is not null and not exists (select 1 from public.staff_profiles where user_id = p_preparer and active) then
    raise exception 'Choose an active staff member as preparer' using errcode = '22023';
  end if;
  if p_reviewer is not null and not exists (select 1 from public.staff_profiles where user_id = p_reviewer and active and role in ('owner', 'reviewer')) then
    raise exception 'Choose a reviewer for the client' using errcode = '22023';
  end if;
  if nullif(p_client ->> 'branch_id', '') is null then raise exception 'Choose the branch' using errcode = '22023'; end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) = 0 then
    raise exception 'The registration steps are missing' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_steps) s where s ->> 'status' not in ('pending', 'not_applicable')) then
    raise exception 'New steps start as pending or not needed' using errcode = '22023';
  end if;

  -- The client and the registration, as public.open_registration_case makes them.
  insert into public.clients (brand_id, branch_id, code, name, taxpayer_type, registered_address, fiscal_year_end_month, status)
  values (
    l.brand_id,
    (p_client ->> 'branch_id')::uuid,
    private.next_client_code(l.brand_id),
    l.business_name,
    l.taxpayer_type,
    nullif(btrim(p_client ->> 'registered_address'), ''),
    case when l.taxpayer_type = 'individual' then 12 else coalesce((p_client ->> 'fiscal_year_end_month')::smallint, 12) end,
    'onboarding'
  ) returning * into c;

  insert into public.engagements (client_id, service_line, monthly_retainer, start_date, notes)
  values (c.id, 'business_registration', 0, coalesce(nullif(p_case ->> 'start_date', '')::date, current_date), 'New business registration');

  insert into public.registration_cases (client_id, lgu_served, employer, lgu, target_date, notes, opened_by)
  values (
    c.id,
    coalesce((p_case ->> 'lgu_served')::boolean, true),
    coalesce((p_case ->> 'employer')::boolean, false),
    nullif(btrim(p_case ->> 'lgu'), ''),
    nullif(p_case ->> 'target_date', '')::date,
    nullif(btrim(p_case ->> 'notes'), ''),
    auth.uid()
  ) returning * into r;

  insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order, status, notes)
  select r.id, s ->> 'code', s ->> 'agency', s ->> 'label', s ->> 'reference_label', (s ->> 'sort_order')::smallint,
         s ->> 'status', nullif(s ->> 'notes', '')
  from jsonb_array_elements(p_steps) s;

  -- The monthly services from the accepted proposal, as public.convert_lead makes them.
  -- Business Registration is the case's own engagement above; a lead that asked only for
  -- the registration gets no monthly engagement.
  v_monthly := array(select x from unnest(l.services) x where x <> 'business_registration');
  foreach svc in array v_monthly loop
    insert into public.engagements (client_id, service_line, monthly_retainer, start_date, notes)
    values (c.id, svc, case when first then p.monthly_retainer else 0 end, p_start, 'From proposal accepted ' || to_char(p.accepted_at at time zone 'Asia/Manila', 'YYYY-MM-DD'));
    first := false;
  end loop;

  if p_preparer is not null then insert into public.staff_assignments (client_id, user_id, role) values (c.id, p_preparer, 'preparer'); end if;
  if p_reviewer is not null then insert into public.staff_assignments (client_id, user_id, role) values (c.id, p_reviewer, 'reviewer'); end if;
  update public.leads set stage = 'onboarding', client_id = c.id where id = l.id;
  return jsonb_build_object('client_id', c.id, 'case_id', r.id);
end;
$$;
revoke execute on function public.convert_lead_new_business(uuid, date, uuid, uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.convert_lead_new_business(uuid, date, uuid, uuid, jsonb, jsonb, jsonb) to authenticated;
