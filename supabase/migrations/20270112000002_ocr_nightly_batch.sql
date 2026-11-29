-- OCR in a nightly batch (Owner's request, 29 November 2026).
--
-- Gemini's Batch API reads for about half the price of instant calls, with results
-- within 24 hours. Most client uploads can wait for the morning, so:
--
--   * a client's own upload (portal, upload link, Telegram) waits in ocr_queue and is
--     read in the night's batch: sent at 11 PM, collected from 5 AM (lib/ocr/batch.ts,
--     /api/cron/ocr-batch);
--   * it is read at once instead during the cutoff days, the 1st to the 10th of the month
--     (ocr_settings.instant_until_day), when the month's books and returns are finished;
--     a client whose own document cutoff is later keeps that longer window;
--   * staff uploads, "Read again" and changing a document's kind are always read at once;
--   * the Owner can switch the batch off (ocr_settings.nightly_batch): everything is read
--     at once again.
--
-- A batch that fails, expires or is cancelled hands its documents back to the instant
-- reader; a document still waiting after 36 hours is read by the nightly safety net.
-- These tables are internal: staff may read them, AI employees have no policy.

create table public.ocr_settings (
  id boolean primary key default true check (id),
  nightly_batch boolean not null default true,
  -- Client uploads are read at once from the 1st to this day of the month.
  instant_until_day smallint not null default 10 check (instant_until_day between 1 and 28),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
insert into public.ocr_settings (id) values (true);

-- One Gemini batch: what was sent and where it stands.
create table public.ocr_batches (
  name text primary key check (name ~ '^batches/[^/]+$'),
  model text not null,
  documents int not null check (documents > 0),
  state text not null default 'pending' check (state in ('pending', 'running', 'succeeded', 'failed', 'applied')),
  detail text,
  submitted_at timestamptz not null default now(),
  checked_at timestamptz,
  finished_at timestamptz
);

-- Documents waiting for the night's batch. batch_name is set once sent; kind is how the
-- file was asked to be read (one document, or a list from a bundled PDF).
create table public.ocr_queue (
  document_id uuid primary key references public.documents (id) on delete cascade,
  queued_at timestamptz not null default now(),
  batch_name text references public.ocr_batches (name) on delete set null,
  kind text check (kind in ('single', 'many')),
  submitted_at timestamptz
);
create index ocr_queue_batch_idx on public.ocr_queue (batch_name);

alter table public.ocr_settings enable row level security;
alter table public.ocr_batches enable row level security;
alter table public.ocr_queue enable row level security;

create policy ocr_settings_read on public.ocr_settings for select to authenticated using (private.is_staff());
create policy ocr_settings_owner on public.ocr_settings for update to authenticated
  using (private.is_owner()) with check (private.is_owner());
create policy ocr_batches_read on public.ocr_batches for select to authenticated using (private.is_owner());
create policy ocr_queue_read on public.ocr_queue for select to authenticated using (
  private.is_staff() and exists (select 1 from public.documents d where d.id = document_id and private.can_access_client(d.client_id))
);

-- Who changed the setting, and when.
create or replace function private.ocr_settings_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
create trigger stamp before update on public.ocr_settings for each row execute function private.ocr_settings_stamp();
create trigger audit after update on public.ocr_settings for each row execute function private.audit();
