-- Second Memory, steps 5a and 5b (docs/DECISIONS.md Q98; docs/SECOND-MEMORY.md §17):
-- the Research Assistant's Prospect Brief and discovery call script, and the Onboarding
-- Officer's kick-off agenda. Both scripts start from the firm's templates in
-- docs/templates/ (embedded in src/lib/scripts/template-text.ts) and pre-fill the minutes.
--
-- 1. The Research Assistant reads leads (Q98). A read-only policy on public.leads for the
--    switched-on `research_assistant` only, its own brand, real leads (not the funnel's
--    test leads) that have not become a client. Its discovery calls and the lead's notes
--    (public.lead_notes) follow through their existing "whoever reads the lead" policies;
--    the lead's proposals do not (proposals_read now leaves it out). It stays
--    client_data = false: private.ai_client_ids() gives it nothing, so it still reads no
--    client, book, return or document. It writes nothing but its drafts below.
--
-- 2. The Prospect Brief queue. Booking a discovery call (a scheduled, not yet held row in
--    public.discovery_calls, from the booking page or staff) marks the lead
--    leads.prospect_brief_needed_at, unless the lead already has a brief. Cancelling the
--    only booked call before a brief is written takes it off the queue. Saving the brief
--    clears the mark. The Research Assistant lists the queue with prospect_briefs_needed.
--
-- 3. public.prospect_briefs: one per lead. Public business information only, each fact
--    with its source and the day it was seen; the likely industry and benchmark line; the
--    likely tax profile written as ASSUMPTIONS TO CONFIRM on the call; the services that
--    fit. Drafted by the Research Assistant (public.ai_save_prospect_brief); the Owner or
--    the lead's reviewer marks it reviewed (public.mark_prospect_brief_reviewed).
--
-- 4. public.call_scripts: 'discovery' (on a lead) or 'kickoff' (on a client), exactly one
--    of the two. body_md is the filled script; questions its questions by section
--    ([{section, questions: [text]}], read by src/lib/scripts/templates.ts), so a script
--    pre-fills the minutes; meeting_id links the meeting whose minutes it pre-filled.
--    Drafts only from AI employees: public.ai_save_discovery_script (the Research
--    Assistant, a lead it reads) and public.ai_save_kickoff_agenda (the Onboarding
--    Officer, one of its clients, private.ai_client_ids()). An AI employee replaces only
--    its own draft that no person has changed. Staff save (public.save_call_script), mark
--    it ready (public.mark_call_script_ready) and link it to a meeting
--    (public.link_call_script_meeting).
--
-- AI employees (AGENTS.md): no insert, update or delete policy anywhere. Reading: the
-- Research Assistant its leads' briefs and discovery scripts; AI employees with client
-- data the kick-off agendas of their clients. Marketing reads none of it. Portal contacts
-- and anon read nothing (staff checks). Taskman's write exception is not widened.

-- ── 1. The Research Assistant reads leads ────────────────────

/** The brand of the switched-on Research Assistant calling, or null. */
create or replace function private.ai_research_brand() returns uuid
language sql stable security definer set search_path = '' as $$
  select (private.ai_research_caller()).brand_id
$$;

create policy leads_ai_research_read on public.leads for select to authenticated
  using (brand_id = (select private.ai_research_brand()) and not test and client_id is null);

-- The lead's proposals stay with staff (and the client the lead became).
alter policy proposals_read on public.proposals
  using (exists (select 1 from public.leads l where l.id = lead_id) and (select private.ai_research_brand()) is null);

-- ── 2. The Prospect Brief queue ──────────────────────────────

alter table public.leads add column prospect_brief_needed_at timestamptz;
create index leads_prospect_brief_needed_idx on public.leads (brand_id, prospect_brief_needed_at) where prospect_brief_needed_at is not null;

-- ── 3. Prospect Briefs ───────────────────────────────────────

create table public.prospect_briefs (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null unique references public.leads (id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'reviewed')),
  -- What the business does, where, since when: public information only.
  business_summary text not null check (btrim(business_summary) <> '' and length(business_summary) <= 8000),
  likely_industry_id uuid references public.industries (id) on delete set null,
  likely_benchmark_line_id uuid references public.benchmark_lines (id) on delete set null,
  -- Assumptions to confirm on the call, never facts (VAT or non-VAT, taxpayer type, payroll…).
  likely_tax_profile text not null default '' check (length(likely_tax_profile) <= 8000),
  services_fit text not null default '' check (length(services_fit) <= 4000),
  -- [{fact, url, seen_on}]: every fact with its public source and the day it was seen.
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  prepared_by_ai uuid references public.ai_employees (user_id),
  prepared_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prospect_briefs_reviewed check ((status = 'reviewed') = (reviewed_at is not null))
);
create trigger touch_updated_at before update on public.prospect_briefs for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.prospect_briefs for each row execute function private.audit();

/** Booking a discovery call queues the lead's Prospect Brief; cancelling the only booking before it is written takes it off. */
create or replace function private.queue_prospect_brief() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.scheduled_at is not null and new.held_at is null and new.cancelled_at is null
       and not exists (select 1 from public.prospect_briefs b where b.lead_id = new.lead_id) then
      update public.leads set prospect_brief_needed_at = coalesce(prospect_brief_needed_at, now())
      where id = new.lead_id and not test and client_id is null;
    end if;
  elsif new.cancelled_at is not null and old.cancelled_at is null
     and not exists (select 1 from public.discovery_calls c where c.lead_id = new.lead_id and c.id <> new.id and c.held_at is null and c.cancelled_at is null) then
    update public.leads set prospect_brief_needed_at = null where id = new.lead_id and prospect_brief_needed_at is not null;
  end if;
  return null;
end;
$$;
create trigger queue_prospect_brief after insert or update of cancelled_at on public.discovery_calls
  for each row execute function private.queue_prospect_brief();

/** Checks and tidies a brief's sources: 1 to 50 of {fact, url (http/https), seen_on (a date not in the future)}. */
create or replace function private.prospect_brief_sources(p_sources jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  out jsonb := '[]'::jsonb;
  s jsonb;
  fact text;
  link text;
  seen date;
begin
  if p_sources is null or jsonb_typeof(p_sources) <> 'array' or jsonb_array_length(p_sources) = 0 then
    raise exception 'Give the source of each fact: [{fact, url, seen_on}]' using errcode = '22023';
  end if;
  if jsonb_array_length(p_sources) > 50 then raise exception 'At most 50 sources' using errcode = '22023'; end if;
  for s in select x from jsonb_array_elements(p_sources) x loop
    if jsonb_typeof(s) <> 'object' then raise exception 'Each source is {fact, url, seen_on}' using errcode = '22023'; end if;
    fact := btrim(coalesce(s ->> 'fact', ''));
    link := btrim(coalesce(s ->> 'url', ''));
    if fact = '' or length(fact) > 1000 then raise exception 'Each source states its fact (1,000 characters at most)' using errcode = '22023'; end if;
    if link !~ '^https?://\S+$' or length(link) > 1000 then raise exception 'Each fact needs its public link (http or https)' using errcode = '22023'; end if;
    begin
      seen := (s ->> 'seen_on')::date;
    exception when others then
      raise exception 'Give the day each source was seen (YYYY-MM-DD)' using errcode = '22023';
    end;
    if seen is null or seen > private.manila_today() or seen < date '2000-01-01' then
      raise exception 'Give the day each source was seen (YYYY-MM-DD, not in the future)' using errcode = '22023';
    end if;
    out := out || jsonb_build_array(jsonb_build_object('fact', fact, 'url', link, 'seen_on', seen));
  end loop;
  return out;
end;
$$;

/**
 * The Research Assistant saves a lead's Prospect Brief as a draft for the Owner: only the
 * switched-on Research Assistant, for a lead it reads (its brand, not a test lead, not yet
 * a client). p_industry is an industry's name (or null); p_benchmark_line a BIR benchmark
 * line (or null). A newer draft replaces the draft; a reviewed brief is not replaced.
 * Saving takes the lead off the Prospect Brief queue.
 */
create or replace function public.ai_save_prospect_brief(
  p_lead uuid,
  p_business_summary text,
  p_industry text,
  p_benchmark_line uuid,
  p_tax_profile text,
  p_services_fit text,
  p_sources jsonb
) returns public.prospect_briefs
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_research_caller();
  l public.leads;
  ind uuid;
  src jsonb;
  b public.prospect_briefs;
begin
  if me.user_id is null then raise exception 'Only the switched-on Research Assistant can save a Prospect Brief' using errcode = '42501'; end if;
  select * into l from public.leads where id = p_lead and brand_id = me.brand_id and not test and client_id is null;
  if l.id is null then raise exception 'Lead not found' using errcode = 'P0002'; end if;
  if l.stage not in ('lead', 'prospect') then raise exception 'This lead is no longer open' using errcode = '22023'; end if;
  if coalesce(btrim(p_business_summary), '') = '' then raise exception 'Write the business summary' using errcode = '22023'; end if;
  if length(btrim(p_business_summary)) > 8000 then raise exception 'Keep the business summary under 8,000 characters' using errcode = '22023'; end if;
  if length(coalesce(p_tax_profile, '')) > 8000 then raise exception 'Keep the tax profile under 8,000 characters' using errcode = '22023'; end if;
  if length(coalesce(p_services_fit, '')) > 4000 then raise exception 'Keep the services fit under 4,000 characters' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p_industry, '')), '') is not null then
    select id into ind from public.industries where lower(name) = lower(btrim(p_industry));
    if ind is null then raise exception 'No industry "%"', btrim(p_industry) using errcode = '22023'; end if;
  end if;
  if p_benchmark_line is not null and not exists (select 1 from public.benchmark_lines where id = p_benchmark_line) then
    raise exception 'No such benchmark line' using errcode = '22023';
  end if;
  src := private.prospect_brief_sources(p_sources);

  select * into b from public.prospect_briefs where lead_id = l.id for update;
  if b.id is not null and b.status = 'reviewed' then
    raise exception 'The Prospect Brief was already reviewed; tell the Owner what changed instead' using errcode = '22023';
  end if;
  insert into public.prospect_briefs (lead_id, business_summary, likely_industry_id, likely_benchmark_line_id, likely_tax_profile, services_fit, sources, prepared_by_ai, prepared_at)
  values (l.id, btrim(p_business_summary), ind, p_benchmark_line, btrim(coalesce(p_tax_profile, '')), btrim(coalesce(p_services_fit, '')), src, me.user_id, now())
  on conflict (lead_id) do update set
    business_summary = excluded.business_summary, likely_industry_id = excluded.likely_industry_id,
    likely_benchmark_line_id = excluded.likely_benchmark_line_id, likely_tax_profile = excluded.likely_tax_profile,
    services_fit = excluded.services_fit, sources = excluded.sources, prepared_by_ai = excluded.prepared_by_ai, prepared_at = now()
  returning * into b;
  update public.leads set prospect_brief_needed_at = null where id = l.id;
  return b;
end;
$$;

/** The Owner or the lead's reviewer marks the brief reviewed (read and checked; its assumptions still to confirm on the call). */
create or replace function public.mark_prospect_brief_reviewed(p_brief uuid) returns public.prospect_briefs
language plpgsql security definer set search_path = '' as $$
declare
  b public.prospect_briefs;
begin
  select * into b from public.prospect_briefs where id = p_brief for update;
  if b.id is null or not private.can_work_lead(b.lead_id) then raise exception 'Prospect Brief not found' using errcode = 'P0002'; end if;
  if b.status = 'reviewed' then return b; end if;
  update public.prospect_briefs set status = 'reviewed', reviewed_by = auth.uid(), reviewed_at = now() where id = b.id returning * into b;
  return b;
end;
$$;

-- ── 4. Call scripts ──────────────────────────────────────────

create table public.call_scripts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('discovery', 'kickoff')),
  lead_id uuid references public.leads (id) on delete cascade,
  client_id uuid references public.clients (id) on delete cascade,
  -- The meeting whose minutes this script pre-filled (a kick-off).
  meeting_id uuid references public.meetings (id) on delete set null,
  body_md text not null check (btrim(body_md) <> '' and length(body_md) <= 60000),
  -- [{section, questions: [text]}], from the script's numbered sections.
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'ready')),
  template_version text not null default 'v1' check (template_version ~ '^v\d+(\.\d+)?$'),
  prepared_by_ai uuid references public.ai_employees (user_id),
  prepared_by_user uuid references auth.users (id),
  prepared_at timestamptz not null default now(),
  -- The last person who changed it; an AI employee never replaces a script a person changed.
  edited_by uuid references auth.users (id),
  edited_at timestamptz,
  ready_by uuid references auth.users (id),
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint call_scripts_subject check (
    (kind = 'discovery' and lead_id is not null and client_id is null and meeting_id is null)
    or (kind = 'kickoff' and client_id is not null and lead_id is null)
  ),
  constraint call_scripts_prepared_by_one check (num_nonnulls(prepared_by_user, prepared_by_ai) = 1),
  constraint call_scripts_ready check ((status = 'ready') = (ready_at is not null))
);
create unique index call_scripts_one_discovery on public.call_scripts (lead_id) where kind = 'discovery';
create unique index call_scripts_one_kickoff on public.call_scripts (client_id) where kind = 'kickoff';
create index call_scripts_meeting_idx on public.call_scripts (meeting_id) where meeting_id is not null;
create trigger touch_updated_at before update on public.call_scripts for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.call_scripts for each row execute function private.audit();

/** Checks a script's questions: at most 30 sections of {section, questions}, 60 questions each, 1,000 characters a question. */
create or replace function private.call_script_questions(p_questions jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  out jsonb := '[]'::jsonb;
  s jsonb;
  title text;
  qs jsonb := '[]'::jsonb;
  q jsonb;
begin
  if p_questions is null or p_questions = 'null'::jsonb then return out; end if;
  if jsonb_typeof(p_questions) <> 'array' then raise exception 'The questions must be a list of sections' using errcode = '22023'; end if;
  if jsonb_array_length(p_questions) > 30 then raise exception 'At most 30 sections' using errcode = '22023'; end if;
  for s in select x from jsonb_array_elements(p_questions) x loop
    if jsonb_typeof(s) <> 'object' or jsonb_typeof(s -> 'questions') is distinct from 'array' then
      raise exception 'Each section is {section, questions}' using errcode = '22023';
    end if;
    title := btrim(coalesce(s ->> 'section', ''));
    if title = '' or length(title) > 200 then raise exception 'Each section has a title (200 characters at most)' using errcode = '22023'; end if;
    if jsonb_array_length(s -> 'questions') > 60 then raise exception 'At most 60 questions in a section' using errcode = '22023'; end if;
    qs := '[]'::jsonb;
    for q in select x from jsonb_array_elements(s -> 'questions') x loop
      if jsonb_typeof(q) <> 'string' or btrim(q #>> '{}') = '' or length(q #>> '{}') > 1000 then
        raise exception 'Each question is text (1,000 characters at most)' using errcode = '22023';
      end if;
      qs := qs || jsonb_build_array(btrim(q #>> '{}'));
    end loop;
    out := out || jsonb_build_array(jsonb_build_object('section', title, 'questions', qs));
  end loop;
  return out;
end;
$$;

/** Common checks of a script's text and version. */
create or replace function private.call_script_check(p_body_md text, p_template_version text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(btrim(p_body_md), '') = '' then raise exception 'Write the script' using errcode = '22023'; end if;
  if length(p_body_md) > 60000 then raise exception 'The script is too long (60,000 characters at most)' using errcode = '22023'; end if;
  if coalesce(p_template_version, 'v1') !~ '^v\d+(\.\d+)?$' then raise exception 'Name the template version, e.g. v1' using errcode = '22023'; end if;
end;
$$;

/** An AI employee saves its draft script: a new one, or its own draft no person has changed. */
create or replace function private.ai_save_call_script(
  me public.ai_employees, p_kind text, p_lead uuid, p_client uuid, p_body_md text, p_questions jsonb, p_template_version text
) returns public.call_scripts
language plpgsql security definer set search_path = '' as $$
declare
  s public.call_scripts;
  qs jsonb := private.call_script_questions(p_questions);
begin
  perform private.call_script_check(p_body_md, p_template_version);
  if p_kind = 'discovery' then
    select * into s from public.call_scripts where kind = 'discovery' and lead_id = p_lead for update;
  else
    select * into s from public.call_scripts where kind = 'kickoff' and client_id = p_client for update;
  end if;
  if s.id is null then
    insert into public.call_scripts (kind, lead_id, client_id, body_md, questions, template_version, prepared_by_ai)
    values (p_kind, p_lead, p_client, p_body_md, qs, coalesce(p_template_version, 'v1'), me.user_id)
    returning * into s;
    return s;
  end if;
  if s.prepared_by_ai is distinct from me.user_id or s.edited_by is not null or s.status <> 'draft' then
    raise exception 'A person has this script now (changed or marked ready); tell them what you would change instead' using errcode = '22023';
  end if;
  update public.call_scripts set body_md = p_body_md, questions = qs, template_version = coalesce(p_template_version, 'v1'), prepared_at = now()
  where id = s.id returning * into s;
  return s;
end;
$$;

/** The Research Assistant drafts a lead's discovery call script (a lead it reads, still open). */
create or replace function public.ai_save_discovery_script(p_lead uuid, p_body_md text, p_questions jsonb, p_template_version text default 'v1')
returns public.call_scripts
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_research_caller();
  l public.leads;
begin
  if me.user_id is null then raise exception 'Only the switched-on Research Assistant can draft a discovery call script' using errcode = '42501'; end if;
  select * into l from public.leads where id = p_lead and brand_id = me.brand_id and not test and client_id is null;
  if l.id is null then raise exception 'Lead not found' using errcode = 'P0002'; end if;
  if l.stage not in ('lead', 'prospect') then raise exception 'This lead is no longer open' using errcode = '22023'; end if;
  return private.ai_save_call_script(me, 'discovery', l.id, null, p_body_md, p_questions, p_template_version);
end;
$$;

/** The switched-on Onboarding Officer calling, allowed client data, or nothing. */
create or replace function private.ai_onboarding_officer_caller() returns public.ai_employees
language sql stable security definer set search_path = '' as $$
  select e.* from public.ai_employees e
  where e.user_id = auth.uid() and e.enabled and e.client_data and e.key = 'onboarding_officer'
$$;

/** The Onboarding Officer drafts a client's kick-off agenda (one of its clients). */
create or replace function public.ai_save_kickoff_agenda(p_client uuid, p_body_md text, p_questions jsonb, p_template_version text default 'v1')
returns public.call_scripts
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_onboarding_officer_caller();
begin
  if me.user_id is null then raise exception 'Only the switched-on Onboarding Officer can draft a kick-off agenda' using errcode = '42501'; end if;
  if p_client is null or not exists (select 1 from public.clients where id = p_client) or not (p_client = any (private.ai_client_ids())) then
    raise exception 'Not one of your clients' using errcode = '42501';
  end if;
  return private.ai_save_call_script(me, 'kickoff', null, p_client, p_body_md, p_questions, p_template_version);
end;
$$;

/** Who may work on a script's subject: the Owner or the lead's reviewer (discovery); staff with access to the client (kick-off). */
create or replace function private.can_work_call_script(p_kind text, p_lead uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'discovery' then p_lead is not null and private.can_work_lead(p_lead)
    when 'kickoff' then p_client is not null and private.is_staff() and private.can_access_client(p_client)
    else false
  end
$$;

/**
 * Staff save a script: a new one on the lead or client (from the template), or a change to
 * the one there. A change sends a ready script back to draft. Returns the script.
 */
create or replace function public.save_call_script(
  p_kind text, p_lead uuid, p_client uuid, p_body_md text, p_questions jsonb, p_template_version text default 'v1'
) returns public.call_scripts
language plpgsql security definer set search_path = '' as $$
declare
  s public.call_scripts;
  qs jsonb := private.call_script_questions(p_questions);
begin
  if p_kind not in ('discovery', 'kickoff') then raise exception 'A script is a discovery call script or a kick-off agenda' using errcode = '22023'; end if;
  if (p_kind = 'discovery') <> (p_lead is not null) or (p_kind = 'kickoff') <> (p_client is not null) then
    raise exception 'A discovery script belongs to a lead, a kick-off agenda to a client' using errcode = '22023';
  end if;
  if not private.can_work_call_script(p_kind, p_lead, p_client) then raise exception 'Not found' using errcode = 'P0002'; end if;
  if p_kind = 'discovery' and not exists (select 1 from public.leads where id = p_lead) then raise exception 'Lead not found' using errcode = 'P0002'; end if;
  if p_kind = 'kickoff' and not exists (select 1 from public.clients where id = p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  perform private.call_script_check(p_body_md, p_template_version);
  if p_kind = 'discovery' then
    select * into s from public.call_scripts where kind = 'discovery' and lead_id = p_lead for update;
  else
    select * into s from public.call_scripts where kind = 'kickoff' and client_id = p_client for update;
  end if;
  if s.id is null then
    insert into public.call_scripts (kind, lead_id, client_id, body_md, questions, template_version, prepared_by_user)
    values (p_kind, p_lead, p_client, p_body_md, qs, coalesce(p_template_version, 'v1'), auth.uid())
    returning * into s;
  elsif s.body_md is distinct from p_body_md or s.questions is distinct from qs then
    update public.call_scripts
    set body_md = p_body_md, questions = qs, template_version = coalesce(p_template_version, s.template_version),
        status = 'draft', ready_by = null, ready_at = null, edited_by = auth.uid(), edited_at = now()
    where id = s.id returning * into s;
  end if;
  return s;
end;
$$;

/** Staff mark a script ready for the call or meeting. */
create or replace function public.mark_call_script_ready(p_script uuid) returns public.call_scripts
language plpgsql security definer set search_path = '' as $$
declare
  s public.call_scripts;
begin
  select * into s from public.call_scripts where id = p_script for update;
  if s.id is null or not private.can_work_call_script(s.kind, s.lead_id, s.client_id) then raise exception 'Script not found' using errcode = 'P0002'; end if;
  if s.status = 'ready' then return s; end if;
  update public.call_scripts set status = 'ready', ready_by = auth.uid(), ready_at = now() where id = s.id returning * into s;
  return s;
end;
$$;

/** Staff link a client's kick-off agenda to the meeting whose minutes it pre-filled. */
create or replace function public.link_call_script_meeting(p_script uuid, p_meeting uuid) returns public.call_scripts
language plpgsql security definer set search_path = '' as $$
declare
  s public.call_scripts;
  m public.meetings;
begin
  select * into s from public.call_scripts where id = p_script for update;
  if s.id is null or s.kind <> 'kickoff' or not private.can_work_call_script(s.kind, s.lead_id, s.client_id) then raise exception 'Script not found' using errcode = 'P0002'; end if;
  select * into m from public.meetings where id = p_meeting;
  if m.id is null or m.client_id <> s.client_id then raise exception 'That meeting is not this client''s' using errcode = '22023'; end if;
  update public.call_scripts set meeting_id = m.id where id = s.id returning * into s;
  return s;
end;
$$;

-- ── Grants ───────────────────────────────────────────────────

revoke all on function private.ai_research_brand() from public;
revoke all on function private.queue_prospect_brief() from public;
revoke all on function private.prospect_brief_sources(jsonb) from public;
revoke all on function private.call_script_questions(jsonb) from public;
revoke all on function private.call_script_check(text, text) from public;
revoke all on function private.ai_save_call_script(public.ai_employees, text, uuid, uuid, text, jsonb, text) from public;
revoke all on function private.ai_onboarding_officer_caller() from public;
revoke all on function private.can_work_call_script(text, uuid, uuid) from public;
-- Used by the policies.
grant execute on function private.ai_research_brand() to authenticated;

revoke all on function public.ai_save_prospect_brief(uuid, text, text, uuid, text, text, jsonb) from public, anon;
revoke all on function public.mark_prospect_brief_reviewed(uuid) from public, anon;
revoke all on function public.ai_save_discovery_script(uuid, text, jsonb, text) from public, anon;
revoke all on function public.ai_save_kickoff_agenda(uuid, text, jsonb, text) from public, anon;
revoke all on function public.save_call_script(text, uuid, uuid, text, jsonb, text) from public, anon;
revoke all on function public.mark_call_script_ready(uuid) from public, anon;
revoke all on function public.link_call_script_meeting(uuid, uuid) from public, anon;
grant execute on function public.ai_save_prospect_brief(uuid, text, text, uuid, text, text, jsonb) to authenticated;
grant execute on function public.mark_prospect_brief_reviewed(uuid) to authenticated;
grant execute on function public.ai_save_discovery_script(uuid, text, jsonb, text) to authenticated;
grant execute on function public.ai_save_kickoff_agenda(uuid, text, jsonb, text) to authenticated;
grant execute on function public.save_call_script(text, uuid, uuid, text, jsonb, text) to authenticated;
grant execute on function public.mark_call_script_ready(uuid) to authenticated;
grant execute on function public.link_call_script_meeting(uuid, uuid) to authenticated;

-- ── Row-level security ───────────────────────────────────────

alter table public.prospect_briefs enable row level security;
-- Staff who read the lead (the Owner, the lead's reviewer); portal contacts never (is_staff()).
create policy prospect_briefs_read on public.prospect_briefs for select to authenticated
  using ((select private.is_staff()) and exists (select 1 from public.leads l where l.id = lead_id));
-- The switched-on Research Assistant reads the briefs it prepared, for leads it still reads. Read only.
create policy prospect_briefs_ai_read on public.prospect_briefs for select to authenticated
  using (prepared_by_ai = (select auth.uid()) and (select private.ai_research_brand()) is not null and exists (select 1 from public.leads l where l.id = lead_id));
revoke insert, update, delete on public.prospect_briefs from authenticated, anon;
grant select on public.prospect_briefs to authenticated;

alter table public.call_scripts enable row level security;
-- Discovery scripts with the lead (staff who read it); kick-off agendas with the client (staff with access).
create policy call_scripts_read on public.call_scripts for select to authenticated
  using ((select private.is_staff()) and (
    (kind = 'discovery' and exists (select 1 from public.leads l where l.id = lead_id))
    or (kind = 'kickoff' and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])))
  ));
-- AI employees with client data: their clients' kick-off agendas. Read only.
create policy call_scripts_ai_client_read on public.call_scripts for select to authenticated
  using (kind = 'kickoff' and client_id = any ((select private.ai_client_ids())::uuid[]));
-- The switched-on Research Assistant: the discovery scripts of the leads it reads. Read only.
create policy call_scripts_ai_research_read on public.call_scripts for select to authenticated
  using (kind = 'discovery' and (select private.ai_research_brand()) is not null and exists (select 1 from public.leads l where l.id = lead_id));
revoke insert, update, delete on public.call_scripts from authenticated, anon;
grant select on public.call_scripts to authenticated;
