-- A document split across account titles, and amounts kept in the Books only.
--
-- A single receipt or invoice often belongs to more than one account title: a
-- supplier's bill for supplies and repairs, a security agency's billing whose guards'
-- pay is the client's "Due to Guards" and not its income, a reimbursable expense billed
-- on to a customer. The review form now sends account-title rows with the tax codes
-- (p_codes -> 'allocations', TS DocumentAllocation in src/lib/books/actions.ts):
--
--   {account_id, portion, amount}   amount net of VAT; portion is one of the document's
--                                   portions (vatable, vat_exempt, zero_rated, total) or
--                                   books_only.
--
-- 1. A new tax code kind, books_only: BO "Not for BIR (Books only)", rate 0, on a line
--    of a Sales or a Purchase Invoice. It is on no BIR list or return (SLS, SLP, 2550Q,
--    2551Q, SAWT, QAP, 2307) and is not income or a deduction: it goes only on an asset,
--    liability or equity account, so the income statement never sees it either.
-- 2. book_invoices.books_only: the amount of an invoice's BO lines. Every figure a
--    return or a 2307 takes from an invoice's subtotal or total is taken net of it, and
--    so is the default withholding (CWT, EWT, VAT withheld) on the invoice.
-- 3. document_invoice_payload: each portion's rows become lines on their accounts, with
--    the portion's VAT shared in proportion (the last line takes the rounding so the
--    VAT is exactly the document's); what the rows leave of a portion stays on the
--    document's account; rows for more than the portion are refused. books_only rows
--    are lines coded BO added on top of the document's figures, so the invoice (and its
--    Receipt or Payment) carries them while the register and the returns do not.
--    Without rows nothing changes. With rows, a portion of nothing (a sale with no
--    invoice of its own, only Due to Guards) is no line: the BO rows are the invoice.
-- 4. The document/Books reconciliation compares a document with its invoice net of the
--    BO lines, so a document posted with Books-only rows still agrees.
--
-- AI employees: no new policy; book_invoices and book_invoice_lines are read as before.

-- ---------------------------------------------------------------------------
-- 1. The books_only kind and the BO code.
-- ---------------------------------------------------------------------------

alter table public.tax_codes drop constraint tax_codes_kind_check;
alter table public.tax_codes add constraint tax_codes_kind_check check (kind in (
  'output_vat', 'vat_exempt_sales', 'zero_rated_sales', 'non_vat_sales',
  'input_vat_capital', 'input_vat_goods', 'input_vat_services', 'vat_exempt_purchases', 'zero_rated_purchases',
  'non_vat_purchases', 'not_reported_purchases', 'non_deductible', 'books_only',
  'withholding', 'govt_vat_withheld'
));

-- applies_to is generated from kind: BO goes on lines of either invoice ('both', as the
-- withholding codes, which go on the invoice instead).
alter table public.tax_codes drop column applies_to;
alter table public.tax_codes add column applies_to text generated always as (
  case when kind in ('output_vat', 'vat_exempt_sales', 'zero_rated_sales', 'non_vat_sales', 'govt_vat_withheld') then 'sales'
       when kind in ('withholding', 'books_only') then 'both'
       else 'purchases' end
) stored;

insert into public.tax_codes (code, name, kind, rate, atc, payee_type, sort_order)
values ('BO', 'Not for BIR (Books only)', 'books_only', 0, null, null, 89)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 2. An invoice's Books-only amount.
-- ---------------------------------------------------------------------------

alter table public.book_invoices add column books_only numeric(18, 2) not null default 0;
comment on column public.book_invoices.books_only is
  'Sum of the lines coded BO (Not for BIR): part of the subtotal and total, left out of every return, list and 2307.';

create or replace function private.book_write_invoice(p_client uuid, p_id uuid, p jsonb, p_document uuid, p_link_entry uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text := p ->> 'kind';
  v_party uuid := nullif(p ->> 'party_id', '')::uuid;
  v_name text;
  v_tin text;
  v_issue date := nullif(p ->> 'issue_date', '')::date;
  v_due date := nullif(p ->> 'due_date', '')::date;
  v_disc numeric := coalesce(nullif(p ->> 'discount', '')::numeric(18, 2), 0);
  wcode public.tax_codes;
  vcode public.tax_codes;
  v_wh numeric;
  v_wv numeric;
  v_sub numeric;
  v_bo numeric;
  v_noVat numeric;
  v_tax numeric;
  v_total numeric;
  v_due_amt numeric;
  inv uuid := p_id;
  x jsonb;
  n integer := 0;
  acc public.ledger_accounts;
  tc public.tax_codes;
  amt numeric;
  tax numeric;
  oi public.open_items;
  who text;
begin
  if v_kind is null or v_kind not in ('sales', 'purchase') then raise exception 'Choose a Sales Invoice or a Purchase Invoice' using errcode = '22023'; end if;
  who := case v_kind when 'sales' then 'customer' else 'supplier' end;
  if v_issue is null then raise exception 'Enter the invoice date' using errcode = '22023'; end if;
  if v_due is not null and v_due < v_issue then raise exception 'The due date cannot be before the invoice date' using errcode = '22023'; end if;
  if v_party is not null and not exists (select 1 from public.parties where id = v_party) then
    raise exception 'That % is not in the directory', who using errcode = 'P0002';
  end if;
  v_name := coalesce(nullif(btrim(p ->> 'party_name'), ''), (select display_name from public.parties where id = v_party));
  if v_name is null then raise exception 'Enter the %', who using errcode = '22023'; end if;
  v_tin := coalesce(nullif(btrim(p ->> 'party_tin'), ''), (select tin from public.parties where id = v_party));
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then
    raise exception 'An invoice needs at least one line' using errcode = '22023';
  end if;
  if v_kind = 'purchase' and (v_disc <> 0 or coalesce(nullif(p ->> 'vat_withheld', '')::numeric, 0) <> 0 or nullif(p ->> 'vat_withholding_code_id', '') is not null) then
    raise exception 'A discount or VAT withheld goes only on a Sales Invoice' using errcode = '22023';
  end if;
  if v_disc < 0 then raise exception 'The discount cannot be negative' using errcode = '22023'; end if;

  if nullif(p ->> 'withholding_code_id', '') is not null then
    select * into wcode from public.tax_codes where id = (p ->> 'withholding_code_id')::uuid;
    if wcode.id is null or wcode.kind <> 'withholding' then
      raise exception 'Choose a withholding tax code (WC or WI) for the tax withheld' using errcode = '22023';
    end if;
  end if;
  if nullif(p ->> 'vat_withholding_code_id', '') is not null then
    select * into vcode from public.tax_codes where id = (p ->> 'vat_withholding_code_id')::uuid;
    if vcode.id is null or vcode.kind <> 'govt_vat_withheld' then
      raise exception 'Choose WV010 or WV020 for the VAT withheld' using errcode = '22023';
    end if;
  end if;

  if inv is null then
    insert into public.book_invoices (client_id, kind, party_id, party_name, party_tin, reference, issue_date, due_date, description, document_id,
                                      withholding_code_id, vat_withholding_code_id, discount, legacy)
    values (p_client, v_kind, v_party, v_name, v_tin, nullif(btrim(p ->> 'reference'), ''), v_issue, v_due, nullif(btrim(p ->> 'description'), ''), p_document,
            wcode.id, vcode.id, v_disc, p_link_entry is not null)
    returning id into inv;
  else
    update public.book_invoices
      set party_id = v_party, party_name = v_name, party_tin = v_tin, reference = nullif(btrim(p ->> 'reference'), ''),
          issue_date = v_issue, due_date = v_due, description = nullif(btrim(p ->> 'description'), ''),
          withholding_code_id = wcode.id, vat_withholding_code_id = vcode.id, discount = v_disc,
          journal_entry_id = null, open_item_id = null
      where id = inv;
    delete from public.book_invoice_lines where invoice_id = inv;
  end if;

  for x in select * from jsonb_array_elements(p -> 'lines') loop
    n := n + 1;
    select * into acc from public.ledger_accounts where id = nullif(x ->> 'account_id', '')::uuid and client_id = p_client;
    if acc.id is null or not acc.active then raise exception 'Line %: choose the account', n using errcode = '22023'; end if;
    if acc.control in ('ar', 'ap', 'input_vat', 'output_vat', 'cwt', 'cwt_awaiting', 'ewt_payable', 'vat_withheld') then
      raise exception 'Line %: % is posted by the Books itself; choose an income, expense or asset account', n, acc.name using errcode = '22023';
    end if;
    amt := nullif(x ->> 'amount', '')::numeric(18, 2);
    if amt is null or amt = 0 then raise exception 'Line %: enter the amount', n using errcode = '22023'; end if;
    tc := null;
    if nullif(x ->> 'tax_code_id', '') is not null then
      select * into tc from public.tax_codes where id = (x ->> 'tax_code_id')::uuid;
      if tc.id is null then raise exception 'Line %: tax code not found', n using errcode = 'P0002'; end if;
      if tc.kind in ('withholding', 'govt_vat_withheld') then
        raise exception 'Line %: % is a withholding code; put it on the invoice, not on a line', n, tc.code using errcode = '22023';
      end if;
      -- BO (applies_to 'both') goes on either invoice.
      if tc.applies_to not in ('both', case v_kind when 'sales' then 'sales' else 'purchases' end) then
        raise exception 'Line %: % cannot go on a % invoice', n, tc.name, case v_kind when 'sales' then 'sales' else 'purchase' end using errcode = '22023';
      end if;
      -- Not for BIR is not income or a deduction: it stays off the income statement too.
      if tc.kind = 'books_only' and acc.type not in ('asset', 'liability', 'equity') then
        raise exception 'Line %: % goes only on an asset, liability or equity account (% is not one)', n, tc.name, acc.name using errcode = '22023';
      end if;
    end if;
    tax := coalesce(nullif(x ->> 'tax_amount', '')::numeric(18, 2), round(amt * coalesce(tc.rate, 0), 2));
    if tax <> 0 and coalesce(tc.rate, 0) = 0 then
      raise exception 'Line %: only a 12%% VAT code carries VAT', n using errcode = '22023';
    end if;
    insert into public.book_invoice_lines (client_id, invoice_id, line_no, account_id, description, amount, tax_code_id, tax_amount)
    values (p_client, inv, n, acc.id, nullif(btrim(x ->> 'description'), ''), amt, tc.id, tax);
  end loop;

  select coalesce(sum(amount), 0), coalesce(sum(tax_amount), 0) into v_sub, v_tax from public.book_invoice_lines where invoice_id = inv;
  select coalesce(sum(l.amount), 0) into v_bo from public.book_invoice_lines l join public.tax_codes t on t.id = l.tax_code_id
    where l.invoice_id = inv and t.kind = 'books_only';
  -- The only discount on an invoice is the SC/PWD discount, on sales that carry no VAT.
  if v_disc > 0 and vcode.id is not null then
    raise exception 'An SC/PWD discount is for individuals: a government customer''s invoice (with % withheld) has none', vcode.code using errcode = '22023';
  end if;
  if v_disc > 0 then
    select coalesce(sum(l.amount), 0) into v_noVat from public.book_invoice_lines l left join public.tax_codes t on t.id = l.tax_code_id
      where l.invoice_id = inv and (t.id is null or t.kind in ('vat_exempt_sales', 'non_vat_sales'));
    if v_disc > v_noVat then
      raise exception 'The discount is the SC/PWD discount on VAT-exempt sales: it cannot be more than the exempt sales on this invoice (%)', to_char(v_noVat, 'FM999,999,999,990.00') using errcode = '22023';
    end if;
  end if;
  -- Withholding is on the BIR amounts: the Books-only lines are not an income payment.
  v_wh := coalesce(nullif(p ->> 'withholding', '')::numeric(18, 2), round((v_sub - v_bo - v_disc) * coalesce(wcode.rate, 0), 2));
  v_wv := coalesce(nullif(p ->> 'vat_withheld', '')::numeric(18, 2), round((v_sub - v_bo) * coalesce(vcode.rate, 0), 2));
  if v_wh < 0 or v_wv < 0 then raise exception 'Tax withheld cannot be negative' using errcode = '22023'; end if;
  v_total := v_sub + v_tax - v_disc;
  if v_total <= 0 then raise exception 'The invoice total must be above zero' using errcode = '22023'; end if;
  v_due_amt := v_total - v_wh - v_wv;
  if v_due_amt < 0 then raise exception 'The tax withheld is more than the invoice total' using errcode = '22023'; end if;

  if p_link_entry is not null then
    -- Legacy: the old entry's receivable or payable is the balance.
    select * into oi from public.open_items
      where source_entry_id = p_link_entry and kind = case v_kind when 'sales' then 'receivable' else 'payable' end and amount > 0
      order by created_at limit 1;
    update public.book_invoices
      set subtotal = v_sub, tax_total = v_tax, total = v_total, withholding = v_wh, vat_withheld = v_wv, books_only = v_bo,
          amount_due = coalesce(oi.amount, v_due_amt), journal_entry_id = p_link_entry, open_item_id = oi.id
      where id = inv;
  else
    update public.book_invoices
      set subtotal = v_sub, tax_total = v_tax, total = v_total, withholding = v_wh, vat_withheld = v_wv, books_only = v_bo, amount_due = v_due_amt
      where id = inv;
    perform private.book_post_invoice(inv);
  end if;
  return inv;
end;
$$;
revoke execute on function private.book_write_invoice(uuid, uuid, jsonb, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Returns, lists and 2307s from the Books leave the BO lines out.
-- ---------------------------------------------------------------------------

/**
 * As in 20261230000002, with the BO lines left out: not uncoded on a Sales Invoice and
 * not in its total; no purchase row; not in the income payment of a SAWT, QAP or 2307 row.
 */
create or replace function private.books_sources(p_client uuid, p_from date, p_to date)
returns table (
  invoice_id uuid, source text, month date, issue_date date, reference text, party_id uuid, party_name text, party_tin text,
  slp_category text, vatable numeric, vat_exempt numeric, zero_rated numeric, non_vat numeric, vat numeric, total numeric,
  atc text, tax_code text, withholding numeric, uncoded numeric, cwt_supported boolean, cwt_followed_up_at timestamptz, document_id uuid,
  cwt_document_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;

  return query
  with inv as (
    select i.* from public.book_invoices i
    join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
    where i.client_id = p_client and i.voided_at is null and i.issue_date between p_from and p_to
  ),
  ln as (
    select l.invoice_id, t.kind, sum(l.amount) as amount, sum(l.tax_amount) as tax
    from public.book_invoice_lines l
    join inv on inv.id = l.invoice_id
    left join public.tax_codes t on t.id = l.tax_code_id
    group by l.invoice_id, t.kind
  ),
  sales as (
    select inv.*,
           coalesce(a.s_vatable, 0) as s_vatable, coalesce(a.s_vat, 0) as s_vat, coalesce(a.s_exempt, 0) as s_exempt,
           coalesce(a.s_zero, 0) as s_zero, coalesce(a.s_nonvat, 0) as s_nonvat, coalesce(a.s_uncoded, 0) as s_uncoded
    from inv
    left join (
      select ln.invoice_id,
             sum(ln.amount) filter (where ln.kind = 'output_vat') as s_vatable,
             sum(ln.tax) filter (where ln.kind = 'output_vat') as s_vat,
             sum(ln.amount) filter (where ln.kind = 'vat_exempt_sales') as s_exempt,
             sum(ln.amount) filter (where ln.kind = 'zero_rated_sales') as s_zero,
             sum(ln.amount) filter (where ln.kind = 'non_vat_sales') as s_nonvat,
             sum(ln.amount) filter (where ln.kind is null or ln.kind not in ('output_vat', 'vat_exempt_sales', 'zero_rated_sales', 'non_vat_sales', 'books_only')) as s_uncoded
      from ln group by ln.invoice_id
    ) a on a.invoice_id = inv.id
    where inv.kind = 'sales'
  ),
  -- Sales are reported gross: the SC/PWD discount stays out of the SLS and the 2550Q and is
  -- kept separately in the books (total = sales + VAT - the discount).
  disc as (select s.* from sales s),
  purch as (
    select inv.id, inv.issue_date, inv.reference, inv.party_id, inv.party_name, inv.party_tin, inv.document_id, ln.kind, ln.amount, ln.tax
    from inv join ln on ln.invoice_id = inv.id
    where inv.kind = 'purchase'
  )
  select d.id, 'sales_invoice'::text, date_trunc('month', d.issue_date)::date, d.issue_date, d.reference, d.party_id, d.party_name, d.party_tin,
         null::text, d.s_vatable::numeric(18, 2), d.s_exempt::numeric(18, 2), d.s_zero::numeric(18, 2),
         d.s_nonvat::numeric(18, 2), d.s_vat::numeric(18, 2), (d.total - d.books_only)::numeric(18, 2), null::text, null::text, 0::numeric(18, 2),
         d.s_uncoded::numeric(18, 2), null::boolean, null::timestamptz, d.document_id, d.cwt_document_id
  from disc d
  union all
  select p.id, 'purchase_receipt', date_trunc('month', p.issue_date)::date, p.issue_date, p.reference, p.party_id, p.party_name, p.party_tin,
         case p.kind when 'input_vat_capital' then 'capital_goods' when 'input_vat_goods' then 'other_goods' when 'input_vat_services' then 'services'
                     when 'vat_exempt_purchases' then 'exempt' when 'zero_rated_purchases' then 'zero_rated' end,
         case when p.kind in ('input_vat_capital', 'input_vat_goods', 'input_vat_services') then p.amount else 0 end::numeric(18, 2),
         case when p.kind = 'vat_exempt_purchases' then p.amount else 0 end::numeric(18, 2),
         case when p.kind = 'zero_rated_purchases' then p.amount else 0 end::numeric(18, 2),
         case when p.kind = 'non_vat_purchases' then p.amount else 0 end::numeric(18, 2),
         case when p.kind in ('input_vat_capital', 'input_vat_goods', 'input_vat_services') then p.tax else 0 end::numeric(18, 2),
         (p.amount + p.tax)::numeric(18, 2), null, null, 0::numeric(18, 2),
         case when p.kind is null or p.kind not in ('input_vat_capital', 'input_vat_goods', 'input_vat_services', 'vat_exempt_purchases',
                                                     'zero_rated_purchases', 'non_vat_purchases', 'non_deductible', 'not_reported_purchases', 'books_only')
              then p.amount else 0 end::numeric(18, 2),
         null, null, p.document_id, null::uuid
  from purch p
  where p.kind is null or p.kind not in ('non_deductible', 'not_reported_purchases', 'books_only')
  union all
  -- CWT the customer withheld (WC / WI code on the Sales Invoice).
  select i.id, 'bir_2307_received', date_trunc('month', i.issue_date)::date, i.issue_date, i.reference, i.party_id, i.party_name, i.party_tin,
         null, 0, 0, 0, 0, 0, (i.subtotal - i.books_only - i.discount)::numeric(18, 2), w.atc, w.code, i.withholding, 0,
         i.cwt_document_id is not null, i.cwt_followed_up_at, i.document_id, i.cwt_document_id
  from inv i left join public.tax_codes w on w.id = i.withholding_code_id
  where i.kind = 'sales' and (i.withholding > 0 or i.withholding_code_id is not null)
  union all
  -- VAT withheld by a government customer (WV010 / WV020).
  select i.id, 'bir_2307_received', date_trunc('month', i.issue_date)::date, i.issue_date, i.reference, i.party_id, i.party_name, i.party_tin,
         null, 0, 0, 0, 0, 0, (i.subtotal - i.books_only)::numeric(18, 2), v.atc, v.code, i.vat_withheld, 0,
         i.cwt_document_id is not null, i.cwt_followed_up_at, i.document_id, i.cwt_document_id
  from inv i left join public.tax_codes v on v.id = i.vat_withholding_code_id
  where i.kind = 'sales' and (i.vat_withheld > 0 or i.vat_withholding_code_id is not null)
  union all
  -- EWT the client withheld (WC / WI code on the Purchase Invoice).
  select i.id, 'bir_2307_issued', date_trunc('month', i.issue_date)::date, i.issue_date, i.reference, i.party_id, i.party_name, i.party_tin,
         null, 0, 0, 0, 0, 0, (i.subtotal - i.books_only)::numeric(18, 2), w.atc, w.code, i.withholding, 0, null, null, i.document_id, null
  from inv i left join public.tax_codes w on w.id = i.withholding_code_id
  where i.kind = 'purchase' and (i.withholding > 0 or i.withholding_code_id is not null)
  order by 3, 4, 1, 2;
end;
$$;
revoke execute on function private.books_sources(uuid, date, date) from public, anon, authenticated;

-- The 2307s issued from the Books: the income payment is the subtotal less the BO lines.
create or replace function public.books_2307_data(p_client uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff boolean := private.is_staff() and private.can_access_client(p_client);
  v_start date;
  result jsonb;
begin
  if not v_staff and not private.is_client_user(p_client) then
    raise exception 'The BIR 2307s of this client are not available.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Choose a period of at most a year' using errcode = '22023';
  end if;
  select b.books_start into v_start from public.client_books b where b.client_id = p_client;

  with months as (
    select g::date as month, private.books_locked_by(p_client, g::date) is not null as locked
    from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') g
  ),
  inv as (
    select i.*, w.atc, w.code as tax_code, w.name as tax_code_name, w.rate as tax_code_rate
    from public.book_invoices i
    join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
    left join public.tax_codes w on w.id = i.withholding_code_id
    join months m on m.month = date_trunc('month', i.issue_date)::date
    where i.client_id = p_client and i.kind = 'purchase' and i.voided_at is null
      and i.issue_date between p_from and p_to
      and (i.withholding > 0 or i.withholding_code_id is not null)
      and (v_staff or m.locked)
  )
  select jsonb_build_object(
    'client', (select jsonb_build_object('id', c.id, 'name', c.name, 'tin', c.tin, 'rdo_code', c.rdo_code, 'registered_address', c.registered_address,
                                         'zip_code', c.zip_code, 'taxpayer_type', c.taxpayer_type)
               from public.clients c where c.id = p_client),
    'settings', (select jsonb_build_object('zip_code', coalesce(c.zip_code, s.employer_zip_code), 'signatory_name', s.signatory_name, 'signatory_title', s.signatory_title)
                 from public.clients c left join public.payroll_settings s on s.client_id = c.id where c.id = p_client),
    'books_start', v_start,
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m.month, 'locked', m.locked) order by m.month) from months m), '[]'::jsonb),
    -- Every locked month of the client's Books up to this month (the portal offers only these).
    'locked_months', coalesce((
      select jsonb_agg(g::date order by g)
      from generate_series(v_start, date_trunc('month', now() at time zone 'Asia/Manila'), interval '1 month') g
      where v_start is not null and private.books_locked_by(p_client, g::date) is not null), '[]'::jsonb),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice_id', i.id, 'issue_date', i.issue_date, 'reference', i.reference,
        'party_id', coalesce(i.party_id, p.id), 'party_name', i.party_name, 'party_tin', i.party_tin,
        'atc', i.atc, 'tax_code', i.tax_code, 'tax_code_name', i.tax_code_name, 'tax_code_rate', i.tax_code_rate::text,
        'income_payment', (i.subtotal - i.books_only)::numeric(18, 2)::text, 'withholding', i.withholding::text,
        'payee', case when p.id is null then null else jsonb_build_object(
          'tin', p.tin, 'branch_code', p.branch_code, 'kind', p.kind, 'name', p.display_name,
          'registered_address', p.registered_address, 'zip_code', p.zip_code) end
      ) order by i.issue_date, i.reference, i.id)
      from inv i
      left join lateral (
        select x.* from public.parties x
        where x.id = i.party_id
           or (i.party_id is null and i.party_tin ~ '^\d{3}-\d{3}-\d{3}'
               and x.tin = substr(i.party_tin, 1, 11)
               and x.branch_code = lpad(coalesce(nullif(regexp_replace(substr(i.party_tin, 12), '\D', '', 'g'), ''), '0'), 5, '0'))
        order by (x.id = i.party_id) desc
        limit 1
      ) p on true), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A document agrees with its invoice net of the BO lines.
-- ---------------------------------------------------------------------------

create or replace function private.document_books_rows(p_client uuid, p_from date, p_to date)
returns table (
  status text, month date, document_id uuid, invoice_id uuid, kind text, reference text, party_name text,
  doc_date date, books_date date, doc_total numeric, books_total numeric, doc_vat numeric, books_vat numeric,
  doc_withholding numeric, books_withholding numeric, doc_vat_withheld numeric, books_vat_withheld numeric,
  doc_discount numeric, books_discount numeric
)
language sql stable security definer set search_path = '' as $$
  with docs as (
    select d, r, b.books_start
    from public.documents d
    join public.client_books b on b.client_id = d.client_id
    join public.register_lines r on r.document_id = d.id
    where d.client_id = p_client and d.status = 'posted' and d.doc_type in ('sales_invoice', 'purchase_receipt')
      and d.document_month between date_trunc('month', p_from)::date and p_to
      and r.line_date >= b.books_start
  ),
  matched as (
    -- The Books-only lines are added on top of the document's figures (document_invoice_payload).
    select x.d, x.r, e.*, i.id as inv_id, i.issue_date as i_date, (i.total - i.books_only)::numeric(18, 2) as i_total, i.tax_total as i_vat,
           i.withholding as i_wh, i.vat_withheld as i_vw, i.discount as i_disc
    from docs x
    cross join lateral private.document_books_expected(x.d, x.r) e
    left join public.book_invoices i on i.document_id = (x.d).id and i.voided_at is null
  )
  select
    case when m.inv_id is null then 'not_in_books' else 'difference' end,
    (m.d).document_month, (m.d).id, m.inv_id, (m.r).kind, (m.r).reference, (m.r).party_name,
    m.issue_date, m.i_date, m.total, m.i_total, m.vat, m.i_vat, m.withholding, m.i_wh, m.vat_withheld, m.i_vw, m.discount, m.i_disc
  from matched m
  where m.inv_id is null
     or m.i_date is distinct from m.issue_date or m.i_total is distinct from m.total or m.i_vat is distinct from m.vat
     or m.i_wh is distinct from m.withholding or m.i_vw is distinct from m.vat_withheld or m.i_disc is distinct from m.discount
  union all
  -- Entered in the Books with no source document: allowed, listed for the reviewer.
  select 'no_document', date_trunc('month', i.issue_date)::date, null, i.id, case i.kind when 'sales' then 'sale' else 'purchase' end,
         i.reference, i.party_name, null, i.issue_date, null, i.total, null, i.tax_total, null, i.withholding, null, i.vat_withheld, null, i.discount
  from public.book_invoices i
  where i.client_id = p_client and i.document_id is null and i.voided_at is null and not i.legacy
    and i.issue_date between date_trunc('month', p_from)::date and p_to
  order by 2, 1, 5, 6;
$$;
revoke execute on function private.document_books_rows(uuid, date, date) from public, anon, authenticated;

create or replace function public.document_books_status(p_documents uuid[])
returns table (
  document_id uuid, status text, invoice_id uuid, invoice_kind text, settlement_id uuid, settlement_kind text,
  doc_date date, books_date date, doc_total numeric, books_total numeric, doc_vat numeric, books_vat numeric,
  doc_withholding numeric, books_withholding numeric, doc_vat_withheld numeric, books_vat_withheld numeric,
  doc_discount numeric, books_discount numeric
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  if coalesce(array_length(p_documents, 1), 0) > 2000 then
    raise exception 'Ask for at most 2,000 documents at a time' using errcode = '22023';
  end if;
  return query
  with docs as (
    select d, r, b.books_start
    from public.documents d
    left join public.register_lines r on r.document_id = d.id
    left join public.client_books b on b.client_id = d.client_id
    where d.id = any (p_documents) and d.status = 'posted' and private.can_access_client(d.client_id)
  )
  select
    (x.d).id,
    case
      when (x.r).kind in ('sale', 'purchase') and (x.books_start is null or (x.r).line_date is null or (x.r).line_date < x.books_start) then 'before_books'
      when (x.r).kind in ('sale', 'purchase') and i.id is null then 'not_in_books'
      when (x.r).kind in ('sale', 'purchase') and (i.issue_date is distinct from e.issue_date or (i.total - i.books_only) is distinct from e.total
        or i.tax_total is distinct from e.vat or i.withholding is distinct from e.withholding
        or i.vat_withheld is distinct from e.vat_withheld or i.discount is distinct from e.discount) then 'differs'
      when (x.r).kind in ('sale', 'purchase') then 'agrees'
      when (x.r).kind = 'cwt_received' and i.id is not null then 'matched'
      when (x.r).kind = 'cwt_received' then 'not_matched'
      when i.id is not null then 'in_books'
      else 'not_booked'
    end,
    i.id, i.kind, s.id, s.kind,
    e.issue_date, case when (x.r).kind = 'cwt_received' then null else i.issue_date end,
    -- The document's total against the invoice's, net of its Books-only lines.
    e.total, case when (x.r).kind = 'cwt_received' then null else (i.total - i.books_only)::numeric(18, 2) end,
    e.vat, case when (x.r).kind = 'cwt_received' then null else i.tax_total end,
    coalesce(e.withholding, (x.r).withholding), i.withholding,
    e.vat_withheld, case when (x.r).kind = 'cwt_received' then null else i.vat_withheld end,
    e.discount, case when (x.r).kind = 'cwt_received' then null else i.discount end
  from docs x
  left join lateral (
    select * from private.document_books_expected(x.d, x.r) where (x.r).kind in ('sale', 'purchase')
  ) e on true
  left join lateral (
    select * from public.book_invoices bi
    where bi.voided_at is null
      and (case when (x.r).kind = 'cwt_received' then bi.cwt_document_id = (x.d).id else bi.document_id = (x.d).id end)
    order by bi.created_at desc limit 1
  ) i on true
  left join lateral (
    select * from public.book_settlements bs
    where bs.voided_at is null and bs.document_id = (x.d).id
    order by bs.created_at desc limit 1
  ) s on true;
end;
$$;
revoke execute on function public.document_books_status(uuid[]) from public, anon;
grant execute on function public.document_books_status(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. A document's invoice, split across account titles.
-- ---------------------------------------------------------------------------

/**
 * The Sales or Purchase Invoice for an approved document (as 20261215000001), with the
 * account-title rows of p_codes -> 'allocations':
 *   - each row of a portion is a line on its account at its amount, with the portion's
 *     tax code and its share of the portion's VAT (the last line takes the rounding);
 *     what the rows leave of the portion is a line on p_account; rows for more than the
 *     portion are refused;
 *   - each books_only row is a line coded BO (no VAT), on top of the document's figures.
 * The withholding stays the document's (an explicit amount, not worked out on the lines).
 */
create or replace function private.document_invoice_payload(d public.documents, r public.register_lines, p_account uuid, p_codes jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sug jsonb;
  lines jsonb := '[]'::jsonb;
  x jsonb;
  y jsonb;
  a jsonb;
  tc public.tax_codes;
  acc public.ledger_accounts;
  n integer := 0;
  k integer;
  cnt integer;
  w jsonb;
  vw jsonb;
  alloc jsonb;
  portions text[];
  bo uuid;
  p_amt numeric;
  p_tax numeric;
  a_amt numeric;
  a_tax numeric;
  used numeric;
  used_tax numeric;
begin
  sug := private.document_tax_suggestion(d.client_id, r.kind, r.party_id, r.vat_registered, r.slp_category,
    r.vatable, r.vat_exempt, r.zero_rated, r.vat, r.total, r.discount, r.atc, r.withholding, r.vat_withheld);
  p_codes := coalesce(p_codes, '{}'::jsonb);
  if jsonb_typeof(p_codes) <> 'object' then raise exception 'The tax codes must be an object' using errcode = '22023'; end if;
  alloc := coalesce(nullif(p_codes -> 'allocations', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(alloc) <> 'array' then raise exception 'The account-title rows must be a list' using errcode = '22023'; end if;

  -- The rows, checked before any line is built.
  portions := array(select s ->> 'portion' from jsonb_array_elements(sug -> 'lines') s);
  k := 0;
  for a in select * from jsonb_array_elements(alloc) loop
    k := k + 1;
    if jsonb_typeof(a) <> 'object' then raise exception 'Account-title row %: not a row', k using errcode = '22023'; end if;
    select * into acc from public.ledger_accounts
      where id = case when a ->> 'account_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (a ->> 'account_id')::uuid end
        and client_id = d.client_id;
    if acc.id is null or not acc.active then
      raise exception 'Account-title row %: choose an active account title of this client', k using errcode = '22023';
    end if;
    acc := null;
    if coalesce(a ->> 'portion', '') <> 'books_only' and not (coalesce(a ->> 'portion', '') = any (portions)) then
      raise exception 'Account-title row %: the document has no % amount to put on it', k, coalesce(nullif(a ->> 'portion', ''), '(no portion)') using errcode = '22023';
    end if;
    if coalesce(a ->> 'amount', '') !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' or (a ->> 'amount')::numeric(18, 2) <= 0 then
      raise exception 'Account-title row %: enter an amount above zero', k using errcode = '22023';
    end if;
  end loop;

  for x in select * from jsonb_array_elements(sug -> 'lines') loop
    n := n + 1;
    select c into y from jsonb_array_elements(coalesce(p_codes -> 'lines', '[]'::jsonb)) c where c ->> 'portion' = x ->> 'portion' limit 1;
    if y is not null and y ? 'tax_code_id' then
      x := jsonb_set(x, '{tax_code_id}', coalesce(y -> 'tax_code_id', 'null'::jsonb));
      select * into tc from public.tax_codes where id = nullif(x ->> 'tax_code_id', '')::uuid;
      if tc.id is not null and tc.rate > 0 and (x ->> 'tax_amount')::numeric = 0 then
        raise exception 'Line %: the document shows no VAT on this amount; choose an exempt or zero-rated code', n using errcode = '22023';
      end if;
      -- The document's own amounts are what the BIR sees: BO goes only on an account-title row.
      if tc.kind = 'books_only' then
        raise exception 'Line %: % is only for account-title rows kept out of the returns, not for the document''s own amounts', n, tc.name using errcode = '22023';
      end if;
      tc := null;
    end if;
    y := null;

    select count(*), coalesce(sum((s ->> 'amount')::numeric(18, 2)), 0) into cnt, used
      from jsonb_array_elements(alloc) s where s ->> 'portion' = x ->> 'portion';
    -- A sale with no invoice (e.g. only Due to Guards) has no amounts of its own: with
    -- account-title rows, a portion of nothing is no line; the BO rows are the invoice.
    if cnt = 0 and jsonb_array_length(alloc) > 0 and coalesce((x ->> 'amount')::numeric, 0) = 0 and coalesce((x ->> 'tax_amount')::numeric, 0) = 0 then
      continue;
    end if;
    if cnt = 0 then
      lines := lines || jsonb_build_object('account_id', p_account, 'amount', x -> 'amount', 'tax_code_id', x -> 'tax_code_id', 'tax_amount', x -> 'tax_amount');
      continue;
    end if;

    p_amt := (x ->> 'amount')::numeric;
    p_tax := coalesce((x ->> 'tax_amount')::numeric, 0);
    if used > p_amt then
      raise exception 'The account-title rows for % add up to more than the document shows (% of %)',
        case x ->> 'portion' when 'vatable' then 'VATable' when 'vat_exempt' then 'VAT-exempt' when 'zero_rated' then 'zero-rated' else 'the total' end,
        to_char(used, 'FM999,999,999,990.00'), to_char(p_amt, 'FM999,999,999,990.00')
        using errcode = '22023';
    end if;
    -- Each row takes its share of the portion's VAT; the last line takes the rounding.
    k := 0;
    used_tax := 0;
    for a in select s from jsonb_array_elements(alloc) with ordinality t(s, o) where s ->> 'portion' = x ->> 'portion' order by o loop
      k := k + 1;
      a_amt := (a ->> 'amount')::numeric(18, 2);
      a_tax := case when k = cnt and used = p_amt then p_tax - used_tax else round(p_tax * a_amt / p_amt, 2) end;
      used_tax := used_tax + a_tax;
      lines := lines || jsonb_build_object('account_id', a ->> 'account_id', 'amount', a_amt, 'tax_code_id', x -> 'tax_code_id', 'tax_amount', a_tax);
    end loop;
    if used < p_amt then
      lines := lines || jsonb_build_object('account_id', p_account, 'amount', p_amt - used, 'tax_code_id', x -> 'tax_code_id', 'tax_amount', p_tax - used_tax);
    end if;
  end loop;

  -- Books-only rows: on top of the document's figures, coded BO.
  if exists (select 1 from jsonb_array_elements(alloc) s where s ->> 'portion' = 'books_only') then
    select id into bo from public.tax_codes where kind = 'books_only' and active order by sort_order, code limit 1;
    if bo is null then raise exception 'The Not for BIR (Books only) tax code is not active' using errcode = '22023'; end if;
    for a in select s from jsonb_array_elements(alloc) with ordinality t(s, o) where s ->> 'portion' = 'books_only' order by o loop
      lines := lines || jsonb_build_object('account_id', a ->> 'account_id', 'amount', (a ->> 'amount')::numeric(18, 2), 'tax_code_id', bo, 'tax_amount', 0);
    end loop;
  end if;

  w := case when p_codes ? 'withholding_code_id' then p_codes -> 'withholding_code_id' else sug -> 'withholding_code_id' end;
  vw := case when p_codes ? 'vat_withholding_code_id' then p_codes -> 'vat_withholding_code_id' else sug -> 'vat_withholding_code_id' end;
  if r.kind = 'purchase' and vw is not null and vw <> 'null'::jsonb then
    raise exception 'WV010 and WV020 go only on a Sales Invoice' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'kind', case r.kind when 'sale' then 'sales' else 'purchase' end,
    'party_id', r.party_id,
    'party_name', coalesce(r.party_name, (select display_name from public.parties where id = r.party_id), case r.kind when 'sale' then 'Cash sales' else 'Cash purchases' end),
    'party_tin', r.party_tin,
    'reference', r.reference,
    -- A document moved to a later period posts on the first day of that month (its register month).
    'issue_date', case when d.deferred_from is not null and r.line_date < d.document_month then d.document_month else r.line_date end,
    'withholding_code_id', w,
    'withholding', r.withholding,
    'vat_withholding_code_id', case when r.kind = 'sale' then vw end,
    'vat_withheld', case when r.kind = 'sale' then r.vat_withheld else 0 end,
    'discount', case when r.kind = 'sale' then r.discount else 0 end,
    'lines', lines);
end;
$$;
revoke execute on function private.document_invoice_payload(public.documents, public.register_lines, uuid, jsonb) from public, anon, authenticated;

/**
 * As in 20261126000004, except that the party's default tax code is taken from the
 * invoice's largest line that is not a Books-only (BO) line: BO is chosen per document,
 * never proposed for the party's next one.
 */
create or replace function private.document_to_books(p_document uuid, p_account uuid, p_cash_account uuid, p_link_entry uuid, p_codes jsonb default null, p_save_defaults boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  r public.register_lines;
  inv public.book_invoices;
  v_id uuid;
  cash uuid;
  s uuid;
begin
  select * into d from public.documents where id = p_document;
  select * into r from public.register_lines where document_id = p_document;
  if r.id is null then raise exception 'Approve the document''s figures first' using errcode = '22023'; end if;
  if r.line_date is null then raise exception 'The document has no date' using errcode = '22023'; end if;
  if r.other_deduction <> 0 and r.terms = 'charge' then
    raise exception 'An other deduction is booked only on a cash sale or purchase; book this one by journal entry' using errcode = '22023';
  end if;
  if r.other_deduction <> 0 and r.other_account_id is null then raise exception 'Choose the account for the other deduction' using errcode = '22023'; end if;
  if r.kind = 'purchase' and r.vat_withheld <> 0 then
    raise exception 'VAT withheld on a purchase cannot be booked yet; book it by journal entry' using errcode = '22023';
  end if;

  v_id := private.book_write_invoice(d.client_id, null, private.document_invoice_payload(d, r, p_account, p_codes), d.id, p_link_entry);
  select * into inv from public.book_invoices where id = v_id;

  if r.terms = 'cash' and inv.amount_due > 0 and (p_link_entry is null or inv.open_item_id is null) then
    if p_link_entry is not null then
      -- Legacy: the cash or bank account the old entry used.
      select l.account_id into cash from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id
        where l.entry_id = p_link_entry and a.control in ('cash', 'bank') order by l.line_no limit 1;
    end if;
    cash := coalesce(
      cash,
      (select id from public.ledger_accounts where id = p_cash_account and client_id = d.client_id and active and control in ('cash', 'bank')),
      r.payment_account_id,
      private.first_control(d.client_id, 'bank'),
      private.first_control(d.client_id, 'cash'));
    s := private.book_write_settlement(d.client_id, null, jsonb_build_object(
      'kind', case inv.kind when 'sales' then 'receipt' else 'payment' end,
      'settle_date', inv.issue_date,
      'cash_account_id', cash,
      'party_id', inv.party_id,
      'party_name', inv.party_name,
      'reference', inv.reference,
      'deduction', r.other_deduction,
      'deduction_account_id', r.other_account_id,
      'allocations', jsonb_build_array(jsonb_build_object('invoice_id', inv.id, 'amount', inv.amount_due))), d.id, p_link_entry);
  end if;

  if r.party_id is not null then
    insert into public.client_party_accounts (client_id, party_id, kind, account_id)
    values (d.client_id, r.party_id, case r.kind when 'sale' then 'sale' else 'purchase' end, p_account)
    on conflict (client_id, party_id, kind) do update set account_id = excluded.account_id, updated_at = now();
  end if;
  -- The codes staff confirmed become this client's default for the party.
  if p_save_defaults and r.party_id is not null then
    insert into public.client_party_tax_codes as t (client_id, party_id, kind, tax_code_id, withholding_code_id, vat_withholding_code_id)
    values (d.client_id, r.party_id, case r.kind when 'sale' then 'sale' else 'purchase' end,
            (select l.tax_code_id from public.book_invoice_lines l left join public.tax_codes c on c.id = l.tax_code_id
              where l.invoice_id = inv.id and c.kind is distinct from 'books_only'
              order by abs(l.amount) desc, l.line_no limit 1),
            inv.withholding_code_id, inv.vat_withholding_code_id)
    on conflict (client_id, party_id, kind) do update set
      tax_code_id = coalesce(excluded.tax_code_id, t.tax_code_id),
      -- A document without withholding keeps the party's withholding default.
      withholding_code_id = case when inv.withholding > 0 then excluded.withholding_code_id else t.withholding_code_id end,
      vat_withholding_code_id = case when inv.vat_withheld > 0 then excluded.vat_withholding_code_id else t.vat_withholding_code_id end,
      updated_by = auth.uid(), updated_at = now();
  end if;
  return jsonb_build_object('invoice_id', inv.id, 'settlement_id', s);
end;
$$;
revoke execute on function private.document_to_books(uuid, uuid, uuid, uuid, jsonb, boolean) from public, anon, authenticated;
