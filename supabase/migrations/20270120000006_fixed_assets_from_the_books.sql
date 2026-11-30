-- Fixed assets follow the Books (Owner, 30 November 2026).
--
-- A capital purchase became an asset from the register line of its approved document
-- (migration 20261125000009). That missed a purchase entered directly in the Books, and an
-- asset stayed after its invoice was voided. Now the asset follows what was recorded:
--
--   A live Purchase Invoice with lines booked to a property and equipment account other
--   than land, costing ₱10,000 or more on that account (decision 12), has one asset per
--   such account. While its depreciation is not set up the asset follows the invoice;
--   once set up it is left alone. An asset waiting for setup goes when the invoice is
--   voided or its lines no longer qualify.
--
-- Cost is the lines' amount: VAT-exclusive for a VAT-registered client, VAT inside for one
-- that is not (as posted). Input VAT is the lines' VAT (decision 16). Acquired on the
-- invoice date. A purchase dated before the books start comes in with the opening balances.
-- The register's trigger goes; assets it made keep their document.

alter table public.fixed_assets drop constraint fixed_assets_source_check;
alter table public.fixed_assets add constraint fixed_assets_source_check check (source in ('register', 'opening', 'books'));
alter table public.fixed_assets add column invoice_id uuid references public.book_invoices (id) on delete set null;
create unique index fixed_assets_invoice_account on public.fixed_assets (invoice_id, asset_account_id) where invoice_id is not null;

drop trigger if exists sync_fixed_asset on public.register_lines;
drop function if exists private.sync_fixed_asset();

/** An invoice's capital lines: per PPE account (not land), ₱10,000 or more, on a live Purchase Invoice. */
create or replace function private.invoice_capital_lines(p_invoice uuid)
returns table (account_id uuid, cost numeric, vat numeric)
language sql stable security definer set search_path = '' as $$
  select l.account_id, sum(l.amount), sum(l.tax_amount)
  from public.book_invoices i
  join public.book_invoice_lines l on l.invoice_id = i.id
  join public.ledger_accounts a on a.id = l.account_id
  where i.id = p_invoice and i.kind = 'purchase' and i.voided_at is null
    and a.fs_line = 'ppe' and a.normal_side = 'debit' and coalesce(a.template_key, '') <> 'land'
  group by l.account_id
  having sum(l.amount) >= 10000
$$;
revoke execute on function private.invoice_capital_lines(uuid) from public, anon, authenticated;

/** Brings an invoice's assets in step with its lines (see the header). */
create or replace function private.sync_invoice_assets(p_invoice uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inv public.book_invoices;
  x record;
begin
  select * into inv from public.book_invoices where id = p_invoice;
  if inv.id is null then return; end if;

  -- Assets still waiting for setup whose account no longer qualifies go.
  delete from public.fixed_assets f
  where f.invoice_id = inv.id and f.status = 'setup'
    and f.asset_account_id <> all (array(select q.account_id from private.invoice_capital_lines(inv.id) q));

  for x in select * from private.invoice_capital_lines(inv.id) loop
    if exists (select 1 from public.fixed_assets where invoice_id = inv.id and asset_account_id = x.account_id) then
      update public.fixed_assets
        set acquired_on = inv.issue_date, cost = x.cost, input_vat = x.vat,
            accum_account_id = coalesce(accum_account_id, private.accum_account_for(x.account_id))
        where invoice_id = inv.id and asset_account_id = x.account_id and status = 'setup';
    else
      perform pg_advisory_xact_lock(hashtext('fixed_assets:' || inv.client_id::text));
      insert into public.fixed_assets (client_id, number, source, document_id, invoice_id, description, asset_account_id, accum_account_id, acquired_on, cost, input_vat)
      values (
        inv.client_id, coalesce((select max(number) from public.fixed_assets where client_id = inv.client_id), 0) + 1, 'books',
        -- One asset per document, as before: the document only when no other asset holds it.
        case when inv.document_id is not null and not exists (select 1 from public.fixed_assets where document_id = inv.document_id) then inv.document_id end,
        inv.id,
        coalesce(nullif(btrim(concat_ws(' · ', inv.party_name, inv.reference)), ''), (select name from public.ledger_accounts where id = x.account_id)),
        x.account_id, private.accum_account_for(x.account_id), inv.issue_date, x.cost, x.vat
      );
    end if;
  end loop;
end;
$$;
revoke execute on function private.sync_invoice_assets(uuid) from public, anon, authenticated;

create or replace function private.sync_invoice_assets_on_line() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sync_invoice_assets(case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end);
  return null;
end;
$$;

create or replace function private.sync_invoice_assets_on_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sync_invoice_assets(new.id);
  return null;
end;
$$;

create trigger sync_fixed_assets after insert or update or delete on public.book_invoice_lines
  for each row execute function private.sync_invoice_assets_on_line();
create trigger sync_fixed_assets after update of voided_at, issue_date, party_name, reference on public.book_invoices
  for each row execute function private.sync_invoice_assets_on_invoice();
