-- The tax Tallo CPA advances, in the client's Books (Owner, 9 Dec 2026; follows
-- migration 20270129000001).
--
-- When a return the firm advances ("We advance the tax") is Filed & paid, the BIR is
-- paid but the client owes Tallo CPA instead. The client's Books now show that:
--
--   At Filed & paid, dated the payment date on the return (general journal, source
--   'tax_advance'), for the part the client had not paid us yet:
--       Dr EWT payable (0619-E, 1601-EQ) / Withholding Tax Payable - Compensation
--          (1601-C) / VAT Payable (2550Q, 2550M)
--          Cr Due to Tallo CPA
--   Each verified payment of the item after that (cash disbursements book, as before):
--       Dr Due to Tallo CPA
--          Cr Cash
--   What the client paid before Filed & paid still pays the BIR payable, as before.
--
-- A new account in every client's Books: Due to Tallo CPA (2021, under Accrued
-- Expenses, so it is part of accrued liabilities and not its own line on the face of
-- the financial statements), added to existing Books here and to the templates for new ones; made at
-- once if a client's chart lacks it. Like the other entries from returns, posting never
-- blocks the filing: the return shows why an entry could not be posted, and staff post
-- it again with retry_return_book_entry().

alter table public.journal_entries drop constraint journal_entries_source_check;
alter table public.journal_entries add constraint journal_entries_source_check
  check (source in ('opening', 'manual', 'document', 'arap_update', 'reversal', 'closing', 'invoice', 'settlement', 'vat_closing', 'dues_payment', 'tax_advance'));

alter table public.return_book_entries drop constraint return_book_entries_kind_check;
alter table public.return_book_entries add constraint return_book_entries_kind_check
  check (kind in ('vat_closing', 'dues_payment', 'tax_advance'));

-- ---------------------------------------------------------------------------
-- Chart of accounts: Due to Tallo CPA.
-- ---------------------------------------------------------------------------
/** The client's Due to Tallo CPA account, made after Accrued Expenses when the chart lacks it. */
create or replace function private.due_to_firm_account(p_client uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  a uuid;
begin
  select id into a from public.ledger_accounts where client_id = p_client and template_key = 'due_to_tallo_cpa';
  if a is not null or not exists (select 1 from public.client_books where client_id = p_client) then return a; end if;
  insert into public.ledger_accounts (client_id, template_key, code, name, type, normal_side, fs_line, bir_line, control, sort_order)
  values (
    p_client, 'due_to_tallo_cpa',
    case when exists (select 1 from public.ledger_accounts x where x.client_id = p_client and x.code = '2021') then '2021-R' else '2021' end,
    'Due to Tallo CPA', 'liability', 'credit', 'accrued_liabilities', null, null,
    coalesce((select x.sort_order from public.ledger_accounts x where x.client_id = p_client and x.template_key = 'accrued_expenses'),
             (select x.sort_order from public.ledger_accounts x where x.client_id = p_client and x.template_key = 'other_payables'), 0) + 1)
  returning id into a;
  return a;
end;
$$;

select private.due_to_firm_account(client_id) from public.client_books;

-- ---------------------------------------------------------------------------
-- The advance, at Filed & paid.
-- ---------------------------------------------------------------------------
/**
 * Books the tax Tallo CPA advanced for a Filed & paid return (see the header). Returns
 * the return_book_entries row, or null when there is nothing to book.
 */
create or replace function private.book_tax_advance(p_filing uuid, p_raise boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
  d record;
  amount numeric(18, 2);
  on_date date;
  v_date date;
  payable uuid;
  owed uuid;
  memo text;
  e uuid;
  row_id uuid;
begin
  select * into f from public.filing_instances where id = p_filing;
  if f.id is null or f.status <> 'filed' or coalesce(f.tax_due, 0) <= 0
     or private.filing_bir_payment(f.id) <> 'firm_advances' then
    return null;
  end if;
  delete from public.return_book_entries where filing_instance_id = f.id and kind = 'tax_advance' and status in ('failed', 'skipped');
  if exists (select 1 from public.return_book_entries where filing_instance_id = f.id and kind = 'tax_advance' and status = 'posted') then
    return null;
  end if;
  -- What the client had not paid us when the return was filed (or now, on a retry).
  select b.id, b.paid into d from public.due_balances b where b.filing_instance_id = f.id and b.waived_at is null;
  amount := f.tax_due - coalesce(d.paid, 0);
  if amount <= 0 then return null; end if;
  on_date := coalesce(f.paid_on, f.filed_on);
  if f.form not in ('0619-E', '1601-EQ', '1601-C', '2550Q', '2550M') then
    insert into public.return_book_entries (client_id, kind, filing_instance_id, due_id, entry_date, amount, status, note)
    values (f.client_id, 'tax_advance', f.id, d.id, on_date, amount, 'skipped', 'No payable account is paid for ' || f.form || ' in the Books')
    returning id into row_id;
    return row_id;
  end if;
  begin
    if not exists (select 1 from public.client_books where client_id = f.client_id) then
      raise exception 'The client keeps no books with us' using errcode = 'P0002';
    end if;
    if on_date < (select books_start from public.client_books where client_id = f.client_id) then
      raise exception 'The payment date is before the books start' using errcode = '22023';
    end if;
    payable := private.dues_payable_account(f.client_id, f.form, 'tax');
    owed := private.due_to_firm_account(f.client_id);
    if payable is null then raise exception 'The chart of accounts lacks the payable account for this payment' using errcode = '22023'; end if;
    memo := 'Tax advanced by Tallo CPA: payment of ' || f.form || ' ' || f.period_label || ' to the BIR';
    v_date := private.dues_entry_date(f.client_id, on_date);
    if v_date <> on_date then
      memo := memo || ' · paid ' || to_char(on_date, 'FMMon FMDD, YYYY') || ', booked in ' || to_char(v_date, 'FMMonth YYYY') || ' (' || to_char(on_date, 'FMMonth') || ' was locked)';
    end if;
    e := private.post_entry(f.client_id, v_date, 'general_journal', 'tax_advance', memo, f.payment_reference,
      jsonb_build_array(
        jsonb_build_object('account_id', payable, 'party_name', 'Bureau of Internal Revenue', 'debit', amount, 'description', memo),
        jsonb_build_object('account_id', owed, 'party_name', 'Tallo CPA', 'credit', amount, 'description', memo)));
    insert into public.return_book_entries (client_id, kind, filing_instance_id, due_id, entry_date, amount, status, entry_id)
    values (f.client_id, 'tax_advance', f.id, d.id, v_date, amount, 'posted', e)
    returning id into row_id;
  exception when others then
    if p_raise then raise; end if;
    insert into public.return_book_entries (client_id, kind, filing_instance_id, due_id, entry_date, amount, status, note)
    values (f.client_id, 'tax_advance', f.id, d.id, on_date, amount, case when sqlstate = 'P0002' then 'skipped' else 'failed' end, sqlerrm)
    returning id into row_id;
  end;
  return row_id;
end;
$$;

/** What a return closes in the client's Books once Filed & paid. */
create or replace function private.on_return_filed(p_filing uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.book_vat_closing(p_filing);
  perform private.book_direct_payment(p_filing);
  perform private.book_tax_advance(p_filing);
end;
$$;

-- ---------------------------------------------------------------------------
-- The client's payments after the advance repay Tallo CPA. Unchanged otherwise.
-- ---------------------------------------------------------------------------
create or replace function private.book_dues_allocation(p_allocation bigint, p_raise boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  a public.payment_allocations;
  d public.client_dues;
  dep public.client_deposits;
  f public.filing_instances;
  payable uuid;
  memo text;
  party text := 'Bureau of Internal Revenue';
  e uuid;
  row_id uuid;
begin
  select * into a from public.payment_allocations where id = p_allocation;
  select * into d from public.client_dues where id = a.due_id;
  if a.id is null or coalesce(d.kind, '') not in ('tax', 'contribution') then return null; end if;
  if d.kind = 'contribution' then
    perform private.book_contribution_payment(a.deposit_id, p_raise);
    return (select id from public.return_book_entries where allocation_id = a.id);
  end if;
  select * into dep from public.client_deposits where id = a.deposit_id;
  select * into f from public.filing_instances where id = d.filing_instance_id;
  delete from public.return_book_entries where allocation_id = a.id and status in ('failed', 'skipped');
  if exists (select 1 from public.return_book_entries where allocation_id = a.id) then return null; end if;
  payable := private.dues_payable_account(d.client_id, f.form, d.kind);
  memo := 'Payment of ' || d.description || ' (paid through Tallo CPA)';
  -- Tallo CPA advanced the tax and the advance is in the Books (book_tax_advance): the
  -- client's payment repays Tallo CPA, not the BIR.
  if exists (select 1 from public.return_book_entries where filing_instance_id = f.id and kind = 'tax_advance' and status = 'posted') then
    payable := private.due_to_firm_account(d.client_id);
    party := 'Tallo CPA';
    memo := 'Repayment to Tallo CPA of the tax it advanced: ' || d.description;
  end if;
  if payable is null and f.form not in ('0619-E', '1601-EQ', '1601-C', '2550Q', '2550M') then
    insert into public.return_book_entries (client_id, kind, filing_instance_id, due_id, allocation_id, entry_date, amount, status, note)
    values (d.client_id, 'dues_payment', f.id, d.id, a.id, dep.received_on, a.amount, 'skipped', 'No payable account is paid for ' || f.form || ' in the Books')
    returning id into row_id;
    return row_id;
  end if;
  begin
    e := private.post_dues_entry(d.client_id, dep.received_on, a.amount, payable, private.dues_cash_account(d.client_id, dep.method), party, memo, dep.reference);
    insert into public.return_book_entries (client_id, kind, filing_instance_id, due_id, allocation_id, entry_date, amount, status, entry_id)
    values (d.client_id, 'dues_payment', f.id, d.id, a.id, dep.received_on, a.amount, 'posted', e)
    returning id into row_id;
  exception when others then
    if p_raise then raise; end if;
    insert into public.return_book_entries (client_id, kind, filing_instance_id, due_id, allocation_id, entry_date, amount, status, note)
    values (d.client_id, 'dues_payment', f.id, d.id, a.id, dep.received_on, a.amount,
            case when sqlstate = 'P0002' then 'skipped' else 'failed' end, sqlerrm)
    returning id into row_id;
  end;
  return row_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Retrying an entry that could not be posted: the advance too. Unchanged otherwise.
-- ---------------------------------------------------------------------------
create or replace function public.retry_return_book_entry(p_row uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.return_book_entries;
begin
  select * into r from public.return_book_entries where id = p_row;
  if r.id is null or not (private.is_staff() and private.can_access_client(r.client_id)) then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  if not private.can_keep_books(r.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can post to its books' using errcode = '42501';
  end if;
  if r.status not in ('failed', 'skipped') then raise exception 'This entry is already in the Books' using errcode = '22023'; end if;
  if r.note like 'The payment was voided%' then
    raise exception 'Reverse that entry in the Books by hand' using errcode = '22023';
  end if;
  if r.kind = 'vat_closing' then
    perform private.book_vat_closing(r.filing_instance_id, true);
  elsif r.kind = 'tax_advance' then
    perform private.book_tax_advance(r.filing_instance_id, true);
  elsif r.allocation_id is not null then
    perform private.book_dues_allocation(r.allocation_id, true);
  else
    perform private.book_direct_payment(r.filing_instance_id, true);
  end if;
end;
$$;

revoke execute on function private.due_to_firm_account(uuid) from public, anon, authenticated;
revoke execute on function private.book_tax_advance(uuid, boolean) from public, anon, authenticated;
revoke execute on function private.on_return_filed(uuid) from public, anon, authenticated;
