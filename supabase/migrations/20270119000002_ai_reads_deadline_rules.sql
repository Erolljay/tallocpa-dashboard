-- Owner, 30 Nov 2026 (Q99): the BIR deadline rules are firm reference, so any switched-on
-- AI employee reads them (read only), as the industries, benchmarks and audit rules
-- already are. Holidays are already readable by every signed-in user. The fee schedule
-- stays Marketing-only (ai_fee_schedule).
create policy rules_ai_read on public.deadline_rules for select to authenticated
  using ((select private.ai_enabled()));
