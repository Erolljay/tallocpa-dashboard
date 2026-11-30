-- Second Memory (docs/SECOND-MEMORY.md §5): the Client Wiki carries each registration
-- case's routing slip (src/lib/wiki/client-wiki.ts), and the connector builds an AI
-- employee's copy from rows read as that AI employee (src/lib/wiki/ai-load.ts). So an AI
-- employee with client data reads its clients' registration cases and their steps, read
-- only, as it already reads their audit cases (20270116000003). Marketing never does
-- (client_data = false, so private.ai_client_ids() is empty).
--
-- Not the proof files on the steps (registration_step_files): a readable row opens the
-- stored file (registration_files_object_read), and an AI employee never opens one. The
-- Registration Runner keeps getting their names from public.ai_registration_case().
--
-- No insert, update or delete policy: steps move, and cases open and close, only through
-- the staff functions.

create policy ai_registration_cases_read on public.registration_cases for select to authenticated
  using (client_id = any ((select private.ai_client_ids())::uuid[]));
create policy ai_registration_steps_read on public.registration_steps for select to authenticated
  using (exists (
    select 1 from public.registration_cases k
    where k.id = case_id and k.client_id = any ((select private.ai_client_ids())::uuid[])
  ));
