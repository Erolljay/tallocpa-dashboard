-- Registrations is for registration-type jobs only (Owner, 9 December 2026), and a
-- standalone ATP job.
--
-- 1. Ad hoc jobs leave Registrations. 20270131000001 added the case kind ad_hoc (AUP, CAS,
--    systems implementation, AI automation) and the step office 'firm' ("Tallo CPA").
--    They are taken out again: the kind and office checks no longer allow them and the
--    functions lose their ad hoc branches. BIR audit / LOA support stays in the client's
--    Audit tab.
--
--    Rows opened while ad hoc jobs existed are kept, not deleted or rewritten. The new
--    checks are NOT VALID, so they are not run against existing rows; but Postgres checks
--    every row an update writes, so an existing ad hoc case or firm step can no longer be
--    changed, cancelled or completed (complete_registration_case refuses it with a
--    message). A completed one stays on file as it is; an open one can be deleted by the
--    Owner (delete_registration_case; a delete is not checked). The pages name the kind
--    "Ad hoc job (no longer tracked here)" and the office "Tallo CPA".
--
-- 2. A new kind, atp ("ATP / printing of invoices"): a registered client needs new
--    invoices printed (since RA 11976, EOPT, receipts are invoices). Steps (atpStepsFor in
--    src/lib/registration/steps.ts), all BIR: invoice types, quantity and serial numbers
--    agreed with the client; the Authority to Print applied for through ORUS and
--    approved ("ATP no."); the invoices printed by the accredited printer and delivered;
--    the printer's report (Printer's Certificate of Delivery) with the BIR; and old unused
--    invoices surrendered, when the new ones replace them. details.invoices is an
--    optional description. Several can be open at once, like branches and certificates.
--    Completing bills I.orus ("ORUS and BIR registration updates"; Owner, 9 December
--    2026), unless the ORUS application step is marked not needed.
--
-- AI employees: no new table, view or policy (registration_cases and registration_steps
-- keep their read-only policies).

-- ---------------------------------------------------------------------------
-- Kinds of case and step offices.
-- ---------------------------------------------------------------------------
alter table public.registration_cases drop constraint registration_cases_ad_hoc_check;
alter table public.registration_cases drop constraint registration_cases_kind_check;
alter table public.registration_cases
  add constraint registration_cases_kind_check
    check (kind in ('new_business', 'renewal', 'bir_update', 'branch', 'sec_filing', 'certificate', 'atp', 'employer', 'closure')) not valid;

-- Several ATPs can be open at once, like branches and certificates. 'ad_hoc' stays
-- exempt only so that a client with two open ad hoc jobs from before does not stop the
-- index from being built; no new ad hoc case can be opened.
drop index public.registration_cases_open_idx;
create unique index registration_cases_open_idx on public.registration_cases (client_id, kind)
  where status = 'open' and kind not in ('branch', 'certificate', 'atp', 'ad_hoc');

alter table public.registration_steps drop constraint registration_steps_firm_waiting_check;
alter table public.registration_steps drop constraint registration_steps_agency_check;
alter table public.registration_steps
  add constraint registration_steps_agency_check
    check (agency in ('dti', 'sec', 'barangay', 'lgu', 'bfp', 'bir', 'sss', 'philhealth', 'pagibig')) not valid;

-- ---------------------------------------------------------------------------
-- The Owner opens an ATP for an existing client (no more ad hoc jobs).
-- ---------------------------------------------------------------------------
create or replace function public.open_client_case(p_client uuid, p_kind text, p_case jsonb, p_steps jsonb)
returns public.registration_cases
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  r public.registration_cases;
begin
  if not private.is_owner() then raise exception 'Only the Owner opens cases for a client' using errcode = '42501'; end if;
  select * into c from public.clients where id = p_client;
  if c.id is null then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if p_kind not in ('renewal', 'bir_update', 'branch', 'sec_filing', 'certificate', 'atp', 'employer', 'closure') then
    raise exception 'Choose the kind of case' using errcode = '22023';
  end if;
  if c.status in ('inactive', 'archived') then raise exception 'This client is no longer active' using errcode = '22023'; end if;
  if p_kind in ('renewal', 'sec_filing') and nullif(p_case ->> 'period_year', '') is null then raise exception 'Choose the year' using errcode = '22023'; end if;
  if p_kind = 'sec_filing' and c.taxpayer_type = 'individual' then
    raise exception 'SEC filings are for partnerships and corporations' using errcode = '22023';
  end if;
  if p_kind = 'closure' and nullif(p_case ->> 'effective_date', '') is null then
    raise exception 'Enter the day the business stopped operating' using errcode = '22023';
  end if;
  if p_kind = 'bir_update' and nullif(p_case ->> 'effective_date', '') is null then
    raise exception 'Enter the date of the change' using errcode = '22023';
  end if;
  if p_kind = 'bir_update' and jsonb_array_length(coalesce(p_case -> 'changes', '[]'::jsonb)) = 0 then
    raise exception 'Choose what changes' using errcode = '22023';
  end if;
  if p_kind = 'bir_update' and c.taxpayer_type = 'individual'
     and coalesce(p_case -> 'changes', '[]'::jsonb) ?| array['primary_purpose', 'capital_increase', 'capital_decrease', 'directors', 'fiscal_year', 'other_amendment'] then
    raise exception 'A sole proprietorship has no SEC amendments' using errcode = '22023';
  end if;
  if p_kind = 'branch' and coalesce(btrim(p_case ->> 'branch_name'), '') = '' then
    raise exception 'Enter the branch name or address' using errcode = '22023';
  end if;
  if p_kind = 'certificate' and coalesce(btrim(p_case ->> 'certificate'), '') = '' then
    raise exception 'Choose the certificate' using errcode = '22023';
  end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) = 0 then
    raise exception 'The steps are missing' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_steps) s where s ->> 'status' not in ('pending', 'not_applicable')) then
    raise exception 'New steps start as pending or not needed' using errcode = '22023';
  end if;

  insert into public.registration_cases (client_id, kind, details, period_year, effective_date, lgu_served, employer, lgu, target_date, notes, opened_by)
  values (
    c.id, p_kind,
    case p_kind
      when 'bir_update' then jsonb_build_object('changes', p_case -> 'changes')
      when 'branch' then jsonb_build_object('branch_name', btrim(p_case ->> 'branch_name'))
      when 'certificate' then jsonb_strip_nulls(jsonb_build_object('certificate', btrim(p_case ->> 'certificate'), 'purpose', nullif(btrim(p_case ->> 'purpose'), '')))
      when 'atp' then jsonb_strip_nulls(jsonb_build_object('invoices', nullif(left(btrim(p_case ->> 'invoices'), 200), '')))
      else '{}'::jsonb
    end,
    case when p_kind in ('renewal', 'sec_filing') then (p_case ->> 'period_year')::smallint end,
    case when p_kind in ('closure', 'bir_update') then (p_case ->> 'effective_date')::date end,
    -- An ATP has no LGU permits or employer numbers.
    case when p_kind = 'atp' then false
         else coalesce((p_case ->> 'lgu_served')::boolean, p_kind not in ('sec_filing', 'certificate', 'employer')) end,
    p_kind = 'employer' or (p_kind <> 'atp' and coalesce((p_case ->> 'employer')::boolean, false)),
    case when p_kind <> 'atp' then nullif(btrim(p_case ->> 'lgu'), '') end,
    nullif(p_case ->> 'target_date', '')::date,
    nullif(btrim(p_case ->> 'notes'), ''),
    auth.uid()
  ) returning * into r;

  insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order, status, notes)
  select r.id, s ->> 'code', s ->> 'agency', s ->> 'label', s ->> 'reference_label', (s ->> 'sort_order')::smallint,
         s ->> 'status', nullif(s ->> 'notes', '')
  from jsonb_array_elements(p_steps) s;
  return r;
end;
$$;

-- The Owner completes a case once every step is done (or not needed). An ATP only closes
-- the case (and is billed, below); a retired ad hoc job is not completed here.
create or replace function public.complete_registration_case(p_case uuid) returns public.registration_cases
language plpgsql security definer set search_path = '' as $$
declare
  k public.registration_cases;
  c public.clients;
  cor_tin text;
begin
  if not private.is_owner() then raise exception 'Only the Owner completes registrations' using errcode = '42501'; end if;
  select * into k from public.registration_cases where id = p_case for update;
  if k.id is null then raise exception 'Registration not found' using errcode = 'P0002'; end if;
  if k.status <> 'open' then raise exception 'This registration is already closed' using errcode = '22023'; end if;
  if exists (select 1 from public.registration_steps where case_id = p_case and status not in ('done', 'not_applicable')) then
    raise exception 'Some steps are not finished' using errcode = '22023';
  end if;
  select * into c from public.clients where id = k.client_id;

  if k.kind = 'bir_update' and (k.details -> 'changes') ? 'tax_types' and not exists (
    select 1 from public.client_registrations where client_id = c.id and created_at >= k.opened_at
  ) then
    raise exception 'Enter the new tax types on the client first (Edit, effective %)', k.effective_date using errcode = '22023';
  end if;

  if k.kind not in ('new_business', 'closure', 'renewal', 'bir_update', 'branch', 'sec_filing', 'certificate', 'atp', 'employer') then
    raise exception 'This kind of case is no longer tracked in Registrations: cancel it' using errcode = '22023';
  end if;

  if k.kind in ('renewal', 'bir_update', 'branch', 'sec_filing', 'certificate', 'atp', 'employer') then
    update public.registration_cases set status = 'completed', closed_by = auth.uid(), closed_at = now()
    where id = p_case returning * into k;
    return k;
  end if;

  if k.kind = 'closure' then
    -- Nothing is due for periods after the business closed.
    update public.obligations set end_date = k.effective_date
    where client_id = c.id and (end_date is null or end_date > k.effective_date) and start_date <= k.effective_date;
    delete from public.filing_instances f
    using public.obligations o
    where f.obligation_id = o.id and o.client_id = c.id and o.end_date is not null
      and f.period_start > o.end_date and f.status = 'not_started';
    update public.engagements set status = 'ended', end_date = greatest(start_date, k.effective_date)
    where client_id = c.id and status = 'active';
    update public.clients set status = 'inactive' where id = c.id;
    update public.registration_cases set status = 'completed', closed_by = auth.uid(), closed_at = now()
    where id = p_case returning * into k;
    return k;
  end if;

  select reference_no into cor_tin from public.registration_steps where case_id = p_case and code = 'bir_cor' and status = 'done';
  if cor_tin is null then raise exception 'The BIR COR step is not done' using errcode = '22023'; end if;
  if c.tin is null or not exists (
    select 1 from public.client_registrations where client_id = c.id and jsonb_array_length(tax_types) > 0
  ) then
    raise exception 'Enter the COR on the client first (Edit: TIN, RDO and tax types)' using errcode = '22023';
  end if;
  -- Compare the 9-digit TIN; the branch code may be written either way.
  if left(regexp_replace(c.tin, '\D', '', 'g'), 9) <> left(regexp_replace(cor_tin, '\D', '', 'g'), 9) then
    raise exception 'The client''s TIN (%) does not match the COR (%)', c.tin, cor_tin using errcode = '22023';
  end if;

  update public.registration_cases set status = 'completed', closed_by = auth.uid(), closed_at = now()
  where id = p_case returning * into k;
  update public.clients set status = 'active' where id = c.id and status = 'onboarding';
  update public.engagements set status = 'ended', end_date = greatest(start_date, current_date)
  where client_id = c.id and service_line = 'business_registration' and status = 'active';
  return k;
end;
$$;

-- ---------------------------------------------------------------------------
-- Billing: an ATP bills ORUS and BIR registration updates (I.orus), as a branch does,
-- unless its ORUS application step is not needed (feeJobsFor). No ad hoc jobs.
-- ---------------------------------------------------------------------------
create or replace function private.registration_fee_jobs(k public.registration_cases) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  t text := (select taxpayer_type from public.clients where id = k.client_id);
  changes text[] := array(select jsonb_array_elements_text(coalesce(k.details -> 'changes', '[]'::jsonb)));
  skipped text[] := array(select s.code from public.registration_steps s where s.case_id = k.id and s.status = 'not_applicable');
  permit boolean := k.lgu_served and private.is_iloilo_city(k.lgu) and not ('mayors_permit' = any (skipped));
  codes text[] := '{}';
  agency text;
begin
  case k.kind
    when 'new_business' then
      codes := array[case when t = 'individual' then 'I.registration_individual' else 'I.registration_non_individual' end];
      if permit then codes := array_append(codes, 'I.business_permit'); end if;
    when 'renewal' then
      if permit then codes := array['I.business_permit']; end if;
    when 'bir_update' then
      if changes && array['address', 'rdo_transfer', 'tax_types', 'name', 'line_of_business', 'primary_purpose', 'fiscal_year']
         and not ('bir_1905' = any (skipped)) then
        codes := array_append(codes, 'I.orus');
      end if;
      if t <> 'individual'
         and changes && array['name', 'rdo_transfer', 'primary_purpose', 'capital_increase', 'capital_decrease', 'directors', 'fiscal_year', 'other_amendment']
         and not ('sec_amendment' = any (skipped)) then
        codes := array_append(codes, 'I.sec_amendment');
      end if;
    when 'branch' then codes := array['I.orus'];
    when 'sec_filing' then codes := array['I.sec'];
    when 'certificate' then codes := array['I.certificate'];
    when 'closure' then codes := array['I.closure'];
    when 'atp' then
      if not ('bir_atp_application' = any (skipped)) then codes := array['I.orus']; end if;
    else null;
  end case;
  if k.kind = 'employer' or (k.kind = 'new_business' and k.employer) then
    foreach agency in array array['sss', 'philhealth', 'pagibig'] loop
      if not (agency || '_employer' = any (skipped)) then codes := array_append(codes, 'I.' || agency || '_registration'); end if;
    end loop;
  end if;
  return codes;
end;
$$;

create or replace function private.bill_registration_case() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  code text;
  v_label text;
  v_price numeric;
  label text;
  owner uuid := (select user_id from public.staff_profiles where role = 'owner' and active order by created_at limit 1);
begin
  if new.status <> 'completed' or old.status = 'completed' or new.billed_at is not null then return new; end if;
  label := case new.kind
    when 'new_business' then 'business registration'
    when 'closure' then 'closure of business'
    when 'renewal' then 'permit renewal ' || coalesce(new.period_year::text, '')
    when 'branch' then 'branch registration'
    when 'sec_filing' then 'SEC filings ' || coalesce(new.period_year::text, '')
    when 'certificate' then 'BIR certificate'
    when 'employer' then 'employer registration'
    when 'atp' then 'Authority to Print and invoices'
    else 'BIR update' end;
  foreach code in array private.registration_fee_jobs(new) loop
    v_label := null; v_price := null;
    select f.label, f.price into v_label, v_price from private.fee_job(new.client_id, code) f;
    if coalesce(v_price, 0) > 0 then
      insert into public.client_dues (client_id, kind, description, amount, due_on, created_by)
      values (new.client_id, 'other', left(v_label, 300), v_price, private.manila_today(), auth.uid());
    elsif owner is not null then
      -- No price in the schedule: the Owner prices and bills it.
      insert into public.staff_tasks (title, notes, client_id, assigned_to, priority, job_code, job_label, created_by)
      values (left('Price and bill: ' || coalesce(v_label, code) || ' (' || label || ')', 200),
              'The ' || label || ' is completed. The active fee schedule has no price for this job: set the price here, then mark the task done to bill it.',
              new.client_id, owner, 'high', case when v_label is not null then code end, v_label, null);
    end if;
  end loop;
  new.billed_at := now();
  return new;
end;
$$;

revoke execute on function private.registration_fee_jobs(public.registration_cases) from public, anon, authenticated;
revoke execute on function private.bill_registration_case() from public, anon, authenticated;
revoke execute on function public.open_client_case(uuid, text, jsonb, jsonb) from public, anon;
revoke execute on function public.complete_registration_case(uuid) from public, anon;
grant execute on function public.open_client_case(uuid, text, jsonb, jsonb) to authenticated;
grant execute on function public.complete_registration_case(uuid) to authenticated;
