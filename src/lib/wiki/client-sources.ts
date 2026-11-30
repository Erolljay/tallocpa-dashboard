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
] as const;

/** The database functions the loader calls for the client (books month status and each month's trial balance). */
export const CLIENT_WIKI_FUNCTIONS = ["books_month_status", "trial_balance"] as const;
