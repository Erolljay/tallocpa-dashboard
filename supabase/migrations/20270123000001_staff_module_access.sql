-- Staff access by module, and staff who attach files for every client (Owner, 2 December 2026).
--
-- The Owner sets, in Settings → Staff access, what Reviewers and Staff may do in each module
-- of the app: No access (hidden), View, or Edit. Each role has defaults
-- (staff_role_access); one person can be given a different level for a module
-- (staff_module_access). The Owner always has full access; client contacts are not
-- affected (their access per business stays in client_users.access).
--
-- The defaults are what each role could do before: Edit everywhere, except Leads, which
-- Staff could not open. Nothing changes for anyone until the Owner changes a level.
--
-- Which clients: a staff member works on the clients assigned to them (client_scope
-- 'assigned'). For a person whose job is to scan and attach the papers of every client,
-- the Owner sets client_scope 'all': they see every client and may attach files to it
-- (documents, scanned returns and their proof of payment, remittance, registration and
-- client files), but
-- anything else (posting, preparing, reviewing, approving, filing) still needs the client
-- assigned to them, as before. The Owner, Reviewer and preparer roles on a client are not
-- changed by it.
--
-- The app enforces the module levels on every page and server action (src/proxy.ts); the
-- database enforces which clients a person sees and may attach to.

alter table public.staff_profiles
  add column client_scope text not null default 'assigned' check (client_scope in ('assigned', 'all'));

comment on column public.staff_profiles.client_scope is
  'assigned: works on the clients assigned to them. all: sees every client and may attach files to it; other work still needs the client assigned.';

/** The modules a level can be set for. Keep in step with MODULES in src/lib/access/modules.ts. */
create or replace function private.access_modules() returns text[]
language sql immutable as $$
  select array[
    'tasks', 'calendar',
    'clients', 'contacts', 'parties', 'requests', 'registrations',
    'documents', 'books', 'payroll',
    'filings', 'review', 'remittances', 'bir_mail', 'audit',
    'leads'
  ]
$$;

create table public.staff_role_access (
  brand_id uuid not null references public.brands (id) on delete cascade,
  role text not null check (role in ('reviewer', 'staff')),
  module text not null check (module = any (private.access_modules())),
  level text not null check (level in ('none', 'view', 'edit')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id),
  primary key (brand_id, role, module)
);

comment on table public.staff_role_access is 'The level each role has in each module unless a person is given another (staff_module_access).';

create table public.staff_module_access (
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  module text not null check (module = any (private.access_modules())),
  level text not null check (level in ('none', 'view', 'edit')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id),
  primary key (user_id, module)
);

comment on table public.staff_module_access is 'A level for one person in one module, in place of their role''s default.';

create trigger audit after insert or update or delete on public.staff_role_access for each row execute function private.audit();
create trigger audit after insert or update or delete on public.staff_module_access for each row execute function private.audit();

-- Today's access, as defaults for every brand: Edit everywhere; Staff had no Leads.
insert into public.staff_role_access (brand_id, role, module, level)
select b.id, r.role, m.module, case when r.role = 'staff' and m.module = 'leads' then 'none' else 'edit' end
from public.brands b
cross join (values ('reviewer'), ('staff')) r (role)
cross join unnest(private.access_modules()) m (module);

-- A new brand starts with the same defaults.
create or replace function private.seed_role_access() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff_role_access (brand_id, role, module, level)
  select new.id, r.role, m.module, case when r.role = 'staff' and m.module = 'leads' then 'none' else 'edit' end
  from (values ('reviewer'), ('staff')) r (role) cross join unnest(private.access_modules()) m (module)
  on conflict do nothing;
  return new;
end;
$$;
create trigger seed_role_access after insert on public.brands for each row execute function private.seed_role_access();

-- Staff read the levels (their own screens follow them); only the Owner changes them,
-- through the functions below. AI employees and client contacts read nothing here.
alter table public.staff_role_access enable row level security;
alter table public.staff_module_access enable row level security;
create policy staff_role_access_read on public.staff_role_access for select to authenticated using (private.is_staff());
create policy staff_module_access_read on public.staff_module_access for select to authenticated
  using (private.is_owner() or user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Access helpers.
-- ---------------------------------------------------------------------------

/** True for an active Reviewer or Staff member whose client scope is every client. */
create or replace function private.attaches_all_clients() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_profiles sp
    where sp.user_id = auth.uid() and sp.active and sp.role <> 'owner' and sp.client_scope = 'all'
  )
$$;

/**
 * Who could see a client before client_scope: the Owner, staff assigned to it, and its
 * own contacts while the portal is open. Work other than attaching keeps this check.
 */
create or replace function private.can_access_client_assigned(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner()
    or exists (
      select 1 from public.staff_assignments sa
      join public.staff_profiles sp on sp.user_id = sa.user_id and sp.active
      where sa.client_id = target and sa.user_id = auth.uid()
    )
    or (
      exists (select 1 from public.client_users cu where cu.client_id = target and cu.user_id = auth.uid())
      and private.client_portal_state(target) <> 'closed'
    )
$$;

/** Who sees a client: as before, plus staff whose client scope is every client. */
create or replace function private.can_access_client(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_access_client_assigned(target)
    or (private.attaches_all_clients() and exists (select 1 from public.clients c where c.id = target))
$$;

/**
 * The same rule, as the list the read policies check once per statement
 * (20270113000001_fast_client_access_policies.sql): every client for all-clients staff.
 */
create or replace function private.my_client_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case
    when private.attaches_all_clients() then (select coalesce(array_agg(c.id), '{}'::uuid[]) from public.clients c)
    else (
      select coalesce(array_agg(distinct x.client_id), '{}'::uuid[])
      from (
        select sa.client_id
        from public.staff_assignments sa
        join public.staff_profiles sp on sp.user_id = sa.user_id and sp.active
        where sa.user_id = auth.uid()
        union
        select cu.client_id
        from public.client_users cu
        where cu.user_id = auth.uid() and private.client_portal_state(cu.client_id) <> 'closed'
      ) x
    )
  end
$$;

/** Who may attach a file to a client's documents, returns, remittances or files. */
create or replace function private.can_attach(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_keep_books(target)
    or (private.attaches_all_clients() and exists (select 1 from public.clients c where c.id = target))
$$;

/**
 * The signed-in person's level in a module: the Owner always 'edit'; Reviewers and Staff
 * their own level, else their role's default, else 'edit' (a module added later starts
 * as before); anyone else null.
 */
create or replace function private.module_level(p_module text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when sp.user_id is null then null
    when sp.role = 'owner' then 'edit'
    else coalesce(
      (select a.level from public.staff_module_access a where a.user_id = sp.user_id and a.module = p_module),
      (select r.level from public.staff_role_access r where r.brand_id = sp.brand_id and r.role = sp.role and r.module = p_module),
      'edit'
    )
  end
  from (select 1) one
  left join public.staff_profiles sp on sp.user_id = auth.uid() and sp.active
$$;

revoke all on function private.attaches_all_clients() from public, anon;
revoke all on function private.can_access_client_assigned(uuid) from public, anon;
revoke all on function private.can_attach(uuid) from public, anon;
revoke all on function private.module_level(text) from public, anon;
revoke all on function private.seed_role_access() from public, anon, authenticated;
grant execute on function private.attaches_all_clients() to authenticated;
grant execute on function private.can_access_client_assigned(uuid) to authenticated;
grant execute on function private.can_attach(uuid) to authenticated;
grant execute on function private.module_level(text) to authenticated;
grant execute on function private.access_modules() to authenticated;

-- ---------------------------------------------------------------------------
-- Attaching: the same functions as before, with the assigned-only check widened to
-- private.can_attach() so a staff member who attaches for all clients may add the file.
-- ---------------------------------------------------------------------------

create or replace function public.register_document(
  p_client uuid,
  p_doc_type text,
  p_month date,
  p_file_name text,
  p_mime_type text,
  p_size bigint,
  p_filing uuid default null
) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  d public.documents;
  today date := (now() at time zone 'Asia/Manila')::date;
  m date := date_trunc('month', p_month)::date;
  placed record;
  new_id uuid := gen_random_uuid();
  safe_name text;
  staff boolean;
begin
  select * into c from public.clients where id = p_client;
  if c.id is null or not (private.can_upload(p_client) or private.can_attach(p_client)) then
    raise exception 'You cannot add documents for this client' using errcode = '42501';
  end if;
  staff := private.staff_role() is not null;
  if p_doc_type in ('filed_return', 'payment_proof') and not staff then
    raise exception 'Only staff add filed returns and proof of payment' using errcode = '42501';
  end if;
  if p_filing is not null and not exists (select 1 from public.filing_instances f where f.id = p_filing and f.client_id = p_client) then
    raise exception 'That filing is not this client''s' using errcode = '22023';
  end if;
  if m > date_trunc('month', today)::date then
    raise exception 'Choose this month or an earlier one' using errcode = '22023';
  end if;

  placed := private.document_period(m, today, c.submission_cutoff_day, c.fiscal_year_end_month);

  safe_name := left(regexp_replace(coalesce(nullif(trim(p_file_name), ''), 'document'), '[^A-Za-z0-9._-]+', '_', 'g'), 120);

  insert into public.documents (id, client_id, uploaded_by, source, doc_type, period, document_month, late, prior_year,
                                file_name, mime_type, size_bytes, storage_path, filing_instance_id)
  values (
    new_id, p_client, auth.uid(), case when staff then 'staff' else 'portal' end, p_doc_type,
    placed.period, m, placed.late, placed.prior_year,
    coalesce(nullif(trim(p_file_name), ''), 'document'), p_mime_type, p_size,
    p_client || '/' || new_id || '/' || safe_name,
    p_filing
  ) returning * into d;
  return d;
end;
$$;

create or replace function public.add_filing_file(
  p_filing uuid, p_kind text, p_path text, p_file_name text, p_mime text, p_size bigint
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  f public.filing_instances;
  v_id uuid;
begin
  select * into f from public.filing_instances where id = p_filing;
  if f.id is null or not (private.is_staff() and private.can_access_client(f.client_id)) then
    raise exception 'Return not found' using errcode = 'P0002';
  end if;
  if not private.can_attach(f.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can attach files to its returns' using errcode = '42501';
  end if;
  if p_kind not in ('filed_copy', 'validation_report') then raise exception 'Unknown kind of file' using errcode = '22023'; end if;
  if p_path is null or p_path not like f.client_id::text || '/' || f.id::text || '/%' then
    raise exception 'The file is not in this return''s folder' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'filing-files' and o.name = p_path) then
    raise exception 'The file has not been uploaded' using errcode = '22023';
  end if;
  if coalesce(p_size, 0) <= 0 then raise exception 'The file is empty' using errcode = '22023'; end if;
  if p_kind = 'filed_copy' then
    if f.status not in ('owner_approved', 'filed') then
      raise exception 'Attach the scanned copy once the Owner has approved the return' using errcode = '22023';
    end if;
    update public.filing_files set replaced_at = now(), replaced_by = auth.uid()
      where filing_instance_id = f.id and kind = 'filed_copy' and replaced_at is null;
  end if;
  insert into public.filing_files (filing_instance_id, client_id, kind, file_name, mime_type, size_bytes, storage_path, source)
  values (f.id, f.client_id, p_kind, coalesce(nullif(btrim(p_file_name), ''), 'file'), coalesce(nullif(p_mime, ''), 'application/octet-stream'), p_size, p_path, 'staff')
  returning filing_files.id into v_id;
  return v_id;
end;
$$;

create or replace function public.add_client_file(
  p_client uuid, p_kind text, p_title text, p_path text, p_file_name text, p_mime text, p_size bigint, p_signed_on date default null
) returns public.client_files
language plpgsql security definer set search_path = '' as $$
declare
  f public.client_files;
begin
  if not private.can_access_client(p_client) or not private.is_staff() then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if not private.can_attach(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can add its files' using errcode = '42501';
  end if;
  if p_path not like p_client::text || '/%' then raise exception 'The file is not in this client''s folder' using errcode = '22023'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'client-files' and o.name = p_path) then
    raise exception 'The file has not been uploaded' using errcode = '22023';
  end if;
  insert into public.client_files (client_id, kind, title, file_name, storage_path, mime_type, size_bytes, signed_on, uploaded_by)
  values (p_client, p_kind, coalesce(nullif(btrim(p_title), ''), p_file_name), p_file_name, p_path, p_mime, p_size,
          case when p_kind = 'contract' then p_signed_on end, auth.uid())
  returning * into f;
  return f;
end;
$$;

create or replace function public.attach_payment_proof(p_draft uuid, p_reference text, p_paid_on date, p_bir_reference text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  d public.ai_drafts;
  f public.filing_instances;
  m public.payment_mail;
  v_id uuid;
begin
  select * into d from public.ai_drafts where id = p_draft for update;
  if d.id is null or d.kind <> 'payment_proof' or d.subject_table is distinct from 'filing_instances' then
    raise exception 'No such suggestion' using errcode = 'P0002';
  end if;
  select * into f from public.filing_instances where id = d.subject_id;
  if f.id is null or not (private.is_staff() and private.can_access_client(f.client_id)) then
    raise exception 'Return not found' using errcode = 'P0002';
  end if;
  if not private.can_attach(f.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can attach files to its returns' using errcode = '42501';
  end if;
  if d.status <> 'open' then
    raise exception 'This suggestion was already %', d.status using errcode = '23514';
  end if;
  select * into m from public.payment_mail where id = (d.payload ->> 'mail_id')::uuid for update;
  if m.id is null or m.pdf_path is null then
    raise exception 'The payment email has no PDF to attach' using errcode = '22023';
  end if;
  if m.status <> 'unmatched' then
    raise exception 'This payment email is already attached to a return' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_reference, '')), '') is null or p_paid_on is null then
    raise exception 'Enter the payment reference and the date paid' using errcode = '22023';
  end if;
  insert into public.filing_files (filing_instance_id, client_id, kind, file_name, mime_type, size_bytes, storage_path, source)
  values (f.id, f.client_id, 'payment_proof', coalesce(nullif(btrim(m.pdf_name), ''), 'proof-of-payment.pdf'), 'application/pdf', m.pdf_size, m.pdf_path, 'mailbox')
  returning id into v_id;
  update public.payment_mail
  set status = 'attached', filing_instance_id = f.id, client_id = f.client_id,
      payment_reference = btrim(p_reference),
      bir_reference = coalesce(nullif(btrim(coalesce(p_bir_reference, '')), ''), m.extracted ->> 'bir_reference'),
      paid_on = p_paid_on, attached_by = auth.uid(), attached_at = now()
  where id = m.id;
  perform public.decide_ai_draft(p_draft, true, 'Attached the proof of payment');
  return v_id;
end;
$$;

create or replace function public.add_remittance_file(
  p_remittance uuid, p_kind text, p_path text, p_file_name text, p_mime text, p_size bigint
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.contribution_remittances := private.remittance_for_change(p_remittance);
  v_id uuid;
begin
  if not private.can_attach(r.client_id) then
    raise exception 'Only the Owner or staff assigned to this client attach files to its remittances' using errcode = '42501';
  end if;
  if p_kind not in ('report', 'prn', 'proof') then raise exception 'Unknown kind of file' using errcode = '22023'; end if;
  if r.status = 'remitted' then raise exception 'This remittance is closed' using errcode = '22023'; end if;
  if p_kind = 'proof' and r.status <> 'approved' then raise exception 'Attach the proof of payment once the remittance is approved' using errcode = '22023'; end if;
  if p_path is null or p_path not like r.client_id::text || '/' || r.id::text || '/%' then
    raise exception 'The file is not in this remittance''s folder' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'remittance-files' and o.name = p_path) then
    raise exception 'The file has not been uploaded' using errcode = '22023';
  end if;
  if coalesce(p_size, 0) <= 0 then raise exception 'The file is empty' using errcode = '22023'; end if;
  insert into public.contribution_remittance_files (remittance_id, client_id, kind, file_name, mime_type, size_bytes, storage_path)
  values (r.id, r.client_id, p_kind, coalesce(nullif(btrim(p_file_name), ''), 'file'), coalesce(nullif(p_mime, ''), 'application/octet-stream'), p_size, p_path)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Work that is not attaching stays with the client's assigned staff: these checked
-- can_access_client(), which now also lets all-clients staff see a client.
-- ---------------------------------------------------------------------------

create or replace function public.add_client_note(
  p_client uuid,
  p_body text,
  p_kind text default 'general',
  p_pinned boolean default false,
  p_filing uuid default null,
  p_books_month date default null,
  p_entry uuid default null,
  p_request uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not (private.is_staff() and private.can_access_client_assigned(p_client)) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if coalesce(btrim(p_body), '') = '' then raise exception 'Write the note' using errcode = '22023'; end if;
  if num_nonnulls(p_filing, p_books_month, p_entry, p_request) > 1 then raise exception 'Attach the note to one place only' using errcode = '22023'; end if;
  insert into public.client_notes (client_id, body, kind, pinned, filing_instance_id, books_month, journal_entry_id, request_id, created_by)
  values (
    p_client, left(btrim(p_body), 4000), coalesce(p_kind, 'general'), coalesce(p_pinned, false),
    p_filing, date_trunc('month', p_books_month)::date, p_entry, p_request, auth.uid()
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.add_coa_rule(
  p_client uuid, p_kind text, p_value text, p_account uuid, p_note text default '', p_priority int default 100,
  p_source text default 'preparer', p_meeting uuid default null
) returns public.coa_mapping_rules
language plpgsql security definer set search_path = '' as $$
declare
  v text;
  r public.coa_mapping_rules;
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client_assigned(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  v := private.coa_rule_value(p_kind, p_value);
  perform private.coa_rule_account(p_client, p_account);
  if coalesce(p_source, 'preparer') not in ('preparer', 'meeting') then
    raise exception 'A rule added by staff comes from a preparer or a meeting' using errcode = '22023';
  end if;
  if coalesce(p_priority, 100) not between 1 and 999 then
    raise exception 'Priority runs from 1 (first) to 999' using errcode = '22023';
  end if;
  if length(coalesce(p_note, '')) > 2000 then
    raise exception 'The reason is too long (2,000 characters at most)' using errcode = '22023';
  end if;
  if not private.coa_rule_decider(p_client) then
    raise exception 'Only the Owner or the client''s preparer or reviewer adds a rule' using errcode = '42501';
  end if;
  if exists (select 1 from public.coa_mapping_rules where client_id = p_client and match_kind = p_kind and lower(match_value) = lower(v) and status = 'active') then
    raise exception 'An active rule already maps this. Retire it first.' using errcode = '23505';
  end if;
  insert into public.coa_mapping_rules (
    client_id, match_kind, match_value, account_id, note, priority, status, source, meeting_id,
    proposed_by_user, accepted_by, accepted_at
  ) values (
    p_client, p_kind, v, p_account, btrim(coalesce(p_note, '')), coalesce(p_priority, 100),
    'active', coalesce(p_source, 'preparer'), p_meeting,
    auth.uid(), auth.uid(), now()
  ) returning * into r;
  return r;
end;
$$;

create or replace function public.decide_ai_draft(p_id uuid, p_accept boolean, p_note text default null)
returns public.ai_drafts
language plpgsql security definer set search_path = '' as $$
declare
  d public.ai_drafts;
begin
  select * into d from public.ai_drafts where id = p_id for update;
  if d.id is null then
    raise exception 'No such draft' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or (d.client_id is not null and private.is_staff() and private.can_access_client_assigned(d.client_id))) then
    raise exception 'Only staff on this client can decide its drafts' using errcode = '42501';
  end if;
  if d.status <> 'open' then
    raise exception 'This draft was already %', d.status using errcode = '23514';
  end if;
  update public.ai_drafts
  set status = case when p_accept then 'accepted' else 'rejected' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = p_id
  returning * into d;
  return d;
end;
$$;

create or replace function public.update_registration_step(
  p_step uuid, p_status text, p_reference text, p_done_on date, p_fee numeric, p_notes text
) returns public.registration_steps
language plpgsql security definer set search_path = '' as $$
declare
  s public.registration_steps;
  k public.registration_cases;
begin
  select * into s from public.registration_steps where id = p_step;
  if s.id is null then raise exception 'Step not found' using errcode = 'P0002'; end if;
  select * into k from public.registration_cases where id = s.case_id;
  if not (private.is_staff() and private.can_access_client_assigned(k.client_id)) then
    raise exception 'Only staff on this client update its registration' using errcode = '42501';
  end if;
  if k.status <> 'open' then raise exception 'This registration is closed' using errcode = '22023'; end if;
  if p_status not in ('pending', 'in_progress', 'waiting_client', 'waiting_agency', 'done', 'not_applicable') then
    raise exception 'Choose a status' using errcode = '22023';
  end if;
  if p_status = 'done' and p_done_on is null then raise exception 'Enter the date this step was done' using errcode = '22023'; end if;
  if p_status = 'done' and s.code = 'bir_cor' and coalesce(btrim(p_reference), '') !~ '^\d{3}-\d{3}-\d{3}(-\d{3,5})?$' then
    raise exception 'Enter the TIN on the COR (123-456-789-00000)' using errcode = '22023';
  end if;
  if p_fee is not null and p_fee < 0 then raise exception 'The government fee cannot be negative' using errcode = '22023'; end if;

  update public.registration_steps set
    status = p_status,
    reference_no = nullif(btrim(p_reference), ''),
    done_on = case when p_status = 'done' then p_done_on end,
    government_fee = p_fee,
    notes = nullif(btrim(p_notes), ''),
    status_changed_at = case when status is distinct from p_status then now() else status_changed_at end,
    updated_by = auth.uid()
  where id = p_step
  returning * into s;
  return s;
end;
$$;

-- Customers and suppliers are book-keeping work: assigned staff only, as before.
alter policy client_parties_insert on public.client_parties
  with check (private.is_staff() and private.can_access_client_assigned(client_id));
alter policy client_parties_update on public.client_parties
  using (private.is_staff() and private.can_access_client_assigned(client_id))
  with check (private.is_staff() and private.can_access_client_assigned(client_id));

-- Uploading the file itself: the same widening as the functions above.
drop policy documents_files_insert on storage.objects;
create policy documents_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'documents'
  and (private.can_upload(private.document_client(name)) or private.can_attach(private.document_client(name)))
  and private.client_may(private.document_client(name), 'act')
  and (split_part(name, '/', 2) <> 'meetings' or private.is_staff())
);
drop policy filing_files_object_insert on storage.objects;
create policy filing_files_object_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'filing-files' and private.can_attach(private.document_client(name))
);
drop policy client_files_object_insert on storage.objects;
create policy client_files_object_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'client-files' and private.can_attach(private.document_client(name))
);
drop policy remittance_files_object_insert on storage.objects;
create policy remittance_files_object_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'remittance-files' and private.can_attach(private.document_client(name))
);

-- ---------------------------------------------------------------------------
-- Reading and setting the levels.
-- ---------------------------------------------------------------------------

/**
 * The signed-in staff member's access: {role, client_scope, levels: {module: level}} with
 * a level for every module; null for anyone who is not active staff.
 */
create or replace function public.my_module_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'role', sp.role,
    'client_scope', case when sp.role = 'owner' then 'all' else sp.client_scope end,
    'levels', (select jsonb_object_agg(m.module, private.module_level(m.module)) from unnest(private.access_modules()) m (module))
  )
  from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active
$$;

/** Owner: a role's default level in each module. p_levels is {module: 'none'|'view'|'edit'}. */
create or replace function public.set_role_module_access(p_role text, p_levels jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_brand uuid;
  k text;
  v text;
begin
  if not private.is_owner() then raise exception 'Only the Owner sets staff access' using errcode = '42501'; end if;
  if p_role not in ('reviewer', 'staff') then raise exception 'Choose Reviewer or Staff' using errcode = '22023'; end if;
  if jsonb_typeof(p_levels) is distinct from 'object' then raise exception 'No levels given' using errcode = '22023'; end if;
  select brand_id into v_brand from public.staff_profiles where user_id = auth.uid();
  for k, v in select * from jsonb_each_text(p_levels) loop
    if not (k = any (private.access_modules())) then raise exception 'Unknown module %', k using errcode = '22023'; end if;
    if v not in ('none', 'view', 'edit') then raise exception 'Unknown level %', v using errcode = '22023'; end if;
    insert into public.staff_role_access (brand_id, role, module, level, updated_at, updated_by)
    values (v_brand, p_role, k, v, now(), auth.uid())
    on conflict (brand_id, role, module) do update
      set level = excluded.level, updated_at = now(), updated_by = auth.uid()
      where public.staff_role_access.level is distinct from excluded.level;
  end loop;
end;
$$;

/**
 * Owner: one person's client scope and levels. p_levels is {module: 'none'|'view'|'edit'|null};
 * null (or a module left out) means the role's default.
 */
create or replace function public.set_staff_module_access(p_user uuid, p_client_scope text, p_levels jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  sp public.staff_profiles;
  k text;
  v text;
begin
  if not private.is_owner() then raise exception 'Only the Owner sets staff access' using errcode = '42501'; end if;
  select * into sp from public.staff_profiles where user_id = p_user;
  if sp.user_id is null then raise exception 'Staff member not found' using errcode = 'P0002'; end if;
  if sp.role = 'owner' then raise exception 'The Owner always has full access' using errcode = '22023'; end if;
  if p_client_scope not in ('assigned', 'all') then raise exception 'Choose which clients' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_levels, '{}'::jsonb)) <> 'object' then raise exception 'No levels given' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each_text(coalesce(p_levels, '{}'::jsonb)) loop
    if not (k = any (private.access_modules())) then raise exception 'Unknown module %', k using errcode = '22023'; end if;
    if v is not null and v not in ('none', 'view', 'edit') then raise exception 'Unknown level %', v using errcode = '22023'; end if;
  end loop;

  update public.staff_profiles set client_scope = p_client_scope where user_id = p_user and client_scope <> p_client_scope;
  delete from public.staff_module_access a
  where a.user_id = p_user and (coalesce(p_levels, '{}'::jsonb) -> a.module is null or jsonb_typeof(p_levels -> a.module) = 'null');
  insert into public.staff_module_access (user_id, module, level, updated_at, updated_by)
  select p_user, e.key, e.value, now(), auth.uid()
  from jsonb_each_text(coalesce(p_levels, '{}'::jsonb)) e where e.value is not null
  on conflict (user_id, module) do update
    set level = excluded.level, updated_at = now(), updated_by = auth.uid()
    where public.staff_module_access.level is distinct from excluded.level;
end;
$$;

revoke all on function public.my_module_access() from public, anon;
revoke all on function public.set_role_module_access(text, jsonb) from public, anon;
revoke all on function public.set_staff_module_access(uuid, text, jsonb) from public, anon;
grant execute on function public.my_module_access() to authenticated;
grant execute on function public.set_role_module_access(text, jsonb) to authenticated;
grant execute on function public.set_staff_module_access(uuid, text, jsonb) to authenticated;
