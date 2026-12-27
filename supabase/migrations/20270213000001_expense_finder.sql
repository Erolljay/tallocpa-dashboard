-- Expense finder (Owner's request, 27 December 2026).
--
-- One more way documents come in, beside the portal upload, Telegram and
-- the upload link. A client's contact connects their own email on the portal's Upload page.
-- The search runs in the contact's own browser (src/lib/email-finder): the mailbox's
-- permission, the emails and the files found never reach this database or the app's server.
-- Only the files the contact ticks and sends arrive, as documents with source 'email', into
-- the same review as every other document. Off for every client until staff switch it on
-- (clients.email_finder_enabled).
--
--   documents.email_key   fingerprint (SHA-256) of the email and file it came from, so the
--                         finder can show it as sent. Kept for sent files only.
--   documents.file_hash   fingerprint of the file itself: the same invoice sent to two
--                         addresses is taken once.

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
