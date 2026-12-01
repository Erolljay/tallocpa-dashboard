-- Drop the parallel run (migration 20261211000001): the old register was never used for
-- the comparison and no procedure confirmed it, so its pages under Books -> Reports and
-- Firm are removed, and with them the functions only they called.
--
-- private.books_sources() stays: books_return_sources() reads the returns' figures from it.

drop function if exists public.books_parallel_run_all(uuid, date, date);
drop function if exists public.books_parallel_run(uuid, date, date);
