-- Documents and the Books, each with one job, and reconciled (Owner, 30 November 2026).
--
-- The register (register_lines) says what each approved source document says; the Books
-- (book_invoices, book_settlements, the journal) are what was recorded. Approval writes
-- both in one transaction (approve_and_post_document), and taking a document back clears
-- both (unapprove_document). Two gaps let them drift apart, closed here:
--
--   1. One path for a document's invoice. An invoice or a receipt or payment posted from an
--      approved document is changed or voided only from that document, in the Inbox (take
--      it back, or approve it again). void_book_invoice and void_book_settlement refuse it.
--      The internal voids (re-approval, take-back, deferral, repost) call
--      private.book_void_invoice directly and are unchanged.
--
--   2. Agreement. document_books_reconciliation() lists, for a client's months, every
--      approved sale or purchase dated on or after the books start whose live invoice does
--      not carry the figures its register line gives (as document_invoice_payload and
--      document_tax_suggestion post them: total, VAT, withholding, VAT withheld, discount,
--      date), every one not in the Books, and every invoice entered with no document.
--      A difference blocks locking the month (check_inbox_clear), as an approved document
--      not in the Books already does.
--
-- Staff only, for the Owner and the staff who keep the client's books. Closed to AI
-- employees (they are not staff).

/** What the Books should carry for an approved sale or purchase, from its register line. */
create or replace function private.document_books_expected(d public.documents, r public.register_lines)
returns table (issue_date date, total numeric, vat numeric, withholding numeric, vat_withheld numeric, discount numeric)
language sql stable set search_path = '' as $$
  select
    case when d.deferred_from is not null and r.line_date < d.document_month then d.document_month else r.line_date end,
    -- document_tax_suggestion: a missing total is the amounts plus VAT; the invoice's total is
    -- subtotal + VAT - discount, which is that total again.
    (case when coalesce(r.total, 0) > 0 then r.total else coalesce(r.vatable, 0) + coalesce(r.vat_exempt, 0) + coalesce(r.zero_rated, 0) + coalesce(r.vat, 0) end)::numeric(18, 2),
    (case when r.vat_registered then coalesce(r.vat, 0) else 0 end)::numeric(18, 2),
    coalesce(r.withholding, 0)::numeric(18, 2),
    (case when r.kind = 'sale' then coalesce(r.vat_withheld, 0) else 0 end)::numeric(18, 2),
    (case when r.kind = 'sale' then coalesce(r.discount, 0) else 0 end)::numeric(18, 2)
$$;
revoke execute on function private.document_books_expected(public.documents, public.register_lines) from public, anon, authenticated;

/** The reconciliation's rows for a client's months p_from to p_to (any days; whole months are read). */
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
    select x.d, x.r, e.*, i.id as inv_id, i.issue_date as i_date, i.total as i_total, i.tax_total as i_vat,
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

/**
 * Documents vs the Books for a client, months p_from to p_to: approved sales and purchases
 * whose invoice disagrees with the document ('difference') or is missing ('not_in_books'),
 * and invoices entered with no document ('no_document'). Read only.
 */
create or replace function public.document_books_reconciliation(p_client uuid, p_from date, p_to date)
returns table (
  status text, month date, document_id uuid, invoice_id uuid, kind text, reference text, party_name text,
  doc_date date, books_date date, doc_total numeric, books_total numeric, doc_vat numeric, books_vat numeric,
  doc_withholding numeric, books_withholding numeric, doc_vat_withheld numeric, books_vat_withheld numeric,
  doc_discount numeric, books_discount numeric
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_staff() and private.can_access_client(p_client) and private.can_keep_books(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Give the first and last day of the months to reconcile' using errcode = '22023';
  end if;
  if p_to - p_from > 400 then
    raise exception 'Reconcile at most a year at a time' using errcode = '22023';
  end if;
  return query select * from private.document_books_rows(p_client, p_from, p_to);
end;
$$;
revoke execute on function public.document_books_reconciliation(uuid, date, date) from public, anon;
grant execute on function public.document_books_reconciliation(uuid, date, date) to authenticated;

/** Approved sales and purchases of a month whose invoice disagrees with the document. */
create or replace function private.books_disagree(p_client uuid, p_month date) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from private.document_books_rows(p_client, p_month, (p_month + interval '1 month - 1 day')::date)
  where status = 'difference'
$$;
revoke execute on function private.books_disagree(uuid, date) from public, anon, authenticated;

create or replace function private.check_inbox_clear(p_client uuid, p_month date) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  n integer := private.books_inbox_waiting(p_client, p_month);
  u integer := private.books_unposted(p_client, p_month);
  x integer := private.books_disagree(p_client, p_month);
begin
  if n > 0 then
    raise exception '% document% of % % still in the Inbox: approve or return %',
      n, case when n = 1 then '' else 's' end, to_char(p_month, 'FMMonth YYYY'), case when n = 1 then 'is' else 'are' end,
      case when n = 1 then 'it' else 'them' end using errcode = '22023';
  end if;
  if u > 0 then
    raise exception '% approved sale% or purchase% of % % not in the Books: open % in the Inbox and approve % again, or take % back',
      u, case when u = 1 then '' else 's' end, case when u = 1 then '' else 's' end, to_char(p_month, 'FMMonth YYYY'),
      case when u = 1 then 'is' else 'are' end, case when u = 1 then 'it' else 'them' end,
      case when u = 1 then 'it' else 'them' end, case when u = 1 then 'it' else 'them' end using errcode = '22023';
  end if;
  if x > 0 then
    raise exception '% approved sale% or purchase% of % % not match % invoice in the Books: open % in the Inbox and approve % again (see Documents vs Books on the workpapers)',
      x, case when x = 1 then '' else 's' end, case when x = 1 then '' else 's' end, to_char(p_month, 'FMMonth YYYY'),
      case when x = 1 then 'does' else 'do' end, case when x = 1 then 'its' else 'their' end,
      case when x = 1 then 'it' else 'them' end, case when x = 1 then 'it' else 'them' end using errcode = '22023';
  end if;
end;
$$;
revoke execute on function private.check_inbox_clear(uuid, date) from public, anon, authenticated;

/** Voids an invoice entered in the Books. One posted from a document is changed from that document. */
create or replace function public.void_book_invoice(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inv public.book_invoices;
begin
  select * into inv from public.book_invoices where id = p_invoice;
  if inv.id is null or not private.can_access_client(inv.client_id) then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(inv.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can post to its books' using errcode = '42501';
  end if;
  if inv.voided_at is not null then raise exception 'This invoice is already void' using errcode = '22023'; end if;
  if inv.document_id is not null then
    raise exception 'Posted from an approved document: open the source document in the Inbox to change or take it back'
      using errcode = '22023', hint = inv.document_id::text;
  end if;
  perform private.book_void_invoice(p_invoice, p_reason);
end;
$$;

/** Voids a receipt or payment entered in the Books. One posted from a document is changed from that document. */
create or replace function public.void_book_settlement(p_settlement uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.book_settlements;
begin
  select * into s from public.book_settlements where id = p_settlement;
  if s.id is null or not private.can_access_client(s.client_id) then raise exception 'Receipt or payment not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(s.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can post to its books' using errcode = '42501';
  end if;
  if s.voided_at is not null then raise exception 'This % is already void', s.kind using errcode = '22023'; end if;
  if s.document_id is not null then
    raise exception 'Posted from an approved document: open the source document in the Inbox to change or take it back'
      using errcode = '22023', hint = s.document_id::text;
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give the reason' using errcode = '22023'; end if;
  perform private.book_void_settlement(p_settlement, btrim(p_reason));
end;
$$;
