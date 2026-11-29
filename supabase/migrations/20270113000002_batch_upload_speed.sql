-- Batch upload, faster per row (B1, public.post_batch).
--
-- A 2,000-row register took 19.7 seconds to post on a test database and 500 rows up
-- to 7.6 seconds once the client had a few thousand documents; the API stops a
-- statement at 8 seconds, and a stopped file posts nothing. Two checks ran for every
-- row and now run once:
--   * duplicates: one pass over the client's register for the whole file (was a scan
--     of every posted document for each row, slower as the client's history grew);
--   * the period lock: once per month and kind of document in the file.
-- Same rules, same messages, same all-or-nothing posting. The template now takes at
-- most 500 rows a file (lib/batch/xlsx.ts).

create or replace function public.post_batch(p_client uuid, p_kind text, p_file_name text, p_rows jsonb) returns uuid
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

  insert into public.batch_uploads (client_id, kind, file_name, row_count, uploaded_by)
  values (p_client, p_kind, coalesce(nullif(btrim(p_file_name), ''), 'batch.xlsx'), jsonb_array_length(p_rows), auth.uid())
  returning id into v_batch;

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

