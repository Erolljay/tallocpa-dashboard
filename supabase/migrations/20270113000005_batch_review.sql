-- Batch files are reviewed before they reach the books (Owner, 29 November 2026).
--
--   1. The client uploads its sales or purchases register in the portal (or staff upload
--      it). The rows are checked as before, then STAGED: the file waits for review and
--      nothing is posted.
--   2. The Batch Reviewer (an AI employee) reads the file with the app's findings: totals
--      by month against prior months, each party's TIN and name against the firm's
--      customer and supplier directory, and the account title the client used before for
--      each party. It saves one draft for the file: an account title and a note per row
--      where it has one, and a memo.
--   3. Staff who keep the client's books review the rows with the AI's suggestions, choose
--      each account title (and the directory's name where the file's differs), and post.
--
-- Controls in the database, not only the screen:
--   * stage_batch never posts. Clients stage only for businesses they may act for.
--   * post_staged_batch needs the AI review saved, or the Owner with a written reason.
--   * The one-step public.post_batch is the Owner's alone (the same override).
--   * AI employees read staged files of their clients (read-only) and write only drafts.
--   * public.batch_review_data gives staff and the AI the same facts for the findings;
--     public.batch_upload_context gives a client's contact what its own file is checked against.

alter table public.batch_uploads
  add column status text not null default 'posted' check (status in ('waiting_review', 'posted', 'discarded')),
  add column source text not null default 'staff' check (source in ('staff', 'portal')),
  add column posted_by uuid references auth.users (id),
  add column posted_at timestamptz,
  add column override_reason text check (length(override_reason) <= 1000),
  add column discarded_by uuid references auth.users (id),
  add column discarded_at timestamptz,
  add column discard_reason text check (length(discard_reason) <= 1000);
update public.batch_uploads set posted_by = uploaded_by, posted_at = created_at;
alter table public.batch_uploads add constraint batch_uploads_posted check ((status = 'posted') = (posted_at is not null));
create index batch_uploads_waiting_idx on public.batch_uploads (client_id, created_at) where status = 'waiting_review';

-- The rows of a staged file, as checked; posting reads them back.
create table public.batch_rows (
  batch_id uuid not null references public.batch_uploads (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete restrict,
  row_no int not null check (row_no > 0),
  fields jsonb not null check (jsonb_typeof(fields) = 'object'),
  -- The account title in the file, when the uploader gave one.
  account_id uuid,
  -- Sales of a POS client: the machine (MIN) whose day this row is; null for a manual invoice.
  pos_min text,
  primary key (batch_id, row_no),
  foreign key (client_id, account_id) references public.ledger_accounts (client_id, id)
);
create index batch_rows_client_idx on public.batch_rows (client_id);
alter table public.batch_rows enable row level security;

-- Staff who see the client and the client's contacts see its files; AI employees see
-- their clients' files (read-only, like documents).
drop policy batch_uploads_read on public.batch_uploads;
create policy batch_uploads_read on public.batch_uploads for select to authenticated
  using ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]));
create policy ai_batch_uploads_read on public.batch_uploads for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy batch_rows_read on public.batch_rows for select to authenticated
  using ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]));
create policy ai_batch_rows_read on public.batch_rows for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));

-- The posting of checked rows, shared by the one-step upload and the reviewed file.
create or replace function private.post_batch_rows(p_client uuid, p_kind text, p_file_name text, p_rows jsonb, p_batch uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b public.client_books;
  v_batch uuid;
  v_doc_type text;
  x jsonb;
  f jsonb;
  v_row int;
  v_date date;
  v_month date;
  v_account uuid;
  v_doc uuid;
  v_entry uuid;
  v_form text;
  v_total numeric := 0;
  v_booked int := 0;
  v_first date;
  v_last date;
  v_dup record;
  v_lock_key text;
  v_locks jsonb := '{}'::jsonb;
begin
  if not private.can_access_client(p_client) or not private.is_staff() then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not private.can_keep_books(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can upload its registers' using errcode = '42501';
  end if;
  if p_kind not in ('sales', 'purchases') then raise exception 'Unknown register' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'The file has no rows' using errcode = '22023';
  end if;
  select * into b from public.client_books where client_id = p_client;
  if b.client_id is null then raise exception 'Set up the client''s chart of accounts first' using errcode = '22023'; end if;
  v_doc_type := case p_kind when 'sales' then 'sales_invoice' else 'purchase_receipt' end;

  -- Duplicates, checked once for the whole file (was: a scan of the client's documents
  -- for every row): the first row whose number is already in the register, or repeats
  -- an earlier row of the same file. Same rule and message as before.
  with rows as (
    select t.ord, (t.x ->> 'row')::int as row_no, btrim(t.x -> 'fields' ->> 'number') as num, coalesce(t.x -> 'fields' ->> 'party_tin', '') as tin
    from jsonb_array_elements(p_rows) with ordinality t(x, ord)
  ), existing as (
    select btrim(e.approved_fields ->> 'number') as num, coalesce(e.approved_fields ->> 'party_tin', '') as tin
    from public.documents d join public.extractions e on e.document_id = d.id
    where d.client_id = p_client and d.doc_type = v_doc_type and d.status = 'posted'
      and nullif(btrim(e.approved_fields ->> 'number'), '') is not null
  )
  select r.row_no, r.num into v_dup
  from rows r
  where nullif(r.num, '') is not null
    and (exists (select 1 from existing x where x.num = r.num and (v_doc_type = 'sales_invoice' or x.tin = r.tin))
      or exists (select 1 from rows p where p.ord < r.ord and p.num = r.num and (v_doc_type = 'sales_invoice' or p.tin = r.tin)))
  order by r.ord
  limit 1;
  if v_dup.row_no is not null then
    raise exception 'Row %: % % is already in the register', v_dup.row_no, case p_kind when 'sales' then 'invoice' else 'receipt' end, v_dup.num using errcode = '23505';
  end if;

  if p_batch is null then
    insert into public.batch_uploads (client_id, kind, file_name, row_count, uploaded_by, status, posted_by, posted_at)
    values (p_client, p_kind, coalesce(nullif(btrim(p_file_name), ''), 'batch.xlsx'), jsonb_array_length(p_rows), auth.uid(), 'posted', auth.uid(), now())
    returning id into v_batch;
  else
    v_batch := p_batch;
  end if;

  for x in select value from jsonb_array_elements(p_rows) loop
    v_row := (x ->> 'row')::int;
    f := x -> 'fields';
    begin
      v_date := (f ->> 'date')::date;
    exception when others then
      raise exception 'Row %: the date must be YYYY-MM-DD', v_row using errcode = '22023';
    end;
    if v_date is null then raise exception 'Row %: no date', v_row using errcode = '22023'; end if;
    v_month := date_trunc('month', v_date)::date;
    v_account := nullif(x ->> 'account_id', '')::uuid;
    if not exists (select 1 from public.ledger_accounts where id = v_account and client_id = p_client and active) then
      raise exception 'Row %: the account title is not in the client''s chart', v_row using errcode = '22023';
    end if;
    -- The lock of a month (and kind of document) is looked up once per file.
    v_lock_key := v_month::text || '|' || coalesce(private.lock_kind(v_doc_type, f), '');
    if v_locks ? v_lock_key then
      v_form := v_locks ->> v_lock_key;
    else
      select fi.form into v_form from public.filing_instances fi where fi.id = private.locking_filing(p_client, v_month, private.lock_kind(v_doc_type, f));
      v_locks := v_locks || jsonb_build_object(v_lock_key, v_form);
    end if;
    if v_form is not null then
      raise exception 'Row %: % is locked; its % has been filed', v_row, to_char(v_month, 'FMMonth YYYY'), v_form using errcode = '42501';
    end if;

    insert into public.documents (client_id, uploaded_by, source, doc_type, period, document_month, file_name, mime_type, size_bytes,
                                  storage_path, status, ledger_account_id, batch_id, batch_row)
    values (p_client, auth.uid(), 'batch', v_doc_type, v_month, v_month,
            coalesce(nullif(btrim(p_file_name), ''), 'batch.xlsx') || ' · row ' || v_row, 'application/x-batch-row', 0,
            null, 'posted', v_account, v_batch, v_row)
    returning id into v_doc;
    -- The register line follows (register_sync); the party joins the directory (record_party).
    insert into public.extractions (document_id, status, fields, approved_fields, approved_by, approved_at)
    values (v_doc, 'done', '{}'::jsonb, f, auth.uid(), now());

    if v_date >= b.books_start then
      begin
        v_entry := public.book_document(v_doc, v_account);
        if v_entry is not null then
          perform public.confirm_journal_entry(v_entry);
          v_booked := v_booked + 1;
        end if;
      exception when others then
        raise exception 'Row %: %', v_row, sqlerrm using errcode = '22023';
      end;
    end if;

    v_total := v_total + coalesce((select total from public.register_lines where document_id = v_doc), 0);
    v_first := least(coalesce(v_first, v_date), v_date);
    v_last := greatest(coalesce(v_last, v_date), v_date);
  end loop;

  update public.batch_uploads set total = v_total, booked_count = v_booked, first_date = v_first, last_date = v_last where id = v_batch;
  return v_batch;
end;
$$;
revoke execute on function private.post_batch_rows(uuid, text, text, jsonb, uuid) from public, anon, authenticated;

-- One-step upload and post: the Owner's override only. Everyone else stages the file.
create or replace function public.post_batch(p_client uuid, p_kind text, p_file_name text, p_rows jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then
    raise exception 'A batch file is reviewed before it is posted: upload it for review, then post it from its review page' using errcode = '42501';
  end if;
  return private.post_batch_rows(p_client, p_kind, p_file_name, p_rows, null);
end;
$$;

-- Stage a checked file for review. Staff who keep the books, or the client's contacts
-- who may act for the business. The account title is optional: the reviewer and staff
-- choose it.
create or replace function public.stage_batch(p_client uuid, p_kind text, p_file_name text, p_rows jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  staff boolean := private.is_staff();
  v_batch uuid;
  x jsonb;
  v_row int;
  v_date date;
  v_account uuid;
  v_min text;
  v_total numeric := 0;
  v_first date;
  v_last date;
begin
  if not private.can_upload(p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if staff and not private.can_keep_books(p_client) then
    raise exception 'Only the Owner or staff assigned to this client can upload its registers' using errcode = '42501';
  end if;
  perform private.client_guard(p_client, 'act');
  if p_kind not in ('sales', 'purchases') then raise exception 'Unknown register' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'The file has no rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'At most 500 rows a file' using errcode = '22023'; end if;
  if not exists (select 1 from public.client_books where client_id = p_client) then
    raise exception 'The client''s books are not set up yet' using errcode = '22023';
  end if;

  insert into public.batch_uploads (client_id, kind, file_name, row_count, uploaded_by, status, source)
  values (p_client, p_kind, coalesce(nullif(btrim(p_file_name), ''), 'batch.xlsx'), jsonb_array_length(p_rows), auth.uid(),
          'waiting_review', case when staff then 'staff' else 'portal' end)
  returning id into v_batch;

  for x in select value from jsonb_array_elements(p_rows) loop
    v_row := (x ->> 'row')::int;
    if v_row is null or jsonb_typeof(x -> 'fields') is distinct from 'object' then
      raise exception 'Each row needs its row number and fields' using errcode = '22023';
    end if;
    begin
      v_date := (x -> 'fields' ->> 'date')::date;
    exception when others then
      raise exception 'Row %: the date must be YYYY-MM-DD', v_row using errcode = '22023';
    end;
    v_account := nullif(x ->> 'account_id', '')::uuid;
    if v_account is not null and not exists (select 1 from public.ledger_accounts where id = v_account and client_id = p_client and active) then
      raise exception 'Row %: the account title is not in the client''s chart', v_row using errcode = '22023';
    end if;
    v_min := upper(nullif(btrim(x ->> 'pos_min'), ''));
    if v_min is not null and (p_kind <> 'sales' or not exists (select 1 from public.client_pos_machines m where m.client_id = p_client and m.min = v_min and m.active)) then
      raise exception 'Row %: % is not one of the client''s POS machines', v_row, v_min using errcode = '22023';
    end if;
    insert into public.batch_rows (batch_id, client_id, row_no, fields, account_id, pos_min) values (v_batch, p_client, v_row, x -> 'fields', v_account, v_min);
    v_total := v_total + coalesce(nullif(x -> 'fields' ->> 'total', '')::numeric, 0);
    v_first := least(coalesce(v_first, v_date), v_date);
    v_last := greatest(coalesce(v_last, v_date), v_date);
  end loop;
  update public.batch_uploads set total = v_total, first_date = v_first, last_date = v_last where id = v_batch;
  return v_batch;
end;
$$;

-- The Batch Reviewer's open or accepted draft for a file, if any.
create or replace function private.batch_review_draft(p_batch uuid) returns public.ai_drafts
language sql stable security definer set search_path = '' as $$
  select d.* from public.ai_drafts d
  where d.subject_table = 'batch_uploads' and d.subject_id = p_batch and d.kind = 'batch_review' and d.status in ('open', 'accepted')
  order by d.created_at desc limit 1
$$;

-- Post a reviewed file. p_choices: [{row, account_id, party_name?}] — the account title
-- staff chose for each row (rows left out keep the file's), and the directory's name
-- where staff took it. Needs the AI review, or the Owner with a reason.
create or replace function public.post_staged_batch(p_batch uuid, p_choices jsonb, p_override text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b public.batch_uploads;
  d public.ai_drafts;
  r public.batch_rows;
  c jsonb;
  f jsonb;
  v_account uuid;
  v_rows jsonb := '[]'::jsonb;
  v_suggested int := 0;
  v_taken int := 0;
  s jsonb;
begin
  select * into b from public.batch_uploads where id = p_batch for update;
  if b.id is null or not private.can_access_client(b.client_id) or not private.is_staff() then
    raise exception 'Batch file not found' using errcode = 'P0002';
  end if;
  if not private.can_keep_books(b.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can post its registers' using errcode = '42501';
  end if;
  if b.status <> 'waiting_review' then raise exception 'This file is already %', replace(b.status, '_', ' ') using errcode = '22023'; end if;
  if p_choices is not null and jsonb_typeof(p_choices) <> 'array' then raise exception 'The choices must be a list' using errcode = '22023'; end if;

  d := private.batch_review_draft(p_batch);
  if d.id is null then
    if not private.is_owner() then
      raise exception 'The Batch Reviewer has not reviewed this file yet' using errcode = '42501';
    end if;
    if nullif(btrim(p_override), '') is null then
      raise exception 'Give the reason for posting without the AI review' using errcode = '22023';
    end if;
  end if;

  for r in select * from public.batch_rows where batch_id = p_batch order by row_no loop
    select value into c from jsonb_array_elements(coalesce(p_choices, '[]'::jsonb)) where (value ->> 'row')::int = r.row_no limit 1;
    v_account := coalesce(nullif(c ->> 'account_id', '')::uuid, r.account_id);
    if v_account is null then raise exception 'Row %: choose the account title', r.row_no using errcode = '22023'; end if;
    f := r.fields;
    if nullif(btrim(c ->> 'party_name'), '') is not null then
      f := f || jsonb_build_object('party_name', btrim(c ->> 'party_name'));
    end if;
    v_rows := v_rows || jsonb_build_object('row', r.row_no, 'fields', f, 'account_id', v_account);
    -- The reviewer's suggestion for this row, to score it.
    if d.id is not null then
      select value into s from jsonb_array_elements(coalesce(d.payload -> 'rows', '[]'::jsonb)) where (value ->> 'row')::int = r.row_no and value ? 'account_id' limit 1;
      if s is not null then
        v_suggested := v_suggested + 1;
        if (s ->> 'account_id')::uuid = v_account then v_taken := v_taken + 1; end if;
      end if;
    end if;
  end loop;

  perform private.post_batch_rows(b.client_id, b.kind, b.file_name, v_rows, p_batch);
  update public.batch_uploads
    set status = 'posted', posted_by = auth.uid(), posted_at = now(), override_reason = case when d.id is null then btrim(p_override) end
    where id = p_batch;
  if d.id is not null and d.status = 'open' then
    update public.ai_drafts
      set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
          decision_note = format('Posted: %s of %s suggested account titles taken.', v_taken, v_suggested)
      where id = d.id;
  end if;
  return p_batch;
end;
$$;

-- Set a waiting file aside: staff who keep the books, or the contact who uploaded it.
create or replace function public.discard_batch(p_batch uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.batch_uploads;
begin
  select * into b from public.batch_uploads where id = p_batch for update;
  if b.id is null or not private.can_access_client(b.client_id) then raise exception 'Batch file not found' using errcode = 'P0002'; end if;
  if not (private.can_keep_books(b.client_id) or (b.uploaded_by = auth.uid() and private.is_client_user(b.client_id))) then
    raise exception 'Only staff who keep the books, or the person who uploaded it, can set this file aside' using errcode = '42501';
  end if;
  if b.status <> 'waiting_review' then raise exception 'This file is already %', replace(b.status, '_', ' ') using errcode = '22023'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Give the reason' using errcode = '22023'; end if;
  update public.batch_uploads set status = 'discarded', discarded_by = auth.uid(), discarded_at = now(), discard_reason = btrim(p_reason) where id = p_batch;
  update public.ai_drafts set status = 'withdrawn' where subject_table = 'batch_uploads' and subject_id = p_batch and status = 'open';
end;
$$;

-- The facts behind the review findings, the same for staff and the Batch Reviewer:
--   rows       the staged rows
--   directory  for each TIN in the file, what the firm's customer and supplier directory holds
--   client_parties  this client's customers or suppliers (name, TIN), for names under another TIN
--   history    per party (TIN, else name), the account titles the client used before (books readers only)
--   presets    the account preset per party (books readers only)
--   chart      the client's account titles (books readers only)
--   prior_months  the register's totals of the six months before the file (same kind)
create or replace function public.batch_review_data(p_batch uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.batch_uploads;
  staff boolean := private.is_staff();
  ai boolean;
  books boolean;
  v_doc_type text;
  v_role text;
  tins text[];
begin
  select * into b from public.batch_uploads where id = p_batch;
  if b.id is null then raise exception 'Batch file not found' using errcode = 'P0002'; end if;
  ai := b.client_id = any (private.ai_client_ids());
  if not ((staff and private.can_access_client(b.client_id)) or ai) then raise exception 'Batch file not found' using errcode = 'P0002'; end if;
  books := (staff and private.can_access_client(b.client_id)) or b.client_id = any (private.ai_full_books_client_ids());
  v_doc_type := case b.kind when 'sales' then 'sales_invoice' else 'purchase_receipt' end;
  v_role := case b.kind when 'sales' then 'customer' else 'supplier' end;
  select array_agg(distinct left(regexp_replace(r.fields ->> 'party_tin', '\D', '', 'g'), 9)) into tins
  from public.batch_rows r where r.batch_id = p_batch and length(regexp_replace(coalesce(r.fields ->> 'party_tin', ''), '\D', '', 'g')) >= 9;

  return jsonb_build_object(
    'batch', jsonb_build_object('id', b.id, 'client_id', b.client_id, 'kind', b.kind, 'file_name', b.file_name, 'status', b.status, 'source', b.source,
                                'row_count', b.row_count, 'total', b.total, 'first_date', b.first_date, 'last_date', b.last_date, 'created_at', b.created_at),
    'books', books,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('row', r.row_no, 'fields', r.fields, 'account_id', r.account_id, 'pos_min', r.pos_min) order by r.row_no)
                      from public.batch_rows r where r.batch_id = p_batch), '[]'::jsonb),
    'directory', coalesce((select jsonb_agg(jsonb_build_object('tin', p.tin, 'branch', p.branch_code, 'name', p.display_name, 'kind', p.kind,
                                                               'verified', p.verified_at is not null,
                                                               'this_client', exists (select 1 from public.client_parties cp where cp.party_id = p.id and cp.client_id = b.client_id)))
                           from public.parties p where replace(p.tin, '-', '') = any (tins)), '[]'::jsonb),
    'client_parties', coalesce((select jsonb_agg(jsonb_build_object('tin', p.tin, 'branch', p.branch_code, 'name', p.display_name))
                                from public.client_parties cp join public.parties p on p.id = cp.party_id
                                where cp.client_id = b.client_id and cp.role in (v_role, 'both')), '[]'::jsonb),
    'history', case when books then coalesce((
        select jsonb_agg(h) from (
          select coalesce(left(regexp_replace(x.approved_fields ->> 'party_tin', '\D', '', 'g'), 9), '') as tin,
                 case when coalesce(x.approved_fields ->> 'party_tin', '') = '' then lower(btrim(x.approved_fields ->> 'party_name')) end as name,
                 d.ledger_account_id as account_id, count(*)::int as times, max(d.document_month)::text as last_month
          from public.documents d join public.extractions x on x.document_id = d.id
          where d.client_id = b.client_id and d.doc_type = v_doc_type and d.status = 'posted' and d.ledger_account_id is not null
            and coalesce(d.batch_id, '00000000-0000-0000-0000-000000000000'::uuid) <> p_batch
          group by 1, 2, 3
        ) h), '[]'::jsonb) else null end,
    'presets', case when books then coalesce((
        select jsonb_agg(jsonb_build_object('tin', p.tin, 'account_id', pa.account_id))
        from public.client_party_accounts pa join public.parties p on p.id = pa.party_id
        where pa.client_id = b.client_id and pa.kind = case b.kind when 'sales' then 'sale' else 'purchase' end), '[]'::jsonb) else null end,
    'chart', case when books then coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'type', a.type, 'control', a.control) order by a.code)
        from public.ledger_accounts a where a.client_id = b.client_id and a.active), '[]'::jsonb) else null end,
    -- POS clients: the machines and the confirmed Z-readings over the file's dates.
    'pos', jsonb_build_object(
      'uses_pos', (select c.uses_pos from public.clients c where c.id = b.client_id),
      'manual_invoices', (select c.manual_invoices from public.clients c where c.id = b.client_id),
      'machines', coalesce((select jsonb_agg(jsonb_build_object('min', m.min, 'z_frequency', m.z_frequency, 'branch', m.branch, 'active', m.active) order by m.min)
                            from public.client_pos_machines m where m.client_id = b.client_id), '[]'::jsonb),
      'z', coalesce((select jsonb_agg(jsonb_build_object('min', m.min, 'kind', z.report_kind, 'start', z.period_start, 'end', z.period_end,
                                                         'net_sales', z.net_sales, 'sc_pwd_discount', z.sc_pwd_discount, 'voids', z.voids) order by z.period_start, m.min)
                     from public.z_readings z join public.client_pos_machines m on m.id = z.machine_id
                     where z.client_id = b.client_id and z.status = 'confirmed'
                       and z.period_end >= coalesce(b.first_date, current_date) and z.period_start <= coalesce(b.last_date, current_date)), '[]'::jsonb)
    ),
    'prior_months', coalesce((
        select jsonb_agg(jsonb_build_object('month', m.month, 'count', m.n, 'total', m.total) order by m.month)
        from (select l.month::text as month, count(*)::int as n, sum(l.total) as total
              from public.register_lines l
              where l.client_id = b.client_id and l.kind = case b.kind when 'sales' then 'sale' else 'purchase' end
                and l.month < date_trunc('month', coalesce(b.first_date, current_date))::date
                and l.month >= (date_trunc('month', coalesce(b.first_date, current_date)) - interval '6 months')::date
              group by l.month) m), '[]'::jsonb)
  );
end;
$$;

-- What a client's contact needs to fill in and check a batch file for its own business
-- (contacts cannot read the ledger): the chart for the template, the books start,
-- months locked by a filed return, VAT registration periods, and which of the file's
-- invoice numbers (sales) or supplier TIN + number pairs (purchases) are already in
-- the register.
create or replace function public.batch_upload_context(p_client uuid, p_kind text, p_numbers jsonb default '[]'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_doc_type text := case p_kind when 'sales' then 'sales_invoice' when 'purchases' then 'purchase_receipt' end;
begin
  if not private.can_access_client(p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if v_doc_type is null then raise exception 'Unknown register' using errcode = '22023'; end if;
  return jsonb_build_object(
    'books_start', (select b.books_start from public.client_books b where b.client_id = p_client),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'type', a.type, 'control', a.control) order by a.code)
                          from public.ledger_accounts a where a.client_id = p_client and a.active), '[]'::jsonb),
    'machines', coalesce((select jsonb_agg(m.min order by m.min) from public.client_pos_machines m where m.client_id = p_client and m.active), '[]'::jsonb),
    'locked', coalesce((select jsonb_agg(jsonb_build_object('start', f.period_start, 'end', f.period_end))
                        from public.filing_instances f where f.client_id = p_client and f.status in ('filed', 'paid', 'proof_uploaded')), '[]'::jsonb),
    'vat', coalesce((select jsonb_agg(jsonb_build_object('start', o.start_date, 'end', o.end_date))
                     from public.obligations o where o.client_id = p_client and o.form = '2550Q'), '[]'::jsonb),
    'existing', coalesce((
      select jsonb_agg(distinct jsonb_build_object('number', btrim(e.approved_fields ->> 'number'), 'party_tin', coalesce(e.approved_fields ->> 'party_tin', '')))
      from public.documents d join public.extractions e on e.document_id = d.id
      join jsonb_array_elements(coalesce(p_numbers, '[]'::jsonb)) n on upper(btrim(n ->> 'number')) = upper(btrim(e.approved_fields ->> 'number'))
      where d.client_id = p_client and d.doc_type = v_doc_type and d.status = 'posted'), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.stage_batch(uuid, text, text, jsonb) from public, anon;
revoke execute on function public.post_staged_batch(uuid, jsonb, text) from public, anon;
revoke execute on function public.discard_batch(uuid, text) from public, anon;
revoke execute on function public.batch_review_data(uuid) from public, anon;
revoke execute on function public.batch_upload_context(uuid, text, jsonb) from public, anon;
revoke execute on function private.batch_review_draft(uuid) from public, anon, authenticated;
grant execute on function public.stage_batch(uuid, text, text, jsonb) to authenticated;
grant execute on function public.post_staged_batch(uuid, jsonb, text) to authenticated;
grant execute on function public.discard_batch(uuid, text) to authenticated;
grant execute on function public.batch_review_data(uuid) to authenticated;
grant execute on function public.batch_upload_context(uuid, text, jsonb) to authenticated;
