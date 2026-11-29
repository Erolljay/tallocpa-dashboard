-- Upload links (Owner's request, 29 November 2026).
--
-- Most clients do not open the portal. They talk to the firm in a Viber or Messenger
-- group chat (the firm's Viber number, the Owner's Facebook for clients). Staff pin the
-- client's upload link in that group; whoever in the group taps it sends photos or PDFs
-- straight into that client's Inbox, without signing in. The link is the permission, as
-- with a statement's share link (20270105000001_soa_share_link.sql).
--
--   upload_links       one link per client: 64 hex characters, made by the Owner or staff
--                      assigned to the client. "New link" replaces it (the old one stops
--                      working); "Turn off" deletes it.
--   documents.source   'link' for a file sent through it.
--   documents.sender_name
--                      the name the sender typed ("Who's sending?"), optional: the group
--                      is often people with no portal login. uploaded_by is the staff
--                      member who made the link (documents need a login behind them).
--
-- Only "choose files and Send" is required. The kind of document defaults to Other
-- (staff set the right kind in review: set_document_type below) and the month to the
-- month now open for documents. The link can only add files: it shows nothing of the
-- client's but its name. A client may send at most 100 files an hour through it.
--
-- The upload page runs on the server with the secret key; the link functions are for
-- the service role only. upload_links has no write policies and none for AI employees.

alter table public.documents drop constraint documents_source_check;
alter table public.documents add constraint documents_source_check check (source in ('portal', 'staff', 'email', 'batch', 'telegram', 'link'));
alter table public.register_lines drop constraint register_lines_source_check;
alter table public.register_lines add constraint register_lines_source_check check (source in ('portal', 'staff', 'email', 'batch', 'telegram', 'link'));

alter table public.documents add column sender_name text check (sender_name is null or char_length(sender_name) between 1 and 80);
comment on column public.documents.sender_name is
  'Upload links only: the name the sender typed. uploaded_by is the staff member who made the link.';

create table public.upload_links (
  client_id uuid primary key references public.clients (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

alter table public.upload_links enable row level security;

-- The Owner and staff assigned to the client see its link (to copy it again).
create policy upload_links_read on public.upload_links for select to authenticated
  using (private.is_owner() or private.is_assigned(client_id));

/** Staff (Owner or assigned): the client's upload link, made on first ask. p_renew replaces it. */
create or replace function public.upload_link(p_client uuid, p_renew boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t text;
  st text;
begin
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client can do this' using errcode = '42501';
  end if;
  select status into st from public.clients where id = p_client;
  if st is null then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if st in ('inactive', 'archived') then
    raise exception 'This client is %: it cannot have an upload link', st using errcode = '22023';
  end if;
  select token into t from public.upload_links where client_id = p_client for update;
  if t is null or p_renew then
    t := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    insert into public.upload_links (client_id, token, created_by) values (p_client, t, auth.uid())
    on conflict (client_id) do update set token = excluded.token, created_by = excluded.created_by,
      created_at = now(), last_used_at = null;
  end if;
  return t;
end;
$$;

/** Staff (Owner or assigned): turn the client's upload link off. */
create or replace function public.upload_link_off(p_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client can do this' using errcode = '42501';
  end if;
  delete from public.upload_links where client_id = p_client;
end;
$$;

/** The link's client, if the link works: one row or none. */
create or replace function private.upload_link_target(p_token text) returns public.clients
language sql stable security definer set search_path = '' as $$
  select c.* from public.upload_links l join public.clients c on c.id = l.client_id
  where l.token = p_token and c.status not in ('inactive', 'archived')
$$;

/** Upload page (service role): who the link sends for, and the month now open for documents. */
create or replace function public.upload_link_client(p_token text)
returns table (client_id uuid, name text, open_month date)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name,
    case when extract(day from private.manila_today()) <= c.submission_cutoff_day
         then (date_trunc('month', private.manila_today()) - interval '1 month')::date
         else date_trunc('month', private.manila_today())::date end
  from private.upload_link_target(p_token) c
  where c.id is not null
$$;

/**
 * Upload page (service role), step 1: a document row for a file about to be sent
 * through the link. Same placement as register_document(); kind defaults to Other and
 * month to the open month. Returns the row (its storage_path is where the file goes).
 */
create or replace function public.upload_link_register(
  p_token text,
  p_doc_type text,
  p_month date,
  p_file_name text,
  p_mime_type text,
  p_size bigint,
  p_sender text
) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  l public.upload_links;
  d public.documents;
  today date := private.manila_today();
  open_month date;
  m date;
  placed record;
  new_id uuid := gen_random_uuid();
  safe_name text;
  kind text := coalesce(nullif(p_doc_type, ''), 'other');
begin
  c := private.upload_link_target(p_token);
  if c.id is null then
    raise exception 'This upload link no longer works. Ask Tallo CPA for the new one.' using errcode = 'P0002';
  end if;
  select * into l from public.upload_links where client_id = c.id;
  if kind not in ('sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued', 'cor', 'other') then
    raise exception 'Unknown document type' using errcode = '22023';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf') then
    raise exception '%: send photos (JPEG, PNG, HEIC) or PDF files.', coalesce(p_file_name, 'This file') using errcode = '22023';
  end if;
  if p_size is null or p_size <= 0 or p_size > 20971520 then
    raise exception '%: files must be under 20 MB.', coalesce(p_file_name, 'This file') using errcode = '22023';
  end if;
  if (select count(*) from public.documents
      where client_id = c.id and source = 'link' and created_at > now() - interval '1 hour') >= 100 then
    raise exception 'That is a lot of files in one hour. Please wait a little and send the rest later.' using errcode = '54000';
  end if;

  open_month := case when extract(day from today) <= c.submission_cutoff_day
                     then (date_trunc('month', today) - interval '1 month')::date
                     else date_trunc('month', today)::date end;
  m := coalesce(date_trunc('month', p_month)::date, open_month);
  if m > date_trunc('month', today)::date then
    raise exception 'Choose this month or an earlier one' using errcode = '22023';
  end if;
  placed := private.document_period(m, today, c.submission_cutoff_day, c.fiscal_year_end_month);
  safe_name := left(regexp_replace(coalesce(nullif(trim(p_file_name), ''), 'document'), '[^A-Za-z0-9._-]+', '_', 'g'), 120);

  insert into public.documents (id, client_id, uploaded_by, source, sender_name, doc_type, period, document_month, late, prior_year,
                                file_name, mime_type, size_bytes, storage_path)
  values (new_id, c.id, l.created_by, 'link', nullif(left(trim(coalesce(p_sender, '')), 80), ''), kind,
          placed.period, m, placed.late, placed.prior_year,
          left(coalesce(nullif(trim(p_file_name), ''), 'document'), 200), p_mime_type, p_size,
          c.id || '/' || new_id || '/' || safe_name)
  returning * into d;
  return d;
end;
$$;

/** Upload page (service role), step 2: the file has arrived; the document becomes Received. */
create or replace function public.upload_link_confirm(p_token text, p_document uuid) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  d public.documents;
begin
  c := private.upload_link_target(p_token);
  select * into d from public.documents where id = p_document for update;
  if c.id is null or d.id is null or d.client_id <> c.id or d.source <> 'link' then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  if d.status <> 'uploading' then return d; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = d.storage_path) then
    raise exception 'The file has not arrived yet; try the upload again' using errcode = '22023';
  end if;
  update public.documents set status = 'received' where id = d.id returning * into d;
  update public.upload_links set last_used_at = now() where client_id = c.id;
  return d;
end;
$$;

/**
 * Staff (Owner or assigned): correct the kind of a document not yet approved, e.g. one
 * sent through an upload link as Other. Not payroll (it is read another way), not a
 * bundled PDF or one of its invoices, and not once its OCR reading is approved.
 */
create or replace function public.set_document_type(p_document uuid, p_doc_type text) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.can_access_client(d.client_id) then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(d.client_id)) then
    raise exception 'Only staff assigned to this client can change its documents' using errcode = '42501';
  end if;
  if p_doc_type not in ('sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued', 'cor', 'other') then
    raise exception 'Choose a kind of client document' using errcode = '22023';
  end if;
  if d.doc_type not in ('sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued', 'cor', 'other')
     or d.status not in ('received', 'under_review') or d.bundle_id is not null then
    raise exception 'The kind of this document cannot be changed' using errcode = '22023';
  end if;
  if exists (select 1 from public.extractions e where e.document_id = d.id and e.approved_at is not null) then
    raise exception 'Its reading is already approved: the kind can no longer be changed' using errcode = '22023';
  end if;
  if d.doc_type = p_doc_type then return d; end if;
  update public.documents set doc_type = p_doc_type where id = d.id returning * into d;
  return d;
end;
$$;

revoke execute on function public.upload_link(uuid, boolean) from public, anon;
revoke execute on function public.upload_link_off(uuid) from public, anon;
revoke execute on function private.upload_link_target(text) from public, anon, authenticated;
revoke execute on function public.upload_link_client(text) from public, anon, authenticated;
revoke execute on function public.upload_link_register(text, text, date, text, text, bigint, text) from public, anon, authenticated;
revoke execute on function public.upload_link_confirm(text, uuid) from public, anon, authenticated;
revoke execute on function public.set_document_type(uuid, text) from public, anon;
grant execute on function public.upload_link(uuid, boolean) to authenticated;
grant execute on function public.upload_link_off(uuid) to authenticated;
grant execute on function public.upload_link_client(text) to service_role;
grant execute on function public.upload_link_register(text, text, date, text, text, bigint, text) to service_role;
grant execute on function public.upload_link_confirm(text, uuid) to service_role;
grant execute on function public.set_document_type(uuid, text) to authenticated;

-- Onboarding: "Upload link made" (Client access). The Onboarding Officer sees the same
-- checklist as staff, so its facts gain a yes/no for the link (never the link itself).
alter function public.ai_onboarding_facts(uuid) rename to ai_onboarding_facts_base;
alter function public.ai_onboarding_facts_base(uuid) set schema private;
revoke all on function private.ai_onboarding_facts_base(uuid) from public, anon, authenticated;

create or replace function public.ai_onboarding_facts(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  facts jsonb := private.ai_onboarding_facts_base(p_client);
begin
  return facts || jsonb_build_object('upload_link', exists (select 1 from public.upload_links l where l.client_id = p_client));
end;
$$;

revoke all on function public.ai_onboarding_facts(uuid) from public;
grant execute on function public.ai_onboarding_facts(uuid) to authenticated;
