-- The Research Assistant reads leads' business information only (Data Privacy Act;
-- AGENTS.md least access; docs/AI-WORKFORCE.md).
--
-- 20270118000001 gave the Research Assistant (client_data = false) a row policy on
-- public.leads. Row-level security cannot hide columns, so it could read every lead
-- column (email, mobile, booking_token) and, through their "whoever reads the lead"
-- policies, the lead's discovery calls and public.lead_notes (whose details carry the
-- email and mobile). Its tools never showed them; now the database does not allow it.
--
-- 1. The policy is dropped: the Research Assistant reads no row of public.leads, and so
--    none of public.discovery_calls, public.lead_notes or public.proposals.
-- 2. It reads leads through two security-definer functions that return business fields
--    only, never the contact's name, email, mobile, booking link or the call notes:
--      public.ai_research_leads_needed(p_limit)  the Prospect Brief queue;
--      public.ai_research_lead(p_lead)           one lead, its calls (times and status),
--                                                its Prospect Brief and discovery script.
--    Only for the switched-on `research_assistant`; its leads are the open ones of its
--    brand (stage lead or prospect), not the funnel's test leads, not yet a client.
-- 3. Its Prospect Briefs and discovery scripts follow the same scope through
--    private.ai_research_reads_lead (no longer through the lead's row policy).
--    ai_save_prospect_brief, ai_save_discovery_script and the queue trigger are security
--    definer and check the lead themselves: unchanged.

drop policy if exists leads_ai_research_read on public.leads;

/** Whether the switched-on Research Assistant calling works on this lead: its brand, open (lead or prospect), not a test, not a client. */
create or replace function private.ai_research_reads_lead(p_lead uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.leads l
    where l.id = p_lead and l.brand_id = (select (private.ai_research_caller()).brand_id)
      and not l.test and l.client_id is null and l.stage in ('lead', 'prospect')
  )
$$;

-- Its own briefs and the discovery scripts of the leads it works on. Read only.
alter policy prospect_briefs_ai_read on public.prospect_briefs
  using (prepared_by_ai = (select auth.uid()) and private.ai_research_reads_lead(lead_id));
alter policy call_scripts_ai_research_read on public.call_scripts
  using (kind = 'discovery' and lead_id is not null and private.ai_research_reads_lead(lead_id));

/**
 * The Prospect Brief queue for the Research Assistant: its open leads with a discovery
 * call booked and no brief yet, soonest call first. Business fields only.
 */
create or replace function public.ai_research_leads_needed(p_limit integer default 20)
returns table (
  lead_id uuid, business_name text, taxpayer_type text, services text[], inquiry text, stage text,
  call_at timestamptz, queued_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me public.ai_employees := private.ai_research_caller();
begin
  if me.user_id is null then
    raise exception 'Only the switched-on Research Assistant can read the Prospect Brief queue' using errcode = '42501';
  end if;
  return query
    select l.id, l.business_name, l.taxpayer_type, l.services, l.message, l.stage,
           (select min(c.scheduled_at) from public.discovery_calls c where c.lead_id = l.id and c.held_at is null and c.cancelled_at is null),
           l.prospect_brief_needed_at
    from public.leads l
    where l.brand_id = me.brand_id and not l.test and l.client_id is null and l.stage in ('lead', 'prospect')
      and l.prospect_brief_needed_at is not null
    order by 7 nulls last, l.prospect_brief_needed_at, l.id
    limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

/**
 * One lead the Research Assistant works on, business fields only: the business, taxpayer
 * type, services asked for, the inquiry and its answers (the quote profile), the stage,
 * its discovery calls (times and status, no notes or meeting link), its Prospect Brief
 * and its discovery call script. Null for a lead outside its scope.
 */
create or replace function public.ai_research_lead(p_lead uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_research_caller();
  l public.leads;
begin
  if me.user_id is null then
    raise exception 'Only the switched-on Research Assistant can read a lead' using errcode = '42501';
  end if;
  select * into l from public.leads
  where id = p_lead and brand_id = me.brand_id and not test and client_id is null and stage in ('lead', 'prospect');
  if l.id is null then return null; end if;
  return jsonb_build_object(
    'id', l.id, 'business_name', l.business_name, 'taxpayer_type', l.taxpayer_type, 'services', to_jsonb(l.services),
    'inquiry', l.message, 'inquiry_answers', l.profile, 'stage', l.stage, 'received', l.created_at,
    'prospect_brief_needed', l.prospect_brief_needed_at is not null,
    'discovery_calls', coalesce((
      select jsonb_agg(jsonb_build_object(
        'scheduled_at', c.scheduled_at, 'held_at', c.held_at, 'cancelled_at', c.cancelled_at,
        'status', case when c.cancelled_at is not null then 'cancelled' when c.held_at is not null then 'held' else 'booked' end
      ) order by coalesce(c.held_at, c.scheduled_at))
      from public.discovery_calls c where c.lead_id = l.id
    ), '[]'::jsonb),
    'prospect_brief', (
      select jsonb_build_object(
        'id', b.id, 'status', b.status, 'business_summary', b.business_summary, 'likely_industry', i.name,
        'likely_industry_id', b.likely_industry_id, 'likely_benchmark_line_id', b.likely_benchmark_line_id,
        'likely_tax_profile', b.likely_tax_profile, 'services_fit', b.services_fit, 'sources', b.sources,
        'prepared_by_you', b.prepared_by_ai = me.user_id, 'prepared_at', b.prepared_at, 'reviewed_at', b.reviewed_at
      )
      from public.prospect_briefs b left join public.industries i on i.id = b.likely_industry_id where b.lead_id = l.id
    ),
    'discovery_script', (
      select jsonb_build_object(
        'id', s.id, 'status', s.status, 'template_version', s.template_version, 'body_md', s.body_md,
        'questions', s.questions, 'edited_by_a_person', s.edited_by is not null
      )
      from public.call_scripts s where s.kind = 'discovery' and s.lead_id = l.id
    )
  );
end;
$$;

revoke all on function private.ai_research_reads_lead(uuid) from public;
revoke all on function public.ai_research_leads_needed(integer) from public, anon;
revoke all on function public.ai_research_lead(uuid) from public, anon;
-- Used by the policies.
grant execute on function private.ai_research_reads_lead(uuid) to authenticated;
grant execute on function public.ai_research_leads_needed(integer) to authenticated;
grant execute on function public.ai_research_lead(uuid) to authenticated;
