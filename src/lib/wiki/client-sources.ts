/**
 * The client tables and views the Client Wiki loader (client-load.ts) reads, each
 * filtered to one client and read with the caller's own session. supabase/tests/client-wiki.test.ts
 * checks that a staff member's session sees only the rows of the clients assigned to them;
 * client-load.test.ts checks the loader reads exactly these (plus the client row itself,
 * staff names, the branch and the firm's benchmark tables).
 */
export const CLIENT_WIKI_TABLES = [
  "client_registrations",
  "client_users",
  "staff_assignments",
  "engagements",
  "client_industries",
  "client_internal_profiles",
  "client_briefs",
  "client_brief_versions",
  "coa_mapping_rules",
  "obligations",
  "filing_instances",
  "filing_files",
  "payment_mail",
  "bir_mail",
  "client_requests",
  "meetings",
  "client_notes_timeline",
  "audit_cases",
  "audit_case_events",
  "call_scripts",
  "audit_risk_explanations",
  "registration_cases",
  "registration_steps",
  "registration_step_files",
  "sec_deadlines",
] as const;

/**
 * Sources with no client of their own, read for the client through a parent row: a
 * registration step belongs to the client of its case (read with .in("case_id", …) for the
 * client's cases). Maps each to SQL giving the row's client, for the row-level security tests.
 */
export const CLIENT_WIKI_VIA_PARENT: Partial<Record<(typeof CLIENT_WIKI_TABLES)[number], string>> = {
  registration_steps: "(select k.client_id from public.registration_cases k where k.id = case_id)",
};

/** The database functions the loader calls for the client (books month status and each month's trial balance). */
export const CLIENT_WIKI_FUNCTIONS = ["books_month_status", "trial_balance"] as const;
