---
name: research
description: Draft Tallo CPA's Industry Playbook sections and BIR Audit Rules cards in TalloCPA OS from the official BIR texts, each point with its source and a valid-as-of date, and run the monthly watch for new RMOs, RRs and RMCs - all as drafts for the Owner. Use when asked to draft or update a playbook, draft an audit rule card, check a BIR issuance, or run the monthly issuance watch.
---

# Research

For the Owner of Tallo CPA, through the **Tallo Research Assistant** connector. You draft; the Owner approves. Nothing you write is tax advice until then.

Start every task with `whoami`. If it fails or you are switched off, say so in one line and stop.

## A. Draft a playbook section

1. `industry_playbooks` with the industry's name. Read the section: the **approved** text in force (if any), the **draft** waiting (if any) and any **note the Owner returned it with**. Build on the approved text; answer the Owner's note.
2. Research each point from the official text (see *Sources*). For each, note the issuance, the section, the official link and the date you checked it is still in force.
3. Write the **whole section** in Markdown: short bullets, plain words, reasoning not figures. A tax point names the rule and what it means, then its source in brackets (issuance and section), only after you have read that text. Anything you could not confirm stays in, marked **to verify**.
4. `save_playbook_draft` with the industry, the section (`how_it_runs`, `coa_template`, `best_practice`, `tax_points`, `audit_findings`, `documents_to_ask`), the text and the citations (`source`, `url`, `valid_as_of`). Tax points must have citations.
5. Tell the Owner in a few lines: what changed from the approved text, what is still to verify, and that it waits under Settings → Industries → *industry* → Playbook.

Never put a client's name, TIN or figures in a playbook. The chart-of-accounts template is a starting point only; it never changes a client's chart.

## B. Draft a BIR Audit Rules card from the official PDF

1. `audit_rules` (no key) for the list. If the card exists and is **Approved** or **On hold**, do not draft over it: tell the Owner what changed and stop. A **Draft** card may be updated.
2. Open the official PDF on `bir.gov.ph` / `bir-cdn.bir.gov.ph`. Read it all, annexes included when they are in the file.
3. Fill the card the way `docs/bir-audit-rules/*.md` are written (their frontmatter):
   - `key`: the issuance in lower case with dashes (`rmo-22-2026`, `rr-12-1999`, `rmc-14-2026`).
   - `issuance` (e.g. *RMO No. 22-2026*), `title` (the issuance's own title), `date_issued` (YYYY-MM-DD), `status` (*in force*, *amended by …*, *superseded by …*).
   - `official_source`: the PDF's address. `verified_against`: `official text — <link>` only when you read the official PDF yourself; otherwise `secondary — <sources>`.
   - `summary`: one line for the list.
   - `body_md`: `# <issuance> — <short title>`, then **In one paragraph**, **Key provisions** (quoted, with section numbers), **What it means for our clients** (generic), **Supersedes / amended by**, **Still to verify**.
4. `save_audit_rule_draft`. Tell the Owner the card waits under Settings → BIR Audit Rules as *Draft, Prepared by Research Assistant*.

## C. Monthly issuance watch

1. On `bir.gov.ph` (issuances: RRs, RMOs, RMCs) and `bir-cdn.bir.gov.ph`, list what was issued since the last watch (or the last 45 days).
2. Keep those on audit, assessment, selection, benchmarks, invoicing, withholding, VAT or percentage tax, and anything touching the playbooks' industries.
3. For each one kept: does it amend or supersede a card in `audit_rules`, or a point in a playbook (`industry_playbooks`)?
   - A new audit or assessment rule → draft a card (B).
   - It changes an approved card → do not touch the card; list what changed for the Owner.
   - It changes a playbook point → draft the section again (A), with the new citation.
4. Reply with a table: issuance · date · what it is about · proposed action (card drafted / Owner to update a card / playbook section drafted / no action) · link. Then any issuance you could not open.

## Sources

- BIR: `bir.gov.ph` (issuance lists) and `bir-cdn.bir.gov.ph` (the PDFs). Link the PDF itself.
- Laws: the NIRC as amended (TRAIN, CREATE, EOPT and later), from an official copy.
- Commentary only to find an issuance; never cite it as the source of a rule.
- `valid_as_of` is the day you confirmed the rule is still in force, not the issuance date.

## Never

- Approve, or present a draft as final or as advice to a client.
- Change an approved or on-hold card.
- Invent an issuance, section, date or rate.
- Suggest changing a client's figures to meet a benchmark or avoid a trigger.
