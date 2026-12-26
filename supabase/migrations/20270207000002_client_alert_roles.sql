-- Maker and approver on the client's side (Owner, 26 December 2026): each client alert goes
-- to the person it is for, in the bell, by email, on Telegram and on the phone.
--
--   Kind                         Goes to
--   return_for_client_approval   approver
--   return_query_answered        approver (only approvers can ask)
--   return_filed                 approver
--   statement_issued             approver
--   payment_verified             approver
--   payment_rejected             approver
--   remittance_remitted          approver
--   documents_missing            approver (20270207000003)
--   request_from_firm            maker
--   documents_requested          maker (20270207000003)
--   meeting_cancelled            maker and approver
--
-- What a contact may DO stays client_users.access (20270102000001_contact_access.sql).
-- A contact with access 'full' is an approver, and also the maker unless also_maker is
-- false; 'uploader' is a maker; 'viewer' gets no alerts. Every contact today keeps
-- also_maker = true, so nobody's alerts change until the Owner sets a role.
--
-- A maker's alert for a client with no maker goes to its approvers, so it is never lost.
-- An approver's alert never falls to someone who only uploads.

alter table public.client_users add column also_maker boolean not null default true;
comment on column public.client_users.also_maker is
  'For access full: true when the same person also gets the maker''s alerts (document requests). Ignored for uploader and viewer.';

create or replace function private.client_alert_side(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('return_for_client_approval', 'return_query_answered', 'return_filed', 'statement_issued',
                    'payment_verified', 'payment_rejected', 'remittance_remitted', 'documents_missing') then 'approver'
    when p_kind in ('request_from_firm', 'documents_requested') then 'maker'
    when p_kind = 'meeting_cancelled' then 'both'
  end
$$;

-- Of the people a notification would go to, those it is for. Staff always pass (some kinds,
-- such as a filed return, go to staff and clients alike).
create or replace function private.alert_recipients(p_users uuid[], p_kind text, p_client uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct t.u), '{}')
  from unnest(p_users) as t(u)
  left join public.client_users cu on cu.client_id = p_client and cu.user_id = t.u
  cross join (select private.client_alert_side(p_kind) as side) k
  where t.u is not null and (
    cu.user_id is null
    or k.side is null
    or (k.side in ('approver', 'both') and cu.access = 'full')
    or (k.side in ('maker', 'both') and (cu.access = 'uploader' or (cu.access = 'full' and cu.also_maker)))
    or (k.side = 'maker' and cu.access = 'full' and not exists (
      select 1 from public.client_users m
      where m.client_id = p_client and (m.access = 'uploader' or (m.access = 'full' and m.also_maker))
    ))
  )
$$;

create or replace function private.notify(
  p_users uuid[], p_kind text, p_title text, p_body text, p_href text, p_client uuid
) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, href, client_id, actor, email_status)
  select u, p_kind, left(p_title, 300), left(p_body, 2000), p_href, p_client, auth.uid(),
         case when exists (
           select 1 from public.notification_preferences p where p.user_id = u and p.kind = p_kind and not p.email
         ) then 'skipped' else 'pending' end
  from unnest(private.alert_recipients(p_users, p_kind, p_client)) as u
  where u is distinct from auth.uid()
$$;

revoke execute on function private.client_alert_side(text), private.alert_recipients(uuid[], text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Onboarding: two more steps (who is maker and approver; phone alerts turned on), for
-- clients made from now on. Clients that already exist keep the checklist they have.
-- ---------------------------------------------------------------------------
alter table public.clients add column onboarding_alert_steps boolean not null default false;
alter table public.clients alter column onboarding_alert_steps set default true;
comment on column public.clients.onboarding_alert_steps is
  'The onboarding checklist has the maker/approver and phone alert steps. False for clients made before those steps existed.';

create or replace function public.ai_onboarding_facts(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  facts jsonb := private.ai_onboarding_facts_base(p_client);
begin
  return facts || jsonb_build_object(
    'upload_link', exists (select 1 from public.upload_links l where l.client_id = p_client),
    'uses_pos', (select c.uses_pos from public.clients c where c.id = p_client),
    'manual_invoices', (select c.manual_invoices from public.clients c where c.id = p_client),
    'pos_machines', (select count(*) from public.client_pos_machines m where m.client_id = p_client and m.active),
    'alert_steps', (select c.onboarding_alert_steps from public.clients c where c.id = p_client)
  );
end;
$$;
