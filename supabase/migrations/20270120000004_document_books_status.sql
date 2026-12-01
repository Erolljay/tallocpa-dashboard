-- Approved documents and their place in the Books (Owner, 30 November 2026).
--
-- The Inbox's Approved view and each approved document show whether the Books carry the
-- document's figures. document_books_status() answers that for a list of documents, one row
-- each, with the document's figures (from its register line, as posting reads them:
-- private.document_books_expected, migration 20270120000003) and the Books' figures:
--
--   agrees        a sale or purchase whose live invoice carries the document's figures
--   differs       its live invoice does not (blocks the month's lock)
--   not_in_books  approved, dated on or after the books start, and no live invoice (blocks the lock)
--   before_books  dated before the books start (or the client keeps no Books here): returns read it
--   matched       a 2307 received, linked to the Sales Invoice whose CWT it supports
--   not_matched   a 2307 received not linked to any Sales Invoice yet
--   in_books      another kind of document posted to the Books (no figures compared)
--   not_booked    a kind of document the Books do not take (a 2307 issued, a COR, ...)
--
-- Staff only, for the documents of clients they can see. Closed to AI employees.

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
      when (x.r).kind in ('sale', 'purchase') and (i.issue_date is distinct from e.issue_date or i.total is distinct from e.total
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
    e.total, case when (x.r).kind = 'cwt_received' then null else i.total end,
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
