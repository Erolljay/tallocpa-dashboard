-- The Document Clerk codes every document (Owner, 27 December 2026): an account title and a
-- VAT category on each line, the withholding code where tax is withheld, and it learns from
-- what staff approve. docs/AUTO-APPROVAL.md.
--
--   * It suggests from the existing tax codes (tax_codes); no code is added.
--   * What it learns from is what PEOPLE approved for the same client and supplier. Entries
--     the automatic approval rule booked never teach it, nor do its own suggestions.
--   * How it knows each code is worked out by the app, not claimed by the AI employee:
--     'rule' (a mapping rule, or the only code possible), 'history' (staff's own), or 'guess'.
--   * A guess, a split invoice, a missing VAT category, or a purchase that may need tax
--     withheld always goes to staff (private.auto_approval_check).
--   * A purchase with no VAT on it, by a VAT-registered client, is VAT Exempt Purchases
--     (VEP), as the Books already suggest (private.document_tax_suggestion). A client that is
--     not VAT-registered keeps NVP on all its purchases: it files no VAT return or list.

-- ---------------------------------------------------------------------------
-- 1. Top withholding agent: set by staff; null until someone does.
-- ---------------------------------------------------------------------------
alter table public.clients add column top_withholding_agent boolean;
comment on column public.clients.top_withholding_agent is
  'Whether the BIR lists the client as a top withholding agent (1% on goods, 2% on services; RR 11-2018). Null: not set yet, so a purchase that may need it goes to staff.';

/** The Owner or staff assigned to the client set it, or clear it (null). */
create or replace function public.set_top_withholding_agent(p_client uuid, p_value boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_staff() or not private.can_access_client(p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client can set this' using errcode = '42501';
  end if;
  update public.clients set top_withholding_agent = p_value where id = p_client;
end;
$$;

/** Payments with their own withholding rate whoever pays them, by the account they are booked to: rent, professional, contractor. Null: none. */
create or replace function private.withholding_kind(p_template_key text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_template_key = 'rent' then 'rent'
    when p_template_key in ('professional_fees', 'management_fees', 'commissions') then 'professional'
    when p_template_key in ('outside_services', 'security_services', 'janitorial') then 'contractor' end
$$;

/** Purchases from this supplier in the Books, this year and the year before (six or more: a regular supplier, RR 11-2018). */
create or replace function private.party_purchases(p_client uuid, p_party uuid, p_on date) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.book_invoices i
  where p_party is not null and i.client_id = p_client and i.party_id = p_party and i.kind = 'purchase' and i.voided_at is null
    and i.issue_date >= (date_trunc('year', p_on) - interval '1 year')::date and i.issue_date <= p_on
$$;

-- ---------------------------------------------------------------------------
-- 2. What the clerk suggested, what staff chose, and why it changed.
-- ---------------------------------------------------------------------------

/** Staff's reason for changing a suggestion: the one part that is not already on record. */
create table public.clerk_correction_notes (
  document_id uuid primary key references public.documents (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  why text not null check (length(btrim(why)) between 1 and 500),
  noted_by uuid not null references auth.users (id),
  noted_at timestamptz not null default now()
);
create index clerk_correction_notes_client on public.clerk_correction_notes (client_id);
create trigger audit after insert or update or delete on public.clerk_correction_notes for each row execute function private.audit();
alter table public.clerk_correction_notes enable row level security;
create policy clerk_correction_notes_read on public.clerk_correction_notes for select to authenticated using ((select private.is_staff()) and private.can_access_client(client_id));

/**
 * The log: each document a PERSON approved that the clerk had suggested codes for, newest
 * first. Read from the suggestion and the Books, so it is always what was really booked.
 */
create or replace function private.clerk_lessons(p_client uuid, p_party uuid default null, p_document uuid default null)
returns table (document_id uuid, client_id uuid, party_id uuid, approved_at timestamptz, approved_by uuid,
               suggested jsonb, chosen jsonb, changed text[], why text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.client_id, r.party_id, x.approved_at, x.approved_by, s.lines, b.lines,
    array_remove(array[
      case when s.accounts is distinct from b.accounts then 'account' end,
      case when s.codes is distinct from b.codes then 'tax_code' end], null),
    n.why
  from public.documents d
  join public.extractions x on x.document_id = d.id and x.approved_by is not null
  join public.register_lines r on r.document_id = d.id
  join public.book_invoices i on i.document_id = d.id and i.voided_at is null
  join lateral (
    select a.payload -> 'lines' as lines,
      (select array_agg(distinct l ->> 'account_code' order by l ->> 'account_code') from jsonb_array_elements(a.payload -> 'lines') l) as accounts,
      (select array_agg(distinct l ->> 'tax_code' order by l ->> 'tax_code') from jsonb_array_elements(a.payload -> 'lines') l) as codes
    from public.ai_drafts a join public.ai_employees e on e.user_id = a.ai_user_id and e.key = 'document_clerk'
    where a.subject_table = 'documents' and a.subject_id = d.id and a.kind = 'document_review' and a.status <> 'withdrawn'
      and a.created_at <= x.approved_at and jsonb_typeof(a.payload -> 'lines') = 'array'
    order by a.created_at desc limit 1
  ) s on true
  join lateral (
    select jsonb_agg(jsonb_build_object('account_code', c.code, 'account', c.name, 'tax_code', t.code, 'amount', l.amount) order by l.line_no) as lines,
      array_agg(distinct c.code order by c.code) as accounts, array_agg(distinct t.code order by t.code) as codes
    from public.book_invoice_lines l join public.ledger_accounts c on c.id = l.account_id left join public.tax_codes t on t.id = l.tax_code_id
    where l.invoice_id = i.id
  ) b on true
  left join public.clerk_correction_notes n on n.document_id = d.id
  where d.status = 'posted' and (p_client is null or d.client_id = p_client)
    and (p_party is null or r.party_id = p_party) and (p_document is null or d.id = p_document)
  order by x.approved_at desc
$$;

/** For staff: what they changed on their clients' documents, newest first. */
create or replace function public.clerk_corrections(p_document uuid default null, p_limit int default 50)
returns table (document_id uuid, client_id uuid, approved_at timestamptz, suggested jsonb, chosen jsonb, changed text[], why text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  return query
    select l.document_id, l.client_id, l.approved_at, l.suggested, l.chosen, l.changed, l.why
    from private.clerk_lessons(null, null, p_document) l
    where private.can_access_client(l.client_id) and cardinality(l.changed) > 0
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

/** Staff on the client say why they changed the clerk's codes; it reads this the next time. */
create or replace function public.explain_clerk_correction(p_document uuid, p_why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_client uuid;
begin
  select d.client_id into v_client from public.documents d where d.id = p_document and d.status = 'posted';
  if v_client is null or not private.is_staff() or not private.can_access_client(v_client) then raise exception 'Document not found' using errcode = 'P0002'; end if;
  if not (private.is_owner() or private.is_assigned(v_client)) then
    raise exception 'Only the Owner or staff assigned to this client can say why' using errcode = '42501';
  end if;
  if coalesce(btrim(p_why), '') = '' then raise exception 'Say why it changed' using errcode = '22023'; end if;
  insert into public.clerk_correction_notes (document_id, client_id, why, noted_by) values (p_document, v_client, left(btrim(p_why), 500), auth.uid())
  on conflict (document_id) do update set why = excluded.why, noted_by = excluded.noted_by, noted_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. What the clerk reads to code one document. At Full books access, its clients only.
-- ---------------------------------------------------------------------------
create or replace function public.document_coding(p_document uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d public.documents;
  c public.clients;
  f jsonb;
  v_party uuid;
  v_date date;
  v_kind text;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or not (d.client_id = any (private.ai_full_books_client_ids()) or (private.is_staff() and private.can_access_client(d.client_id))) then return null; end if;
  if d.doc_type not in ('sales_invoice', 'purchase_receipt') or not exists (select 1 from public.client_books where client_id = d.client_id) then return null; end if;
  select * into c from public.clients where id = d.client_id;
  select coalesce(approved_fields, fields, '{}'::jsonb) into f from public.extractions where document_id = d.id;
  v_kind := case d.doc_type when 'sales_invoice' then 'sales' else 'purchases' end;
  v_party := private.document_party(coalesce(f ->> 'party_tin', ''));
  begin
    v_date := nullif(f ->> 'date', '')::date;
  exception when others then
    v_date := null;
  end;
  return jsonb_build_object(
    'client_vat_registered', coalesce(private.vat_registered_on(d.client_id, coalesce(v_date, d.document_month)), true),
    'top_withholding_agent', c.top_withholding_agent,
    'purchases_from_supplier', private.party_purchases(d.client_id, v_party, coalesce(v_date, d.document_month, current_date)),
    'tax_codes', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name, 'kind', t.kind) order by t.sort_order, t.code), '[]'::jsonb)
                  from public.tax_codes t where t.active and t.applies_to in ('both', v_kind) and t.kind <> 'books_only'),
    -- What people approved for this supplier or customer and this client, the last 12: never what was booked automatically.
    'history', (select coalesce(jsonb_agg(jsonb_build_object('account_code', q.account_code, 'tax_code', q.tax_code, 'times', q.n, 'last', q.last) order by q.n desc, q.last desc), '[]'::jsonb) from (
      select la.code as account_code, t.code as tax_code, count(*)::int as n, max(p.issue_date) as last
      from (select i.id, i.issue_date from public.book_invoices i
            join public.extractions x on x.document_id = i.document_id and x.approved_by is not null
            join public.documents o on o.id = i.document_id and o.id <> d.id and o.doc_type = d.doc_type and o.status = 'posted'
            where v_party is not null and i.client_id = d.client_id and i.party_id = v_party and i.voided_at is null
            order by x.approved_at desc limit 12) p
      join public.book_invoice_lines l on l.invoice_id = p.id
      join public.ledger_accounts la on la.id = l.account_id left join public.tax_codes t on t.id = l.tax_code_id
      group by la.code, t.code) q),
    -- What staff changed on its earlier suggestions for this supplier, and why.
    'corrections', (select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
      select l.approved_at::date as approved_on, l.suggested, l.chosen, l.changed, l.why
      from private.clerk_lessons(d.client_id, v_party) l where v_party is not null and cardinality(l.changed) > 0 limit 5) q)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The automatic approval rule: as in 20270211000001, and the VAT category, guesses,
--    split invoices and withholding. Only tightened, so its record goes on.
-- ---------------------------------------------------------------------------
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
  v_line jsonb;       -- the clerk's one line: account, tax code, and how it knows
  v_acc_key text;
  v_regular int;
  v_net numeric;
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
    -- No automatic approval without a VAT category (Owner, 27 December 2026).
    if jsonb_typeof(dr.payload -> 'lines') = 'array' and jsonb_array_length(dr.payload -> 'lines') > 0 then
      v_line := dr.payload -> 'lines' -> 0;
      if jsonb_array_length(dr.payload -> 'lines') > 1 then why := why || 'split'::text; end if;
      if coalesce(dr.payload ->> 'adds_up', 'true') = 'false' then why := why || 'does_not_add_up'::text; end if;
      if exists (select 1 from jsonb_array_elements(dr.payload -> 'lines') l where nullif(l ->> 'tax_code_id', '') is null) then why := why || 'no_tax_code'::text; end if;
      if exists (select 1 from jsonb_array_elements(dr.payload -> 'lines') l where l ->> 'account_basis' = 'guess' or l ->> 'tax_basis' = 'guess') then why := why || 'guess'::text; end if;
    else
      why := why || 'no_tax_code'::text;
    end if;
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
    -- The clerk's VAT category must be the one people used for this party.
    if nullif(v_line ->> 'tax_code_id', '') is not null and h.codes is distinct from jsonb_build_array(v_line -> 'tax_code_id') then why := why || 'tax_code_differs'::text; end if;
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

  -- Tax the client may have to withhold on a purchase: a person decides (RR 2-98 as amended by RR 11-2018).
  if d.doc_type = 'purchase_receipt' then
    select template_key into v_acc_key from public.ledger_accounts where id::text = coalesce(v_line ->> 'account_id', dr.payload ->> 'account_id') and client_id = d.client_id;
    if private.withholding_kind(v_acc_key) is not null then
      why := why || 'withholding_kind'::text;
    elsif c.top_withholding_agent is distinct from false then
      v_net := coalesce(v_total, 0) - coalesce(private.register_amount(f ->> 'vat'), 0);
      v_regular := private.party_purchases(d.client_id, v_party, coalesce(v_date, d.document_month));
      if v_net >= 10000 or v_regular >= 6 then
        why := why || case when c.top_withholding_agent then 'withholding_due' else 'withholding_unset' end;
      end if;
    end if;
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
    -- What the Document Clerk suggests, for the Inbox's column.
    'suggested', dr.payload -> 'lines',
    'reasons', to_jsonb(why));
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Who may call what.
-- ---------------------------------------------------------------------------
revoke execute on function private.withholding_kind(text) from public, anon, authenticated;
revoke execute on function private.party_purchases(uuid, uuid, date) from public, anon, authenticated;
revoke execute on function private.clerk_lessons(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function private.auto_approval_check(uuid) from public, anon, authenticated;
revoke execute on function public.set_top_withholding_agent(uuid, boolean) from public, anon;
grant execute on function public.set_top_withholding_agent(uuid, boolean) to authenticated;
revoke execute on function public.clerk_corrections(uuid, int) from public, anon;
revoke execute on function public.explain_clerk_correction(uuid, text) from public, anon;
revoke execute on function public.document_coding(uuid) from public, anon;
grant execute on function public.clerk_corrections(uuid, int) to authenticated;
grant execute on function public.explain_clerk_correction(uuid, text) to authenticated;
grant execute on function public.document_coding(uuid) to authenticated;
