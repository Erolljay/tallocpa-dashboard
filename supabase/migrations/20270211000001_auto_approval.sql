-- Automatic approval of routine documents (Owner, 27 December 2026): when the Document
-- Clerk is more than 95% sure, the document is approved and booked, account title
-- included, and staff handle only the exceptions. docs/AUTO-APPROVAL.md.
--
-- OFF by default: applying this migration changes nothing until the Owner chooses a mode.
--
--   off     nothing is checked or recorded;
--   watch   each suggestion is checked and what WOULD have been booked is recorded. Staff
--           work as before; their decision is then compared with the record;
--   live    a document that passes is approved and booked at once, but only while the
--           record below proves the rule right more than 95% of the time. Until then, and
--           whenever it slips, live behaves as watch.
--
-- Who approves. The AI employee still cannot approve, post or change anything: it only
-- saves its suggestion (ai_save_draft). The Owner's rule, in this file, decides, run by
-- the app's own service login, never by an AI employee or a signed-in person. A booked
-- document has NO approver or poster by name (approved_by, posted_by are null) and one
-- row in auto_approvals saying what was booked, why and when. It never touches a return,
-- a statement, a payment or anything a client is sent.
--
-- "More than 95% sure" is measured, not claimed. The reading's own confidence is not an
-- accuracy: staff do correct figures that were read with 95% or more. So:
--   1. a document must pass every check of private.auto_approval_check() and of
--      src/lib/documents/auto-approve.ts;
--   2. the rule's past answers, compared with what people decided, must show that it is
--      right more than 95% of the time: the chance of a record this good, were it wrong
--      5% of the time, must be 5% or less. That takes 59 right with none wrong, 93 with
--      one wrong, 124 with two (private.auto_approval_proven).

-- ---------------------------------------------------------------------------
-- 1. The Owner's switch, and the record.
-- ---------------------------------------------------------------------------

create table public.auto_approval_settings (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  mode text not null default 'off' check (mode in ('off', 'watch', 'live')),
  changed_by uuid references auth.users (id),
  changed_at timestamptz not null default now()
);
create trigger audit after insert or update or delete on public.auto_approval_settings for each row execute function private.audit();
alter table public.auto_approval_settings enable row level security;
create policy auto_approval_settings_read on public.auto_approval_settings for select to authenticated using ((select private.is_staff()));

create table public.auto_approvals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  -- The suggestion it was decided on; a newer suggestion is a new row.
  draft_id uuid not null unique references public.ai_drafts (id) on delete cascade,
  -- The rule that decided. A changed rule starts a new record.
  rule_version smallint not null,
  verdict text not null check (verdict in ('pass', 'staff')),
  -- Why it went to staff (keys; words in src/lib/documents/auto-approve.ts). Empty on a pass.
  reasons text[] not null default '{}',
  -- What was, or would have been, booked: {fields, account_id, cash_account_id, tax_code_ids, history, low, high}.
  plan jsonb not null default '{}'::jsonb check (jsonb_typeof(plan) = 'object'),
  created_at timestamptz not null default now(),
  booked_at timestamptz,
  -- One in five booked documents is put aside for a person to check.
  sampled boolean not null default false,
  checked_by uuid references auth.users (id),
  checked_at timestamptz,
  taken_back_by uuid references auth.users (id),
  taken_back_at timestamptz,
  taken_back_reason text,
  check ((verdict = 'pass') = (cardinality(reasons) = 0)),
  check (booked_at is null or verdict = 'pass'),
  check (checked_at is null or booked_at is not null),
  check (taken_back_at is null or booked_at is not null)
);
comment on table public.auto_approvals is
  'What the automatic approval rule decided on each Document Clerk suggestion, and what it booked (migration 20270211000001). Written only by its functions.';
create index auto_approvals_document on public.auto_approvals (document_id);
create index auto_approvals_client on public.auto_approvals (client_id, created_at desc);
create trigger audit after insert or update or delete on public.auto_approvals for each row execute function private.audit();
alter table public.auto_approvals enable row level security;
create policy auto_approvals_staff_read on public.auto_approvals for select to authenticated
  using ((select private.is_staff()) and private.can_access_client(client_id));

-- A suggestion the rule accepted has no person behind it.
alter table public.ai_drafts add column decided_auto boolean not null default false;
comment on column public.ai_drafts.decided_auto is 'Accepted by the automatic approval rule (auto_approvals), not by a person.';
do $$
declare c text;
begin
  select conname into strict c from pg_constraint
    where conrelid = 'public.ai_drafts'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%decided_by IS NOT NULL%';
  execute format('alter table public.ai_drafts drop constraint %I', c);
end $$;
alter table public.ai_drafts add constraint ai_drafts_decided_check check (
  case when decided_auto then status = 'accepted' and decided_by is null
       else (status in ('accepted', 'rejected')) = (decided_by is not null) end);

-- ---------------------------------------------------------------------------
-- 2. The checks the database makes on a waiting document.
-- ---------------------------------------------------------------------------

/** Two names share a word of four letters or more ("ACME Hardware Inc" / "Acme Hdwe"). */
create or replace function private.names_agree(a text, b text) returns boolean
language sql immutable set search_path = '' as $$
  select exists (
    select 1 from regexp_split_to_table(lower(coalesce(a, '')), '[^a-z0-9]+') x
    join regexp_split_to_table(lower(coalesce(b, '')), '[^a-z0-9]+') y on x = y
    where length(x) >= 4)
$$;

/**
 * One waiting document against its supplier's or customer's history with the same client.
 * Reads only. Returns what the reading needs (for the checks in auto-approve.ts), what
 * would be booked, and the reasons a person must look at it. History is only what PEOPLE
 * approved (approved_by not null): the rule never learns from itself.
 */
create or replace function private.auto_approval_check(p_document uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c_history constant int := 3;       -- approvals by people needed for a supplier or customer
  c_low constant numeric := 0.5;     -- the usual range: half the smallest to
  c_high constant numeric := 1.5;    -- one and a half times the largest of those
  d public.documents;
  x public.extractions;
  dr public.ai_drafts;
  b public.client_books;
  c public.clients;
  f jsonb;
  why text[] := '{}';
  v_kind text;
  v_party uuid;
  v_date date;
  v_total numeric;
  placed record;
  h record;
  last jsonb;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null then return null; end if;
  select * into x from public.extractions where document_id = d.id;
  select * into b from public.client_books where client_id = d.client_id;
  select * into c from public.clients where id = d.client_id;
  f := coalesce(x.fields, '{}'::jsonb);
  v_kind := case d.doc_type when 'sales_invoice' then 'sale' when 'purchase_receipt' then 'purchase' end;

  -- The document.
  if d.status not in ('received', 'under_review') then why := why || 'not_waiting'::text; end if;
  if v_kind is null then why := why || 'kind'::text; end if;
  if d.unapproved_at is not null then why := why || 'taken_back'::text; end if;
  if d.late or d.prior_year or d.deferred_from is not null or d.exception_status = 'open' then why := why || 'late'::text; end if;
  if b.client_id is null then why := why || 'no_books'::text; end if;

  -- The Document Clerk's open suggestion: an account, and nothing it wants changed.
  select a.* into dr from public.ai_drafts a join public.ai_employees e on e.user_id = a.ai_user_id
    where a.subject_table = 'documents' and a.subject_id = d.id and a.kind = 'document_review' and a.status = 'open'
      and e.key = 'document_clerk' and e.enabled and e.brand_id = c.brand_id
    order by a.created_at desc limit 1;
  if dr.id is null then
    why := why || 'no_suggestion'::text;
  else
    if dr.payload ? 'duplicate_of' or dr.payload ? 'return_note' then why := why || 'clerk_flag'::text; end if;
    if coalesce(dr.payload ->> 'doc_type', d.doc_type) <> d.doc_type
       or coalesce(dr.payload ->> 'period', d.period::text) <> d.period::text then why := why || 'type_or_month'::text; end if;
    if not (dr.payload ? 'account_id') then why := why || 'no_account'::text; end if;
  end if;

  -- The date: an open month, inside the books, not late once placed.
  begin
    v_date := nullif(f ->> 'date', '')::date;
  exception when others then
    v_date := null;
  end;
  if v_date is not null and b.client_id is not null and v_kind is not null then
    if v_date < b.books_start then why := why || 'before_books'::text; end if;
    if private.books_locked_by(d.client_id, v_date, private.lock_kind(d.doc_type, f)) is not null then why := why || 'month_locked'::text; end if;
    placed := private.document_period(v_date, (d.created_at at time zone 'Asia/Manila')::date, c.submission_cutoff_day, c.fiscal_year_end_month);
    -- Books being caught up have no late documents (catch_up_place_document).
    if (placed.late or placed.prior_year) and not private.catch_up_covers(d.client_id, date_trunc('month', v_date)::date) and not ('late' = any (why)) then why := why || 'late'::text; end if;
  end if;

  -- Amounts that need a person: tax withheld, discounts, other deductions.
  if private.register_amount(f ->> 'withholding') > 0 or private.register_amount(f ->> 'vat_withheld') > 0
     or private.register_amount(f ->> 'discount') > 0 or private.register_amount(f ->> 'other_deduction') > 0 then
    why := why || 'special_amount'::text;
  end if;

  -- The supplier or customer, by TIN, and its last 12 documents a person approved.
  v_party := private.document_party(coalesce(f ->> 'party_tin', ''));
  v_total := private.register_amount(f ->> 'total');
  with past as (
    select p.id, p.ledger_account_id, r.total, r.terms, r.withholding, r.vat_withheld, r.discount, r.other_deduction, r.slp_category,
           px.approved_fields, px.approved_at,
           (select s.cash_account_id from public.book_settlements s where s.document_id = p.id and s.voided_at is null limit 1) as cash,
           (select array_agg(distinct l.account_id) from public.book_invoice_lines l where l.invoice_id = i.id) as accounts,
           (select array_agg(distinct l.tax_code_id order by l.tax_code_id) from public.book_invoice_lines l where l.invoice_id = i.id) as codes
    from public.documents p
    join public.extractions px on px.document_id = p.id and px.approved_by is not null
    join public.register_lines r on r.document_id = p.id
    join public.book_invoices i on i.document_id = p.id and i.voided_at is null
    where p.client_id = d.client_id and p.id <> d.id and p.doc_type = d.doc_type and p.status = 'posted'
      and r.party_id = v_party
    order by px.approved_at desc, p.id
    limit 12
  )
  select count(*)::int as n,
         min(total) as lo, max(total) as hi,
         count(distinct ledger_account_id)::int as n_accounts, (array_agg(ledger_account_id order by approved_at desc))[1] as account_id,
         bool_and(accounts = array[ledger_account_id]) as one_line,
         count(distinct codes)::int as n_codes, (array_agg(to_jsonb(codes) order by approved_at desc))[1] as codes,
         count(distinct terms)::int as n_terms, (array_agg(terms order by approved_at desc))[1] as terms,
         count(distinct cash)::int as n_cash, (array_agg(cash order by approved_at desc))[1] as cash,
         count(distinct coalesce(slp_category, ''))::int as n_slp, (array_agg(slp_category order by approved_at desc))[1] as slp,
         bool_or(withholding <> 0 or vat_withheld <> 0 or discount <> 0 or other_deduction <> 0) as special,
         (array_agg(approved_fields order by approved_at desc))[1] as last_fields
    into h from past;
  last := coalesce(h.last_fields, '{}'::jsonb);

  if v_party is null then
    why := why || 'new_party'::text;
  elsif h.n < c_history then
    why := why || 'short_history'::text;
  else
    if h.n_accounts <> 1 or not coalesce(h.one_line, false) or h.n_codes <> 1 or h.n_terms <> 1 or h.n_slp <> 1
       or (h.terms = 'cash' and (h.n_cash <> 1 or h.cash is null)) then
      why := why || 'history_varies'::text;
    end if;
    if dr.payload ? 'account_id' and dr.payload ->> 'account_id' is distinct from h.account_id::text then why := why || 'account_differs'::text; end if;
    if h.special then why := why || 'special_history'::text; end if;
    if v_total is null or v_total < h.lo * c_low or v_total > h.hi * c_high then why := why || 'unusual_amount'::text; end if;
    if not private.names_agree(f ->> 'party_name', coalesce(last ->> 'party_name', '') || ' ' || coalesce(last ->> 'party_last_name', '')) then
      why := why || 'name_differs'::text;
    end if;
    if not exists (select 1 from public.ledger_accounts where id = h.account_id and client_id = d.client_id and active) then why := why || 'history_varies'::text; end if;
  end if;
  -- A supplier the client withholds tax on, even if not on these documents.
  if v_party is not null and v_kind is not null and not coalesce(h.special, false) and exists (
    select 1 from public.client_party_tax_codes t
    where t.client_id = d.client_id and t.party_id = v_party and t.kind = v_kind and (t.withholding_code_id is not null or t.vat_withholding_code_id is not null)
  ) then
    why := why || 'special_history'::text;
  end if;

  -- A possible duplicate: the same TIN and number, or TIN, date and total, waiting or approved,
  -- or an invoice already typed into the Books.
  if exists (
    select 1 from public.documents o join public.extractions ox on ox.document_id = o.id,
      lateral (select coalesce(ox.approved_fields, ox.fields) as g) z
    where o.client_id = d.client_id and o.id <> d.id and o.status not in ('split', 'withdrawn', 'returned')
      and nullif(z.g ->> 'party_tin', '') = nullif(f ->> 'party_tin', '')
      and ((nullif(btrim(z.g ->> 'number'), '') = nullif(btrim(f ->> 'number'), ''))
           or (z.g ->> 'date' = f ->> 'date' and private.register_amount(z.g ->> 'total') = v_total))
  ) or (v_party is not null and exists (
    select 1 from public.book_invoices i
    where i.client_id = d.client_id and i.voided_at is null and i.party_id = v_party and i.document_id is distinct from d.id
      and nullif(btrim(i.reference), '') = nullif(btrim(f ->> 'number'), '')
  )) then
    why := why || 'duplicate'::text;
  end if;

  return jsonb_build_object(
    'document_id', d.id, 'client_id', d.client_id, 'brand_id', c.brand_id, 'draft_id', dr.id,
    'doc_type', d.doc_type, 'document_month', d.document_month, 'prior_year', d.prior_year,
    'reading', jsonb_build_object('status', x.status, 'fields', f, 'confidence', coalesce(x.confidence, '{}'::jsonb)),
    'vat_registered', coalesce(private.vat_registered_on(d.client_id, coalesce(v_date, d.document_month)), true),
    'account_id', h.account_id, 'terms', h.terms, 'cash_account_id', case when h.terms = 'cash' then h.cash end,
    'slp_category', h.slp, 'tax_code_ids', h.codes, 'history', coalesce(h.n, 0), 'low', h.lo * c_low, 'high', h.hi * c_high,
    -- The supplier's or customer's name and address as a person last approved them.
    'party', jsonb_build_object('party_name', last -> 'party_name', 'party_address', last -> 'party_address', 'party_kind', last -> 'party_kind',
      'party_last_name', last -> 'party_last_name', 'party_first_name', last -> 'party_first_name', 'party_middle_name', last -> 'party_middle_name'),
    'reasons', to_jsonb(why));
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The record: was the rule right?
-- ---------------------------------------------------------------------------

/** The current rule. Raise it, with src/lib/documents/auto-approve.ts, whenever a check is loosened: the record starts again. */
create or replace function private.auto_approval_rule_version() returns smallint
language sql immutable set search_path = '' as $$ select 1::smallint $$;

/**
 * Whether p_wrong errors in p_checked answers prove the rule right more than 95% of the
 * time: the chance of so few errors, were it wrong 5% of the time, is 5% or less.
 */
create or replace function private.auto_approval_proven(p_checked int, p_wrong int) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  term double precision;
  total double precision;
begin
  if coalesce(p_checked, 0) <= 0 or p_wrong >= p_checked then return false; end if;
  term := power(0.95::double precision, p_checked);
  total := term;
  for i in 1 .. p_wrong loop
    term := term * (p_checked - i + 1) / i * (0.05::double precision / 0.95);
    total := total + term;
  end loop;
  return total <= 0.05;
end;
$$;

/** What a person's approval changed from what the rule would have booked (or did). Empty: the same. */
create or replace function private.auto_approval_differences(p_plan jsonb, p_document uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  d public.documents;
  a jsonb;
  p jsonb := p_plan -> 'fields';
  k text;
  out text[] := '{}';
  v_vat boolean;
  v_codes jsonb;
  v_accounts uuid[];
  v_cash uuid;
begin
  select * into d from public.documents where id = p_document;
  select approved_fields into a from public.extractions where document_id = p_document;
  if a is null then return array['not_approved']; end if;
  select vat_registered into v_vat from public.register_lines where document_id = p_document;
  foreach k in array array['date', 'number'] loop
    if coalesce(btrim(a ->> k), '') <> coalesce(btrim(p ->> k), '') then out := out || k; end if;
  end loop;
  -- "123-456-789" is the head office of "123-456-789-00000".
  if rpad(regexp_replace(coalesce(a ->> 'party_tin', ''), '\D', '', 'g'), 14, '0') <> rpad(regexp_replace(coalesce(p ->> 'party_tin', ''), '\D', '', 'g'), 14, '0') then
    out := out || 'party_tin'::text;
  end if;
  -- No terms means cash, as the register reads it.
  if (a ->> 'payment_terms' = 'charge') is distinct from (p ->> 'payment_terms' = 'charge') and coalesce(a ->> 'payment_terms', 'cash') <> coalesce(p ->> 'payment_terms', 'cash') then
    out := out || 'payment_terms'::text;
  end if;
  foreach k in array array['total', 'vatable', 'vat', 'vat_exempt', 'zero_rated', 'withholding', 'vat_withheld', 'discount', 'other_deduction'] loop
    -- A non-VAT client's books and returns use only the total.
    continue when not coalesce(v_vat, true) and k in ('vatable', 'vat', 'vat_exempt', 'zero_rated');
    if coalesce(private.register_amount(a ->> k), 0) <> coalesce(private.register_amount(p ->> k), 0) then out := out || k; end if;
  end loop;
  select array_agg(distinct l.account_id), to_jsonb(array_agg(distinct l.tax_code_id order by l.tax_code_id))
    into v_accounts, v_codes
    from public.book_invoices i join public.book_invoice_lines l on l.invoice_id = i.id
    where i.document_id = p_document and i.voided_at is null;
  if d.ledger_account_id::text is distinct from p_plan ->> 'account_id'
     or (v_accounts is not null and v_accounts <> array[(p_plan ->> 'account_id')::uuid]) then out := out || 'account'::text; end if;
  if v_codes is not null and v_codes is distinct from p_plan -> 'tax_code_ids' then out := out || 'tax_code'::text; end if;
  select cash_account_id into v_cash from public.book_settlements where document_id = p_document and voided_at is null limit 1;
  if v_cash::text is distinct from nullif(p_plan ->> 'cash_account_id', '') then out := out || 'cash_account'::text; end if;
  return out;
end;
$$;

/**
 * Each pass of the current rule and how it turned out:
 *   right    a person approved the same thing, or checked what was booked;
 *   wrong    a person approved something else, returned it, corrected it or took it back;
 *   waiting  no person has decided or checked it yet (booked ones not checked count here,
 *            so the record never counts the rule's own work as proof);
 *   dropped  the client withdrew it, or it was split: says nothing about the rule.
 * One answer per document, however often the AI employee suggested on it: otherwise it
 * could fill the record by repeating itself. Any wrong answer on it counts as wrong.
 */
create or replace function private.auto_approval_results(p_brand uuid)
returns table (id uuid, client_id uuid, document_id uuid, created_at timestamptz, booked_at timestamptz, sampled boolean, outcome text, differences text[])
language sql stable security definer set search_path = '' as $$
  select distinct on (r.document_id) r.* from (
    select a.id, a.client_id, a.document_id, a.created_at, a.booked_at, a.sampled,
    case
      when a.taken_back_at is not null then 'wrong'
      -- Booked, then taken back or moved on the usual screens.
      when a.booked_at is not null and d.unapproved_at >= a.booked_at then 'wrong'
      when a.booked_at is not null and x.approved_by is null then case when a.checked_at is not null then 'right' else 'waiting' end
      when d.status in ('withdrawn', 'split') then 'dropped'
      when d.status = 'returned' then 'wrong'
      when d.status = 'posted' and x.approved_by is not null then case when cardinality(z.diff) = 0 then 'right' else 'wrong' end
      else 'waiting' end as outcome,
    z.diff as differences
  from public.auto_approvals a
  join public.clients c on c.id = a.client_id and c.brand_id = p_brand
  join public.documents d on d.id = a.document_id
  left join public.extractions x on x.document_id = d.id
  left join lateral (select case when d.status = 'posted' and x.approved_by is not null then private.auto_approval_differences(a.plan, d.id) else '{}'::text[] end as diff) z on true
  where a.verdict = 'pass' and a.rule_version = private.auto_approval_rule_version()
  ) r
  order by r.document_id, (r.outcome = 'wrong') desc, r.booked_at desc nulls last, r.created_at desc
$$;

/** The record on the last 300 answers a person decided: {checked, right, wrong, proven, needed}. needed: more right answers in a row to prove it. */
create or replace function private.auto_approval_record(p_brand uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n int;
  w int;
  m int := 0;
begin
  select count(*), count(*) filter (where outcome = 'wrong') into n, w
    from (select outcome from private.auto_approval_results(p_brand) where outcome in ('right', 'wrong') order by created_at desc limit 300) r;
  while not private.auto_approval_proven(n + m, w) and m < 10000 loop m := m + 1; end loop;
  return jsonb_build_object('checked', n, 'right', n - w, 'wrong', w, 'proven', m = 0, 'needed', m);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Deciding one document, and booking it.
-- ---------------------------------------------------------------------------

/** For the app's service: the database's checks on one waiting document. */
create or replace function public.auto_approval_facts(p_document uuid) returns jsonb
language sql stable security definer set search_path = '' as $$ select private.auto_approval_check(p_document) $$;

/** For the app's service: documents with an open suggestion the rule has not looked at, oldest first. */
create or replace function public.auto_approval_queue(p_limit int default 20) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select d.id
  from public.ai_drafts a
  join public.ai_employees e on e.user_id = a.ai_user_id and e.key = 'document_clerk' and e.enabled
  join public.documents d on d.id = a.subject_id and d.status in ('received', 'under_review')
  join public.auto_approval_settings s on s.brand_id = e.brand_id and s.mode <> 'off'
  where a.subject_table = 'documents' and a.kind = 'document_review' and a.status = 'open'
    and not exists (select 1 from public.auto_approvals x where x.draft_id = a.id)
  order by a.created_at
  limit least(greatest(coalesce(p_limit, 20), 1), 500)
$$;

/** Books a document that passed. Its figures become the approved ones and it goes to the Books, as approve_and_post_document does, with no person named. */
create or replace function private.auto_approval_book(p_document uuid, p_plan jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  c public.clients;
  f jsonb := p_plan -> 'fields';
  v_date date := (p_plan -> 'fields' ->> 'date')::date;
  placed record;
  posting jsonb;
  codes jsonb;
begin
  select * into d from public.documents where id = p_document;
  select * into c from public.clients where id = d.client_id;
  -- The figures, approved by the rule: approved_by stays null.
  update public.extractions set approved_fields = f, approved_by = null, approved_at = now() where document_id = d.id;
  -- The month, by the document's date (approve_document does the same).
  placed := private.document_period(v_date, (d.created_at at time zone 'Asia/Manila')::date, c.submission_cutoff_day, c.fiscal_year_end_month);
  update public.documents
    set document_month = date_trunc('month', v_date)::date, period = placed.period, late = placed.late, prior_year = placed.prior_year
    where id = d.id;
  update public.documents set status = 'posted', ledger_account_id = (p_plan ->> 'account_id')::uuid where id = d.id;
  delete from public.journal_entries where document_id = d.id and status = 'suggested';
  -- The Books check the month lock again (journal_period_lock).
  posting := private.document_to_books(d.id, (p_plan ->> 'account_id')::uuid, nullif(p_plan ->> 'cash_account_id', '')::uuid, null, null, false);
  -- The tax codes must be the ones people used for this party, or nothing is booked.
  select to_jsonb(array_agg(distinct l.tax_code_id order by l.tax_code_id)) into codes
    from public.book_invoice_lines l where l.invoice_id = (posting ->> 'invoice_id')::uuid;
  if codes is distinct from p_plan -> 'tax_code_ids' then
    raise exception 'The tax code differs from this party''s earlier documents' using errcode = 'TL002';
  end if;
end;
$$;

/**
 * For the app's service: decides one waiting document and records it. p_fields and
 * p_reasons are the app's reading checks (auto-approve.ts); the database makes its own
 * checks again here, on the same moment's data, and refuses figures that are not the
 * reading's. Books it only in live mode with a proven record; when booking fails the
 * document stays as it was, for staff.
 */
create or replace function public.auto_approval_decide(p_document uuid, p_fields jsonb, p_reasons text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  chk jsonb;
  why text[];
  k text;
  v_mode text;
  v_plan jsonb := '{}'::jsonb;
  v_book boolean := false;
  r public.auto_approvals;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null then return jsonb_build_object('skipped', 'not found'); end if;
  chk := private.auto_approval_check(p_document);
  select mode into v_mode from public.auto_approval_settings where brand_id = (chk ->> 'brand_id')::uuid;
  if coalesce(v_mode, 'off') = 'off' then return jsonb_build_object('skipped', 'off'); end if;
  if d.status not in ('received', 'under_review') then return jsonb_build_object('skipped', 'not waiting'); end if;
  if chk ->> 'draft_id' is null then return jsonb_build_object('skipped', 'no suggestion'); end if;
  if exists (select 1 from public.auto_approvals where draft_id = (chk ->> 'draft_id')::uuid) then
    return jsonb_build_object('skipped', 'already decided');
  end if;

  why := array(select distinct s from (
    select jsonb_array_elements_text(chk -> 'reasons') union all select unnest(coalesce(p_reasons, array['unread']))) t(s) order by s);
  -- The rule never changes a figure: these are the reading's own.
  foreach k in array array['date', 'number', 'party_tin', 'total', 'vatable', 'vat', 'vat_exempt', 'zero_rated'] loop
    if coalesce(p_fields ->> k, '') <> coalesce(chk -> 'reading' -> 'fields' ->> k, '') and not ('changed_figure' = any (why)) then
      why := why || 'changed_figure'::text;
    end if;
  end loop;
  if cardinality(why) = 0 then
    v_plan := jsonb_build_object('fields', p_fields, 'account_id', chk -> 'account_id', 'cash_account_id', chk -> 'cash_account_id',
      'tax_code_ids', chk -> 'tax_code_ids', 'history', chk -> 'history', 'low', chk -> 'low', 'high', chk -> 'high');
    v_book := v_mode = 'live' and (private.auto_approval_record((chk ->> 'brand_id')::uuid) ->> 'proven')::boolean;
  end if;

  if v_book then
    begin
      perform private.auto_approval_book(d.id, v_plan);
    exception when others then
      -- Everything in this block is undone; the document waits for staff.
      why := array[case when sqlstate = 'TL002' then 'tax_code' else 'could_not_book' end];
      v_plan := jsonb_build_object('error', left(sqlerrm, 300));
      v_book := false;
    end;
  end if;

  insert into public.auto_approvals (client_id, document_id, draft_id, rule_version, verdict, reasons, plan, booked_at, sampled)
  values (d.client_id, d.id, (chk ->> 'draft_id')::uuid, private.auto_approval_rule_version(),
          case when cardinality(why) = 0 then 'pass' else 'staff' end, why, v_plan,
          case when v_book then now() end, v_book and random() < 0.2)
  returning * into r;
  if v_book then
    update public.ai_drafts set status = 'accepted', decided_auto = true, decided_at = now(), decision_note = 'Approved and booked automatically.' where id = r.draft_id;
  end if;
  return jsonb_build_object('id', r.id, 'verdict', r.verdict, 'reasons', to_jsonb(r.reasons), 'booked', v_book);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What people do: the switch, the check, the undo.
-- ---------------------------------------------------------------------------

/** The Owner chooses off, watch or live for the firm. */
create or replace function public.set_auto_approval_mode(p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_brand uuid;
begin
  perform private.require_owner();
  if p_mode is null or p_mode not in ('off', 'watch', 'live') then raise exception 'Choose off, watch or live' using errcode = '22023'; end if;
  select brand_id into v_brand from public.staff_profiles where user_id = auth.uid();
  insert into public.auto_approval_settings (brand_id, mode, changed_by) values (v_brand, p_mode, auth.uid())
  on conflict (brand_id) do update set mode = excluded.mode, changed_by = excluded.changed_by, changed_at = now();
end;
$$;

/** For staff: the mode, the record, and the counts by outcome. */
create or replace function public.auto_approval_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_brand uuid;
begin
  if not private.is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  select brand_id into v_brand from public.staff_profiles where user_id = auth.uid();
  return jsonb_build_object(
    'mode', coalesce((select mode from public.auto_approval_settings where brand_id = v_brand), 'off'),
    'record', private.auto_approval_record(v_brand),
    'booked', (select count(*) from private.auto_approval_results(v_brand) where booked_at is not null),
    'to_check', (select count(*) from private.auto_approval_results(v_brand) where sampled and outcome = 'waiting'),
    'to_staff', (select count(*) from public.auto_approvals a join public.clients c on c.id = a.client_id
                 where c.brand_id = v_brand and a.verdict = 'staff' and a.rule_version = private.auto_approval_rule_version()));
end;
$$;

/** For staff: how each pass on their clients turned out, newest first. */
create or replace function public.auto_approval_list(p_limit int default 50)
returns table (id uuid, client_id uuid, document_id uuid, created_at timestamptz, booked_at timestamptz, sampled boolean, outcome text, differences text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  return query
    select r.* from private.auto_approval_results((select sp.brand_id from public.staff_profiles sp where sp.user_id = auth.uid())) r
    where private.can_access_client(r.client_id)
    order by (r.sampled and r.outcome = 'waiting') desc, r.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

/**
 * The Inbox's "AI rating" column: the same checks on every waiting document of a client,
 * whatever the switch says. It only looks: nothing is decided, recorded or booked
 * (stable: it cannot write). For staff on the client.
 */
create or replace function public.auto_approval_ratings(p_client uuid) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() or not private.can_access_client(p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  return query
    select private.auto_approval_check(d.id) from public.documents d
    where d.client_id = p_client and d.status in ('received', 'under_review')
    order by d.created_at limit 1000;
end;
$$;

/** Staff on the client checked an automatically booked document against its image: it is right. */
create or replace function public.confirm_auto_approval(p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_approvals;
begin
  select * into a from public.auto_approvals where document_id = p_document and booked_at is not null and taken_back_at is null
    order by booked_at desc limit 1 for update;
  if a.id is null or not private.is_staff() or not private.can_access_client(a.client_id) then raise exception 'Document not found' using errcode = 'P0002'; end if;
  if not (private.is_owner() or private.is_assigned(a.client_id)) then
    raise exception 'Only the Owner or staff assigned to this client can check it' using errcode = '42501';
  end if;
  update public.auto_approvals set checked_by = auth.uid(), checked_at = now() where id = a.id and checked_at is null;
end;
$$;

/**
 * Undo: any staff assigned to the client, or the Owner, takes an automatically booked
 * document back to the Inbox, with a reason. Its entries are voided and it waits for a
 * person, for good (the rule never decides it again). Refused once its month's return is
 * filed, as for any approved document.
 */
create or replace function public.take_back_auto_approval(p_document uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_approvals;
begin
  select * into a from public.auto_approvals where document_id = p_document and booked_at is not null and taken_back_at is null
    order by booked_at desc limit 1 for update;
  if a.id is null or not private.is_staff() or not private.can_access_client(a.client_id) then raise exception 'Document not found' using errcode = 'P0002'; end if;
  if not (private.is_owner() or private.is_assigned(a.client_id)) then
    raise exception 'Only the Owner or staff assigned to this client can take it back' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Say what is wrong with it' using errcode = '22023'; end if;
  perform private.unapprove_document(p_document, btrim(p_reason));
  update public.auto_approvals set taken_back_by = auth.uid(), taken_back_at = now(), taken_back_reason = btrim(p_reason) where id = a.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what. The deciding functions are the service's only.
-- ---------------------------------------------------------------------------
revoke execute on function private.names_agree(text, text) from public, anon, authenticated;
revoke execute on function private.auto_approval_check(uuid) from public, anon, authenticated;
revoke execute on function private.auto_approval_differences(jsonb, uuid) from public, anon, authenticated;
revoke execute on function private.auto_approval_results(uuid) from public, anon, authenticated;
revoke execute on function private.auto_approval_rule_version() from public, anon, authenticated;
revoke execute on function private.auto_approval_proven(int, int) from public, anon, authenticated;
revoke execute on function private.auto_approval_record(uuid) from public, anon, authenticated;
revoke execute on function private.auto_approval_book(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.auto_approval_facts(uuid) from public, anon, authenticated;
revoke execute on function public.auto_approval_queue(int) from public, anon, authenticated;
revoke execute on function public.auto_approval_decide(uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.auto_approval_facts(uuid) to service_role;
grant execute on function public.auto_approval_queue(int) to service_role;
grant execute on function public.auto_approval_decide(uuid, jsonb, text[]) to service_role;
revoke execute on function public.set_auto_approval_mode(text) from public, anon;
revoke execute on function public.auto_approval_summary() from public, anon;
revoke execute on function public.auto_approval_list(int) from public, anon;
revoke execute on function public.auto_approval_ratings(uuid) from public, anon;
revoke execute on function public.confirm_auto_approval(uuid) from public, anon;
revoke execute on function public.take_back_auto_approval(uuid, text) from public, anon;
grant execute on function public.set_auto_approval_mode(text) to authenticated;
grant execute on function public.auto_approval_summary() to authenticated;
grant execute on function public.auto_approval_list(int) to authenticated;
grant execute on function public.auto_approval_ratings(uuid) to authenticated;
grant execute on function public.confirm_auto_approval(uuid) to authenticated;
grant execute on function public.take_back_auto_approval(uuid, text) to authenticated;
