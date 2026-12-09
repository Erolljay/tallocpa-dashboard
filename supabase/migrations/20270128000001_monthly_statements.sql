-- One statement of account per client per month (Owner, 9 Dec 2026).
--
-- Until now every billing run made its own statement (TC-0042-2026-11-10, then
-- TC-0042-2026-11-20 for VAT). Now a client has one statement for each month:
--   * the month is the month the items are billed in (the billing date's month);
--   * the first run in a month issues the statement, reference TC-0042-2026-11;
--   * a later run in the same month adds its items to that statement;
--   * each line keeps its own due date (a tax line its BIR deadline) and the
--     statement's "pay by" date moves out to the latest billing date + the
--     brand's payment days, never earlier;
--   * the client is told when items are added to a statement already issued.
-- Statements issued before this migration keep their references; a later run in
-- one of those months adds to the latest statement of that month.

alter table public.soas
  add column billing_month date generated always as (billing_date - (extract(day from billing_date)::integer - 1)) stored,
  -- False for statements issued before this migration (more than one may share a month).
  add column monthly boolean not null default false;
alter table public.soas alter column monthly set default true;

create unique index soas_one_per_month on public.soas (client_id, billing_month) where monthly;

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

  if c.payment_mode = 'firm_remits' then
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
