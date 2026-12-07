-- A client replaces or deletes a document the firm returned to them (Owner, 7 December 2026).
--
-- Until now a returned document could only be answered with a reply: the client uploaded a
-- new copy from the Upload tab, separately, and staff had to work out which file it fixed,
-- while the returned one stayed on the client's list for good. Now, on each returned
-- document, the portal offers:
--
--   Replace file  the new photo or PDF goes through the usual upload (register, storage,
--                 confirm, OCR) but is registered with register_replacement: same client,
--                 kind, month and period as the returned one, and replaces_document_id
--                 pointing at it. When the file arrives (confirm_document) the returned one
--                 is withdrawn, reason 'replaced'.
--   Delete        withdraw_returned_document: the returned one is withdrawn, reason 'deleted'.
--
-- Withdrawn is a soft delete (Owner's decision): the row and the file stay, with who
-- withdrew it and when. It leaves the portal and the staff Inbox, but staff still open it
-- from the client's documents and its own page. Only a returned document can be withdrawn,
-- only by a contact of its client who may act (uploader or full, business current), the
-- same rule the portal applies with canAct(). An invoice of a split PDF is withdrawn on
-- its own; the rest of the bundle stays as it is (Owner's decision).
--
-- The assigned staff (else the Owner) are told, as for a client's request.
--
-- AI employees: no new table. The new columns sit on public.documents, which the Document
-- Clerk already reads; nothing here lets an AI employee change a row.

-- ---------------------------------------------------------------------------
-- 1. Columns and status
-- ---------------------------------------------------------------------------
alter table public.documents
  add column replaces_document_id uuid references public.documents (id) on delete set null,
  add column withdrawn_at timestamptz,
  add column withdrawn_by uuid references auth.users (id) on delete set null,
  add column withdrawn_reason text check (withdrawn_reason in ('deleted', 'replaced'));

comment on column public.documents.replaces_document_id is
  'The returned document this one was sent to replace, from the portal''s Replace file.';
comment on column public.documents.withdrawn_at is
  'When the client withdrew this returned document (status withdrawn). The row and file are kept.';
comment on column public.documents.withdrawn_by is 'The contact who withdrew it.';
comment on column public.documents.withdrawn_reason is 'deleted (the client deleted it) or replaced (a new file replaced it).';

-- Staff find the replacement from the old document's page.
create index documents_replaces_idx on public.documents (replaces_document_id) where replaces_document_id is not null;

alter table public.documents drop constraint documents_status_check;
alter table public.documents add constraint documents_status_check
  check (status in ('uploading', 'received', 'under_review', 'posted', 'returned', 'split', 'withdrawn'));
-- A withdrawn document always says when and why; nothing else carries those.
alter table public.documents add constraint documents_withdrawn_check
  check ((status = 'withdrawn') = (withdrawn_at is not null and withdrawn_reason is not null));

-- The kind of notification staff get.
do $$
declare
  def text;
begin
  select pg_get_constraintdef(c.oid) into def
  from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  if def is not null and position('document_withdrawn' in def) = 0 then
    execute 'alter table public.notifications drop constraint notifications_kind_check';
    execute 'alter table public.notifications add constraint notifications_kind_check '
      || replace(def, 'ARRAY[', 'ARRAY[''document_withdrawn''::text, ');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Who may touch a returned document
-- ---------------------------------------------------------------------------
-- The returned document, locked, once the caller is shown to be a contact of its client
-- who may act. Staff are not contacts: they return and review, they do not withdraw.
create or replace function private.returned_for_contact(p_document uuid) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.is_client_user(d.client_id) or d.doc_type in ('filed_return', 'payment_proof', 'meeting_minutes') then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  -- Uploader or full access, business current (view only and closing businesses are refused).
  perform private.client_guard(d.client_id, 'act');
  if d.status <> 'returned' then
    raise exception 'Only a document we returned to you can be replaced or deleted' using errcode = '22023';
  end if;
  return d;
end;
$$;

-- Withdraws a returned document and tells the staff. Called once the caller is checked
-- (returned_for_contact) or, for a replacement, once its file has arrived. A document no
-- longer returned (already withdrawn by another tab) is left as it is.
create or replace function private.withdraw_document(p_document uuid, p_reason text, p_replacement uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  c text;
  staff uuid[];
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or d.status <> 'returned' then return; end if;
  update public.documents
    set status = 'withdrawn', withdrawn_at = now(), withdrawn_by = auth.uid(), withdrawn_reason = p_reason
    where id = d.id;
  select name into c from public.clients where id = d.client_id;
  staff := private.client_staff_ids(d.client_id);
  if cardinality(staff) = 0 then staff := private.owner_ids(); end if;
  perform private.notify(
    staff, 'document_withdrawn',
    c || ': ' || case when p_reason = 'replaced' then 'replaced' else 'deleted' end || ' the returned file ' || d.file_name,
    case when p_reason = 'replaced'
      then 'The new file is in the Inbox. The returned one is kept on file, withdrawn.'
      else 'It no longer needs review. It is kept on file, withdrawn.' end,
    '/app/documents/' || coalesce(p_replacement, d.id), d.client_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Delete: withdraw a returned document
-- ---------------------------------------------------------------------------
create or replace function public.withdraw_returned_document(p_document uuid) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
begin
  d := private.returned_for_contact(p_document);
  perform private.withdraw_document(d.id, 'deleted');
  select * into d from public.documents where id = d.id;
  return d;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Replace: register the new file in the returned one's place
-- ---------------------------------------------------------------------------
-- Step 1 of the usual upload (as register_document), for a replacement: the new document
-- takes the returned one's client, kind, month and period, so it lands where the returned
-- one was. It keeps the returned one's lateness: fixing a returned file is not a new late
-- submission (mark_after_confirmation would otherwise mark it late after the client
-- confirmed the month). Steps 2 and 3 are the usual storage upload and confirm_document.
create or replace function public.register_replacement(p_document uuid, p_file_name text, p_mime_type text, p_size bigint) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  old public.documents;
  d public.documents;
  new_id uuid := gen_random_uuid();
  safe_name text;
begin
  old := private.returned_for_contact(p_document);
  if coalesce(p_size, 0) <= 0 then raise exception 'The file is empty' using errcode = '22023'; end if;
  safe_name := left(regexp_replace(coalesce(nullif(trim(p_file_name), ''), 'document'), '[^A-Za-z0-9._-]+', '_', 'g'), 120);
  insert into public.documents (id, client_id, uploaded_by, source, doc_type, period, document_month, late, prior_year, carried_from,
                                file_name, mime_type, size_bytes, storage_path, replaces_document_id)
  values (
    new_id, old.client_id, auth.uid(), 'portal', old.doc_type, old.period, old.document_month, old.late, old.prior_year, old.carried_from,
    coalesce(nullif(trim(p_file_name), ''), 'document'), p_mime_type, p_size,
    old.client_id || '/' || new_id || '/' || safe_name,
    old.id
  ) returning * into d;
  if d.late is distinct from old.late then
    update public.documents set late = old.late where id = d.id returning * into d;
  end if;
  return d;
end;
$$;

-- As before (20261123000008_documents.sql), plus: a replacement's arrival withdraws the
-- returned document it replaces, in the same transaction.
create or replace function public.confirm_document(p_document uuid) returns public.documents
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or d.uploaded_by <> auth.uid() then
    raise exception 'Document not found' using errcode = 'P0002';
  end if;
  if d.status <> 'uploading' then return d; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = d.storage_path) then
    raise exception 'The file has not arrived yet; try the upload again' using errcode = '22023';
  end if;
  update public.documents set status = 'received' where id = d.id returning * into d;
  if d.replaces_document_id is not null then
    perform private.withdraw_document(d.replaces_document_id, 'replaced', d.id);
  end if;
  return d;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Withdrawn documents count for nothing
-- ---------------------------------------------------------------------------
-- Each as its latest definition, with 'withdrawn' left out beside 'uploading' / 'split'.
-- Not changed on purpose: the client's scorecard and late-filing causes (what the client
-- sent and when stays history), and every list that names the statuses it wants
-- (received, under_review, posted), which never included withdrawn.

-- 20261231000003_split_bundled_pdfs.sql: a closing month does not carry a withdrawn document forward.
create or replace function private.close_cycle(p_cycle uuid, p_by uuid) returns public.document_cycles
language plpgsql security definer set search_path = '' as $$
declare
  y public.document_cycles;
  fye int;
  next_m date;
  moved int := 0;
  queued int := 0;
begin
  select * into y from public.document_cycles where id = p_cycle for update;
  if y.closed_at is not null then return y; end if;
  select fiscal_year_end_month into fye from public.clients where id = y.client_id;
  next_m := (y.period + interval '1 month')::date;

  update public.document_cycles set closed_at = now(), closed_by = p_by where id = y.id;

  if private.taxable_year(next_m, fye) = private.taxable_year(y.period, fye) then
    -- The place_document trigger moves each one past any closed months.
    with moved_docs as (
      update public.documents d set period = next_m, carried_from = coalesce(d.carried_from, y.period)
      where d.client_id = y.client_id and d.period = y.period and d.status not in ('posted', 'split', 'withdrawn')
        and private.is_submission(d.doc_type) and not d.prior_year and d.exception_status is null
      returning 1
    ) select count(*) into moved from moved_docs;
  else
    with queued_docs as (
      update public.documents d set exception_status = 'open', exception_reason = 'Not posted when the taxable year closed'
      where d.client_id = y.client_id and d.period = y.period and d.status not in ('posted', 'split', 'withdrawn')
        and private.is_submission(d.doc_type) and d.exception_status is null
      returning 1
    ) select count(*) into queued from queued_docs;
  end if;

  update public.document_cycles set carried_forward = moved, to_exceptions = queued where id = y.id returning * into y;
  return y;
end;
$$;

-- 20261231000003_split_bundled_pdfs.sql: a withdrawn invoice neither fills nor leaves a gap.
create or replace function private.missing_invoices(p_client uuid, p_period date)
returns table (prefix text, num bigint, width int)
language sql stable security definer set search_path = '' as $$
  with nums as (
    select d.document_month, n.prefix, n.num, n.width
    from public.documents d
    join public.extractions x on x.document_id = d.id
    cross join lateral private.invoice_number_parts(coalesce(nullif(x.approved_fields ->> 'number', ''), x.fields ->> 'number')) n
    where d.client_id = p_client and d.doc_type = 'sales_invoice' and d.status not in ('uploading', 'returned', 'split', 'withdrawn')
      and d.document_month between (p_period - interval '12 months')::date and (p_period + interval '12 months')::date
  ),
  cur as (
    select n.prefix, min(n.num) as lo, max(n.num) as hi, max(n.width) as w from nums n where n.document_month = p_period group by n.prefix
  ),
  bounds as (
    select c.prefix, c.hi, c.w,
      coalesce((select max(o.num) from nums o where o.prefix = c.prefix and o.document_month < p_period and o.num < c.lo and o.num >= c.lo - 51), c.lo) as lo
    from cur c
  ),
  -- Every number of the series in range, whatever month it was sent for, in order.
  present as (
    select distinct b.prefix, b.w, o.num from bounds b join nums o on o.prefix = b.prefix and o.num between b.lo and b.hi
  ),
  pairs as (select p.prefix, p.w, p.num, lead(p.num) over (partition by p.prefix order by p.num) as next from present p)
  select pr.prefix, g as num, pr.w as width
  from pairs pr cross join lateral generate_series(pr.num + 1, pr.next - 1) g
  where pr.next - pr.num - 1 between 1 and 50
    and not exists (select 1 from public.cancelled_invoices ci where ci.client_id = p_client and ci.prefix = pr.prefix and ci.num = g)
  order by 1, 2
$$;

-- 20261231000003_split_bundled_pdfs.sql: the fee volume counts a replaced file once (its replacement).
create or replace function public.client_document_volume(p_from date, p_to date)
returns table (client_id uuid, month date, documents int)
language sql stable set search_path = '' as $$
  select d.client_id, d.document_month, count(*)::int
  from public.documents d
  where d.document_month between date_trunc('month', p_from)::date and date_trunc('month', p_to)::date
    and private.is_submission(d.doc_type)
    and d.status not in ('uploading', 'split', 'withdrawn')
  group by d.client_id, d.document_month
$$;

-- 20261231000003_split_bundled_pdfs.sql: a month with only withdrawn documents has nothing sent.
create or replace function public.confirm_month_complete(p_client uuid, p_period date, p_cancelled jsonb default '[]'::jsonb)
returns public.document_cycles
language plpgsql security definer set search_path = '' as $$
declare
  y public.document_cycles;
  m date := date_trunc('month', p_period)::date;
  sent int;
  open_list text;
begin
  if not private.can_upload(p_client) then
    raise exception 'You cannot do this for this client' using errcode = '42501';
  end if;
  select * into y from public.document_cycles where client_id = p_client and period = m for update;
  if y.id is null then raise exception 'That month is not open for documents' using errcode = 'P0002'; end if;
  if y.closed_at is not null then raise exception 'That month is closed' using errcode = '22023'; end if;
  if y.client_confirmed_at is not null then return y; end if;
  if y.nothing_to_submit_at is not null then
    raise exception 'This month was marked as having no transactions' using errcode = '22023';
  end if;
  select count(*) into sent from public.documents d
  where d.client_id = p_client and d.document_month = m and d.status not in ('uploading', 'split', 'withdrawn') and private.is_submission(d.doc_type);
  sent := sent + (select count(*) from public.payroll_submissions s where s.client_id = p_client and s.pay_month = m);
  if sent = 0 then
    raise exception 'Nothing has been sent for this month. If there were no transactions, use “No transactions this month”.' using errcode = '22023';
  end if;

  -- Only numbers that are actually missing can be marked cancelled.
  insert into public.cancelled_invoices (client_id, prefix, num, width, period)
  select p_client, g.prefix, g.num, g.width, m
  from private.missing_invoices(p_client, m) g
  join jsonb_array_elements(case when jsonb_typeof(p_cancelled) = 'array' then p_cancelled else '[]'::jsonb end) c
    on upper(coalesce(c ->> 'prefix', '')) = g.prefix and (c ->> 'num') ~ '^\d{1,15}$' and (c ->> 'num')::bigint = g.num
  on conflict do nothing;

  select string_agg(g.prefix || ' ' || lpad(g.num::text, g.width, '0'), ', ' order by g.prefix, g.num) into open_list
  from (select * from private.missing_invoices(p_client, m) limit 10) g;
  if open_list is not null then
    raise exception 'Answer the missing invoices first: %', open_list using errcode = '22023';
  end if;

  update public.document_cycles
    set client_confirmed_at = now(), client_confirmed_by = auth.uid(), confirmed_documents = sent
    where id = y.id returning * into y;
  return y;
end;
$$;

-- 20270122000012_remind_missing_payroll.sql: a client who deleted all they sent still gets the reminder.
create or replace function public.cycle_notices_due(p_today date)
returns table (cycle_id uuid, client_id uuid, kind text, period date, cutoff_date date)
language sql stable security definer set search_path = '' as $$
  select y.id, y.client_id, 'request', y.period, y.cutoff_date
  from public.document_cycles y join public.clients c on c.id = y.client_id and c.status = 'active'
  where y.requested_at is null and y.closed_at is null
    and p_today >= (y.period + interval '1 month')::date and p_today <= y.cutoff_date
  union all
  select y.id, y.client_id, 'reminder', y.period, y.cutoff_date
  from public.document_cycles y join public.clients c on c.id = y.client_id and c.status = 'active'
  where y.reminded_at is null and y.requested_at is not null and y.closed_at is null
    and (y.requested_at at time zone 'Asia/Manila')::date < p_today
    and p_today >= y.cutoff_date - 1 and p_today <= y.cutoff_date
    and y.nothing_to_submit_at is null
    and not exists (
      select 1 from public.documents d
      where d.client_id = y.client_id and d.document_month = y.period and d.status not in ('uploading', 'withdrawn') and private.is_submission(d.doc_type)
    )
  union all
  select y.id, y.client_id, 'payroll_reminder', y.period, y.cutoff_date
  from public.document_cycles y join public.clients c on c.id = y.client_id and c.status = 'active'
  where y.reminded_at is null and y.requested_at is not null and y.closed_at is null
    and (y.requested_at at time zone 'Asia/Manila')::date < p_today
    and p_today >= y.cutoff_date - 1 and p_today <= y.cutoff_date
    and y.nothing_to_submit_at is null
    and private.quarterly_applies(y.client_id, y.period)
    and exists (select 1 from public.employees e where e.client_id = y.client_id and e.active)
    -- Something else came in (otherwise the reminder above goes), but no payroll did.
    and exists (
      select 1 from public.documents d
      where d.client_id = y.client_id and d.document_month = y.period and d.status not in ('uploading', 'withdrawn') and private.is_submission(d.doc_type)
        and d.doc_type <> 'payroll'
    )
    and not exists (
      select 1 from public.documents d
      where d.client_id = y.client_id and d.document_month = y.period and d.status not in ('uploading', 'withdrawn') and d.doc_type = 'payroll'
    )
    and not exists (select 1 from public.payroll_submissions s where s.client_id = y.client_id and s.pay_month = y.period)
$$;

-- 20270101000301_late_surcharges.sql: withdrawing a late document raises no surcharge.
create or replace function private.documents_late_surcharge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.late and not new.prior_year and new.status not in ('uploading', 'withdrawn') and private.is_submission(new.doc_type) then
    perform private.raise_late_surcharge(new.client_id, new.document_month, (new.created_at at time zone 'Asia/Manila')::date);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.returned_for_contact(uuid) from public, anon, authenticated;
revoke execute on function private.withdraw_document(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.withdraw_returned_document(uuid) from public, anon;
revoke execute on function public.register_replacement(uuid, text, text, bigint) from public, anon;
revoke execute on function public.confirm_document(uuid) from public, anon;
grant execute on function public.withdraw_returned_document(uuid) to authenticated;
grant execute on function public.register_replacement(uuid, text, text, bigint) to authenticated;
grant execute on function public.confirm_document(uuid) to authenticated;
