-- A reversal is posted in the General Journal, but the books of account write it
-- in the book of the entry it reverses, so a reversed cash disbursement (or
-- receipt, sale, purchase) nets out of its special journal instead of still
-- counting there. The portal's loose-leaf books need that book: add
-- reverses_book to each entry (null for an entry that reverses nothing).
-- Same function as 20270122000006, plus reverses_book.

create or replace function public.portal_book_entries(p_client uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_portal_books_live(p_client, p_from, p_to);
  return jsonb_build_object(
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'template_key', a.template_key, 'code', a.code, 'name', a.name, 'type', a.type, 'normal_side', a.normal_side,
        'fs_line', a.fs_line, 'bir_line', a.bir_line, 'control', a.control, 'cash_flow', a.cash_flow, 'active', a.active, 'sort_order', a.sort_order)
        order by a.sort_order, a.code)
      from public.ledger_accounts a where a.client_id = p_client), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'entry_date', e.entry_date, 'book', e.book, 'reference', e.reference, 'memo', e.memo,
        'reverses_book', (select o.book from public.journal_entries o where o.id = e.reverses),
        'journal_lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'line_no', l.line_no, 'account_id', l.account_id, 'description', l.description, 'debit', l.debit, 'credit', l.credit,
            'party_name', l.party_name,
            'parties', (select jsonb_build_object('display_name', p.display_name, 'tin', p.tin) from public.parties p where p.id = l.party_id))
            order by l.line_no)
          from public.journal_lines l where l.entry_id = e.id), '[]'::jsonb))
        order by e.entry_date, e.created_at)
      from public.journal_entries e
      where e.client_id = p_client and e.status in ('posted', 'reversed') and e.entry_date between p_from and p_to), '[]'::jsonb));
end;
$$;
