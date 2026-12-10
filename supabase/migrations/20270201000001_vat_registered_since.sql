-- When a client became VAT-registered, kept apart from when the firm tracks its returns
-- (Owner, 10 December 2026).
--
-- Until now one date did both jobs: the 2550Q obligation's start_date. It is when the
-- firm starts tracking the return AND, for documents, when the client is VAT-registered
-- (a VAT client's sales and purchases show the VAT lines; a non-VAT client's one gross
-- line). On 9 December 2026 every obligation was moved to start 1 January 2027 (the firm
-- starts tracking returns then), which made every VAT client look non-VAT on its 2026
-- invoices and receipts.
--
-- 1. clients.vat_registered_since: the date on the COR from which the client is
--    VAT-registered. Null = not set: the 2550Q obligations' dates decide, as before.
-- 2. private.vat_windows / private.vat_registered_on: the one rule. With the date set, the
--    client is VAT-registered from it until its 2550Q obligations ended (an open one = still
--    registered; none = still registered); without it, the 2550Q obligations' own ranges.
--    The app mirrors this in src/lib/documents/vat-windows.ts (vatWindowsFrom).
-- 3. The three database places that decided it from the obligations now use it: the
--    register line on approval (private.sync_register_line, its vat_registered), the tax
--    code suggestions (public.pending_document_tax_codes) and the batch upload's VAT
--    ranges (public.batch_upload_context). Their bodies are otherwise unchanged: each is
--    patched in place, and the migration stops if the text it replaces is not there.
-- 4. Backfill: the 2550Q obligation's start date before the 9 December move (from
--    audit_log), else its current start date.
--
-- AI employees: a column on clients, read as clients is. No new table, view or policy.

alter table public.clients add column if not exists vat_registered_since date;
comment on column public.clients.vat_registered_since is
  'Date on the COR from which the client is VAT-registered. Decides VAT lines on documents; null = the 2550Q obligations decide.';

-- ---------------------------------------------------------------------------
-- 2. The rule.
-- ---------------------------------------------------------------------------
create or replace function private.vat_windows(p_client uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with c as (select c.vat_registered_since as since from public.clients c where c.id = p_client),
  ob as (select o.start_date, o.end_date from public.obligations o where o.client_id = p_client and o.form = '2550Q')
  select case
    when (select since from c) is not null then jsonb_build_array(jsonb_build_object(
      'start', (select since from c),
      'end', case when not exists (select 1 from ob) or exists (select 1 from ob where end_date is null) then null
                  else (select max(end_date) from ob) end))
    else coalesce((select jsonb_agg(jsonb_build_object('start', start_date, 'end', end_date) order by start_date) from ob), '[]'::jsonb)
  end
$$;

create or replace function private.vat_registered_on(p_client uuid, p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_date is not null and exists (
    select 1 from jsonb_array_elements(private.vat_windows(p_client)) w
    where (w ->> 'start')::date <= p_date and (w ->> 'end' is null or (w ->> 'end')::date >= p_date))
$$;

revoke all on function private.vat_windows(uuid) from public;
revoke all on function private.vat_registered_on(uuid, date) from public;

-- ---------------------------------------------------------------------------
-- 3. The three places, patched in place.
-- ---------------------------------------------------------------------------
do $$
declare
  v_fn regprocedure;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_fn, v_old, v_new in values
    ('private.sync_register_line(uuid)'::regprocedure,
     E'  v_vat_reg := exists (\n    select 1 from public.obligations o where o.client_id = d.client_id and o.form = ''2550Q''\n      and o.start_date <= coalesce(v_date, d.document_month) and (o.end_date is null or o.end_date >= coalesce(v_date, d.document_month))\n  );',
     E'  v_vat_reg := private.vat_registered_on(d.client_id, coalesce(v_date, d.document_month));'),
    ('public.pending_document_tax_codes(uuid)'::regprocedure,
     E'      exists (select 1 from public.obligations o where o.client_id = d.client_id and o.form = ''2550Q''\n                and o.start_date <= v_date and (o.end_date is null or o.end_date >= v_date)),',
     E'      private.vat_registered_on(d.client_id, v_date),'),
    ('public.batch_upload_context(uuid, text, jsonb)'::regprocedure,
     E'    ''vat'', coalesce((select jsonb_agg(jsonb_build_object(''start'', o.start_date, ''end'', o.end_date))\n                     from public.obligations o where o.client_id = p_client and o.form = ''2550Q''), ''[]''::jsonb),',
     E'    ''vat'', private.vat_windows(p_client),')
  loop
    v_def := pg_get_functiondef(v_fn);
    if position(v_old in v_def) = 0 then
      raise exception 'vat_registered_since: % does not contain the expected VAT test; patch it by hand', v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- 4. Backfill.
-- ---------------------------------------------------------------------------
update public.clients c set vat_registered_since = v.since
from (
  select o.client_id, min(coalesce(
    (select (a.old_row ->> 'start_date')::date from public.audit_log a
      where a.table_name = 'obligations' and a.action = 'UPDATE' and a.row_pk = o.id::text
        and a.new_row ->> 'start_date' = '2027-01-01' and a.old_row ->> 'start_date' < '2027-01-01'
      order by a.at limit 1),
    o.start_date)) as since
  from public.obligations o
  where o.form = '2550Q'
  group by o.client_id
) v
where v.client_id = c.id and c.vat_registered_since is null;
