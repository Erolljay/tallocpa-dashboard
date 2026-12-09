-- The batch upload template's Parties sheet (Owner, 9 December 2026).
--
-- The sales and purchases Excel templates pick the customer or supplier by TIN and look its
-- name up on a Parties sheet that lists the client's own customers (or suppliers) already on
-- file. Staff read the directory directly; a client's contact cannot read public.parties, so
-- the portal template asks this function for its own business's list only.
--
-- Read-only, scoped by private.can_access_client (the Owner, assigned staff, all-clients
-- staff, and the client's own contacts while its portal is not closed). It returns the
-- parties linked to that client (public.client_parties) in the role the register needs:
-- customers (or both) for sales, suppliers (or both) for purchases. No AI employee policy
-- or grant is involved: the function is for the template download only.

create or replace function public.batch_template_parties(p_client uuid, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role text := case p_kind when 'sales' then 'customer' when 'purchases' then 'supplier' end;
begin
  if not private.can_access_client(p_client) then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if v_role is null then raise exception 'Unknown register' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'tin', p.tin, 'branch_code', p.branch_code, 'kind', p.kind,
      'registered_name', p.registered_name, 'last_name', p.last_name, 'first_name', p.first_name, 'middle_name', p.middle_name,
      'registered_address', p.registered_address, 'zip_code', p.zip_code
    ) order by p.display_name)
    from public.client_parties cp join public.parties p on p.id = cp.party_id
    where cp.client_id = p_client and cp.role in (v_role, 'both')
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.batch_template_parties(uuid, text) from public, anon;
grant execute on function public.batch_template_parties(uuid, text) to authenticated;
