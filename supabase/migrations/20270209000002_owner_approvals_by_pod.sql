-- The Owner's approvals by pod (Owner, 26 December 2026).
--
-- The final approval stays with the Owner. What changes is how it is given: one list per
-- pod, with the exceptions to open and the rest approved together. A pod is a client's
-- reviewer and the staff who prepare for that reviewer's clients, so it follows from the
-- team already on each client (staff_assignments); there is nothing else to keep.
--
--   owner_approval_rules   what the Owner opens before approving. Until the Owner saves
--                          the choices nothing can be approved together.
--   owner_key_clients      the clients the Owner always opens. Owner only.
--   client_flags           a reviewer tells the Owner a client is not following the
--                          system. An open flag always makes that client's returns and
--                          bills an exception. Staff only; never the client.
--
-- Approving together calls advance_filing() for each return, so every check of the final
-- approval runs on each one (the status, the client's payment, the books) and each gets
-- its own entry with who approved it. A return that fails stays on the list with why.

create table public.owner_approval_rules (
  -- One row.
  id boolean primary key default true check (id),
  returns_saved_at timestamptz,
  open_tax_over numeric(18, 2) check (open_tax_over >= 0),
  open_key_clients boolean not null default false,
  open_firm_advances boolean not null default false,
  open_sent_back boolean not null default false,
  open_past_due boolean not null default false,
  bills_saved_at timestamptz,
  bill_over numeric(18, 2) check (bill_over >= 0),
  bill_key_clients boolean not null default false,
  bill_typed_items boolean not null default false,
  bill_first boolean not null default false,
  saved_by uuid references auth.users (id)
);
insert into public.owner_approval_rules default values;

create table public.owner_key_clients (
  client_id uuid primary key references public.clients (id) on delete cascade,
  added_by uuid references auth.users (id),
  added_at timestamptz not null default now()
);

create table public.client_flags (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  note text not null check (length(btrim(note)) between 1 and 500),
  raised_by uuid references auth.users (id),
  raised_at timestamptz not null default now(),
  cleared_by uuid references auth.users (id),
  cleared_at timestamptz
);
create unique index client_flags_one_open on public.client_flags (client_id) where cleared_at is null;

create trigger audit after insert or update or delete on public.owner_approval_rules for each row execute function private.audit();
create trigger audit after insert or update or delete on public.owner_key_clients for each row execute function private.audit();
create trigger audit after insert or update or delete on public.client_flags for each row execute function private.audit();

-- Read only; every change goes through the functions below.
alter table public.owner_approval_rules enable row level security;
alter table public.owner_key_clients enable row level security;
alter table public.client_flags enable row level security;
create policy owner_approval_rules_read on public.owner_approval_rules for select to authenticated using (private.is_owner());
create policy owner_key_clients_read on public.owner_key_clients for select to authenticated using (private.is_owner());
create policy client_flags_read on public.client_flags for select to authenticated
  using (private.is_owner() or (private.is_staff() and private.can_access_client(client_id)));

-- ---------------------------------------------------------------------------
-- The Owner's choices, key clients and the reviewer's flag.
-- ---------------------------------------------------------------------------
create or replace function private.require_approver() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then
    raise exception 'Only the Owner approves here' using errcode = '42501';
  end if;
end;
$$;

/** Saves what the Owner opens first, for returns or for bills. A blank amount means no amount. */
create or replace function public.save_approval_rules(p_kind text, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  yes jsonb := coalesce(p_rules, '{}'::jsonb);
  over numeric := nullif(btrim(coalesce(yes ->> 'over', '')), '')::numeric;
begin
  perform private.require_approver();
  if over < 0 or round(over, 2) <> over then raise exception 'Enter an amount of zero or more, with at most two decimals' using errcode = '22023'; end if;
  if p_kind = 'returns' then
    update public.owner_approval_rules set
      returns_saved_at = now(), saved_by = auth.uid(), open_tax_over = over,
      open_key_clients = coalesce((yes ->> 'key_clients')::boolean, false),
      open_firm_advances = coalesce((yes ->> 'firm_advances')::boolean, false),
      open_sent_back = coalesce((yes ->> 'sent_back')::boolean, false),
      open_past_due = coalesce((yes ->> 'past_due')::boolean, false)
      where id;
  elsif p_kind = 'bills' then
    update public.owner_approval_rules set
      bills_saved_at = now(), saved_by = auth.uid(), bill_over = over,
      bill_key_clients = coalesce((yes ->> 'key_clients')::boolean, false),
      bill_typed_items = coalesce((yes ->> 'typed_items')::boolean, false),
      bill_first = coalesce((yes ->> 'first_bill')::boolean, false)
      where id;
  else
    raise exception 'Choose returns or bills' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.set_key_client(p_client uuid, p_key boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_approver();
  if not exists (select 1 from public.clients where id = p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if p_key then
    insert into public.owner_key_clients (client_id, added_by) values (p_client, auth.uid()) on conflict do nothing;
  else
    delete from public.owner_key_clients where client_id = p_client;
  end if;
end;
$$;

/** The client's reviewer (or the Owner) says the client is not following the system; again to change the note. */
create or replace function public.flag_client(p_client uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not (private.is_owner() or private.is_assigned(p_client, 'reviewer')) then
    raise exception 'Only the client''s reviewer or the Owner flags a client' using errcode = '42501';
  end if;
  if v_note = '' then raise exception 'Say what the client is not following' using errcode = '22023'; end if;
  if length(v_note) > 500 then raise exception 'Keep the note under 500 characters' using errcode = '22023'; end if;
  insert into public.client_flags (client_id, note, raised_by) values (p_client, v_note, auth.uid())
    on conflict (client_id) where cleared_at is null
    do update set note = excluded.note, raised_by = excluded.raised_by, raised_at = now();
end;
$$;

create or replace function public.clear_client_flag(p_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_owner() or private.is_assigned(p_client, 'reviewer')) then
    raise exception 'Only the client''s reviewer or the Owner clears the flag' using errcode = '42501';
  end if;
  update public.client_flags set cleared_at = now(), cleared_by = auth.uid() where client_id = p_client and cleared_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Returns waiting for the final approval, by pod.
-- ---------------------------------------------------------------------------

/**
 * Every return at the final approval, with its pod, the payment check and why the Owner
 * opens it. `reasons` empty and `can_approve` true = it can be approved with the rest.
 */
create or replace function private.returns_for_owner(p_filing uuid default null)
returns table (
  filing_id uuid, client_id uuid, client_code text, client_name text, form text, period_label text, due_date date,
  tax_due numeric(18, 2), pod_user uuid, pod_name text, prepared_by text, reviewed_by text,
  payment_status text, payment_route text, tax_billed boolean, bill_held uuid,
  flag_note text, can_approve boolean, reasons text[]
)
language sql stable security definer set search_path = '' as $$
  with r as (select * from public.owner_approval_rules limit 1),
  f as (
    select fi.*, cl.code, cl.name as cl_name, private.payment_check(fi.id) as pay,
      (select sa.user_id from public.staff_assignments sa where sa.client_id = fi.client_id and sa.role = 'reviewer' order by sa.created_at, sa.user_id limit 1) as pod,
      (select e.actor from public.filing_events e where e.filing_instance_id = fi.id and e.action = 'prepare' order by e.created_at desc, e.id desc limit 1) as preparer,
      (select e.actor from public.filing_events e where e.filing_instance_id = fi.id and e.action = 'review' order by e.created_at desc, e.id desc limit 1) as checker,
      (select d.soa_id from public.client_dues d where d.filing_instance_id = fi.id and d.soa_id is not null and d.checked_at is null and d.waived_at is null) as held,
      (select cf.note from public.client_flags cf where cf.client_id = fi.client_id and cf.cleared_at is null) as flag
    from public.filing_instances fi
    join public.clients cl on cl.id = fi.client_id
    where fi.status = 'client_approved' and cl.status in ('onboarding', 'active')
      and (p_filing is null or fi.id = p_filing)
      and public.filing_books_ready(fi.id) is not false
  )
  select f.id, f.client_id, f.code, f.cl_name, f.form, f.period_label, f.due_date, f.tax_due::numeric(18, 2),
    f.pod, ps.full_name, pp.full_name, pr.full_name,
    f.pay ->> 'status', f.pay ->> 'route', (f.pay ->> 'billed')::boolean, f.held, f.flag,
    -- What advance_filing() lets the Owner approve.
    f.pay ->> 'status' not in ('partial', 'unpaid') or f.pay ->> 'route' = 'firm_advances',
    array_remove(array[
      case when f.flag is not null then 'flagged' end,
      case when r.open_key_clients and exists (select 1 from public.owner_key_clients k where k.client_id = f.client_id) then 'key_client' end,
      case when f.tax_due > r.open_tax_over then 'tax_over' end,
      case when r.open_firm_advances and f.pay ->> 'route' = 'firm_advances' and f.pay ->> 'status' in ('partial', 'unpaid') then 'firm_advances' end,
      case when r.open_sent_back and exists (select 1 from public.filing_events e where e.filing_instance_id = f.id and e.action = 'kick_back') then 'sent_back' end,
      case when r.open_past_due and f.due_date < private.manila_today() then 'past_due' end
    ], null)
  from f cross join r
  left join public.staff_profiles ps on ps.user_id = f.pod
  left join public.staff_profiles pp on pp.user_id = f.preparer
  left join public.staff_profiles pr on pr.user_id = f.checker
$$;

create or replace function public.returns_for_owner()
returns table (
  filing_id uuid, client_id uuid, client_code text, client_name text, form text, period_label text, due_date date,
  tax_due numeric(18, 2), pod_user uuid, pod_name text, prepared_by text, reviewed_by text,
  payment_status text, payment_route text, tax_billed boolean, bill_held uuid,
  flag_note text, can_approve boolean, reasons text[]
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_approver();
  return query select * from private.returns_for_owner() q order by q.pod_name nulls last, q.due_date, q.client_name, q.form;
end;
$$;

/**
 * The final approval of several returns: [{id, tax_due, dat_files}], as the Owner saw
 * them. Each goes through advance_filing(); an exception, a changed amount or a failed
 * check leaves that return on the list. Returns {approved: n, left: [{id, why}]}.
 */
create or replace function public.approve_returns_together(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  q record;
  done integer := 0;
  kept jsonb := '[]'::jsonb;
  batch uuid := gen_random_uuid();
  why text;
begin
  perform private.require_approver();
  if (select returns_saved_at from public.owner_approval_rules limit 1) is null then
    raise exception 'Choose what you open first; then the rest can be approved together' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Tick the returns to approve' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 300 then raise exception 'Approve at most 300 returns at a time' using errcode = '22023'; end if;
  for item in select * from jsonb_array_elements(p_items) loop
    why := null;
    select * into q from private.returns_for_owner((item ->> 'id')::uuid);
    if not found then
      why := 'No longer waiting for your approval';
    elsif q.tax_due is distinct from (item ->> 'tax_due')::numeric then
      why := 'The tax due changed after you opened the list';
    elsif cardinality(q.reasons) > 0 then
      why := 'One of the returns you open first';
    else
      begin
        perform public.advance_filing(q.filing_id, 'owner_approve', null,
          jsonb_build_object('together', true, 'batch', batch)
          || case when jsonb_typeof(item -> 'dat_files') = 'array' then jsonb_build_object('dat_files', item -> 'dat_files') else '{}'::jsonb end);
        done := done + 1;
      exception when others then
        why := sqlerrm;
      end;
    end if;
    if why is not null then kept := kept || jsonb_build_object('id', item ->> 'id', 'why', why); end if;
  end loop;
  return jsonb_build_object('approved', done, 'left', kept);
end;
$$;

-- ---------------------------------------------------------------------------
-- Bills waiting for the Owner's check, by pod (the hold itself: 20270209000001).
-- ---------------------------------------------------------------------------
create or replace function private.bills_for_owner(p_soa uuid default null)
returns table (
  soa_id uuid, reference text, billing_month date, due_on date, client_id uuid, client_code text, client_name text,
  pod_user uuid, pod_name text, billed_by text, billed_at timestamptz, total numeric(18, 2), already_sent numeric(18, 2), last_month numeric(18, 2),
  lines jsonb, tax_deadline date, flag_note text, returned_at timestamptz, returned_note text, reasons text[]
)
language sql stable security definer set search_path = '' as $$
  with r as (select * from public.owner_approval_rules limit 1),
  b as (
    select s.*, cl.code, cl.name as cl_name,
      (select sa.user_id from public.staff_assignments sa where sa.client_id = s.client_id and sa.role = 'reviewer' order by sa.created_at, sa.user_id limit 1) as pod,
      h.total, h.lines, h.tax_deadline, h.typed, h.changed, h.who, h.at,
      (select sum(d.amount) from public.client_dues d where d.soa_id = s.id and d.checked_at is not null and d.waived_at is null) as already,
      (select sum(d.amount) from public.client_dues d join public.soas x on x.id = d.soa_id
        where x.client_id = s.client_id and x.billing_month = (s.billing_month - interval '1 month')::date and d.checked_at is not null and d.waived_at is null) as before,
      (select cf.note from public.client_flags cf where cf.client_id = s.client_id and cf.cleared_at is null) as flag
    from public.soas s
    join public.clients cl on cl.id = s.client_id
    join lateral (
      select sum(d.amount) as total,
        jsonb_agg(jsonb_build_object(
          'id', d.id, 'kind', d.kind, 'description', d.description, 'amount', d.amount, 'due_on', d.due_on,
          'filing_id', d.filing_instance_id, 'sent_amount', d.sent_amount, 'by', w.full_name
        ) order by case d.kind when 'retainer' then 0 when 'tax' then 1 when 'contribution' then 2 else 3 end, d.due_on, d.description) as lines,
        min(d.due_on) filter (where d.kind = 'tax') as tax_deadline,
        bool_or(d.kind = 'other') as typed,
        bool_or(d.sent_amount is not null) as changed,
        (array_agg(w.full_name order by d.created_at desc))[1] as who,
        max(d.created_at) as at
      from public.client_dues d left join public.staff_profiles w on w.user_id = d.created_by
      where d.soa_id = s.id and d.checked_at is null and d.waived_at is null
    ) h on h.total is not null
    where cl.status in ('onboarding', 'active') and (p_soa is null or s.id = p_soa)
  )
  select b.id, b.reference, b.billing_month, b.due_on, b.client_id, b.code, b.cl_name, b.pod, ps.full_name, b.who, b.at,
    b.total::numeric(18, 2), coalesce(b.already, 0)::numeric(18, 2), b.before::numeric(18, 2), b.lines, b.tax_deadline, b.flag, br.returned_at, br.note,
    array_remove(array[
      case when b.flag is not null then 'flagged' end,
      case when b.changed then 'changed' end,
      case when r.bill_key_clients and exists (select 1 from public.owner_key_clients k where k.client_id = b.client_id) then 'key_client' end,
      case when b.total > r.bill_over then 'bill_over' end,
      case when r.bill_typed_items and b.typed then 'typed_items' end,
      case when r.bill_first and not exists (select 1 from public.soas x where x.client_id = b.client_id and x.released_at is not null) then 'first_bill' end
    ], null)
  from b cross join r
  left join public.staff_profiles ps on ps.user_id = b.pod
  left join public.bill_returns br on br.soa_id = b.id
$$;

create or replace function public.bills_for_owner()
returns table (
  soa_id uuid, reference text, billing_month date, due_on date, client_id uuid, client_code text, client_name text,
  pod_user uuid, pod_name text, billed_by text, billed_at timestamptz, total numeric(18, 2), already_sent numeric(18, 2), last_month numeric(18, 2),
  lines jsonb, tax_deadline date, flag_note text, returned_at timestamptz, returned_note text, reasons text[]
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_approver();
  return query select * from private.bills_for_owner() q order by q.pod_name nulls last, q.tax_deadline nulls last, q.client_name;
end;
$$;

/**
 * The Owner checks bills: [{id, total}], as seen. Each checked bill goes to its client at
 * once. With p_together, an exception stays on the list. Returns {sent: n, left: [{id, why}]}.
 */
create or replace function public.check_bills(p_items jsonb, p_together boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  q record;
  done integer := 0;
  kept jsonb := '[]'::jsonb;
  why text;
begin
  perform private.require_approver();
  if coalesce(p_together, true) and (select bills_saved_at from public.owner_approval_rules limit 1) is null then
    raise exception 'Choose what you open first; then the rest can be approved together' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Tick the bills to approve' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 300 then raise exception 'Approve at most 300 bills at a time' using errcode = '22023'; end if;
  for item in select * from jsonb_array_elements(p_items) loop
    why := null;
    -- The statement first, so nothing is added to it between the check and the release.
    perform 1 from public.soas where id = (item ->> 'id')::uuid for update;
    select * into q from private.bills_for_owner((item ->> 'id')::uuid);
    if not found then
      why := 'No longer waiting for your check';
    elsif q.total is distinct from (item ->> 'total')::numeric then
      why := 'The bill changed after you opened the list';
    elsif q.returned_at is not null then
      why := 'Sent back to the pod';
    elsif coalesce(p_together, true) and cardinality(q.reasons) > 0 then
      why := 'One of the bills you open first';
    else
      begin
        perform private.release_bill(q.soa_id, (select array_agg((l ->> 'id')::uuid) from jsonb_array_elements(q.lines) l), true);
        done := done + 1;
      exception when others then
        why := sqlerrm;
      end;
    end if;
    if why is not null then kept := kept || jsonb_build_object('id', item ->> 'id', 'why', why); end if;
  end loop;
  return jsonb_build_object('sent', done, 'left', kept);
end;
$$;

/** The Owner sends a held bill back to the pod, saying what to fix. */
create or replace function public.return_bill(p_soa uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform private.require_approver();
  if v_note = '' then raise exception 'Say what to fix on the bill' using errcode = '22023'; end if;
  if length(v_note) > 500 then raise exception 'Keep the note under 500 characters' using errcode = '22023'; end if;
  if not exists (select 1 from public.client_dues d where d.soa_id = p_soa and d.checked_at is null and d.waived_at is null) then
    raise exception 'Nothing on this bill waits for your check' using errcode = '22023';
  end if;
  insert into public.bill_returns (soa_id, note, returned_by) values (p_soa, v_note, auth.uid())
    on conflict (soa_id) do update set note = excluded.note, returned_by = excluded.returned_by, returned_at = now();
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.require_approver()', 'private.returns_for_owner(uuid)', 'private.bills_for_owner(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.save_approval_rules(text, jsonb)', 'public.set_key_client(uuid, boolean)', 'public.flag_client(uuid, text)', 'public.clear_client_flag(uuid)',
    'public.returns_for_owner()', 'public.approve_returns_together(jsonb)', 'public.bills_for_owner()', 'public.check_bills(jsonb, boolean)', 'public.return_bill(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
