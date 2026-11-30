-- Batch files post Sales and Purchase Invoices, in parts (Owner, 30 November 2026).
--
-- Batch upload stays for clients with hundreds of transactions a month (500 rows a file).
-- Its rows were posted as plain journal entries (public.book_document), with no invoice,
-- so they had no receipt or payment, no Source link and no fixed asset, and the
-- reconciliation (migration 20270120000003) counted them as not in the Books. Now:
--
--   * each row dated on or after the books start posts through private.document_to_books,
--     as an approved photo does: a Sales or Purchase Invoice, and for a cash row its
--     receipt or payment to the row's cash or bank account, else the client's Cash (the
--     template's "blank = Cash"). A file does not change a party's tax-code defaults.
--   * a reviewed file posts in parts (post_staged_batch's p_limit): each call posts the next
--     rows not yet posted, in its own transaction, so a large file stays inside the API's
--     time limit and a part that fails leaves the earlier parts posted. The file is
--     'posting' until its last row is in, then 'posted'.
--   * a file waiting for review, or part posted, keeps the months it covers from being
--     locked (books_inbox_waiting).
--   * documents a batch posted the old way are linked to invoices (the legacy path of
--     post_document_to_books).
--   * a POS day's row keeps its machine (MIN): it was checked and staged, then dropped at
--     posting. It now goes on the posted document's approved figures (pos_min).

alter table public.batch_uploads drop constraint batch_uploads_status_check;
alter table public.batch_uploads add constraint batch_uploads_status_check check (status in ('waiting_review', 'posting', 'posted', 'discarded'));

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
  v_cash uuid;
  v_default_cash uuid;
  v_doc uuid;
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
  -- "Blank = Cash": the client's first cash account (not a bank), as the template says.
  select id into v_default_cash from public.ledger_accounts
    where client_id = p_client and active and control = 'cash' order by code limit 1;

  -- Duplicates, checked once for the rows sent: the first row whose number is already
  -- approved, or repeats an earlier row of the same call.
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
    -- A POS day's sales keep their machine (checked against the client's machines).
    if nullif(btrim(x ->> 'pos_min'), '') is not null then
      if p_kind <> 'sales' or not exists (select 1 from public.client_pos_machines m where m.client_id = p_client and m.min = upper(btrim(x ->> 'pos_min'))) then
        raise exception 'Row %: % is not one of the client''s POS machines', v_row, upper(btrim(x ->> 'pos_min')) using errcode = '22023';
      end if;
      f := f || jsonb_build_object('pos_min', upper(btrim(x ->> 'pos_min')));
    end if;
    -- The lock of a month (and kind of document) is looked up once per call.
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
      v_cash := coalesce(
        (select id from public.ledger_accounts where client_id = p_client and active and control in ('cash', 'bank') and id::text = nullif(f ->> 'payment_account', '')),
        v_default_cash);
      begin
        perform private.document_to_books(v_doc, v_account, v_cash, null, null, false);
        v_booked := v_booked + 1;
      exception when others then
        raise exception 'Row %: %', v_row, sqlerrm using errcode = '22023';
      end;
    end if;

    v_total := v_total + coalesce((select total from public.register_lines where document_id = v_doc), 0);
    v_first := least(coalesce(v_first, v_date), v_date);
    v_last := greatest(coalesce(v_last, v_date), v_date);
  end loop;

  if p_batch is null then
    update public.batch_uploads set total = v_total, booked_count = v_booked, first_date = v_first, last_date = v_last where id = v_batch;
  else
    -- A staged file keeps the total and dates it was staged with; posting adds up the rows booked.
    update public.batch_uploads set booked_count = coalesce(booked_count, 0) + v_booked where id = v_batch;
  end if;
  return v_batch;
end;
$$;
revoke execute on function private.post_batch_rows(uuid, text, text, jsonb, uuid) from public, anon, authenticated;

drop function if exists public.post_staged_batch(uuid, jsonb, text);

/**
 * Post a reviewed file. p_choices: [{row, account_id, party_name?}] — the account title staff
 * chose for each row (rows left out keep the file's), and the directory's name where staff
 * took it. Needs the AI review, or the Owner with a reason. p_limit: post only the next that
 * many rows not yet posted (null: all of them); call again to post the rest. Returns the
 * rows still to post.
 */
create or replace function public.post_staged_batch(p_batch uuid, p_choices jsonb, p_override text default null, p_limit int default null) returns int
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
  v_left int;
  s jsonb;
begin
  select * into b from public.batch_uploads where id = p_batch for update;
  if b.id is null or not private.can_access_client(b.client_id) or not private.is_staff() then
    raise exception 'Batch file not found' using errcode = 'P0002';
  end if;
  if not private.can_keep_books(b.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can post its registers' using errcode = '42501';
  end if;
  if b.status not in ('waiting_review', 'posting') then raise exception 'This file is already %', replace(b.status, '_', ' ') using errcode = '22023'; end if;
  if p_choices is not null and jsonb_typeof(p_choices) <> 'array' then raise exception 'The choices must be a list' using errcode = '22023'; end if;
  if p_limit is not null and p_limit < 1 then raise exception 'Post at least one row' using errcode = '22023'; end if;

  d := private.batch_review_draft(p_batch);
  if d.id is null then
    if not private.is_owner() then
      raise exception 'The Batch Reviewer has not reviewed this file yet' using errcode = '42501';
    end if;
    if nullif(btrim(coalesce(p_override, b.override_reason)), '') is null then
      raise exception 'Give the reason for posting without the AI review' using errcode = '22023';
    end if;
  end if;

  -- The next rows not yet posted (a posted row has its document).
  for r in
    select br.* from public.batch_rows br
    where br.batch_id = p_batch
      and not exists (select 1 from public.documents x where x.batch_id = p_batch and x.batch_row = br.row_no)
    order by br.row_no
    limit p_limit
  loop
    select value into c from jsonb_array_elements(coalesce(p_choices, '[]'::jsonb)) where (value ->> 'row')::int = r.row_no limit 1;
    v_account := coalesce(nullif(c ->> 'account_id', '')::uuid, r.account_id);
    if v_account is null then raise exception 'Row %: choose the account title', r.row_no using errcode = '22023'; end if;
    f := r.fields;
    if nullif(btrim(c ->> 'party_name'), '') is not null then
      f := f || jsonb_build_object('party_name', btrim(c ->> 'party_name'));
    end if;
    v_rows := v_rows || jsonb_build_object('row', r.row_no, 'fields', f, 'account_id', v_account, 'pos_min', r.pos_min);
  end loop;

  if jsonb_array_length(v_rows) > 0 then
    perform private.post_batch_rows(b.client_id, b.kind, b.file_name, v_rows, p_batch);
  end if;

  select count(*)::int into v_left from public.batch_rows br
    where br.batch_id = p_batch and not exists (select 1 from public.documents x where x.batch_id = p_batch and x.batch_row = br.row_no);

  if v_left > 0 then
    update public.batch_uploads
      set status = 'posting', override_reason = coalesce(override_reason, case when d.id is null then btrim(p_override) end)
      where id = p_batch;
    return v_left;
  end if;

  update public.batch_uploads
    set status = 'posted', posted_by = auth.uid(), posted_at = now(),
        override_reason = case when d.id is null then coalesce(btrim(p_override), override_reason) end
    where id = p_batch;
  -- Score the reviewer's suggestions against the titles the posted rows took.
  if d.id is not null and d.status = 'open' then
    for r in select * from public.batch_rows where batch_id = p_batch loop
      select value into s from jsonb_array_elements(coalesce(d.payload -> 'rows', '[]'::jsonb)) where (value ->> 'row')::int = r.row_no and value ? 'account_id' limit 1;
      if s is not null then
        v_suggested := v_suggested + 1;
        if exists (select 1 from public.documents x where x.batch_id = p_batch and x.batch_row = r.row_no and x.ledger_account_id = (s ->> 'account_id')::uuid) then
          v_taken := v_taken + 1;
        end if;
      end if;
    end loop;
    update public.ai_drafts
      set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
          decision_note = format('Posted: %s of %s suggested account titles taken.', v_taken, v_suggested)
      where id = d.id;
  end if;
  return 0;
end;
$$;
revoke execute on function public.post_staged_batch(uuid, jsonb, text, int) from public, anon;
grant execute on function public.post_staged_batch(uuid, jsonb, text, int) to authenticated;

-- A file set aside only while nothing of it is posted.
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
  if b.status = 'posting' then raise exception 'Part of this file is already posted: post the rest' using errcode = '22023'; end if;
  if b.status <> 'waiting_review' then raise exception 'This file is already %', replace(b.status, '_', ' ') using errcode = '22023'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Give the reason' using errcode = '22023'; end if;
  update public.batch_uploads set status = 'discarded', discarded_by = auth.uid(), discarded_at = now(), discard_reason = btrim(p_reason) where id = p_batch;
  update public.ai_drafts set status = 'withdrawn' where subject_table = 'batch_uploads' and subject_id = p_batch and status = 'open';
end;
$$;

/** Documents and batch files of a month still waiting for approval: the month cannot be locked. */
create or replace function private.books_inbox_waiting(p_client uuid, p_month date) returns integer
language sql stable security definer set search_path = '' as $$
  select (
    select count(*)::integer from public.documents
    where client_id = p_client and document_month = p_month and status in ('received', 'under_review')
  ) + (
    select count(*)::integer from public.batch_uploads
    where client_id = p_client and status in ('waiting_review', 'posting')
      and first_date <= (p_month + interval '1 month - 1 day')::date and last_date >= p_month
  )
$$;
revoke execute on function private.books_inbox_waiting(uuid, date) from public, anon, authenticated;

-- Documents a batch posted the old way (a journal entry, no invoice) get their invoice,
-- linked to that entry.
do $$
declare
  d record;
begin
  for d in
    select doc.id, doc.ledger_account_id, j.id as entry
    from public.documents doc
    join public.journal_entries j on j.document_id = doc.id and j.source = 'document' and j.status = 'posted'
    join public.register_lines r on r.document_id = doc.id and r.kind in ('sale', 'purchase')
    where doc.source = 'batch' and doc.status = 'posted' and doc.ledger_account_id is not null
      and not exists (select 1 from public.book_invoices i where i.document_id = doc.id and i.voided_at is null)
  loop
    perform private.document_to_books(d.id, d.ledger_account_id, null, d.entry, null, false);
  end loop;
end;
$$;
