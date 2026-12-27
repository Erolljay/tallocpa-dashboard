-- Foreign digital services in the Books, and the 1600-VT (Owner's request, 27 December 2026).
--
-- Google, Zoom, Canva and the like bill in dollars. Staff enter, on the invoice's own page,
-- the currency, its net and VAT, who accounts for the VAT, and the pesos the card took (or
-- that day's rate). The invoice is an ordinary Inbox document, so it can come in any way:
-- portal, Telegram, email or staff upload.
--
--   The peso figures become the document's figures to approve, so it goes to the Books and the
--   SLP as a purchase of services like any other. The foreign side stays behind it
--   (foreign_services). The SLP and its DAT file do not change.
--
--   When the supplier charged no VAT, the client withholds the 12% (Tax Code Sec. 114(D), RA
--   12023; RR 3-2025 Sec. 6(B)(1); RMC 47-2025 Q18: VAT-registered or not). The Books then
--   owe it to the BIR, not to the supplier:
--       Dr expense (and Input VAT when claimed)   Cr Accounts Payable        net + VAT
--       Dr Accounts Payable  net + VAT            Cr the card or bank        net
--                                                 Cr VAT Withheld Payable    VAT
--   This is the existing cash purchase with an "other deduction", so posting is unchanged.
--
--   The month's 1600-VT is opened by itself for a month that has such a payment, and only
--   then: no nil returns. It is due on the 10th of the next month (RR 3-2025; the form's own
--   guidelines). Its worksheet reads this table (src/lib/returns/forms/withholding/form-1600vt.ts).
--   Paying it clears VAT Withheld Payable. Once it is filed, its invoices cannot be taken
--   back or changed to another month.
--
-- No AI employee gets a policy on foreign_services (closed by default).

insert into public.deadline_rules (id, form, frequency, period_filter, calendar_year, due, effective_from, source)
values ('1600VT', '1600-VT', 'monthly', 'all', true, '{"kind":"day_of_month_after","monthsAfter":1,"day":10}'::jsonb, '2026-01-01', 'UNVERIFIED')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Chart of accounts: the VAT withheld, in the books already set up (new charts get it from
-- src/lib/ledger/coa).
-- ---------------------------------------------------------------------------
insert into public.ledger_accounts (client_id, template_key, code, name, type, normal_side, fs_line, bir_line, control, sort_order)
select b.client_id, 'vat_withheld_payable',
       case when exists (select 1 from public.ledger_accounts x where x.client_id = b.client_id and x.code = '2056') then '2056-R' else '2056' end,
       'VAT Withheld Payable - Non-residents', 'liability', 'credit', 'accrued_liabilities', null, null,
       coalesce((select x.sort_order from public.ledger_accounts x where x.client_id = b.client_id and x.template_key = 'wtc_payable'), 0) + 1
from public.client_books b
where not exists (select 1 from public.ledger_accounts x where x.client_id = b.client_id and x.template_key = 'vat_withheld_payable');

create or replace function private.dues_payable_account(p_client uuid, p_form text, p_kind text) returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when p_kind = 'contribution' then private.account_by_key(p_client, 'government_contributions_payable')
    when p_form in ('0619-E', '1601-EQ') then private.first_control(p_client, 'ewt_payable')
    when p_form = '1601-C' then private.account_by_key(p_client, 'wtc_payable')
    when p_form = '1600-VT' then private.account_by_key(p_client, 'vat_withheld_payable')
    when p_form in ('2550Q', '2550M') then private.account_by_key(p_client, 'vat_payable')
  end
$$;

-- The three functions that book a return's payment name the forms that have a payable. They
-- are the latest ones as they are, with 1600-VT added to that list.
do $$
declare
  fn regprocedure;
  old_list constant text := '(''0619-E'', ''1601-EQ'', ''1601-C'', ''2550Q'', ''2550M'')';
  src text;
begin
  foreach fn in array array['private.book_tax_advance(uuid, boolean)', 'private.book_direct_payment(uuid, boolean)', 'private.book_dues_allocation(bigint, boolean)']::regprocedure[] loop
    src := pg_get_functiondef(fn);
    if position(old_list in src) = 0 then raise exception 'The list of forms in % was not found', fn; end if;
    execute replace(src, old_list, '(''0619-E'', ''1601-EQ'', ''1601-C'', ''1600-VT'', ''2550Q'', ''2550M'')');
  end loop;
end $$;

create table public.foreign_services (
  document_id uuid primary key references public.documents (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$' and currency <> 'PHP'),
  -- In the invoice's own currency.
  net numeric(14, 2) not null check (net > 0),
  vat numeric(14, 2) not null default 0 check (vat >= 0),
  -- Who accounts for the 12% VAT: the supplier charged it on the invoice; the client withholds
  -- and remits it (BIR Form 1600-VT); or none is due (an exempt service).
  vat_by text not null check (vat_by in ('supplier', 'client', 'none')),
  -- Input VAT is claimed only when staff say so (a VAT-registered client, with its proof).
  claim_vat boolean not null default false,
  -- What the card or bank took for it, in pesos, and when. The actual rate follows from it.
  peso_paid numeric(14, 2) check (peso_paid > 0),
  paid_on date,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  check ((vat_by = 'supplier') = (vat > 0)),
  check (not (claim_vat and vat_by = 'none')),
  -- The month it was withheld in is the 1600-VT's.
  check (vat_by <> 'client' or peso_paid is null or paid_on is not null)
);
create index foreign_services_client_idx on public.foreign_services (client_id, paid_on);
create trigger audit after insert or update or delete on public.foreign_services for each row execute function private.audit();

alter table public.foreign_services enable row level security;
create policy foreign_services_read on public.foreign_services for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
revoke insert, update, delete on public.foreign_services from anon, authenticated;

/**
 * The peso figures of a foreign service, as the review form keeps them. Mirrors
 * pesoFigures() in src/lib/foreign-services/pesos.ts (both are tested on the same cases).
 *   rate = pesos taken / what was paid the supplier (net, plus the VAT it charged)
 *   VAT the client withholds = 12% of the net in pesos, on top of what was paid
 * Claimed: a VATable purchase of services. Not claimed: the whole cost, with no input VAT.
 */
create or replace function private.foreign_service_figures(f public.foreign_services) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n numeric;
  v numeric;
  owed uuid := case when f.vat_by = 'client' then private.account_by_key(f.client_id, 'vat_withheld_payable') end;
  paid jsonb;
begin
  if f.peso_paid is null then return '{}'::jsonb; end if;
  n := round(f.net * f.peso_paid / (f.net + f.vat), 2);
  v := case f.vat_by when 'supplier' then f.peso_paid - n when 'client' then round(n * 0.12, 2) else 0 end;
  -- Paid already, by card or bank. The VAT withheld is not paid to the supplier: it is owed to
  -- the BIR (a client whose books we do not keep has no account for it).
  paid := jsonb_build_object('payment_terms', 'cash', 'other_deduction', case when owed is not null then to_char(v, 'FM999999999990.00') end, 'other_deduction_account', owed);
  if f.claim_vat then
    return paid || jsonb_build_object('vatable', to_char(n, 'FM999999999990.00'), 'vatable_services', to_char(n, 'FM999999999990.00'),
      'vatable_goods', null, 'vatable_capital', null, 'vat', to_char(v, 'FM999999999990.00'),
      'vat_exempt', null, 'zero_rated', null, 'total', to_char(n + v, 'FM999999999990.00'), 'slp_category', 'services');
  end if;
  return paid || jsonb_build_object('vatable', null, 'vatable_services', null, 'vatable_goods', null, 'vatable_capital', null, 'vat', null,
    'vat_exempt', to_char(n + v, 'FM999999999990.00'), 'zero_rated', null, 'total', to_char(n + v, 'FM999999999990.00'), 'slp_category', 'exempt');
end;
$$;

-- Until its figures are approved, a foreign service's document shows the pesos, also after
-- OCR reads it again.
create or replace function private.foreign_service_pesos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.foreign_services;
begin
  if new.approved_fields is null then
    select x.* into f from public.foreign_services x join public.documents d on d.id = x.document_id
    where x.document_id = new.document_id and d.doc_type = 'purchase_receipt';
    if f.peso_paid is not null then new.fields := coalesce(new.fields, '{}'::jsonb) || private.foreign_service_figures(f); end if;
  end if;
  return new;
end;
$$;
create trigger foreign_service_pesos before insert or update of fields on public.extractions
  for each row execute function private.foreign_service_pesos();

/** Whether the client's 1600-VT of this day's month is filed. */
create or replace function private.vat_return_filed(p_client uuid, p_on date) returns boolean
language sql stable security definer set search_path = '' as $$
  -- The latest one of the month: an amendment being prepared opens it again.
  select coalesce((select f.status = 'filed' from public.filing_instances f
    where f.client_id = p_client and f.form = '1600-VT' and p_on between f.period_start and f.period_end
    order by f.amendment_no desc limit 1), false)
$$;
revoke all on function private.vat_return_filed(uuid, date) from public, anon, authenticated;

-- An approved invoice on a filed 1600-VT stays approved, as a filed return's own items do.
create or replace function private.foreign_service_filed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.foreign_services s where s.document_id = old.id and s.vat_by = 'client' and private.vat_return_filed(s.client_id, s.paid_on)) then
    raise exception 'This invoice is on a 1600-VT that is already filed. Amend that return first.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger foreign_service_filed before update of status on public.documents
  for each row when (old.status = 'posted' and new.status is distinct from old.status) execute function private.foreign_service_filed();
revoke all on function private.foreign_service_filed() from public, anon, authenticated;

/** Staff (Owner or assigned): enter a foreign service's currency, amounts and pesos, before its figures are approved. */
create or replace function public.save_foreign_service(
  p_document uuid,
  p_currency text,
  p_net numeric,
  p_vat numeric,
  p_vat_by text,
  p_claim_vat boolean,
  p_peso_paid numeric,
  p_paid_on date
) returns public.foreign_services
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  f public.foreign_services;
  due date := date_trunc('month', p_paid_on)::date;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.is_staff() or not private.can_access_client(d.client_id) then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(d.client_id)) then
    raise exception 'Only the Owner or staff assigned to this client can do this' using errcode = '42501';
  end if;
  if d.doc_type <> 'purchase_receipt' or d.status not in ('received', 'under_review')
     or exists (select 1 from public.extractions e where e.document_id = d.id and e.approved_at is not null) then
    raise exception 'Only a purchase still waiting for approval can be entered in a foreign currency' using errcode = '22023';
  end if;
  if p_vat_by = 'client' and p_peso_paid is not null and p_paid_on is null then
    raise exception 'Enter the date paid: the VAT withheld goes on that month''s 1600-VT' using errcode = '22023';
  end if;
  if p_vat_by = 'client' and private.vat_return_filed(d.client_id, p_paid_on) then
    raise exception 'The 1600-VT of % is already filed. Amend it first.', to_char(p_paid_on, 'FMMonth YYYY') using errcode = '22023';
  end if;
  insert into public.foreign_services as x (document_id, client_id, currency, net, vat, vat_by, claim_vat, peso_paid, paid_on, updated_by)
  values (d.id, d.client_id, upper(btrim(p_currency)), p_net, coalesce(p_vat, 0), p_vat_by, coalesce(p_claim_vat, false), p_peso_paid, p_paid_on, auth.uid())
  on conflict (document_id) do update set currency = excluded.currency, net = excluded.net, vat = excluded.vat, vat_by = excluded.vat_by,
    claim_vat = excluded.claim_vat, peso_paid = excluded.peso_paid, paid_on = excluded.paid_on, updated_by = excluded.updated_by, updated_at = now()
  returning * into f;
  -- That month's 1600-VT, once: an obligation for the one month, so no nil return follows.
  if f.vat_by = 'client' and f.peso_paid is not null then
    insert into public.obligations (client_id, form, frequency, start_date, end_date, created_from)
    values (d.client_id, '1600-VT', 'monthly', due, (due + interval '1 month - 1 day')::date, 'manual')
    on conflict (client_id, form, start_date) do nothing;
  end if;
  -- The trigger above puts the pesos in.
  update public.extractions set fields = coalesce(fields, '{}'::jsonb) where document_id = d.id and approved_at is null;
  return f;
end;
$$;

/** Staff (Owner or assigned): this purchase is in pesos after all. Read it again to bring back the figures printed on it. */
create or replace function public.remove_foreign_service(p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.foreign_services f using public.documents d
  where f.document_id = p_document and d.id = f.document_id and d.status in ('received', 'under_review')
    and private.is_staff() and private.can_access_client(f.client_id) and (private.is_owner() or private.is_assigned(f.client_id));
  if not found then raise exception 'Document not found' using errcode = 'P0002'; end if;
  update public.extractions set fields = fields - 'other_deduction' - 'other_deduction_account' where document_id = p_document and approved_at is null;
end;
$$;
revoke all on function private.foreign_service_figures(public.foreign_services) from public, anon, authenticated;
revoke all on function private.foreign_service_pesos() from public, anon, authenticated;
revoke execute on function public.save_foreign_service(uuid, text, numeric, numeric, text, boolean, numeric, date) from public, anon;
revoke execute on function public.remove_foreign_service(uuid) from public, anon;
grant execute on function public.save_foreign_service(uuid, text, numeric, numeric, text, boolean, numeric, date) to authenticated;
grant execute on function public.remove_foreign_service(uuid) to authenticated;
