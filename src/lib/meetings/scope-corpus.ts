/** Test texts for the scope rule, shared by src/lib/meetings/scope.test.ts and supabase/tests/meetings.test.ts. */

/** Texts the scope rule must flag, with the terms found.  */
export const FLAGGED: [string, string[]][] = [
  ["The court approved the sale of the warehouse.", ["court"]],
  ["Hearing at the Regional Trial Court on Monday", ["court"]],
  ["Talk to the court-appointed receiver about the payroll", ["court", "receiver"]],
  ["The company is under receivership since June.", ["receivership"]],
  ["Draft the rehabilitation plan figures for the creditors", ["rehabilitation"]],
  ["Corporate rehabilitation petition filed in 2025", ["rehabilitation"]],
  ["The client is under rehabilitation.", ["rehabilitation"]],
  ["The liquidator asked for the 2025 trial balance", ["liquidator"]],
  ["Voluntary liquidation of the partnership", ["liquidation"]],
  ["They are in liquidation now", ["liquidation"]],
  ["Petition for liquidation was granted", ["liquidation"]],
  ["Meeting with the Creditors' Committee", ["creditors' committee"]],
  ["creditors committee wants monthly reports", ["creditors' committee"]],
  ["Copy of the committee of creditors minutes", ["creditors' committee"]],
  ["A Stay Order was issued", ["stay order"]],
  ["The stay or suspension order covers all claims", ["stay order"]],
  ["Commencement Order dated 1 Nov", ["commencement order"]],
  ["Filed under FRIA last year", ["FRIA"]],
  ["The owner says the company is insolvent", ["insolvency"]],
  ["He went bankrupt in 2019", ["bankruptcy"]],
  ["Protest at the COURT OF TAX APPEALS", ["court"]],
];

/** Everyday words the rule deliberately does not flag. */
export const NOT_FLAGGED: string[] = [
  "Thanks for the courtesy call.",
  "Their store faces the courtyard.",
  "Courtney sends the receipts every Friday.",
  "Follow up the receivables aging and the documents received.",
  "Liquidation of cash advances is due on the 5th.",
  "Please liquidate the petty cash fund.",
  "The road rehabilitation project with DPWH starts in January.",
  "Rehabilitation of the old building is capitalised.",
  "Their new branch is in the SM food court.",
  "Stay with eFPS; order the new ORs from the printer.",
  "Committee meeting of the homeowners association.",
  "",
];
