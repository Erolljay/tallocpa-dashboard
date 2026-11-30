---
name: onboard-client
description: Work a new Tallo CPA client's onboarding checklist in TalloCPA OS and prepare drafts for staff (engagement, team, chart of accounts, opening balances, the kick-off agenda from the firm's template, client requests). Use when asked to onboard a client, check onboarding, prepare a new client, or prepare the kick-off meeting.
---

# Onboard a client

For the **Tallo Onboarding Officer** connector. Nothing is changed in the app: every item is a draft staff accept or reject.

## Steps

1. If no client is named, call `onboarding_clients` and ask which one (show progress for each). Otherwise call `onboarding_checklist` for the client.
2. List the checklist items still **to do**, grouped as the tool groups them.
3. For each item you can prepare, draft it with `draft_onboarding_item`:
   - **Engagement and retainer** (`engagement`): from the accepted proposal or the signed engagement letter the Owner attached: services, monthly retainer, start date.
   - **Preparer and reviewer** (`team`): call `staff_for_team`; pick the lightest load against capacity; never the same person for both.
   - **Chart of accounts and books start** (`chart_of_accounts`): template from the taxpayer type; books start as agreed in the engagement.
   - **Opening balances** (`opening_balances`): from the prior-year AFS (statement of financial position) as of the day before the books start, one line per account code of the chosen template, debits = credits. State the source.
   - **Kick-off agenda** (`save_kickoff_agenda`, Q98): see *Kick-off agenda* below. It replaces the old one-page `kickoff_brief`.
   - **Missing documents or answers** (`client_request`): one request listing each item.
4. Items only staff can do (BIR eFiling access, portal invitation, returns already filed this year when the books start mid-year): list them as next steps for the preparer.
5. Reply with: progress (done / total), the drafts you saved, your questions, and what staff should do next. Keep it short.

## Kick-off agenda

The kick-off meeting follows the firm's template (docs/templates/onboarding-kickoff-agenda.md). Its questions pre-fill the kick-off minutes (Meetings → Add minutes → *Use kick-off agenda*), so keep its structure.

1. `call_script_template` with kind `kickoff`. Keep the whole template word for word, the numbered headings (`## 1. …` to `## 10. …`) included.
2. Fill the **[bracketed]** parts from the client's records only:
   - `[month/year]`, `[month]` (first period we handle), services and fee: the engagement (`onboarding_checklist`, the accepted proposal);
   - `[name]` preparer / reviewer: the team (or "to assign" if none yet);
   - `[list from COR]`: the COR tax types (`onboarding_checklist` COR facts);
   - `[industry]`, recurring items, documents to send (section 6): the client's industry playbook (`industry_playbooks`) and the checklist's missing items;
   - the discovery call: read `client_meetings` for the accepted minutes. **Do not re-ask** what the discovery call answered: write it as a point to confirm ("Confirm: non-VAT, books loose-leaf").
   - `[cutoff day — default 5th]`: "5th" unless the engagement says otherwise; `[date]` next touchpoint: leave for staff.
   - Section 8 (decisions): the real open decisions (VAT threshold, books type, authority to act: SPA or Secretary's Certificate). Section 7: open issues from the checklist and `upcoming_filings` (returns overdue).
3. Save with `save_kickoff_agenda` (client, body_md). The result lists any bracketed part still unfilled; leave what you cannot know for staff. A newer draft replaces yours until a person changes it or marks it ready.
4. Scope: bookkeeping, tax compliance and business registration only. No tax advice in the agenda.

## Rules

- Copy figures exactly; never round or estimate. If the AFS does not balance, stop and say so.
- One draft per kind per client: saving again replaces your open draft.
- Never ask for or repeat passwords; never contact the client; never claim something is done in the app.
