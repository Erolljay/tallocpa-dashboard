-- Second Memory, step 8 (docs/SECOND-MEMORY.md §2, §11, §12.2): the benchmark check, and
-- the Owner's check of the benchmark set against the scan (open item B2).
--
--   * public.benchmark_check_figures(client, year): the raw figures the benchmark check
--     stands on, for one taxable year (calendar, or the client's fiscal year by
--     clients.fiscal_year_end_month):
--       - from the books (trial_balance, totals only): gross sales (accounts on BIR line
--         'sales'), sales returns ('sales_returns'), cost of sales / services, income tax
--         expense (FS line 'income_tax_expense'), the books start and the months locked;
--       - from the returns: the worksheet figures of the annual income tax return
--         (1702-RT, 1701, 1701A) and of the quarterly VAT and percentage tax returns
--         (2550Q, 2551Q) of the year, only once the Owner approved them or they are filed,
--         latest amendment of each period;
--       - whether the client files 2550Q in the year.
--     The rates, the gap and which source wins are worked out by tested code
--     (src/lib/audit/benchmark-check.ts); nothing here estimates.
--     Who may call it: staff who can see the client (the same rule as reading its books and
--     worksheets), and an AI employee at Summary or Full books access to the client (totals
--     only, like ai_trial_balance: an AI employee at Summary cannot read ledger rows, so the
--     function reads them for it). Everyone else is refused. Read only.
--   * public.verify_benchmark_set(set): the Owner marks a set checked against the scan by
--     a second person (verified, verified_by, verified_at).
--   * public.correct_benchmark_line(...): the Owner corrects a line's printed figures while
--     its set is unverified, with the reason; who and when are kept on the line, and the
--     audit log keeps the row before and after.
--   Benchmark rows still change only through these functions (no table write policies).

alter table public.benchmark_lines
  add column corrected_by uuid references auth.users (id),
  add column corrected_at timestamptz,
  add column correction_reason text check (correction_reason is null or length(correction_reason) <= 2000),
  add constraint benchmark_lines_correction check ((corrected_at is null) = (corrected_by is null) and (corrected_at is null) = (correction_reason is null));

create trigger audit after insert or update or delete on public.benchmark_sets
  for each row execute function private.audit();
create trigger audit after insert or update or delete on public.benchmark_lines
  for each row execute function private.audit();

-- ── The Owner checks the set ─────────────────────────────────

create or replace function public.verify_benchmark_set(p_set uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.benchmark_sets;
begin
  if not private.is_owner() then
    raise exception 'Only the Owner marks a benchmark set as checked against the scan' using errcode = '42501';
  end if;
  select * into s from public.benchmark_sets where id = p_set for update;
  if s.id is null then
    raise exception 'Benchmark set not found' using errcode = 'P0002';
  end if;
  if s.verified then
    raise exception 'This benchmark set is already marked as checked' using errcode = '22023';
  end if;
  update public.benchmark_sets set verified = true, verified_by = auth.uid(), verified_at = now() where id = p_set;
end;
$$;

-- The Owner corrects a line's figures before the set is marked checked. Figures as printed
-- (no % sign), from 0 to 100; respondents a whole number. Returns false when nothing changed.
create or replace function public.correct_benchmark_line(
  p_line uuid, p_respondents int, p_model_pct numeric, p_gpr numeric, p_it_rate numeric, p_vat_rate numeric, p_confidence text, p_reason text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l public.benchmark_lines;
  verified boolean;
  reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_owner() then
    raise exception 'Only the Owner corrects a benchmark line' using errcode = '42501';
  end if;
  select * into l from public.benchmark_lines where id = p_line for update;
  if l.id is null then
    raise exception 'Benchmark line not found' using errcode = 'P0002';
  end if;
  select s.verified into verified from public.benchmark_sets s where s.id = l.set_id;
  if verified then
    raise exception 'This benchmark set is already marked as checked; its lines are no longer corrected' using errcode = '22023';
  end if;
  if reason = '' then
    raise exception 'Say what was corrected and why (e.g. "checked against the scan: 3.87, not 3.81")' using errcode = '22023';
  end if;
  if length(reason) > 2000 then
    raise exception 'The reason is too long (2,000 characters at most)' using errcode = '22023';
  end if;
  if p_confidence is null or p_confidence not in ('high', 'low') then
    raise exception 'Choose the confidence: high or low' using errcode = '22023';
  end if;
  if p_respondents is not null and p_respondents < 0 then
    raise exception 'Respondents cannot be negative' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(array[p_model_pct, p_gpr, p_it_rate, p_vat_rate]) v where v < 0 or v > 100) then
    raise exception 'Rates are percentages from 0 to 100, as printed' using errcode = '22023';
  end if;
  if (p_respondents, p_model_pct, p_gpr, p_it_rate, p_vat_rate, p_confidence)
     is not distinct from (l.respondents, l.model_pct, l.gpr, l.it_rate, l.vat_rate, l.confidence) then
    return false;
  end if;
  update public.benchmark_lines set
    respondents = p_respondents, model_pct = p_model_pct, gpr = p_gpr, it_rate = p_it_rate, vat_rate = p_vat_rate,
    confidence = p_confidence, corrected_by = auth.uid(), corrected_at = now(),
    correction_reason = case when l.correction_reason is null then reason else left(l.correction_reason || E'\n' || reason, 2000) end
  where id = p_line;
  return true;
end;
$$;

-- ── The figures of the benchmark check ───────────────────────

create or replace function public.benchmark_check_figures(p_client uuid, p_year int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
  fye int;
  y_start date;
  y_end date;
  b public.client_books;
  books jsonb;
  returns jsonb;
  vat_filer boolean;
begin
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception 'Choose a taxable year' using errcode = '22023';
  end if;
  select * into c from public.clients where id = p_client;
  if c.id is null then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if private.is_staff() then
    if not private.can_access_client(p_client) then
      raise exception 'Client not found' using errcode = 'P0002';
    end if;
  elsif private.ai_books_level(auth.uid(), p_client) not in ('summary', 'full') then
    raise exception 'No books access for this client' using errcode = '42501';
  end if;

  fye := c.fiscal_year_end_month;
  y_end := (make_date(p_year, fye, 1) + interval '1 month - 1 day')::date;
  y_start := (make_date(p_year, fye, 1) - interval '11 months')::date;

  select * into b from public.client_books where client_id = p_client;
  if b.client_id is not null then
    select jsonb_build_object(
      'books_start', b.books_start,
      'months_locked', (select count(*) from public.books_month_locks m where m.client_id = p_client and m.month between y_start and y_end),
      'sales_accounts', count(*) filter (where t.bir_line = 'sales' and (t.debit <> 0 or t.credit <> 0)),
      'gross_sales', coalesce(sum(t.credit - t.debit) filter (where t.bir_line = 'sales'), 0),
      'sales_returns', coalesce(sum(t.debit - t.credit) filter (where t.bir_line = 'sales_returns'), 0),
      'cost', coalesce(sum(t.debit - t.credit) filter (where t.bir_line in ('cost_of_sales', 'cost_of_services')), 0),
      'income_tax', coalesce(sum(t.debit - t.credit) filter (where t.fs_line = 'income_tax_expense'), 0)
    ) into books
    from public.trial_balance(p_client, y_start, y_end) t;
  end if;

  -- The latest amendment of each period, once approved by the Owner or filed, with a computed worksheet.
  select coalesce(jsonb_agg(jsonb_build_object(
           'form', r.form, 'period_start', r.period_start, 'period_end', r.period_end, 'status', r.status,
           'amendment_no', r.amendment_no, 'figures', r.figures
         ) order by r.form, r.period_end), '[]'::jsonb)
  into returns
  from (
    select distinct on (f.form, f.period_end) f.form, f.period_start, f.period_end, f.status, f.amendment_no, w.figures
    from public.filing_instances f
    join public.return_worksheets w on w.filing_instance_id = f.id and w.result is not null
    where f.client_id = p_client
      and f.form in ('1702-RT', '1701', '1701A', '2550Q', '2551Q')
      and f.status in ('owner_approved', 'filed')
      and f.period_end between y_start and y_end
      and (f.form in ('2550Q', '2551Q') or f.period_end = y_end)
    order by f.form, f.period_end, f.amendment_no desc
  ) r;

  select exists (
    select 1 from public.obligations o
    where o.client_id = p_client and o.form = '2550Q'
      and o.start_date <= y_end and (o.end_date is null or o.end_date >= y_start)
  ) into vat_filer;

  return jsonb_build_object(
    'year', p_year, 'year_start', y_start, 'year_end', y_end, 'fiscal_year_end_month', fye,
    'taxpayer_type', c.taxpayer_type, 'vat_filer', vat_filer, 'books', books, 'returns', returns
  );
end;
$$;

revoke execute on function public.verify_benchmark_set(uuid) from public, anon;
revoke execute on function public.correct_benchmark_line(uuid, int, numeric, numeric, numeric, numeric, text, text) from public, anon;
revoke execute on function public.benchmark_check_figures(uuid, int) from public, anon;
grant execute on function public.verify_benchmark_set(uuid) to authenticated;
grant execute on function public.correct_benchmark_line(uuid, int, numeric, numeric, numeric, numeric, text, text) to authenticated;
grant execute on function public.benchmark_check_figures(uuid, int) to authenticated;
