-- Reports of what was recorded read the Books (Owner, 30 November 2026).
--
-- The register says what each approved document says; the Books are what was recorded
-- (migration 20270120000003). Two figures of what was recorded still came from the
-- register, so they missed invoices entered in the Books and kept counting documents
-- whose invoice was voided:
--
--   month_check().cwt            the portal's "customers who withheld without a 2307":
--                                from the books start, CWT on live Sales Invoices that
--                                no 2307 supports yet (cwt_document_id). Months before the
--                                books start, and clients without Books, keep the register.
--   workpaper_ledger().cash_from_sales
--                                T-8's books side: cash and bank debits in the entries of
--                                live receipts posted from documents. The register side
--                                (net receipts of cash sales) stays in tieOuts().

create or replace function public.month_check(p_client uuid, p_period date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_period)::date;
  m_end date := (date_trunc('month', p_period) + interval '1 month - 1 day')::date;
  q date := date_trunc('quarter', p_period)::date;
  v_start date;
begin
  if not private.can_access_client(p_client) then
    raise exception 'You cannot see this client' using errcode = '42501';
  end if;
  select books_start into v_start from public.client_books where client_id = p_client;
  return jsonb_build_object(
    'missing', coalesce((select jsonb_agg(jsonb_build_object('prefix', g.prefix, 'num', g.num, 'width', g.width) order by g.prefix, g.num)
                         from private.missing_invoices(p_client, m) g), '[]'::jsonb),
    'cwt', coalesce((
      select jsonb_agg(jsonb_build_object('party', w.party, 'amount', w.outstanding) order by w.party)
      from (
        select max(x.party) as party, sum(x.amount) as outstanding
        from (
          -- From the books start: CWT on live Sales Invoices without a 2307.
          select coalesce(i.party_id::text, lower(btrim(i.party_name))) as k, i.party_name as party, i.withholding as amount
          from public.book_invoices i
          where v_start is not null and i.client_id = p_client and i.kind = 'sales' and i.voided_at is null
            and i.withholding > 0 and i.cwt_document_id is null
            and i.issue_date >= greatest(q, v_start) and i.issue_date <= m_end
          union all
          -- Before the books start (or no Books): the register, less the 2307s received.
          select s.party_id::text, max(s.party_name),
                 sum(s.withholding) - coalesce((
                   select sum(r.withholding) from public.register_lines r
                   where r.client_id = p_client and r.kind = 'cwt_received' and r.party_id = s.party_id
                     and date_trunc('quarter', r.month) = q), 0)
          from public.register_lines s
          where s.client_id = p_client and s.kind = 'sale' and s.withholding > 0 and s.party_id is not null
            and date_trunc('quarter', s.month) = q and s.month <= m
            and (v_start is null or s.line_date < v_start)
          group by s.party_id
        ) x
        group by x.k
      ) w where w.outstanding > 1), '[]'::jsonb),
    'reading', (
      select count(*) from public.documents d left join public.extractions x on x.document_id = d.id
      where d.client_id = p_client and d.document_month = m and d.doc_type = 'sales_invoice'
        and d.status in ('received', 'under_review') and (x.document_id is null or x.status = 'pending'))
  );
end;
$$;

create or replace function public.workpaper_ledger(p_client uuid, p_from date, p_to date) returns jsonb
language sql stable set search_path = '' as $$
  with lines as (
    select a.id as account_id, a.type, a.control, a.template_key, a.fs_line, a.normal_side, l.debit, l.credit
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
    join public.ledger_accounts a on a.id = l.account_id
    where l.client_id = p_client and e.status in ('posted', 'reversed') and e.source <> 'opening'
      and not private.is_closing(e) and e.entry_date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue', coalesce((select sum(credit - debit) from lines where type = 'revenue'), 0),
    'output_vat', coalesce((select sum(credit - debit) from lines where control = 'output_vat'), 0),
    'input_vat', coalesce((select sum(debit - credit) from lines where control = 'input_vat'), 0),
    'ewt_payable', coalesce((select sum(credit - debit) from lines where control = 'ewt_payable'), 0),
    'wtc_payable', coalesce((select sum(credit - debit) from lines where template_key = 'wtc_payable'), 0),
    'compensation', coalesce((select sum(debit - credit) from lines where template_key in ('salaries', 'employee_benefits', 'direct_labor')
      or account_id in (select e.pay_account_id from public.employees e where e.client_id = p_client and e.pay_account_id is not null)), 0),
    -- T-8: cash and bank debits in the entries of the live receipts posted from documents
    -- (each entry once: a cash sale's invoice and receipt can share one), and in the entries
    -- a sales document still posts straight to the journal with no invoice (batch upload).
    'cash_from_sales', coalesce((
      select sum(l.debit)
      from (
        select s.journal_entry_id as id from public.book_settlements s
        where s.client_id = p_client and s.kind = 'receipt' and s.voided_at is null and s.document_id is not null
          and s.settle_date between p_from and p_to
        union
        select j.id from public.journal_entries j
        join public.documents d on d.id = j.document_id and d.doc_type = 'sales_invoice'
        where j.client_id = p_client and j.source = 'document' and j.entry_date between p_from and p_to
          and not exists (select 1 from public.book_invoices i where i.journal_entry_id = j.id)
      ) x
      join public.journal_entries e on e.id = x.id and e.status = 'posted'
      join public.journal_lines l on l.entry_id = e.id
      join public.ledger_accounts a on a.id = l.account_id and a.control in ('cash', 'bank')
    ), 0),
    'ppe_additions', coalesce((select sum(debit - credit) from lines where fs_line = 'ppe' and normal_side = 'debit' and coalesce(template_key, '') <> 'land'), 0),
    'depreciation', coalesce((select sum(debit - credit) from lines where template_key in ('depreciation', 'depreciation_direct')), 0),
    'suggested', (select count(*) from public.journal_entries e where e.client_id = p_client and e.status = 'suggested' and e.entry_date between p_from and p_to)
  )
$$;
