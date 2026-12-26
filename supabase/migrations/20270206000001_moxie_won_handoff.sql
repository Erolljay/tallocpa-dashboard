-- Won deals in Moxie become clients in Onboarding (Owner, 21 Dec 2026).
--
-- Moxie is the CRM for leads, prospects and proposals; TalloCPA OS holds won clients.
-- When a deal card in Moxie moves into a won stage, Moxie posts an event to
-- /api/moxie/webhook. The app reads the deal back from Moxie's API (the event alone is
-- not trusted) and calls public.moxie_won_handoff, which:
--   1. finds the lead already in the funnel (same Moxie deal, else same email, else same
--      business name) or opens one with source 'moxie';
--   2. moves it along the pipeline to Won (lead -> prospect -> won, as the stage guard
--      allows);
--   3. makes the client exactly as convert_lead does: status 'onboarding', its
--      registration row, one engagement per service with the monthly retainer on the
--      first, starting on the 1st of the month after the win; the lead's reviewer, if
--      any, becomes the client's reviewer;
--   4. moves the lead to Onboarding.
-- Billing stays in TalloCPA OS: it bills from the engagement's retainer. Nothing here
-- emails the client or anyone else. A new business (registration first) stays at Won
-- for the Owner to open its registration from the lead, as convert_lead requires.
--
-- Every event is kept in moxie_events with what came of it, for the Owner to read.
-- Only the server (service role) calls moxie_won_handoff; staff, clients, AI employees
-- and the public cannot.

alter table public.leads drop constraint leads_source_check;
alter table public.leads add constraint leads_source_check check (source in ('website', 'staff', 'moxie'));

alter table public.leads add column moxie_opportunity_id text unique;
alter table public.leads add column moxie_client_id text;
comment on column public.leads.moxie_opportunity_id is 'The Moxie deal (opportunity) this lead came from, when won in Moxie.';
comment on column public.leads.moxie_client_id is 'The Moxie client record of that deal.';

create table public.moxie_events (
  id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default now(),
  event_type text not null,
  opportunity_id text,
  outcome text not null check (outcome in ('ignored', 'onboarding', 'already_client', 'needs_review', 'error')),
  detail text,
  lead_id uuid references public.leads (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  payload jsonb not null default '{}'::jsonb
);
comment on table public.moxie_events is 'Events Moxie posted to the webhook and what came of each (Owner reads; only the server writes).';
create index moxie_events_received_at on public.moxie_events (received_at desc);
create index moxie_events_opportunity on public.moxie_events (opportunity_id);

alter table public.moxie_events enable row level security;
create policy owner_reads on public.moxie_events for select to authenticated using (private.is_owner());
revoke insert, update, delete on public.moxie_events from anon, authenticated;

/**
 * Turns a deal won in Moxie into a client in Onboarding. p_deal:
 *   opportunity_id (text, required), moxie_client_id, business_name (required),
 *   contact_name, email, mobile, taxpayer_type (else taken from the name),
 *   services (text[] of service_lines codes),
 *   monthly_retainer (numeric), won_on (date), note (text).
 * Returns { outcome: 'onboarding' | 'already_client' | 'needs_review', lead_id, client_id, detail }.
 * Safe to call again for the same deal: the second call returns 'already_client'.
 */
create or replace function public.moxie_won_handoff(p_deal jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_opp text := nullif(btrim(p_deal ->> 'opportunity_id'), '');
  v_name text := nullif(btrim(p_deal ->> 'business_name'), '');
  v_contact text := nullif(btrim(p_deal ->> 'contact_name'), '');
  v_email text := lower(nullif(btrim(p_deal ->> 'email'), ''));
  v_mobile text := nullif(btrim(p_deal ->> 'mobile'), '');
  v_retainer numeric := coalesce(nullif(p_deal ->> 'monthly_retainer', '')::numeric, 0);
  v_won date := coalesce(nullif(p_deal ->> 'won_on', '')::date, (now() at time zone 'Asia/Manila')::date);
  v_start date;
  v_services text[];
  v_type text := nullif(btrim(p_deal ->> 'taxpayer_type'), '');
  v_brand uuid;
  l public.leads;
  c uuid;
  s text;
  first boolean := true;
begin
  if v_opp is null then raise exception 'The Moxie deal has no id' using errcode = '22023'; end if;
  if v_name is null then raise exception 'The Moxie deal has no client name' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
  if v_retainer < 0 then v_retainer := 0; end if;
  v_start := (date_trunc('month', v_won) + interval '1 month')::date;
  v_services := coalesce((
    select array_agg(x order by x <> 'tax_compliance', x) from (
      select distinct x from jsonb_array_elements_text(coalesce(p_deal -> 'services', '[]'::jsonb)) x
      where x in (select code from public.service_lines)
    ) d
  ), '{}');
  -- Moxie does not know the taxpayer type: take it from the name until staff confirm it from the COR.
  if v_type is null or v_type not in ('individual', 'opc', 'partnership', 'corporation', 'non_stock') then
    v_type := case
      when v_name ~* '\mOPC\M|one person corporation' then 'opc'
      when v_name ~* '\m(inc|corp|corporation|incorporated)\M' then 'corporation'
      when v_name ~* '\m(cooperative|coop|foundation|association|assn|church|school|non-stock)\M' then 'non_stock'
      when v_name ~* '\m(partnership|partners)\M|&\s*co\M|\mand company\M' then 'partnership'
      else 'individual'
    end;
  end if;
  if cardinality(v_services) = 0 then v_services := array['tax_compliance']; end if;

  -- The lead already in the funnel: this deal, else the same email, else the same name.
  select * into l from public.leads where moxie_opportunity_id = v_opp for update;
  if l.id is null and v_email is not null then
    select * into l from public.leads where lower(email) = v_email and client_id is null and not test
    order by created_at desc limit 1 for update;
  end if;
  if l.id is null then
    select * into l from public.leads where lower(btrim(business_name)) = lower(v_name) and client_id is null and not test
    order by created_at desc limit 1 for update;
  end if;

  if l.client_id is not null then
    return jsonb_build_object('outcome', 'already_client', 'lead_id', l.id, 'client_id', l.client_id,
      'detail', 'This deal is already a client in TalloCPA OS.');
  end if;

  if l.id is null then
    if v_email is null then
      return jsonb_build_object('outcome', 'needs_review', 'lead_id', null, 'client_id', null,
        'detail', 'No lead in TalloCPA OS matches this deal and Moxie gave no valid email for the client. Add the contact''s email in Moxie and move the card again.');
    end if;
    select sp.brand_id into v_brand from public.staff_profiles sp where sp.role = 'owner' and sp.active order by sp.created_at limit 1;
    if v_brand is null then raise exception 'No active Owner to receive the client' using errcode = 'P0002'; end if;
    insert into public.leads (brand_id, business_name, contact_name, email, mobile, taxpayer_type, services, source, test, message)
    values (v_brand, v_name, coalesce(v_contact, v_name), v_email, v_mobile, v_type, v_services, 'moxie', false,
      left(nullif(btrim(p_deal ->> 'note'), ''), 2000))
    returning * into l;
  else
    -- Keep the services the deal was won with when the lead had none recorded.
    if cardinality(l.services) = 0 then update public.leads set services = v_services where id = l.id returning * into l; end if;
  end if;
  update public.leads set moxie_opportunity_id = v_opp, moxie_client_id = coalesce(nullif(btrim(p_deal ->> 'moxie_client_id'), ''), moxie_client_id)
  where id = l.id returning * into l;

  -- Along the pipeline to Won.
  if l.stage = 'lead' then update public.leads set stage = 'prospect' where id = l.id returning * into l; end if;
  if l.stage in ('prospect', 'lost') then update public.leads set stage = 'won' where id = l.id returning * into l; end if;

  if l.new_business then
    return jsonb_build_object('outcome', 'needs_review', 'lead_id', l.id, 'client_id', null,
      'detail', 'Won in Moxie, but this is a new business: open its registration from the lead in TalloCPA OS.');
  end if;

  -- The client, as convert_lead makes it.
  insert into public.clients (brand_id, code, name, taxpayer_type, status)
  values (l.brand_id, private.next_client_code(l.brand_id), l.business_name, l.taxpayer_type, 'onboarding')
  returning id into c;
  insert into public.client_registrations (client_id, registration_date, tax_types) values (c, null, '[]'::jsonb);
  foreach s in array (case when cardinality(l.services) = 0 then v_services else l.services end) loop
    insert into public.engagements (client_id, service_line, monthly_retainer, start_date, notes)
    values (c, s, case when first then v_retainer else 0 end, v_start, 'Won in Moxie on ' || to_char(v_won, 'YYYY-MM-DD'));
    first := false;
  end loop;
  if l.reviewer_id is not null then
    insert into public.staff_assignments (client_id, user_id, role) values (c, l.reviewer_id, 'reviewer');
  end if;
  update public.leads set stage = 'onboarding', client_id = c where id = l.id;

  return jsonb_build_object('outcome', 'onboarding', 'lead_id', l.id, 'client_id', c,
    'detail', 'Client created in Onboarding; services start ' || to_char(v_start, 'YYYY-MM-DD') || '.');
end;
$$;

revoke execute on function public.moxie_won_handoff(jsonb) from public, anon, authenticated;
grant execute on function public.moxie_won_handoff(jsonb) to service_role;
