# Automatic approval of routine documents

The Owner's rule (27 December 2026): when the Document Clerk is more than 95% sure of a sales invoice or purchase receipt, it is approved and booked on its own, account title included. Staff handle only the exceptions. Returns, statements, payments and anything sent to a client stay with people.

**Off until the Owner switches it on**, in Settings → AI Employees → Document Clerk → Automatic approval.

| Mode | What happens |
|---|---|
| Off | Nothing is checked or recorded. Staff approve and post every document. |
| Watch only | Each new suggestion is checked, and what *would* have been booked is recorded. It books nothing. What staff then approve is compared with it. |
| On | A document that passes is approved and booked at once, but only while the record proves the rule right more than 95% of the time. Until then, and whenever the record slips, it only watches. |

## Who approves

The Document Clerk still cannot approve, post or change anything: it saves a suggestion, as before. The **rule** decides. It is code the Owner switched on, run by the app's own service login after a suggestion is saved (`src/app/api/mcp/[ai]/route.ts`), or when the Owner presses "Check waiting documents now".

A booked document names no approver or poster (`approved_by` and `posted_by` are empty). Its page says it was booked automatically, why, and when, and `auto_approvals` keeps what was booked. Every change is in the audit log.

## What passes

A document goes to staff unless **all** of these hold.

- **The reading** (`src/lib/documents/auto-approve.ts`): each figure was read with at least 95% confidence, every check on the review page passes, nothing the Books or the BIR lists need is missing, and a VAT client's document shows its VAT breakdown.
- **The suggestion**: open, with an account title, and no other type, month, duplicate or return suggested.
- **The supplier or customer** (`private.auto_approval_check`): known by TIN, the name read agrees with it, and people approved at least 3 of its documents for this client. The last 12 were all booked the same way: account title, tax code, cash or charge, cash account and purchase category. The suggested account title is that one.
- **The amount**: between half the smallest and one and a half times the largest of those documents, with no tax withheld, discount or other deduction.
- **The month**: open, inside the books, not late or prior-year (books being caught up have no late documents), and not filed.
- **Not a possible duplicate**, and not one staff took back before.

The name, address, terms, cash account and purchase category booked come from what people approved before, never from the reading. The figures are the reading's own; the rule corrects nothing. The database makes its checks again at the moment it books, and the Books apply the month lock again. If anything refuses, the document stays with staff.

## What proves "more than 95%"

The reading's own confidence is not an accuracy, so it is only one of the checks. The proof is the rule's own record: each pass compared with what a person decided.

- **Right:** staff approved the same figures, account title, tax code, terms and cash account; or staff checked a booked one and it was right.
- **Wrong:** staff changed any of those, returned the document, or took a booked one back.

Each document counts once, however often the clerk suggests on it, so an AI employee cannot fill the record by repeating itself.

It is proven when a record this good would come up 5% of the time or less if the rule were wrong 1 time in 20. That takes 59 right with none wrong, 93 with one wrong, or 124 with two (`private.auto_approval_proven`). One in five booked documents is put aside for a person to check, so the record keeps growing after it is on.

Changing a check to let more through starts a new record: raise `private.auto_approval_rule_version()`.

A document that passed while the rule was only watching stays with staff. It is not booked later.

## The AI rating column

Inbox → Pending, inside a client, has an **AI rating** on every waiting document, whether the switch is off, watching or on. It only looks (`public.auto_approval_ratings`): it decides, records and books nothing.

- **Would pass** or **Needs staff** is what the rule would do now. Go by this.
- **Read N% clear** is the least clear of the figures the rule books, as the reading rated itself. It is not how likely the entry is right, and not the 95% above.
- **The reason**, the one to settle first in front.

## Undo

- **One document:** "Take back" on its page, with a reason. Staff assigned to the client or the Owner can do it. Its entries are voided, it returns to the Inbox, and the rule never decides it again. As for any approved document, this is refused once the month's return is filed.
- **The rule:** choose Off. It stops at once; what it already booked stays booked.

## Written rules this changes

These say today that people approve or post everything. They change only if the Owner says so, when the rule is switched to On. Watch only changes none of them.

| Where | What it says |
|---|---|
| `AGENTS.md`, AI employees, first rule | Approving and posting "stay with people" |
| `docs/AI-WORKFORCE.md`, principles and hand-offs | AI prepares and never signs; the Document Clerk hands to the preparer; a draft becomes real only when a person accepts it |
| `src/lib/mcp/resources.ts`, house rule 1 | "You prepare; people decide." Still true for the clerk; needs a line naming the Owner's rule |
| `suggest_document_review` description and the suggestion panel | Nothing changes until a person acts |
| `docs/ai-desks/document-clerk` | "You suggest; people decide." The steps also need to always give the account title, and to leave out a type or month that does not change |

## Before switching it on

1. Watch only, until the record is proven.
2. Read the list at `/app/documents/automatic`: every "Staff changed" is a reason to tighten a check.
3. Update the written rules above.
4. Switch to On.
