-- Second Memory, step 6 (docs/SECOND-MEMORY.md §9, §13, §17): chart-of-accounts mapping
-- rules. The chart lives in the books; a rule adds the reasoning, per client:
--   "GrabFood remittances → 4020 Sales – Online, gross; commission goes to 6150."
--
-- A rule matches what the app actually reads on a document line or a batch row (OCR
-- fields, src/lib/ocr/fields.ts; the register template, src/lib/batch/register.ts).
-- Neither has a line description, so the match kinds are:
--   party           the supplier or customer: a TIN (first 9 digits, plus the branch when
--                   one other than 00000 is given) or, otherwise, the exact name
--                   (compared without case, punctuation or "Corp."/"Inc.");
--   party_contains  words in the party's name, e.g. "grabfood" (no case);
--   document_kind   the document type, e.g. purchase_receipt (a batch row: its register);
--   atc             the withholding ATC, e.g. WC158.
-- The matcher is src/lib/ledger/coa-rules.ts. Active rules come first (priority 1 first),
-- before the client's history; a rule only suggests: staff still choose the account and
-- post. Nothing here posts.
--
-- Writes go through functions only (no insert, update or delete policy for anyone):
--   add_coa_rule      the Owner or the client's assigned preparer or reviewer (staff access
--                     to a client is its assignment): active at once, a person wrote it.
--   accept_coa_rule / reject_coa_rule / retire_coa_rule
--                     the Owner or the client's assigned preparer or reviewer. A rejected
--                     proposal is kept as retired, never accepted.
--   ai_propose_coa_rule
--                     an AI employee's draft (AGENTS.md): switched on, the client among
--                     its clients and its books access Full (the rule names an account of
--                     the chart). Always 'proposed'; only a person makes it active.
--
-- Access: staff with access to the client read; portal contacts and anon nothing. AI
-- employees read only, at Full books access (private.ai_full_books_client_ids(): the
-- rules name accounts of the chart, which is books data). Marketing never (client_data).

create table public.coa_mapping_rules (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  match_kind text not null check (match_kind in ('party', 'party_contains', 'document_kind', 'atc')),
  match_value text not null check (length(match_value) between 1 and 200 and match_value = btrim(match_value)),
  -- Always one of the client's own accounts (composite key).
  account_id uuid not null,
  -- The rule's why, in plain words: "gross of commission; commission goes to 6150".
  note text not null default '' check (length(note) <= 2000),
  -- 1 is applied first.
  priority int not null default 100 check (priority between 1 and 999),
  status text not null default 'proposed' check (status in ('proposed', 'active', 'retired')),
  source text not null check (source in ('preparer', 'meeting', 'ai_pattern')),
  -- The meeting the rule came from. Plain uuid on purpose: public.meetings (Second Memory
  -- step 4) is built in parallel; a foreign key can be added once it exists.
  meeting_id uuid,
  proposed_by_user uuid references auth.users (id),
  proposed_by_ai uuid references public.ai_employees (user_id),
  proposed_at timestamptz not null default now(),
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  retired_by uuid references auth.users (id),
  retired_at timestamptz,
  retired_reason text check (length(retired_reason) <= 1000),
  foreign key (client_id, account_id) references public.ledger_accounts (client_id, id),
  constraint coa_mapping_rules_one_proposer check ((proposed_by_user is null) <> (proposed_by_ai is null)),
  constraint coa_mapping_rules_ai_source check (proposed_by_ai is null or source in ('ai_pattern', 'meeting')),
  constraint coa_mapping_rules_state check (
    (status = 'proposed' and accepted_at is null and retired_at is null)
    or (status = 'active' and accepted_at is not null and accepted_by is not null and retired_at is null)
    or (status = 'retired' and retired_at is not null and retired_by is not null)
  ),
  constraint coa_mapping_rules_atc check (match_kind <> 'atc' or match_value ~ '^W[A-Z][0-9]{3}$'),
  constraint coa_mapping_rules_kind check (match_kind <> 'document_kind' or match_value in ('sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued'))
);

create index coa_mapping_rules_client on public.coa_mapping_rules (client_id, status, priority);
create index coa_mapping_rules_account on public.coa_mapping_rules (account_id);
-- One active rule per match: retire the old one before a new mapping takes over.
create unique index coa_mapping_rules_one_active on public.coa_mapping_rules (client_id, match_kind, lower(match_value)) where status = 'active';

create trigger audit after insert or update or delete on public.coa_mapping_rules for each row execute function private.audit();

-- ── Helpers ──────────────────────────────────────────────────

-- The match value as stored: ATCs in capitals, document kinds in lower case, the rest trimmed.
create or replace function private.coa_rule_value(p_kind text, p_value text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := btrim(regexp_replace(coalesce(p_value, ''), '\s+', ' ', 'g'));
begin
  if p_kind not in ('party', 'party_contains', 'document_kind', 'atc') then
    raise exception 'Choose what the rule matches: party, party_contains, document_kind or atc' using errcode = '22023';
  end if;
  if p_kind = 'atc' then v := upper(v); end if;
  if p_kind = 'document_kind' then v := lower(v); end if;
  if v = '' then
    raise exception 'Enter what the rule matches' using errcode = '22023';
  end if;
  if length(v) > 200 then
    raise exception 'The match is too long (200 characters at most)' using errcode = '22023';
  end if;
  if p_kind = 'party_contains' and length(v) < 3 then
    raise exception 'Give at least 3 letters of the name to look for' using errcode = '22023';
  end if;
  if p_kind = 'atc' and v !~ '^W[A-Z][0-9]{3}$' then
    raise exception 'An ATC looks like WC158' using errcode = '22023';
  end if;
  if p_kind = 'document_kind' and v not in ('sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued') then
    raise exception 'Choose a document type that is booked: sales_invoice, purchase_receipt, bir_2307_received or bir_2307_issued' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- The account must be one of the client's own, and active.
create or replace function private.coa_rule_account(p_client uuid, p_account uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_account is null or not exists (select 1 from public.ledger_accounts where id = p_account and client_id = p_client and active) then
    raise exception 'Choose an active account from this client''s chart of accounts' using errcode = '22023';
  end if;
end;
$$;

-- The Owner, or the client's assigned preparer or reviewer: who decides a client's rules.
create or replace function private.coa_rule_decider(p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_staff() and (private.is_owner() or private.is_assigned(p_client))
$$;

-- ── Staff ────────────────────────────────────────────────────

create or replace function public.add_coa_rule(
  p_client uuid, p_kind text, p_value text, p_account uuid, p_note text default '', p_priority int default 100,
  p_source text default 'preparer', p_meeting uuid default null
) returns public.coa_mapping_rules
language plpgsql security definer set search_path = '' as $$
declare
  v text;
  r public.coa_mapping_rules;
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  v := private.coa_rule_value(p_kind, p_value);
  perform private.coa_rule_account(p_client, p_account);
  if coalesce(p_source, 'preparer') not in ('preparer', 'meeting') then
    raise exception 'A rule added by staff comes from a preparer or a meeting' using errcode = '22023';
  end if;
  if coalesce(p_priority, 100) not between 1 and 999 then
    raise exception 'Priority runs from 1 (first) to 999' using errcode = '22023';
  end if;
  if length(coalesce(p_note, '')) > 2000 then
    raise exception 'The reason is too long (2,000 characters at most)' using errcode = '22023';
  end if;
  if not private.coa_rule_decider(p_client) then
    raise exception 'Only the Owner or the client''s preparer or reviewer adds a rule' using errcode = '42501';
  end if;
  if exists (select 1 from public.coa_mapping_rules where client_id = p_client and match_kind = p_kind and lower(match_value) = lower(v) and status = 'active') then
    raise exception 'An active rule already maps this. Retire it first.' using errcode = '23505';
  end if;
  insert into public.coa_mapping_rules (
    client_id, match_kind, match_value, account_id, note, priority, status, source, meeting_id,
    proposed_by_user, accepted_by, accepted_at
  ) values (
    p_client, p_kind, v, p_account, btrim(coalesce(p_note, '')), coalesce(p_priority, 100),
    'active', coalesce(p_source, 'preparer'), p_meeting,
    auth.uid(), auth.uid(), now()
  ) returning * into r;
  return r;
end;
$$;

create or replace function public.accept_coa_rule(p_id uuid) returns public.coa_mapping_rules
language plpgsql security definer set search_path = '' as $$
declare
  r public.coa_mapping_rules;
begin
  select * into r from public.coa_mapping_rules where id = p_id for update;
  if r.id is null or not (private.is_staff() and private.can_access_client(r.client_id)) then
    raise exception 'Rule not found' using errcode = 'P0002';
  end if;
  if not private.coa_rule_decider(r.client_id) then
    raise exception 'Only the Owner or the client''s preparer or reviewer accepts a rule' using errcode = '42501';
  end if;
  if r.status <> 'proposed' then
    raise exception 'This rule is already %', r.status using errcode = '23514';
  end if;
  perform private.coa_rule_account(r.client_id, r.account_id);
  if exists (select 1 from public.coa_mapping_rules where client_id = r.client_id and match_kind = r.match_kind and lower(match_value) = lower(r.match_value) and status = 'active') then
    raise exception 'An active rule already maps this. Retire it first.' using errcode = '23505';
  end if;
  update public.coa_mapping_rules set status = 'active', accepted_by = auth.uid(), accepted_at = now()
  where id = p_id returning * into r;
  return r;
end;
$$;

-- Rejecting a proposal keeps it, retired and never accepted, with the reason.
create or replace function public.reject_coa_rule(p_id uuid, p_reason text default null) returns public.coa_mapping_rules
language plpgsql security definer set search_path = '' as $$
declare
  r public.coa_mapping_rules;
begin
  select * into r from public.coa_mapping_rules where id = p_id for update;
  if r.id is null or not (private.is_staff() and private.can_access_client(r.client_id)) then
    raise exception 'Rule not found' using errcode = 'P0002';
  end if;
  if not private.coa_rule_decider(r.client_id) then
    raise exception 'Only the Owner or the client''s preparer or reviewer rejects a rule' using errcode = '42501';
  end if;
  if r.status <> 'proposed' then
    raise exception 'Only a proposed rule can be rejected; this one is %', r.status using errcode = '23514';
  end if;
  update public.coa_mapping_rules
  set status = 'retired', retired_by = auth.uid(), retired_at = now(), retired_reason = coalesce(nullif(left(btrim(coalesce(p_reason, '')), 1000), ''), 'Rejected')
  where id = p_id returning * into r;
  return r;
end;
$$;

create or replace function public.retire_coa_rule(p_id uuid, p_reason text default null) returns public.coa_mapping_rules
language plpgsql security definer set search_path = '' as $$
declare
  r public.coa_mapping_rules;
begin
  select * into r from public.coa_mapping_rules where id = p_id for update;
  if r.id is null or not (private.is_staff() and private.can_access_client(r.client_id)) then
    raise exception 'Rule not found' using errcode = 'P0002';
  end if;
  if not private.coa_rule_decider(r.client_id) then
    raise exception 'Only the Owner or the client''s preparer or reviewer retires a rule' using errcode = '42501';
  end if;
  if r.status <> 'active' then
    raise exception 'Only an active rule can be retired; this one is %', r.status using errcode = '23514';
  end if;
  update public.coa_mapping_rules
  set status = 'retired', retired_by = auth.uid(), retired_at = now(), retired_reason = nullif(left(btrim(coalesce(p_reason, '')), 1000), '')
  where id = p_id returning * into r;
  return r;
end;
$$;

-- ── AI employees: a draft only ───────────────────────────────

create or replace function public.ai_propose_coa_rule(
  p_client uuid, p_kind text, p_value text, p_account uuid, p_note text, p_priority int default 100,
  p_source text default 'ai_pattern', p_meeting uuid default null
) returns public.coa_mapping_rules
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v text;
  r public.coa_mapping_rules;
begin
  if not exists (select 1 from public.ai_employees where user_id = me and enabled and client_data) then
    raise exception 'Only a switched-on AI employee allowed client data can propose a rule' using errcode = '42501';
  end if;
  if p_client is null or not (p_client = any (private.ai_client_ids())) then
    raise exception 'Not one of your clients' using errcode = '42501';
  end if;
  if not (p_client = any (private.ai_full_books_client_ids())) then
    raise exception 'Proposing a chart-of-accounts rule needs Full books access' using errcode = '42501';
  end if;
  v := private.coa_rule_value(p_kind, p_value);
  perform private.coa_rule_account(p_client, p_account);
  if coalesce(p_source, 'ai_pattern') not in ('ai_pattern', 'meeting') then
    raise exception 'An AI employee''s rule comes from a pattern in past entries or a meeting' using errcode = '22023';
  end if;
  if coalesce(p_priority, 100) not between 1 and 999 then
    raise exception 'Priority runs from 1 (first) to 999' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 10 or length(p_note) > 2000 then
    raise exception 'Give the rule''s reason for the preparer (10 to 2,000 characters)' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.coa_mapping_rules
    where client_id = p_client and match_kind = p_kind and lower(match_value) = lower(v) and account_id = p_account and status in ('proposed', 'active')
  ) then
    raise exception 'This rule is already proposed or active' using errcode = '23505';
  end if;
  insert into public.coa_mapping_rules (client_id, match_kind, match_value, account_id, note, priority, status, source, meeting_id, proposed_by_ai)
  values (p_client, p_kind, v, p_account, btrim(p_note), coalesce(p_priority, 100), 'proposed', coalesce(p_source, 'ai_pattern'), p_meeting, me)
  returning * into r;
  return r;
end;
$$;

revoke all on function private.coa_rule_value(text, text) from public;
revoke all on function private.coa_rule_account(uuid, uuid) from public;
revoke all on function private.coa_rule_decider(uuid) from public;
grant execute on function private.coa_rule_value(text, text) to authenticated;
grant execute on function private.coa_rule_account(uuid, uuid) to authenticated;
grant execute on function private.coa_rule_decider(uuid) to authenticated;

revoke execute on function public.add_coa_rule(uuid, text, text, uuid, text, int, text, uuid) from public, anon;
revoke execute on function public.accept_coa_rule(uuid) from public, anon;
revoke execute on function public.reject_coa_rule(uuid, text) from public, anon;
revoke execute on function public.retire_coa_rule(uuid, text) from public, anon;
revoke execute on function public.ai_propose_coa_rule(uuid, text, text, uuid, text, int, text, uuid) from public, anon;
grant execute on function public.add_coa_rule(uuid, text, text, uuid, text, int, text, uuid) to authenticated;
grant execute on function public.accept_coa_rule(uuid) to authenticated;
grant execute on function public.reject_coa_rule(uuid, text) to authenticated;
grant execute on function public.retire_coa_rule(uuid, text) to authenticated;
grant execute on function public.ai_propose_coa_rule(uuid, text, text, uuid, text, int, text, uuid) to authenticated;

-- ── Row-level security ───────────────────────────────────────

alter table public.coa_mapping_rules enable row level security;

-- Staff who can see the client read (portal contacts never: is_staff). No write policy.
create policy coa_mapping_rules_read on public.coa_mapping_rules for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));

-- AI employees: read only, their clients at Full books access (never Marketing).
create policy ai_coa_mapping_rules_read on public.coa_mapping_rules for select to authenticated
  using (client_id = any ((select private.ai_full_books_client_ids())::uuid[]));
