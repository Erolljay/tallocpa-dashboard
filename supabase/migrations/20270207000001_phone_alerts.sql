-- Phone alerts (Owner, 26 December 2026): the notifications of 20261213000001 also reach
-- the person's phone, through the installed web app (Web Push), for staff and clients.
--
-- A person turns alerts on per device (push_subscriptions). A new notification is queued
-- for their devices unless they turned that kind off for the phone. The app claims the
-- queue (claim_phone_alerts), sends to each device and records the result
-- (finish_phone_alert). The alert itself carries no client name, amount or message: the
-- wording per kind is in src/lib/notifications/kinds.ts, and the details show after sign-in.
--
-- Notifications that already exist stay 'skipped': turning alerts on never sends old ones.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The browser maker's push service only (the app posts to this address; see src/lib/push/endpoint.ts).
  endpoint text not null unique check (
    length(endpoint) <= 2048
    and endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  ),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
comment on table public.push_subscriptions is 'A phone or computer where a person turned phone alerts on. Written only by save_push_subscription and remove_push_subscription.';

alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_own on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
grant select on public.push_subscriptions to authenticated;

alter table public.notification_preferences add column phone boolean not null default true;

alter table public.notifications
  add column phone_status text not null default 'skipped' check (phone_status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  add column phone_attempts int not null default 0,
  add column phone_claimed_at timestamptz,
  add column phone_sent_at timestamptz,
  add column phone_error text;
create index notifications_phone_queue on public.notifications (id) where phone_status in ('pending', 'sending');

-- ---------------------------------------------------------------------------
-- Queue: only for someone with a device, who has not turned the kind off for the phone
-- ---------------------------------------------------------------------------
create or replace function private.queue_phone_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.phone_status := case
    when exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id)
     and not exists (select 1 from public.notification_preferences p where p.user_id = new.user_id and p.kind = new.kind and not p.phone)
    then 'pending' else 'skipped' end;
  return new;
end;
$$;
create trigger queue_phone_alert before insert on public.notifications
  for each row execute function private.queue_phone_alert();

-- ---------------------------------------------------------------------------
-- The person's own devices
-- ---------------------------------------------------------------------------
-- A device belongs to whoever turned alerts on there last (a shared phone or computer).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Ten devices a person: the oldest go first.
  delete from public.push_subscriptions s
  where s.user_id = auth.uid()
    and s.id not in (select k.id from public.push_subscriptions k where k.user_id = auth.uid() order by (k.endpoint = p_endpoint) desc, k.created_at desc, k.id limit 10);
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Preferences: email and phone, each on or off per kind (no row: both on)
-- ---------------------------------------------------------------------------
create or replace function private.set_notification_preference(p_kind text, p_email boolean, p_phone boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_kind is null or (p_email is null and p_phone is null) then raise exception 'Choose a kind and on or off' using errcode = '22023'; end if;
  insert into public.notification_preferences as p (user_id, kind, email, phone)
  values (auth.uid(), p_kind, coalesce(p_email, true), coalesce(p_phone, true))
  on conflict (user_id, kind) do update
    set email = coalesce(p_email, p.email), phone = coalesce(p_phone, p.phone), updated_at = now();
  delete from public.notification_preferences where user_id = auth.uid() and kind = p_kind and email and phone;
end;
$$;

create or replace function public.set_notification_email(p_kind text, p_email boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_notification_preference(p_kind, p_email, null);
  -- Turning a kind off also stops its emails still waiting to go.
  if not p_email then
    update public.notifications set email_status = 'skipped'
    where user_id = auth.uid() and kind = p_kind and email_status = 'pending';
  end if;
end;
$$;

create or replace function public.set_notification_phone(p_kind text, p_phone boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_notification_preference(p_kind, null, p_phone);
  if not p_phone then
    update public.notifications set phone_status = 'skipped'
    where user_id = auth.uid() and kind = p_kind and phone_status = 'pending';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- The phone queue (server only)
-- ---------------------------------------------------------------------------
-- Claims up to p_limit alerts with the person's devices. A claim left 'sending' for 10
-- minutes (a crashed sender) is taken again; after 3 tries it fails. An alert older than
-- a day is not sent: the bell has told the person, and a late alert would only confuse.
create or replace function public.claim_phone_alerts(p_limit int default 50) returns table (id bigint, kind text, href text, is_staff boolean, devices jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set phone_status = 'skipped', phone_error = 'older than a day'
  where n.phone_status in ('pending', 'sending') and n.created_at < now() - interval '1 day';
  update public.notifications n set phone_status = 'failed'
  where n.phone_status = 'sending' and n.phone_claimed_at < now() - interval '10 minutes' and n.phone_attempts >= 3;

  return query
  with picked as (
    select q.id from public.notifications q
    where q.phone_status = 'pending'
       or (q.phone_status = 'sending' and q.phone_claimed_at < now() - interval '10 minutes')
    order by q.id
    limit greatest(1, least(coalesce(p_limit, 50), 100))
    for update skip locked
  ), claimed as (
    update public.notifications n
    set phone_status = 'sending', phone_claimed_at = now(), phone_attempts = n.phone_attempts + 1
    from picked where n.id = picked.id
    returning n.*
  )
  select c.id, c.kind, c.href,
         exists (select 1 from public.staff_profiles sp where sp.user_id = c.user_id),
         coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth) order by s.created_at)
                   from public.push_subscriptions s where s.user_id = c.user_id), '[]'::jsonb)
  from claimed c
  order by c.id;
end;
$$;

-- Records the result, and forgets devices whose push service says they are gone (alerts
-- turned off in the phone's settings, or the app removed).
create or replace function public.finish_phone_alert(p_id bigint, p_status text, p_error text default null, p_gone uuid[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'Unknown phone alert status %', p_status using errcode = '22023';
  end if;
  update public.notifications
  set phone_status = case when p_status = 'failed' and phone_attempts < 3 then 'pending' else p_status end,
      phone_sent_at = case when p_status = 'sent' then now() else phone_sent_at end,
      phone_error = left(p_error, 500)
  where id = p_id and phone_status = 'sending';
  delete from public.push_subscriptions where id = any (coalesce(p_gone, '{}'));
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.queue_phone_alert(), private.set_notification_preference(text, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.save_push_subscription(text, text, text), public.remove_push_subscription(text), public.set_notification_phone(text, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text), public.remove_push_subscription(text), public.set_notification_phone(text, boolean) to authenticated;
revoke execute on function public.claim_phone_alerts(int), public.finish_phone_alert(bigint, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.claim_phone_alerts(int), public.finish_phone_alert(bigint, text, text, uuid[]) to service_role;
