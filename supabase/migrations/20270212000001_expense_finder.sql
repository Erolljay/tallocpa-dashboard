-- Expense finder and foreign digital services (Owner's request, 27 December 2026).
--
-- 1. Expense finder: one more way documents come in, beside the portal upload, Telegram and
--    the upload link. A client's contact connects their own email on the portal's Upload page.
--    The search runs in the contact's own browser (src/lib/email-finder): the mailbox's
--    permission, the emails and the files found never reach this database or the app's server.
--    Only the files the contact ticks and sends arrive, as documents with source 'email', into
--    the same review as every other document. Off for every client until staff switch it on
--    (clients.email_finder_enabled).
--
--      documents.email_key   fingerprint (SHA-256) of the email and file it came from, so the
--                            finder can show it as sent. Kept for sent files only.
--      documents.file_hash   fingerprint of the file itself: the same invoice sent to two
--                            addresses is taken once.
--
-- 2. Foreign digital services in the SLP (Google, Zoom, Canva…): an invoice in dollars read as
--    pesos would be booked wrong. Staff enter, on the document's own page, the currency, the
--    invoice's net and VAT, who accounts for the VAT (RA 12023; RR 3-2025) and the pesos the
--    card or bank actually took. The peso figures that follow become the document's figures
--    to approve, so it goes to the SLP as a purchase of services like any other. The foreign
--    side stays behind the document (foreign_services). The SLP and its DAT file do not change.
--
-- No AI employee gets a policy on foreign_services (closed by default).

alter table public.clients add column email_finder_enabled boolean not null default false;

alter table public.documents
  add column email_key text check (email_key ~ '^[0-9a-f]{64}$'),
  add column file_hash text check (file_hash ~ '^[0-9a-f]{64}$');
create index documents_from_email_idx on public.documents (client_id) where email_key is not null;
comment on column public.documents.email_key is 'Expense finder only: SHA-256 of the email and file name it was sent from. Never the email itself.';

/**
 * Portal contact: register one invoice they chose to send from their own email. Same
 * placement, access and quarter rules as register_document(), which it calls; the file then
 * goes to storage and is confirmed the usual way (confirm_document()).
 */
create or replace function public.register_email_document(
  p_client uuid,
  p_month date,
  p_file_name text,
  p_mime_type text,
  p_size bigint,
  p_email_key text,
  p_file_hash text
) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
begin
  if not private.is_client_user(p_client) or not private.client_may(p_client, 'act') then
    raise exception 'You cannot send documents for this client' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clients c where c.id = p_client and c.email_finder_enabled) then
    raise exception 'Finding invoices in email is not on for this client' using errcode = '42501';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf') then
    raise exception 'Only photos and PDF files can be sent' using errcode = '22023';
  end if;
  if p_size is null or p_size <= 0 or p_size > 20971520 then
    raise exception 'Files must be under 20 MB' using errcode = '22023';
  end if;
  if p_email_key is null or p_file_hash is null then
    raise exception 'The file could not be identified. Search again.' using errcode = '22023';
  end if;
  -- One at a time per client, so two open pages cannot send the same invoice together.
  perform pg_advisory_xact_lock(hashtextextended('expense_finder:' || p_client::text, 0));
  if exists (
    select 1 from public.documents x
    where x.client_id = p_client and (x.email_key = p_email_key or x.file_hash = p_file_hash)
      and x.status not in ('uploading', 'returned', 'withdrawn')
  ) then
    raise exception 'This invoice was already sent' using errcode = '23505';
  end if;
  d := public.register_document(p_client, 'purchase_receipt', p_month, p_file_name, p_mime_type, p_size, null);
  update public.documents set source = 'email', email_key = p_email_key, file_hash = p_file_hash
  where id = d.id returning * into d;
  return d;
end;
$$;
revoke execute on function public.register_email_document(uuid, date, text, text, bigint, text, text) from public, anon;
grant execute on function public.register_email_document(uuid, date, text, text, bigint, text, text) to authenticated;

create table public.foreign_services (
  document_id uuid primary key references public.documents (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$' and currency <> 'PHP'),
  -- In the invoice's own currency.
  net numeric(14, 2) not null check (net > 0),
  vat numeric(14, 2) not null default 0 check (vat >= 0),
  -- Who accounts for the 12% VAT: the supplier charged it on the invoice; the client withholds
  -- and remits it (BIR Form 1600-VT); or none is due (an exempt service).
  vat_by text not null check (vat_by in ('supplier', 'client', 'none')),
  -- Input VAT is claimed only when staff say so (a VAT-registered client, with its proof).
  claim_vat boolean not null default false,
  -- What the card or bank took for it, in pesos, and when. The actual rate follows from it.
  peso_paid numeric(14, 2) check (peso_paid > 0),
  paid_on date,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  check ((vat_by = 'supplier') = (vat > 0)),
  check (not (claim_vat and vat_by = 'none'))
);
create index foreign_services_client_idx on public.foreign_services (client_id);
create trigger audit after insert or update or delete on public.foreign_services for each row execute function private.audit();

alter table public.foreign_services enable row level security;
create policy foreign_services_read on public.foreign_services for select to authenticated
  using (private.is_staff() and private.can_access_client(client_id));
revoke insert, update, delete on public.foreign_services from anon, authenticated;

/**
 * The peso figures of a foreign service, as the review form keeps them. Mirrors
 * pesoFigures() in src/lib/foreign-services/pesos.ts (both are tested on the same cases).
 *   rate = pesos taken / what was paid the supplier (net, plus the VAT it charged)
 *   VAT the client withholds = 12% of the net in pesos, on top of what was paid
 * Claimed: a VATable purchase of services. Not claimed: the whole cost, with no input VAT.
 */
create or replace function private.foreign_service_figures(f public.foreign_services) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  n numeric;
  v numeric;
begin
  if f.peso_paid is null then return '{}'::jsonb; end if;
  n := round(f.net * f.peso_paid / (f.net + f.vat), 2);
  v := case f.vat_by when 'supplier' then f.peso_paid - n when 'client' then round(n * 0.12, 2) else 0 end;
  if f.claim_vat then
    return jsonb_build_object('vatable', to_char(n, 'FM999999999990.00'), 'vatable_services', to_char(n, 'FM999999999990.00'),
      'vatable_goods', null, 'vatable_capital', null, 'vat', to_char(v, 'FM999999999990.00'),
      'vat_exempt', null, 'zero_rated', null, 'total', to_char(n + v, 'FM999999999990.00'), 'slp_category', 'services');
  end if;
  return jsonb_build_object('vatable', null, 'vatable_services', null, 'vatable_goods', null, 'vatable_capital', null, 'vat', null,
    'vat_exempt', to_char(n + v, 'FM999999999990.00'), 'zero_rated', null, 'total', to_char(n + v, 'FM999999999990.00'), 'slp_category', 'exempt');
end;
$$;

-- Until its figures are approved, a foreign service's document shows the pesos, also after
-- OCR reads it again.
create or replace function private.foreign_service_pesos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.foreign_services;
begin
  if new.approved_fields is null then
    select x.* into f from public.foreign_services x join public.documents d on d.id = x.document_id
    where x.document_id = new.document_id and d.doc_type = 'purchase_receipt';
    if f.peso_paid is not null then new.fields := coalesce(new.fields, '{}'::jsonb) || private.foreign_service_figures(f); end if;
  end if;
  return new;
end;
$$;
create trigger foreign_service_pesos before insert or update of fields on public.extractions
  for each row execute function private.foreign_service_pesos();

/** Staff (Owner or assigned): enter a foreign service's currency, amounts and pesos, before its figures are approved. */
create or replace function public.save_foreign_service(
  p_document uuid,
  p_currency text,
  p_net numeric,
  p_vat numeric,
  p_vat_by text,
  p_claim_vat boolean,
  p_peso_paid numeric,
  p_paid_on date
) returns public.foreign_services
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  f public.foreign_services;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.is_staff() or not private.can_access_client(d.client_id) then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(d.client_id)) then
    raise exception 'Only the Owner or staff assigned to this client can do this' using errcode = '42501';
  end if;
  if d.doc_type <> 'purchase_receipt' or d.status not in ('received', 'under_review')
     or exists (select 1 from public.extractions e where e.document_id = d.id and e.approved_at is not null) then
    raise exception 'Only a purchase still waiting for approval can be entered in a foreign currency' using errcode = '22023';
  end if;
  insert into public.foreign_services as x (document_id, client_id, currency, net, vat, vat_by, claim_vat, peso_paid, paid_on, updated_by)
  values (d.id, d.client_id, upper(btrim(p_currency)), p_net, coalesce(p_vat, 0), p_vat_by, coalesce(p_claim_vat, false), p_peso_paid, p_paid_on, auth.uid())
  on conflict (document_id) do update set currency = excluded.currency, net = excluded.net, vat = excluded.vat, vat_by = excluded.vat_by,
    claim_vat = excluded.claim_vat, peso_paid = excluded.peso_paid, paid_on = excluded.paid_on, updated_by = excluded.updated_by, updated_at = now()
  returning * into f;
  -- The trigger above puts the pesos in.
  update public.extractions set fields = coalesce(fields, '{}'::jsonb) where document_id = d.id and approved_at is null;
  return f;
end;
$$;

/** Staff (Owner or assigned): this purchase is in pesos after all. Read it again to bring back the figures printed on it. */
create or replace function public.remove_foreign_service(p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.foreign_services f using public.documents d
  where f.document_id = p_document and d.id = f.document_id and d.status in ('received', 'under_review')
    and private.is_staff() and private.can_access_client(f.client_id) and (private.is_owner() or private.is_assigned(f.client_id));
  if not found then raise exception 'Document not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function private.foreign_service_figures(public.foreign_services) from public, anon, authenticated;
revoke all on function private.foreign_service_pesos() from public, anon, authenticated;
revoke execute on function public.save_foreign_service(uuid, text, numeric, numeric, text, boolean, numeric, date) from public, anon;
revoke execute on function public.remove_foreign_service(uuid) from public, anon;
grant execute on function public.save_foreign_service(uuid, text, numeric, numeric, text, boolean, numeric, date) to authenticated;
grant execute on function public.remove_foreign_service(uuid) to authenticated;
