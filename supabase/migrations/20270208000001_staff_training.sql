-- Staff knowledge base and training (Owner, 26 December 2026).
--
-- Short how-to lessons grouped in modules, a test per module, each person's own progress,
-- and a certificate at the end. Lessons stay open afterwards as the knowledge base.
--
--   * Core modules (track 'all') are for everyone; 'staff', 'reviewer' and 'admin' modules
--     are for the people on that track. A person's track follows their role unless the
--     Owner sets another, so a new hire starts on the right one with nothing to set up.
--     One switch (one_training_for_all) makes it one training for everybody.
--   * "Training before work" (require_training): until a person finishes their modules they
--     open the training, not the working pages. The Owner is never locked, can let one
--     person through with a reason, and can give one person a finish-by date instead of
--     a lock from the first day. It cannot lock anyone while the training is closed to
--     staff or holds no module.
--   * The certificate is the firm's own. It is issued only after the Owner approves its
--     wording, and it keeps the wording it was issued with.
--
-- EVERYTHING STARTS OFF: the training is closed to staff, the rule is off, the certificate
-- wording is not approved, and there are no lessons. The firm's lessons and test answers
-- are loaded separately and are not in this repository, which is public.
--
-- Access: staff read modules, lessons and questions once the Owner opens the training.
-- Only the Owner reads the test answers; tests are graded by the database. A person reads
-- their own progress, attempts and certificates; the Owner reads everyone's. Nobody writes
-- the progress tables directly. AI employees, client contacts and anon read nothing.

-- ── Tables ───────────────────────────────────────────────────

create table public.training_settings (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  open_to_staff boolean not null default false,
  require_training boolean not null default false,
  one_training_for_all boolean not null default false,
  pass_mark int not null default 80 check (pass_mark between 50 and 100),
  certificate_title text not null default 'Certificate of Completion' check (length(certificate_title) between 1 and 120),
  certificate_text text not null default 'has completed the staff training on TalloCPA OS and passed the test of every module.' check (length(certificate_text) between 1 and 600),
  certificate_approved_at timestamptz,
  certificate_approved_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  constraint training_settings_rule check (open_to_staff or not require_training)
);
comment on table public.training_settings is 'Staff training switches, one row per brand. All off until the Owner turns them on.';

create or replace function private.training_tracks_ok(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(p) > 0 and p <@ array['all', 'staff', 'reviewer', 'admin'] and array_position(p, null) is null
$$;

create table public.training_modules (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9-]{1,60}$'),
  sort int not null default 0,
  title text not null check (length(title) between 1 and 120),
  summary text not null default '' check (length(summary) <= 400),
  tracks text[] not null default array['all'] check (private.training_tracks_ok(tracks)),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, key)
);

create table public.training_lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.training_modules (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9-]{1,60}$'),
  sort int not null default 0,
  title text not null check (length(title) between 1 and 160),
  minutes int not null default 3 check (minutes between 1 and 60),
  body_md text not null check (length(body_md) between 1 and 20000),
  -- The feature it describes is not live yet: shown as "To be checked" until cleared.
  needs_check boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (module_id, key)
);

create table public.training_questions (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.training_modules (id) on delete cascade,
  sort int not null default 0,
  prompt text not null check (length(prompt) between 1 and 600),
  options text[] not null check (cardinality(options) between 2 and 6),
  unique (module_id, sort)
);

/** The right option (1 = the first) and why. Only the Owner reads this table. */
create table public.training_answers (
  question_id uuid primary key references public.training_questions (id) on delete cascade,
  correct int not null check (correct between 1 and 6),
  explanation text not null default '' check (length(explanation) <= 600)
);

/** What the Owner set for one person; no row means the track of their role and no exception. */
create table public.training_people (
  user_id uuid primary key references public.staff_profiles (user_id) on delete cascade,
  tracks text[] check (tracks is null or private.training_tracks_ok(tracks)),
  finish_by date,
  let_through_at timestamptz,
  let_through_by uuid references auth.users (id),
  let_through_reason text check (length(let_through_reason) <= 300),
  updated_at timestamptz not null default now()
);

create table public.training_reads (
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  lesson_id uuid not null references public.training_lessons (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create table public.training_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  module_id uuid not null references public.training_modules (id) on delete cascade,
  correct int not null check (correct >= 0),
  total int not null check (total > 0),
  pass_mark int not null,
  passed boolean not null,
  taken_at timestamptz not null default now(),
  check (correct <= total)
);
create index training_attempts_person on public.training_attempts (user_id, module_id);

create table public.training_certificates (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  user_id uuid not null references public.staff_profiles (user_id) on delete cascade,
  number text not null unique,
  full_name text not null,
  tracks text[] not null,
  title text not null,
  body text not null,
  issued_at timestamptz not null default now()
);
create unique index training_certificates_once on public.training_certificates (user_id, tracks);

do $$
declare t text;
begin
  foreach t in array array['training_settings', 'training_modules', 'training_lessons', 'training_questions', 'training_answers', 'training_people', 'training_attempts', 'training_certificates'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
  foreach t in array array['training_settings', 'training_modules', 'training_lessons', 'training_people'] loop
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function private.touch_updated_at()', t);
  end loop;
  foreach t in array array['training_settings', 'training_modules', 'training_lessons', 'training_questions', 'training_answers', 'training_people', 'training_reads', 'training_attempts', 'training_certificates'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

insert into public.training_settings (brand_id) select id from public.brands on conflict do nothing;

create or replace function private.seed_training_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.training_settings (brand_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger seed_training_settings after insert on public.brands for each row execute function private.seed_training_settings();

-- ── Helpers ──────────────────────────────────────────────────

/** The brand of the signed-in active staff member, or null. */
create or replace function private.training_brand() returns uuid
language sql stable security definer set search_path = '' as $$
  select brand_id from public.staff_profiles where user_id = auth.uid() and active
$$;

/** Whether the signed-in person may open the training: staff once it is open, the Owner always. */
create or replace function private.training_readable() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_owner() or (
    select s.open_to_staff from public.training_settings s where s.brand_id = private.training_brand()
  ), false)
$$;

/** The tracks a person takes on top of the core modules. */
create or replace function private.training_tracks(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when s.one_training_for_all then array['staff', 'reviewer', 'admin']
    when p.tracks is not null then p.tracks
    when sp.role = 'reviewer' then array['reviewer']
    else array['staff']
  end
  from public.staff_profiles sp
  left join public.training_settings s on s.brand_id = sp.brand_id
  left join public.training_people p on p.user_id = sp.user_id
  where sp.user_id = p_user
$$;

/** The modules a person must pass: the core ones and those of their tracks. */
create or replace function private.training_required(p_user uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.id
  from public.training_modules m
  join public.staff_profiles sp on sp.user_id = p_user and sp.brand_id = m.brand_id
  where m.active and ('all' = any (m.tracks) or m.tracks && private.training_tracks(p_user))
$$;

/** True once every required module has a passed test; false while there is no module at all. */
create or replace function private.training_finished(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) > 0 and bool_and(exists (
    select 1 from public.training_attempts a where a.user_id = p_user and a.module_id = r.id and a.passed
  ))
  from private.training_required(p_user) r (id)
$$;

/**
 * Whether the rule "training before work" holds this person now. Never the Owner, never
 * while the rule is off or the training is closed, never someone let through or finished,
 * and not before the end of their finish-by date when they have one.
 */
create or replace function private.training_blocked(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select sp.role <> 'owner'
      and s.require_training and s.open_to_staff
      and p.let_through_at is null
      and (p.finish_by is null or p.finish_by < (now() at time zone 'Asia/Manila')::date)
      and exists (select 1 from private.training_required(p_user))
      and not private.training_finished(p_user)
    from public.staff_profiles sp
    join public.training_settings s on s.brand_id = sp.brand_id
    left join public.training_people p on p.user_id = sp.user_id
    where sp.user_id = p_user and sp.active
  ), false)
$$;

-- ── Who reads what ───────────────────────────────────────────

create policy training_settings_read on public.training_settings for select to authenticated using (brand_id = private.training_brand());
create policy training_modules_read on public.training_modules for select to authenticated using (brand_id = private.training_brand() and private.training_readable());
create policy training_lessons_read on public.training_lessons for select to authenticated
  using (private.training_readable() and exists (select 1 from public.training_modules m where m.id = module_id and m.brand_id = private.training_brand()));
create policy training_questions_read on public.training_questions for select to authenticated
  using (private.training_readable() and exists (select 1 from public.training_modules m where m.id = module_id and m.brand_id = private.training_brand()));
create policy training_answers_read on public.training_answers for select to authenticated using (private.is_owner());
create policy training_people_read on public.training_people for select to authenticated using (private.is_owner() or user_id = auth.uid());
create policy training_reads_read on public.training_reads for select to authenticated using (private.is_owner() or (private.is_staff() and user_id = auth.uid()));
create policy training_attempts_read on public.training_attempts for select to authenticated using (private.is_owner() or (private.is_staff() and user_id = auth.uid()));
create policy training_certificates_read on public.training_certificates for select to authenticated using (private.is_owner() or (private.is_staff() and user_id = auth.uid()));

-- ── What a person does ───────────────────────────────────────

/** The signed-in person's place in the training. */
create or replace function public.my_training_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open', private.training_readable(),
    'open_to_staff', s.open_to_staff,
    'blocked', private.training_blocked(sp.user_id),
    'required_on', s.require_training,
    'tracks', to_jsonb(private.training_tracks(sp.user_id)),
    'finish_by', p.finish_by,
    'let_through', p.let_through_at is not null,
    'pass_mark', s.pass_mark,
    'finished', private.training_finished(sp.user_id),
    'certificate_ready', s.certificate_approved_at is not null,
    'required', (select coalesce(jsonb_agg(r.id), '[]') from private.training_required(sp.user_id) r (id)),
    'passed', (select coalesce(jsonb_agg(distinct a.module_id), '[]') from public.training_attempts a where a.user_id = sp.user_id and a.passed)
  )
  from public.staff_profiles sp
  join public.training_settings s on s.brand_id = sp.brand_id
  left join public.training_people p on p.user_id = sp.user_id
  where sp.user_id = auth.uid() and sp.active
$$;

/** Marks a lesson as read by the signed-in person. */
create or replace function public.training_mark_read(p_lesson uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.training_readable() or not exists (
    select 1 from public.training_lessons l join public.training_modules m on m.id = l.module_id
    where l.id = p_lesson and m.active and m.brand_id = private.training_brand()
  ) then
    raise exception 'That lesson is not open to you' using errcode = '42501';
  end if;
  insert into public.training_reads (user_id, lesson_id) values (auth.uid(), p_lesson) on conflict do nothing;
end;
$$;

/**
 * Grades a module's test. p_answers holds the chosen option of each question, in the
 * order shown (1 = the first option). Every lesson of the module is read first. The answer
 * says which questions were right, with the reason; the right option itself is not given
 * away on a wrong answer, so a second try still means going back to the lesson.
 */
create or replace function public.training_submit_test(p_module uuid, p_answers int[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_mark int;
  v_total int;
  v_correct int;
  v_passed boolean;
  v_review jsonb;
begin
  if not private.training_readable() or not exists (
    select 1 from public.training_modules m where m.id = p_module and m.active and m.brand_id = private.training_brand()
  ) then
    raise exception 'That test is not open to you' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.training_lessons l
    where l.module_id = p_module and not exists (select 1 from public.training_reads r where r.lesson_id = l.id and r.user_id = auth.uid())
  ) then
    raise exception 'Read every lesson of the module first' using errcode = '22023';
  end if;
  select count(*) into v_total from public.training_questions q join public.training_answers a on a.question_id = q.id where q.module_id = p_module;
  if v_total = 0 then raise exception 'This module has no test yet' using errcode = '22023'; end if;
  if coalesce(cardinality(p_answers), 0) <> v_total or array_position(p_answers, null) is not null then
    raise exception 'Answer every question' using errcode = '22023';
  end if;

  select count(*) filter (where x.ok), jsonb_agg(jsonb_build_object('question', x.id, 'right', x.ok, 'why', case when x.ok then x.explanation end) order by x.n)
    into v_correct, v_review
  from (
    select q.id, q.n, a.explanation, a.correct = p_answers[q.n::int] as ok
    from (select id, row_number() over (order by sort, id) as n from public.training_questions where module_id = p_module) q
    join public.training_answers a on a.question_id = q.id
  ) x;

  select pass_mark into v_mark from public.training_settings where brand_id = private.training_brand();
  v_passed := v_correct * 100 >= v_mark * v_total;
  insert into public.training_attempts (user_id, module_id, correct, total, pass_mark, passed)
  values (auth.uid(), p_module, v_correct, v_total, v_mark, v_passed);
  return jsonb_build_object('correct', v_correct, 'total', v_total, 'pass_mark', v_mark, 'passed', v_passed, 'review', v_review, 'finished', private.training_finished(auth.uid()));
end;
$$;

/**
 * The signed-in person's certificate, made once they passed every module of their tracks
 * and the Owner approved the wording. Asking again returns the same one. The Owner has none.
 */
create or replace function public.training_claim_certificate() returns public.training_certificates
language plpgsql security definer set search_path = '' as $$
declare
  sp public.staff_profiles;
  s public.training_settings;
  c public.training_certificates;
  v_tracks text[];
  v_year text := to_char(now() at time zone 'Asia/Manila', 'YYYY');
begin
  select * into sp from public.staff_profiles where user_id = auth.uid() and active;
  if sp.user_id is null or sp.role = 'owner' then
    raise exception 'Certificates are for staff who took the training' using errcode = '42501';
  end if;
  -- One at a time per brand, so numbers never repeat.
  select * into s from public.training_settings where brand_id = sp.brand_id for update;
  if s.brand_id is null or not s.open_to_staff then raise exception 'The training is not open yet' using errcode = '42501'; end if;
  select array_agg(t order by t) into v_tracks from unnest(private.training_tracks(sp.user_id)) t;
  select * into c from public.training_certificates where user_id = sp.user_id and tracks = v_tracks;
  if c.id is not null then return c; end if;
  if s.certificate_approved_at is null then raise exception 'The Owner has not approved the certificate yet' using errcode = '22023'; end if;
  if not private.training_finished(sp.user_id) then raise exception 'Pass every module first' using errcode = '22023'; end if;
  insert into public.training_certificates (brand_id, user_id, number, full_name, tracks, title, body)
  select sp.brand_id, sp.user_id,
    b.code || '-T' || v_year || '-' || lpad((1 + (select count(*) from public.training_certificates x where x.brand_id = sp.brand_id and x.number like b.code || '-T' || v_year || '-%'))::text, 3, '0'),
    sp.full_name, v_tracks, s.certificate_title, s.certificate_text
  from public.brands b where b.id = sp.brand_id
  returning * into c;
  return c;
end;
$$;

-- ── What the Owner sets ──────────────────────────────────────

create or replace function public.training_save_settings(p_open boolean, p_require boolean, p_one_for_all boolean, p_pass_mark int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner changes the training settings' using errcode = '42501'; end if;
  if p_open is null or p_require is null or p_one_for_all is null or p_pass_mark is null or p_pass_mark not between 50 and 100 then
    raise exception 'Choose a passing score from 50 to 100' using errcode = '22023';
  end if;
  if p_require and not p_open then
    raise exception 'Open the training to staff before you require it' using errcode = '22023';
  end if;
  update public.training_settings
    set open_to_staff = p_open, require_training = p_require, one_training_for_all = p_one_for_all, pass_mark = p_pass_mark
    where brand_id = private.training_brand();
end;
$$;

/** Saves the certificate's wording and, with p_approve, approves it. A new wording needs a new approval. */
create or replace function public.training_save_certificate(p_title text, p_text text, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Only the Owner approves the certificate' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) not between 1 and 120 or length(trim(coalesce(p_text, ''))) not between 1 and 600 then
    raise exception 'Write a title and the text of the certificate' using errcode = '22023';
  end if;
  update public.training_settings
    set certificate_title = trim(p_title), certificate_text = trim(p_text),
        certificate_approved_at = case when p_approve then now() end,
        certificate_approved_by = case when p_approve then auth.uid() end
    where brand_id = private.training_brand();
end;
$$;

/**
 * One person's track, finish-by date and exception. Null tracks follow the role. A reason
 * lets them work before they finish; null takes that back.
 */
create or replace function public.training_set_person(p_user uuid, p_tracks text[], p_finish_by date, p_let_through_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(trim(coalesce(p_let_through_reason, '')), '');
begin
  if not private.is_owner() then raise exception 'Only the Owner sets a person''s training' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff_profiles where user_id = p_user and brand_id = private.training_brand() and role <> 'owner') then
    raise exception 'Choose a staff member' using errcode = '22023';
  end if;
  if p_tracks is not null and (not private.training_tracks_ok(p_tracks) or 'all' = any (p_tracks)) then
    raise exception 'Choose the staff, reviewer or admin track' using errcode = '22023';
  end if;
  insert into public.training_people as p (user_id, tracks, finish_by, let_through_at, let_through_by, let_through_reason)
  values (p_user, p_tracks, p_finish_by, case when v_reason is not null then now() end, case when v_reason is not null then auth.uid() end, v_reason)
  on conflict (user_id) do update set
    tracks = excluded.tracks,
    finish_by = excluded.finish_by,
    let_through_at = case when excluded.let_through_reason is null then null else coalesce(p.let_through_at, now()) end,
    let_through_by = case when excluded.let_through_reason is null then null else coalesce(p.let_through_by, auth.uid()) end,
    let_through_reason = excluded.let_through_reason;
end;
$$;

-- ── The app asks once per page ───────────────────────────────

/** As before (20270123000001), plus whether the training is open to the person and holds them back from work. */
create or replace function public.my_module_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'role', sp.role,
    'client_scope', case when sp.role = 'owner' then 'all' else sp.client_scope end,
    'levels', (select jsonb_object_agg(m.module, private.module_level(m.module)) from unnest(private.access_modules()) m (module)),
    'training', jsonb_build_object('open', private.training_readable(), 'blocked', private.training_blocked(sp.user_id))
  )
  from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active
$$;

-- ── Grants ───────────────────────────────────────────────────

revoke insert, update, delete on public.training_settings, public.training_modules, public.training_lessons, public.training_questions,
  public.training_answers, public.training_people, public.training_reads, public.training_attempts, public.training_certificates from authenticated;
revoke all on public.training_settings, public.training_modules, public.training_lessons, public.training_questions,
  public.training_answers, public.training_people, public.training_reads, public.training_attempts, public.training_certificates from anon;

revoke all on function private.training_brand(), private.training_readable(), private.training_tracks(uuid), private.training_required(uuid),
  private.training_finished(uuid), private.training_blocked(uuid), private.seed_training_settings() from public, anon;
grant execute on function private.training_brand(), private.training_readable() to authenticated;

revoke all on function public.my_training_status(), public.training_mark_read(uuid), public.training_submit_test(uuid, int[]), public.training_claim_certificate(),
  public.training_save_settings(boolean, boolean, boolean, int), public.training_save_certificate(text, text, boolean), public.training_set_person(uuid, text[], date, text) from public, anon;
grant execute on function public.my_training_status(), public.training_mark_read(uuid), public.training_submit_test(uuid, int[]), public.training_claim_certificate(),
  public.training_save_settings(boolean, boolean, boolean, int), public.training_save_certificate(text, text, boolean), public.training_set_person(uuid, text[], date, text) to authenticated;
