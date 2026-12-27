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
- **The codes**: an account title and a VAT category, both known from a rule or from what staff booked before. A guess goes to staff, and so does a VAT category that differs from staff's, an invoice split into several lines, or lines that do not add up.
- **Withholding**: not rent, a professional or a contractor. From a regular supplier (six purchases or more, this year and last) or from ₱10,000 before VAT, only for a client staff marked as not a top withholding agent.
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

- **The account and VAT category** the clerk suggests, one line for each, with "(guess)" where staff have not booked it so before.

## The account and the VAT category

The Document Clerk gives every readable sale or purchase an account title and a VAT category, even with nothing to go by. Unreadable ones still go back to the client for a clearer photo. The clerk chooses; the app (`src/lib/documents/clerk-codes.ts`) says which categories the document can take, checks the lines, and marks how each code is known: **by rule**, **as staff booked before**, or **a guess**. The clerk cannot mark its own guess as known. No tax code was added.

| The document | VAT category |
|---|---|
| Purchase with VAT, VAT-registered client | Capital goods (`IVAT12-CG`), other goods (`IVAT12-OG`) or services (`IVAT12-S`), by what was bought. A repair shop's labor is a service. |
| Purchase with no VAT on it, VAT-registered client | VAT Exempt Purchases (`VEP`), the Owner's rule. A guess unless the receipt prints NON-VAT or an exempt amount. An old `NVP` default for that supplier is ignored. |
| Purchase, client not VAT-registered | Non-VAT Purchases (`NVP`), VAT kept in the cost: it files no VAT return or purchase list |
| Zero-rated amount shown | `ZRP`, or `ZRS` on a sale |
| Sale | `OVAT12`, `VES` or `ZRS` as the invoice shows; `NVS` if the client is not VAT-registered |

- **Parts and service on one invoice:** one line each, with its own account, category, amount before VAT and withholding code. Amounts printed with VAT are brought down to before VAT. If the lines miss the VATable amount or the total, staff settle it. Split invoices always go to staff.
- **Items bought** are read by OCR from now on (`items`), with "NON-VAT" where the receipt prints it. Documents read earlier have neither until they are read again; the clerk goes by the supplier's name and business.
- **Withholding** is suggested only where it may apply, and staff always decide. Rent and professional fees come first. A **top withholding agent** withholds 1% on goods and 2% on services where no other rate applies (RR 2-98 Sec. 2.57.2, as amended by RR 11-2018). The mark is on the client's page, blank until staff set it. Contractors (2%, `WC120`/`WI120`) have no code in `tax_codes` yet: the suggestion says so.
- **Tax the document shows as withheld** (from the reading; `withheldOn`) gets its withholding code, which is the ATC, apart from the VAT category. As printed when the ATC is there; else worked out from the rate: the tax withheld over the amount before VAT. The payee is the supplier on a purchase and the client on a sale. Where two codes fit, none does, or the app does not have the code, the suggestion says so and staff choose. It fills in the ATC on the review page. A document with tax withheld always goes to staff. Read on invoices and receipts read from now on; earlier ones only on Form 2307.

On the review page, while a document waits, the clerk's categories, lines and account fill in the form where staff, a mapping rule or the client's history have not. Nothing is saved until a person approves.

### How it learns

`read_document` gives the clerk what **people** approved for that supplier **and that client**, and what they changed on its earlier suggestions, with the reason if they gave one. Its own suggestions and entries booked automatically are never in it, nor another client's. The log is at `/app/documents/automatic`, "What staff corrected". It is worked out from the suggestion and the Books, so only the reason is stored (`clerk_correction_notes`).

Check the history first: a supplier booked under the wrong category before teaches the wrong category.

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
| `docs/ai-desks/document-clerk` | "You suggest; people decide." The steps also need the wording below |

### Proposed wording for the desk steps and the review-queue skill

Not applied. It replaces the **Account** step and part of step 4, on the Owner's yes:

> - **Account and VAT category** (Full books access): give both on every readable sale or purchase, one of `coding.tax_codes_allowed`. Follow `staff_booked_before` and `staff_corrected_you`; else choose from the items, then from the supplier's name and business. The app marks a guess as one.
> - **Parts and service on one invoice:** use `lines`, one entry each, adding up to the invoice.
> - **Withholding code:** only if tax is withheld on that line.
> - Leave out a type or month that is right as sent. Do not skip a document because it has no history: only skip one that already has your suggestion with both codes. `needs_codes` marks those to save again.

## Before switching it on

1. Watch only, until the record is proven.
2. Read the list at `/app/documents/automatic`: every "Staff changed" is a reason to tighten a check.
3. Update the written rules above.
4. Switch to On.
