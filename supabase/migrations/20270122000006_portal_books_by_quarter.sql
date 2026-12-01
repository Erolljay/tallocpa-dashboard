-- Quarterly close, step 5 (Owner, 1 December 2026): the client reads the books of the
-- open quarter month by month, as it does the closed ones.
--
-- The loose-leaf books and their journals showed only locked months. In the quarterly
-- close a quarter stays open for three months, so its months show as they stand, and the
-- portal marks them Provisional. Months before the quarterly close still wait for the lock.

/** The range is locked, or ends in the quarterly close (where the portal shows open months as provisional). */
create or replace function private.check_portal_books_live(p_client uuid, p_from date, p_to date) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  through date;
begin
  if p_client is null or not private.can_read_portal_books(p_client) then
    raise exception 'Client not found' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Choose the period' using errcode = '22023';
  end if;
  through := private.books_locked_through(p_client);
  if (through is null or p_to > through) and not private.quarterly_applies(p_client, p_to) then
    raise exception 'The books for % are not locked yet', to_char(p_to, 'FMMonth YYYY') using errcode = '42501';
  end if;
end;
$$;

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

create or replace function public.portal_book_openings(p_client uuid, p_from date, p_to date)
returns table (account_id uuid, opening numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_portal_books_live(p_client, p_from, p_to);
  return query select t.account_id, t.opening from public.trial_balance(p_client, p_from, p_to) t;
end;
$$;

revoke execute on function private.check_portal_books_live(uuid, date, date) from public, anon, authenticated;
