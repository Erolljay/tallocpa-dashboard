-- Tax not billed: two alerts, and View may send the statement link (Owner, 9 December 2026).
--
-- 1. Staff with Billing View may make the statement's share link and send it to the
--    client (Viber, Messenger, email). The link shows a statement already issued; it
--    changes nothing the client owes. Creating bills and running billing stay with Edit
--    (20270130000001).
--
-- 2. Tax not billed (public.unbilled_taxes): every return whose tax is billable today
--    (private.ready_to_bill, kind 'tax') with its status, BIR deadline and route. The
--    Billing page and Home show the urgent ones: a return already approved or filed (for
--    example a tax the firm advanced) whose tax is not on a statement, and a return due
--    within a day whose tax is not on a statement.
--
-- 3. The Owner is notified once per return ('tax_unbilled'), from the nightly job
--    (public.run_unbilled_tax_alerts): when its tax is still not billed the day before
--    the BIR deadline (or later), or once the return is approved or filed with its tax
--    not billed.

-- ---------------------------------------------------------------------------
-- 1. The share link with View.
-- ---------------------------------------------------------------------------
create or replace function public.soa_share_token(p_soa uuid, p_renew boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t text;
  c uuid;
begin
  select share_token, client_id into t, c from public.soas where id = p_soa for update;
  if not found then
    if not private.is_owner() then
      raise exception 'Only the Owner or the client''s staff with Billing access share statements' using errcode = '42501';
    end if;
    raise exception 'Statement not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or c = any (private.billing_client_ids('view'))) then
    raise exception 'Only the Owner or the client''s staff with Billing access share statements' using errcode = '42501';
  end if;
  if t is null or p_renew then
    update public.soas set share_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where id = p_soa returning share_token into t;
  end if;
  return t;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Tax not billed.
-- ---------------------------------------------------------------------------

/** Tax lines billable on the date and not on a statement, every client. */
create or replace function private.unbilled_taxes(p_date date)
returns table (
  client_id uuid,
  filing_instance_id uuid,
  form text,
  period_label text,
  status text,
  due_date date,
  days_to_due integer,
  amount numeric(18, 2),
  bir_payment text,
  urgent boolean
)
language sql stable security definer set search_path = '' as $$
  select r.client_id, f.id, f.form, f.period_label, f.status, f.due_date, (f.due_date - p_date)::integer, r.amount, f.bir_payment,
         f.status in ('owner_approved', 'filed') or f.due_date - p_date <= 1
  from private.ready_to_bill(p_date) r
  join public.filing_instances f on f.id = r.filing_instance_id
  where r.kind = 'tax'
$$;

/**
 * Tax not billed, for the Billing page and Home: the Owner sees every active or
 * onboarding client; staff with Billing access their assigned clients.
 */
create or replace function public.unbilled_taxes(p_date date default null)
returns table (
  client_id uuid,
  client_code text,
  client_name text,
  filing_instance_id uuid,
  form text,
  period_label text,
  status text,
  due_date date,
  days_to_due integer,
  amount numeric(18, 2),
  bir_payment text,
  urgent boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean := private.is_owner();
  mine uuid[] := private.billing_client_ids('view');
begin
  if not v_owner and coalesce(private.module_level('billing'), 'none') not in ('view', 'edit') then
    raise exception 'Billing is not open to you. Ask the Owner for Billing access.' using errcode = '42501';
  end if;
  return query
    select u.client_id, cl.code, cl.name, u.filing_instance_id, u.form, u.period_label, u.status, u.due_date, u.days_to_due, u.amount, u.bir_payment, u.urgent
    from private.unbilled_taxes(coalesce(p_date, private.manila_today())) u
    join public.clients cl on cl.id = u.client_id
    where cl.status in ('onboarding', 'active')
      and (v_owner or cl.id = any (mine))
    order by u.urgent desc, u.due_date, cl.name, u.form;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The Owner's notice, once per return.
-- ---------------------------------------------------------------------------
do $$
declare
  def text;
begin
  select pg_get_constraintdef(c.oid) into def
  from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  if def is not null and position('tax_unbilled' in def) = 0 then
    execute 'alter table public.notifications drop constraint notifications_kind_check';
    execute 'alter table public.notifications add constraint notifications_kind_check '
      || replace(def, 'ARRAY[', 'ARRAY[''tax_unbilled''::text, ');
  end if;
end;
$$;

/**
 * Nightly (02:00 Manila): tells the Owner of each urgent tax line not billed, once per
 * return. Returns how many notices were sent.
 */
create or replace function public.run_unbilled_tax_alerts(p_date date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d date := coalesce(p_date, private.manila_today());
  u record;
  n integer := 0;
  v_href text;
begin
  for u in
    select x.*, cl.name as client_name
    from private.unbilled_taxes(d) x
    join public.clients cl on cl.id = x.client_id
    where x.urgent and cl.status in ('onboarding', 'active')
    order by x.due_date, cl.name
  loop
    v_href := '/app/collections/' || u.client_id || '#tax-' || u.filing_instance_id;
    continue when exists (select 1 from public.notifications nt where nt.kind = 'tax_unbilled' and nt.href = v_href);
    perform private.notify(
      private.owner_ids(), 'tax_unbilled',
      'Tax not billed: ' || u.form || ' ' || u.period_label || ', ' || u.client_name,
      case
        when u.status in ('owner_approved', 'filed') then
          'The return is ' || case u.status when 'filed' then 'filed' else 'approved' end || ' but its tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00')
          || ' is not on a statement. Bill the client from Billing.'
        when u.days_to_due < 0 then
          'The BIR deadline was ' || to_char(u.due_date, 'FMMonth FMDD, YYYY') || ' and the tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00') || ' is not on a statement.'
        else
          'The BIR deadline is ' || to_char(u.due_date, 'FMMonth FMDD, YYYY') || ' and the tax of ₱' || to_char(u.amount, 'FM999,999,999,990.00') || ' is not on a statement yet.'
      end,
      v_href, u.client_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function private.unbilled_taxes(date) from public, anon, authenticated;
revoke all on function public.unbilled_taxes(date) from public, anon;
grant execute on function public.unbilled_taxes(date) to authenticated;
revoke all on function public.run_unbilled_tax_alerts(date) from public, anon, authenticated;
grant execute on function public.run_unbilled_tax_alerts(date) to service_role;
