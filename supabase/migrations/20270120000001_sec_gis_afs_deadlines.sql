-- SEC GIS and AFS as per-corporation deadlines (Owner decision Q100, 30 Nov 2026).
--
--   * public.client_sec_profiles: an SEC registrant's own corporate facts: its SEC
--     registration number and its by-laws annual meeting, either a fixed date (month and
--     day) or a rule (the first to fourth or last weekday of a month), with a free-text
--     by-laws reference. Only for partnerships and corporations (not sole proprietors).
--   * public.client_annual_meetings: per client and year, the actual meeting date staff
--     recorded, or "not held".
--   * public.sec_afs_schedules: the SEC AFS filing schedule for a year, a due date for each
--     last digit (0–9) of the SEC registration number, with its source; the Owner enters
--     and approves it. A changed schedule needs approving again.
--   * public.sec_deadline_dates: the GIS and AFS due date per client and year, computed by
--     tested code (src/lib/sec/deadlines.ts) from the above and the holidays, and stored by
--     the nightly job and after each save (src/lib/sec/refresh.ts) through
--     public.put_sec_deadlines (service role only). GIS: 30 days after the year's meeting
--     (the actual date, else the by-laws date; a meeting not held is flagged, still 30 days
--     after the by-laws date). AFS: the approved schedule's date for the last digit; no
--     approved schedule, no date. Both moved past weekends and holidays. A row with no date
--     says why (missing).
--   * public.sec_deadlines: the rows with a date, with whether the year's SEC annual
--     filings case (registration_cases, kind sec_filing) has the matching step (sec_gis /
--     sec_afs) done, with its reference: read by the Deadlines page, the client page, the
--     morning email, upcoming_filings, the Registration Runner and the Chief of Staff's
--     schedule (public.ai_my_schedule now lists unfiled ones as 'sec').
--   * public.open_sec_filing_case_auto: the nightly job opens the year's SEC annual filings
--     case (GIS and AFS ticked) 45 days before the GIS due date when none exists, with the
--     GIS due date as its target date. Idempotent; keeps the one-case-per-year index.
--   * Two DRAFT rule cards (sec-gis-30-days, sec-afs-filing-schedule) state the rules as the
--     Owner decided them; the sources are for the Research Assistant to confirm and the
--     Owner to approve. Computing the dates does not wait on them (Q100).
--
-- Access: staff who can see the client (the Owner, staff assigned to it) read the profile,
-- meetings and dates; the Owner and assigned staff write the profile and meetings through
-- the functions below only. Every staff member reads the schedule; only the Owner writes
-- and approves it. Client portal users and anon read nothing. AI employees (AGENTS.md):
-- read only: client rows through private.ai_client_ids() (never Marketing), the schedule
-- (firm reference, no client data) through private.ai_enabled(); none writes.

-- ── The profile ──────────────────────────────────────────────

create table public.client_sec_profiles (
  client_id uuid primary key references public.clients (id) on delete cascade,
  sec_registration_no text check (sec_registration_no is null or (length(sec_registration_no) between 1 and 40 and sec_registration_no = btrim(sec_registration_no))),
  meeting_kind text check (meeting_kind in ('fixed', 'rule')),
  meeting_month smallint check (meeting_month between 1 and 12),
  meeting_day smallint check (meeting_day between 1 and 31),
  -- 1 to 4, or -1 for the last.
  meeting_nth smallint check (meeting_nth in (1, 2, 3, 4, -1)),
  -- 1 = Monday … 7 = Sunday (ISO).
  meeting_weekday smallint check (meeting_weekday between 1 and 7),
  bylaws_reference text not null default '' check (length(bylaws_reference) <= 2000),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  constraint client_sec_profiles_meeting check (
    (meeting_kind is null and meeting_month is null and meeting_day is null and meeting_nth is null and meeting_weekday is null)
    or (meeting_kind = 'fixed' and meeting_month is not null and meeting_day is not null and meeting_nth is null and meeting_weekday is null
        and meeting_day <= case when meeting_month = 2 then 29 when meeting_month in (4, 6, 9, 11) then 30 else 31 end)
    or (meeting_kind = 'rule' and meeting_month is not null and meeting_day is null and meeting_nth is not null and meeting_weekday is not null)
  )
);
create trigger audit after insert or update or delete on public.client_sec_profiles for each row execute function private.audit();

create table public.client_annual_meetings (
  client_id uuid not null references public.clients (id) on delete cascade,
  year smallint not null check (year between 2000 and 2100),
  held boolean not null,
  actual_meeting_on date,
  note text not null default '' check (length(note) <= 2000),
  recorded_by uuid references auth.users (id),
  recorded_at timestamptz not null default now(),
  primary key (client_id, year),
  check (held = (actual_meeting_on is not null)),
  check (actual_meeting_on is null or extract(year from actual_meeting_on)::int = year)
);
create trigger audit after insert or update or delete on public.client_annual_meetings for each row execute function private.audit();

-- ── The SEC AFS filing schedule (firm reference) ─────────────

create table public.sec_afs_schedules (
  year smallint primary key check (year between 2000 and 2100),
  -- Index 1 = last digit 0 … index 10 = last digit 9.
  due_dates date[] not null check (cardinality(due_dates) = 10 and array_position(due_dates, null) is null),
  source text not null check (length(btrim(source)) between 1 and 1000),
  notes text not null default '' check (length(notes) <= 2000),
  entered_by uuid references auth.users (id),
  entered_at timestamptz not null default now(),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  check ((approved_by is null) = (approved_at is null))
);
create trigger audit after insert or update or delete on public.sec_afs_schedules for each row execute function private.audit();

-- ── The computed dates ───────────────────────────────────────

create table public.sec_deadline_dates (
  client_id uuid not null references public.clients (id) on delete cascade,
  year smallint not null check (year between 2000 and 2100),
  kind text not null check (kind in ('gis', 'afs')),
  due_on date,
  -- The last day before moving off a weekend or holiday.
  last_day date,
  meeting_on date,
  basis text not null default '',
  flag text,
  -- Why there is no date (e.g. no by-laws meeting, no approved schedule).
  missing text,
  computed_at timestamptz not null default now(),
  primary key (client_id, year, kind),
  check ((due_on is null) = (missing is not null)),
  check (due_on is null or (last_day is not null and due_on >= last_day and btrim(basis) <> ''))
);
create index sec_deadline_dates_due_idx on public.sec_deadline_dates (due_on) where due_on is not null;

-- The step of the year's SEC annual filings case (not cancelled) that files a deadline.
-- security definer so every reader of a date (AI employees included, who read cases only
-- through functions) sees whether it is filed; it reveals only the step's status, date and
-- reference for a client and year whose date the reader already sees.
create or replace function private.sec_filing_step(p_client uuid, p_year int, p_code text)
returns table (case_id uuid, status text, done_on date, reference_no text)
language sql stable security definer set search_path = '' as $$
  select k.id, s.status, s.done_on, s.reference_no
  from public.registration_cases k
  left join public.registration_steps s on s.case_id = k.id and s.code = p_code
  where k.client_id = p_client and k.kind = 'sec_filing' and k.period_year = p_year and k.status <> 'cancelled'
  limit 1
$$;
revoke all on function private.sec_filing_step(uuid, int, text) from public;
grant execute on function private.sec_filing_step(uuid, int, text) to authenticated;
-- The nightly job and the morning email read public.sec_deadlines as the service role.
grant usage on schema private to service_role;
grant execute on function private.sec_filing_step(uuid, int, text) to service_role;

create view public.sec_deadlines with (security_invoker = true) as
  select d.client_id, c.code as client_code, c.name as client_name, c.status as client_status,
         d.year, d.kind, case d.kind when 'gis' then 'SEC – GIS' else 'SEC – AFS' end as label,
         d.due_on, d.last_day, d.meeting_on, d.basis, d.flag,
         s.case_id, coalesce(s.status = 'done', false) as filed, s.done_on as filed_on, s.reference_no as filed_reference
  from public.sec_deadline_dates d
  join public.clients c on c.id = d.client_id
  left join lateral private.sec_filing_step(d.client_id, d.year, case d.kind when 'gis' then 'sec_gis' else 'sec_afs' end) s on true
  where d.due_on is not null;

revoke all on public.sec_deadlines from anon;

-- ── Writing: the Owner and staff assigned to the client ──────

create or replace function private.sec_profile_writer(p_client uuid) returns public.clients
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
begin
  select * into c from public.clients where id = p_client;
  if c.id is null or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client change its SEC details' using errcode = '42501';
  end if;
  if c.taxpayer_type = 'individual' then
    raise exception 'Only partnerships and corporations register with the SEC' using errcode = '22023';
  end if;
  return c;
end;
$$;

-- Saves the SEC registration number and the by-laws annual meeting. p_meeting_kind null
-- clears the meeting.
create or replace function public.set_client_sec_profile(
  p_client uuid, p_sec_registration_no text, p_meeting_kind text, p_month int, p_day int, p_nth int, p_weekday int, p_bylaws_reference text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  reg text := nullif(btrim(coalesce(p_sec_registration_no, '')), '');
  ref text := btrim(coalesce(p_bylaws_reference, ''));
  kind text := nullif(btrim(coalesce(p_meeting_kind, '')), '');
begin
  perform private.sec_profile_writer(p_client);
  if reg is not null and (length(reg) > 40 or reg !~ '\d') then
    raise exception 'The SEC registration number has up to 40 characters, with at least one digit' using errcode = '22023';
  end if;
  if length(ref) > 2000 then raise exception 'The by-laws reference is too long (2,000 characters at most)' using errcode = '22023'; end if;
  if kind is not null and kind not in ('fixed', 'rule') then
    raise exception 'Choose a fixed date or a rule for the annual meeting' using errcode = '22023';
  end if;
  if kind is not null and (p_month is null or p_month not between 1 and 12) then
    raise exception 'Choose the month of the annual meeting' using errcode = '22023';
  end if;
  if kind = 'fixed' and (p_day is null or p_day < 1 or p_day > case when p_month = 2 then 29 when p_month in (4, 6, 9, 11) then 30 else 31 end) then
    raise exception 'Enter a day that exists in that month' using errcode = '22023';
  end if;
  if kind = 'rule' and (p_nth is null or p_nth not in (1, 2, 3, 4, -1)) then
    raise exception 'Choose first, second, third, fourth or last' using errcode = '22023';
  end if;
  if kind = 'rule' and (p_weekday is null or p_weekday not between 1 and 7) then
    raise exception 'Choose the day of the week' using errcode = '22023';
  end if;

  insert into public.client_sec_profiles (client_id, sec_registration_no, meeting_kind, meeting_month, meeting_day, meeting_nth, meeting_weekday, bylaws_reference, updated_by, updated_at)
  values (
    p_client, reg, kind,
    case when kind is not null then p_month end,
    case when kind = 'fixed' then p_day end,
    case when kind = 'rule' then p_nth end,
    case when kind = 'rule' then p_weekday end,
    ref, auth.uid(), now()
  )
  on conflict (client_id) do update set
    sec_registration_no = excluded.sec_registration_no,
    meeting_kind = excluded.meeting_kind,
    meeting_month = excluded.meeting_month,
    meeting_day = excluded.meeting_day,
    meeting_nth = excluded.meeting_nth,
    meeting_weekday = excluded.meeting_weekday,
    bylaws_reference = excluded.bylaws_reference,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

-- Records the year's actual annual meeting (p_held true, with its date), that it was not
-- held (p_held false), or clears the record (p_held null).
create or replace function public.record_annual_meeting(p_client uuid, p_year int, p_held boolean, p_actual_on date, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(coalesce(p_note, ''));
begin
  perform private.sec_profile_writer(p_client);
  if p_year is null or p_year not between 2000 and 2100 then raise exception 'Choose the year' using errcode = '22023'; end if;
  if p_held is null then
    delete from public.client_annual_meetings where client_id = p_client and year = p_year;
    return;
  end if;
  if p_held and p_actual_on is null then raise exception 'Enter the date the meeting was held' using errcode = '22023'; end if;
  if p_held and extract(year from p_actual_on)::int <> p_year then
    raise exception 'The meeting date must be in %', p_year using errcode = '22023';
  end if;
  if length(n) > 2000 then raise exception 'The note is too long (2,000 characters at most)' using errcode = '22023'; end if;
  insert into public.client_annual_meetings (client_id, year, held, actual_meeting_on, note, recorded_by, recorded_at)
  values (p_client, p_year, p_held, case when p_held then p_actual_on end, n, auth.uid(), now())
  on conflict (client_id, year) do update set
    held = excluded.held, actual_meeting_on = excluded.actual_meeting_on, note = excluded.note,
    recorded_by = excluded.recorded_by, recorded_at = excluded.recorded_at;
end;
$$;

-- The Owner enters (or corrects) a year's schedule: ten dates, last digit 0 to 9, and the
-- source. A change clears the approval.
create or replace function public.save_sec_afs_schedule(p_year int, p_due_dates date[], p_source text, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cur public.sec_afs_schedules;
  src text := btrim(coalesce(p_source, ''));
  n text := btrim(coalesce(p_notes, ''));
begin
  if not private.is_owner() then raise exception 'Only the Owner enters the SEC filing schedule' using errcode = '42501'; end if;
  if p_year is null or p_year not between 2000 and 2100 then raise exception 'Choose the year' using errcode = '22023'; end if;
  if p_due_dates is null or cardinality(p_due_dates) <> 10 or array_position(p_due_dates, null) is not null then
    raise exception 'Enter a date for each last digit, 0 to 9' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_due_dates) d where extract(year from d)::int <> p_year) then
    raise exception 'Every date must be in %', p_year using errcode = '22023';
  end if;
  if src = '' or length(src) > 1000 then raise exception 'Give the source (the SEC notice or memorandum)' using errcode = '22023'; end if;
  if length(n) > 2000 then raise exception 'The note is too long (2,000 characters at most)' using errcode = '22023'; end if;
  select * into cur from public.sec_afs_schedules where year = p_year for update;
  if cur.year is null then
    insert into public.sec_afs_schedules (year, due_dates, source, notes, entered_by) values (p_year, p_due_dates, src, n, auth.uid());
  elsif (cur.due_dates, cur.source) is distinct from (p_due_dates, src) then
    update public.sec_afs_schedules set due_dates = p_due_dates, source = src, notes = n, entered_by = auth.uid(), entered_at = now(), approved_by = null, approved_at = null
    where year = p_year;
  else
    update public.sec_afs_schedules set notes = n where year = p_year;
  end if;
end;
$$;

create or replace function public.approve_sec_afs_schedule(p_year int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner approves the SEC filing schedule' using errcode = '42501'; end if;
  update public.sec_afs_schedules set approved_by = auth.uid(), approved_at = now() where year = p_year and approved_at is null;
  if not found and not exists (select 1 from public.sec_afs_schedules where year = p_year) then
    raise exception 'No schedule for % to approve', p_year using errcode = 'P0002';
  end if;
end;
$$;

-- ── The nightly job (service role only) ──────────────────────

-- Replaces the computed dates for the given years (all clients, or one): the rows come
-- from src/lib/sec/deadlines.ts. Years not given keep what was stored.
create or replace function public.put_sec_deadlines(p_years int[], p_client uuid, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if p_years is null or cardinality(p_years) = 0 then raise exception 'Give the years' using errcode = '22023'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'The rows are missing' using errcode = '22023'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) r
    where not ((r ->> 'year')::int = any (p_years)) or (p_client is not null and (r ->> 'client_id')::uuid <> p_client)
  ) then
    raise exception 'A row is outside the years or client given' using errcode = '22023';
  end if;
  delete from public.sec_deadline_dates where year = any (p_years) and (p_client is null or client_id = p_client);
  insert into public.sec_deadline_dates (client_id, year, kind, due_on, last_day, meeting_on, basis, flag, missing)
  select (r ->> 'client_id')::uuid, (r ->> 'year')::smallint, r ->> 'kind', (r ->> 'due_on')::date, (r ->> 'last_day')::date,
         (r ->> 'meeting_on')::date, coalesce(r ->> 'basis', ''), nullif(r ->> 'flag', ''), nullif(r ->> 'missing', '')
  from jsonb_array_elements(p_rows) r;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Opens the year's SEC annual filings case for a client, with the steps from
-- secFilingStepsFor (GIS and AFS ticked) and the GIS due date as target. Does nothing when
-- the year's case exists, when another SEC filings case is still open, or when the client
-- is not an active SEC registrant. Returns what happened.
create or replace function public.open_sec_filing_case_auto(p_client uuid, p_year int, p_target date, p_steps jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  r public.registration_cases;
begin
  select * into c from public.clients where id = p_client;
  if c.id is null then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if c.taxpayer_type = 'individual' or c.status not in ('active', 'onboarding') then
    return jsonb_build_object('result', 'not_applicable');
  end if;
  if p_year is null or p_year not between 2000 and 2100 then raise exception 'Choose the year' using errcode = '22023'; end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array'
     or not exists (select 1 from jsonb_array_elements(p_steps) s where s ->> 'code' = 'sec_gis' and s ->> 'status' = 'pending')
     or not exists (select 1 from jsonb_array_elements(p_steps) s where s ->> 'code' = 'sec_afs' and s ->> 'status' = 'pending')
     or exists (select 1 from jsonb_array_elements(p_steps) s where s ->> 'status' not in ('pending', 'not_applicable')) then
    raise exception 'The steps must include the GIS and the AFS, pending' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('sec_filing:' || p_client::text));
  select * into r from public.registration_cases where client_id = p_client and kind = 'sec_filing' and period_year = p_year and status <> 'cancelled';
  if r.id is not null then return jsonb_build_object('result', 'exists', 'case_id', r.id); end if;
  select * into r from public.registration_cases where client_id = p_client and kind = 'sec_filing' and status = 'open';
  if r.id is not null then return jsonb_build_object('result', 'other_open', 'case_id', r.id, 'year', r.period_year); end if;

  insert into public.registration_cases (client_id, kind, details, period_year, lgu_served, employer, target_date, notes, opened_by)
  values (p_client, 'sec_filing', '{}'::jsonb, p_year, false, false, p_target,
          'Opened automatically 45 days before the GIS due date (Owner decision Q100).', null)
  returning * into r;
  insert into public.registration_steps (case_id, code, agency, label, reference_label, sort_order, status, notes)
  select r.id, s ->> 'code', s ->> 'agency', s ->> 'label', s ->> 'reference_label', (s ->> 'sort_order')::smallint,
         s ->> 'status', nullif(s ->> 'notes', '')
  from jsonb_array_elements(p_steps) s;
  return jsonb_build_object('result', 'opened', 'case_id', r.id);
end;
$$;

revoke all on function private.sec_profile_writer(uuid) from public;
grant execute on function private.sec_profile_writer(uuid) to authenticated;
revoke execute on function public.set_client_sec_profile(uuid, text, text, int, int, int, int, text) from public, anon;
revoke execute on function public.record_annual_meeting(uuid, int, boolean, date, text) from public, anon;
revoke execute on function public.save_sec_afs_schedule(int, date[], text, text) from public, anon;
revoke execute on function public.approve_sec_afs_schedule(int) from public, anon;
grant execute on function public.set_client_sec_profile(uuid, text, text, int, int, int, int, text) to authenticated;
grant execute on function public.record_annual_meeting(uuid, int, boolean, date, text) to authenticated;
grant execute on function public.save_sec_afs_schedule(int, date[], text, text) to authenticated;
grant execute on function public.approve_sec_afs_schedule(int) to authenticated;
-- The nightly job only.
revoke all on function public.put_sec_deadlines(int[], uuid, jsonb) from public, anon, authenticated;
revoke all on function public.open_sec_filing_case_auto(uuid, int, date, jsonb) from public, anon, authenticated;
grant execute on function public.put_sec_deadlines(int[], uuid, jsonb) to service_role;
grant execute on function public.open_sec_filing_case_auto(uuid, int, date, jsonb) to service_role;

-- ── Row-level security ───────────────────────────────────────

alter table public.client_sec_profiles enable row level security;
alter table public.client_annual_meetings enable row level security;
alter table public.sec_afs_schedules enable row level security;
alter table public.sec_deadline_dates enable row level security;

-- Staff who can see the client read (portal contacts never: is_staff). No write policy:
-- the functions above write.
create policy client_sec_profiles_read on public.client_sec_profiles for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy client_annual_meetings_read on public.client_annual_meetings for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy sec_deadline_dates_read on public.sec_deadline_dates for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
-- Firm reference: every staff member.
create policy sec_afs_schedules_read on public.sec_afs_schedules for select to authenticated
  using ((select private.is_staff()));

-- AI employees: read only; client rows of their own clients (never Marketing: client_data
-- = false), the schedule as firm reference.
create policy ai_client_sec_profiles_read on public.client_sec_profiles for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_client_annual_meetings_read on public.client_annual_meetings for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_sec_deadline_dates_read on public.sec_deadline_dates for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_sec_afs_schedules_read on public.sec_afs_schedules for select to authenticated
  using ((select private.ai_enabled()));

revoke all on public.client_sec_profiles, public.client_annual_meetings, public.sec_afs_schedules, public.sec_deadline_dates from anon;

-- ── The Chief of Staff's schedule: SEC deadlines ─────────────
-- As 20270116000003_audit_risk_and_cases.sql, plus 'sec': its own clients' GIS and AFS
-- not yet filed, due that day (the Owner's morning brief).

create or replace function public.ai_my_schedule(p_from date, p_to date)
returns table (
  kind text,
  starts_at timestamptz,
  ends_at timestamptz,
  on_date date,
  title text,
  client_code text,
  client_name text,
  place text,
  source text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_schedule_caller();
  owner uuid;
  mine uuid[];
  t_from timestamptz;
  t_to timestamptz;
begin
  if me.user_id is null then
    raise exception 'Only the switched-on Chief of Staff can read the schedule' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then
    raise exception 'Give a period of at most 31 days' using errcode = '22023';
  end if;
  select sp.user_id into owner from public.staff_profiles sp
  where sp.brand_id = me.brand_id and sp.role = 'owner' and sp.active
  order by (sp.user_id = me.supervisor_user_id) desc, sp.created_at
  limit 1;
  if owner is null then
    raise exception 'No active Owner to read the schedule of' using errcode = 'P0002';
  end if;
  mine := private.ai_client_ids();
  t_from := (p_from::timestamp) at time zone 'Asia/Manila';
  t_to := ((p_to + 1)::timestamp) at time zone 'Asia/Manila';

  return query
    -- Client meetings booked with the Owner.
    select 'meeting', m.starts_at, m.ends_at, (m.starts_at at time zone 'Asia/Manila')::date,
           'Client meeting' || coalesce(': ' || m.topic, ''),
           case when c.id = any (mine) then c.code end, case when c.id = any (mine) then c.name end,
           m.meet_url, 'Portal booking'
    from public.client_meetings m join public.clients c on c.id = m.client_id
    where m.staff_user_id = owner and m.cancelled_at is null and m.starts_at < t_to and m.ends_at > t_from
    union all
    -- Discovery calls booked with the Owner, not yet held.
    select 'call', d.scheduled_at, d.scheduled_until, (d.scheduled_at at time zone 'Asia/Manila')::date,
           'Discovery call: ' || l.business_name, null, null, d.meet_url,
           case d.booked_via when 'booking_page' then 'Booking page' else 'Booked by staff' end
    from public.discovery_calls d join public.leads l on l.id = d.lead_id
    where d.host_user_id = owner and d.held_at is null and l.brand_id = me.brand_id
      and d.scheduled_at >= t_from and d.scheduled_at < t_to
    union all
    -- Returns due that day, not yet filed, of its own clients: one line per day.
    select 'returns', null::timestamptz, null::timestamptz, x.due_date,
           x.n || case when x.n = 1 then ' return due: ' else ' returns due: ' end || x.forms,
           null, null, null, 'Filing deadlines'
    from (
      select f.due_date, sum(f.k)::int as n,
             string_agg(f.form || case when f.k > 1 then ' ×' || f.k else '' end, ', ' order by f.form) as forms
      from (
        select fi.due_date, fi.form, count(*)::int as k
        from public.filing_instances fi
        where fi.client_id = any (mine) and fi.status <> 'filed' and fi.due_date between p_from and p_to
        group by fi.due_date, fi.form
      ) f
      group by f.due_date
    ) x
    union all
    -- The Owner's tasks due that day.
    select 'task', null, null, t.due_date,
           t.title || case t.priority when 'high' then ' (high priority)' else '' end,
           case when t.client_id = any (mine) then c.code end, case when t.client_id = any (mine) then c.name end,
           null, 'Task'
    from public.staff_tasks t left join public.clients c on c.id = t.client_id
    where t.assigned_to = owner and t.status = 'open' and t.due_date between p_from and p_to
    union all
    -- The Owner's open requests and tickets due that day.
    select 'request', null, null, r.due_date,
           case r.direction when 'to_client' then 'Request to client: ' else 'Client ticket: ' end || r.subject,
           case when r.client_id = any (mine) then c.code end, case when r.client_id = any (mine) then c.name end,
           null, 'Requests'
    from public.client_requests r join public.clients c on c.id = r.client_id
    where r.assigned_to = owner and r.status <> 'closed' and r.due_date between p_from and p_to
    union all
    -- Open registration cases with a target date that day, for its own clients.
    select 'registration', null, null, g.target_date,
           'Registration target date: ' || replace(g.kind, '_', ' '),
           c.code, c.name, g.lgu, 'Business registration'
    from public.registration_cases g join public.clients c on c.id = g.client_id
    where g.status = 'open' and g.client_id = any (mine) and g.target_date between p_from and p_to
    union all
    -- Audit-case notices of its own clients still to answer, due that day.
    select 'audit', null, null, e.due_on,
           'BIR audit: ' || case e.kind
             when 'authority' then 'records for the ' || a.authority_kind
             when 'first_notice_records' then 'First Notice (records)'
             when 'second_final_notice' then 'Second and Final Notice'
             when 'subpoena' then 'subpoena'
             when 'nod' then 'Notice of Discrepancy'
             when 'pan' then 'reply to the PAN'
             when 'fan' then 'protest the FAN'
             when 'fld' then 'protest the FLD'
             when 'fdda' then 'FDDA'
             else 'notice' end || ' (TY ' || a.taxable_year || ')',
           c.code, c.name, null, 'Audit cases'
    from public.audit_case_events e
    join public.audit_cases a on a.id = e.case_id
    join public.clients c on c.id = a.client_id
    where a.status = 'open' and e.done_on is null and a.client_id = any (mine) and e.due_on between p_from and p_to
    union all
    -- SEC GIS and AFS of its own clients not yet filed, due that day (Q100).
    select 'sec', null, null, d.due_on,
           case d.kind when 'gis' then 'SEC – GIS' else 'SEC – AFS' end || ' ' || d.year
             || case when d.flag is not null then ' (' || d.flag || ')' else '' end,
           c.code, c.name, null, 'SEC annual filings'
    from public.sec_deadline_dates d
    join public.clients c on c.id = d.client_id
    left join lateral private.sec_filing_step(d.client_id, d.year, case d.kind when 'gis' then 'sec_gis' else 'sec_afs' end) s on true
    where d.client_id = any (mine) and c.status in ('active', 'onboarding') and d.due_on between p_from and p_to
      and coalesce(s.status, '') <> 'done';
end;
$$;

revoke all on function public.ai_my_schedule(date, date) from public;
grant execute on function public.ai_my_schedule(date, date) to authenticated;

-- ── Rule cards: DRAFTS for the Research Assistant to source and the Owner to approve ──

insert into public.audit_rules (key, issuance, title, date_issued, date_label, effectivity, status, status_label, official_source, verified_against, verification, approval, approval_note, summary, body_md, sort_order) values
  ('sec-gis-30-days',
   'SEC rule on the General Information Sheet (source to be confirmed)',
   'General Information Sheet: due 30 days after the annual meeting',
   'To be confirmed', 'To be confirmed', '',
   'source to be confirmed by the Research Assistant', 'Source to be confirmed',
   '', 'Not yet checked: the rule as decided by the Owner (Q100, 30 Nov 2026); source to be confirmed by the Research Assistant.', 'secondary',
   'draft', 'DRAFT: the rule as the Owner decided it in Q100. The app already computes the date from it; approve once the source is confirmed.',
   'The GIS is due 30 days after the annual meeting set in the by-laws (or the actual meeting date); if no meeting is held, still 30 days after the by-laws date.',
   E'# General Information Sheet: 30 days after the annual meeting\n\n**DRAFT. Source to be confirmed by the Research Assistant.** No SEC issuance is cited here yet.\n\n## The rule as decided by the Owner (Q100, 30 Nov 2026)\n\n- Each corporation''s GIS is due **30 days after its annual meeting** for the year: the date set in its by-laws (a fixed date, or a rule such as "second Tuesday of May"), or the actual meeting date when staff record it.\n- **If the meeting is not held, the GIS is still due 30 days after the by-laws date**, flagged "meeting not held — confirm with client".\n- A last day on a Saturday, Sunday or holiday moves to the next working day.\n\n## How the app uses it\n\nsrc/lib/sec/deadlines.ts (computeGis) computes the date; it shows in Deadlines, the morning brief and the Client Wiki and links to the year''s SEC annual filings case.\n\n## To confirm\n\n- The SEC issuance and section that set the 30 days, and its current status.\n- What the SEC rules say when no meeting is held.\n',
   300),
  ('sec-afs-filing-schedule',
   'SEC AFS filing schedule (source to be confirmed)',
   'Annual financial statements: due by the SEC filing schedule, by the last digit of the SEC registration number',
   'To be confirmed', 'To be confirmed', '',
   'source to be confirmed by the Research Assistant', 'Source to be confirmed',
   '', 'Not yet checked: the rule as decided by the Owner (Q100, 30 Nov 2026); source to be confirmed by the Research Assistant.', 'secondary',
   'draft', 'DRAFT: the rule as the Owner decided it in Q100. The app computes the date only from the year''s schedule the Owner approved in Settings.',
   'The AFS is due on the date the SEC filing schedule for the year gives for the last digit of the SEC registration number; the Owner enters and approves the schedule each year.',
   E'# Annual financial statements: the SEC filing schedule\n\n**DRAFT. Source to be confirmed by the Research Assistant.** No SEC issuance is cited here yet.\n\n## The rule as decided by the Owner (Q100, 30 Nov 2026)\n\n- The AFS is due by the **SEC filing schedule**, by the **last digit of the SEC registration number**.\n- The Owner enters the year''s schedule (ten dates, digits 0 to 9) with its source in Settings → SEC filing schedule, and approves it. **No approved schedule for the year, no computed date.**\n- A last day on a Saturday, Sunday or holiday moves to the next working day.\n\n## How the app uses it\n\nsrc/lib/sec/deadlines.ts (computeAfs) computes the date; it shows in Deadlines, the morning brief and the Client Wiki and links to the year''s SEC annual filings case.\n\n## To confirm\n\n- The SEC issuance that sets each year''s schedule, and whether it differs for fiscal-year corporations.\n',
   301);
