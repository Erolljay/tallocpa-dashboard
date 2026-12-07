-- One purchase receipt, several SLP categories (Owner-approved).
--
-- A supplier's receipt often mixes categories: a hardware store's bill for a machine
-- (capital goods), supplies (other goods) and the installation (services). Until now a
-- document had one slp_category, so the whole VATable amount went to one category of
-- the SLP and the 2550Q. The review form now sends, for a purchase, the VATable amount of
-- each category, net of VAT (approved fields, strings like "1000.00"):
--
--   vatable_capital, vatable_goods, vatable_services
--
-- with vatable = their sum, vat = the document's VAT and slp_category = the category
-- when exactly one is non-zero (else null). Documents without these keys behave exactly
-- as before (vatable + slp_category).
--
-- VAT per category is not stored: wherever it is needed it is the document's VAT shared
-- in proportion to the categories' net amounts, rounded to the centavo, the last non-zero
-- category (capital, goods, services order) taking the rounding so the parts are exactly
-- the VAT (private.vat_by_category).
--
-- 1. register_lines.vatable_capital / vatable_goods / vatable_services: filled by the
--    register sync from those keys (null when a key is absent; only on purchases), and
--    adding up to vatable (to the centavo, give or take one).
-- 2. document_tax_suggestion takes the three amounts. A VAT-registered purchase with any
--    of them, whose parts tie as before, is suggested one portion per non-zero category
--    (vatable_capital IVAT12-CG, vatable_goods IVAT12-OG, vatable_services IVAT12-S, the
--    VAT prorated) instead of the one vatable portion. A party's default 12% code takes
--    a category's portion only when it is of that category: a party default must not
--    fold the categories back into one. The old 14-argument overload is dropped and
--    every caller passes the split: document_invoice_payload, pending_document_tax_codes,
--    repost_register_cash_invoices.
-- 3. document_invoice_payload: p_codes.lines overrides and p_codes.allocations (20270124000001)
--    work on the new portions as on vatable (they are matched by portion name; a portion's
--    rows share its VAT in proportion, the last taking the rounding).
--
-- The returns from the Books need no change: private.books_sources already gives a
-- purchase one row per invoice and tax-code kind (input_vat_capital / _goods / _services),
-- each with its own slp_category, vatable and vat, so an invoice with lines of several
-- categories already reports each one. The returns from documents read the three new
-- register_lines columns directly.
--
-- AI employees: no new policy. register_lines is read as before (new readable columns).

-- ---------------------------------------------------------------------------
-- 1. The register line keeps each category.
-- ---------------------------------------------------------------------------

alter table public.register_lines
  add column vatable_capital numeric(18, 2),
  add column vatable_goods numeric(18, 2),
  add column vatable_services numeric(18, 2),
  add constraint register_lines_vatable_split_check check (
    (vatable_capital is null and vatable_goods is null and vatable_services is null)
    or abs(coalesce(vatable_capital, 0) + coalesce(vatable_goods, 0) + coalesce(vatable_services, 0) - coalesce(vatable, 0)) <= 0.01
  );
comment on column public.register_lines.vatable_capital is
  'Purchases: the VATable amount (net of VAT) of capital goods, when the document splits its VATable amount by SLP category; null otherwise.';
comment on column public.register_lines.vatable_goods is
  'Purchases: the VATable amount (net of VAT) of other goods, when the document splits its VATable amount by SLP category; null otherwise.';
comment on column public.register_lines.vatable_services is
  'Purchases: the VATable amount (net of VAT) of services, when the document splits its VATable amount by SLP category; null otherwise.';

/** An approved field's amount ("1000.00" → 1000.00), or null when the key is absent or blank. */
create or replace function private.register_split_amount(f jsonb, k text) returns numeric
language sql immutable set search_path = '' as $$
  select case when nullif(btrim(coalesce(f ->> k, '')), '') is null then null else private.register_amount(f ->> k) end
$$;
revoke execute on function private.register_split_amount(jsonb, text) from public, anon, authenticated;

/**
 * A purchase's VAT shared across its SLP categories in proportion to their net amounts,
 * rounded to the centavo; the last non-zero category takes the rounding, so the parts add
 * up to exactly p_vat. One row per non-zero category, in the order capital goods, other
 * goods, services.
 */
create or replace function private.vat_by_category(p_vat numeric, p_capital numeric, p_goods numeric, p_services numeric)
returns table (n integer, portion text, slp_category text, code text, amount numeric, tax numeric)
language plpgsql immutable set search_path = '' as $$
declare
  v_sum numeric := coalesce(p_capital, 0) + coalesce(p_goods, 0) + coalesce(p_services, 0);
  v_left numeric := coalesce(p_vat, 0);
  v_last integer;
  c record;
begin
  if v_sum = 0 then return; end if;
  select max(x.i) into v_last
    from (values (1, p_capital), (2, p_goods), (3, p_services)) x(i, a) where coalesce(x.a, 0) <> 0;
  for c in
    select * from (values
      (1, 'vatable_capital', 'capital_goods', 'IVAT12-CG', coalesce(p_capital, 0)),
      (2, 'vatable_goods', 'other_goods', 'IVAT12-OG', coalesce(p_goods, 0)),
      (3, 'vatable_services', 'services', 'IVAT12-S', coalesce(p_services, 0))
    ) x(i, portion, slp, code, amount)
    where x.amount <> 0 order by x.i
  loop
    n := c.i;
    portion := c.portion;
    slp_category := c.slp;
    code := c.code;
    amount := c.amount;
    tax := case when c.i = v_last then v_left else round(coalesce(p_vat, 0) * c.amount / v_sum, 2) end;
    v_left := v_left - tax;
    return next;
  end loop;
end;
$$;
revoke execute on function private.vat_by_category(numeric, numeric, numeric, numeric) from public, anon, authenticated;

/**
 * As in 20261125000007, and for a purchase the VATable amount of each SLP category
 * (vatable_capital / vatable_goods / vatable_services). With any of them the category is
 * the one non-zero category, else none (a mixed receipt has no single category); the
 * amounts must add up to the VATable amount.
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
    vatable_capital, vatable_goods, vatable_services
  ) values (
    d.client_id, d.id, v_kind, d.source, d.document_month, v_date, nullif(btrim(f ->> 'number'), ''),
    private.document_party(f ->> 'party_tin'), nullif(btrim(f ->> 'party_name'), ''), nullif(btrim(f ->> 'party_tin'), ''), nullif(btrim(f ->> 'party_address'), ''),
    case when f ->> 'payment_terms' = 'charge' then 'charge' else 'cash' end,
    v_vatable, v_exempt, v_zero, v_vat, v_total, v_disc, v_wv, v_other, nullif(upper(btrim(f ->> 'atc')), ''), v_wh,
    -- As book_document: a missing total is the amounts plus VAT.
    case when v_kind in ('sale', 'purchase') then (case when v_total > 0 then v_total else v_vatable + v_exempt + v_zero + v_vat end) - v_wh - v_wv - v_other else 0 end,
    v_account, v_slp, v_vat_reg, v_pay, v_other_acct,
    v_cap, v_goods, v_svc
  )
  on conflict (document_id) do update set
    kind = excluded.kind, source = excluded.source, month = excluded.month, line_date = excluded.line_date,
    reference = excluded.reference, party_id = excluded.party_id, party_name = excluded.party_name, party_tin = excluded.party_tin, party_address = excluded.party_address,
    terms = excluded.terms, vatable = excluded.vatable, vat_exempt = excluded.vat_exempt, zero_rated = excluded.zero_rated,
    vat = excluded.vat, total = excluded.total, discount = excluded.discount, vat_withheld = excluded.vat_withheld,
    other_deduction = excluded.other_deduction, atc = excluded.atc, withholding = excluded.withholding, net = excluded.net,
    account_id = excluded.account_id, slp_category = excluded.slp_category, vat_registered = excluded.vat_registered,
    payment_account_id = excluded.payment_account_id, other_account_id = excluded.other_account_id,
    vatable_capital = excluded.vatable_capital, vatable_goods = excluded.vatable_goods, vatable_services = excluded.vatable_services;
end;
$$;
revoke execute on function private.sync_register_line(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The tax-code suggestion, one portion per category.
-- ---------------------------------------------------------------------------

-- The new signature adds the three amounts after p_vatable, with no defaults: a caller
-- left on the old argument list fails at once instead of silently losing the split.
drop function private.document_tax_suggestion(uuid, text, uuid, boolean, text, numeric, numeric, numeric, numeric, numeric, numeric, text, numeric, numeric);

/**
 * As in 20261126000008, with p_vatable_capital / p_vatable_goods / p_vatable_services
 * (null for a document without the split). A VAT-registered purchase with any of them,
 * whose parts tie, gets one portion per non-zero category (vatable_capital IVAT12-CG,
 * vatable_goods IVAT12-OG, vatable_services IVAT12-S; VAT by private.vat_by_category)
 * instead of the vatable portion; the last non-zero category takes any centavo between
 * the categories and the VATable amount, so the portions are exactly the document's.
 */
create function private.document_tax_suggestion(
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
  if p_kind = 'sale' and coalesce(p_vat_withheld, 0) > 0 then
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
revoke execute on function private.document_tax_suggestion(uuid, text, uuid, boolean, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, text, numeric, numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Callers of the suggestion pass the split.
-- ---------------------------------------------------------------------------

/** As in 20261126000004, with the approved (else read) fields' split for a purchase. */
create or replace function public.pending_document_tax_codes(p_client uuid)
returns table (document_id uuid, lines jsonb, withholding_code_id uuid, withholding_source text, vat_withholding_code_id uuid, vat_withholding_source text)
language plpgsql stable security definer set search_path = '' as $$
declare
  d public.documents;
  f jsonb;
  v_kind text;
  v_date date;
  v_slp text;
  v_acc uuid;
  sug jsonb;
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'You cannot see this client' using errcode = '42501';
  end if;
  for d in select * from public.documents x
           where x.client_id = p_client and x.status in ('received', 'under_review') and x.doc_type in ('sales_invoice', 'purchase_receipt')
           order by x.created_at loop
    select coalesce(e.approved_fields, e.fields) into f from public.extractions e where e.document_id = d.id;
    f := coalesce(f, '{}'::jsonb);
    v_kind := case d.doc_type when 'sales_invoice' then 'sale' else 'purchase' end;
    begin
      v_date := coalesce(nullif(f ->> 'date', '')::date, d.document_month);
    exception when others then
      v_date := d.document_month;
    end;
    v_slp := nullif(f ->> 'slp_category', '');
    if v_kind = 'purchase' and v_slp is null then
      v_acc := coalesce(d.ledger_account_id, private.document_account(d));
      if (select fs_line from public.ledger_accounts where id = v_acc) = 'ppe' then v_slp := 'capital_goods'; end if;
    end if;
    sug := private.document_tax_suggestion(
      d.client_id, v_kind, private.document_party(coalesce(f ->> 'party_tin', '')),
      exists (select 1 from public.obligations o where o.client_id = d.client_id and o.form = '2550Q'
                and o.start_date <= v_date and (o.end_date is null or o.end_date >= v_date)),
      v_slp,
      private.register_amount(f ->> 'vatable'),
      case when v_kind = 'purchase' then private.register_split_amount(f, 'vatable_capital') end,
      case when v_kind = 'purchase' then private.register_split_amount(f, 'vatable_goods') end,
      case when v_kind = 'purchase' then private.register_split_amount(f, 'vatable_services') end,
      private.register_amount(f ->> 'vat_exempt'), private.register_amount(f ->> 'zero_rated'),
      private.register_amount(f ->> 'vat'), private.register_amount(f ->> 'total'), private.register_amount(f ->> 'discount'),
      f ->> 'atc', private.register_amount(f ->> 'withholding'), private.register_amount(f ->> 'vat_withheld'));
    document_id := d.id;
    lines := sug -> 'lines';
    withholding_code_id := nullif(sug ->> 'withholding_code_id', '')::uuid;
    withholding_source := sug ->> 'withholding_source';
    vat_withholding_code_id := nullif(sug ->> 'vat_withholding_code_id', '')::uuid;
    vat_withholding_source := sug ->> 'vat_withholding_source';
    return next;
  end loop;
end;
$$;
revoke execute on function public.pending_document_tax_codes(uuid) from public, anon;
grant execute on function public.pending_document_tax_codes(uuid) to authenticated;


/**
 * As in 20261230000001, with the register line's split: the same portions the document
 * is posted in (one per category for a receipt that mixes them).
 */
create or replace function public.repost_register_cash_invoices(p_client uuid)
returns table (invoice_id uuid, kind text, reference text, issue_date date, outcome text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  inv public.book_invoices;
  acc uuid;
  cash uuid;
  codes jsonb;
  sug jsonb;
  r public.register_lines;
  d public.documents;
  posted jsonb;
begin
  if not private.can_access_client(p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can post to its books' using errcode = '42501';
  end if;
  for inv in
    select i.* from public.book_invoices i
    where i.client_id = p_client and i.legacy and i.voided_at is null and i.document_id is not null
      -- Cash: the old entry was also the receipt or payment.
      and exists (select 1 from public.book_settlements s where s.journal_entry_id = i.journal_entry_id and s.voided_at is null)
    order by i.issue_date, i.created_at
  loop
    invoice_id := inv.id;
    kind := inv.kind;
    reference := inv.reference;
    issue_date := inv.issue_date;
    begin
      select * into d from public.documents where id = inv.document_id;
      select * into r from public.register_lines where document_id = inv.document_id;
      select l.account_id into acc from public.book_invoice_lines l where l.invoice_id = inv.id order by l.line_no limit 1;
      select l.account_id into cash from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id
        where l.entry_id = inv.journal_entry_id and a.control in ('cash', 'bank') order by l.line_no limit 1;
      -- The same tax codes, line for line, on the portions the document is posted in.
      sug := private.document_tax_suggestion(d.client_id, r.kind, r.party_id, r.vat_registered, r.slp_category,
        r.vatable, r.vatable_capital, r.vatable_goods, r.vatable_services, r.vat_exempt, r.zero_rated, r.vat, r.total, r.discount, r.atc, r.withholding, r.vat_withheld);
      select jsonb_build_object(
          'lines', coalesce(jsonb_agg(jsonb_build_object('portion', s.x ->> 'portion', 'tax_code_id', l.tax_code_id) order by s.n), '[]'::jsonb),
          'withholding_code_id', inv.withholding_code_id,
          'vat_withholding_code_id', inv.vat_withholding_code_id)
        into codes
        from jsonb_array_elements(sug -> 'lines') with ordinality s(x, n)
        join lateral (select tax_code_id from public.book_invoice_lines where invoice_id = inv.id order by line_no offset s.n - 1 limit 1) l on true;

      perform private.book_void_invoice(inv.id, 'Moved to the ' || case inv.kind when 'sales' then 'Sales Journal with its Receipt' else 'Purchase Journal with its Payment' end);
      posted := private.document_to_books(inv.document_id, acc, cash, null, codes, false);
      outcome := 'moved';
    exception when others then
      outcome := 'skipped: ' || sqlerrm;
    end;
    return next;
  end loop;
end;
$$;
revoke execute on function public.repost_register_cash_invoices(uuid) from public, anon;
grant execute on function public.repost_register_cash_invoices(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The invoice from a document: the category portions take rows and overrides as
--    vatable does (both are matched by portion name).
-- ---------------------------------------------------------------------------

/**
 * As in 20270124000001, with the register line's split passed to the suggestion, so a
 * receipt that mixes categories is one line per category (vatable_capital, vatable_goods,
 * vatable_services), each splittable across account titles by p_codes.allocations rows
 * of that portion, its VAT shared in proportion and summing exactly.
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
