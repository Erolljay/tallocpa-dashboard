-- Quarterly close, step 3 on the other intake channels (Owner, 1 December 2026): the upload
-- link and Telegram offer the months of the client's open quarter, as the portal does
-- (20270122000004_quarter_intake.sql).
--
-- Neither channel has a signed-in user: the upload page and the bot run on the server with
-- the secret key. So the open quarter reaches them through functions for the service role
-- only. The link's function takes the token (the link is the permission); nothing here lets
-- anyone ask for a client's quarter by its id from a browser.
--
-- Where a document is counted does not change: it keeps its own month, and a month outside
-- the open quarter is still accepted (held for its quarter, or decided by staff).

/** The open quarter of a client with its dates, without an access check: for the two wrappers below only. */
create or replace function private.open_quarter_dates(p_client uuid)
returns table (quarter_start date, quarter_end date, cutoff date, close_target date, quarterly_from date)
language sql stable security definer set search_path = '' as $$
  select q.qs, private.quarter_end(q.qs), (private.quarter_end(q.qs) + 10)::date, (private.quarter_end(q.qs) + 15)::date,
         (select c.quarterly_from from public.clients c where c.id = p_client)
  from (select private.client_open_quarter(p_client) as qs) q
  where q.qs is not null
$$;

/** Upload page (service role): the open quarter of the link's client. No row when the link does not work, or before the quarterly close applies. */
create or replace function public.upload_link_quarter(p_token text)
returns table (quarter_start date, quarter_end date, cutoff date, close_target date, quarterly_from date)
language sql stable security definer set search_path = '' as $$
  select d.* from private.upload_link_target(p_token) c
  cross join lateral private.open_quarter_dates(c.id) d
  where c.id is not null
$$;

/**
 * Telegram bot (service role): the open quarter of a client a chat sends for: the one the
 * chat is on now, or one it has a file waiting for (staff may change client before tapping
 * the button under a file). No row otherwise, or before the quarterly close applies.
 */
create or replace function public.telegram_open_quarter(p_chat bigint, p_client uuid)
returns table (quarter_start date, quarter_end date, cutoff date, close_target date, quarterly_from date)
language sql stable security definer set search_path = '' as $$
  select d.* from private.open_quarter_dates(p_client) d
  where exists (select 1 from public.telegram_links l where l.chat_id = p_chat and l.client_id = p_client)
     or exists (select 1 from public.telegram_uploads u where u.chat_id = p_chat and u.client_id = p_client)
$$;

revoke execute on function private.open_quarter_dates(uuid) from public, anon, authenticated;
revoke execute on function public.upload_link_quarter(text) from public, anon, authenticated;
revoke execute on function public.telegram_open_quarter(bigint, uuid) from public, anon, authenticated;
grant execute on function public.upload_link_quarter(text) to service_role;
grant execute on function public.telegram_open_quarter(bigint, uuid) to service_role;
