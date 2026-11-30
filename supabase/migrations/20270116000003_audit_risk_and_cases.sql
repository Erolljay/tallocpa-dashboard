-- Second Memory, step 10 (docs/SECOND-MEMORY.md §2, §12.2, §12.3, §13; DECISIONS Q93–Q96):
-- the Audit Risk Check's figures and explanations, and audit cases with their deadlines.
--
--   * public.audit_risk_figures(client, year): the figures the Audit Risk Check needs on top
--     of public.benchmark_check_figures (step 8), for one taxable year: total assets at the
--     prior year-end and the year-end and the net income from the books (trial balance,
--     totals only); the 2307s received in the year (register lines, totals per ATC); the
--     client's audit history (client_internal_profiles) and BIR registration date (COR,
--     client_registrations). The signals and their colours are worked out by tested code
--     (src/lib/audit/risk-check.ts) against public.audit_risk_thresholds; nothing here
--     estimates. Who may call it: as benchmark_check_figures (staff who can see the client;
--     an AI employee at Summary or Full books access to the client). Read only.
--   * public.audit_risk_explanations: on an amber or red signal, the explanation and the
--     supporting documents to prepare, per client, taxable year and signal; who prepared
--     it and when, and who accepted it (the Owner, or a reviewer assigned to the client).
--     A changed explanation needs accepting again. The draft columns are reserved for an
--     AI draft later; nothing writes them in this step (no AI write path).
--   * public.audit_cases and public.audit_case_events: an authority (eLA, TVN, Mission
--     Order) for a client and taxable year, and each notice on it (records request, First
--     Notice, Second and Final Notice, subpoena, NoD, PAN, FAN, FLD, FDDA) with the date
--     received and the due date. Due dates are computed by tested code
--     (src/lib/audit/case-deadlines.ts) from approved rule cards only; this database
--     refuses a computed date whose rule card is not approved, before receipt, or with no
--     basis. Other due dates are entered from the notice (manual_due). A second open eLA
--     for the same client and year is allowed with a warning (RMO 1-2026 Sec. IV; RMO
--     22-2026 IV(1)(b)). An event may point to the BIR mail it came from.
--   * public.audit_deadlines: open cases' events still to answer, with a due date: read by
--     the deadline pages, the morning email, upcoming_filings and the Chief of Staff's
--     schedule (public.ai_my_schedule now lists them as 'audit').
--
-- Access: staff who can see the client (the Owner, staff assigned to it) read; the same
-- people write, through the functions below only (no table write policy for anyone). The
-- Owner or a reviewer assigned to the client accepts an explanation. Client portal users
-- and anon read nothing. AI employees (AGENTS.md): read only, their clients only
-- (private.ai_client_ids()); never Marketing (client_data = false); none writes.

-- ── The Audit Risk Check's figures ───────────────────────────

create or replace function public.audit_risk_figures(p_client uuid, p_year int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
  y_start date;
  y_end date;
  b public.client_books;
  books jsonb;
  cwt jsonb;
  p public.client_internal_profiles;
  registered date;
begin
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception 'Choose a taxable year' using errcode = '22023';
  end if;
  select * into c from public.clients where id = p_client;
  if c.id is null then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if private.is_staff() then
    if not private.can_access_client(p_client) then
      raise exception 'Client not found' using errcode = 'P0002';
    end if;
  elsif private.ai_books_level(auth.uid(), p_client) not in ('summary', 'full') then
    raise exception 'No books access for this client' using errcode = '42501';
  end if;

  y_end := (make_date(p_year, c.fiscal_year_end_month, 1) + interval '1 month - 1 day')::date;
  y_start := (make_date(p_year, c.fiscal_year_end_month, 1) - interval '11 months')::date;

  select * into b from public.client_books where client_id = p_client;
  if b.client_id is not null then
    -- Opening = before the year began (the opening balances are dated the day before the
    -- books start); closing = through the year-end. Closing entries are left out by trial_balance.
    select jsonb_build_object(
      'books_start', b.books_start,
      'asset_accounts', count(*) filter (where t.type = 'asset'),
      'assets_start', coalesce(sum(t.opening) filter (where t.type = 'asset'), 0),
      'assets_end', coalesce(sum(t.closing) filter (where t.type = 'asset'), 0),
      'net_income', coalesce(sum(t.credit - t.debit) filter (where t.type in ('revenue', 'cost', 'expense', 'other_income', 'income_tax')), 0)
    ) into books
    from public.trial_balance(p_client, y_start, y_end) t;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('atc', x.atc, 'total', x.total, 'withholding', x.withholding, 'lines', x.lines) order by x.atc), '[]'::jsonb)
  into cwt
  from (
    select r.atc, sum(r.total) as total, sum(r.withholding) as withholding, count(*)::int as lines
    from public.register_lines r
    where r.client_id = p_client and r.kind = 'cwt_received' and r.month between y_start and y_end
    group by r.atc
  ) x;

  select * into p from public.client_internal_profiles where client_id = p_client;
  select r.registration_date into registered from public.client_registrations r
  where r.client_id = p_client and r.registration_date is not null
  order by r.created_at desc limit 1;

  return jsonb_build_object(
    'year', p_year, 'year_start', y_start, 'year_end', y_end, 'books', books, 'cwt', cwt,
    'audit_history', coalesce(p.audit_history, 'unknown'), 'last_audited_year', p.last_audited_year,
    'registered_on', registered
  );
end;
$$;

-- ── Explanations ─────────────────────────────────────────────

create table public.audit_risk_explanations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  taxable_year smallint not null check (taxable_year between 2000 and 2100),
  signal_key text not null references public.audit_risk_thresholds (key) on update cascade,
  explanation text not null check (length(btrim(explanation)) > 0 and length(explanation) <= 10000),
  documents text not null default '' check (length(documents) <= 10000),
  prepared_by uuid references auth.users (id),
  prepared_at timestamptz not null default now(),
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  -- Reserved for an AI draft awaiting a person (later step); nothing writes these yet.
  draft_explanation text check (draft_explanation is null or length(draft_explanation) <= 10000),
  draft_documents text check (draft_documents is null or length(draft_documents) <= 10000),
  draft_by uuid references auth.users (id),
  draft_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (client_id, taxable_year, signal_key),
  constraint audit_risk_explanations_accepted check ((accepted_by is null) = (accepted_at is null))
);
create trigger touch_updated_at before update on public.audit_risk_explanations for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.audit_risk_explanations for each row execute function private.audit();

-- ── Audit cases and their events ─────────────────────────────

create table public.audit_cases (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  taxable_year smallint not null check (taxable_year between 2000 and 2100),
  authority_kind text not null check (authority_kind in ('eLA', 'TVN', 'MO')),
  authority_no text not null default '' check (length(authority_no) <= 100),
  issued_on date,
  received_on date,
  taxes_covered text[] not null default '{}',
  periods text not null default '' check (length(periods) <= 500),
  status text not null default 'open' check (status in ('open', 'closed')),
  notes text not null default '' check (length(notes) <= 10000),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint audit_cases_closed check ((status = 'closed') = (closed_at is not null)),
  constraint audit_cases_dates check (issued_on is null or received_on is null or received_on >= issued_on)
);
create index audit_cases_client on public.audit_cases (client_id, taxable_year);
create trigger touch_updated_at before update on public.audit_cases for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.audit_cases for each row execute function private.audit();

create table public.audit_case_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.audit_cases (id) on delete cascade,
  -- The case's client, kept here for access rules and the deadline lists.
  client_id uuid not null references public.clients (id) on delete restrict,
  kind text not null check (kind in ('authority', 'first_notice_records', 'second_final_notice', 'subpoena', 'nod', 'pan', 'fan', 'fld', 'fdda', 'other')),
  received_on date,
  due_on date,
  -- How the due date was found: the card's words and the arithmetic, or "from the notice".
  due_basis text not null default '' check (length(due_basis) <= 4000),
  due_rule_key text references public.audit_rules (key) on update cascade,
  manual_due boolean not null default true,
  done_on date,
  notes text not null default '' check (length(notes) <= 10000),
  bir_mail_id uuid references public.bir_mail (id) on delete set null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint audit_case_events_computed check (
    manual_due or (due_on is not null and received_on is not null and due_rule_key is not null and length(btrim(due_basis)) > 0)
  ),
  constraint audit_case_events_due check (due_on is null or received_on is null or due_on >= received_on)
);
create index audit_case_events_case on public.audit_case_events (case_id);
create index audit_case_events_open on public.audit_case_events (due_on) where done_on is null and due_on is not null;
create trigger touch_updated_at before update on public.audit_case_events for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.audit_case_events for each row execute function private.audit();

-- ── Who writes ───────────────────────────────────────────────

-- Staff who work on the client: the Owner, or staff assigned to it. Refuses everyone else
-- (AI employees have no staff row, so they never pass).
create or replace function private.audit_writer(p_client uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to the client record this' using errcode = '42501';
  end if;
end;
$$;

-- An event's due date: a computed one only from an approved rule card, on or after receipt,
-- with its basis; otherwise entered from the notice.
create or replace function private.check_audit_due(p_received date, p_due date, p_basis text, p_rule text, p_manual boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_manual is null then
    raise exception 'Say whether the due date is computed or from the notice' using errcode = '22023';
  end if;
  if not p_manual then
    if p_received is null or p_due is null or p_rule is null or length(btrim(coalesce(p_basis, ''))) = 0 then
      raise exception 'A computed due date needs the date received, the rule card and the basis' using errcode = '22023';
    end if;
    if not exists (select 1 from public.audit_rules r where r.key = p_rule and r.approval = 'approved') then
      raise exception 'Due dates are computed only from rule cards the Owner approved (%)', p_rule using errcode = '22023';
    end if;
  elsif p_rule is not null then
    raise exception 'A due date from the notice names no rule card' using errcode = '22023';
  end if;
  if p_due is not null and p_received is not null and p_due < p_received then
    raise exception 'The due date is before the date received' using errcode = '22023';
  end if;
end;
$$;

-- Opens a case with its authority event (the records request). Returns the case id and,
-- when the client already has an open eLA case for the year, the single-instance warning.
create or replace function public.open_audit_case(
  p_client uuid, p_taxable_year int, p_authority_kind text, p_authority_no text, p_issued_on date, p_received_on date,
  p_taxes_covered text[], p_periods text, p_notes text,
  p_due_on date, p_due_basis text, p_due_rule_key text, p_manual_due boolean, p_bir_mail uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  case_id uuid;
  warning text;
  taxes text[];
begin
  perform private.audit_writer(p_client);
  if p_taxable_year is null or p_taxable_year < 2000 or p_taxable_year > extract(year from now())::int + 1 then
    raise exception 'Choose the taxable year the authority covers' using errcode = '22023';
  end if;
  if p_authority_kind is null or p_authority_kind not in ('eLA', 'TVN', 'MO') then
    raise exception 'Choose the authority: eLA, TVN or Mission Order' using errcode = '22023';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the authority was received' using errcode = '22023';
  end if;
  if p_received_on > (now() at time zone 'Asia/Manila')::date then
    raise exception 'The date received is in the future' using errcode = '22023';
  end if;
  if p_bir_mail is not null and not exists (select 1 from public.bir_mail m where m.id = p_bir_mail and m.client_id = p_client) then
    raise exception 'That BIR email is not linked to this client' using errcode = '22023';
  end if;
  perform private.check_audit_due(p_received_on, p_due_on, p_due_basis, p_due_rule_key, p_manual_due);
  select coalesce(array_agg(distinct btrim(t)) filter (where btrim(t) <> ''), '{}') into taxes from unnest(coalesce(p_taxes_covered, '{}')) t;

  if p_authority_kind = 'eLA' and exists (
    select 1 from public.audit_cases a
    where a.client_id = p_client and a.taxable_year = p_taxable_year and a.authority_kind = 'eLA' and a.status = 'open'
  ) then
    warning := 'This client already has an open eLA case for this taxable year. RMO 1-2026 Sec. IV prohibits multiple or overlapping eLAs for the same taxpayer and year (single-instance audit); RMO 22-2026 IV(1)(b) still allows a subsequent eLA for continuity of audit. Check which it is.';
  end if;

  insert into public.audit_cases (client_id, taxable_year, authority_kind, authority_no, issued_on, received_on, taxes_covered, periods, notes, created_by)
  values (p_client, p_taxable_year, p_authority_kind, btrim(coalesce(p_authority_no, '')), p_issued_on, p_received_on, taxes,
          btrim(coalesce(p_periods, '')), btrim(coalesce(p_notes, '')), auth.uid())
  returning id into case_id;
  insert into public.audit_case_events (case_id, client_id, kind, received_on, due_on, due_basis, due_rule_key, manual_due, bir_mail_id, created_by)
  values (case_id, p_client, 'authority', p_received_on, p_due_on, btrim(coalesce(p_due_basis, '')), p_due_rule_key, p_manual_due, p_bir_mail, auth.uid());
  return jsonb_build_object('case_id', case_id, 'warning', warning);
end;
$$;

-- Adds a notice to an open case.
create or replace function public.add_audit_case_event(
  p_case uuid, p_kind text, p_received_on date, p_due_on date, p_due_basis text, p_due_rule_key text, p_manual_due boolean,
  p_notes text default null, p_bir_mail uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  a public.audit_cases;
  id uuid;
begin
  select * into a from public.audit_cases where audit_cases.id = p_case;
  if a.id is null then raise exception 'Audit case not found' using errcode = 'P0002'; end if;
  perform private.audit_writer(a.client_id);
  if a.status <> 'open' then
    raise exception 'This audit case is closed; reopen it first' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('authority', 'first_notice_records', 'second_final_notice', 'subpoena', 'nod', 'pan', 'fan', 'fld', 'fdda', 'other') then
    raise exception 'Choose the kind of notice' using errcode = '22023';
  end if;
  if p_received_on is not null and p_received_on > (now() at time zone 'Asia/Manila')::date then
    raise exception 'The date received is in the future' using errcode = '22023';
  end if;
  if p_bir_mail is not null and not exists (select 1 from public.bir_mail m where m.id = p_bir_mail and m.client_id = a.client_id) then
    raise exception 'That BIR email is not linked to this client' using errcode = '22023';
  end if;
  perform private.check_audit_due(p_received_on, p_due_on, p_due_basis, p_due_rule_key, p_manual_due);
  if length(coalesce(p_notes, '')) > 10000 then raise exception 'The note is too long' using errcode = '22023'; end if;
  insert into public.audit_case_events (case_id, client_id, kind, received_on, due_on, due_basis, due_rule_key, manual_due, notes, bir_mail_id, created_by)
  values (a.id, a.client_id, p_kind, p_received_on, p_due_on, btrim(coalesce(p_due_basis, '')), p_due_rule_key, p_manual_due, btrim(coalesce(p_notes, '')), p_bir_mail, auth.uid())
  returning audit_case_events.id into id;
  return id;
end;
$$;

-- Marks a notice answered (done_on), or not yet (null).
create or replace function public.set_audit_case_event_done(p_event uuid, p_done_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.audit_case_events;
begin
  select * into e from public.audit_case_events where id = p_event;
  if e.id is null then raise exception 'Audit case event not found' using errcode = 'P0002'; end if;
  perform private.audit_writer(e.client_id);
  if p_done_on is not null and p_done_on > (now() at time zone 'Asia/Manila')::date then
    raise exception 'The date done is in the future' using errcode = '22023';
  end if;
  update public.audit_case_events set done_on = p_done_on where id = p_event;
end;
$$;

-- Closes or reopens a case, with a note.
create or replace function public.set_audit_case_status(p_case uuid, p_status text, p_notes text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.audit_cases;
begin
  select * into a from public.audit_cases where id = p_case;
  if a.id is null then raise exception 'Audit case not found' using errcode = 'P0002'; end if;
  perform private.audit_writer(a.client_id);
  if p_status is null or p_status not in ('open', 'closed') then
    raise exception 'Choose open or closed' using errcode = '22023';
  end if;
  if length(coalesce(p_notes, '')) > 10000 then raise exception 'The note is too long' using errcode = '22023'; end if;
  update public.audit_cases set
    status = p_status,
    closed_at = case when p_status = 'closed' then coalesce(a.closed_at, now()) end,
    notes = case when nullif(btrim(coalesce(p_notes, '')), '') is null then a.notes
                 else left(btrim(a.notes || E'\n' || btrim(p_notes)), 10000) end
  where id = p_case;
end;
$$;

-- Saves the explanation and the documents to prepare for a signal. A change clears the
-- acceptance. Returns the row's id.
create or replace function public.save_audit_risk_explanation(p_client uuid, p_year int, p_signal text, p_explanation text, p_documents text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ex public.audit_risk_explanations;
  expl text := btrim(coalesce(p_explanation, ''));
  docs text := btrim(coalesce(p_documents, ''));
  id uuid;
begin
  perform private.audit_writer(p_client);
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception 'Choose a taxable year' using errcode = '22023';
  end if;
  if not exists (select 1 from public.audit_risk_thresholds t where t.key = p_signal) then
    raise exception 'Unknown signal' using errcode = '22023';
  end if;
  if expl = '' then raise exception 'Write the explanation' using errcode = '22023'; end if;
  if length(expl) > 10000 or length(docs) > 10000 then raise exception 'The text is too long (10,000 characters at most)' using errcode = '22023'; end if;
  select * into ex from public.audit_risk_explanations e where e.client_id = p_client and e.taxable_year = p_year and e.signal_key = p_signal for update;
  if ex.id is null then
    insert into public.audit_risk_explanations (client_id, taxable_year, signal_key, explanation, documents, prepared_by)
    values (p_client, p_year, p_signal, expl, docs, auth.uid())
    returning audit_risk_explanations.id into id;
    return id;
  end if;
  if (ex.explanation, ex.documents) is not distinct from (expl, docs) then
    return ex.id;
  end if;
  update public.audit_risk_explanations set
    explanation = expl, documents = docs, prepared_by = auth.uid(), prepared_at = now(), accepted_by = null, accepted_at = null
  where audit_risk_explanations.id = ex.id;
  return ex.id;
end;
$$;

-- The Owner, or a reviewer assigned to the client, accepts an explanation.
create or replace function public.accept_audit_risk_explanation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ex public.audit_risk_explanations;
begin
  select * into ex from public.audit_risk_explanations where id = p_id for update;
  if ex.id is null or not (private.is_staff() and private.can_access_client(ex.client_id)) then
    raise exception 'Explanation not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(ex.client_id, 'reviewer')) then
    raise exception 'Only the Owner or the client''s reviewer accepts an explanation' using errcode = '42501';
  end if;
  if ex.accepted_at is not null then
    raise exception 'This explanation is already accepted' using errcode = '22023';
  end if;
  update public.audit_risk_explanations set accepted_by = auth.uid(), accepted_at = now() where id = p_id;
end;
$$;

revoke all on function private.audit_writer(uuid) from public;
revoke all on function private.check_audit_due(date, date, text, text, boolean) from public;
grant execute on function private.audit_writer(uuid) to authenticated;
grant execute on function private.check_audit_due(date, date, text, text, boolean) to authenticated;
revoke execute on function public.audit_risk_figures(uuid, int) from public, anon;
revoke execute on function public.open_audit_case(uuid, int, text, text, date, date, text[], text, text, date, text, text, boolean, uuid) from public, anon;
revoke execute on function public.add_audit_case_event(uuid, text, date, date, text, text, boolean, text, uuid) from public, anon;
revoke execute on function public.set_audit_case_event_done(uuid, date) from public, anon;
revoke execute on function public.set_audit_case_status(uuid, text, text) from public, anon;
revoke execute on function public.save_audit_risk_explanation(uuid, int, text, text, text) from public, anon;
revoke execute on function public.accept_audit_risk_explanation(uuid) from public, anon;
grant execute on function public.audit_risk_figures(uuid, int) to authenticated;
grant execute on function public.open_audit_case(uuid, int, text, text, date, date, text[], text, text, date, text, text, boolean, uuid) to authenticated;
grant execute on function public.add_audit_case_event(uuid, text, date, date, text, text, boolean, text, uuid) to authenticated;
grant execute on function public.set_audit_case_event_done(uuid, date) to authenticated;
grant execute on function public.set_audit_case_status(uuid, text, text) to authenticated;
grant execute on function public.save_audit_risk_explanation(uuid, int, text, text, text) to authenticated;
grant execute on function public.accept_audit_risk_explanation(uuid) to authenticated;

-- ── Open deadlines ───────────────────────────────────────────

-- Events of open cases still to answer, with a due date. security_invoker: each reader
-- sees only the rows the tables' policies give them.
create view public.audit_deadlines with (security_invoker = true) as
  select e.id as event_id, a.id as case_id, a.client_id, c.code as client_code, c.name as client_name,
         a.taxable_year, a.authority_kind, a.authority_no, e.kind, e.received_on, e.due_on, e.due_basis, e.due_rule_key, e.manual_due
  from public.audit_case_events e
  join public.audit_cases a on a.id = e.case_id
  join public.clients c on c.id = a.client_id
  where a.status = 'open' and e.done_on is null and e.due_on is not null;

revoke all on public.audit_deadlines from anon;

-- ── Row-level security ───────────────────────────────────────

alter table public.audit_risk_explanations enable row level security;
alter table public.audit_cases enable row level security;
alter table public.audit_case_events enable row level security;

-- Staff who can see the client read (portal contacts never: is_staff). No write policy:
-- the functions above write.
create policy audit_risk_explanations_read on public.audit_risk_explanations for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy audit_cases_read on public.audit_cases for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy audit_case_events_read on public.audit_case_events for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));

-- AI employees: read only, their clients only (never Marketing: client_data = false).
create policy ai_audit_risk_explanations_read on public.audit_risk_explanations for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_audit_cases_read on public.audit_cases for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_audit_case_events_read on public.audit_case_events for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));

revoke all on public.audit_risk_explanations, public.audit_cases, public.audit_case_events from anon;

-- ── The Chief of Staff's schedule: audit-case deadlines ──────
-- As 20270110000003_ai_my_schedule.sql, plus 'audit': open audit-case notices of its own
-- clients still to answer, due that day (the Owner's morning brief, §12.3).

create or replace function public.ai_my_schedule(p_from date, p_to date)
returns table (
  kind text,
  starts_at timestamptz,
  ends_at timestamptz,
  on_date date,
  title text,
  client_code text,
  client_name text,
  place text,
  source text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_schedule_caller();
  owner uuid;
  mine uuid[];
  t_from timestamptz;
  t_to timestamptz;
begin
  if me.user_id is null then
    raise exception 'Only the switched-on Chief of Staff can read the schedule' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then
    raise exception 'Give a period of at most 31 days' using errcode = '22023';
  end if;
  select sp.user_id into owner from public.staff_profiles sp
  where sp.brand_id = me.brand_id and sp.role = 'owner' and sp.active
  order by (sp.user_id = me.supervisor_user_id) desc, sp.created_at
  limit 1;
  if owner is null then
    raise exception 'No active Owner to read the schedule of' using errcode = 'P0002';
  end if;
  mine := private.ai_client_ids();
  t_from := (p_from::timestamp) at time zone 'Asia/Manila';
  t_to := ((p_to + 1)::timestamp) at time zone 'Asia/Manila';

  return query
    -- Client meetings booked with the Owner.
    select 'meeting', m.starts_at, m.ends_at, (m.starts_at at time zone 'Asia/Manila')::date,
           'Client meeting' || coalesce(': ' || m.topic, ''),
           case when c.id = any (mine) then c.code end, case when c.id = any (mine) then c.name end,
           m.meet_url, 'Portal booking'
    from public.client_meetings m join public.clients c on c.id = m.client_id
    where m.staff_user_id = owner and m.cancelled_at is null and m.starts_at < t_to and m.ends_at > t_from
    union all
    -- Discovery calls booked with the Owner, not yet held.
    select 'call', d.scheduled_at, d.scheduled_until, (d.scheduled_at at time zone 'Asia/Manila')::date,
           'Discovery call: ' || l.business_name, null, null, d.meet_url,
           case d.booked_via when 'booking_page' then 'Booking page' else 'Booked by staff' end
    from public.discovery_calls d join public.leads l on l.id = d.lead_id
    where d.host_user_id = owner and d.held_at is null and l.brand_id = me.brand_id
      and d.scheduled_at >= t_from and d.scheduled_at < t_to
    union all
    -- Returns due that day, not yet filed, of its own clients: one line per day.
    select 'returns', null::timestamptz, null::timestamptz, x.due_date,
           x.n || case when x.n = 1 then ' return due: ' else ' returns due: ' end || x.forms,
           null, null, null, 'Filing deadlines'
    from (
      select f.due_date, sum(f.k)::int as n,
             string_agg(f.form || case when f.k > 1 then ' ×' || f.k else '' end, ', ' order by f.form) as forms
      from (
        select fi.due_date, fi.form, count(*)::int as k
        from public.filing_instances fi
        where fi.client_id = any (mine) and fi.status <> 'filed' and fi.due_date between p_from and p_to
        group by fi.due_date, fi.form
      ) f
      group by f.due_date
    ) x
    union all
    -- The Owner's tasks due that day.
    select 'task', null, null, t.due_date,
           t.title || case t.priority when 'high' then ' (high priority)' else '' end,
           case when t.client_id = any (mine) then c.code end, case when t.client_id = any (mine) then c.name end,
           null, 'Task'
    from public.staff_tasks t left join public.clients c on c.id = t.client_id
    where t.assigned_to = owner and t.status = 'open' and t.due_date between p_from and p_to
    union all
    -- The Owner's open requests and tickets due that day.
    select 'request', null, null, r.due_date,
           case r.direction when 'to_client' then 'Request to client: ' else 'Client ticket: ' end || r.subject,
           case when r.client_id = any (mine) then c.code end, case when r.client_id = any (mine) then c.name end,
           null, 'Requests'
    from public.client_requests r join public.clients c on c.id = r.client_id
    where r.assigned_to = owner and r.status <> 'closed' and r.due_date between p_from and p_to
    union all
    -- Open registration cases with a target date that day, for its own clients.
    select 'registration', null, null, g.target_date,
           'Registration target date: ' || replace(g.kind, '_', ' '),
           c.code, c.name, g.lgu, 'Business registration'
    from public.registration_cases g join public.clients c on c.id = g.client_id
    where g.status = 'open' and g.client_id = any (mine) and g.target_date between p_from and p_to
    union all
    -- Audit-case notices of its own clients still to answer, due that day.
    select 'audit', null, null, e.due_on,
           'BIR audit: ' || case e.kind
             when 'authority' then 'records for the ' || a.authority_kind
             when 'first_notice_records' then 'First Notice (records)'
             when 'second_final_notice' then 'Second and Final Notice'
             when 'subpoena' then 'subpoena'
             when 'nod' then 'Notice of Discrepancy'
             when 'pan' then 'reply to the PAN'
             when 'fan' then 'protest the FAN'
             when 'fld' then 'protest the FLD'
             when 'fdda' then 'FDDA'
             else 'notice' end || ' (TY ' || a.taxable_year || ')',
           c.code, c.name, null, 'Audit cases'
    from public.audit_case_events e
    join public.audit_cases a on a.id = e.case_id
    join public.clients c on c.id = a.client_id
    where a.status = 'open' and e.done_on is null and a.client_id = any (mine) and e.due_on between p_from and p_to;
end;
$$;

revoke all on function public.ai_my_schedule(date, date) from public;
grant execute on function public.ai_my_schedule(date, date) to authenticated;
