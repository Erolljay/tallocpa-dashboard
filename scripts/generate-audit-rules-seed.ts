/**
 * Prints the seed for public.audit_rules from docs/bir-audit-rules/ (the cards' frontmatter
 * and body, and the README table's date, status and summary columns). Used to write
 * migration 20270116000002_audit_rules.sql; supabase/tests/audit-rules.test.ts checks
 * the seeded rows still match the files.
 *
 *   pnpm tsx scripts/generate-audit-rules-seed.ts > /tmp/seed.sql
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { cardKey, parseCard } from "../src/lib/audit/cards";
import { readmeRows } from "../src/lib/audit/readme";

const dir = path.resolve(import.meta.dirname, "../docs/bir-audit-rules");
const rows = readmeRows(readFileSync(path.join(dir, "README.md"), "utf8"));

/** Dollar-quoted, with a tag the text does not contain. */
function q(s: string): string {
  let tag = "c";
  while (s.includes(`$${tag}$`)) tag += "c";
  return `$${tag}$${s}$${tag}$`;
}
const arr = (xs: string[]) => (xs.length ? `array[${xs.map(q).join(", ")}]` : "'{}'::text[]");

const values = rows.map((r, i) => {
  const c = parseCard(readFileSync(path.join(dir, r.file), "utf8"));
  const key = cardKey(r.file);
  const approvedAt = c.approval === "approved" ? "'2026-11-30 00:00:00+08'" : "null";
  return `  (${[
    q(key), q(c.issuance), q(c.title), q(c.dateIssued), q(r.date), q(c.effectivity), q(c.status), q(r.status), arr(c.supersedes),
    q(c.officialSource), q(c.verifiedAgainst), `'${c.verification}'`, `'${c.approval}'`, approvedAt, q(c.approvalNote),
    q(r.summary), q(c.body), `'${c.researchedOn}'`, String((i + 1) * 10),
  ].join(",\n    ")})`;
});

process.stdout.write(
  `insert into public.audit_rules (key, issuance, title, date_issued, date_label, effectivity, status, status_label, supersedes, official_source, verified_against, verification, approval, approved_at, approval_note, summary, body_md, researched_on, sort_order) values\n${values.join(",\n")};\n`,
);
