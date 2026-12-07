# TalloCPA OS — Second Memory (design note)

Status: **plan approved by the Owner on 29 Nov 2026** (merged in PR #118). Build steps 1–13
are built (see §17). Companion to [`AI-WORKFORCE.md`](AI-WORKFORCE.md). The decisions are recorded in
[`DECISIONS.md`](DECISIONS.md) as Q85–Q93 (listed in §15).

---

## 1. The idea in one paragraph

The firm gets a **second memory**: a wiki of everything we know about the firm and each
client — who they are, what they want from us, their industry, their chart of accounts,
their filings, books, requests, meetings and every deadline from monthly to annual — that
people browse in **Obsidian** and every AI employee reads through the TalloCPA OS
connector. The memory is **generated from the app**, which stays the single source of
truth; it is never a second copy that drifts. What the app lacks today — the context in
the Owner's and staff's heads — is added as **notes, meeting minutes, Client Briefs,
Industry Playbooks, BIR benchmarks and BIR audit rules**, each saved in the app and
accepted by a person before it becomes memory.

## 2. Principles

1. **The app is the source of truth.** Clients, CORs, filings, deadlines, books, requests
   and tasks stay in Supabase. The wiki is a read-only view built from them.
2. **Figures come from code** (house rule 2). Deadlines, tax due, balances, gross profit
   rates, benchmark gaps and audit-response due dates are calculated by the tested engine.
   No figure is typed into the memory by an AI employee.
3. **A person accepts before it becomes memory.** Minutes, notes proposed by an AI
   employee, Client Brief updates, chart-of-accounts rules, playbook sections and audit
   rule cards are drafts until accepted.
4. **Same access rules as the app.** AI employees read the memory only through the
   connector, filtered by their assigned clients and books access (AI-WORKFORCE §6).
   Marketing never sees client data. Clients never see internal notes.
5. **One way only.** App → wiki. Edits are made in the app, never in the Obsidian files.
6. **Scope.** Bookkeeping, tax compliance and business registration only (Q66).
   Liquidation, rehabilitation and receivership stay out entirely (§3).

## 3. Scope rule: no liquidation, rehabilitation or receivership

- Nothing about court-appointed engagements enters the app or the memory: no meetings,
  notes, deadlines, court orders or receiver reports.
- A business under rehabilitation may still be a bookkeeping or tax client; only that work
  is recorded, under its normal industry. Nothing about the court case is written.
- Every meeting starts with a person choosing a client that already exists in the app
  (§7), so court-case meetings are never pasted in. If a pasted text mentions a court,
  receiver, creditors or a rehabilitation plan, the Meeting Secretary flags it to the
  Owner instead of drafting minutes. A meeting that mixes both is flagged, never split by
  guesswork.

## 4. How it fits together

```
TalloCPA OS (Supabase) ── source of truth
   │
   ├─► Wiki generator (nightly + on change) ──► Markdown pages with [[links]]
   │                                                  │
   │                                            Obsidian vaults (people browse:
   │                                            graph view, backlinks, search)
   │
   └─► MCP server: firm_/client_wiki_search, _read, _index ──► AI employees (filtered per employee)
            ▲
   Notes, minutes and AI drafts are saved IN the app, accepted by a person,
   and appear in the wiki on the next build.
```

### 4.1 Two vaults

| Vault | Contents | Who sees it |
|---|---|---|
| **Firm Wiki** | SOPs, BIR deadline rules, fee schedule, chart-of-accounts templates, FS notes library, tone guide, decisions, the AI workforce, **Industry Playbooks** (§10), **BIR benchmarks** (§11), **BIR Audit Rules** (§12) | All staff and all AI employees, Marketing included |
| **Client Wiki** | One section per client (§5) | Owner only (solo practice): in-app view, or a vault downloaded to the Owner's device; no Obsidian Sync; staff use the in-app view; AI employees and the Owner's Claude only through the connector |

The Client Wiki download exists (build steps 11 and 13): Settings → **Client Wiki (Obsidian)** → *Download all clients*
(`GET /app/settings/client-wiki`, Owner only, read with the Owner's own session), or one client from its Client
Brief (`?client=<id>`). It unzips into a `Client Wiki/` folder: `Home.md`, `Clients/Clients.md` and one section per
client being worked for (onboarding or active), laid out as in §5. Built from the app on each download, never synced.

## 5. What each client section holds

```
Clients/
  ABC Trading Corp/
    Client Brief.md     – the summary every AI employee reads first (§8)
    Profile.md          – COR details, tax types, RDO, fiscal year, contacts, engagement,
                          team, industry and benchmark line, last audited year
    Deadlines.md        – every obligation, monthly → quarterly → annual, with status
    Filings/2026-10 2550Q.md – what was filed, by whom, proof of payment, BIR mail matched
    Books/2026-10.md    – month summary: TB totals, open items, adjustments, transaction notes
    Requests.md         – open and closed client requests, standing requests
    Meetings/2026-11-20 Kickoff.md – accepted minutes (§7)
    Notes.md            – the memory: habits, preferences, reasons behind decisions
    Audit Risk.md       – the Audit Risk Check and the prepared explanations (§12.2)
    Audit Cases/2025.md – any eLA / TVN / NoD / PAN / FAN with its deadlines (§12.3)
    Registrations.md    – registration cases, open first, then closed
    Registrations/2026-11-02 New business.md – one case: kind, status, opened / closed
                          (date and by), target, days open, waiting on, case notes, and the
                          routing slip (step, office, status, received, released, days held
                          normal / amber / red, reference no., government fee, notes, status
                          changed at), total government fees, proof file names
    Timeline.md         – everything in date order, linked
```

Registration pages carry the case's timestamps and notes only (no responsible or approver
fields: Owner). An AI employee reads its clients' cases and steps (read only, migration
`20270119000003`), never the step files, so its copy lists no file names; one whose session
reads no registration rows simply has no Registrations pages.

Transactions are **not** copied one by one into the wiki: volume is too high and the
books access levels must keep applying. Month pages show the summary and any
**transaction notes**; AI employees with Full access look up entries through the existing
tools.

## 6. Notes

A new notes feature in the app: a note attached to a **client, filing, books month,
transaction or client request**, written by staff (or drafted by an AI employee and
accepted by staff). Examples:

- "Always sends 2307s late. Follow up on the 5th."
- "Owner prefers Viber, not email."
- "Opening balances restated in 2025 because of the previous bookkeeper's error."

Notes are internal: never shown in the client portal or to the Client Concierge.

## 7. Meetings and minutes

No TwinMind connector (paid plan). Two ways in, one place to land:

```
A. Owner pastes a TwinMind summary          B. Staff hand over their minutes
   into the Meeting Secretary's                (typed, Word/PDF, or a photo of
   Cowork desk, naming client and date         handwritten notes): Client →
                                               Meetings → Add minutes
        └──────────────┬───────────────────────────┘
                       ▼
     Meeting Secretary structures the standard minutes
                       ▼
     Saved as a DRAFT on that client (save_meeting_minutes, effect "draft")
                       ▼
     Owner or assigned staff accept, edit or reject
                       ▼
     Memory: Client Wiki, Client Brief updates, tasks and client requests
```

- **Path A:** if no client is named, the desk asks; it never guesses.
- **Path B:** staff choose the client first, then paste or upload; photos and PDFs go
  through the app's OCR.
- **Action items** become proposed tasks (through Taskman's existing, Owner-approved flow)
  or client requests, with owner and due date.
- **Past meetings:** paste client by client, starting with the largest clients; the
  Secretary then drafts that client's first Client Brief from all of them.
- **Consent:** a recording-consent line goes into the engagement letter; minutes record
  "consent: yes/no" where a recording was used (Data Privacy Act).

Template for staff minutes:

```
Client:            Date:            Attendees:
Purpose of meeting:
What the client asked / wants:
Decisions made:
Action items (who · what · by when):
New information about the client (business, people, accounts, tax):
Documents received / to follow:
```

## 8. Client Brief

The page every AI employee reads before working on a client. Redrafted when something
changes, accepted by the assigned staff.

```
What they want from us   – scope per engagement, what matters most to them, what annoys them
The business             – industry, how they earn, where they sell, seasonality, key people
How they work with us    – preferred channel, who sends documents and when, habits
Chart of accounts notes  – client-specific titles and the mapping rules (§9)
Tax profile              – registrations, tax types, special treatments, open BIR matters
Audit readiness          – Audit Risk Check results and prepared explanations (§12.2)
Watch-outs               – recurring problems, past findings, sensitive topics
Decisions log            – what we agreed, when and why (links to minutes)
```

## 9. Chart-of-accounts mapping rules

The chart of accounts already lives in the books; the memory adds the **reasoning**, as
plain rules per client:

- "GrabFood / Foodpanda remittances → 4020 Sales – Online, gross; commission → 6150."
- "Owner's personal GCash payments → Advances to Officer, never Expense."

Rules come from meetings, preparers, and patterns an AI employee spots in past entries
(proposed as drafts, accepted by the preparer). They guide the Document Clerk's and Batch
Reviewer's suggestions; **people still choose the account and post**.

## 10. Industry and Industry Playbooks

### 10.1 Industry on the client profile

- New **Industry** field on the client (several allowed, e.g. Retail + Service), chosen
  from a managed list — no free text. The clients table has no industry today; the COR's
  line of business is the closest data.
- New clients: the Onboarding Officer suggests it from the COR; staff confirm.
- Existing clients start as **Not yet classified**; the Chief of Staff lists those still
  untagged.
- It does **not** change filings, deadlines or tax computations (those follow the COR tax
  types), the books, or existing charts of accounts. Not shown in the client portal.

### 10.2 Playbooks

One per industry, in the Firm Wiki, drafted by the Research Assistant with citations and
**approved by the Owner** section by section. Every tax point carries its source and a
"valid as of" date and is re-reviewed yearly and after major issuances. Playbooks explain
reasoning; figures still come from the engine. First three (most of our clients):

**Retail / Trading**
- How it runs: buy and sell goods; inventory; cash and e-wallet sales; online platforms.
- Chart of accounts template: inventory, cost of sales, sales by channel, platform fees,
  e-wallet clearing.
- Best practice: inventory counts, cut-off, POS to bank and e-wallet reconciliation,
  platform remittances gross vs net.
- Tax points to verify and cite: ₱3M VAT threshold; 8% option for non-VAT individuals;
  invoicing and POS/CAS registration; withholding by top withholding agents on goods;
  withholding by e-marketplaces on online sellers; annual inventory list; local business
  tax.
- Common audit findings: POS vs declared sales, unsupported inventory, missing 2307s.

**Service**
- How it runs: fees for services, little or no inventory, labour-driven costs.
- Chart of accounts template: revenue by service line, receivables, unbilled revenue,
  professional and contractor fees, salaries.
- Best practice: billing vs collection, revenue timing, 2307 tracking per customer.
- Tax points to verify and cite: VAT basis for services under current rules (EOPT);
  percentage tax for non-VAT; EWT on professional fees and the sworn declaration; 8% and
  40% OSD options; withholding by top withholding agents on services.
- Common audit findings: 2307 income above declared, unsupported expenses, under-withheld
  fees.

**Construction services**
- How it runs: project-based; progress billings; retention; subcontractors; equipment.
- Chart of accounts template: contract revenue, contract assets and liabilities,
  retention receivable and payable, project costs, subcontract costs, equipment rental.
- Best practice: cost ledger per project, percentage-of-completion (PFRS 15), retention
  tracking, PCAB licence on file.
- Tax points to verify and cite: withholding on payments to contractors; final VAT and
  income tax withholding on government projects; withholding on subcontractors and
  equipment rental; VAT timing on progress billings; local business tax for contractors.
- Common audit findings: client 2307s vs declared revenue, unsupported subcontractor
  costs, retention mishandled in VAT and income.

Playbooks grow along the way: an industry-wide finding from a meeting or review is
proposed as an addition and accepted by the Owner; a client in a new industry starts a
new playbook from the same skeleton.

## 11. BIR industry benchmarks

### 11.1 The first set

"Acceptable Benchmark Rates, pursuant to RMO 5-2012, as of October 16, 2012", Annex "B"
(scan supplied by the Owner, 4 pages). About 80 industry lines by **PSIC**, each split
**IND** (individual) and **NON-IND**, with Respondents, Model (%), **GPR** (gross profit
rate), **IT rate** (income tax ÷ sales) and **VAT rate** (VAT ÷ sales). Examples for our
industries: Construction 4520 NON-IND 30.94 / 1.72 / 3.71, IND 39.83 / 6.01 / 4.78; Other
building completion 4539 NON-IND 35.74 / 1.29 / 4.29; many retail lines (hardware,
garments, motor parts, office supplies, stalls and markets) and service lines (BPO,
consultancy, IT consultancy, security, manpower, advertising, printing).

### 11.2 Limits, written into every benchmark page

1. **Region:** Revenue Regions 5–8 (Caloocan, Manila, Quezon City, Makati) — a reference
   only for clients registered elsewhere, including Iloilo.
2. **Age:** 2012, before TRAIN and CREATE. The **IT rate is the least reliable column**;
   GPR and VAT rate remain useful signals. **Owner's note (29 Nov 2026):** examiners still
   rely on these benchmarks today, so the firm keeps using them — as a benchmark only.
3. **Scan quality:** typed in, then **checked against the scan by a second person**
   before use.
4. **A risk indicator, never a target** (house rule, §12.4).

### 11.3 In the app

- **Benchmark table** (firm reference): every row keeps source, region, as-of date, PSIC
  and IND / NON-IND. New or regional sets are added alongside, never overwriting.
- **Benchmark line** on the client profile (e.g. "Hardware (NON-IND)"), suggested by the
  Onboarding Officer from the COR, confirmed by staff.
- **Benchmark check** on the client page (internal; the Client Brief, step 8): the client's GPR, income tax ÷ sales
  and VAT ÷ sales, computed by the app from books and returns, beside the benchmark.
  Returns the Owner approved or that are filed come first (annual ITR; all four 2550Q or
  2551Q of the year), the books otherwise (only for a whole year they cover); a rate the
  app cannot compute shows why, never an estimate (`src/lib/audit/benchmark-check.ts`,
  connector tool `benchmark_check` at Summary or Full books access).

## 12. BIR audit rules

Purpose: know how the BIR selects, authorizes and assesses, and check each client against
the same signals **before** the BIR does, with the explanation ready.

### 12.1 BIR Audit Rules library (Firm Wiki)

One card per issuance: number, date, **status** (in force / amended / superseded, and by
what), plain summary, what it means for our clients, link to the official PDF, approved
by the Owner and when. Superseded rules stay, marked, because past years can still be
audited. The Research Assistant checks new RMOs, RRs and RMCs monthly and drafts cards.

Research of 29 Nov 2026, **checked against the official BIR PDFs** except where marked
secondary. Cards are in `docs/bir-audit-rules/` (DRAFT until the Owner approves):

| Issuance | Date | Main points | Verified |
|---|---|---|---|
| RMO 22-2026 | 24 Aug 2026 | Consolidated audit program, effective immediately. **Mandatory cases (eLA):** sales / income underdeclared or expenses overstated by **30% or more** (FRD); Mission Order with 30%+ understatement (MOS); ONETT with deficiency or eCAR findings (OTT); third-party information not answered (TPR) or validated discrepancies (VDF); Spontaneous Exchange of Information (SEOI); income tax refund / credit claims; tax clearance on death, retirement or reorganization when prior-year sales exceed ₱3M **or gross assets on retirement exceed ₱8M**; tax-exempt / incentive taxpayers (INC) **not audited automatically**, only on risk evidence. **Priority cases (14 criteria):** drastic decrease in sales / VAT (**no percentage stated**); input VAT over 75% of output; income tax under 2% of gross sales; substantial sales but net loss; assets up over 50% with a net loss; more than 5 years in operation and **never audited**; revenue from, or costs shared with, related companies; percentage-tax filer above the VAT threshold; jump in exempt / zero-rated sales; excess input VAT mismatches; input VAT written off as expense; calamity / obsolescence losses; discrepancy notices. Records due **10 calendar days** after the eLA request (V(4)). No express repeal of RMO 1-2026 / 6-2026: it keeps applying them | Official |
| RMO 1-2026 | 27 Jan 2026 | Single-instance audit: generally one eLA per taxpayer per taxable year; exceptions include ONETT, cessation, fraud. Still relies on RMO 6-2023 as amended | Official |
| RMO 6-2026 | 4 Mar 2026 | Amends RMO 1-2026: tax clearance item (Annex A Item 7) rewritten; consolidation dates moved (non-consolidation requests 13 Mar, automatic consolidation **20 Mar**, separate cases consolidated **18 May**, VAT audit offices wound up 29 May 2026); consolidation at NoD / PAN / FAN with fresh 15-day PAN / 30-day FAN periods; the client may refuse written conformity | Official |
| RMC 14-2026 | 4 Mar 2026 | Q&A on RMC 8-2026, RMO 1-2026 and 6-2026: Replacement eLA is not a new authority; a waiver under a replaced LOA stays valid and keeps tolling prescription; liabilities already assessed and paid are closed | Official |
| RMO 5-2012 | 29 Mar 2012 | Industry benchmarking: **over 30% below benchmark = high risk** (top priority), 16–30% middle, 15% or less low; written explanation within **15 days** from receipt of notice (not a notice of investigation; returns may still be amended); benchmarks may be revised every 2 years. In force; no amendment found. Owner's note: examiners still use the 2012 benchmarks | Official |
| RR 12-99 as amended by RR 18-2013, RR 7-2018, RR 22-2020 | 1999–2020 | Due process: Notice of Discrepancy (discussion within 30 days of receipt) → PAN (reply 15 days) → FAN / FLD (protest 30 days) → FDDA. The 5-day NoD window comes from the notice form, not confirmed in the RR text | Secondary |
| NIRC Sec. 203 / 222 | 1997 | 3 years to assess; 10 years for a false or fraudulent return or no return; 5 years to collect | Secondary |
| RMC 107-2025 / RMC 8-2026 | 24 Nov 2025 / 27 Jan 2026 | Audits suspended; suspension **lifted by RMC 8-2026** on 27 Jan 2026 | Official |
| RMO 25-2026 | 29 Sep 2026 | Refund-claim processing offices (amends RMO 27-2024); **does not** amend RMO 22-2026 | Official |
| RMO 6-2023, RMO 1-2024 | | Earlier audit program rules; not named by RMO 22-2026; RMO 1-2026 still relies on RMO 6-2023 as amended | — |

Still to verify: the RR due-process texts (including the 5-day NoD window) and NIRC
Sec. 203 / 222 wording — the official copies were not reachable. Annexes of RMO 1-2026,
6-2026 and 22-2026 (including the document checklist for the 10-day records pack) are not
in the BIR PDFs.

### 12.2 Audit Risk Check per client (internal)

Calculated by the app, never typed by an AI employee; green / amber / red per signal:

| Signal | From |
|---|---|
| Gap vs industry benchmark (GPR, VAT rate): amber above 15% below, red over 30% below (RMO 5-2012 classes) | RMO 5-2012 + benchmark line |
| Sales per 2307s / third-party data above declared; red at a 30%+ gap (a mandatory case) | RMO 22-2026 (FRD) |
| Sales or VAT down from the prior year: amber at 20%, red at 30% (firm's own line, Q95; the BIR states no number) | RMO 22-2026 |
| Input VAT above 75% of output VAT | RMO 22-2026 |
| Income tax below 2% of gross sales | RMO 22-2026 |
| Net loss despite substantial sales | RMO 22-2026 |
| Assets up more than 50% with a net loss | RMO 22-2026 |
| More than 5 years in operation and never audited (new "last audited" field) | RMO 22-2026 |
| Percentage-tax filer with sales above the VAT threshold | RMO 22-2026 |
| Jump in exempt / zero-rated sales | RMO 22-2026 |
| Input VAT carried over does not tie quarter to quarter; input VAT written off as expense | RMO 22-2026 |
| Revenue concentrated in, or costs shared with, related companies | RMO 22-2026 |

Thresholds are settings tied to the approved rule cards, so they change when the rules do.
On amber or red, the Pre-Review Assistant or Annual Reviewer drafts the **explanation and
supporting documents to prepare now**; once accepted it is kept in the Client Brief.

### 12.3 Audit cases with deadlines

When the BIR Mail Clerk matches an **eLA, TVN, NoD, PAN, FAN / FLD or FDDA**, the app opens
an audit case for that client and year:

- response due dates computed by the engine from the date received, shown in the client's
  deadlines and the Owner's morning brief — including the **10 calendar days** to submit
  the records an eLA asks for (then Second and Final Notice, then subpoena; RMO 22-2026
  V(4)), and a fresh 15-day PAN / 30-day FAN period after a consolidation (RMO 6-2026);
- the authority checked: taxes and periods covered, validity, and whether a second eLA was
  issued for the same year (generally prohibited under RMO 1-2026 Sec. IV; RMO 22-2026
  IV(1)(b) still allows one "for purposes of continuity of audit");
- documents, replies and outcomes kept on the case.

### 12.4 House rule (added to the AI house rules)

The benchmark and the Audit Risk Check exist to keep the books correct and the
explanations documented. An AI employee **never** suggests changing sales, costs or
entries to meet a benchmark or avoid a trigger; a gap means asking the client for the
reason and the support, and recording the answer.

## 13. AI employees and the memory

### 13.1 Who reads what

| Employee | Reads |
|---|---|
| Document Clerk, Batch Reviewer | Client Brief (chart-of-accounts rules), playbook bookkeeping section |
| Pre-Review Assistant, Annual Reviewer, FS Preparer | Client Brief, playbook tax and audit sections, minutes, benchmark check, Audit Risk Check, audit rules |
| Onboarding Officer | Playbook (template chart of accounts, documents to ask for), kickoff minutes; suggests industry and benchmark line |
| BIR Mail Clerk | Audit Rules library; opens audit cases as drafts from matched notices |
| Chief of Staff | Client Briefs (watch-outs), recent minutes, open action items, audit-case deadlines, untagged clients |
| Client Concierge | Only what the client's portal shows — no internal notes, minutes, benchmarks or risk checks |
| Marketing | Firm Wiki only: playbooks without client names, public benchmark tables; never a client's comparison |

### 13.2 New AI employees

| AI employee | Department | Job | Supervisor |
|---|---|---|---|
| **Meeting Secretary** | Client Services | Structures pasted or handed-over minutes into drafts; proposes action items, Client Brief updates and chart-of-accounts rules | Assigned preparer |
| **Research Assistant** | Office of the Managing Partner | Drafts Industry Playbooks and BIR Audit Rules cards with citations; monthly watch for new RMOs, RRs and RMCs; reads leads for the Prospect Brief and discovery call script (Q98) | Owner |

Both prepare drafts only.

### 13.3 Rules kept (AGENTS.md)

- New tables (notes, meetings, client briefs, mapping rules, benchmarks, audit cases, rule
  cards) are **closed to AI employees by default**; read access is granted on purpose with
  `private.ai_client_ids()` / `private.ai_full_books_client_ids()` and added to the
  allowlist in `supabase/tests/ai-employees.test.ts`.
- **No insert, update or delete policy for AI employees.** Contributions are `draft`
  tools (like `save_review_memo`), accepted by a person. The Taskman write exception is
  not widened.
- New tools start ungranted.

## 14. Effect on the app

Everything is added; nothing existing is rewritten.

| Part | Where | Affects existing work? |
|---|---|---|
| Industry, benchmark line, last audited | Client profile | No — new fields |
| Notes | Client, filing, books month, transaction, request | No — added panel |
| Meetings tab (add minutes, drafts, accept) | Client page | No — new tab |
| Client Brief | Client page + wiki | No — new page |
| Chart-of-accounts mapping rules | Client's books settings | No — guide AI suggestions only |
| Action items → tasks / requests | Existing Tasks and Client Requests | Uses them, no change |
| Industry Playbooks, benchmarks, Audit Rules library | Firm Wiki / Settings | No |
| Benchmark check, Audit Risk Check | Client page (internal) | No — read from books and returns |
| Audit cases | Client page, deadlines, morning brief | Adds deadlines; filing deadlines unchanged |
| Wiki generator + Obsidian vaults | Outside the app (read-only copy) | No |
| MCP wiki tools and draft tools | AI connectors | No — read and draft only, tested |
| Meeting Secretary, Research Assistant | Settings → AI Employees | No — new rows |

## 15. Decisions (Owner, 29 Nov 2026)

The Owner approved these nine decisions on 29 Nov 2026. They are recorded in
[`DECISIONS.md`](DECISIONS.md) as Q85–Q93, in this order.

1. App is the source of truth; the wiki is generated, one way (app → wiki).
2. Two vaults: Firm Wiki and Client Wiki. Client Wiki for the Owner only (solo practice):
   in-app view or a downloaded vault on the Owner's device, read by Claude through the
   connector; no Obsidian Sync (Obsidian is free). Staff use the in-app view.
3. Liquidation, rehabilitation and receivership are not in the app or the memory (§3).
4. The Client Concierge reads only what the client's portal shows.
5. Meetings come in by pasting TwinMind summaries or handing over staff minutes — no
   TwinMind connector.
6. First Industry Playbooks: **Retail, Service, Construction services**; more added along
   the way.
7. Industry is a new client-profile field; it does not change filings or deadlines.
8. BIR benchmarks (RMO 5-2012 Annex B) are kept as compliance notes per industry.
9. BIR audit rules (RMOs, RRs) are researched and kept as a guide for client compliance.

## 16. Open items before building

- **B1** Read and confirm each audit rule in the official BIR texts (§12.1 list).
- **B2** Type in the RMO 5-2012 Annex B table and verify against the scan (second person).
  Typed in `docs/bir-benchmarks/` (29 Nov 2026); second-person check pending. The Owner
  corrects lines and marks the set as checked in Settings → BIR benchmarks (step 8).
- **B3** Confirm whether newer or regional (Revenue Region 11 – Iloilo City) benchmarks
  exist.
- **B4** Recording-consent wording for the engagement letter.
- **B5** ~~Obsidian Sync plan~~ Settled 29 Nov 2026: no Sync; the Owner downloads the vault when wanted (Syncthing later if automatic copying is ever needed).

## 17. Build order

1. **Firm Wiki export** — SOPs and rules into a vault; no client data.
2. **Notes** — table, UI on client / filing / books / request pages, access rules.
3. **Client industry, benchmark line, last audited** and the **Client Brief** page.
4. **Meetings** — Add minutes (paste or upload), drafts, accept; action items to tasks and
   requests.
5. **Meeting Secretary** desk and `save_meeting_minutes`; catch-up of past meetings.
6. **Chart-of-accounts mapping rules** (proposed by AI, accepted by preparers).
7. **Industry Playbooks** — Retail, Service, Construction; Research Assistant desk.
8. **Benchmarks** — table, verified import of RMO 5-2012 Annex B, benchmark check.
9. **BIR Audit Rules library** — cards approved by the Owner; house rule §12.4.
10. **Audit Risk Check** and **audit cases** with computed deadlines (BIR Mail Clerk link).
11. **Client Wiki generator** — builds client pages from the app. Built: the pure builder `src/lib/wiki/client-wiki.ts`
    (`buildClientWiki`, `clientWikiPagePaths`, `buildClientWikiIndex`) and the loader `src/lib/wiki/client-load.ts`
    (caller's session, RLS). Books pages carry month totals only; draft, rejected and court-flagged meetings never
    enter (Q87).
12. **MCP wiki tools** (`wiki_search`, `wiki_read`) and draft tools, with permission tests. Built as two sets
    (`src/lib/wiki/ai-tools.ts`, AI-WORKFORCE §7.2), because a tool for everyone may touch no client data:
    `firm_wiki_index` / `firm_wiki_read` / `firm_wiki_search` for every AI employee (Marketing and the Research
    Assistant included), and `client_wiki_index` / `client_wiki_read` / `client_wiki_search` for the client-data
    AI employees but the Client Concierge. The pages are built by the same loaders as the Owner's downloads, run
    on the connector's connection as the AI employee (`src/lib/wiki/pg-rest.ts`, `ai-load.ts`), so row-level
    security decides: its assigned clients only; Books pages, the benchmark check and the Audit Risk Check only at
    Summary or Full books access (migration `20270119000001_ai_wiki_books_months.sql`); no inquiry contact details.
    Read only, ungranted at first; tested in `supabase/tests/ai-wiki.test.ts`. The draft tools are the earlier
    steps' (`save_meeting_minutes`, `draft_client_brief`, `propose_coa_rule`, …). No MCP resources for the wiki:
    a resource read is neither granted per tool nor logged, so the index tools serve instead.
5a. **Prospect Brief + discovery call script** (Q98, built: migration `20270118000001_call_scripts_prospect_briefs.sql`, `src/lib/scripts/`): Research Assistant reads leads; drafts automatically when a discovery call is booked, from docs/templates/discovery-call-script.md.
5b. **Kick-off agenda** (Q98, built with 5a): the Onboarding Officer's kick-off brief as a full agenda from docs/templates/onboarding-kickoff-agenda.md; scripts pre-fill the meeting minutes.
13. **Client Wiki download** (vault for the Owner, like the Firm Wiki) and Obsidian setup on the Owner's device; no Sync. Built: `GET /app/settings/client-wiki`
    (Owner only) and the Settings card; one client's vault from its Client Brief. Obsidian setup on the Owner's device
    is the Owner's step: unzip, then "Open folder as vault".

## 18. Sources (first research, 29 Nov 2026)

- RMO 5-2012: [BIR PDF](https://bir-cdn.bir.gov.ph/BIR/pdf/62983RMO%205-2012.pdf) ·
  [Stimulus Capital Ideas](https://stimuluscapitalideas.wordpress.com/2012/09/11/benchmarking-as-a-tax-compliance-tool/) ·
  [CGR Law](https://cgrlaw.blogspot.com/2012/07/bir-benchmarking-method-revenue.html) ·
  [iDoc copy](https://idoc.pub/documents/rmo-5-2012-od4pw67eewnp)
- RMO 22-2026: [BIR PDF](https://bir-cdn.bir.gov.ph/BIR/pdf/RMO%20No.%2022-2026_redacted.pdf) ·
  [AAC & Co.](https://www.aaccocpas.com/insights/news/bir-rmo-22-2026) ·
  [Reyes Tacandong](https://www.reyestacandong.com/rmo-no-22-2026-and-the-institutionalization-of-bir-audit-reform/) ·
  [ACCRALAW](https://accralaw.com/2026/02/22/automated-initiation-single-instance-and-standardized-bir-audit-framework/) ·
  [Aureada Law](https://www.aureadalaw.com/post/what-triggers-a-bir-or-bsp-audit)
- RMO 1-2026 / 6-2026 / RMC 14-2026: [PwC Tax Alert 5](https://www.pwc.com/ph/en/tax/tax-publications/tax-alerts/2026/tax-alert-05.html) ·
  [PwC Tax Alert 9](https://www.pwc.com/ph/en/tax/tax-publications/tax-alerts/2026/tax-alert-09.html) ·
  [PwC Tax Alert 8](https://www.pwc.com/ph/en/tax/tax-publications/tax-alerts/2026/tax-alert-08.html) ·
  [BDB advisory](https://bdblaw.com.ph/images/advisory/181_Advisory_-_BIR_RMO_1-2026.pdf) ·
  [KPMG](https://kpmg.com/ph/en/insights/2026/04/when-rules-meet-reality-how-recent-bir-issuances-are-reshaping-tax-audit-administration.html)
- Due process (RR 22-2020): [PwC](https://www.pwc.com/ph/en/tax/tax-publications/taxwise-or-otherwise/2020-taxwise-or-otherwise/notice-of-discrepancy-is-there-a-difference.html) ·
  [Grant Thornton](https://www.grantthornton.com.ph/insights/articles-and-updates1/lets-talk-tax/update-on-tax-assessment-due-process-from-nic-to-nd/) ·
  [BDB](https://bdblaw.com.ph/images/publications/tu/37_BIR_RR_NO_22_2020.pdf)
- Earlier audit program: [RMO 6-2023 digest](https://bir-cdn.bir.gov.ph/local/pdf/RMO%20No.%206-2023%20Final%20Digest.pdf) ·
  [Reyes Tacandong – RMO 1-2024](https://www.reyestacandong.com/bir-issuances-rmo-1-2024/)
