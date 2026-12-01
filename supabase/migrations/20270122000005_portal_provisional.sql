-- Quarterly close, step 4 (Owner, 1 December 2026): the client sees the open quarter as it
-- stands, and what it is about to owe.
--
--   provisional statements   a client user may read the trial balance of a period in the
--                            quarterly close whether or not its books are closed
--                            (portal_trial_balance_live). The portal marks it Provisional
--                            and shows it apart from closed periods; only posted entries
--                            count, and the documents still being processed are named.
--   closed (interim)         a closed quarter shows as before, once the client approved its
--                            quarterly returns. The monthly 0619-E and 1601-C hold nothing.
--   estimates                portal_tax_estimates: the open quarter's output and input VAT
--                            (or the sales a percentage tax is due on), and each month's
--                            expanded and compensation withholding, from posted entries.
--                            Estimates: credits carried from earlier quarters, VAT withheld
--                            by customers and quarter-end adjustments are not in them.
--
-- Loose-leaf books keep the lock-only rule.

create or replace function private.portal_statement_holds(p_client uuid)
returns table (scope text, month date, filing_id uuid, form text, period_label text, status text, amended boolean)
language sql stable security definer set search_path = '' as $$
  with b as (
    select date_trunc('month', books_start)::date as first_month, private.books_locked_through(p_client) as through
    from public.client_books where client_id = p_client
  ),
  months as (
    select gs::date as m from b, generate_series(b.first_month, b.through, interval '1 month') gs where b.through is not null
  ),
  latest as (
    select distinct on (f.obligation_id, f.period_end)
           f.id, f.form, f.period_label, f.period_start, f.period_end, f.status, f.amendment_no,
           case when o.frequency = 'annual' then 'year' else 'month' end as scope
    from public.filing_instances f
    join public.obligations o on o.id = f.obligation_id
    where f.client_id = p_client
      and (o.frequency in ('monthly', 'quarterly') or (o.frequency = 'annual' and f.form = any (private.annual_income_tax_forms())))
      -- In the quarterly close the monthly returns hold nothing: the quarter's statements wait for its quarterly returns.
      and not private.item_lock_filing(f.id)
    order by f.obligation_id, f.period_end, f.amendment_no desc
  )
  select l.scope, m.m, l.id, l.form, l.period_label, l.status, l.amendment_no > 0
  from latest l
  join months m
    on (l.scope = 'month' and l.period_start <= (m.m + interval '1 month' - interval '1 day')::date and l.period_end >= m.m)
    or (l.scope = 'year' and m.m = date_trunc('month', l.period_end)::date)
  where l.status not in ('client_approved', 'owner_approved', 'filed')
$$;;

/** The trial balance of a period in the quarterly close as the books stand now, closed or not: for the portal's provisional statements. */
create or replace function public.portal_trial_balance_live(p_client uuid, p_from date, p_to date)
returns table (account_id uuid, code text, name text, type text, normal_side text, fs_line text, bir_line text, control text, cash_flow text,
               opening numeric, debit numeric, credit numeric, closing numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_client is null or not private.can_read_portal_books(p_client) then
    raise exception 'Client not found' using errcode = '42501';
  end if;
  if not private.quarterly_applies(p_client, p_to) then
    raise exception 'The statements for % appear once its books are closed', to_char(p_to, 'FMMonth YYYY') using errcode = '42501';
  end if;
  return query select * from public.trial_balance(p_client, p_from, p_to);
end;
$$;

/**
 * What the client is about to owe for the quarter it works in, from the entries posted so
 * far: output and input VAT, the sales a percentage tax is due on (by month, for the rate),
 * and each month's withholding on purchases and on payroll with whether its return is
 * filed. Null before the quarterly close applies or without Books.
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
    ));
end;
$$;

revoke execute on function private.portal_statement_holds(uuid) from public, anon, authenticated;
revoke execute on function public.portal_trial_balance_live(uuid, date, date) from public, anon;
revoke execute on function public.portal_tax_estimates(uuid) from public, anon;
grant execute on function public.portal_trial_balance_live(uuid, date, date) to authenticated;
grant execute on function public.portal_tax_estimates(uuid) to authenticated;
