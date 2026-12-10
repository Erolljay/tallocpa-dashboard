-- A tax setup change dropped a form whose obligation had not started yet
-- (start_date on or after the effective date). Ending it the day before the
-- effective date put end_date before start_date and broke obligations_check,
-- so the client could not be saved (e.g. a new client set up from 2027-01-01
-- whose COR was updated before then). Such an obligation was never in force:
-- remove it instead, unless a filing for it is already in progress.
create or replace function public.update_client_with_obligations(
  p_client_id uuid,
  p_client jsonb,
  -- null = the tax setup did not change.
  p_tax_types jsonb,
  p_effective_date date,
  -- [{form, frequency}] to start on p_effective_date.
  p_add jsonb,
  -- forms whose open obligation ends the day before p_effective_date.
  p_end text[]
) returns public.clients
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
begin
  if not private.is_owner() then
    raise exception 'Only the Owner can edit clients' using errcode = '42501';
  end if;

  update public.clients set
    name = p_client ->> 'name',
    taxpayer_type = p_client ->> 'taxpayer_type',
    tin = nullif(p_client ->> 'tin', ''),
    rdo_code = nullif(p_client ->> 'rdo_code', ''),
    registered_address = nullif(p_client ->> 'registered_address', ''),
    fiscal_year_end_month = (p_client ->> 'fiscal_year_end_month')::smallint,
    filing_channel = p_client ->> 'filing_channel',
    efps_group = nullif(p_client ->> 'efps_group', ''),
    book_type = p_client ->> 'book_type',
    payment_mode = p_client ->> 'payment_mode',
    submission_cutoff_day = (p_client ->> 'submission_cutoff_day')::smallint,
    branch_id = coalesce(nullif(p_client ->> 'branch_id', '')::uuid, branch_id)
  where id = p_client_id
  returning * into c;
  if c.id is null then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;

  if p_tax_types is not null then
    if p_effective_date is null then
      raise exception 'Enter the date the change took effect' using errcode = '22023';
    end if;

    insert into public.client_registrations (client_id, registration_date, tax_types)
    values (p_client_id, p_effective_date, p_tax_types);

    -- A dropped form that has not started by the effective date was never in force.
    if exists (
      select 1 from public.obligations o
      join public.filing_instances f on f.obligation_id = o.id
      where o.client_id = p_client_id and o.end_date is null
        and o.form = any (coalesce(p_end, '{}')) and o.start_date >= p_effective_date
        and f.status <> 'not_started'
    ) then
      raise exception 'A filing for a form being dropped is already in progress; use a later effective date'
        using errcode = '22023';
    end if;
    delete from public.obligations
    where client_id = p_client_id and end_date is null
      and form = any (coalesce(p_end, '{}')) and start_date >= p_effective_date;

    update public.obligations
    set end_date = p_effective_date - 1
    where client_id = p_client_id and end_date is null and form = any (coalesce(p_end, '{}'));

    -- Filings for periods after an obligation ended that nobody has started are no longer due.
    delete from public.filing_instances f
    using public.obligations o
    where f.obligation_id = o.id and o.client_id = p_client_id
      and o.end_date is not null and f.period_start > o.end_date
      and f.status = 'not_started';

    insert into public.obligations (client_id, form, frequency, start_date, created_from)
    select p_client_id, a ->> 'form', a ->> 'frequency', p_effective_date, 'cor'
    from jsonb_array_elements(coalesce(p_add, '[]'::jsonb)) as a;
  end if;

  return c;
end;
$$;
