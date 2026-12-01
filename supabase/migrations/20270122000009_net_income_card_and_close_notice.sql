-- Quarterly close, follow-ups (Owner, 1 December 2026).
--
--   net income card      clients.portal_net_income_card: off by default, the Owner turns it
--                        on per client. When on, portal_tax_estimates also gives the net
--                        income of the taxable year so far, from the same figures the
--                        portal Home already shows (portal_books_summary: posted entries,
--                        closing entries left out), before income tax. No tax figure.
--   close requested      when a preparer asks to close a quarter, the client's reviewers
--                        and the Owner are notified (kind 'quarter_close_requested').
--
-- No new table. AI employees get nothing new: the column rides the clients row they
-- already read, and both functions stay with people.

-- ---------------------------------------------------------------------------
-- 1. Net income on the client's portal
-- ---------------------------------------------------------------------------
alter table public.clients add column portal_net_income_card boolean not null default false;
comment on column public.clients.portal_net_income_card is
  'The portal Home shows the client its net income so far this year, before income tax (migration 20270122000009). Off by default; only the Owner changes it.';

create or replace function private.portal_net_income_card_owner_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.portal_net_income_card is distinct from old.portal_net_income_card and auth.uid() is not null and not private.is_owner() then
    raise exception 'Only the Owner shows or hides net income on a client''s portal' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger portal_net_income_card_owner_only before update of portal_net_income_card on public.clients
  for each row execute function private.portal_net_income_card_owner_only();

/** The Owner shows or hides the net income card on a client's portal. */
create or replace function public.set_portal_net_income_card(p_client uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then
    raise exception 'Only the Owner shows or hides net income on a client''s portal' using errcode = '42501';
  end if;
  update public.clients set portal_net_income_card = coalesce(p_on, false) where id = p_client;
  if not found then raise exception 'Client not found' using errcode = 'P0002'; end if;
end;
$$;

/**
 * The net income card's figures, or an empty object when the Owner has it off: the first
 * day of the taxable year that holds today, and income less costs and expenses since then.
 * The movement is portal_books_summary's (the portal Home's own income figures), through
 * the end of this month; income tax is left out, so it is net income before income tax.
 */
create or replace function private.portal_net_income_ytd(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
  today date := (now() at time zone 'Asia/Manila')::date;
  ys date;
  net numeric(18, 2);
begin
  select * into c from public.clients where id = p_client;
  if not coalesce(c.portal_net_income_card, false) then return '{}'::jsonb; end if;
  ys := private.taxable_year_start(today, c.fiscal_year_end_month);
  select coalesce(sum(m.credit - m.debit), 0) into net
  from jsonb_to_recordset(public.portal_books_summary(p_client, ys, today) -> 'months') as m(type text, debit numeric, credit numeric)
  where m.type in ('revenue', 'other_income', 'cost', 'expense');
  return jsonb_build_object('net_income_from', ys, 'net_income_ytd', net);
end;
$$;

/**
 * What the client is about to owe for the quarter it works in, from the entries posted so
 * far: output and input VAT, the sales a percentage tax is due on (by month, for the rate),
 * and each month's withholding on purchases and on payroll with whether its return is
 * filed. Null before the quarterly close applies or without Books.
 * 'net_income_card' says whether the Owner shows the client its net income; when on,
 * 'net_income_ytd' is the net income before income tax since 'net_income_from'.
 */
create or replace function public.portal_tax_estimates(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  qs date;
  qe date;
begin
  if p_client is null or not private.can_read_portal_books(p_client) then
    raise exception 'Client not found' using errcode = '42501';
  end if;
  qs := private.client_open_quarter(p_client);
  if qs is null or not exists (select 1 from public.client_books b where b.client_id = p_client) then return null; end if;
  qe := private.quarter_end(qs);
  return (
    with inv as (
      select i.* from public.book_invoices i
      join public.journal_entries j on j.id = i.journal_entry_id and j.status = 'posted'
      where i.client_id = p_client and i.voided_at is null and i.issue_date between qs and qe
    ),
    ln as (
      select date_trunc('month', inv.issue_date)::date as m, inv.kind as inv_kind, t.kind as tax_kind, l.amount, l.tax_amount
      from public.book_invoice_lines l join inv on inv.id = l.invoice_id left join public.tax_codes t on t.id = l.tax_code_id
    ),
    months as (select g::date as m from generate_series(qs, qe, interval '1 month') g)
    select jsonb_build_object(
      'quarter_start', qs, 'quarter_end', qe,
      'vat', exists (select 1 from public.obligations o where o.client_id = p_client and o.form in ('2550Q', '2550M')),
      'percentage_tax', exists (select 1 from public.obligations o where o.client_id = p_client and o.form in ('2551Q', '2551M')),
      'output_vat', coalesce((select sum(tax_amount) from ln where inv_kind = 'sales' and tax_kind = 'output_vat'), 0),
      'input_vat', coalesce((select sum(tax_amount) from ln where inv_kind = 'purchase' and tax_kind in ('input_vat_capital', 'input_vat_goods', 'input_vat_services')), 0),
      'pending_documents', (select count(*) from public.documents d where d.client_id = p_client and d.status in ('received', 'under_review')
                              and d.document_month between qs and qe),
      'net_income_card', (select c.portal_net_income_card from public.clients c where c.id = p_client),
      'months', (
        select jsonb_agg(jsonb_build_object(
          'month', months.m,
          'non_vat_sales', coalesce((select sum(amount) from ln where ln.m = months.m and inv_kind = 'sales' and tax_kind = 'non_vat_sales'), 0),
          'ewt', coalesce((select sum(inv.withholding) from inv where inv.kind = 'purchase' and date_trunc('month', inv.issue_date)::date = months.m), 0),
          'compensation', coalesce((
            select sum(x.tax) from (
              select coalesce(sum(l.amount) filter (where it.bir_category = 'withholding_tax'), 0) + e.adjustment as tax
              from public.payroll_entries e
              left join public.payroll_entry_lines l on l.entry_id = e.id
              left join public.payroll_items it on it.id = l.item_id
              where e.client_id = p_client and e.pay_month = months.m
              group by e.id) x), 0),
          'ewt_filed', exists (select 1 from public.filing_instances f where f.client_id = p_client and f.form in ('0619-E', '1601-EQ')
                               and months.m between date_trunc('month', f.period_start)::date and f.period_end and f.status in ('filed', 'paid', 'proof_uploaded')),
          'compensation_filed', exists (select 1 from public.filing_instances f where f.client_id = p_client and f.form = '1601-C'
                               and months.m between date_trunc('month', f.period_start)::date and f.period_end and f.status in ('filed', 'paid', 'proof_uploaded'))
        ) order by months.m) from months)
    ) || private.portal_net_income_ytd(p_client));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The reviewer hears when a preparer asks to close a quarter
-- ---------------------------------------------------------------------------
-- Adds the kind to the notifications' kind check, keeping whatever kinds it already has.
do $$
declare
  def text;
begin
  select pg_get_constraintdef(c.oid) into def
  from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  if def is not null and position('quarter_close_requested' in def) = 0 then
    execute 'alter table public.notifications drop constraint notifications_kind_check';
    execute 'alter table public.notifications add constraint notifications_kind_check '
      || replace(def, 'ARRAY[', 'ARRAY[''quarter_close_requested''::text, ');
  end if;
end;
$$;

/**
 * The preparer (any staff assigned to the client, or the Owner) asks the reviewer to close
 * a quarter. The client's reviewers and the Owner are notified.
 */
create or replace function public.request_books_quarter_close(p_client uuid, p_quarter date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  qs date;
  c text;
  who text;
begin
  if not (private.is_staff() and private.can_access_client(p_client)) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(p_client) then
    raise exception 'Only staff assigned to this client can ask to close a quarter' using errcode = '42501';
  end if;
  qs := private.books_close_quarter(p_client, p_quarter);
  if private.quarter_closed(p_client, qs) then raise exception '% is already closed', private.quarter_label(qs) using errcode = '22023'; end if;
  if exists (select 1 from public.books_quarter_closes
             where client_id = p_client and quarter_start = qs and requested_at is not null and (closed_at is null or reopened_at is not null)) then
    raise exception 'Closing % is already requested', private.quarter_label(qs) using errcode = '22023';
  end if;
  perform private.check_quarter_ready(p_client, qs);
  insert into public.books_quarter_closes (client_id, quarter_start, quarter_end, requested_by, requested_at)
  values (p_client, qs, private.quarter_end(qs), auth.uid(), now())
  on conflict (client_id, quarter_start) do update set requested_by = auth.uid(), requested_at = now();

  select name into c from public.clients where id = p_client;
  select full_name into who from public.staff_profiles where user_id = auth.uid();
  perform private.notify(
    private.client_staff_ids(p_client, 'reviewer') || private.owner_ids(), 'quarter_close_requested',
    coalesce(c, 'A client') || ': close requested for ' || private.quarter_label(qs),
    coalesce(who, 'The preparer') || ' finished the quarter-close checklist. Check the books and close the quarter.',
    '/app/clients/' || p_client || '/books/quarters', p_client
  );
end;
$$;

revoke execute on function private.portal_net_income_card_owner_only() from public, anon, authenticated;
revoke execute on function private.portal_net_income_ytd(uuid) from public, anon, authenticated;
revoke execute on function public.set_portal_net_income_card(uuid, boolean) from public, anon;
revoke execute on function public.portal_tax_estimates(uuid) from public, anon;
revoke execute on function public.request_books_quarter_close(uuid, date) from public, anon;
grant execute on function public.set_portal_net_income_card(uuid, boolean) to authenticated;
grant execute on function public.portal_tax_estimates(uuid) to authenticated;
grant execute on function public.request_books_quarter_close(uuid, date) to authenticated;
