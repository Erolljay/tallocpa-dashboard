-- AI employees: Taskman, the Owner's task assistant (the Owner's request; AGENTS.md
-- "AI employees" — the one written exception to "drafts only").
--
-- The Owner tells Taskman in Cowork what needs doing ("Joy: collect Molo Foods' 2307s by
-- Friday, high"). Taskman shows the task as a draft in the chat; only after the Owner
-- approves it there (Cowork asks before every write call: the desk sets these tools to
-- "Ask every time") does it call ai_task_create. Owner-only: Taskman's desk is the
-- Owner's alone, and every function here acts for the Owner of Taskman's brand.
--
-- The exception is narrow and lives only in these functions:
--   * Taskman creates, changes and closes STAFF TASKS. Nothing else: no return, document,
--     entry, payment, request, client or calendar row is written here (the Owner's
--     calendar is changed by Cowork's own Google Calendar connector, not by the app).
--   * The same rules as people: a task's client must be one Taskman may read
--     (private.ai_client_ids()) and of its brand; the person doing it must be active staff
--     of the brand who works on that client (private.staff_sees_client); title, priority
--     and month checks as private.check_task.
--   * It changes or closes only tasks it created, or tasks assigned to the Owner; only
--     while they are open; never a task that is a billable job (closing one bills the
--     client, a person's decision) or one waiting on the client or the reviewer (the
--     sign-off chain stays with people).
--   * created_by / done_by are Taskman's own user id (audit), the notes say "Created by
--     Taskman for <Owner>", and the person it is given to is notified like any task.
-- No table policy is opened to AI employees: staff_tasks keeps its staff-only read policy
-- and no AI insert/update policy; Taskman reads through ai_tasks() and ai_staff_directory().

create or replace function private.ai_taskman_caller() returns public.ai_employees
language sql stable security definer set search_path = '' as $$
  select e.* from public.ai_employees e
  where e.user_id = auth.uid() and e.enabled and e.client_data and e.key = 'taskman'
$$;

/** The Owner Taskman works for: its supervisor when an active Owner of its brand, else the brand's first active Owner. */
create or replace function private.ai_taskman_owner(p_brand uuid, p_supervisor uuid, out owner_id uuid, out owner_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  select sp.user_id, sp.full_name into owner_id, owner_name from public.staff_profiles sp
  where sp.brand_id = p_brand and sp.role = 'owner' and sp.active
  order by (sp.user_id = p_supervisor) desc, sp.created_at
  limit 1;
  if owner_id is null then
    raise exception 'No active Owner for Taskman to work for' using errcode = 'P0002';
  end if;
end;
$$;

/** The checks of private.check_task, for Taskman: returns the task's client (or null). */
create or replace function private.ai_task_check(
  me public.ai_employees, p_title text, p_assignee uuid, p_priority text, p_client uuid, p_period date
) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(btrim(p_title), '') = '' then raise exception 'Say what needs doing' using errcode = '22023'; end if;
  if length(btrim(p_title)) > 200 then raise exception 'Keep the task under 200 characters; put the rest in the notes' using errcode = '22023'; end if;
  if coalesce(p_priority, 'normal') not in ('low', 'normal', 'high') then raise exception 'Unknown priority' using errcode = '22023'; end if;
  if p_period is not null and extract(day from p_period) <> 1 then raise exception 'The month is its first day' using errcode = '22023'; end if;
  if p_period is not null and p_client is null then raise exception 'Choose the client the month is for' using errcode = '22023'; end if;
  if p_client is not null and not exists (
    select 1 from public.clients c where c.id = p_client and c.brand_id = me.brand_id and c.id = any (private.ai_client_ids())
  ) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  if p_assignee is null or not exists (
    select 1 from public.staff_profiles sp where sp.user_id = p_assignee and sp.active and sp.brand_id = me.brand_id
  ) then
    raise exception 'Choose who does it (active staff, from find_staff)' using errcode = '22023';
  end if;
  if p_client is not null and not private.staff_sees_client(p_assignee, p_client) then
    raise exception 'That person does not work on this client. Assign them to it first, or choose someone who does' using errcode = '22023';
  end if;
  return p_client;
end;
$$;

/** A task Taskman may change: its own, or the Owner's; open; of its brand; not a job or in sign-off. */
create or replace function private.ai_task_for_change(me public.ai_employees, p_owner uuid, p_task uuid) returns public.staff_tasks
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.staff_tasks;
begin
  select * into t from public.staff_tasks where id = p_task;
  if t.id is null
     or not exists (select 1 from public.staff_profiles sp where sp.user_id = t.assigned_to and sp.brand_id = me.brand_id)
     or (t.client_id is not null and not (t.client_id = any (private.ai_client_ids()))) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if not (coalesce(t.created_by = me.user_id, false) or t.assigned_to = p_owner) then
    raise exception 'Taskman changes only the tasks it created or the Owner''s own tasks' using errcode = '42501';
  end if;
  if t.status <> 'open' then raise exception 'This task is already %', t.status using errcode = '22023'; end if;
  if t.job_code is not null or t.job_label is not null then
    raise exception 'This task is a billable job: a person changes or closes it in the app' using errcode = '42501';
  end if;
  if t.stage <> 'preparer' then
    raise exception 'This task is waiting on the % ; a person moves it on in the app', t.stage using errcode = '42501';
  end if;
  return t;
end;
$$;

/** Taskman creates a task the Owner approved in Cowork; the person it is for is notified. */
create or replace function public.ai_task_create(
  p_title text, p_assignee uuid, p_due date default null, p_priority text default 'normal',
  p_notes text default null, p_client uuid default null, p_period date default null
) returns public.staff_tasks
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_taskman_caller();
  owner_id uuid;
  owner_name text;
  c uuid;
  t public.staff_tasks;
  tag text;
begin
  if me.user_id is null then raise exception 'Only the switched-on Taskman can do this' using errcode = '42501'; end if;
  select o.owner_id, o.owner_name into owner_id, owner_name from private.ai_taskman_owner(me.brand_id, me.supervisor_user_id) o;
  c := private.ai_task_check(me, p_title, p_assignee, p_priority, p_client, p_period);
  if p_due is not null and p_due < private.manila_today() - 1 then
    raise exception 'The due date is in the past' using errcode = '22023';
  end if;
  tag := 'Created by Taskman for ' || owner_name || '.';
  insert into public.staff_tasks (title, notes, client_id, period_month, assigned_to, due_date, priority, created_by)
  values (btrim(p_title), left(coalesce(nullif(btrim(coalesce(p_notes, '')), '') || E'\n\n', '') || tag, 4000), c, p_period,
          p_assignee, p_due, coalesce(p_priority, 'normal'), me.user_id)
  returning * into t;
  perform private.notify(array[p_assignee], 'task_assigned',
    'Taskman (for ' || owner_name || ') gave you a task: ' || t.title,
    coalesce('Due ' || to_char(p_due, 'FMMon FMDD, YYYY'), null),
    '/app/tasks/' || t.id, c);
  return t;
end;
$$;

/** Taskman changes a task's details the Owner approved: what, who, when, priority, month, notes. */
create or replace function public.ai_task_update(
  p_task uuid, p_title text, p_assignee uuid, p_due date, p_priority text, p_notes text, p_period date default null
) returns public.staff_tasks
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_taskman_caller();
  owner_id uuid;
  owner_name text;
  t public.staff_tasks;
begin
  if me.user_id is null then raise exception 'Only the switched-on Taskman can do this' using errcode = '42501'; end if;
  select o.owner_id, o.owner_name into owner_id, owner_name from private.ai_taskman_owner(me.brand_id, me.supervisor_user_id) o;
  t := private.ai_task_for_change(me, owner_id, p_task);
  perform private.ai_task_check(me, p_title, p_assignee, p_priority, t.client_id, p_period);
  if t.reviewer_id is not null and t.reviewer_id = p_assignee then
    raise exception 'The reviewer is someone other than the person who does it' using errcode = '22023';
  end if;
  update public.staff_tasks
  set title = btrim(p_title), assigned_to = p_assignee, due_date = p_due, priority = coalesce(p_priority, 'normal'),
      notes = left(nullif(btrim(coalesce(p_notes, '')), ''), 4000), period_month = p_period
  where id = t.id returning * into t;
  return t;
end;
$$;

/** Taskman marks a task done or cancelled, as the Owner approved, with an optional note. */
create or replace function public.ai_task_set_status(p_task uuid, p_status text, p_note text default null) returns public.staff_tasks
language plpgsql security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_taskman_caller();
  owner_id uuid;
  owner_name text;
  t public.staff_tasks;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if me.user_id is null then raise exception 'Only the switched-on Taskman can do this' using errcode = '42501'; end if;
  select o.owner_id, o.owner_name into owner_id, owner_name from private.ai_taskman_owner(me.brand_id, me.supervisor_user_id) o;
  if p_status not in ('done', 'cancelled') then raise exception 'Mark it done or cancelled' using errcode = '22023'; end if;
  t := private.ai_task_for_change(me, owner_id, p_task);
  update public.staff_tasks
  set status = p_status, done_at = now(), done_by = me.user_id,
      notes = case when note is null then notes
                   else left(coalesce(notes || E'\n\n', '') || initcap(p_status) || ' by Taskman for ' || owner_name || ': ' || note, 4000) end
  where id = t.id returning * into t;
  return t;
end;
$$;

/** The brand's tasks for Taskman: by person, client, status and due date; clients only those it may read. */
create or replace function public.ai_tasks(
  p_assignee uuid default null, p_client uuid default null, p_status text default 'open', p_due_before date default null, p_limit integer default 100
)
returns table (
  id uuid, title text, notes text, status text, stage text, priority text, due_date date, period_month date,
  assignee_id uuid, assignee text, client_id uuid, client_code text, client_name text,
  job text, created_by_taskman boolean, created_at timestamptz, href text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_taskman_caller();
  owner_id uuid;
  owner_name text;
  mine uuid[] := private.ai_client_ids();
begin
  if me.user_id is null then raise exception 'Only the switched-on Taskman can do this' using errcode = '42501'; end if;
  select o.owner_id, o.owner_name into owner_id, owner_name from private.ai_taskman_owner(me.brand_id, me.supervisor_user_id) o;
  if p_status is not null and p_status not in ('open', 'done', 'cancelled') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  return query
    select t.id, t.title, t.notes, t.status, t.stage, t.priority, t.due_date, t.period_month,
           t.assigned_to, sp.full_name, t.client_id, c.code, c.name,
           t.job_label, coalesce(t.created_by = me.user_id, false), t.created_at, '/app/tasks/' || t.id
    from public.staff_tasks t
    join public.staff_profiles sp on sp.user_id = t.assigned_to and sp.brand_id = me.brand_id
    left join public.clients c on c.id = t.client_id
    where (t.client_id is null or t.client_id = any (mine))
      and (p_assignee is null or t.assigned_to = p_assignee)
      and (p_client is null or t.client_id = p_client)
      and (p_status is null or t.status = p_status)
      and (p_due_before is null or t.due_date <= p_due_before)
    order by t.due_date nulls last, t.priority = 'high' desc, t.created_at
    limit greatest(1, least(coalesce(p_limit, 100), 300));
end;
$$;

/** Active staff of Taskman's brand: who a task can be given to. No emails or phone numbers. */
create or replace function public.ai_staff_directory()
returns table (user_id uuid, full_name text, role text, is_owner_for_taskman boolean, client_count integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.ai_employees := private.ai_taskman_caller();
  owner_id uuid;
  owner_name text;
begin
  if me.user_id is null then raise exception 'Only the switched-on Taskman can do this' using errcode = '42501'; end if;
  select o.owner_id, o.owner_name into owner_id, owner_name from private.ai_taskman_owner(me.brand_id, me.supervisor_user_id) o;
  return query
    select sp.user_id, sp.full_name, sp.role, sp.user_id = owner_id,
           (select count(distinct a.client_id)::int from public.staff_assignments a where a.user_id = sp.user_id)
    from public.staff_profiles sp
    where sp.brand_id = me.brand_id and sp.active
    order by sp.user_id = owner_id desc, sp.full_name;
end;
$$;

revoke all on function private.ai_taskman_caller() from public;
revoke all on function private.ai_taskman_owner(uuid, uuid) from public, authenticated;
revoke all on function private.ai_task_check(public.ai_employees, text, uuid, text, uuid, date) from public, authenticated;
revoke all on function private.ai_task_for_change(public.ai_employees, uuid, uuid) from public, authenticated;
revoke all on function public.ai_task_create(text, uuid, date, text, text, uuid, date) from public;
revoke all on function public.ai_task_update(uuid, text, uuid, date, text, text, date) from public;
revoke all on function public.ai_task_set_status(uuid, text, text) from public;
revoke all on function public.ai_tasks(uuid, uuid, text, date, integer) from public;
revoke all on function public.ai_staff_directory() from public;
grant execute on function private.ai_taskman_caller() to authenticated;
grant execute on function public.ai_task_create(text, uuid, date, text, text, uuid, date) to authenticated;
grant execute on function public.ai_task_update(uuid, text, uuid, date, text, text, date) to authenticated;
grant execute on function public.ai_task_set_status(uuid, text, text) to authenticated;
grant execute on function public.ai_tasks(uuid, uuid, text, date, integer) to authenticated;
grant execute on function public.ai_staff_directory() to authenticated;

-- A task Taskman hands to someone else names it, not "Someone": the reassignment notice
-- (20261216000001) takes the name from staff_profiles, which an AI employee never has.
create or replace function private.notify_task_reassigned() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who text;
  me public.ai_employees;
begin
  select full_name into who from public.staff_profiles where user_id = auth.uid();
  if who is null then
    select * into me from public.ai_employees where user_id = auth.uid() and key = 'taskman';
    if me.user_id is not null then
      select 'Taskman (for ' || o.owner_name || ')' into who from private.ai_taskman_owner(me.brand_id, me.supervisor_user_id) o;
    end if;
  end if;
  perform private.notify(array[new.assigned_to], 'task_assigned',
    coalesce(who, 'Someone') || ' handed you a task: ' || new.title,
    case when new.due_date is not null then 'Due ' || to_char(new.due_date, 'FMMon FMDD, YYYY') end,
    '/app/tasks/' || new.id, new.client_id);
  return null;
end;
$$;
