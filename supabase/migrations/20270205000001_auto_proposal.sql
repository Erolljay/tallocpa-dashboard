-- Automatic proposal from the website quote form (Owner, 19 Dec 2026).
--
-- When the Owner switches it on (Leads → The funnel, "Email the proposal automatically"),
-- a quote request that the fee schedule prices in full (nothing on request, under the
-- monthly cap) gets its formal proposal at once: the proposal is created on the lead,
-- the Owner is made the lead's reviewer if no one is, and a booking link for the
-- discovery call is opened. The app then emails the proposal with that link
-- (src/lib/funnel/auto-proposal.ts) and records the email here.
--
-- Off by default: nothing changes until the Owner turns it on. Only the server (service
-- role) calls these functions; the public cannot.

alter table public.brands add column auto_proposal boolean not null default false;
comment on column public.brands.auto_proposal is 'Email the formal proposal and the discovery-call booking link as soon as a fully priced quote request comes in (Owner''s switch).';

/** The Owner switches the automatic proposal on or off for their brand. */
create or replace function public.set_auto_proposal(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner can change the automatic proposal' using errcode = '42501'; end if;
  update public.brands set auto_proposal = p_on where id = (select brand_id from public.staff_profiles where user_id = auth.uid());
end;
$$;

/**
 * Creates the automatic proposal for a new website lead. Returns null when the brand's
 * switch is off, the lead is no longer a new Lead, or the brand has no active Owner.
 * Otherwise: { proposal_id, token, booking_token, to }.
 */
create or replace function public.auto_proposal(p_lead uuid, p_quote jsonb, p_terms text, p_monthly numeric, p_valid_until date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  b public.brands;
  v_owner uuid;
  p public.proposals;
begin
  select * into l from public.leads where id = p_lead for update;
  if l.id is null then raise exception 'Lead not found' using errcode = 'P0002'; end if;
  select * into b from public.brands where id = l.brand_id;
  if not b.auto_proposal or l.stage <> 'lead' then return null; end if;
  if p_terms is null or btrim(p_terms) = '' or p_monthly is null or p_monthly < 0 or p_valid_until is null then
    raise exception 'The proposal needs its terms, monthly retainer and validity' using errcode = '22023';
  end if;

  select sp.user_id into v_owner from public.staff_profiles sp
  where sp.brand_id = l.brand_id and sp.role = 'owner' and sp.active
  order by sp.created_at limit 1;
  if v_owner is null then return null; end if;

  if l.reviewer_id is null then
    update public.leads set reviewer_id = v_owner where id = l.id returning * into l;
  end if;
  if l.booking_token is null then
    update public.leads set booking_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where id = l.id returning * into l;
  end if;

  update public.proposals set status = 'withdrawn' where lead_id = l.id and status = 'sent';
  insert into public.proposals (lead_id, quote, terms, monthly_retainer, first_year_total, valid_until, created_by)
  values (l.id, p_quote, p_terms, p_monthly, 0, p_valid_until, v_owner)
  returning * into p;
  update public.leads set stage = 'prospect' where id = l.id;

  return jsonb_build_object('proposal_id', p.id, 'token', p.token, 'booking_token', l.booking_token, 'to', l.email);
end;
$$;

/** Records that the automatic proposal was emailed to the lead (sent as the Owner). */
create or replace function public.record_auto_proposal_email(p_proposal uuid, p_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  v_to text := lower(btrim(coalesce(p_to, '')));
begin
  select * into p from public.proposals where id = p_proposal for update;
  if p.id is null then raise exception 'Proposal not found' using errcode = 'P0002'; end if;
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_to) > 320 then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  update public.proposals
    set emailed_at = now(), emailed_to = v_to, emailed_by = p.created_by, emailed_count = emailed_count + 1
    where id = p.id;
end;
$$;

revoke execute on function public.set_auto_proposal(boolean) from public, anon;
grant execute on function public.set_auto_proposal(boolean) to authenticated;
revoke execute on function public.auto_proposal(uuid, jsonb, text, numeric, date) from public, anon, authenticated;
grant execute on function public.auto_proposal(uuid, jsonb, text, numeric, date) to service_role;
revoke execute on function public.record_auto_proposal_email(uuid, text) from public, anon, authenticated;
grant execute on function public.record_auto_proposal_email(uuid, text) to service_role;
