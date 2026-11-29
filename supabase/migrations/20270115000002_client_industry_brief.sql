-- Second Memory, step 3 (docs/SECOND-MEMORY.md §8, §10.1, §11, §12.2, §17):
-- the client's industry, its BIR benchmark line, its audit history, and the Client Brief.
--
--   * public.industries: the managed list a client's industry is chosen from (no free
--     text). The Owner adds, renames and deactivates. First three: Retail, Service,
--     Construction services (Q90). A client may have several (public.client_industries);
--     none means "Not yet classified". Industry changes no filing, deadline or tax figure.
--   * public.benchmark_sets / public.benchmark_lines: firm reference, public BIR data.
--     The first set is RMO 5-2012 Annex B (Revenue Regions 5-8, as of 16 Oct 2012), all
--     79 rows typed from the Owner's scan (docs/bir-benchmarks/rmo-5-2012-annex-b.csv),
--     numbers exactly as printed. UNVERIFIED until a second person checks every row
--     against the scan (B2). A risk indicator, never a target (§12.4). New or regional
--     sets are added alongside, never overwriting. public.industry_benchmark_lines lists
--     the lines suggested for an industry (docs/bir-benchmarks/README.md).
--   * public.client_internal_profiles: one row per client with its benchmark line and
--     audit history ('unknown' until someone records it; 'never_audited'; 'audited' with
--     the last year audited). Kept off public.clients on purpose: a client's portal
--     contacts read their clients row, and these are internal (§10.1, §12.2).
--   * public.client_briefs: the staff-written sections of the Client Brief (§8), one row
--     per client. Every save keeps the version saved, with who and when, in
--     public.client_brief_versions. The draft columns hold a future AI draft awaiting a
--     person's acceptance; nothing in this step writes them (no AI write path).
--
-- Access: staff with access to the client read; the Owner and staff assigned to the
-- client write, through set_client_classification and save_client_brief only. The
-- Owner manages industries and their suggested lines. Benchmarks are read by all staff.
-- Client portal users read none of it. AI employees (AGENTS.md): read only, never
-- write; client briefs, client industries and internal profiles through
-- private.ai_client_ids(); industries and benchmarks (firm reference, no client data)
-- by any switched-on AI employee, Marketing included. Brief versions stay closed to AI.

-- ── Industries ───────────────────────────────────────────────

create table public.industries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80 and name = btrim(name)),
  active boolean not null default true,
  sort_order int not null default 100,
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index industries_name_key on public.industries (lower(name));
create trigger touch_updated_at before update on public.industries for each row execute function private.touch_updated_at();

insert into public.industries (name, sort_order, created_by) values
  ('Retail', 10, null), ('Service', 20, null), ('Construction services', 30, null);

create table public.client_industries (
  client_id uuid not null references public.clients (id) on delete cascade,
  industry_id uuid not null references public.industries (id),
  added_by uuid references auth.users (id),
  added_at timestamptz not null default now(),
  primary key (client_id, industry_id)
);
create index client_industries_industry on public.client_industries (industry_id);

-- ── Benchmarks (firm reference) ──────────────────────────────

create table public.benchmark_sets (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9-]+$'),
  source text not null,
  title text not null,
  regions text not null,
  as_of date not null,
  verified boolean not null default false,
  verified_by uuid references auth.users (id),
  verified_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  check ((verified and verified_by is not null and verified_at is not null) or (not verified and verified_by is null and verified_at is null))
);

create table public.benchmark_lines (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.benchmark_sets (id) on delete cascade,
  row_no int not null check (row_no > 0),
  scan_page smallint,
  psic text,
  industry text not null,
  taxpayer_kind text check (taxpayer_kind in ('IND', 'NON-IND')),
  respondents int check (respondents >= 0),
  -- As printed: no rounding, no % sign.
  model_pct numeric,
  gpr numeric,
  it_rate numeric,
  vat_rate numeric,
  confidence text not null default 'high' check (confidence in ('high', 'low')),
  note text,
  unique (set_id, row_no)
);

create table public.industry_benchmark_lines (
  industry_id uuid not null references public.industries (id) on delete cascade,
  line_id uuid not null references public.benchmark_lines (id) on delete cascade,
  primary key (industry_id, line_id)
);
create index industry_benchmark_lines_line on public.industry_benchmark_lines (line_id);

insert into public.benchmark_sets (code, source, title, regions, as_of, notes) values (
  'rmo-5-2012-annex-b',
  'RMO 5-2012 Annex B',
  'Acceptable Benchmark Rates',
  'RR 5–8 (Caloocan, Manila, Quezon City, Makati)',
  '2012-10-16',
  'Typed from the Owner''s 4-page scan on 29 Nov 2026 (docs/bir-benchmarks). Not yet checked against the scan by a second person. Six rows are low confidence: 27, 53, 56, 72, 76 and 78. Metro Manila rates from 2012, before TRAIN and CREATE: a reference only for Iloilo clients, and the IT rate is the least reliable column. A risk indicator, never a target: never adjust a client''s figures to meet it.'
);

insert into public.benchmark_lines (set_id, row_no, scan_page, psic, industry, taxpayer_kind, respondents, model_pct, gpr, it_rate, vat_rate, confidence, note)
select s.id, v.row_no, v.scan_page, v.psic, v.industry, v.taxpayer_kind, v.respondents, v.model_pct, v.gpr, v.it_rate, v.vat_rate, v.confidence, v.note
from public.benchmark_sets s,
(values
  (1, 2, '7430', 'ADVERTISING', null, 57, 40, 50.85, 3.05, 6.10, 'high', null),
  (2, 2, '9214', 'ARTS - DRAMATICS, MUSIC, ETC. (IND)', 'IND', 8, 50, 71.38, 8.71, 8.57, 'high', null),
  (3, 2, '1561', 'BAKERY PRODUCTS', null, 5, 60, 48.75, 1.48, 5.85, 'high', null),
  (4, 2, '6429', 'BPO / CALL CENTERS', null, 7, 29, 26.08, 3.90, 3.13, 'high', null),
  (5, 2, '7414', 'BUSINESS & MGT CONSULTANCY SERVICES', null, 42, 33, 81.23, 10.42, 9.75, 'high', null),
  (6, 2, '6311', 'CARGO HANDLING & FREIGHT FORWARDING', null, 20, 30, 53.11, 1.82, 6.37, 'high', null),
  (7, 2, '4520', 'CONSTRUCTION (NON-IND.)', 'NON-IND', 153, 37, 30.94, 1.72, 3.71, 'high', null),
  (8, 2, '4520', 'CONSTRUCTION (IND.)', 'IND', 33, 36, 39.83, 6.01, 4.78, 'high', null),
  (9, 2, '6391', 'CUSTOMS BROKERAGE (NON-IND.)', 'NON-IND', 14, 36, 26.54, 4.23, 5.26, 'high', null),
  (10, 2, '6391', 'CUSTOMS BROKERAGE (IND.)', 'IND', 23, 74, 84.37, 5.34, 10.12, 'high', 'stray pen mark before the VAT figure; digits read clearly as 10.12'),
  (11, 2, '6392', 'FREIGHT & FORWARDING SERVICES', null, 29, 38, 62.69, 1.41, 7.52, 'high', null),
  (12, 2, '6392', 'OPERATION OF FREIGHT TRANSPORT (IND)', 'IND', 11, 45, 34.06, 1.33, 4.09, 'high', null),
  (13, 2, '6392/6013', 'TRUCKING / FORWARDING SERVICES', null, 16, 56, 47.11, 2.28, 5.65, 'high', null),
  (14, 2, '5237', 'GASOLINE STATION (FUEL) (IND)', 'IND', 20, 45, 5.06, 0.22, 0.61, 'high', null),
  (15, 2, '5141/5237', 'FUEL, LPG (IND)', 'IND', 14, 50, 5.99, 0.23, 0.72, 'high', null),
  (16, 2, null, 'GARMENTS - MANUFACTURING (NON-IND.)', 'NON-IND', 42, 40, 29.92, 0.80, 3.59, 'high', 'PSIC blank on the scan'),
  (17, 2, null, 'GARMENTS - MANUFACTURING (IND)', 'IND', 11, 36, 57.87, 1.34, 6.94, 'high', 'PSIC blank on the scan; row number partly cut off in the margin (sequence gives 17)'),
  (18, 2, '5232', 'GARMENTS - RETAIL (NON-IND.)', 'NON-IND', 45, 38, 41.43, 1.16, 4.97, 'high', null),
  (19, 2, '5232', 'GARMENTS - RETAIL (IND)', 'IND', 21, 29, 24.71, 0.57, 2.96, 'high', null),
  (20, 2, '5131', 'GARMENTS - WHOLESALE (NON-IND.)', 'NON-IND', 29, 38, 34.37, 1.01, 4.12, 'high', null),
  (21, 2, '5131', 'GARMENTS - WHOLESALE (IND)', 'IND', 5, 60, 36.94, 0.67, 4.43, 'high', null),
  (22, 4, '9302', 'HAIRDRESSING & OTHER TREATMENT', null, 28, 43, 45.77, 1.29, 5.49, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (23, 4, '5143/5234', 'HARDWARE (NON-IND.)', 'NON-IND', 162, 42, 33.70, 1.13, 4.04, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (24, 4, '5143/5234', 'HARDWARE (IND)', 'IND', 186, 37, 30.33, 1.29, 3.64, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (25, 4, '5511', 'HOTELS & MOTELS', null, 21, 38, 37.20, 1.56, 4.56, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (26, 4, '7492', 'INVESTIGATION / SECURITY SERVICES (NON-IND.)', 'NON-IND', 9, 44, 77.84, 3.27, 9.34, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (27, 4, '7492', 'INVESTIGATION/SECURITY SERVICES (IND)', 'IND', 37, 46, 67.15, 2.55, 8.06, 'low', 'Model % could be 46 or 45 (second digit blurred); page 4 is photographed at a slant'),
  (28, 4, '7220', 'IT / SOFTWARE CONSULTANCY', null, 22, 41, 51.05, 1.77, 6.13, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (29, 4, '7491', 'LABOR RECRUITMENT (NON-IND.)', 'NON-IND', 9, 33, 38.63, 0.67, 6.61, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (30, 4, '7491', 'LABOR/MANPOWER RECRUITMENT', null, 52, 44, 41.07, 2.54, 5.72, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (31, 4, null, 'LAND TRANSPORT (NON-IND.)', 'NON-IND', 5, 40, 41.61, 4.00, 10.47, 'high', 'PSIC blank on the scan; page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (32, 4, '5150', 'MACHINERY & EQUIPMENT (WHOLESALE)', null, 5, 40, 26.69, 1.34, 3.20, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (33, 4, '7496', 'MANAGEMENT & ADMINISTRATIVE SERVICES', null, 7, 43, 74.17, 4.25, 8.90, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (34, 4, null, 'MANPOWER SERVICES (NON-IND.)', 'NON-IND', 17, 47, 50.25, 1.25, 6.03, 'high', 'PSIC blank on the scan; page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (35, 4, '2811', 'MANUFACTURING - Fabricated Metals', null, 9, 44, 28.25, 1.52, 3.39, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (36, 4, '2620', 'MANUFACTURING - Concrete, Cement, etc.', null, 6, 33, 28.59, 0.58, 3.43, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (37, 4, '3999', 'MANUFACTURING - Other Articles (NEC)', null, 12, 42, 36.64, 1.73, 4.40, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (38, 4, null, 'MANUFACTURING-FOOD PRODUCTS (NON-IND.)', 'NON-IND', 17, 41, 21.02, 1.96, 3.67, 'high', 'PSIC blank on the scan; page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (39, 4, null, 'MANUFACTURING-FOOD (IND.)', 'IND', 6, 50, 75.63, 1.82, 9.08, 'high', 'PSIC blank on the scan; page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (40, 4, '5122', 'WHOLESALE OF FOOD (IND)', 'IND', 7, 43, 16.22, 0.25, 1.95, 'high', 'page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (41, 4, null, 'MANUFACTURING-LEATHER SHOES', null, 7, 29, 24.06, 0.30, 2.89, 'high', 'PSIC blank on the scan; page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (42, 4, null, 'MANUFACTURING-PLASTICS (NON-IND.)', 'NON-IND', 48, 29, 25.02, 0.90, 3.27, 'high', 'PSIC blank on the scan; page 4 is photographed at a slant; row matched to its figures by counting rows'),
  (43, 3, null, 'MANUFACTURING-PLASTICS (IND.)', 'IND', 8, 63, 45.72, 4.88, 5.49, 'high', 'PSIC blank on the scan'),
  (44, 3, '2899', 'METAL PRODUCTS (NON-IND.)', 'NON-IND', 10, 40, 28.90, 1.33, 4.13, 'high', null),
  (45, 3, '6703', 'NON-LIFE INSURANCE (NON-IND..)', 'NON-IND', 26, 42, 72.63, 5.32, 8.72, 'high', 'industry printed with a double period (NON-IND..)'),
  (46, 3, '4539', 'OTHER BUILDING COMPLETION ACTIVITIES (NON-IND.)', 'NON-IND', 5, 60, 35.74, 1.29, 4.29, 'high', null),
  (47, 3, '7499', 'OTHER BUSINESS ACTIVITIES', null, 16, 56, 27.46, 1.18, 3.30, 'high', null),
  (48, 3, '5239', 'OTHER RETAIL IN SPECIALIZED STORE (NON-IND.)', 'NON-IND', 87, 37, 33.84, 1.17, 4.06, 'high', null),
  (49, 3, '5211', 'OTHER RETAIL IN SPECIALIZED STORE (IND)', 'IND', 16, 31, 21.25, 0.91, 2.55, 'high', null),
  (50, 3, '9309', 'OTHER SERVICE ACTIVITIES', null, 9, 44, 41.97, 3.71, 5.04, 'high', null),
  (51, 3, '5190', 'OTHER WHOLESALING', null, 19, 53, 21.60, 1.22, 2.59, 'high', null),
  (52, 3, null, 'OTHER WHOLESALING-GEN.MERCHANDIZE (NON-IND.)', 'NON-IND', 15, 47, 31.64, 1.27, 3.80, 'high', 'PSIC blank on the scan; the period between GEN and MERCHANDIZE is cramped and may be a smudge'),
  (53, 3, '5231', 'PHARMACEUTICALS (IND)', 'IND', 16, 56, 26.90, 0.77, 3.23, 'low', 'Model % could be 56 or 58 (second digit blurred)'),
  (54, 3, '5231', 'PHARMACEUTICAL (NON-IND.)', 'NON-IND', 48, 44, 36.48, 1.39, 4.38, 'high', null),
  (55, 3, '2221', 'PRINTING SERVICES (NON-IND.)', 'NON-IND', 38, 45, 27.60, 1.22, 3.37, 'high', null),
  (56, 3, '2221', 'PRINTING SERVICES (IND)', 'IND', 13, 31, 40.32, 1.47, 4.84, 'low', 'Model % could be 31 or 51 (first digit faint)'),
  (57, 3, '8512', 'PRIVATE, MEDICAL, DENTAL & OTHER HEALTH ACTIVITIES (NON-IND.)', 'NON-IND', 7, 43, 75.99, 6.59, 9.12, 'high', null),
  (58, 3, '8512', 'PRIVATE, MEDICAL, DENTAL & OTHER HEALTH ACTIVITIES (IND.)', 'IND', 30, 60, 100.00, 12.01, 12.00, 'high', 'stray pen mark after the VAT figure; digits read clearly as 12.00'),
  (59, 3, '7412', 'PROFESSIONALS - ACCOUNTING/AUDITING', null, 25, 48, 100.00, 0.00, 12.00, 'high', 'IT rate printed as 0.00'),
  (60, 3, '7411', 'PROFESSIONALS - LEGAL ACTIVITIES', null, 34, 41, 84.62, 0.00, 10.15, 'high', 'IT rate printed as 0.00'),
  (61, 3, '7011', 'REAL ESTATE - LESSOR (NON-IND.)', 'NON-IND', 280, 39, 86.74, 8.33, 10.41, 'high', null),
  (62, 3, '7011', 'REAL ESTATE - LESSOR (IND)', 'IND', 53, 66, 91.15, 10.00, 10.94, 'high', null),
  (63, 3, '7012', 'REAL ESTATE - DEVELOPER', null, 95, 40, 71.59, 7.81, 8.59, 'high', null),
  (64, 1, '5521/5529', 'RESTAURANTS (CAFES, FASTFOOD)', null, 34, 32, 37.47, 0.62, 6.48, 'high', 'row number not printed on page 1; numbered on after row 63 (alphabetical order continues); page 1 is photographed at a slant'),
  (65, 1, '5521/5529', 'RESTAURANT (FINE-DINING)', null, 17, 35, 47.82, 0.62, 5.74, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (66, 1, '5521/5529', 'RESTAURANTS (FRANCHISE, FASTFOOD)', null, 22, 41, 33.23, 1.09, 3.99, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (67, 1, '5521', 'RESTAURANT (IND)', 'IND', 19, 26, 30.56, 1.47, 4.56, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (68, 1, '5521/5529', 'RESTAURANTS (BARS, CANTEENS)', null, 29, 45, 39.73, 1.07, 4.77, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (69, 1, '5521/5529', 'RESTAURANTS (REGULAR)', null, 145, 30, 37.38, 1.17, 4.49, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (70, 1, '5239', 'RETAIL - ELECTRICAL SUPPLY (NON-IND.)', 'NON-IND', 10, 40, 20.02, 1.17, 2.40, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (71, 1, '5236', 'RETAIL - OFFICE MACHINES, EQUIPMENT', null, 13, 46, 38.69, 1.40, 4.64, 'high', 'row number not printed on page 1; numbered on after row 63; last letter of EQUIPMENT faint'),
  (72, 1, '5235', 'RETAIL - OFFICE SUPPLIES (NON-IND.)', 'NON-IND', 25, 56, 31.77, 0.65, 3.81, 'low', 'VAT rate last digit faint: read 3.81 but could be 3.87; row number not printed on page 1'),
  (73, 1, '5235', 'RETAIL - OFFICE SUPPLIES (IND)', 'IND', 15, 33, 27.72, 0.73, 3.33, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (74, 1, '5232', 'RETAIL SALE VIA STALL & MARKETS', null, 5, 60, 19.09, 0.58, 2.29, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (75, 1, '5233', 'SALE OF HOUSEHOLD APPLIANCES', null, 11, 55, 41.08, 2.80, 4.93, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (76, 1, '5030', 'SALE OF MOTOR PARTS (NON-IND.)', 'NON-IND', 71, 48, 33.33, 1.11, 4.34, 'low', 'IT rate last digit odd-shaped: read 1.11 but could be 1.13; row number not printed on page 1'),
  (77, 1, '5030', 'SALE OF MOTOR PARTS (IND)', 'IND', 43, 44, 34.30, 1.24, 4.12, 'high', 'row number not printed on page 1; numbered on after row 63'),
  (78, 1, '6812', 'SECURITY DEALING ACTIVITIES', null, 20, 20, 81.89, 11.84, 9.90, 'low', 'VAT rate faint: read 9.90 but could be 9.30 or 9.96; row number not printed on page 1'),
  (79, 1, '6351', 'TOURS & TRAVEL AGENCIES', null, 43, 37, 70.12, 2.26, 8.41, 'high', 'row number not printed on page 1; numbered on after row 63')
) as v (row_no, scan_page, psic, industry, taxpayer_kind, respondents, model_pct, gpr, it_rate, vat_rate, confidence, note)
where s.code = 'rmo-5-2012-annex-b';

-- Suggested lines for the first industries (docs/bir-benchmarks/README.md).
insert into public.industry_benchmark_lines (industry_id, line_id)
select i.id, l.id
from (values
  ('Retail', array[18, 19, 23, 24, 48, 49, 53, 54, 70, 71, 72, 73, 74, 75, 76, 77]),
  ('Service', array[1, 4, 5, 26, 27, 28, 29, 30, 33, 34, 47, 50, 55, 56, 57, 58, 59, 60]),
  ('Construction services', array[7, 8, 46])
) as m (industry, rows)
join public.industries i on i.name = m.industry
join public.benchmark_sets s on s.code = 'rmo-5-2012-annex-b'
join public.benchmark_lines l on l.set_id = s.id and l.row_no = any (m.rows);

-- ── The client's internal profile ────────────────────────────

create table public.client_internal_profiles (
  client_id uuid primary key references public.clients (id) on delete cascade,
  benchmark_line_id uuid references public.benchmark_lines (id) on delete set null,
  audit_history text not null default 'unknown' check (audit_history in ('unknown', 'never_audited', 'audited')),
  last_audited_year smallint check (last_audited_year between 1950 and 2100),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  constraint client_internal_profiles_audit_year check ((audit_history = 'audited') = (last_audited_year is not null))
);
create index client_internal_profiles_line on public.client_internal_profiles (benchmark_line_id) where benchmark_line_id is not null;

-- ── The Client Brief ─────────────────────────────────────────

create table public.client_briefs (
  client_id uuid primary key references public.clients (id) on delete cascade,
  wants text not null default '' check (length(wants) <= 20000),
  business text not null default '' check (length(business) <= 20000),
  working_with_us text not null default '' check (length(working_with_us) <= 20000),
  coa_notes text not null default '' check (length(coa_notes) <= 20000),
  tax_notes text not null default '' check (length(tax_notes) <= 20000),
  watch_outs text not null default '' check (length(watch_outs) <= 20000),
  decisions text not null default '' check (length(decisions) <= 20000),
  version int not null default 0 check (version >= 0),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  -- A proposed redraft (e.g. from an AI employee) waiting for a person to accept it:
  -- the proposed sections, who proposed it and when, and who accepted it and when.
  -- Reserved: nothing writes these yet, and AI employees have no write path here.
  draft_status text not null default 'none' check (draft_status in ('none', 'awaiting_acceptance')),
  draft jsonb check (draft is null or jsonb_typeof(draft) = 'object'),
  draft_by uuid references auth.users (id),
  draft_at timestamptz,
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  constraint client_briefs_draft check ((draft_status = 'awaiting_acceptance') = (draft is not null))
);

create table public.client_brief_versions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  version int not null check (version > 0),
  sections jsonb not null check (jsonb_typeof(sections) = 'object'),
  saved_by uuid references auth.users (id),
  saved_at timestamptz not null default now(),
  unique (client_id, version)
);

-- ── Helpers and writes ───────────────────────────────────────

-- Any switched-on AI employee (Marketing included): reads the firm reference tables.
create or replace function private.ai_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ai_employees e where e.user_id = auth.uid() and e.enabled)
$$;
revoke all on function private.ai_enabled() from public;
grant execute on function private.ai_enabled() to authenticated;

-- The Owner or staff assigned to the client: the client's industries, benchmark line
-- and audit history, in one save. p_industries replaces the client's list; an industry
-- the Owner deactivated can be kept but not newly chosen.
create or replace function public.set_client_classification(
  p_client uuid, p_industries uuid[], p_benchmark_line uuid, p_audit_history text, p_last_audited_year int
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[] := array(select distinct x from unnest(coalesce(p_industries, '{}'::uuid[])) x where x is not null);
  history text := coalesce(nullif(btrim(p_audit_history), ''), 'unknown');
  this_year int := extract(year from (now() at time zone 'Asia/Manila'))::int;
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client change its industry and audit history' using errcode = '42501';
  end if;
  if history not in ('unknown', 'never_audited', 'audited') then
    raise exception 'Choose the audit history' using errcode = '22023';
  end if;
  if history = 'audited' and p_last_audited_year is null then
    raise exception 'Enter the last year the BIR audited this client' using errcode = '22023';
  end if;
  if history = 'audited' and (p_last_audited_year < 1950 or p_last_audited_year > this_year) then
    raise exception 'The last year audited must be between 1950 and %', this_year using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(ids) x
    where not exists (select 1 from public.industries i where i.id = x and i.active)
      and not exists (select 1 from public.client_industries ci where ci.client_id = p_client and ci.industry_id = x)
  ) then
    raise exception 'Choose industries from the list' using errcode = '22023';
  end if;
  if p_benchmark_line is not null and not exists (select 1 from public.benchmark_lines where id = p_benchmark_line) then
    raise exception 'Choose a benchmark line from the list' using errcode = '22023';
  end if;

  delete from public.client_industries where client_id = p_client and not (industry_id = any (ids));
  insert into public.client_industries (client_id, industry_id, added_by)
  select p_client, x, auth.uid() from unnest(ids) x
  on conflict do nothing;

  insert into public.client_internal_profiles (client_id, benchmark_line_id, audit_history, last_audited_year, updated_by, updated_at)
  values (p_client, p_benchmark_line, history, case when history = 'audited' then p_last_audited_year end, auth.uid(), now())
  on conflict (client_id) do update set
    benchmark_line_id = excluded.benchmark_line_id,
    audit_history = excluded.audit_history,
    last_audited_year = excluded.last_audited_year,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

-- The Owner or staff assigned to the client save the brief's sections. Keys left out
-- keep their text. p_expected_version is the version the person was editing: a save
-- over someone else's newer save is refused rather than lost. A save that changes
-- nothing keeps the version; any other save becomes the next version, kept with who
-- saved it and when. Returns the brief's version after the save.
create or replace function public.save_client_brief(p_client uuid, p_sections jsonb, p_expected_version int)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  keys constant text[] := array['wants', 'business', 'working_with_us', 'coa_notes', 'tax_notes', 'watch_outs', 'decisions'];
  cur public.client_briefs;
  nxt public.client_briefs;
  k text;
begin
  if not exists (select 1 from public.clients where id = p_client) or not (private.is_staff() and private.can_access_client(p_client)) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner() or private.is_assigned(p_client)) then
    raise exception 'Only the Owner or staff assigned to this client write its brief' using errcode = '42501';
  end if;
  if p_sections is null or jsonb_typeof(p_sections) <> 'object' then
    raise exception 'Nothing to save' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p_sections) loop
    if not (k = any (keys)) then
      raise exception 'Unknown brief section: %', k using errcode = '22023';
    end if;
    if jsonb_typeof(p_sections -> k) <> 'string' then
      raise exception 'Brief section % must be text', k using errcode = '22023';
    end if;
    if length(p_sections ->> k) > 20000 then
      raise exception 'Brief section % is too long (20,000 characters at most)', k using errcode = '22023';
    end if;
  end loop;

  select * into cur from public.client_briefs where client_id = p_client for update;
  if cur.client_id is null then
    insert into public.client_briefs (client_id) values (p_client) returning * into cur;
  end if;
  if p_expected_version is distinct from cur.version then
    raise exception 'Someone saved this brief since you opened it. Reload to see their changes, then save again.' using errcode = '40001';
  end if;

  nxt := cur;
  nxt.wants := coalesce(p_sections ->> 'wants', cur.wants);
  nxt.business := coalesce(p_sections ->> 'business', cur.business);
  nxt.working_with_us := coalesce(p_sections ->> 'working_with_us', cur.working_with_us);
  nxt.coa_notes := coalesce(p_sections ->> 'coa_notes', cur.coa_notes);
  nxt.tax_notes := coalesce(p_sections ->> 'tax_notes', cur.tax_notes);
  nxt.watch_outs := coalesce(p_sections ->> 'watch_outs', cur.watch_outs);
  nxt.decisions := coalesce(p_sections ->> 'decisions', cur.decisions);
  if (nxt.wants, nxt.business, nxt.working_with_us, nxt.coa_notes, nxt.tax_notes, nxt.watch_outs, nxt.decisions)
     is not distinct from (cur.wants, cur.business, cur.working_with_us, cur.coa_notes, cur.tax_notes, cur.watch_outs, cur.decisions) then
    return cur.version;
  end if;

  update public.client_briefs set
    wants = nxt.wants, business = nxt.business, working_with_us = nxt.working_with_us, coa_notes = nxt.coa_notes,
    tax_notes = nxt.tax_notes, watch_outs = nxt.watch_outs, decisions = nxt.decisions,
    version = cur.version + 1, updated_by = auth.uid(), updated_at = now()
  where client_id = p_client;
  insert into public.client_brief_versions (client_id, version, sections, saved_by, saved_at)
  values (p_client, cur.version + 1, jsonb_build_object(
    'wants', nxt.wants, 'business', nxt.business, 'working_with_us', nxt.working_with_us, 'coa_notes', nxt.coa_notes,
    'tax_notes', nxt.tax_notes, 'watch_outs', nxt.watch_outs, 'decisions', nxt.decisions
  ), auth.uid(), now());
  return cur.version + 1;
end;
$$;

revoke execute on function public.set_client_classification(uuid, uuid[], uuid, text, int) from public, anon;
revoke execute on function public.save_client_brief(uuid, jsonb, int) from public, anon;
grant execute on function public.set_client_classification(uuid, uuid[], uuid, text, int) to authenticated;
grant execute on function public.save_client_brief(uuid, jsonb, int) to authenticated;

-- ── Row-level security ───────────────────────────────────────

alter table public.industries enable row level security;
alter table public.client_industries enable row level security;
alter table public.benchmark_sets enable row level security;
alter table public.benchmark_lines enable row level security;
alter table public.industry_benchmark_lines enable row level security;
alter table public.client_internal_profiles enable row level security;
alter table public.client_briefs enable row level security;
alter table public.client_brief_versions enable row level security;

-- Firm reference: every staff member and every switched-on AI employee reads; the
-- Owner manages industries and their suggested lines. Nobody deletes an industry
-- (deactivate it instead); benchmark rows change only by migration.
create policy industries_read on public.industries for select to authenticated
  using ((select private.is_staff()) or (select private.ai_enabled()));
create policy industries_insert on public.industries for insert to authenticated with check (private.is_owner());
create policy industries_update on public.industries for update to authenticated using (private.is_owner()) with check (private.is_owner());

create policy benchmark_sets_read on public.benchmark_sets for select to authenticated
  using ((select private.is_staff()) or (select private.ai_enabled()));
create policy benchmark_lines_read on public.benchmark_lines for select to authenticated
  using ((select private.is_staff()) or (select private.ai_enabled()));
create policy industry_benchmark_lines_read on public.industry_benchmark_lines for select to authenticated
  using ((select private.is_staff()) or (select private.ai_enabled()));
create policy industry_benchmark_lines_insert on public.industry_benchmark_lines for insert to authenticated with check (private.is_owner());
create policy industry_benchmark_lines_delete on public.industry_benchmark_lines for delete to authenticated using (private.is_owner());

-- Client rows: staff who can see the client read (portal contacts never: is_staff);
-- written only through the two functions above.
create policy client_industries_read on public.client_industries for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy client_internal_profiles_read on public.client_internal_profiles for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy client_briefs_read on public.client_briefs for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));
create policy client_brief_versions_read on public.client_brief_versions for select to authenticated
  using ((select private.is_staff()) and ((select private.is_owner()) or client_id = any ((select private.my_client_ids())::uuid[])));

-- AI employees: read only, their clients only (never Marketing: client_data = false).
create policy ai_client_industries_read on public.client_industries for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_client_internal_profiles_read on public.client_internal_profiles for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_client_briefs_read on public.client_briefs for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
