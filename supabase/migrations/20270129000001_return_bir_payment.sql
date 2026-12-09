-- Who pays the BIR, chosen on each return (Owner, 9 Dec 2026).
--
-- A client's payment mode (firm_remits / client_pays_direct) is the usual arrangement.
-- The Owner can now choose differently for one return, before the final approval:
--
--   client_pays_us   The client pays us and we remit (the usual for firm_remits). The
--                    return's tax is billed on the statement; the final approval waits
--                    until its item in Collections is paid (decision 13).
--   firm_advances    We pay the BIR now and the client pays us back. The tax is billed
--                    the same way, but the Owner's final approval does not wait for the
--                    payment: the item stays open in Collections as the client's advance
--                    (Q25, Q32 "Advances to clients – taxes"). The acting approver never
--                    approves an advance unpaid. A reason is required.
--   client_pays_bir  The client pays the BIR directly for this return (the usual for
--                    client_pays_direct). Nothing is billed; an unpaid item already on a
--                    statement is waived, and brought back if the Owner changes it again.
--                    Refused once the client has paid part of the item to us. Filed & paid
--                    then books the client's own payment in their Books, as for a direct
--                    client.
--
-- filing_instances.bir_payment is null while the return follows the client's usual
-- arrangement. Each change is a step in the return's history ('set_bir_payment').

alter table public.filing_instances
  add column bir_payment text check (bir_payment in ('client_pays_us', 'firm_advances', 'client_pays_bir'));

comment on column public.filing_instances.bir_payment is
  'Who pays the BIR for this return when it differs from the client''s payment mode; null follows the client (migration 20270129000001).';

/** The BIR payment a client's payment mode means for its returns. */
create or replace function private.default_bir_payment(p_mode text) returns text
language sql immutable set search_path = '' as $$
  select case when p_mode = 'firm_remits' then 'client_pays_us' else 'client_pays_bir' end
$$;

/** Who pays the BIR for this return: its own choice, else the client's payment mode. */
create or replace function private.filing_bir_payment(p_filing uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(f.bir_payment, private.default_bir_payment(c.payment_mode))
  from public.filing_instances f join public.clients c on c.id = f.client_id
  where f.id = p_filing
$$;

-- ---------------------------------------------------------------------------
-- The Owner's choice on the return.
-- ---------------------------------------------------------------------------
create or replace function public.set_filing_bir_payment(p_filing uuid, p_route text, p_reason text default null)
returns public.filing_instances
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
  usual text;
  prior text;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  waive_text constant text := 'The client pays the BIR directly for this return';
  d record;
begin
  perform private.require_owner();
  if p_route is null or p_route not in ('client_pays_us', 'firm_advances', 'client_pays_bir') then
    raise exception 'Choose who pays the BIR for this return' using errcode = '22023';
  end if;
  select * into f from public.filing_instances where id = p_filing for update;
  if f.id is null then raise exception 'Filing not found' using errcode = 'P0002'; end if;
  if f.status not in ('not_started', 'prepared', 'reviewed', 'client_approved') then
    raise exception 'Who pays the BIR is settled at the final approval: this return is already approved' using errcode = '22023';
  end if;
  select private.default_bir_payment(payment_mode) into usual from public.clients where id = f.client_id;
  prior := coalesce(f.bir_payment, usual);
  if prior = p_route then return f; end if;
  if p_route <> usual and reason is null then
    raise exception 'Say why this return is paid differently from the client''s usual arrangement' using errcode = '22023';
  end if;
  if length(coalesce(reason, '')) > 500 then raise exception 'Keep the reason under 500 characters' using errcode = '22023'; end if;

  select b.id, b.paid, b.waived_at, b.waive_reason into d
    from public.due_balances b where b.filing_instance_id = f.id;
  if p_route = 'client_pays_bir' then
    if coalesce(d.paid, 0) > 0 then
      raise exception 'The client has already paid % toward this return''s item in Collections: void that payment first, or keep the return with us',
        to_char(d.paid, 'FM"₱"999,999,999,990.00') using errcode = '22023';
    end if;
    if d.id is not null and d.waived_at is null then
      update public.client_dues set waived_at = now(), waived_by = auth.uid(), waive_reason = waive_text where id = d.id;
    end if;
  elsif d.id is not null and d.waived_at is not null and d.waive_reason = waive_text then
    -- Back with us: the item waived when the client was to pay the BIR is billed again.
    update public.client_dues set waived_at = null, waived_by = null, waive_reason = null where id = d.id;
  end if;

  update public.filing_instances set bir_payment = nullif(p_route, usual) where id = f.id returning * into f;
  insert into public.filing_events (filing_instance_id, from_status, to_status, actor, note, action, data)
  values (f.id, f.status, f.status, auth.uid(), reason, 'set_bir_payment', jsonb_build_object('route', p_route, 'from', prior));
  return f;
end;
$$;

-- ---------------------------------------------------------------------------
-- The payment check: the return's own BIR payment instead of the client's mode.
-- ---------------------------------------------------------------------------
create or replace function private.payment_check(p_filing uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  f public.filing_instances;
  route text;
  usual text;
  tax_amount numeric(18, 2) := 0;
  tax_paid numeric(18, 2) := 0;
  tax_status text := 'not_applicable';
  billed boolean := false;
  other_open numeric(18, 2);
begin
  select * into f from public.filing_instances where id = p_filing;
  route := private.filing_bir_payment(f.id);
  select private.default_bir_payment(payment_mode) into usual from public.clients where id = f.client_id;
  if route <> 'client_pays_bir' and coalesce(f.tax_due, 0) > 0 then
    tax_amount := f.tax_due;
    select coalesce(sum(paid), 0), count(*) > 0 into tax_paid, billed
      from public.due_balances where filing_instance_id = f.id and waived_at is null;
    tax_status := case when tax_paid >= tax_amount then 'paid' when tax_paid > 0 then 'partial' else 'unpaid' end;
  end if;
  -- Shown beside the check, not part of it (decision 13).
  select coalesce(sum(open_amount), 0) into other_open from public.due_balances
    where client_id = f.client_id and kind <> 'tax' and open_amount > 0 and due_on <= private.manila_today();
  return jsonb_build_object(
    'status', tax_status,
    'tax_status', tax_status,
    'tax_due', tax_amount,
    'tax_paid', tax_paid,
    'billed', billed,
    'other_open', other_open,
    'route', route,
    'usual_route', usual
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Billing: returns are billed by their own BIR payment. Unchanged otherwise.
-- ---------------------------------------------------------------------------
create or replace function private.ready_to_bill(p_date date, p_client uuid default null)
returns table (
  client_id uuid,
  kind text,
  description text,
  amount numeric(18, 2),
  reason text,
  days_to_due integer,
  filing_instance_id uuid,
  due_id uuid,
  period_month date
)
language sql stable security definer set search_path = '' as $$
  -- Every retainer month up to the billing month not yet billed (or waived).
  select rm.client_id, 'retainer', 'Monthly retainer, ' || trim(to_char(rm.first_day, 'FMMonth YYYY')),
         rm.amount, case when rm.first_day = date_trunc('month', p_date)::date then 'retainer' else 'retainer_unbilled' end,
         null::integer, null::uuid, null::uuid, rm.first_day
  from (
    select e.client_id, m.first_day::date as first_day, sum(e.monthly_retainer)::numeric(18, 2) as amount
    from public.engagements e
    cross join lateral generate_series(
      date_trunc('month', e.start_date),
      date_trunc('month', least(coalesce(e.end_date, p_date), p_date)),
      interval '1 month'
    ) as m (first_day)
    where (p_client is null or e.client_id = p_client)
      and (e.status = 'active' or e.end_date is not null)
      and e.start_date <= p_date
    group by e.client_id, m.first_day
    having sum(e.monthly_retainer) > 0
  ) rm
  where not exists (
    select 1 from public.client_dues d where d.client_id = rm.client_id and d.kind = 'retainer' and d.period_month = rm.first_day
  )

  union all

  -- Returns the firm remits (this return's BIR payment: the client pays us, or the firm
  -- advances it): approved by the client, or reviewed and two days or less from the BIR deadline.
  -- Catch-up returns were paid when they were filed: never billed.
  select f.client_id, 'tax', 'Tax due, ' || f.form || ' ' || f.period_label, f.tax_due::numeric(18, 2),
         case when f.status = 'reviewed' then 'due_soon' else 'client_approved' end,
         (f.due_date - p_date)::integer, f.id, null::uuid, null::date
  from public.filing_instances f
  join public.clients cl on cl.id = f.client_id
  where (p_client is null or f.client_id = p_client)
    and coalesce(f.bir_payment, private.default_bir_payment(cl.payment_mode)) <> 'client_pays_bir'
    and coalesce(f.tax_due, 0) > 0
    and (f.status in ('client_approved', 'owner_approved', 'filed') or (f.status = 'reviewed' and p_date >= f.due_date - 2))
    and not f.catch_up
    and not private.catch_up_covers(f.client_id, f.period_end)
    and not exists (select 1 from public.client_dues d where d.filing_instance_id = f.id)

  union all

  -- Contributions and other charges entered and not yet on a statement.
  select d.client_id, d.kind, d.description, d.amount, 'charge', null::integer, null::uuid, d.id, null::date
  from public.client_dues d
  where (p_client is null or d.client_id = p_client) and d.soa_id is null and d.waived_at is null
$$;

create or replace function private.bill_client(p_client uuid, p_billing_date date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  s public.soas;
  changed integer := 0;
  added integer := 0;
  issued boolean := false;
  n integer;
  total numeric;
begin
  select cl.id, cl.code, cl.payment_mode, b.soa_payment_days into c
    from public.clients cl join public.brands b on b.id = cl.brand_id
    where cl.id = p_client;
  if c.id is null then raise exception 'Client not found' using errcode = 'P0002'; end if;

  -- Any client: a return of a client who pays the BIR directly can be billed when the Owner
  -- chose so on the return (its BIR payment).
  if true then
    -- A return re-prepared with a different tax due updates its due, if no more than that is paid.
    update public.client_dues d set amount = f.tax_due
      from public.filing_instances f, public.due_balances b
      where d.filing_instance_id = f.id and b.id = d.id and d.client_id = c.id and d.waived_at is null
        and f.tax_due > 0 and d.amount <> f.tax_due and f.tax_due >= b.paid;
    get diagnostics n = row_count;
    changed := changed + n;
  end if;

  -- The month's statement (the latest one, for months issued before monthly statements).
  select * into s from public.soas
    where client_id = c.id and billing_month = p_billing_date - (extract(day from p_billing_date)::integer - 1)
    order by billing_date desc, created_at desc
    limit 1
    for update;
  -- A statement only when there is something on it.
  if s.id is null and exists (select 1 from private.ready_to_bill(p_billing_date, c.id)) then
    insert into public.soas (client_id, billing_date, reference, due_on, created_by)
    values (c.id, p_billing_date, c.code || '-' || to_char(p_billing_date, 'YYYY-MM'), p_billing_date + c.soa_payment_days, auth.uid())
    returning * into s;
    changed := changed + 1;
    issued := true;
  end if;
  if s.id is null then
    return changed > 0;
  end if;

  -- Billed later in the month: the statement is paid by the latest billing date + payment days.
  if not issued and p_billing_date + c.soa_payment_days > s.due_on then
    update public.soas set due_on = p_billing_date + c.soa_payment_days where id = s.id returning * into s;
  end if;

  -- Every retainer month not yet billed goes on the statement, each its own due.
  insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on, period_month, created_by)
  select c.id, s.id, 'retainer', r.description, r.amount, s.due_on, r.period_month, auth.uid()
  from private.ready_to_bill(p_billing_date, c.id) r
  where r.kind = 'retainer'
  order by r.period_month;
  get diagnostics n = row_count;
  added := added + n;

  insert into public.client_dues (client_id, soa_id, kind, description, amount, due_on, filing_instance_id, created_by)
  select c.id, s.id, 'tax', r.description, r.amount, f.due_date, f.id, auth.uid()
  from private.ready_to_bill(p_billing_date, c.id) r
  join public.filing_instances f on f.id = r.filing_instance_id
  where r.kind = 'tax';
  get diagnostics n = row_count;
  added := added + n;

  -- Contributions and other charges entered since the last billing.
  update public.client_dues set soa_id = s.id where client_id = c.id and soa_id is null and waived_at is null;
  get diagnostics n = row_count;
  added := added + n;
  changed := changed + added;

  -- A statement issued earlier this month got new items: tell the client (a new one is
  -- announced by the soas insert trigger).
  if not issued and added > 0 then
    select coalesce(sum(amount), 0) into total from public.client_dues where soa_id = s.id;
    perform private.notify(private.client_portal_ids(c.id), 'statement_issued',
      'Statement of account updated: ₱' || to_char(total, 'FM999,999,999,990.00'),
      'New items were added to statement ' || s.reference || ', due ' || to_char(s.due_on, 'FMMonth FMDD, YYYY') || '. Pay through any channel in Billing and upload the proof.',
      '/portal/billing/' || s.id, c.id);
  end if;

  if private.apply_credit(c.id) > 0 then changed := changed + 1; end if;
  return changed > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- Filed & paid: a return the client pays the BIR for books their own payment.
-- Unchanged otherwise.
-- ---------------------------------------------------------------------------
create or replace function private.book_direct_payment(p_filing uuid, p_raise boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
  mode text;
  e uuid;
  row_id uuid;
begin
  select * into f from public.filing_instances where id = p_filing;
  mode := private.filing_bir_payment(f.id);
  if f.id is null or mode <> 'client_pays_bir' or coalesce(f.tax_due, 0) <= 0 or f.paid_on is null
     or f.form not in ('0619-E', '1601-EQ', '1601-C', '2550Q', '2550M') then
    return null;
  end if;
  delete from public.return_book_entries where filing_instance_id = f.id and kind = 'dues_payment' and allocation_id is null and status in ('failed', 'skipped');
  if exists (select 1 from public.return_book_entries where filing_instance_id = f.id and kind = 'dues_payment' and allocation_id is null and status = 'posted') then
    return null;
  end if;
  begin
    e := private.post_dues_entry(f.client_id, f.paid_on, f.tax_due, private.dues_payable_account(f.client_id, f.form, 'tax'),
           private.dues_cash_account(f.client_id, 'transfer'), 'Bureau of Internal Revenue',
           'Payment of ' || f.form || ' ' || f.period_label || ' to the BIR', f.payment_reference);
    insert into public.return_book_entries (client_id, kind, filing_instance_id, entry_date, amount, status, entry_id)
    values (f.client_id, 'dues_payment', f.id, f.paid_on, f.tax_due, 'posted', e)
    returning id into row_id;
  exception when others then
    if p_raise then raise; end if;
    insert into public.return_book_entries (client_id, kind, filing_instance_id, entry_date, amount, status, note)
    values (f.client_id, 'dues_payment', f.id, f.paid_on, f.tax_due, case when sqlstate = 'P0002' then 'skipped' else 'failed' end, sqlerrm)
    returning id into row_id;
  end;
  return row_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- The final approval: a return the firm advances is approved by the Owner unpaid.
-- Unchanged otherwise.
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
    if f.status not in ('prepared', 'reviewed', 'client_approved') then
      raise exception 'Only a return not yet approved by the Owner can be sent back' using errcode = '22023';
    end if;
    if not (owner or private.is_assigned(f.client_id, 'reviewer')) then raise exception 'Only the client''s reviewer or the Owner can send a return back' using errcode = '42501'; end if;
    if note is null then raise exception 'Say what needs fixing' using errcode = '22023'; end if;
    update public.filing_instances set open_query = null where id = f.id;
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

revoke execute on function private.default_bir_payment(text) from public, anon, authenticated;
revoke execute on function private.filing_bir_payment(uuid) from public, anon, authenticated;
revoke execute on function public.set_filing_bir_payment(uuid, text, text) from public, anon;
grant execute on function public.set_filing_bir_payment(uuid, text, text) to authenticated;
