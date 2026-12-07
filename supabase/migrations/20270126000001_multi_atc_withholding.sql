-- Several withholding ATCs on one invoice, and WB080 for a non-VAT seller
-- (Owner-approved, 7 December 2026).
--
-- 1. Several income-tax withholding ATCs on one invoice: a government payor withholding
--    WC158 on the goods and WC160 on the services of one Sales Invoice (CWT), or the client
--    withholding WC158 and WC010 from one supplier's bill (EWT). Until now an invoice had
--    one withholding_code_id and one withholding amount.
--
--    public.book_invoice_withholdings: one row per ATC (n, tax_code_id, base = the income
--    payment, amount = the tax withheld). Every invoice with tax withheld has its rows
--    here: an invoice with one code has one row (an amount withheld with no code chosen
--    is a row with no code), so the rows alone are the invoice's withholding. The
--    invoice keeps withholding = the rows' sum and withholding_code_id = the code when
--    there is one row (null with several), so every reader of the invoice columns stays
--    right for one ATC. Existing invoices are backfilled.
--
--    save_book_invoice / book_write_invoice take p.withholdings = [{tax_code_id, amount,
--    base?}] (TS WithholdingRow, src/lib/books/actions.ts): when not empty it replaces
--    withholding_code_id / withholding. Each code must be an active withholding code (WC
--    or WI), once; amounts above zero; base defaults to amount / the code's rate. The
--    journal is unchanged: one CWT receivable debit (sales) or EWT payable credit
--    (purchases) for the total.
--
--    A document's approved fields may carry withholding_lines, a JSON list (as a string)
--    of {"atc": "WC158", "amount": "1000.00"}: withholding is their sum and atc the first
--    row's. The register keeps them in register_lines.withholdings ([{atc, amount}], null
--    without them). document_invoice_payload passes p_codes.withholdings through, else
--    maps a document's several rows to codes by ATC, else the single code as before.
--
--    The returns from the Books report each row: private.books_sources gives one
--    bir_2307_received / bir_2307_issued row per withholding row (same columns; total =
--    its base, atc / tax_code = its code's, withholding = its amount), so the SAWT, QAP,
--    0619-E, 1601-EQ and the creditable tax of the 1702Q / 1701Q are by ATC; and
--    books_2307_data one row per withholding row (with 'line'). A 2307 received matches
--    an invoice by any of its ATCs (mark_cwt_supported).
--
-- 2. WB080 "Government withholding of percentage tax 3%", a new kind govt_pt_withheld:
--    like govt_vat_withheld (sales only, on the invoice, in vat_withholding_code_id /
--    vat_withheld, posted to the same control account), for a non-VAT seller. Its
--    books_sources row carries atc WB080, so it goes to the 2551Q item 15 and the SAWT's
--    percentage tax section (src/lib/returns/forms/business/atc.ts), not the 2550Q item 16.
--
-- AI employees: book_invoice_withholdings is read as book_invoices is, at Full books
-- access (ai_books_read, read-only). No write policy.

-- ---------------------------------------------------------------------------
-- 1. The govt_pt_withheld kind and WB080.
-- ---------------------------------------------------------------------------

alter table public.tax_codes drop constraint tax_codes_kind_check;
alter table public.tax_codes add constraint tax_codes_kind_check check (kind in (
  'output_vat', 'vat_exempt_sales', 'zero_rated_sales', 'non_vat_sales',
  'input_vat_capital', 'input_vat_goods', 'input_vat_services', 'vat_exempt_purchases', 'zero_rated_purchases',
  'non_vat_purchases', 'not_reported_purchases', 'non_deductible', 'books_only',
  'withholding', 'govt_vat_withheld', 'govt_pt_withheld'
));

-- The withholding kinds carry an ATC (the unnamed check of 20261126000002).
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.tax_codes'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%atc IS NOT NULL%'
  loop
    execute format('alter table public.tax_codes drop constraint %I', c);
  end loop;
end $$;
alter table public.tax_codes add constraint tax_codes_withholding_atc_check
  check ((kind in ('withholding', 'govt_vat_withheld', 'govt_pt_withheld')) = (atc is not null));

alter table public.tax_codes drop column applies_to;
alter table public.tax_codes add column applies_to text generated always as (
  case when kind in ('output_vat', 'vat_exempt_sales', 'zero_rated_sales', 'non_vat_sales', 'govt_vat_withheld', 'govt_pt_withheld') then 'sales'
       when kind in ('withholding', 'books_only') then 'both'
       else 'purchases' end
) stored;

insert into public.tax_codes (code, name, kind, rate, atc, payee_type, sort_order)
values ('WB080', 'WB080 Government withholding of percentage tax 3%', 'govt_pt_withheld', 0.03, 'WB080', null, 195)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 2. An invoice's withholding rows.
-- ---------------------------------------------------------------------------

create table public.book_invoice_withholdings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  invoice_id uuid not null,
  -- The row's place on the invoice, from 1.
  n smallint not null check (n > 0),
  -- A withholding code (WC / WI); null only for an amount withheld with no code chosen.
  tax_code_id uuid references public.tax_codes (id),
  -- The income payment the tax was withheld on (net of VAT).
  base numeric(18, 2) not null default 0 check (base >= 0),
  amount numeric(18, 2) not null check (amount > 0),
  unique (invoice_id, n),
  foreign key (client_id, invoice_id) references public.book_invoices (client_id, id) on delete cascade
);
create unique index book_invoice_withholdings_code_key on public.book_invoice_withholdings (invoice_id, tax_code_id) where tax_code_id is not null;
create index book_invoice_withholdings_client_idx on public.book_invoice_withholdings (client_id);
create index book_invoice_withholdings_code_idx on public.book_invoice_withholdings (tax_code_id);
comment on table public.book_invoice_withholdings is
  'The income-tax withholding of a Sales or Purchase Invoice, one row per ATC (migration 20270126000001). Its sum is book_invoices.withholding; written only by private.book_write_invoice.';

/** A withholding row's code is a withholding code (WC / WI). */
create or replace function private.book_invoice_withholding_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tax_code_id is not null and not exists (select 1 from public.tax_codes t where t.id = new.tax_code_id and t.kind = 'withholding') then
    raise exception 'A withholding row takes a withholding tax code (WC or WI)' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.book_invoice_withholding_code() from public, anon, authenticated;

create trigger withholding_code before insert or update on public.book_invoice_withholdings
  for each row execute function private.book_invoice_withholding_code();
create trigger audit after insert or update or delete on public.book_invoice_withholdings
  for each row execute function private.audit();

alter table public.book_invoice_withholdings enable row level security;
-- As book_invoices: staff who see the client read its Books (written only by the functions).
create policy books_read on public.book_invoice_withholdings for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
-- AI employees: with the Books at Full access, as book_invoices. Read-only.
create policy ai_books_read on public.book_invoice_withholdings for select to authenticated
  using (client_id = any ((select private.ai_full_books_client_ids())::uuid[]));

-- Every invoice with tax withheld: its one row, the income payment as the returns took it.
insert into public.book_invoice_withholdings (client_id, invoice_id, n, tax_code_id, base, amount)
select i.client_id, i.id, 1, w.id,
       greatest(case i.kind when 'sales' then i.subtotal - i.books_only - i.discount else i.subtotal - i.books_only end, 0),
       i.withholding
from public.book_invoices i
left join public.tax_codes w on w.id = i.withholding_code_id and w.kind = 'withholding'
where i.withholding > 0;

/** The ATCs of an invoice's withholding rows, in order (rows with no code left out). */
create or replace function private.invoice_atcs(p_invoice uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(t.atc order by x.n) filter (where t.atc is not null), '{}')
  from public.book_invoice_withholdings x left join public.tax_codes t on t.id = x.tax_code_id
  where x.invoice_id = p_invoice
$$;
revoke execute on function private.invoice_atcs(uuid) from public, anon, authenticated;

/**
 * As in 20270124000001, with several withholding ATCs (p.withholdings: [{tax_code_id,
 * amount, base?}]) written to book_invoice_withholdings, the invoice's withholding their
 * sum and its withholding_code_id the code when there is one row; and WB080 (kind
 * govt_pt_withheld) accepted, like WV010 / WV020, as the tax withheld by a government
 * customer. Without p.withholdings nothing changes, except that the single code's
 * withholding is also kept as one row.
 */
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
  wrows jsonb;
  wn integer := 0;
  wcodes uuid[] := '{}';
  wamt numeric;
  wbase numeric;
  v_pay numeric;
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

  -- Several income-tax withholding ATCs: p.withholdings, when not empty, replaces
  -- withholding_code_id / withholding. Each row is checked before anything is written.
  wrows := coalesce(nullif(p -> 'withholdings', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(wrows) <> 'array' then raise exception 'The withholding rows must be a list' using errcode = '22023'; end if;
  for x in select s from jsonb_array_elements(wrows) with ordinality t(s, o) order by o loop
    wn := wn + 1;
    if jsonb_typeof(x) <> 'object' then raise exception 'Withholding row %: not a row', wn using errcode = '22023'; end if;
    tc := null;
    select * into tc from public.tax_codes
      where id = case when x ->> 'tax_code_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (x ->> 'tax_code_id')::uuid end;
    if tc.id is null or tc.kind <> 'withholding' or not tc.active
       or tc.applies_to not in ('both', case v_kind when 'sales' then 'sales' else 'purchases' end) then
      raise exception 'Withholding row %: choose an active withholding tax code (WC or WI)', wn using errcode = '22023';
    end if;
    if tc.id = any (wcodes) then
      raise exception 'Withholding row %: % is already on another row; put its whole amount on one row', wn, tc.code using errcode = '22023';
    end if;
    wcodes := wcodes || tc.id;
    if coalesce(x ->> 'amount', '') !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' or (x ->> 'amount')::numeric(18, 2) <= 0 then
      raise exception 'Withholding row %: enter the amount withheld, above zero', wn using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(x ->> 'base', '')), '') is not null and x ->> 'base' !~ '^\s*[0-9]+(\.[0-9]+)?\s*$' then
      raise exception 'Withholding row %: the income payment cannot be negative', wn using errcode = '22023';
    end if;
  end loop;
  tc := null;
  if wn = 1 then
    -- One row is the single code, as before.
    select * into wcode from public.tax_codes where id = wcodes[1];
  elsif wn = 0 and nullif(p ->> 'withholding_code_id', '') is not null then
    select * into wcode from public.tax_codes where id = (p ->> 'withholding_code_id')::uuid;
    if wcode.id is null or wcode.kind <> 'withholding' then
      raise exception 'Choose a withholding tax code (WC or WI) for the tax withheld' using errcode = '22023';
    end if;
  end if;
  if nullif(p ->> 'vat_withholding_code_id', '') is not null then
    select * into vcode from public.tax_codes where id = (p ->> 'vat_withholding_code_id')::uuid;
    -- WV010 / WV020: VAT withheld; WB080: a non-VAT seller's percentage tax withheld.
    if vcode.id is null or vcode.kind not in ('govt_vat_withheld', 'govt_pt_withheld') then
      raise exception 'Choose WV010 or WV020 for the VAT withheld, or WB080 for the percentage tax withheld' using errcode = '22023';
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
  -- WB080 is withheld from a non-VAT seller: its invoice carries no Output VAT.
  if vcode.kind = 'govt_pt_withheld' and exists (
    select 1 from public.book_invoice_lines l join public.tax_codes t on t.id = l.tax_code_id
    where l.invoice_id = inv and t.kind = 'output_vat') then
    raise exception '% is the percentage tax withheld from a non-VAT seller: this invoice has Output VAT (use WV010 or WV020)', vcode.code using errcode = '22023';
  end if;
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
  if wn > 0 then
    select sum((s ->> 'amount')::numeric(18, 2)) into v_wh from jsonb_array_elements(wrows) s;
  end if;
  v_wv := coalesce(nullif(p ->> 'vat_withheld', '')::numeric(18, 2), round((v_sub - v_bo) * coalesce(vcode.rate, 0), 2));
  if v_wh < 0 or v_wv < 0 then raise exception 'Tax withheld cannot be negative' using errcode = '22023'; end if;
  v_total := v_sub + v_tax - v_disc;
  if v_total <= 0 then raise exception 'The invoice total must be above zero' using errcode = '22023'; end if;
  v_due_amt := v_total - v_wh - v_wv;
  if v_due_amt < 0 then raise exception 'The tax withheld is more than the invoice total' using errcode = '22023'; end if;

  -- The withholding rows: one per ATC, or the single code's one row (also an amount
  -- withheld with no code chosen). The income payment of a single code is the invoice's
  -- BIR amount, as the returns took it before; a row of several defaults to amount / rate.
  v_pay := greatest(case v_kind when 'sales' then v_sub - v_bo - v_disc else v_sub - v_bo end, 0);
  delete from public.book_invoice_withholdings where invoice_id = inv;
  if wn > 0 then
    wn := 0;
    for x in select s from jsonb_array_elements(wrows) with ordinality t(s, o) order by o loop
      wn := wn + 1;
      select * into tc from public.tax_codes where id = wcodes[wn];
      wamt := (x ->> 'amount')::numeric(18, 2);
      wbase := coalesce(nullif(btrim(coalesce(x ->> 'base', '')), '')::numeric(18, 2),
                        case when tc.rate > 0 then round(wamt / tc.rate, 2) else v_pay end);
      insert into public.book_invoice_withholdings (client_id, invoice_id, n, tax_code_id, base, amount)
      values (p_client, inv, wn, tc.id, wbase, wamt);
    end loop;
    tc := null;
  elsif v_wh > 0 then
    insert into public.book_invoice_withholdings (client_id, invoice_id, n, tax_code_id, base, amount)
    values (p_client, inv, 1, wcode.id, v_pay, v_wh);
  end if;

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
-- 3. A document's withholding rows, in the register.
-- ---------------------------------------------------------------------------

alter table public.register_lines add column withholdings jsonb
  check (withholdings is null or (jsonb_typeof(withholdings) = 'array' and jsonb_array_length(withholdings) > 0));
comment on column public.register_lines.withholdings is
  'The document''s withholding rows when it has them (approved field withholding_lines): [{"atc": "WC158", "amount": 1000.00}, ...]; withholding is their sum and atc the first row''s. Null otherwise.';

/**
 * An approved document's withholding rows: the field withholding_lines, a JSON list (or
 * a string holding one) of {atc, amount}, as [{"atc": text, "amount": numeric}]; null
 * when absent or empty. A row without a valid ATC or an amount above zero is refused.
 */
create or replace function private.withholding_lines(f jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb := f -> 'withholding_lines';
  x jsonb;
  k integer := 0;
  amt numeric;
  out jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(v) = 'string' then
    if nullif(btrim(v #>> '{}'), '') is null then return null; end if;
    begin
      v := (v #>> '{}')::jsonb;
    exception when others then
      raise exception 'The withholding rows are not a list' using errcode = '22023';
    end;
  end if;
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'array' then raise exception 'The withholding rows are not a list' using errcode = '22023'; end if;
  for x in select s from jsonb_array_elements(v) with ordinality t(s, o) order by o loop
    k := k + 1;
    if jsonb_typeof(x) <> 'object' or upper(btrim(coalesce(x ->> 'atc', ''))) !~ '^[A-Z]{2}[0-9]{3}$' then
      raise exception 'Withholding row %: enter the ATC', k using errcode = '22023';
    end if;
    amt := private.register_amount(x ->> 'amount');
    if amt <= 0 then raise exception 'Withholding row %: enter the amount withheld, above zero', k using errcode = '22023'; end if;
    out := out || jsonb_build_object('atc', upper(btrim(x ->> 'atc')), 'amount', amt);
  end loop;
  return nullif(out, '[]'::jsonb);
end;
$$;
revoke execute on function private.withholding_lines(jsonb) from public, anon, authenticated;

/**
 * As in 20270125000001, and the document's withholding rows (withholding_lines, a JSON list
 * of {atc, amount}) kept in register_lines.withholdings; with them the withholding is
 * their sum (the approved withholding must agree) and the ATC the first row's.
 */
create or replace function private.sync_register_line(p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  f jsonb;
  v_kind text;
  v_date date;
  v_vatable numeric; v_exempt numeric; v_zero numeric; v_vat numeric; v_total numeric;
  v_wh numeric; v_wv numeric; v_other numeric; v_disc numeric;
  v_cap numeric; v_goods numeric; v_svc numeric;
  v_split boolean;
  v_account uuid;
  v_fs text;
  v_vat_reg boolean;
  v_slp text;
  v_pay uuid;
  v_other_acct uuid;
  v_wl jsonb;
  v_atc text;
begin
  select * into d from public.documents where id = p_document;
  select approved_fields into f from public.extractions where document_id = p_document;
  v_kind := case d.doc_type when 'sales_invoice' then 'sale' when 'purchase_receipt' then 'purchase'
                            when 'bir_2307_received' then 'cwt_received' when 'bir_2307_issued' then 'ewt_issued' end;
  if d.id is null or d.status <> 'posted' or f is null or v_kind is null then
    delete from public.register_lines where document_id = p_document;
    return;
  end if;

  begin
    v_date := nullif(f ->> 'date', '')::date;
  exception when others then
    v_date := null;
  end;
  v_vatable := private.register_amount(f ->> 'vatable');
  v_exempt := private.register_amount(f ->> 'vat_exempt');
  v_zero := private.register_amount(f ->> 'zero_rated');
  v_vat := private.register_amount(f ->> 'vat');
  v_total := private.register_amount(f ->> 'total');
  v_wh := private.register_amount(f ->> 'withholding');
  v_wv := private.register_amount(f ->> 'vat_withheld');
  v_other := private.register_amount(f ->> 'other_deduction');
  v_disc := private.register_amount(f ->> 'discount');
  v_atc := nullif(upper(btrim(f ->> 'atc')), '');

  -- Several withholding ATCs: the withholding is their sum and the ATC the first row's.
  v_wl := private.withholding_lines(f);
  if v_wl is not null then
    if v_wh <> 0 and abs((select sum((s ->> 'amount')::numeric) from jsonb_array_elements(v_wl) s) - v_wh) > 0.01 then
      raise exception 'The withholding rows (%) must add up to the tax withheld (%)',
        to_char((select sum((s ->> 'amount')::numeric) from jsonb_array_elements(v_wl) s), 'FM999,999,999,990.00'), to_char(v_wh, 'FM999,999,999,990.00')
        using errcode = '22023';
    end if;
    v_wh := (select sum((s ->> 'amount')::numeric) from jsonb_array_elements(v_wl) s);
    v_atc := v_wl -> 0 ->> 'atc';
  end if;

  -- The VATable amount by SLP category: purchases only.
  if v_kind = 'purchase' then
    v_cap := private.register_split_amount(f, 'vatable_capital');
    v_goods := private.register_split_amount(f, 'vatable_goods');
    v_svc := private.register_split_amount(f, 'vatable_services');
  end if;
  v_split := v_cap is not null or v_goods is not null or v_svc is not null;
  if v_split and abs(coalesce(v_cap, 0) + coalesce(v_goods, 0) + coalesce(v_svc, 0) - v_vatable) > 0.01 then
    raise exception 'The VATable amounts of capital goods, other goods and services (%) must add up to the VATable amount (%)',
      to_char(coalesce(v_cap, 0) + coalesce(v_goods, 0) + coalesce(v_svc, 0), 'FM999,999,999,990.00'), to_char(v_vatable, 'FM999,999,999,990.00')
      using errcode = '22023';
  end if;

  -- VAT-registered at the line's date: an open 2550Q obligation (as book_document).
  v_vat_reg := exists (
    select 1 from public.obligations o where o.client_id = d.client_id and o.form = '2550Q'
      and o.start_date <= coalesce(v_date, d.document_month) and (o.end_date is null or o.end_date >= coalesce(v_date, d.document_month))
  );

  -- The account title chosen on the document, else the one it would be booked to.
  v_account := coalesce(d.ledger_account_id, case when v_kind in ('sale', 'purchase') then private.document_account(d) end);
  select fs_line into v_fs from public.ledger_accounts where id = v_account;

  -- Where the money went or came from (Owner's decision 11: one Cash account in general
  -- bookkeeping; a cash or bank account of this client's chart when chosen), and the
  -- account an other deduction (bank or card charges) goes to.
  select a.id into v_pay from public.ledger_accounts a
  where a.client_id = d.client_id and a.active and a.control in ('cash', 'bank')
    and a.id::text = nullif(f ->> 'payment_account', '');
  select a.id into v_other_acct from public.ledger_accounts a
  where a.client_id = d.client_id and a.active and a.id::text = nullif(f ->> 'other_deduction_account', '');

  if v_split then
    -- The split decides: the one non-zero category, else none (the amounts carry them).
    v_slp := case
      when coalesce(v_cap, 0) <> 0 and coalesce(v_goods, 0) = 0 and coalesce(v_svc, 0) = 0 then 'capital_goods'
      when coalesce(v_cap, 0) = 0 and coalesce(v_goods, 0) <> 0 and coalesce(v_svc, 0) = 0 then 'other_goods'
      when coalesce(v_cap, 0) = 0 and coalesce(v_goods, 0) = 0 and coalesce(v_svc, 0) <> 0 then 'services'
      when coalesce(v_cap, 0) = 0 and coalesce(v_goods, 0) = 0 and coalesce(v_svc, 0) = 0 then
        case when v_zero > 0 then 'zero_rated' when v_exempt > 0 then 'exempt' end
    end;
  else
    v_slp := nullif(f ->> 'slp_category', '');
    if v_slp is not null and v_slp not in ('capital_goods', 'other_goods', 'services', 'zero_rated', 'exempt') then v_slp := null; end if;
    if v_kind = 'purchase' and v_slp is null then
      v_slp := case when v_fs = 'ppe' then 'capital_goods'
                    when v_vatable = 0 and v_zero > 0 then 'zero_rated'
                    when v_vatable = 0 and v_exempt > 0 then 'exempt' end;
    end if;
  end if;
  if v_kind <> 'purchase' then v_slp := null; end if;

  insert into public.register_lines as r (
    client_id, document_id, kind, source, month, line_date, reference, party_id, party_name, party_tin, party_address, terms,
    vatable, vat_exempt, zero_rated, vat, total, discount, vat_withheld, other_deduction, atc, withholding, net,
    account_id, slp_category, vat_registered, payment_account_id, other_account_id,
    vatable_capital, vatable_goods, vatable_services, withholdings
  ) values (
    d.client_id, d.id, v_kind, d.source, d.document_month, v_date, nullif(btrim(f ->> 'number'), ''),
    private.document_party(f ->> 'party_tin'), nullif(btrim(f ->> 'party_name'), ''), nullif(btrim(f ->> 'party_tin'), ''), nullif(btrim(f ->> 'party_address'), ''),
    case when f ->> 'payment_terms' = 'charge' then 'charge' else 'cash' end,
    v_vatable, v_exempt, v_zero, v_vat, v_total, v_disc, v_wv, v_other, v_atc, v_wh,
    -- As book_document: a missing total is the amounts plus VAT.
    case when v_kind in ('sale', 'purchase') then (case when v_total > 0 then v_total else v_vatable + v_exempt + v_zero + v_vat end) - v_wh - v_wv - v_other else 0 end,
    v_account, v_slp, v_vat_reg, v_pay, v_other_acct,
    v_cap, v_goods, v_svc, v_wl
  )
  on conflict (document_id) do update set
    kind = excluded.kind, source = excluded.source, month = excluded.month, line_date = excluded.line_date,
    reference = excluded.reference, party_id = excluded.party_id, party_name = excluded.party_name, party_tin = excluded.party_tin, party_address = excluded.party_address,
    terms = excluded.terms, vatable = excluded.vatable, vat_exempt = excluded.vat_exempt, zero_rated = excluded.zero_rated,
    vat = excluded.vat, total = excluded.total, discount = excluded.discount, vat_withheld = excluded.vat_withheld,
    other_deduction = excluded.other_deduction, atc = excluded.atc, withholding = excluded.withholding, net = excluded.net,
    account_id = excluded.account_id, slp_category = excluded.slp_category, vat_registered = excluded.vat_registered,
    payment_account_id = excluded.payment_account_id, other_account_id = excluded.other_account_id,
    vatable_capital = excluded.vatable_capital, vatable_goods = excluded.vatable_goods, vatable_services = excluded.vatable_services,
    withholdings = excluded.withholdings;
end;
$$;
revoke execute on function private.sync_register_line(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The invoice from a document.
-- ---------------------------------------------------------------------------

/**
 * As in 20270125000001, except that a non-VAT seller's tax withheld by a government
 * customer is suggested WB080 (kind govt_pt_withheld: the party's default of that kind,
 * else the active WB code), never WV010 / WV020.
 */
create or replace function private.document_tax_suggestion(
  p_client uuid, p_kind text, p_party uuid, p_vat_reg boolean, p_slp text,
  p_vatable numeric, p_vatable_capital numeric, p_vatable_goods numeric, p_vatable_services numeric,
  p_exempt numeric, p_zero numeric, p_vat numeric, p_total numeric, p_discount numeric,
  p_atc text, p_withholding numeric, p_vat_withheld numeric
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_total numeric := case when coalesce(p_total, 0) > 0 then p_total else coalesce(p_vatable, 0) + coalesce(p_exempt, 0) + coalesce(p_zero, 0) + coalesce(p_vat, 0) end;
  v_vat numeric := case when p_vat_reg then coalesce(p_vat, 0) else 0 end;
  v_disc numeric := case when p_kind = 'sale' then coalesce(p_discount, 0) else 0 end;
  v_net numeric;
  v_parts numeric := coalesce(p_vatable, 0) + coalesce(p_exempt, 0) + coalesce(p_zero, 0);
  v_split boolean := p_kind = 'purchase' and (p_vatable_capital is not null or p_vatable_goods is not null or p_vatable_services is not null);
  v_cap numeric := coalesce(p_vatable_capital, 0);
  v_goods numeric := coalesce(p_vatable_goods, 0);
  v_svc numeric := coalesce(p_vatable_services, 0);
  v_diff numeric;
  c12 text;
  cex text := case p_kind when 'sale' then 'VES' else 'VEP' end;
  czr text := case p_kind when 'sale' then 'ZRS' else 'ZRP' end;
  pd public.client_party_tax_codes;
  pdc public.tax_codes;
  raw jsonb := '[]'::jsonb;
  lines jsonb := '[]'::jsonb;
  x jsonb;
  lc public.tax_codes;
  v_atc text := nullif(upper(btrim(p_atc)), '');
  w uuid; w_src text;
  vw uuid; vw_src text;
begin
  v_net := v_total - v_vat + v_disc;
  c12 := case when p_kind = 'sale' then 'OVAT12'
              else case p_slp when 'capital_goods' then 'IVAT12-CG' when 'services' then 'IVAT12-S' else 'IVAT12-OG' end end;
  if p_party is not null then
    select * into pd from public.client_party_tax_codes where client_id = p_client and party_id = p_party and kind = p_kind;
    select * into pdc from public.tax_codes where id = pd.tax_code_id and active;
  end if;

  if not p_vat_reg then
    -- Non-VAT client: one line coded Non-VAT Sales / Non-VAT Purchases (no VAT is separated).
    raw := jsonb_build_array(jsonb_build_object('portion', 'total', 'amount', v_net, 'tax_amount', 0, 'code', case p_kind when 'sale' then 'NVS' else 'NVP' end));
  elsif v_parts = v_net and v_parts > 0 and not (coalesce(p_vatable, 0) = 0 and v_vat <> 0) then
    if coalesce(p_vatable, 0) <> 0 and v_split and v_cap + v_goods + v_svc <> 0 then
      -- One portion per category; the last non-zero one takes any centavo the categories
      -- are off the VATable amount (the register allows one), so the invoice is the document.
      v_diff := p_vatable - (v_cap + v_goods + v_svc);
      if v_svc <> 0 then v_svc := v_svc + v_diff; elsif v_goods <> 0 then v_goods := v_goods + v_diff; else v_cap := v_cap + v_diff; end if;
      raw := raw || coalesce((
        select jsonb_agg(jsonb_build_object('portion', s.portion, 'amount', s.amount, 'tax_amount', s.tax, 'code', s.code) order by s.n)
        from private.vat_by_category(v_vat, v_cap, v_goods, v_svc) s), '[]'::jsonb);
    elsif coalesce(p_vatable, 0) <> 0 then
      raw := raw || jsonb_build_object('portion', 'vatable', 'amount', p_vatable, 'tax_amount', v_vat, 'code', c12);
    end if;
    if coalesce(p_exempt, 0) <> 0 then raw := raw || jsonb_build_object('portion', 'vat_exempt', 'amount', p_exempt, 'tax_amount', 0, 'code', cex); end if;
    if coalesce(p_zero, 0) <> 0 then raw := raw || jsonb_build_object('portion', 'zero_rated', 'amount', p_zero, 'tax_amount', 0, 'code', czr); end if;
  else
    -- The parts do not add up to the total: one line at what is posted.
    raw := jsonb_build_array(jsonb_build_object('portion', 'total', 'amount', v_net, 'tax_amount', v_vat,
      'code', case when v_vat <> 0 then c12 when coalesce(p_zero, 0) > 0 and coalesce(p_exempt, 0) = 0 then czr else cex end));
  end if;

  for x in select * from jsonb_array_elements(raw) loop
    select * into lc from public.tax_codes where code = x ->> 'code' and active;
    if lc.id is not null and pdc.id is not null
       and ((pdc.rate > 0 and lc.rate > 0) or (pdc.rate = 0 and lc.rate = 0 and (pdc.kind = lc.kind or x ->> 'portion' = 'total')))
       -- A category's portion keeps its category: the party's 12% code only if it is of it.
       and (x ->> 'portion' not in ('vatable_capital', 'vatable_goods', 'vatable_services') or pdc.kind = lc.kind) then
      lines := lines || (x - 'code' || jsonb_build_object('tax_code_id', pdc.id, 'source', 'party'));
    else
      lines := lines || (x - 'code' || jsonb_build_object('tax_code_id', lc.id, 'source', case when lc.id is null then null else 'ocr' end));
    end if;
    lc := null;
  end loop;

  if coalesce(p_withholding, 0) > 0 then
    select id into w from public.tax_codes where id = pd.withholding_code_id and active and kind = 'withholding';
    if w is not null then w_src := 'party';
    else
      select id into w from public.tax_codes where code = v_atc and active and kind = 'withholding';
      if w is not null then w_src := 'ocr'; end if;
    end if;
  end if;
  if p_kind = 'sale' and coalesce(p_vat_withheld, 0) > 0 and not p_vat_reg then
    -- A non-VAT seller: the government withholds percentage tax (WB080), not VAT.
    select id into vw from public.tax_codes where id = pd.vat_withholding_code_id and active and kind = 'govt_pt_withheld';
    if vw is not null then vw_src := 'party';
    else
      select id into vw from public.tax_codes where kind = 'govt_pt_withheld' and active
        order by (code = v_atc) desc, (code = 'WB080') desc, sort_order, code limit 1;
      if vw is not null then vw_src := 'ocr'; end if;
    end if;
  elsif p_kind = 'sale' and coalesce(p_vat_withheld, 0) > 0 then
    select id into vw from public.tax_codes where id = pd.vat_withholding_code_id and active and kind = 'govt_vat_withheld';
    if vw is not null then vw_src := 'party';
    else
      select id into vw from public.tax_codes
        where kind = 'govt_vat_withheld' and active
          and code = case when v_atc ~ '^W[CI]158$' then 'WV010' when v_atc ~ '^W[CI]160$' then 'WV020' when v_atc ~ '^WV0[12]0$' then v_atc end;
      if vw is not null then vw_src := 'ocr'; end if;
    end if;
  end if;
  return jsonb_build_object('lines', lines, 'withholding_code_id', w, 'withholding_source', w_src,
                            'vat_withholding_code_id', vw, 'vat_withholding_source', vw_src);
end;
$$;

/**
 * As in 20270125000001, with several withholding ATCs: p_codes -> 'withholdings' (rows by
 * tax_code_id) passed through to the invoice, else the document's own withholding rows
 * (register_lines.withholdings, by ATC) when it has more than one, else the single code.
 * The rows must add up to the document's withholding.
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
  wl jsonb;
  wsum numeric;
  wbad boolean;
begin
  sug := private.document_tax_suggestion(d.client_id, r.kind, r.party_id, r.vat_registered, r.slp_category,
    r.vatable, r.vatable_capital, r.vatable_goods, r.vatable_services, r.vat_exempt, r.zero_rated, r.vat, r.total, r.discount, r.atc, r.withholding, r.vat_withheld);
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
        case x ->> 'portion' when 'vatable' then 'VATable' when 'vatable_capital' then 'VATable capital goods'
          when 'vatable_goods' then 'VATable other goods' when 'vatable_services' then 'VATable services' when 'vat_exempt' then 'VAT-exempt' when 'zero_rated' then 'zero-rated' else 'the total' end,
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

  -- Several withholding ATCs: p_codes.withholdings ({tax_code_id, amount, base?}) as the
  -- review form sends them; else, for a document with more than one withholding row, one
  -- row per ATC by its active withholding code; else the single code, as before.
  wl := case when jsonb_typeof(p_codes -> 'withholdings') = 'array' and jsonb_array_length(p_codes -> 'withholdings') > 0 then p_codes -> 'withholdings' end;
  if p_codes ? 'withholdings' and jsonb_typeof(p_codes -> 'withholdings') not in ('array', 'null') then
    raise exception 'The withholding rows must be a list' using errcode = '22023';
  end if;
  if wl is null and jsonb_typeof(r.withholdings) = 'array' and jsonb_array_length(r.withholdings) > 1 then
    wl := '[]'::jsonb;
    k := 0;
    for a in select s from jsonb_array_elements(r.withholdings) with ordinality t(s, o) order by o loop
      k := k + 1;
      select * into tc from public.tax_codes where atc = a ->> 'atc' and kind = 'withholding' and active
        order by (code = a ->> 'atc') desc, sort_order, code limit 1;
      if tc.id is null then
        raise exception 'Withholding row %: there is no active withholding tax code for ATC %', k, a ->> 'atc' using errcode = '22023';
      end if;
      wl := wl || jsonb_build_object('tax_code_id', tc.id, 'amount', a ->> 'amount');
      tc := null;
    end loop;
  end if;
  if wl is not null then
    select bool_or(jsonb_typeof(s) <> 'object' or coalesce(s ->> 'amount', '') !~ '^\s*[0-9]+(\.[0-9]+)?\s*$'),
           sum(case when jsonb_typeof(s) = 'object' and coalesce(s ->> 'amount', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' then (s ->> 'amount')::numeric(18, 2) end)
      into wbad, wsum
      from jsonb_array_elements(wl) s;
    -- Bad rows are refused, row by row, by book_write_invoice.
    if not wbad and wsum is distinct from coalesce(r.withholding, 0) then
      raise exception 'The withholding rows add up to %, but the document shows % withheld',
        to_char(wsum, 'FM999,999,999,990.00'), to_char(coalesce(r.withholding, 0), 'FM999,999,999,990.00') using errcode = '22023';
    end if;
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
    'withholdings', wl,
    'vat_withholding_code_id', case when r.kind = 'sale' then vw end,
    'vat_withheld', case when r.kind = 'sale' then r.vat_withheld else 0 end,
    'discount', case when r.kind = 'sale' then r.discount else 0 end,
    'lines', lines);
end;
$$;
revoke execute on function private.document_invoice_payload(public.documents, public.register_lines, uuid, jsonb) from public, anon, authenticated;

/**
 * As in 20270124000001, except that a document posted with several withholding ATCs
 * leaves the party's default withholding code as it was.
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
      -- Nor does one with several ATCs (no single code to remember).
      withholding_code_id = case when inv.withholding > 0
                                  and (select count(*) from public.book_invoice_withholdings x where x.invoice_id = inv.id) <= 1
                                 then excluded.withholding_code_id else t.withholding_code_id end,
      vat_withholding_code_id = case when inv.vat_withheld > 0 then excluded.vat_withholding_code_id else t.vat_withholding_code_id end,
      updated_by = auth.uid(), updated_at = now();
  end if;
  return jsonb_build_object('invoice_id', inv.id, 'settlement_id', s);
end;
$$;
revoke execute on function private.document_to_books(uuid, uuid, uuid, uuid, jsonb, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The returns, lists and 2307s from the Books, by withholding row.
-- ---------------------------------------------------------------------------

/**
 * As in 20270124000001, with each withholding row of an invoice its own 2307 row: the
 * row's ATC and code, its income payment (base) as total and its tax withheld. An invoice
 * with one code is one row, as before.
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
  -- CWT the customer withheld: one row per withholding row (ATC) of the Sales Invoice, its
  -- income payment and tax withheld. A code chosen with nothing withheld has no row: the
  -- invoice's own figures, as before.
  select i.id, 'bir_2307_received', date_trunc('month', i.issue_date)::date, i.issue_date, i.reference, i.party_id, i.party_name, i.party_tin,
         null, 0, 0, 0, 0, 0, coalesce(x.base, (i.subtotal - i.books_only - i.discount))::numeric(18, 2), w.atc, w.code, coalesce(x.amount, i.withholding), 0,
         i.cwt_document_id is not null, i.cwt_followed_up_at, i.document_id, i.cwt_document_id
  from inv i
  left join public.book_invoice_withholdings x on x.invoice_id = i.id
  left join public.tax_codes w on w.id = case when x.id is null then i.withholding_code_id else x.tax_code_id end
  where i.kind = 'sales' and (x.id is not null or i.withholding_code_id is not null)
  union all
  -- VAT withheld by a government customer (WV010 / WV020), or a non-VAT seller's
  -- percentage tax withheld (WB080): its ATC tells the return.
  select i.id, 'bir_2307_received', date_trunc('month', i.issue_date)::date, i.issue_date, i.reference, i.party_id, i.party_name, i.party_tin,
         null, 0, 0, 0, 0, 0, (i.subtotal - i.books_only)::numeric(18, 2), v.atc, v.code, i.vat_withheld, 0,
         i.cwt_document_id is not null, i.cwt_followed_up_at, i.document_id, i.cwt_document_id
  from inv i left join public.tax_codes v on v.id = i.vat_withholding_code_id
  where i.kind = 'sales' and (i.vat_withheld > 0 or i.vat_withholding_code_id is not null)
  union all
  -- EWT the client withheld: one row per withholding row (ATC) of the Purchase Invoice.
  select i.id, 'bir_2307_issued', date_trunc('month', i.issue_date)::date, i.issue_date, i.reference, i.party_id, i.party_name, i.party_tin,
         null, 0, 0, 0, 0, 0, coalesce(x.base, (i.subtotal - i.books_only))::numeric(18, 2), w.atc, w.code, coalesce(x.amount, i.withholding), 0,
         null, null, i.document_id, null
  from inv i
  left join public.book_invoice_withholdings x on x.invoice_id = i.id
  left join public.tax_codes w on w.id = case when x.id is null then i.withholding_code_id else x.tax_code_id end
  where i.kind = 'purchase' and (x.id is not null or i.withholding_code_id is not null)
  order by 3, 4, 1, 2, 16;
end;
$$;
revoke execute on function private.books_sources(uuid, date, date) from public, anon, authenticated;

/**
 * As in 20270124000001, with one row per withholding row (ATC) of a Purchase Invoice:
 * 'line' (the row's number on the invoice), its ATC and code, its income payment and tax
 * withheld. An invoice with one code is one row, as before.
 */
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
    -- One row per withholding row (ATC) of the invoice.
    select i.*, coalesce(x.n, 1) as wh_n, coalesce(x.base, (i.subtotal - i.books_only))::numeric(18, 2) as wh_base,
           coalesce(x.amount, i.withholding) as wh_amount,
           w.atc, w.code as tax_code, w.name as tax_code_name, w.rate as tax_code_rate
    from public.book_invoices i
    join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
    left join public.book_invoice_withholdings x on x.invoice_id = i.id
    left join public.tax_codes w on w.id = case when x.id is null then i.withholding_code_id else x.tax_code_id end
    join months m on m.month = date_trunc('month', i.issue_date)::date
    where i.client_id = p_client and i.kind = 'purchase' and i.voided_at is null
      and i.issue_date between p_from and p_to
      and (x.id is not null or i.withholding_code_id is not null)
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
        'line', i.wh_n, 'income_payment', i.wh_base::text, 'withholding', i.wh_amount::text,
        'payee', case when p.id is null then null else jsonb_build_object(
          'tin', p.tin, 'branch_code', p.branch_code, 'kind', p.kind, 'name', p.display_name,
          'registered_address', p.registered_address, 'zip_code', p.zip_code) end
      ) order by i.issue_date, i.reference, i.id, i.wh_n)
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

create or replace function private.filing_item_rows(p_filing uuid)
returns table (book_invoice_id uuid, payroll_entry_id uuid, month date, base numeric, tax numeric, atc text, fingerprint text)
language sql stable security definer set search_path = '' as $$
  -- With several ATCs the rows are in the fingerprint (null, so left out, for one code:
  -- the fingerprints of returns already worked out stay as they were).
  select i.id, null::uuid, date_trunc('month', i.issue_date)::date, i.subtotal, i.withholding, coalesce(w.atc, wr.atcs),
         md5(concat_ws('|', i.issue_date, i.subtotal, i.withholding, coalesce(i.withholding_code_id::text, ''), coalesce(i.party_id::text, i.party_name), wr.rows))
  from public.filing_instances f
  join public.book_invoices i on i.client_id = f.client_id and i.kind = 'purchase' and i.voided_at is null
    and (i.withholding > 0 or i.withholding_code_id is not null) and i.issue_date between f.period_start and f.period_end
  join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
  left join public.tax_codes w on w.id = i.withholding_code_id
  left join lateral (
    select case when count(*) > 1 then string_agg(coalesce(t.atc, '-'), ', ' order by x.n) end as atcs,
           case when count(*) > 1 then string_agg(concat_ws(':', x.tax_code_id::text, x.base::text, x.amount::text), ',' order by x.n) end as rows
    from public.book_invoice_withholdings x left join public.tax_codes t on t.id = x.tax_code_id
    where x.invoice_id = i.id
  ) wr on true
  where f.id = p_filing and f.form in ('0619-E', '1601-EQ')
  union all
  select null::uuid, e.id, e.pay_month, e.taxable_compensation,
         coalesce(sum(l.amount) filter (where it.bir_category = 'withholding_tax'), 0) + e.adjustment, null::text,
         md5(concat_ws('|', e.pay_month, coalesce(e.pay_period_end::text, ''), e.taxable_compensation, e.adjustment,
                       coalesce(string_agg(l.item_id::text || ':' || l.amount::text, ',' order by l.item_id), '')))
  from public.filing_instances f
  join public.payroll_entries e on e.client_id = f.client_id and e.pay_month between date_trunc('month', f.period_start)::date and f.period_end
  left join public.payroll_entry_lines l on l.entry_id = e.id
  left join public.payroll_items it on it.id = l.item_id
  where f.id = p_filing and f.form = '1601-C'
  group by e.id
$$;

-- ---------------------------------------------------------------------------
-- 6. A customer's 2307 and its invoices, by any of their ATCs.
-- ---------------------------------------------------------------------------

/**
 * As in 20261211000002, with several ATCs on either side: an invoice is a match when one
 * of its withholding rows' ATCs is one of the 2307's (its withholding_lines, else its
 * ATC), or either side has none. The amounts are the totals, as before.
 */
create or replace function private.mark_cwt_supported(p_document uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  f jsonb;
  v_party uuid;
  v_tin text;
  v_atcs text[];
  v_amount numeric;
  v_date date;
  q date;
  picked uuid[];
  r record;
  run numeric := 0;
begin
  select * into d from public.documents where id = p_document;
  select approved_fields into f from public.extractions where document_id = p_document;
  update public.book_invoices set cwt_document_id = null, cwt_supported_at = null where cwt_document_id = p_document;
  if d.id is null or d.doc_type <> 'bir_2307_received' or d.status <> 'posted' or f is null then return 0; end if;
  v_party := private.document_party(f ->> 'party_tin');
  v_tin := case when f ->> 'party_tin' ~ '^\d{3}-\d{3}-\d{3}' then substr(f ->> 'party_tin', 1, 11) end;
  if v_party is null and v_tin is null then return 0; end if;
  -- The 2307's ATCs: its withholding rows, else its one ATC.
  v_atcs := coalesce(
    (select array_agg(s ->> 'atc') from jsonb_array_elements(private.withholding_lines(f)) s),
    case when nullif(upper(btrim(f ->> 'atc')), '') is not null then array[upper(btrim(f ->> 'atc'))] end);
  v_amount := private.register_amount(f ->> 'withholding');
  begin
    v_date := coalesce(nullif(f ->> 'date', '')::date, d.document_month);
  exception when others then
    v_date := d.document_month;
  end;
  if v_amount <= 0 then return 0; end if;

  foreach q in array array[date_trunc('quarter', v_date)::date, (date_trunc('quarter', v_date) - interval '3 months')::date] loop
    -- The invoice whose CWT is exactly the 2307's amount.
    select array[i.id] into picked
    from public.book_invoices i
    where i.client_id = d.client_id and i.kind = 'sales' and i.voided_at is null and i.withholding > 0 and i.cwt_document_id is null
      and (i.party_id = v_party or (i.party_id is null and v_tin is not null and substr(i.party_tin, 1, 11) = v_tin))
      and date_trunc('quarter', i.issue_date)::date = q
      and (v_atcs is null or cardinality(private.invoice_atcs(i.id)) = 0 or private.invoice_atcs(i.id) && v_atcs)
      and i.withholding = v_amount
    order by i.issue_date, i.created_at limit 1;
    if picked is null then
      picked := '{}';
      for r in
        select i.id, i.withholding
        from public.book_invoices i
        where i.client_id = d.client_id and i.kind = 'sales' and i.voided_at is null and i.withholding > 0 and i.cwt_document_id is null
          and (i.party_id = v_party or (i.party_id is null and v_tin is not null and substr(i.party_tin, 1, 11) = v_tin))
          and date_trunc('quarter', i.issue_date)::date = q
          and (v_atcs is null or cardinality(private.invoice_atcs(i.id)) = 0 or private.invoice_atcs(i.id) && v_atcs)
        order by i.issue_date, i.created_at
      loop
        exit when run + r.withholding > v_amount;
        picked := picked || r.id;
        run := run + r.withholding;
      end loop;
    end if;
    if cardinality(picked) > 0 then
      update public.book_invoices set cwt_document_id = p_document, cwt_supported_at = now() where id = any (picked);
      return cardinality(picked);
    end if;
    picked := null;
    run := 0;
  end loop;
  return 0;
end;
$$;
revoke execute on function private.mark_cwt_supported(uuid) from public, anon, authenticated;

/** As in 20261217000001, with an invoice's ATCs (joined by ", " when it has several) and its withholding rows. */
create or replace function public.cwt_2307_tracker(p_client uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff boolean := private.is_staff() and private.can_access_client(p_client);
  result jsonb;
begin
  if not v_staff and not private.is_client_user(p_client) then
    raise exception 'The 2307 tracker of this client is not available.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Choose a period of at most a year' using errcode = '22023';
  end if;

  with months as (
    select g::date as month, private.books_locked_by(p_client, g::date) is not null as locked
    from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') g
  ),
  inv as (
    select i.*, coalesce(w.atc, nullif(array_to_string(private.invoice_atcs(i.id), ', '), '')) as atc, m.locked
    from public.book_invoices i
    join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
    left join public.tax_codes w on w.id = i.withholding_code_id
    join months m on m.month = date_trunc('month', i.issue_date)::date
    where i.client_id = p_client and i.kind = 'sales' and i.voided_at is null and i.withholding > 0
      and i.issue_date between p_from and p_to
      and (v_staff or m.locked)
  ),
  docs as (
    select d.id, d.status, d.file_name, d.document_month, d.created_at,
           e.approved_at is not null as approved,
           coalesce(e.approved_fields, e.fields, '{}'::jsonb) as f
    from public.documents d
    left join public.extractions e on e.document_id = d.id
    where d.client_id = p_client and d.doc_type = 'bir_2307_received' and d.status in ('received', 'under_review', 'posted')
  ),
  docs_in as (
    select x.*, coalesce(private.cwt_date(x.f ->> 'date'), x.document_month) as on_date
    from docs x
  )
  select jsonb_build_object(
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m.month, 'locked', m.locked) order by m.month) from months m), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice_id', i.id, 'issue_date', i.issue_date, 'reference', i.reference,
        'party_key', private.cwt_party_key(i.party_id, i.party_tin, i.party_name),
        'party_name', i.party_name, 'party_tin', i.party_tin, 'atc', i.atc,
        'withholding', i.withholding::text, 'document_id', i.cwt_document_id,
        'withholdings', (select coalesce(jsonb_agg(jsonb_build_object('atc', t.atc, 'tax_code', t.code, 'base', x.base::text, 'amount', x.amount::text) order by x.n), '[]'::jsonb)
                         from public.book_invoice_withholdings x left join public.tax_codes t on t.id = x.tax_code_id where x.invoice_id = i.id),
        'followed_up_at', i.cwt_followed_up_at, 'follow_up_note', i.cwt_follow_up_note,
        'claim', i.cwt_claim, 'locked', i.locked
      ) order by i.issue_date, i.reference, i.id)
      from inv i), '[]'::jsonb),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'document_id', x.id, 'status', x.status, 'approved', x.approved, 'file_name', x.file_name,
        'date', x.on_date, 'number', x.f ->> 'number',
        'party_key', private.cwt_party_key(private.document_party(x.f ->> 'party_tin'), x.f ->> 'party_tin', x.f ->> 'party_name'),
        'party_name', x.f ->> 'party_name', 'party_tin', x.f ->> 'party_tin',
        'atc', nullif(upper(btrim(coalesce(x.f ->> 'atc', ''))), ''),
        'withholding', private.register_amount(x.f ->> 'withholding')::text,
        'created_at', x.created_at
      ) order by x.on_date, x.created_at)
      from docs_in x
      where x.on_date between p_from and p_to
         or exists (select 1 from inv i where i.cwt_document_id = x.id)), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

/** As in 20261210000002, with an invoice's ATCs joined by ", " when it has several. */
create or replace function public.missing_2307s(p_client uuid)
returns table (invoice_id uuid, issue_date date, reference text, party_name text, atc text, withholding numeric, followed_up_at timestamptz,
               claim text, decided_at timestamptz, closed boolean, year_end date, year_ended boolean)
language sql stable security definer set search_path = '' as $$
  select i.id, i.issue_date, i.reference, i.party_name, coalesce(w.atc, nullif(array_to_string(private.invoice_atcs(i.id), ', '), '')), i.withholding, i.cwt_followed_up_at,
         i.cwt_claim, i.cwt_claim_decided_at, private.annual_itr_filed(i.client_id, i.issue_date), ye.d,
         ye.d < (now() at time zone 'Asia/Manila')::date
  from public.book_invoices i
  join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
  cross join lateral (select private.taxable_year_end(i.client_id, i.issue_date) as d) ye
  left join public.tax_codes w on w.id = i.withholding_code_id
  where i.client_id = p_client and i.kind = 'sales' and i.withholding > 0 and i.voided_at is null and i.cwt_document_id is null
    and private.books_locked_by(i.client_id, i.issue_date) is not null
    and (private.is_client_user(p_client) or (private.is_staff() and private.can_access_client(p_client)))
  order by i.issue_date, i.reference
$$;
