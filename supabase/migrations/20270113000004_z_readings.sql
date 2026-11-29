-- Z-readings: the control total of a POS client's sales (Owner, 29 November 2026).
--
-- A client with a POS (clients.uses_pos, client_pos_machines) sends each machine's
-- Z-reading: daily, or a monthly report. OCR reads it into a draft; staff who keep the
-- books confirm the figures and the machine. A Z-reading is a control document: it
-- never makes a register line or a journal entry (the register syncs only sales
-- invoices and purchase receipts). The sales batch is checked against it:
--
--   the POS row of a machine and day (one row per day per machine in the sales register):
--     row sales + its SC/PWD discount = Z net sales (net of returns and regular
--     discounts; the SC/PWD discount is printed separately, not deducted)
--   a manual invoice issued at a customer's request voids the POS invoice, so the
--     manual invoices of a day are compared with the Z-reading's voids.

alter table public.documents drop constraint documents_doc_type_check;
alter table public.documents add constraint documents_doc_type_check check (doc_type in (
  'sales_invoice', 'purchase_receipt', 'bir_2307_received', 'bir_2307_issued', 'payroll', 'cor',
  'filed_return', 'payment_proof', 'other', 'z_reading'
));

create table public.z_readings (
  document_id uuid primary key references public.documents (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  -- The machine, once staff confirm it (OCR's reading of the MIN is in min_read).
  machine_id uuid references public.client_pos_machines (id),
  min_read text,
  report_kind text not null default 'daily' check (report_kind in ('daily', 'monthly')),
  -- A daily reading: one day (start = end). A monthly report: its month.
  period_start date,
  period_end date,
  z_counter text,
  gross_sales numeric(18, 2),
  returns numeric(18, 2),
  discounts numeric(18, 2),
  sc_pwd_discount numeric(18, 2),
  voids numeric(18, 2),
  net_sales numeric(18, 2),
  vatable_sales numeric(18, 2),
  vat numeric(18, 2),
  vat_exempt numeric(18, 2),
  zero_rated numeric(18, 2),
  -- What OCR read, with its confidence per figure, as it came.
  reading jsonb,
  model text,
  status text not null default 'read' check (status in ('read', 'confirmed')),
  read_at timestamptz,
  confirmed_by uuid references auth.users (id),
  confirmed_at timestamptz,
  check (period_end is null or period_start <= period_end),
  check (status = 'read' or (machine_id is not null and period_start is not null and net_sales is not null and confirmed_at is not null))
);
create index z_readings_client_idx on public.z_readings (client_id, period_start);
create unique index z_readings_one_per_machine on public.z_readings (machine_id, report_kind, period_start) where status = 'confirmed';
create trigger audit after insert or update or delete on public.z_readings for each row execute function private.audit();
alter table public.z_readings enable row level security;
create policy z_readings_read on public.z_readings for select to authenticated
  using ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[]));
create policy ai_z_readings_read on public.z_readings for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));

-- Staff confirm a Z-reading: the machine, the day or month, and the figures.
-- p: {machine_id, report_kind, period_start (a daily reading's day, or any day of the month),
--     z_counter, gross_sales, returns, discounts, sc_pwd_discount, voids, net_sales,
--     vatable_sales, vat, vat_exempt, zero_rated}
create or replace function public.confirm_z_reading(p_document uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  m public.client_pos_machines;
  v_kind text := coalesce(p ->> 'report_kind', 'daily');
  v_start date;
  v_end date;
  v_other uuid;
  k text;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or d.doc_type <> 'z_reading' then raise exception 'Z-reading not found' using errcode = 'P0002'; end if;
  if not private.can_keep_books(d.client_id) then
    raise exception 'Only the Owner or staff assigned to this client can confirm its Z-readings' using errcode = '42501';
  end if;
  if d.status not in ('received', 'under_review', 'posted') then raise exception 'This Z-reading is %', d.status using errcode = '22023'; end if;
  select * into m from public.client_pos_machines where id = nullif(p ->> 'machine_id', '')::uuid and client_id = d.client_id;
  if m.id is null then raise exception 'Choose the machine (its MIN) from the client''s POS machines' using errcode = '22023'; end if;
  if v_kind not in ('daily', 'monthly') then raise exception 'A daily Z-reading or a monthly report' using errcode = '22023'; end if;
  begin
    v_start := (p ->> 'period_start')::date;
  exception when others then
    raise exception 'The date must be YYYY-MM-DD' using errcode = '22023';
  end;
  if v_start is null then raise exception 'Enter the date of the Z-reading' using errcode = '22023'; end if;
  if v_kind = 'monthly' then
    v_start := date_trunc('month', v_start)::date;
    v_end := (v_start + interval '1 month' - interval '1 day')::date;
  else
    v_end := v_start;
  end if;
  if v_end > (now() at time zone 'Asia/Manila')::date + 1 then raise exception 'The Z-reading is dated in the future' using errcode = '22023'; end if;
  if nullif(p ->> 'net_sales', '') is null then raise exception 'Enter the net sales' using errcode = '22023'; end if;
  foreach k in array array['gross_sales', 'returns', 'discounts', 'sc_pwd_discount', 'voids', 'net_sales', 'vatable_sales', 'vat', 'vat_exempt', 'zero_rated'] loop
    if nullif(p ->> k, '') is not null and (p ->> k)::numeric < 0 then raise exception '% cannot be negative', replace(k, '_', ' ') using errcode = '22023'; end if;
  end loop;
  select z.document_id into v_other from public.z_readings z
    where z.machine_id = m.id and z.report_kind = v_kind and z.period_start = v_start and z.status = 'confirmed' and z.document_id <> p_document;
  if v_other is not null then
    raise exception 'MIN % already has a confirmed % Z-reading for %', m.min, v_kind, case v_kind when 'monthly' then to_char(v_start, 'FMMonth YYYY') else v_start::text end
      using errcode = '23505';
  end if;

  insert into public.z_readings (document_id, client_id, machine_id, report_kind, period_start, period_end, z_counter, gross_sales, returns, discounts,
                                 sc_pwd_discount, voids, net_sales, vatable_sales, vat, vat_exempt, zero_rated, status, confirmed_by, confirmed_at)
  values (p_document, d.client_id, m.id, v_kind, v_start, v_end, nullif(btrim(p ->> 'z_counter'), ''),
          nullif(p ->> 'gross_sales', '')::numeric, nullif(p ->> 'returns', '')::numeric, nullif(p ->> 'discounts', '')::numeric,
          nullif(p ->> 'sc_pwd_discount', '')::numeric, nullif(p ->> 'voids', '')::numeric, (p ->> 'net_sales')::numeric,
          nullif(p ->> 'vatable_sales', '')::numeric, nullif(p ->> 'vat', '')::numeric, nullif(p ->> 'vat_exempt', '')::numeric,
          nullif(p ->> 'zero_rated', '')::numeric, 'confirmed', auth.uid(), now())
  on conflict (document_id) do update set
    machine_id = excluded.machine_id, report_kind = excluded.report_kind, period_start = excluded.period_start, period_end = excluded.period_end,
    z_counter = excluded.z_counter, gross_sales = excluded.gross_sales, returns = excluded.returns, discounts = excluded.discounts,
    sc_pwd_discount = excluded.sc_pwd_discount, voids = excluded.voids, net_sales = excluded.net_sales, vatable_sales = excluded.vatable_sales,
    vat = excluded.vat, vat_exempt = excluded.vat_exempt, zero_rated = excluded.zero_rated,
    status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now();
  -- A control document: done, never booked.
  update public.documents set status = 'posted', document_month = date_trunc('month', v_start)::date where id = p_document;
end;
$$;
revoke execute on function public.confirm_z_reading(uuid, jsonb) from public, anon;
grant execute on function public.confirm_z_reading(uuid, jsonb) to authenticated;
