-- Lock at the Owner's approval (Owner, 9 December 2026).
--
-- A monthly withholding return locks what it declares from the Owner's final approval,
-- not only once filed, so nothing changes between the approval and the filing:
--
--   1601-C            the payroll of its month (entries and their lines, and the payroll
--                     posted to the Books);
--   0619-E, 1601-EQ   the purchases with EWT withheld of its period (the purchase lines
--                     carrying a withholding code, and the 2307s issued). Sales and
--                     purchases without EWT stay open.
--
-- Every other return still locks only once filed, and a whole Books month never locks at
-- approval. To correct an approved return, the Owner sends it back (to Not started): that
-- reopens its payroll or purchases, and the return goes through the five steps again.

/** Whether a return at this status locks this kind of document: once filed, or once approved by the Owner for a monthly withholding return's own items. */
create or replace function private.filing_locks(p_form text, p_status text, p_doc_type text) returns boolean
language sql immutable set search_path = '' as $$
  select p_status in ('filed', 'paid', 'proof_uploaded')
      or (p_status = 'owner_approved' and p_form in ('0619-E', '1601-EQ', '1601-C') and p_doc_type is not null
          and private.item_lock_covers(p_form, p_doc_type))
$$;

revoke execute on function private.filing_locks(text, text, text) from public, anon;
grant execute on function private.filing_locks(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The Books: purchases with EWT and the payroll journal lock at the approval.
-- ---------------------------------------------------------------------------

create or replace function private.locking_filing(p_client uuid, p_month date, p_doc_type text) returns uuid
language sql stable security definer set search_path = '' as $$
  select f.id from public.filing_instances f
  where f.client_id = p_client
    and private.filing_locks(f.form, f.status, p_doc_type)
    and not (f.catch_up and private.in_catch_up(f.client_id))
    and (p_doc_type is null or f.form = any (private.book_lock_forms(p_doc_type)))
    and p_month between date_trunc('month', f.period_start)::date and f.period_end
    and (not private.item_lock_filing(f.id) or private.item_lock_covers(f.form, p_doc_type))
  order by f.period_end desc
  limit 1;
$$;

create or replace function private.books_locked_by(p_client uuid, p_date date, p_doc_type text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select string_agg(f.form || ' ' || f.period_label, ', ' order by f.period_start, f.form)
     from public.filing_instances f
     where f.client_id = p_client
       and f.form = any (private.book_lock_forms(p_doc_type))
       and p_date between f.period_start and f.period_end
       and private.filing_locks(f.form, f.status, p_doc_type)
       and not (f.catch_up and private.in_catch_up(f.client_id))
       and (not private.item_lock_filing(f.id) or private.item_lock_covers(f.form, p_doc_type))
       and not exists (
         -- An amendment of a monthly return reopens that return only; any other amendment
         -- reopens every return of its months except the monthly ones.
         select 1 from public.ledger_amendments a
         where a.client_id = p_client and a.status = 'reopened' and p_date between a.period_start and a.period_end
           and case when private.item_lock_filing(f.id)
                    then a.filing_instance_id in (select x.id from public.filing_instances x
                                                  where x.obligation_id = f.obligation_id and x.period_end = f.period_end)
                    else not private.item_lock_filing(a.filing_instance_id) end
       )
       and (private.item_lock_filing(f.id) or not exists (
         -- An unlock decided after the lock row was removed reopens a filed month too.
         select 1 from public.books_lock_requests r
         where r.client_id = p_client and r.kind = 'unlock' and r.status = 'approved'
           and r.month = date_trunc('month', p_date)::date
           and not exists (select 1 from public.books_month_locks l where l.client_id = p_client and l.month = r.month)
       ))),
    (select 'locked by the reviewer' from public.books_month_locks l
     where l.client_id = p_client and l.month = date_trunc('month', p_date)::date))
$$;

-- A purchase entered straight in the Books (no Inbox document) has no document kind, so
-- the journal lock no longer sees the monthly return. This guards it: a purchase with EWT
-- withheld cannot be added to, changed in or taken out of a month whose return is filed.
create or replace function private.book_invoice_ewt_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  why text;
begin
  if tg_op = 'UPDATE' and old.document_id is null and old.kind = 'purchase' and old.journal_entry_id is not null and old.voided_at is null
     and (old.withholding > 0 or old.withholding_code_id is not null) and private.quarterly_applies(old.client_id, old.issue_date)
     and (new.issue_date, new.withholding, new.withholding_code_id, new.subtotal, new.journal_entry_id, new.voided_at)
         is distinct from (old.issue_date, old.withholding, old.withholding_code_id, old.subtotal, old.journal_entry_id, old.voided_at) then
    why := private.books_locked_by(old.client_id, old.issue_date, 'purchase_receipt_ewt');
    if why is not null and why <> 'locked by the reviewer' then
      raise exception 'This purchase was declared on the % return: ask the Owner to send that return back, or amend it once filed', why using errcode = '42501';
    end if;
  end if;
  if new.document_id is null and new.kind = 'purchase' and new.voided_at is null
     and (new.withholding > 0 or new.withholding_code_id is not null) and private.quarterly_applies(new.client_id, new.issue_date)
     and (tg_op = 'INSERT' or (new.issue_date, new.withholding, new.withholding_code_id, new.journal_entry_id)
                               is distinct from (old.issue_date, old.withholding, old.withholding_code_id, old.journal_entry_id)) then
    why := private.books_locked_by(new.client_id, new.issue_date, 'purchase_receipt_ewt');
    if why is not null and why <> 'locked by the reviewer' then
      raise exception 'The % return is already approved by the Owner or filed: date this purchase in the next month, or ask the Owner to send that return back', why using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payroll: the month locks once its 1601-C is approved by the Owner.
-- ---------------------------------------------------------------------------

create or replace function private.payroll_month_locked(p_client uuid, p_month date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.filing_instances f
    where f.client_id = p_client and f.form = '1601-C'
      and p_month between f.period_start and f.period_end
      and f.status in ('owner_approved', 'filed', 'paid', 'proof_uploaded')
      and not (f.catch_up and private.in_catch_up(f.client_id))
  )
$$;

create or replace function private.payroll_entries_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and private.payroll_month_locked(old.client_id, old.pay_month) then
    raise exception 'The 1601-C for % is approved by the Owner or filed: its payroll is locked.', to_char(old.pay_month, 'FMMonth YYYY') using errcode = '42501';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and private.payroll_month_locked(new.client_id, new.pay_month) then
    raise exception 'The 1601-C for % is approved by the Owner or filed: its payroll is locked.', to_char(new.pay_month, 'FMMonth YYYY') using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create or replace function private.payroll_lines_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select e.client_id, e.pay_month from public.payroll_entries e
           where e.id in (case when tg_op = 'DELETE' then old.entry_id else new.entry_id end, case when tg_op = 'UPDATE' then old.entry_id end) loop
    if private.payroll_month_locked(r.client_id, r.pay_month) then
      raise exception 'The 1601-C for % is approved by the Owner or filed: its payroll is locked.', to_char(r.pay_month, 'FMMonth YYYY') using errcode = '42501';
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sign-off: the Owner can send an approved return back (it reopens what it locked).
-- ---------------------------------------------------------------------------

create or replace function public.advance_filing(
  p_filing uuid,
  p_action text,
  p_note text default null,
  p_data jsonb default '{}'::jsonb
) returns public.filing_instances
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
  owner boolean := private.is_owner();
  acting public.acting_approver_delegations;
  note text := nullif(trim(coalesce(p_note, '')), '');
  data jsonb := coalesce(p_data, '{}'::jsonb);
  next_status text;
  prior_status text;
  preparer uuid;
  nil boolean;
  dat text[];
begin
  select * into f from public.filing_instances where id = p_filing for update;
  if f.id is null then
    raise exception 'Filing not found' using errcode = 'P0002';
  end if;
  prior_status := f.status;
  nil := coalesce(f.tax_due, -1) = 0;
  if not owner and p_action = 'owner_approve' then
    acting := private.acting_delegation();
  end if;
  if not (private.can_access_client(f.client_id) or acting.id is not null) then
    raise exception 'You do not have access to this client' using errcode = '42501';
  end if;

  if p_action = 'prepare' then
    if f.status <> 'not_started' then raise exception 'Only a return not yet started can be marked prepared' using errcode = '22023'; end if;
    if not (owner or private.is_assigned(f.client_id)) then raise exception 'Only staff assigned to this client can prepare the return' using errcode = '42501'; end if;
    if (data ->> 'tax_due') is null then raise exception 'Enter the tax due on the return (0 if none)' using errcode = '22023'; end if;
    if (data ->> 'tax_due')::numeric < 0 then raise exception 'The tax due cannot be negative' using errcode = '22023'; end if;
    if not coalesce(private.filing_books_locked(f.id), true) then
      raise exception 'The Books for this return''s period are still open: the reviewer locks every month first' using errcode = '22023';
    end if;
    update public.filing_instances set tax_due = (data ->> 'tax_due')::numeric where id = f.id;
    next_status := 'prepared';

  elsif p_action = 'review' then
    if f.status <> 'prepared' then raise exception 'Only a prepared return can be reviewed' using errcode = '22023'; end if;
    if not (owner or private.is_assigned(f.client_id, 'reviewer')) then raise exception 'Only the client''s reviewer or the Owner can review' using errcode = '42501'; end if;
    -- Nobody reviews their own work, except the Owner (who signs off last anyway).
    select actor into preparer from public.filing_events
      where filing_instance_id = f.id and action = 'prepare' order by created_at desc, id desc limit 1;
    if not owner and preparer = auth.uid() then raise exception 'You prepared this return; another person must review it' using errcode = '42501'; end if;
    if nil then
      -- A nil return skips the client's approval (decision 13).
      update public.filing_instances set open_query = null where id = f.id;
      data := data || jsonb_build_object('client_approval', 'skipped', 'nil', true);
      next_status := 'client_approved';
    else
      next_status := 'reviewed';
    end if;

  elsif p_action = 'kick_back' then
    if f.status not in ('prepared', 'reviewed', 'client_approved', 'owner_approved') then
      raise exception 'Only a return not yet filed can be sent back' using errcode = '22023';
    end if;
    if f.status = 'owner_approved' and not owner then
      -- Its payroll or purchases with EWT are locked from the Owner's approval: only the Owner reopens them.
      raise exception 'This return is approved: only the Owner can send it back' using errcode = '42501';
    end if;
    if not (owner or private.is_assigned(f.client_id, 'reviewer')) then raise exception 'Only the client''s reviewer or the Owner can send a return back' using errcode = '42501'; end if;
    if note is null then raise exception 'Say what needs fixing' using errcode = '22023'; end if;
    update public.filing_instances set open_query = null where id = f.id;
    if f.status = 'owner_approved' then
      -- The approval's eSubmission attachments go with it; the next approval sets them again.
      update public.filing_instances set esubmission_required = false, esubmission_files = '{}' where id = f.id;
    end if;
    next_status := 'not_started';

  elsif p_action = 'client_approve' then
    if f.status <> 'reviewed' then raise exception 'Only a reviewed return can be approved by the client' using errcode = '22023'; end if;
    if private.is_client_user(f.client_id) then
      null;
    elsif owner then
      if note is null then raise exception 'Note how the client approved (e.g. email of 12 Jan)' using errcode = '22023'; end if;
    else
      raise exception 'Only the client (or the Owner on their behalf) can approve' using errcode = '42501';
    end if;
    update public.filing_instances set open_query = null where id = f.id;
    next_status := 'client_approved';

  elsif p_action = 'client_query' then
    if f.status <> 'reviewed' then raise exception 'You can ask about a return while it waits for your approval' using errcode = '22023'; end if;
    if not private.is_client_user(f.client_id) then raise exception 'Only the client can send a query' using errcode = '42501'; end if;
    if note is null then raise exception 'Write your question' using errcode = '22023'; end if;
    update public.filing_instances set open_query = note where id = f.id;
    next_status := f.status;

  elsif p_action = 'answer_query' then
    if f.open_query is null then raise exception 'There is no open query' using errcode = '22023'; end if;
    if not (owner or private.is_assigned(f.client_id)) then raise exception 'Only staff assigned to this client can answer' using errcode = '42501'; end if;
    if note is null then raise exception 'Write the answer' using errcode = '22023'; end if;
    update public.filing_instances set open_query = null where id = f.id;
    next_status := f.status;

  elsif p_action = 'owner_approve' then
    if f.status <> 'client_approved' then raise exception 'Only a client-approved return can get the final approval' using errcode = '22023'; end if;
    if not owner then
      if acting.id is null then raise exception 'Only the Owner, or the acting approver while named, gives the final approval' using errcode = '42501'; end if;
      if coalesce(f.tax_due, 0) > acting.max_tax_due then
        raise exception 'The tax due is above your approval limit of %; this return waits for the Owner', to_char(acting.max_tax_due, 'FM"₱"999,999,999,990.00') using errcode = '42501';
      end if;
      select actor into preparer from public.filing_events
        where filing_instance_id = f.id and action = 'prepare' order by created_at desc, id desc limit 1;
      if preparer = auth.uid() then raise exception 'You prepared this return; it waits for the Owner' using errcode = '42501'; end if;
    end if;
    -- The payment check comes from Collections (decision 13): the return's own item,
    -- recorded with the step. A tax due not yet on a statement counts as unpaid.
    data := (data - 'approve_unpaid' - 'advanced' - 'payment_status' - 'payment_check') || jsonb_build_object('payment_check', private.payment_check(f.id));
    data := data || jsonb_build_object('payment_status', data -> 'payment_check' ->> 'status');
    if data ->> 'payment_status' in ('partial', 'unpaid') then
      if data -> 'payment_check' ->> 'route' = 'firm_advances' and owner then
        -- The Owner chose on the return that the firm advances the tax (migration
        -- 20270129000001): approved unpaid; its item stays open in Collections.
        data := data || jsonb_build_object('approve_unpaid', true,
          'advanced', ((data -> 'payment_check' ->> 'tax_due')::numeric - (data -> 'payment_check' ->> 'tax_paid')::numeric));
      elsif data -> 'payment_check' ->> 'route' = 'firm_advances' then
        raise exception 'The firm advances the tax on this return and it is not paid yet: only the Owner approves it' using errcode = '42501';
      else
        raise exception 'The client''s payment for this return is not verified yet (%): approve once its item in Collections is paid%',
          case data ->> 'payment_status' when 'partial' then 'partly paid' else
            case when (data -> 'payment_check' ->> 'billed')::boolean then 'unpaid' else 'not on a statement yet' end end,
          case when owner then ', or choose under BIR payment that the firm advances it' else '' end
          using errcode = '22023';
      end if;
    end if;
    -- DAT attachments for eSubmission, from the worksheet (decision 15).
    if jsonb_typeof(data -> 'dat_files') = 'array' then
      select coalesce(array_agg(x order by n), '{}') into dat
        from jsonb_array_elements_text(data -> 'dat_files') with ordinality as t(x, n) where btrim(x) <> '';
      update public.filing_instances set esubmission_required = cardinality(dat) > 0, esubmission_files = dat where id = f.id;
    end if;
    if not owner then
      data := data || jsonb_build_object('acting_approver', true, 'delegation_id', acting.id, 'limit', acting.max_tax_due);
    end if;
    next_status := 'owner_approved';

  elsif p_action = 'file' then
    -- Filed & paid (decision 14).
    if f.status <> 'owner_approved' then raise exception 'Only an approved return can be filed' using errcode = '22023'; end if;
    if not (owner or private.is_assigned(f.client_id)) then raise exception 'Only staff assigned to this client can record the filing' using errcode = '42501'; end if;
    if nullif(trim(coalesce(data ->> 'filing_reference', '')), '') is null or (data ->> 'filed_on') is null then
      raise exception 'Enter the filing reference and date' using errcode = '22023';
    end if;
    if coalesce(f.tax_due, 0) > 0 and (nullif(trim(coalesce(data ->> 'payment_reference', '')), '') is null or (data ->> 'paid_on') is null) then
      raise exception 'Enter the payment reference and date' using errcode = '22023';
    end if;
    if not exists (select 1 from public.filing_files where filing_instance_id = f.id and kind = 'filed_copy' and replaced_at is null) then
      raise exception 'Attach the scanned copy (return, proof of payment and attachments) first' using errcode = '22023';
    end if;
    update public.filing_instances
      set filing_reference = trim(data ->> 'filing_reference'), filed_on = (data ->> 'filed_on')::date,
          payment_reference = nullif(trim(coalesce(data ->> 'payment_reference', '')), ''), paid_on = nullif(data ->> 'paid_on', '')::date
      where id = f.id;
    next_status := 'filed';

  else
    raise exception 'Unknown action %', p_action using errcode = '22023';
  end if;

  update public.filing_instances set status = next_status where id = f.id returning * into f;
  insert into public.filing_events (filing_instance_id, from_status, to_status, actor, note, action, data)
  values (f.id, prior_status, next_status, auth.uid(), note, p_action, data);
  if p_action = 'file' then
    perform private.on_return_filed(f.id);
    select * into f from public.filing_instances where id = f.id;
  end if;
  return f;
end;
$$;

