# Rework: one flow from lead to year-end

| | |
|---|---|
| **Status** | Every area approved by the Owner, 25 November 2026. Week 1 (PR #51), Phases 1–2 (PR #53) and Phase 3 with Portal Billing and the Leads pipeline (PR #54) merged. Phase 4 (PR #55) merged. Phase 5 built: Year-end page with the Owner's closing entry, 1604-E from the year's QAP, final 2316s, the client's missing-2307 decision, Google Calendar team calendar and booking pages. The Google setup is done (26 Nov 2026); eSubmission has not been run live yet, and every DAT file goes through the BIR validation module first. |
| **Screens** | Clickable mockup per user (Owner, Reviewer, Preparer, Client), shared as a claude.ai artifact |
| **Amended** | 1 December 2026 (Owner): the Books close by the quarter from October 2026. Decisions 3a, 4a, 9a to 9c, 10a to 10c, 18a, 18b and 19b. |
| **Target** | Monthly work and the client portal live before 31 December 2026; year-end and the annual returns ready before their January deadlines |

## The flow

```
Lead → Prospect → Won → Onboarding → Client
                                       │
  Client sends (photo + OCR · Excel · email)
        → Inbox: Sales · Purchases & Expenses · Payroll · Other
        → approved into the Books (Manager.io style)
              Sales Invoice (+ Receipt if cash) · Purchase Invoice (+ Payment if cash) · Payslips
        → the monthly 0619-E and 1601-C are prepared while the month is open
        → the reviewer closes the quarter: its three months lock at once
        → the quarterly returns appear, built from the tax codes on the invoices
        → Prepared → Reviewed → Client approved → Owner approved (payment verified) → Filed & paid
        → eSubmission of the DAT attachments; the BIR's validation report is attached
        → the client sees it all in the portal
```

The flow as amended on 1 December 2026 (decisions 9a and 10a). For months before October 2026 the reviewer locks each month and every return waits for its months (decisions 9 and 10).

## Decisions (Owner, 25 November 2026)

### Intake and Inbox
1. Four streams: **Sales, Purchases & Expenses** (one stream, as on the SLP), **Payroll**, **Other**.
2. Payroll comes in the client's own format (Excel, PDF or a photo). Staff copy it into the Tallo template and load it. The portal has no payroll register upload or template download (Owner, 25 November 2026).
3. The monthly cutoff and "I've sent everything" stay.
3a. **Two cutoffs (Owner, 1 December 2026; migration 20270122000004):** the monthly cutoff (default the 5th) stays as a soft reminder for every document, and is the **required** date for **payroll and purchases with withholding tax**, every month, including the month after the quarter ends: the monthly returns need them. A quarter's documents are due on the **10th of the month after the quarter**.
4. Approving a document posts it to the Books as the entry chosen on the row: a cash sale is a Sales Invoice **and** its Receipt; a sale on account is a Sales Invoice only, and its balance waits under the Customer; purchases the same with Purchase Invoices and Payments; a customer's 2307 is the CWT line of its Receipt.
4a. **Staff Inbox by client (Owner, 1 December 2026):** clients with documents waiting are listed apart from those with none, each with what waits by quarter and how much of it the monthly returns need (payroll, and purchases with withholding tax).

### Books (Manager.io style, staff only)
5. **No registers.** Modules: Summary, Bank and Cash Accounts, Receipts, Payments, Customers, Sales Invoices, Suppliers, Purchase Invoices, Employees, Payslips, Journal Entries, Reports, Settings. Lists with Edit / View, a totals row, and status (Paid in full, Overdue, Due in).
6. **Tax codes go only on Sales Invoices and Purchase Invoices.** Receipts and Payments only move cash (Dr Cash, Cr AR; Dr AP, Cr Cash). View shows the Manager-style Transaction Journal.
7. Tax codes: Output VAT 12%, VAT Exempt Sales, Zero-Rated Sales, Input VAT 12% (Capital Goods / Other Goods / Services), VAT Exempt Purchases, Zero-Rated Purchases, **NVS – Non-VAT Sales** and **NVP – Non-VAT Purchases** for non-VAT clients (percentage tax or 8%; every line is coded), **ND – Non-deductible expense** (penalties, surcharges, fines, unsupported expenses: in the books, added back for income tax, on no VAT return or list), **NR – No invoice, not reported (deductible)** for purchases and expenses with no invoice (fish, produce, small sellers: in the income statement and deducted for income tax, on no BIR list or return, supported by the photo or voucher), WC/WI withholding codes, WV010/WV020. A withholding code on a Purchase Invoice is EWT (0619-E, 1601-EQ, QAP, 2307 issued); on a Sales Invoice it is CWT (SAWT, 2307 received).
8. Reports: Balance Sheet, Profit and Loss, Trial Balance, General Ledger, **SLS per customer, SLP per supplier** (Excel and DAT), and the **loose-leaf books** (Sales, Purchase, Cash Receipts, Cash Disbursements and General Journals, General Ledger) in BIR format, monthly and bound for the year.
9. **The reviewer locks a month.** The preparer asks once the month's Inbox is clear. To unlock, the reviewer asks with a reason and the **Owner or the acting approver** unlocks; the Owner and the acting approver in office can also unlock directly, with a reason. Unlocking a month whose return was filed flags it for an **amended return**. **From October 2026 the Books close by the quarter (9a); this month lock stays for the months before.**
9a. **The reviewer closes a quarter (Owner, 1 December 2026; migrations 20270122000001 and 20270122000002).** The Books are closed and locked by the **quarter of each client's taxable year**, starting with October to December 2026 (`clients.quarterly_from`; a month of that quarter already locked stays locked). Earlier months keep the month lock, and catch-up accounting is unchanged. The client's cutoff for the quarter is the **10th** of the month after it; the firm aims to close by the **15th**. A person closes: the preparer asks once the checklist is done, and the client's **reviewer or the Owner** closes. Quarters close in order. Closing locks the three months at once. Unlocking is unchanged and by the month; unlocking one month reopens the quarter.
9b. **Quarter-close checklist:** Inbox clear (the app sees it), bank reconciliation, tie-outs, review notes, depreciation, accruals and prepayments, inventory and cost of sales, 2307s received. A step can be marked "does not apply".
9c. **A document dated in a closed quarter (Owner, 1 December 2026; migrations 20270122000003 and 20270122000004):** the portal accepts it and says the quarter is closed. Staff decide: reopen (unlock request, approved by the Owner or the acting approver in office) or record it in the open quarter with "move to a later period". The reason is required, and "Client's decision to defer" is a standard choice. There is no preset by document type: many clients ask to defer when the tax is high, so it is the Owner's call. A late document with no withholding tax whose quarter is still open is booked in its own month.

### Returns
10. **A return appears only when the Books for its whole period are locked** (all three months for a quarterly return). Filings lists "Books still open" with the nearest BIR date, so no deadline is lost. **From October 2026 this holds for the quarterly returns only (10a).**
10a. **Monthly returns do not wait for a lock (Owner, 1 December 2026; migration 20270122000003).** The **0619-E** is prepared once no purchase of its month waits in the Inbox; the **1601-C** once the month's payroll is loaded and posted. The quarterly returns (2550Q, 2551Q, 1701Q/1702Q, 1601-EQ) need the quarter closed. A filed monthly return **locks only its own kind for its month**: purchases with EWT (0619-E) or payroll (1601-C). Everything else in the month stays open until the quarter is closed. `filing_items` records what the return was worked out from when its worksheet is saved; if the Books change afterwards, the return cannot move on until the worksheet is worked out again (confirmed by the Owner). For a client whose taxable year does not end in March, June, September or December, the calendar-quarter 1601-EQ works like the monthly returns: it locks only what it declares.
10b. **Late purchase with EWT for a filed month:** the preset is to carry it to the next open month ("move to a later period"; the original date stays on record). The alternative is to amend the return. An amendment of a monthly return reopens only what that return locks, not the month.
10c. **Late payroll for a filed 1601-C month (migrations 20270122000007 and 20270122000008):** if the client sent it late, it is loaded in a later month of the same calendar year as its own run ("Late payroll of October"), with a required reason; SSS, PhilHealth and Pag-IBIG stay with the month the pay belongs to. If the error was the firm's, the 1601-C is amended. It is never carried across the calendar year: a late December payroll means an amended 1601-C.
11. Worksheets:
    - **2550Q:** SLS, SLP, SAWT – VAT (WV010/WV020), carry-over from the previous return.
    - **0619-E:** the month's QAP.
    - **1601-EQ:** the quarter's QAP, less months 1 and 2 taken from the 0619-E returns once filed and paid.
    - **1601-C:** the month's list of employees (from the payslips) as the worksheet's supporting schedule; no attachment goes to the BIR. The annual **alphalist DAT** (Schedules 1 and 2, ported from taxify) goes with the **1604-C** in Phase 5.
    - **1702Q:** income statement year to date, the client's income tax method (**OSD, itemized, or 8% for individuals on the 1701Q**, set per client), SAWT, prior payments and carry-over. RCIT vs MCIT.
12. Missing 2307: the CWT is **claimed and followed up**; whether to keep claiming at year end is **the client's decision**, asked on the portal.
13. Sign-off: **Prepared → Reviewed → Client approved → Owner approved → Filed & paid.** Nil returns skip client approval. The Owner approves once the client's payment **for that return's own item** is verified.
14. **Filed & paid:** staff attach **one scanned copy** (return, proof of payment, attachments) on the return; it shows in the client's portal.
15. **eSubmission:** after the Owner's approval, **the app sends** the DAT attachments (SLS, SLP, SAWT, QAP, alphalists) from **attachments@tallocpa.com** to esubmission@bir.gov.ph and attaches the BIR's **validation report** from the reply in that mailbox. Errors: fix and resend. A return with attachments is complete only with its validation report. tallocpa.com is on Google Workspace, so one internal Google app covers Gmail and Calendar with no Google review.
15a. **Tax codes per uploaded document:** OCR suggests the tax code(s) from the VAT figures and the withholding code from the ATC; the Inbox row shows them beside the account title; what staff confirm becomes that customer's or supplier's default for the client. A document with VATable and exempt amounts becomes two lines.
15b. **Paying the client's dues (client's books):** when the Owner verifies the client's payment, the app records a Payment in the cash disbursements journal, dated the day the client paid: Dr EWT payable / Withholding tax – compensation payable / SSS, PhilHealth, Pag-IBIG payable / VAT payable, Cr Cash. **No clearing account.** VAT is first closed when the 2550Q is filed: Dr Output VAT, Cr Input VAT, Cr Creditable VAT withheld (WV), Cr VAT payable; an excess stays as Input VAT carried over.

### Collections and the portal
16. The statement carries the retainer and each return and contribution as its own item. The **Owner ticks which items a verified payment pays**; the rest stay open and the client can keep paying until settled. Verified tax and contribution money is **cash for remittance** until remitted.
16a. **Ticking (Owner, 25 November 2026):** the Owner can tick any open item on any of the client's statements, not only the statement paid. Leftover credit still pays the oldest open item at the next billing, so it can later pay an item left unticked; those show as "Later, from the credit".
16b. **Cash for remittance:** a tax item is remitted when its return is Filed & paid. A client's payment that arrives after the return was filed is not held: the firm advanced the tax, and the payment reimburses the firm (the item stays open on the statement until then). Only the Owner marks a contribution remitted, and may do so before the client pays when the firm advances it.
16c. **The Owner runs billing (Owner, 25 November 2026):** nothing is billed automatically; billing days no longer issue statements. A return's tax is billable once the **client approves** it, or **two days before its BIR deadline** if still only reviewed, whichever comes first; nil returns never. Collections lists **Ready to bill** per client (returns with "Client approved" or "Due in N days", unbilled contributions and charges, the month's retainer from the 1st) with **Run billing** per client or for all; the retainer goes on the same statement. Home shows the Owner how many clients are ready.
    **Staff bill their own clients (Owner, 9 December 2026; 20270130000001):** a **Billing** module in Settings → Staff access, at No access until the Owner opens it for a role or a person. With Edit, a Reviewer or Staff member bills **the clients assigned to them**: Ready to bill, New Bill / Add a Fee or Charge, Run Billing for one client, and the statement's share link to send. With View they only read. Either way they see those clients' statements, items and payments, read only. Recording and voiding payments, verifying proofs, credit, waivers, late-submission surcharges, contribution remittances, cash for remittance and "Run Billing for All Ready" stay the Owner's. Billing sits in the sidebar under **Clients** (no longer under Firm).
    **Retainer in advance or in arrears, per client (Owner, 9 December 2026; 20270130000003):** each client's Engagements card has **Retainer billed: In advance / In arrears** (Owner only). In advance, a month's retainer is ready to bill from the 1st of that month; in arrears, from the 1st of the next month (January's retainer is billed in February). Every client existing on 9 December 2026 is in arrears; new clients start in advance. A run still bills every earlier unbilled month, each as its own item.
    **View sends the link; tax not billed is flagged (Owner, 9 December 2026; 20270130000002):** staff with Billing **View** may also copy or renew the statement's share link and send it to the client, so the Owner can run billing and staff send. Billing and Home show **Tax not billed**: a return approved or filed (e.g. a tax the firm advanced), or due within a day, whose tax is not on a statement. The nightly job tells the Owner once per such return (notification "tax_unbilled"). Billing twice is safe: a later run in the same month adds only what is new to the month's statement.
    **No retainer month is lost (Owner, 25 November 2026; 20261209000001):** every month from the engagement's start through the billing month with a retainer above zero and no retainer due yet is in Ready to bill (earlier months marked "Not billed"), and a run bills all of them, each its own due with its own month; billed or waived months, months outside the engagement's start and end, and future months are never billed.
17. Portal Billing: the client **chooses a bank or e-wallet and sees only its QR**, uploads the proof; each payment shows **Pending verification → Verified** (with the items it paid) or **Rejected** (with the reason). Previous statements are listed.
18. Portal Home: progress of the month, to-do, financial position and a 6-month chart, dues, the client's team with Book a meeting.
18a. **The client works in one open quarter (Owner, 1 December 2026; migration 20270122000004; upload link and Telegram: 20270122000010).** It moves on when the firm closes it. Home shows the quarter with its three months as a checklist, in place of the progress of the month. The upload month is chosen inside that quarter; a later month is received and held for the next quarter; a month of a closed quarter is received for the firm to decide (9c).
18b. **Estimate cards on Home (migrations 20270122000005 and 20270122000009):** for the open quarter, VAT (output less input) or percentage tax, and each month's withholding on purchases and on payroll, marked **Estimate** until the quarter is closed. Income tax shows **net income for the year to date only, with no tax figure**; it is off by default and the Owner switches it on per client.
19. Portal Reports: financial statements; **filed returns per year per tax type, one link to the scanned copy**; **2307 per supplier, per transaction, month or quarter**; **2316 per employee per year**; the loose-leaf books. No payroll or BIR-list sections.
19a. **Statements after the client's approval (Owner, option b):** each month stands on its own returns: a closed month's financial statements show in the portal once every monthly or quarterly return covering **that month** is Client approved or later (a nil return once past that step); an unapproved earlier month does not hold later months, although statements read the year to date. A month no return covers shows on the lock alone. A **quarter** shows when its three months show; the **year** when its twelve months show **and its annual income tax return** (1701, 1701A, 1702-RT/EX/MX) is Client approved or later. Other annual returns (1604-C, 1604-E, inventory list) hold nothing. **The latest return of a period decides:** once an amended return is started for an obligation and period, the original's approval no longer counts and the period's statements are hidden again until the client approves the amended return (the books of that period were corrected; the client sees the corrected statements together with the amended return). The portal says "Corrected — waiting for your approval of the amended *form* for *period*" with the link to the return. Corrections stay in the original return's period (unlocking and amending are unchanged). An approval sent back (kick-back, unlock) no longer counts. Staff see everything; the loose-leaf books, 2307s and Home keep the lock-only rule (migrations 20261207000001 and 20261207000002). **From October 2026 see 19b.**
19b. **Statements by the quarter (Owner, 1 December 2026; migrations 20270122000005 and 20270122000006).** A quarterly income statement shows each month, the quarter and the year to date; the financial position is as of the quarter end. The client sees the **open quarter's** statements and books as they stand, marked **Provisional**: posted entries only, with the number of documents still being processed. A **closed quarter's** statements show once the client approved its quarterly returns; the monthly 0619-E and 1601-C hold nothing. "Final" is for the year-end statements only. The rest of 19a (the latest return decides, amended returns, the year) is unchanged.

19c. **Portal lock for past due bills (Owner, 26 December 2026; migration 20270210000001).** While a bill is past due, the portal holds the filed returns' copies and the finished statements, in the database (row-level security, storage policies, `portal_trial_balance`, `portal_trial_balance_live`) as well as on the page. *Past due*: an open item on a statement whose own due date and whose statement's due date have both passed, less unused credit. The lock is worked out on every read, so verifying, recording, waiving or voiding a payment takes effect at once; a proof of payment alone does not open it. The client still sees that a return was filed, its reference number, the bill and a link to ask for a copy: filed returns are records the taxpayer must keep (NIRC Sec. 235 as amended by RA 11976; RR 7-2024, Sec. 4(A)). In a locked portal the provisional statements show the open quarter's column alone, with the income of the earlier periods as one total so the balance sheet balances. Two switches on the brand (`portal_lock_filed_returns`, `portal_lock_statements`), both off by default; `portal_lock_openings` holds the Owner's exception for one client.

### Firm, leads, calendar, year-end
20. Leads pipeline: **Lead → Prospect → Won → Onboarding | Lost** (with a reason). **The Owner assigns a reviewer**, who holds the **discovery call** and writes its notes; quote and proposal follow. When won, the client's preparer and reviewer are picked separately at onboarding.
21. **Onboarding keeps the full checklist** (14 items in 6 groups: engagement, registration, client access, books, payroll, kickoff). The **website inquiry answers** become the lead's notes, and with the discovery-call notes and **every onboarding answer and note** they land in the client's **Notes** on the Overview.
22. **Team calendar** for all staff from each person's **Google Calendar** (personal events as Busy, Tallo events in full) and a public **booking page** that offers the assigned reviewer's free times and books the call with a Meet link.
23. Year-end: close the books (December locked, adjustments, bank reconciliation, trial balance, **closing entry by the Owner**), annual payroll (13th month, annualization, 2316), annual returns (1604-C and 1604-E with eSubmission, inventory list, loose-leaf binding, AFS, 1702-RT), and the client's decisions.
24. The sidebar collapses to icons.

## Navigation

| Sidebar | Holds |
|---|---|
| Home | Overview · My work · Team calendar |
| Clients | Clients · Contacts · Customers & suppliers · Requests; each client: Overview · Inbox · Books · Returns · Year-end. Below it: Books · Returns · Year-end · Billing |
| Inbox | Waiting for approval, by stream · Month status. From 1 December 2026: clients with documents waiting apart from those with none, with what waits by quarter (4a) |
| Filings | By due date: overdue, this week, later; books still open (quarterly returns only from October 2026, 10a) |
| Registrations | Business registration cases: registrations, renewals, updates, closures (its own place since 9 December 2026, Owner's decision) |
| Firm (Owner; reviewers see their leads) | Leads · Collections · Staff · Scores · Settings |

## What changes underneath

| Area | Today | Rework |
|---|---|---|
| Approved documents | `register_lines`, then a suggested journal entry | Books transactions: `sales_invoices`, `receipts`, `purchase_invoices`, `payments` (with lines and tax codes), posting to the existing `journal_entries` / `journal_lines`; AR/AP from the existing `open_items` by party |
| Tax codes | Implied by document fields (VAT status, SLP category, ATC) | A `tax_codes` table with rate and the form lines each feeds; one code per invoice line |
| Month lock | Automatic when a return covering the month is filed | Locked by the reviewer; unlock request and Owner/acting-approver unlock; amended-return flag |
| Returns | Worksheets read the register and documents | Worksheets read the invoices by tax code, for locked periods only |
| Sign-off | 7 steps | 5 steps; nil skips client approval; payment check per item; filed copy; eSubmission step |
| Payroll | Payroll entries per run | Payslips per employee per pay period in the Books, from the Tallo template |
| Collections | Payment applied oldest item first | Owner ticks the items; cash for remittance; channel QR; payment statuses |
| Google | — | Calendar (free/busy, events with Meet) per staff member; Gmail of the firm's mailbox for eSubmission |

Quarterly close (Owner, 1 December 2026), from each client's `quarterly_from`:

| Area | Rework as first built | Quarterly close |
|---|---|---|
| Lock | `books_month_locks`, one month at a time, by the reviewer | The reviewer or the Owner closes a quarter: `books_quarter_closes` records it and its three months are locked in `books_month_locks` in one step; `quarter_close_checks` holds the checklist (20270122000002) |
| Monthly returns | Appear when the month is locked; a filed return locks the month | Prepared while the month is open; a filed 0619-E or 1601-C locks only its purchases with EWT or its payroll; `filing_items` keeps what it declared (20270122000003) |
| Quarterly returns | Appear when their three months are locked | Appear when the quarter is closed |
| Late payroll | Waits for an amendment | Carried to a later month of the same calendar year: `payroll_entries.carried_from` and `carried_reason` (20270122000007, 20270122000008) |
| Portal | The open month; statements of locked months after the client's approval | The open quarter (`client_open_quarter`, 20270122000004); provisional statements and books (`portal_trial_balance_live`, 20270122000005, 20270122000006); estimate cards (`portal_tax_estimates`; `clients.portal_net_income_card`, 20270122000009) |

AI employees read `books_quarter_closes` and `quarter_close_checks` with the client's records and `filing_items` with the Books at Full access. Read-only.

Existing data moves across in a migration: every approved document and register line becomes its invoice (and receipt or payment), keeping its account title and figures; filed months stay locked. Reports run old and new side by side until they agree to the centavo.

## Build plan

| Phase | Dates | Scope |
|---|---|---|
| 0 · Week 1 | Merged Nov 25 | Five-place sidebar, Inbox by stream, payroll intake (PR #51). |
| 1 · Books | Nov 26 – Dec 6 · database built Nov 25 | Tax codes; Sales Invoices, Receipts, Purchase Invoices, Payments with AR/AP per party; Inbox approval posts to the Books; Manager-style modules, lists, Transaction Journal view, Summary; migration from the register; collapsible sidebar |
| 2 · Lock and payroll | Dec 7 – Dec 13 | Payslips in the Books; reviewer lock, unlock requests, amended-return flag; returns appear only for locked periods; Filings by due date with books still open |
| 3 · Returns | Dec 14 – Dec 20 | Worksheets (2550Q, 0619-E, 1601-EQ, 1601-C, 1702Q) from tax codes; SLS/SLP/SAWT/QAP DAT; income tax method per client; 5-step sign-off with per-item payment check; filed copy; eSubmission through the firm's Gmail with the validation report |
| 4 · Collections and portal | Dec 21 – Dec 31 | Items ticked on verification, cash for remittance, payment statuses; portal Home, Upload, Reports (filed returns, 2307 and 2316 generators, loose-leaf books), Billing (channel QR, previous statements) |
| 5 · Year-end, leads, calendar | Built Nov 25 (leads in PR #54) | Year-end page and closing entry, 1604-C/1604-E with eSubmission, 2316 final; Leads pipeline with discovery calls; inquiry, discovery-call and onboarding answers into client Notes; Google Calendar team calendar and booking page |

### What depends on Phase 3

| Part | Needs Phase 3 | Why |
|---|---|---|
| Collections: items ticked on verification, cash for remittance | Yes | Each return is its own statement item, with the tax due from its worksheet; the Owner's approval is step 4 of the sign-off |
| Portal: filed returns | Yes | The link opens the filed copy attached in Phase 3 |
| Portal Billing: channel QR, proof upload, payment statuses, previous statements | No | Billing only; built alongside Phase 3 |
| Portal: 2307, 2316, loose-leaf books | No | From the Books (Phase 1) and payroll |
| 1604-C / 1604-E | Yes | Reuse the Phase 3 eSubmission; the 1604-E is built from the year's QAP |
| Year-end close, annual income tax | Yes | Need the income tax method per client |
| Leads pipeline, discovery calls, client Notes | No | Built alongside Phase 3 |
| Team calendar, booking page | No | Needs only the Google setup, the same one as eSubmission |

Each phase ships as its own pull request, with database tests for every new rule (posting, lock, tax-code totals, sign-off, payment allocation) and a check against the old figures before the old screens are retired.

## Needed from the Owner

Status 26 November 2026:

1. **Google:** done (Cloud project, Gmail and Calendar APIs, OAuth client, attachments@tallocpa.com).
2. **Payment channels:** done (Settings).
3. **Tax codes:** done.
4. **Loose-leaf details per client:** not needed as a separate step; staff copy the permit number and registered address into each client's books.
5. **1604-E DAT and every other DAT file:** tested during the simulation run, through the BIR validation module, before the first real eSubmission.

## After the rework (Owner, 26 November 2026)

- **Notifications:** a bell for staff and clients, and branded emails through Resend, for the return steps, payments and statements, requests, leads and bookings. Each person turns email kinds on or off in their Notifications settings. Events and recipients: migration 20261213000001_notifications.sql.
- **Sign-out after no activity:** staff 30 minutes, clients 15, with a one-minute warning (src/lib/session/idle.ts).
- **Cancelling calls and meetings:** built (migration 20270101000402). The Owner or the lead's reviewer cancels a booked discovery call on the lead. Staff on the client cancel an upcoming client meeting on the team calendar. A client cancels their own upcoming meeting on Book a meeting in the portal. A reason is optional. The call or meeting keeps its row, marked cancelled, and its time is free again; the lead can book again from the same link. When the host's Google Calendar is connected, the event is removed and Google emails the guests. When it is not, the cancellation still stands and the screen says to remove the event by hand. The notice goes to the bell and by branded email: discovery_call_cancelled (lead's reviewer, host, Owner), client_meeting_cancelled (the staff member booked) and meeting_cancelled (the client's portal users). The person who cancelled is not notified. The lead has no account, so the app emails the lead directly, with a link to book again while the link is open.
