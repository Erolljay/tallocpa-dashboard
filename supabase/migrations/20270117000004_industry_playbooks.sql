-- Second Memory, step 7 (docs/SECOND-MEMORY.md §10.2, §12.1, §13.2; DECISIONS Q90, Q93):
-- Industry Playbooks, and the Research Assistant's two draft paths.
--
--   * public.industry_playbook_sections: one row per industry and section (how it runs,
--     chart-of-accounts template, best practice, tax points, common audit findings,
--     documents to ask for). The row holds the section's current text (body_md and its
--     citations: [{source, url, valid_as_of}]), its status (draft / approved) and version,
--     who prepared it (a person or an AI employee), and the Owner's approval with a
--     review date a year on. When a newer draft is waiting, the last approved text stays
--     on the row (approved_body_md, approved_citations, approved_version), so the app and
--     the Firm Wiki show the approved text and the difference. Every save is kept in
--     public.industry_playbook_section_versions. Playbooks explain reasoning; figures
--     still come from the engine. They name no client (Marketing reads them).
--   * Seeded with drafts for Retail, Service and Construction services from the §10.2
--     outlines (Q90): all draft, no citations. Tax points are worded "to verify and cite"
--     as the plan says; nothing is cited until someone checks the source.
--   * public.audit_rules gains who prepared a card (prepared_by_ai, prepared_by_name,
--     prepared_at), for the cards the Research Assistant drafts.
--
-- Writes, through functions only (no table write policy for anyone):
--   * save_playbook_section: the Owner or a Reviewer saves a section as a new version.
--     It goes back to draft, unless the Owner saves and approves in one step.
--   * approve_playbook_section / return_playbook_section: the Owner only.
--   * ai_save_playbook_section_draft and ai_save_audit_rule_draft: the Research Assistant
--     only (switched on), as drafts for the Owner. The audit card draft inserts a new card
--     or updates one only while its approval is 'draft'; an approved or on-hold card is
--     never touched. AGENTS.md: these are draft paths, not table policies; the Taskman
--     write exception is not widened.
--
-- Access: all staff read playbooks and their versions; switched-on AI employees read them
-- (firm reference, no client data; Marketing included). Portal users and anon read
-- nothing. Every change is in the audit log.

-- ── Tables ───────────────────────────────────────────────────

create or replace function private.playbook_sections() returns text[]
language sql immutable set search_path = '' as $$
  select array['how_it_runs', 'coa_template', 'best_practice', 'tax_points', 'audit_findings', 'documents_to_ask']
$$;

create table public.industry_playbook_sections (
  id uuid primary key default gen_random_uuid(),
  industry_id uuid not null references public.industries (id) on delete cascade,
  section text not null check (section = any (private.playbook_sections())),
  body_md text not null default '' check (length(body_md) <= 50000),
  citations jsonb not null default '[]' check (jsonb_typeof(citations) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  version int not null default 1 check (version > 0),
  -- Who prepared the current text: a person, an AI employee, or neither (the seed).
  prepared_by_user uuid references auth.users (id),
  prepared_by_ai uuid references public.ai_employees (user_id) on delete set null,
  prepared_by_name text,
  prepared_at timestamptz not null default now(),
  -- The last approved text, kept while a newer draft waits.
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  approved_version int,
  approved_body_md text,
  approved_citations jsonb,
  review_due date,
  -- The Owner returned the last draft, with a note.
  return_note text check (length(return_note) <= 1000),
  returned_version int,
  returned_by uuid references auth.users (id),
  returned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (industry_id, section),
  constraint industry_playbook_sections_preparer check (prepared_by_user is null or prepared_by_ai is null),
  constraint industry_playbook_sections_approved check (
    (approved_at is null and approved_version is null and approved_body_md is null and review_due is null)
    or (approved_at is not null and approved_version is not null and approved_body_md is not null and approved_citations is not null and review_due is not null)
  ),
  constraint industry_playbook_sections_status check (status = 'draft' or (approved_at is not null and approved_version = version))
);
create index industry_playbook_sections_status on public.industry_playbook_sections (status);
create trigger touch_updated_at before update on public.industry_playbook_sections for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.industry_playbook_sections for each row execute function private.audit();

create table public.industry_playbook_section_versions (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.industry_playbook_sections (id) on delete cascade,
  industry_id uuid not null references public.industries (id) on delete cascade,
  section text not null,
  version int not null check (version > 0),
  body_md text not null,
  citations jsonb not null,
  prepared_by_user uuid references auth.users (id),
  prepared_by_ai uuid references public.ai_employees (user_id) on delete set null,
  prepared_by_name text,
  saved_at timestamptz not null default now(),
  -- Set when the Owner approves this version.
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  unique (section_id, version)
);
create trigger audit after insert or update or delete on public.industry_playbook_section_versions for each row execute function private.audit();

-- Who prepared an audit rule card (the Research Assistant's drafts).
alter table public.audit_rules
  add column prepared_by_ai uuid references public.ai_employees (user_id) on delete set null,
  add column prepared_by_name text,
  add column prepared_at timestamptz;

-- ── Seed: the §10.2 outlines, as drafts ──────────────────────

insert into public.industry_playbook_sections (industry_id, section, body_md, prepared_by_name)
select i.id, s.section, s.body_md, 'Second Memory plan §10.2 (outline)'
from (values
  ('Retail', 'how_it_runs', $b$- Buys and sells goods; inventory is the main asset and the main risk.
- Sales in cash, by card and through e-wallets.
- Many also sell on online platforms, which remit the sales net of their fees.$b$),
  ('Retail', 'coa_template', $b$A template to start from; a client's own chart of accounts stays as it is.

- Inventory (merchandise)
- Cost of sales
- Sales by channel (store, online platform, wholesale)
- Platform fees and commissions
- E-wallet clearing (and card clearing)$b$),
  ('Retail', 'best_practice', $b$- Inventory counts, at least at year-end; more often for fast-moving stock.
- Cut-off of sales and purchases at month-end and year-end.
- POS to bank and e-wallet reconciliation: each day's POS reading against deposits and e-wallet settlements.
- Platform remittances recorded gross, not net: sales at the gross amount, the platform's fees as expense.$b$),
  ('Retail', 'tax_points', $b$Each point is **to verify and cite** before approval: its source and a "valid as of" date go in the citations. Nothing here is checked yet.

- ₱3M VAT threshold.
- 8% option for non-VAT individuals.
- Invoicing and POS/CAS registration.
- Withholding by top withholding agents on goods.
- Withholding by e-marketplaces on online sellers.
- Annual inventory list.
- Local business tax.$b$),
  ('Retail', 'audit_findings', $b$- POS sales against declared sales.
- Unsupported inventory.
- Missing 2307s.$b$),
  ('Retail', 'documents_to_ask', $b$Not in the plan's outline; drafted for the Owner to review.

- Registered POS / CAS and invoice details.
- Sales invoices and daily POS readings.
- Purchase invoices and delivery receipts.
- Inventory count sheets and the annual inventory list.
- Bank, e-wallet and online platform statements.
- 2307s from customers who withhold.$b$),

  ('Service', 'how_it_runs', $b$- Earns fees for services.
- Little or no inventory.
- Costs are mostly labour: salaries, contractors and professional fees.$b$),
  ('Service', 'coa_template', $b$A template to start from; a client's own chart of accounts stays as it is.

- Revenue by service line
- Receivables
- Unbilled revenue
- Professional and contractor fees
- Salaries$b$),
  ('Service', 'best_practice', $b$- Billing against collection: know what was billed, what was collected and what is still open.
- Revenue timing: record revenue in the period the service is done, whatever the tax basis.
- 2307 tracking per customer: every customer who withholds should give a 2307 for each quarter.$b$),
  ('Service', 'tax_points', $b$Each point is **to verify and cite** before approval: its source and a "valid as of" date go in the citations. Nothing here is checked yet.

- VAT basis for services under current rules (EOPT).
- Percentage tax for non-VAT.
- EWT on professional fees and the sworn declaration.
- 8% and 40% OSD options.
- Withholding by top withholding agents on services.$b$),
  ('Service', 'audit_findings', $b$- Income per 2307s above declared income.
- Unsupported expenses.
- Under-withheld fees.$b$),
  ('Service', 'documents_to_ask', $b$Not in the plan's outline; drafted for the Owner to review.

- Service contracts and engagement letters.
- Billing invoices and the list of open receivables.
- 2307s received, per customer and quarter.
- Payroll records.
- Invoices of contractors and professionals paid, and the 2307s issued to them.
- Sworn declarations received or given.$b$),

  ('Construction services', 'how_it_runs', $b$- Project-based: each contract is its own job.
- Billed by progress billings; the project owner keeps a retention until completion.
- Uses subcontractors and owned or rented equipment.$b$),
  ('Construction services', 'coa_template', $b$A template to start from; a client's own chart of accounts stays as it is.

- Contract revenue
- Contract assets and contract liabilities
- Retention receivable and retention payable
- Project costs
- Subcontract costs
- Equipment rental$b$),
  ('Construction services', 'best_practice', $b$- A cost ledger per project.
- Percentage-of-completion (PFRS 15) for revenue on contracts in progress.
- Retention tracking, receivable and payable, per project.
- PCAB licence on file.$b$),
  ('Construction services', 'tax_points', $b$Each point is **to verify and cite** before approval: its source and a "valid as of" date go in the citations. Nothing here is checked yet.

- Withholding on payments to contractors.
- Final VAT and income tax withholding on government projects.
- Withholding on subcontractors and equipment rental.
- VAT timing on progress billings.
- Local business tax for contractors.$b$),
  ('Construction services', 'audit_findings', $b$- Project owners' 2307s against declared revenue.
- Unsupported subcontractor costs.
- Retention mishandled in VAT and income.$b$),
  ('Construction services', 'documents_to_ask', $b$Not in the plan's outline; drafted for the Owner to review.

- Contracts, with their bills of quantities, per project.
- Progress billings and the project owner's certificates of accomplishment.
- Certificates of tax withheld from project owners (2307s), per billing.
- Subcontract agreements and subcontractors' invoices.
- Equipment rental agreements.
- PCAB licence.
- The project cost ledger.$b$)
) as s (industry, section, body_md)
join public.industries i on i.name = s.industry;

insert into public.industry_playbook_section_versions (section_id, industry_id, section, version, body_md, citations, prepared_by_name, saved_at)
select id, industry_id, section, version, body_md, citations, prepared_by_name, prepared_at from public.industry_playbook_sections;

-- ── Helpers ──────────────────────────────────────────────────

-- Checks a section's citations and keeps only their three fields:
-- [{source (1–300 characters), url ('' or http(s), up to 1,000), valid_as_of (YYYY-MM-DD)}], 50 at most.
create or replace function private.playbook_citations(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  c jsonb;
  src text;
  link text;
  asof text;
  out jsonb := '[]'::jsonb;
begin
  if p is null then return out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Citations must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p) > 50 then raise exception 'At most 50 citations' using errcode = '22023'; end if;
  for c in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(c) <> 'object' then raise exception 'Each citation has a source, a link and a valid-as-of date' using errcode = '22023'; end if;
    src := btrim(coalesce(c ->> 'source', ''));
    link := btrim(coalesce(c ->> 'url', ''));
    asof := btrim(coalesce(c ->> 'valid_as_of', ''));
    if src = '' or length(src) > 300 then raise exception 'Each citation names its source (300 characters at most)' using errcode = '22023'; end if;
    if link <> '' and (link !~ '^https?://[^\s]+$' or length(link) > 1000) then raise exception 'A citation link must be an http(s) address: %', link using errcode = '22023'; end if;
    if asof !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Each citation has a valid-as-of date (YYYY-MM-DD): %', src using errcode = '22023'; end if;
    begin
      perform asof::date;
    exception when others then
      raise exception 'Not a date: %', asof using errcode = '22023';
    end;
    out := out || jsonb_build_array(jsonb_build_object('source', src, 'url', link, 'valid_as_of', asof));
  end loop;
  return out;
end;
$$;

-- An industry by id, or by name (any case) for the AI tools.
create or replace function private.playbook_industry(p text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  found uuid;
begin
  if p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into found from public.industries where id = p::uuid;
  else
    select id into found from public.industries where lower(name) = lower(btrim(coalesce(p, '')));
  end if;
  if found is null then raise exception 'Industry not found' using errcode = 'P0002'; end if;
  return found;
end;
$$;

-- Saves a section's new text as the next version. Draft unless p_approve (the caller
-- checked it is the Owner). Returns the new version.
create or replace function private.playbook_write(
  p_industry uuid, p_section text, p_body text, p_citations jsonb, p_approve boolean, p_user uuid, p_ai uuid, p_name text
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  cur public.industry_playbook_sections;
  body text := btrim(coalesce(p_body, ''));
  cites jsonb := private.playbook_citations(p_citations);
  nxt int;
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not (p_section = any (private.playbook_sections())) then
    raise exception 'Unknown playbook section: %', p_section using errcode = '22023';
  end if;
  if body = '' then raise exception 'Write the section first' using errcode = '22023'; end if;
  if length(body) > 50000 then raise exception 'The section is too long (50,000 characters at most)' using errcode = '22023'; end if;

  select * into cur from public.industry_playbook_sections where industry_id = p_industry and section = p_section for update;
  if cur.id is null then
    insert into public.industry_playbook_sections (industry_id, section, body_md, version, prepared_by_name)
    values (p_industry, p_section, '', 1, p_name) returning * into cur;
    nxt := 1;
  else
    select coalesce(max(version), 0) + 1 into nxt from public.industry_playbook_section_versions where section_id = cur.id;
  end if;

  update public.industry_playbook_sections set
    body_md = body,
    citations = cites,
    version = nxt,
    status = case when p_approve then 'approved' else 'draft' end,
    prepared_by_user = p_user,
    prepared_by_ai = p_ai,
    prepared_by_name = p_name,
    prepared_at = now(),
    approved_by = case when p_approve then auth.uid() else approved_by end,
    approved_at = case when p_approve then now() else approved_at end,
    approved_version = case when p_approve then nxt else approved_version end,
    approved_body_md = case when p_approve then body else approved_body_md end,
    approved_citations = case when p_approve then cites else approved_citations end,
    review_due = case when p_approve then (today + interval '1 year')::date else review_due end,
    return_note = null, returned_version = null, returned_by = null, returned_at = null
  where id = cur.id;
  insert into public.industry_playbook_section_versions (section_id, industry_id, section, version, body_md, citations, prepared_by_user, prepared_by_ai, prepared_by_name, approved_by, approved_at)
  values (cur.id, p_industry, p_section, nxt, body, cites, p_user, p_ai, p_name,
    case when p_approve then auth.uid() end, case when p_approve then now() end);
  return nxt;
end;
$$;

-- The switched-on Research Assistant calling, or nothing.
create or replace function private.ai_research_caller() returns public.ai_employees
language sql stable security definer set search_path = '' as $$
  select e.* from public.ai_employees e
  where e.user_id = auth.uid() and e.enabled and e.key = 'research_assistant'
$$;

-- ── Staff and the Owner ──────────────────────────────────────

-- The Owner or a Reviewer saves a section as a new version. p_expected_version is the
-- version the person was editing: a save over a newer one is refused, not lost. The
-- section goes back to draft, unless the Owner saves and approves at once. A save that
-- changes nothing keeps the version (and, for the Owner with p_approve, approves it).
create or replace function public.save_playbook_section(
  p_industry uuid, p_section text, p_body_md text, p_citations jsonb, p_expected_version int, p_approve boolean default false
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  cur public.industry_playbook_sections;
  who text;
begin
  if coalesce(private.staff_role(), '') not in ('owner', 'reviewer') then
    raise exception 'Only the Owner or a Reviewer edits an Industry Playbook' using errcode = '42501';
  end if;
  if coalesce(p_approve, false) and not private.is_owner() then
    raise exception 'Only the Owner approves an Industry Playbook' using errcode = '42501';
  end if;
  if not exists (select 1 from public.industries where id = p_industry) then
    raise exception 'Industry not found' using errcode = 'P0002';
  end if;
  select * into cur from public.industry_playbook_sections where industry_id = p_industry and section = p_section for update;
  if p_expected_version is distinct from coalesce(cur.version, 0) then
    raise exception 'Someone saved this section since you opened it. Reload to see their changes, then save again.' using errcode = '40001';
  end if;
  if cur.id is not null and btrim(coalesce(p_body_md, '')) = cur.body_md and private.playbook_citations(p_citations) = cur.citations then
    if coalesce(p_approve, false) and cur.status = 'draft' then
      perform public.approve_playbook_section(p_industry, p_section, cur.version);
    end if;
    return cur.version;
  end if;
  select full_name into who from public.staff_profiles where user_id = auth.uid();
  return private.playbook_write(p_industry, p_section, p_body_md, p_citations, coalesce(p_approve, false), auth.uid(), null, who);
end;
$$;

-- The Owner approves the draft version they read. The approval is good for a year
-- (review_due), and the version is marked approved in the history.
create or replace function public.approve_playbook_section(p_industry uuid, p_section text, p_version int)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  cur public.industry_playbook_sections;
begin
  if not private.is_owner() then
    raise exception 'Only the Owner approves an Industry Playbook' using errcode = '42501';
  end if;
  select * into cur from public.industry_playbook_sections where industry_id = p_industry and section = p_section for update;
  if cur.id is null then raise exception 'Playbook section not found' using errcode = 'P0002'; end if;
  if cur.status <> 'draft' then raise exception 'This section is already approved' using errcode = '22023'; end if;
  if p_version is distinct from cur.version then
    raise exception 'The section changed since you read it. Reload, read the new version, then approve.' using errcode = '40001';
  end if;
  update public.industry_playbook_sections set
    status = 'approved',
    approved_by = auth.uid(),
    approved_at = now(),
    approved_version = cur.version,
    approved_body_md = cur.body_md,
    approved_citations = cur.citations,
    review_due = ((now() at time zone 'Asia/Manila')::date + interval '1 year')::date,
    return_note = null, returned_version = null, returned_by = null, returned_at = null
  where id = cur.id;
  update public.industry_playbook_section_versions set approved_by = auth.uid(), approved_at = now()
  where section_id = cur.id and version = cur.version;
end;
$$;

-- The Owner returns a draft with a note. The draft stays in the history; when an
-- approved text exists, the section goes back to it; otherwise it stays a draft, with
-- the note, for whoever drafts it next.
create or replace function public.return_playbook_section(p_industry uuid, p_section text, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  cur public.industry_playbook_sections;
  approved public.industry_playbook_section_versions;
  note text := btrim(coalesce(p_note, ''));
begin
  if not private.is_owner() then
    raise exception 'Only the Owner returns an Industry Playbook draft' using errcode = '42501';
  end if;
  select * into cur from public.industry_playbook_sections where industry_id = p_industry and section = p_section for update;
  if cur.id is null then raise exception 'Playbook section not found' using errcode = 'P0002'; end if;
  if cur.status <> 'draft' then raise exception 'Only a draft can be returned' using errcode = '22023'; end if;
  if note = '' then raise exception 'Say what to change' using errcode = '22023'; end if;
  if length(note) > 1000 then raise exception 'The note is too long (1,000 characters at most)' using errcode = '22023'; end if;
  if cur.approved_version is not null then
    select * into approved from public.industry_playbook_section_versions where section_id = cur.id and version = cur.approved_version;
  end if;
  update public.industry_playbook_sections set
    body_md = coalesce(cur.approved_body_md, cur.body_md),
    citations = coalesce(cur.approved_citations, cur.citations),
    version = coalesce(cur.approved_version, cur.version),
    status = case when cur.approved_version is not null then 'approved' else 'draft' end,
    prepared_by_user = case when cur.approved_version is not null then approved.prepared_by_user else cur.prepared_by_user end,
    prepared_by_ai = case when cur.approved_version is not null then approved.prepared_by_ai else cur.prepared_by_ai end,
    prepared_by_name = case when cur.approved_version is not null then approved.prepared_by_name else cur.prepared_by_name end,
    prepared_at = case when cur.approved_version is not null then coalesce(approved.saved_at, cur.prepared_at) else cur.prepared_at end,
    return_note = note,
    returned_version = cur.version,
    returned_by = auth.uid(),
    returned_at = now()
  where id = cur.id;
end;
$$;

-- ── The Research Assistant's drafts ──────────────────────────

-- A playbook section as a draft for the Owner. The industry by name or id. A tax-points
-- draft must cite its sources. Returns the draft's version.
create or replace function public.ai_save_playbook_section_draft(p_industry text, p_section text, p_body_md text, p_citations jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_research_caller();
  ind uuid;
begin
  if me.user_id is null then
    raise exception 'Only the Research Assistant, switched on, drafts Industry Playbooks' using errcode = '42501';
  end if;
  ind := private.playbook_industry(p_industry);
  if p_section = 'tax_points' and jsonb_array_length(private.playbook_citations(p_citations)) = 0 then
    raise exception 'Tax points need their sources: add a citation with a valid-as-of date for each point' using errcode = '22023';
  end if;
  return private.playbook_write(ind, p_section, p_body_md, p_citations, false, null, me.user_id, me.name);
end;
$$;

-- A BIR Audit Rules card as a draft for the Owner: a new card, or a change to one whose
-- approval is still 'draft'. Approved and on-hold cards are never touched (the Owner
-- sends a card back to draft first). Returns the card's key.
create or replace function public.ai_save_audit_rule_draft(
  p_key text, p_issuance text, p_title text, p_date_issued text, p_status text,
  p_official_source text, p_verified_against text, p_summary text, p_body_md text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_research_caller();
  k text := lower(btrim(coalesce(p_key, '')));
  cur public.audit_rules;
  issued text := btrim(coalesce(p_date_issued, ''));
  st text := btrim(coalesce(p_status, ''));
  label text;
  verified text := btrim(coalesce(p_verified_against, ''));
begin
  if me.user_id is null then
    raise exception 'Only the Research Assistant, switched on, drafts BIR audit rule cards' using errcode = '42501';
  end if;
  if k !~ '^[a-z0-9-]{3,60}$' then raise exception 'The key is lower-case letters, digits and dashes, e.g. rmo-22-2026' using errcode = '22023'; end if;
  if btrim(coalesce(p_issuance, '')) = '' or length(p_issuance) > 200 then raise exception 'Name the issuance (200 characters at most)' using errcode = '22023'; end if;
  if btrim(coalesce(p_title, '')) = '' or length(p_title) > 1000 then raise exception 'Give the issuance''s title (1,000 characters at most)' using errcode = '22023'; end if;
  if issued = '' or length(issued) > 100 then raise exception 'Give the date issued' using errcode = '22023'; end if;
  if st = '' or length(st) > 500 then raise exception 'Give the status (in force, amended, superseded, and by what)' using errcode = '22023'; end if;
  if btrim(coalesce(p_official_source, '')) = '' or length(p_official_source) > 2000 then raise exception 'Give the official source (the BIR PDF)' using errcode = '22023'; end if;
  if verified = '' or length(verified) > 2000 then raise exception 'Say what the card was checked against' using errcode = '22023'; end if;
  if btrim(coalesce(p_summary, '')) = '' or length(p_summary) > 1000 then raise exception 'Give a one-line summary (1,000 characters at most)' using errcode = '22023'; end if;
  if btrim(coalesce(p_body_md, '')) = '' or length(p_body_md) > 200000 then raise exception 'Write the card (200,000 characters at most)' using errcode = '22023'; end if;

  label := issued;
  if issued ~ '^\d{4}-\d{2}-\d{2}$' then
    begin
      label := to_char(issued::date, 'FMDD Mon YYYY');
    exception when others then
      raise exception 'Not a date: %', issued using errcode = '22023';
    end;
  end if;

  select * into cur from public.audit_rules where key = k for update;
  if cur.id is not null and cur.approval <> 'draft' then
    raise exception 'The card % is %; only the Owner changes it', cur.issuance, case cur.approval when 'approved' then 'approved' else 'on hold' end using errcode = '42501';
  end if;

  if cur.id is null then
    insert into public.audit_rules (key, issuance, title, date_issued, date_label, status, status_label, official_source, verified_against, verification,
      approval, summary, body_md, researched_on, sort_order, prepared_by_ai, prepared_by_name, prepared_at)
    values (k, btrim(p_issuance), btrim(p_title), issued, label, st, upper(left(st, 1)) || substr(st, 2), btrim(p_official_source), verified,
      case when verified ~* '^\s*official' then 'official' else 'secondary' end,
      'draft', btrim(p_summary), btrim(p_body_md), (now() at time zone 'Asia/Manila')::date, 200, me.user_id, me.name, now());
  else
    update public.audit_rules set
      issuance = btrim(p_issuance), title = btrim(p_title), date_issued = issued, date_label = label,
      status = st, status_label = upper(left(st, 1)) || substr(st, 2),
      official_source = btrim(p_official_source), verified_against = verified,
      verification = case when verified ~* '^\s*official' then 'official' else 'secondary' end,
      summary = btrim(p_summary), body_md = btrim(p_body_md),
      researched_on = (now() at time zone 'Asia/Manila')::date,
      prepared_by_ai = me.user_id, prepared_by_name = me.name, prepared_at = now()
    where id = cur.id;
  end if;
  return k;
end;
$$;

revoke all on function private.playbook_write(uuid, text, text, jsonb, boolean, uuid, uuid, text) from public, authenticated;
revoke all on function private.ai_research_caller() from public;
grant execute on function private.ai_research_caller() to authenticated;
revoke execute on function public.save_playbook_section(uuid, text, text, jsonb, int, boolean) from public, anon;
revoke execute on function public.approve_playbook_section(uuid, text, int) from public, anon;
revoke execute on function public.return_playbook_section(uuid, text, text) from public, anon;
revoke execute on function public.ai_save_playbook_section_draft(text, text, text, jsonb) from public, anon;
revoke execute on function public.ai_save_audit_rule_draft(text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_playbook_section(uuid, text, text, jsonb, int, boolean) to authenticated;
grant execute on function public.approve_playbook_section(uuid, text, int) to authenticated;
grant execute on function public.return_playbook_section(uuid, text, text) to authenticated;
grant execute on function public.ai_save_playbook_section_draft(text, text, text, jsonb) to authenticated;
grant execute on function public.ai_save_audit_rule_draft(text, text, text, text, text, text, text, text, text) to authenticated;

-- ── Row-level security ───────────────────────────────────────

alter table public.industry_playbook_sections enable row level security;
alter table public.industry_playbook_section_versions enable row level security;

-- Firm reference: every staff member and every switched-on AI employee (Marketing
-- included: playbooks never name a client) reads. No write policy for anyone.
create policy industry_playbook_sections_read on public.industry_playbook_sections for select to authenticated
  using ((select private.is_staff()) or (select private.ai_enabled()));
create policy industry_playbook_section_versions_read on public.industry_playbook_section_versions for select to authenticated
  using ((select private.is_staff()) or (select private.ai_enabled()));
