# Graph Report - tallocpa-dashboard  (2026-11-29)

## Corpus Check
- 1183 files · ~968,290 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 22 file(s) not represented in the graph (top: .css 11, (none) 4, .woff2 3)

## Summary
- 7157 nodes · 25089 edges · 214 communities (196 shown, 18 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 227 edges (avg confidence: 0.85)
- Token cost: 240,974 input · 0 output

## Graph Freshness
- Built from commit: `784165d9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- form-2307.ts
- client
- migrate.yml
- module-pages.tsx
- quote.ts
- dependencies
- manilaToday
- TypeScript Config
- CI Workflow
- Free components
- Deadline Engine Docs
- clients/[id]/page.tsx
- Sign-in & Setup Docs
- Badge
- Sign-off, Ledger & Payments
- books/forms.tsx
- Brand, Fees & Service Lines
- Portal, OCR & Scores
- statements.ts
- Data Model & Security Docs
- income.ts
- Moxie Migration & Phasing
- Capacity & Open Items
- Product Spec Root
- DB Test Script
- Vercel Cron Config
- pnpm Workspace
- TalloCPA OS — AI Workforce (design note)
- Develop Commands
- cwt-tracker.ts
- scores/page.tsx
- compare.ts
- fees/types.ts
- form-1604e.ts
- ocr/run.ts
- register-xlsx.ts
- credentials.ts
- steps.ts
- scripts
- requireOwner
- public.ts
- requireStaff
- webhook.ts
- leads/[id]/page.tsx
- registrations/[id]/page.tsx
- payroll/data.ts
- fees/[id]/page.tsx
- SourceDocument
- returns/load.ts
- review-form.tsx
- ledger/data.ts
- people/schema.ts
- app/layout.tsx
- lock-bar.tsx
- marketing/page.tsx
- Apple Design
- lib/books/actions.ts
- returns/books.test.ts
- supabaseServer
- Centavos
- safeguards-load.ts
- fixed-assets/page.tsx
- Rules
- Animation Performance
- authorize/page.tsx
- @remixicon/react
- Card
- notes.ts
- transactions-actions.ts
- parties/[id]/page.tsx
- how-we-work/page.tsx
- app/settings/notifications/page.tsx
- cx.ts
- Pro components
- modal.tsx
- button.tsx
- portal/reports/page.tsx
- settings/actions.ts
- idle-watcher.tsx
- document-scanner.tsx
- intake-picker.tsx
- form-2316.tsx
- bir-mail/[id]/page.tsx
- sign-off.ts
- Recipes
- vat.ts
- BoardUI page patterns
- Pro templates
- documents/[id]/page.tsx
- ledger/books.ts
- deadlines/page.tsx
- cx
- calendar/staff.ts
- boardui
- statements/[id]/page.tsx
- auth-templates.ts
- addDays
- react
- Button
- year-end/page.tsx
- Opening balances: checklist for any cut-off
- payment-proof/poll.ts
- portal/page.tsx
- opening.ts
- collections/forms.tsx
- documents/ai-tools.ts
- apply-migrations.sh
- marketing/attribution.ts
- package.json
- notification-bell.tsx
- tieouts.test.ts
- onboarding/page.tsx
- batch/register.ts
- Staff and Owner UX review (Phase 1)
- getIdentity
- Collections Clerk's desk
- [clientId]/page.tsx
- read.test.ts
- payment-proof/ai-tools.ts
- return-file-actions.ts
- tax-codes.ts
- invoice-pages.tsx
- runner-drafts.tsx
- collections/ai-tools.ts
- blocks.tsx
- clients/actions.ts
- tasks/page.tsx
- pre-review-assistant/README.md
- Notice
- payroll/types.ts
- payroll/forms.tsx
- 2316/page.tsx
- work/load.ts
- supabaseAdmin
- chief-of-staff/README.md
- server-only
- site-document.tsx
- registration/ai-tools.ts
- index.ts
- pre-review-tools.ts
- document-clerk/README.md
- proof-actions.ts
- template.ts
- filings/[id]/page.tsx
- move-bar.tsx
- cycle/page.tsx
- [key]/page.tsx
- books/export/route.ts
- seed.ts
- portalContext
- Rework: one flow from lead to year-end
- deadlines/actions.ts
- calendar/page.tsx
- portal-billing.test.ts
- handler.ts
- register/page.tsx
- opengraph-image.tsx
- binder/page.tsx
- ai-oauth.test.ts
- ai-employees.test.ts
- Building UIs with BoardUI
- workpapers/load.ts
- app/documents/page.tsx
- catch-up-actions.ts
- acting-approver.test.ts
- app/settings/page.tsx
- approval-memo.tsx
- cwt-forms.tsx
- Payment Proof Clerk's desk
- vitest
- leads/actions.ts
- payment-forms.tsx
- onboarding/ai-tools.ts
- rates.ts
- books/periods.ts
- review.ts
- documents/labels.ts
- social-button.tsx
- calendar/ai-tools.ts
- contribution-remittances.test.ts
- returns-sign-off.test.ts
- profile.ts
- proof-upload.tsx
- bir-mail-clerk/README.md
- registration-runner/README.md
- quote/page.tsx
- onboarding-officer/project-instructions.md
- formatAmount
- safeguards.ts
- names.ts
- post-button.tsx
- templates/README.md
- sign-in-form.tsx
- proposal-view.tsx
- filings/actions.ts
- holiday-list.ts
- access.ts
- ai-desks/README.md
- books-migration.test.ts
- tests/books.test.ts
- workpapers.test.ts
- workpapers/page.tsx

## God Nodes (most connected - your core abstractions)
1. `supabaseServer()` - 455 edges
2. `cx` - 319 edges
3. `react` - 303 edges
4. `Notice()` - 297 edges
5. `Button()` - 280 edges
6. `Skeleton()` - 276 edges
7. `next` - 271 edges
8. `vitest` - 228 edges
9. `Card()` - 211 edges
10. `Badge()` - 203 edges

## Surprising Connections (you probably didn't know these)
- `Design rules` --references--> `cx()`  [INFERRED]
  .claude/skills/boardui/SKILL.md → src/components/bir/form-2316.tsx
- `The workflow` --references--> `cx()`  [INFERRED]
  .claude/skills/boardui/SKILL.md → src/components/bir/form-2316.tsx
- `worksheet()` --indirect_call--> `fromBooksRow()`  [INFERRED]
  supabase/tests/december-rehearsal.test.ts → src/lib/returns/source.ts
- `BIR Deadline Engine (src/lib/deadlines)` --implements--> `Filing Obligations & Deadline Engine`  [INFERRED]
  README.md → docs/SPEC.md
- `Phase 1A Build Status` --implements--> `Phasing (1A Compliance, 1B Bookkeeping, 2 Growth, 3 Money)`  [INFERRED]
  README.md → docs/SPEC.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Invite-only authentication setup** — docs_setup_invite_only_sign_in, docs_setup_magic_link_otp, docs_setup_google_oauth_sign_in, docs_setup_resend_custom_smtp, docs_setup_first_owner_bootstrap [EXTRACTED 1.00]
- **Return lifecycle: intake to filed return** — docs_spec_ocr_intake_review_queue, docs_spec_bookkeeping, docs_spec_tax_computation_returns, docs_spec_sign_off_chain, docs_spec_period_lock [EXTRACTED 1.00]
- **Deadline generation flow** — docs_spec_deadline_rules_as_data, docs_spec_holiday_rollforward, docs_spec_calendar_year_withholding, docs_spec_filing_instance_generation, readme_bir_deadline_engine, docs_setup_generate_filings_cron [INFERRED 0.85]

## Communities (214 total, 18 thin omitted)

### Community 0 - "form-2307.ts"
Cohesion: 0.08
Nodes (57): BooksContext, Certificates(), Staff2307Page(), Print(), Print2307Page(), load2307Staff(), print2307Href(), Portal2307() (+49 more)

### Community 1 - "client"
Cohesion: 0.04
Nodes (25): as(), client(), root, addFiling(), root, generateFilings(), send(), root (+17 more)

### Community 2 - "migrate.yml"
Cohesion: 0.07
Nodes (26): concurrency, cancel-in-progress, group, default, description, type, SUPABASE_DB_URL, dry_run (+18 more)

### Community 3 - "module-pages.tsx"
Cohesion: 0.08
Nodes (63): booksContext(), booksViewFor(), fmtMonth(), one(), SearchParams, BooksFrame(), BooksList(), Column (+55 more)

### Community 4 - "quote.ts"
Cohesion: 0.07
Nodes (52): ProposalSetup, corp, items, proposal(), OWNER_PRICES, OWNER_SETTINGS, buildProposalQuote(), JOB_GROUPS (+44 more)

### Community 5 - "dependencies"
Cohesion: 0.09
Nodes (22): dependencies, exceljs@4.4.0, @internationalized/date@^3.12.4, motion@^12.43.0, next@16.4.6, pg@^8.23.1, react@19.3.0, react-aria-components@^1.22.1 (+14 more)

### Community 6 - "manilaToday"
Cohesion: 0.09
Nodes (41): metadata, Shared(), SharedStatementPage(), Detail(), PortalStatementDetail(), Billing(), PortalBilling(), statementHref() (+33 more)

### Community 7 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 8 - "CI Workflow"
Cohesion: 0.12
Nodes (15): runs-on, steps, jobs, check, name, on, pull_request, push (+7 more)

### Community 9 - "Free components"
Cohesion: 0.03
Nodes (79): Accordion, Agent Chat, Agent runtime, Agent Thinking, Announcement, Auth Card, Avatar, Badge (+71 more)

### Community 10 - "Deadline Engine Docs"
Cohesion: 0.21
Nodes (11): /api/cron/generate-filings (02:00 Manila), Server-Only Keys (SUPABASE_SECRET_KEY, CRON_SECRET), Withholding Returns Follow Calendar Year (calendar_year flag), Onboarding a Client Workflow, Nightly Filing Instance Generation (120 days ahead, 60 back), Filing Obligations & Deadline Engine, Weekend/Holiday Roll to Next Working Day, BIR Deadline Engine (src/lib/deadlines) (+3 more)

### Community 11 - "clients/[id]/page.tsx"
Cohesion: 0.08
Nodes (44): FormState, ClientForm(), frequencyLabel, Props, StaffOptions(), AssignForm(), CatchUpForm(), ClientUserForm() (+36 more)

### Community 12 - "Sign-in & Setup Docs"
Cohesion: 0.20
Nodes (9): First Owner Bootstrap (staff_profiles insert), Google OAuth Sign-In, Magic Link Email with 6-digit Code, Resend Custom SMTP, Setup Guide, Vercel Deployment (app.tallocpa.com), ocr-provider Interface (Gemini paid tier), Technology Stack (+1 more)

### Community 13 - "Badge"
Cohesion: 0.12
Nodes (37): ClientList(), ClientsPage(), SORTS, STATUS_GROUPS, Contacts(), ContactsPage(), SORTS, when (+29 more)

### Community 14 - "Sign-off, Ledger & Payments"
Cohesion: 0.25
Nodes (8): Amendment Workflow, Bookkeeping (Phase 1B double-entry ledger), Collections & Statement of Account, Payment Check at Owner Approval, Period Lock, Roles: Owner, Acting Approver, Reviewer, Staff, Client User, Sign-Off Chain, Tax Computation & Returns

### Community 15 - "books/forms.tsx"
Cohesion: 0.17
Nodes (39): ArapState, changeBooksStartAction(), checkArapFile(), checkOpeningFile(), closeYearAction(), confirmAllAction(), confirmEntryAction(), decideAmendmentAction() (+31 more)

### Community 16 - "Brand, Fees & Service Lines"
Cohesion: 0.29
Nodes (7): Brands & Firm Settings, Clients & Engagements, Appendix A: Draft Fee Bands, Fee Schedule & Pricing, Gross Receipts Watch (P2.5M warning before P3M VAT), Service Lines, Website Calculator Review Findings

### Community 17 - "Portal, OCR & Scores"
Cohesion: 0.38
Nodes (7): Client Compliance Score (green/yellow/red), Client Portal, Dashboards & Scores, Assigning an Uploaded Document to a Period, Monthly Cycle & Cutoff, OCR Intake & Review Queue, Prior-Year Exceptions Queue

### Community 18 - "statements.ts"
Cohesion: 0.10
Nodes (35): defaultCashFlow(), FsLine, FsLineKey, isFsLine(), Section, Statement, add(), buildStatements() (+27 more)

### Community 19 - "Data Model & Security Docs"
Cohesion: 0.33
Nodes (4): Supabase Project Setup (Singapore), Data Model (first draft), Notifications & Automation (Resend, n8n plumbing only), Privacy, Security, Retention

### Community 20 - "income.ts"
Cohesion: 0.09
Nodes (77): BIR_LINES, BirGroup, BirLine, BirLineKey, isBirLine(), annualAttachments(), balanceSheet(), compute1701() (+69 more)

### Community 21 - "Moxie Migration & Phasing"
Cohesion: 0.40
Nodes (4): Remove TEST Clients Before Go-Live, Migration from Moxie, Out of Scope for Phase 1, Phasing (1A Compliance, 1B Bookkeeping, 2 Growth, 3 Money)

### Community 22 - "Capacity & Open Items"
Cohesion: 0.40
Nodes (5): Tallo CPA Brand Design System, Open Items (O1-O10), Staff Capacity: Load Points = Retainer / P1,000 (rule of thirds), Starting BIR Forms Table, Staff Page: Capacity and Load

### Community 23 - "Product Spec Root"
Cohesion: 1.00
Nodes (3): Decisions Q1-Q61 (DECISIONS.md), TalloCPA OS Product Specification, TalloCPA OS

### Community 25 - "Vercel Cron Config"
Cohesion: 0.50
Nodes (3): crons, regions, $schema

### Community 29 - "TalloCPA OS — AI Workforce (design note)"
Cohesion: 0.11
Nodes (19): 10. Data model (first draft), 11. Build order, 12. Open items, 1. The idea in one paragraph, 2. Principles, 3. The AI employees, 4.1 The in-app model is swappable, 4. Where they run and what they cost (+11 more)

### Community 40 - "cwt-tracker.ts"
Cohesion: 0.08
Nodes (47): amount(), CwtMatch(), dateFmt, InvoiceList(), showDate(), CwtLooseDocuments(), CwtTrackerGroups(), CwtTrackerSummary() (+39 more)

### Community 41 - "scores/page.tsx"
Cohesion: 0.09
Nodes (39): OcrRate, OwnerSections(), Queue, QueueCell(), waited(), ClientRow, order, PartCell() (+31 more)

### Community 42 - "compare.ts"
Cohesion: 0.05
Nodes (76): ParallelRun(), ParallelRunPage(), quarterMonths(), CELL, FirmParallelRunPage(), monthShort(), Summary(), Atcs() (+68 more)

### Community 43 - "fees/types.ts"
Cohesion: 0.12
Nodes (29): ClientValues, loadTaxOnFee(), EngagementRow, FeeGapPage(), Gap(), TaxpayerType, EstimatedProfile, estimateProfile() (+21 more)

### Community 44 - "form-1604e.ts"
Cohesion: 0.07
Nodes (57): branch4(), branchOfTin(), ParsedTin, payeeKeyOf(), tin9(), tinDashed(), tinDigits(), tinHasBranch() (+49 more)

### Community 45 - "ocr/run.ts"
Cohesion: 0.06
Nodes (40): isSplittable(), MAX_BUNDLE_PAGES, OcrManyOutput, ocrManySchema, OcrPart, page, parseMany(), pdfPageCount() (+32 more)

### Community 46 - "register-xlsx.ts"
Cohesion: 0.09
Nodes (34): RFC-4180, exceljs, filled(), Grid, GridResult, isCsv(), isXls(), MAX_COLS (+26 more)

### Community 47 - "credentials.ts"
Cohesion: 0.04
Nodes (51): maxDuration, POST(), expiryFrom(), hashKey(), isKeyShaped(), KEY_LIFETIMES, KEY_PREFIX, keyHint() (+43 more)

### Community 48 - "steps.ts"
Cohesion: 0.05
Nodes (76): ClientCaseKind, dtiRegisteredOn(), FormState, openClientCaseAction(), openYearRenewalsAction(), PROOF_TYPES, caseNote, caseTitle (+68 more)

### Community 49 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, db:seed:generate, dev, email:auth-templates, lint, postinstall, start (+3 more)

### Community 50 - "requireOwner"
Cohesion: 0.12
Nodes (37): cancelRegistrationAction(), completeRegistrationAction(), fieldErrors(), openRegistrationAction(), updateStepAction(), ActingState, appointActingAction(), endActingAction() (+29 more)

### Community 51 - "public.ts"
Cohesion: 0.12
Nodes (22): instantView(), conditionsSchema, FEE_ITEM_COLUMNS, FEE_SCHEDULE_COLUMNS, FeeItemRow, FeeScheduleRow, num(), optionalAmount (+14 more)

### Community 52 - "requireStaff"
Cohesion: 0.09
Nodes (64): EmployerCard(), RemittancesDue(), MonthRemittances(), GET(), ListRow, ORDER, Remittance(), RemittancePage() (+56 more)

### Community 53 - "webhook.ts"
Cohesion: 0.08
Nodes (49): maxDuration, POST(), TelegramEnv, telegramEnv(), ClaimedNotification, TelegramApi, telegramApi(), ALLOWED (+41 more)

### Community 54 - "leads/[id]/page.tsx"
Cohesion: 0.09
Nodes (41): BookingLink(), ConvertForm(), CopyLink(), DiscoveryCallForm(), FunnelSwitch(), JobRow(), LeadContact, LostForm() (+33 more)

### Community 55 - "registrations/[id]/page.tsx"
Cohesion: 0.06
Nodes (68): addStepFile(), removeStepFile(), startStepFileUpload(), CompleteButton(), StepBadge(), StepRow, YearRenewalsForm(), caseStatus (+60 more)

### Community 56 - "payroll/data.ts"
Cohesion: 0.13
Nodes (29): EmployeeDetail(), EmployeePage(), certificatesFromRaw(), loadEntries(), loadPriorEmployers(), payAccountsOf(), PayrollClient, PayrollSettings (+21 more)

### Community 57 - "fees/[id]/page.tsx"
Cohesion: 0.13
Nodes (36): activateAction(), createFromTemplateAction(), deleteDraftAction(), FeeFormState, newDraftSchema, refresh(), savePricesAction(), saveSettingsAction() (+28 more)

### Community 58 - "SourceDocument"
Cohesion: 0.14
Nodes (9): SaleSplit, SawtResult, Split, form1604E, client, YEAR, ListedDocument, EwtQuarter (+1 more)

### Community 59 - "returns/load.ts"
Cohesion: 0.06
Nodes (60): markCwtFollowedUpAction(), recomputeWorksheetAction(), WorksheetState, Lines(), lineStyle, Problems(), sameFigures(), Schedule() (+52 more)

### Community 60 - "review-form.tsx"
Cohesion: 0.05
Nodes (73): ApproveItem, approveSelectedAction(), BOOKED, BulkState, INVOICED, key(), approveDocumentAction(), Booking (+65 more)

### Community 61 - "ledger/data.ts"
Cohesion: 0.07
Nodes (42): Access, STATUS, Row, Asset, ColumnarBook, CASH_FLOW_CLASSES, CashFlowClass, codes (+34 more)

### Community 62 - "people/schema.ts"
Cohesion: 0.16
Nodes (20): addContactBusinessAction(), ContactFormState, createContactAction(), errorsOf(), refresh(), removeContactBusinessAction(), saveContactDetailsAction(), updateContactAccessAction() (+12 more)

### Community 63 - "app/layout.tsx"
Cohesion: 0.07
Nodes (44): AppLayout(), nav, ownerNav, OwnerNavLinks(), roleLabel, UserMenu(), items, Links() (+36 more)

### Community 64 - "lock-bar.tsx"
Cohesion: 0.16
Nodes (22): BooksLockBar(), ICON, LockBarFor(), MonthLock(), loadLockContext(), LockContext, BooksMonthsPage(), Months() (+14 more)

### Community 65 - "marketing/page.tsx"
Cohesion: 0.12
Nodes (21): MarketingState, ArchiveButton(), CopyLink(), CreateLinkForm(), N(), pct(), php, ReportLine (+13 more)

### Community 66 - "Apple Design"
Cohesion: 0.09
Nodes (21): 10. Gesture design details (the "feel" checklist), 11. Frame-level smoothness, 12. Materials & depth — translucency conveys hierarchy, 13. Multimodal feedback — motion + sound + haptics, 14. Reduced motion & accessibility, 15. Typography — optical sizing, tracking, leading, 16. Design foundations — the eight principles, 17. Process (+13 more)

### Community 67 - "lib/books/actions.ts"
Cohesion: 0.13
Nodes (26): decideUnlockAction(), lockMonthAction(), LockState, refresh(), requestLockAction(), requestUnlockAction(), run(), text() (+18 more)

### Community 68 - "returns/books.test.ts"
Cohesion: 0.09
Nodes (30): client, row(), form1701, form1702RT, year, BUSINESS_TAX_FORMS, form1701Q, form1702Q (+22 more)

### Community 69 - "supabaseServer"
Cohesion: 0.07
Nodes (42): nextConfig, next, addClientNoteAction(), NoteState, Form(), NewBillPage(), GET(), attachPaymentProofAction() (+34 more)

### Community 70 - "Centavos"
Cohesion: 0.05
Nodes (97): GridRow, MonthGrid(), toInput(), FinancialStatements, AlphaCols, alphaCols(), Alphalist, AlphalistAgent (+89 more)

### Community 71 - "safeguards-load.ts"
Cohesion: 0.13
Nodes (21): Summary(), TAX_TYPES, TaxType, CoverageClient, coverageGaps(), Gap, GapKind, line() (+13 more)

### Community 72 - "fixed-assets/page.tsx"
Cohesion: 0.15
Nodes (24): addOpeningAssetAction(), AssetState, refresh(), runDepreciationAction(), setupAssetAction(), Message(), RunDepreciationButton(), SetupAssetForm() (+16 more)

### Community 73 - "Rules"
Cohesion: 0.09
Nodes (20): caveman, Example output, How to invoke, See also, What it does, 1. Answer first, 2. Kill ceremony, 3. Short word (+12 more)

### Community 74 - "Animation Performance"
Cohesion: 0.11
Nodes (17): Animation Performance, Hard Rules, Initial Response, Operating Posture, Phase 1: Find what animates, Phase 2: Diagnose, Phase 3: Report, React: Don't Animate Through State (+9 more)

### Community 75 - "authorize/page.tsx"
Cohesion: 0.06
Nodes (59): RFC-7636, RFC-8414, copy(), allowAction(), check(), Checked, ConsentState, denyAction() (+51 more)

### Community 76 - "@remixicon/react"
Cohesion: 0.05
Nodes (52): @remixicon/react, DashboardStat, DashboardStats(), icons, ZoomPreview(), DEFAULT_FOOTER_STATS, DEFAULT_STATS, DELTA_STYLES (+44 more)

### Community 77 - "Card"
Cohesion: 0.15
Nodes (19): fmtDate(), lastMonth(), Reports(), ReportsPage(), ClientTab, ClientTabs(), UNDER, ClientReturnsPage() (+11 more)

### Community 78 - "notes.ts"
Cohesion: 0.17
Nodes (16): NotesCard(), ClientNoteForm(), ICON, NotesTimeline(), when, SERVICE_LABELS, inquiryAnswers(), NoteEntry (+8 more)

### Community 79 - "transactions-actions.ts"
Cohesion: 0.25
Nodes (16): books(), checkInvoice(), checkSettlement(), invoiceModule(), revalidate(), saveInvoiceAction(), saveSettlementAction(), settlementModule() (+8 more)

### Community 80 - "parties/[id]/page.tsx"
Cohesion: 0.09
Nodes (44): VerifyButton(), fmtDate(), PartyDetail(), PartyPage(), withDirectory(), datAddress(), datNameCols(), displayName() (+36 more)

### Community 81 - "how-we-work/page.tsx"
Cohesion: 0.12
Nodes (34): HowWeWorkPage(), metadata, Pair(), Split(), step(), StepText(), TimelineFigure(), Chip() (+26 more)

### Community 82 - "app/settings/notifications/page.tsx"
Cohesion: 0.32
Nodes (10): Content(), NotificationSettingsPage(), TelegramLinkButton(), TelegramSwitch(), TelegramUnlinkButton(), LinkState, setTelegramEnabledAction(), telegramLinkAction() (+2 more)

### Community 83 - "cx.ts"
Cohesion: 0.04
Nodes (63): AvatarColor, AvatarProps, AvatarSize, styles, CounterColor, CounterProps, styles, StatusDot() (+55 more)

### Community 84 - "Pro components"
Cohesion: 0.06
Nodes (31): Activity Rings Card, Agent Avatar, Agent Creator, Agent Limits Card, Agent Progress, Area Chart Card, Bar List Card, Calendar (+23 more)

### Community 85 - "modal.tsx"
Cohesion: 0.08
Nodes (45): DecideUnlock(), LockControl(), LockMonth(), Message(), RequestLock(), UnlockDialog(), globalSearch(), SearchHit (+37 more)

### Community 86 - "button.tsx"
Cohesion: 0.07
Nodes (34): apply(), cookieSaysCollapsed(), isCollapsed(), SidebarToggle(), subscribe(), ButtonLinkProps, ButtonProps, ButtonSize (+26 more)

### Community 87 - "portal/reports/page.tsx"
Cohesion: 0.08
Nodes (67): Books(), PortalBooks(), BookPrint(), PortalBookPrint(), PortalCwt2307Page(), Tracker(), basePeriod(), HeldNote() (+59 more)

### Community 88 - "settings/actions.ts"
Cohesion: 0.20
Nodes (16): addHolidayAction(), addHolidayYearAction(), fieldErrors(), refreshAfterChange(), removeHolidayAction(), RuleRow, SettingsState, updateRuleAction() (+8 more)

### Community 89 - "idle-watcher.tsx"
Cohesion: 0.19
Nodes (19): POST(), ACTIVITY, IdleWatcher(), readCookie(), writeCookie(), formatIdleCookie(), IDLE_COOKIE, IDLE_COOKIE_MAX_AGE (+11 more)

### Community 90 - "document-scanner.tsx"
Cohesion: 0.18
Nodes (20): Adjuster(), DocumentScanner(), capture(), saveScan(), Stage, CV, detectDocument(), loadCv() (+12 more)

### Community 91 - "intake-picker.tsx"
Cohesion: 0.13
Nodes (24): SelectItem(), AttributionKeeper(), noop(), readAttribution(), useAttribution(), IntakePicker(), EwtKind, ATTRIBUTION_KEY (+16 more)

### Community 92 - "form-2316.tsx"
Cohesion: 0.29
Nodes (13): amount(), BoxCells(), cx(), DateBoxes(), Form2316(), Form2316Set(), Item(), mmddyyyy() (+5 more)

### Community 93 - "bir-mail/[id]/page.tsx"
Cohesion: 0.14
Nodes (28): acceptBirMailMatchAction(), attachBirConfirmationAction(), BirMailState, checkBirMailboxAction(), dismissBirMailAction(), linkBirMailAction(), uuid, BirMailMessagePage() (+20 more)

### Community 94 - "sign-off.ts"
Cohesion: 0.18
Nodes (12): ACTION_LABEL, availableActions(), FilingState, SIGN_OFF_STEPS, stepIndex(), client, owner, preparer (+4 more)

### Community 95 - "Recipes"
Cohesion: 0.14
Nodes (13): BoardUI motion reference, Charts and data, Checklist before shipping motion, Duration scale, Hover and press, Modals, Popovers, dropdowns, selects (the soft blur-in), Principles (+5 more)

### Community 96 - "vat.ts"
Cohesion: 0.10
Nodes (42): lookupAtc(), AtcInfo, atcInfo(), AtcKind, atcKind(), BUSINESS_TAX_ATCS, normalizeAtc(), incomeAttachments() (+34 more)

### Community 97 - "BoardUI page patterns"
Cohesion: 0.12
Nodes (14): BoardUI component catalog, AI chat page, Auth page, BoardUI page patterns, Dashboard page, Settings, Table page, When a template fits, use it (+6 more)

### Community 98 - "Pro templates"
Cohesion: 0.18
Nodes (11): AI Chat Template, AI Image Generation Template, AI Profile Template, Finance Dashboard Template, Home Dashboard Template, HR Management Template, Marketing Dashboard Template, Medical Report Template (+3 more)

### Community 99 - "documents/[id]/page.tsx"
Cohesion: 0.08
Nodes (52): BOOKED_TYPES, BundleChild, PayrollDocument(), Supabase, applyColumnsAction(), done(), payrollDocument(), PayrollReadState (+44 more)

### Community 100 - "ledger/books.ts"
Cohesion: 0.07
Nodes (44): BookPrint(), BookPrintPage(), PrintButton(), LooseLeafHead, LooseLeafPages(), Pad(), BOOK_ABBR, BOOK_TITLES (+36 more)

### Community 101 - "deadlines/page.tsx"
Cohesion: 0.14
Nodes (30): AmendmentCard(), BooksStillOpen(), Deadlines(), DeadlinesPage(), documentsWaiting(), FilingGroup(), GROUP_HINT, one() (+22 more)

### Community 102 - "cx"
Cohesion: 0.04
Nodes (94): react-aria-components, switchBusinessAction(), BusinessSwitcher(), DotBadge(), NotificationBell(), ChipColor, Counter(), Breadcrumb() (+86 more)

### Community 103 - "calendar/staff.ts"
Cohesion: 0.08
Nodes (62): disconnectCalendarAction(), FormState, GET(), GET(), DisconnectButton(), checkMailboxesNowAction(), disconnectMailboxAction(), MailboxState (+54 more)

### Community 104 - "boardui"
Cohesion: 0.40
Nodes (4): DO_NOT_TRACK, NODE_USE_ENV_PROXY, npx, boardui

### Community 105 - "statements/[id]/page.tsx"
Cohesion: 0.24
Nodes (10): statementLinkAction(), Detail(), maskNumber(), StatementPage(), ShareLink(), copy(), peso, Shared (+2 more)

### Community 106 - "auth-templates.ts"
Cohesion: 0.21
Nodes (10): dir, readme, templates, afterButton(), AUTH_EMAIL_BRAND, authEmailTemplates(), AuthTemplate, escape() (+2 more)

### Community 107 - "addDays"
Cohesion: 0.10
Nodes (42): addDays(), compareIso(), IsoDate, isWeekend(), lastDayOfMonth(), parseIso(), toIso(), ymd() (+34 more)

### Community 108 - "react"
Cohesion: 0.06
Nodes (60): react, Batch(), BatchPage(), one(), toCentavos(), Accounts(), AccountsPage(), GROUPS (+52 more)

### Community 109 - "Button"
Cohesion: 0.07
Nodes (85): AccountForm(), AmendmentDecision(), AmendmentRequestForm(), ArapDecision(), ArapUpload(), BookPicker(), ChangeBooksStartForm(), CloseYearForm() (+77 more)

### Community 110 - "year-end/page.tsx"
Cohesion: 0.12
Nodes (28): FormState, setYearEndCheckAction(), TickForm(), ANNUAL_FORMS, BADGE, CALENDAR_YEAR_FORMS, fmtYear(), YearEnd() (+20 more)

### Community 111 - "Opening balances: checklist for any cut-off"
Cohesion: 0.40
Nodes (4): Choosing the cut-off, Opening balances: checklist for any cut-off, The checklist, What the app does with a mid-year cut-off

### Community 112 - "payment-proof/poll.ts"
Cohesion: 0.05
Nodes (73): RFC-822, GET(), GET(), readBirMail, confirmationLines(), field(), FilingConfirmation, formatTin() (+65 more)

### Community 113 - "portal/page.tsx"
Cohesion: 0.10
Nodes (39): BooksChart(), compact, longMonth(), short(), shortMonth(), MonthComplete(), SentRow, StandingRow (+31 more)

### Community 114 - "opening.ts"
Cohesion: 0.15
Nodes (18): PNL_TYPES, CheckedOpening, checkOpening(), fmt(), ItemRow, OpeningItem, OpeningLine, sheetOf() (+10 more)

### Community 115 - "collections/forms.tsx"
Cohesion: 0.19
Nodes (23): addChargeAction(), applyCreditAction(), approveLateSurchargeAction(), clearRemittedAction(), date, depositSchema, markRemittedAction(), MoneyState (+15 more)

### Community 116 - "documents/ai-tools.ts"
Cohesion: 0.08
Nodes (34): RFC-2606, Ai, Row, DRAFT_KIND_LABELS, NewDraft, saveDraft(), BOOKS_LEVELS, BooksLevel (+26 more)

### Community 118 - "marketing/attribution.ts"
Cohesion: 0.14
Nodes (33): GET(), Link, pageAttribution(), previewQuoteAction(), PreviewState, quoteFields(), requestQuoteAction(), SERVICES (+25 more)

### Community 119 - "package.json"
Cohesion: 0.10
Nodes (27): eslintConfig, devDependencies, eslint@^9, eslint-config-next@16.4.6, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, tsx@^4.23.15, @types/node@^20 (+19 more)

### Community 120 - "notification-bell.tsx"
Cohesion: 0.04
Nodes (94): GET(), Bell(), emit(), listeners, markReadLocally(), notifyNotificationsChanged(), onChanged(), onFocus() (+86 more)

### Community 121 - "tieouts.test.ts"
Cohesion: 0.29
Nodes (4): base, books, buy, sale

### Community 122 - "onboarding/page.tsx"
Cohesion: 0.12
Nodes (29): addClientFile(), KINDS, OnboardingState, refresh(), removeClientFileAction(), startClientFileUpload(), tickOnboardingAction(), ClientFileForm() (+21 more)

### Community 123 - "batch/register.ts"
Cohesion: 0.09
Nodes (40): BatchPreview, BatchState, postBatchAction(), previewBatchAction(), readAndCheck(), GET(), safe(), loadAccounts() (+32 more)

### Community 124 - "Staff and Owner UX review (Phase 1)"
Cohesion: 0.18
Nodes (10): Build order, Capital expenditure and depreciation, Data flow: one register, Deadline safeguards, Findings, Owner's decisions (25 November 2026), Recommendations, Sidebar (+2 more)

### Community 125 - "getIdentity"
Cohesion: 0.11
Nodes (42): RequestDetail(), RequestPage(), Row, PortalRequest(), RequestDetail(), PortalRequests(), Requests(), Row (+34 more)

### Community 126 - "Collections Clerk's desk"
Cohesion: 0.14
Nodes (11): Collections run, Rules, Steps, Where to deposit, How you work, Your job, Before you start (TalloCPA OS), Check it (+3 more)

### Community 127 - "[clientId]/page.tsx"
Cohesion: 0.11
Nodes (39): ClientCollectionsPage(), Deposit, Detail(), maskNumber(), ApplyCreditButton(), RunReadyButton(), VoidDepositForm(), WaiveDueForm() (+31 more)

### Community 128 - "read.test.ts"
Cohesion: 0.05
Nodes (71): SPREADSHEET_TYPES, geminiJson(), BirCategory, Category, CATEGORY_KEYS, DEDUCTION_FIELDS, DEFAULT_ITEMS, EARNING_FIELDS (+63 more)

### Community 129 - "payment-proof/ai-tools.ts"
Cohesion: 0.20
Nodes (11): Candidate, CLERK, FilingRow, MailDetail, mailId, MailRow, money, PAYMENT_PROOF_KIND (+3 more)

### Community 130 - "return-file-actions.ts"
Cohesion: 0.07
Nodes (57): RFC-2047, RFC-2822, GET(), checkEsubmissionReplyAction(), markEsubmissionSentAction(), recordEsubmissionErrorsAction(), refresh(), retryReturnBookEntryAction() (+49 more)

### Community 131 - "tax-codes.ts"
Cohesion: 0.18
Nodes (15): SettingsPage(), SettingsRoute(), appliesTo(), canGoOn(), formsFor(), placeOf(), RETURN_LINES, ReturnForm (+7 more)

### Community 132 - "invoice-pages.tsx"
Cohesion: 0.07
Nodes (59): fmtDate(), INVOICE_KINDS, InvoiceEdit(), InvoiceList(), InvoiceView(), Kind, Props, STATUS_TONE (+51 more)

### Community 133 - "runner-drafts.tsx"
Cohesion: 0.15
Nodes (17): DraftRow, PaymentProofSuggestions(), when, item, RunnerSendState, sendRunnerRequestsAction(), DraftRow, RunnerDrafts() (+9 more)

### Community 134 - "collections/ai-tools.ts"
Cohesion: 0.09
Nodes (25): Due, byStatement(), cents(), CLERK, collectionsSummary, draftPaymentReminder, History, jobsReadyToBill (+17 more)

### Community 135 - "blocks.tsx"
Cohesion: 0.05
Nodes (97): metadata, QuotesClosed(), Start(), StartPage(), robots(), AboutPage(), HOW, metadata (+89 more)

### Community 136 - "clients/actions.ts"
Cohesion: 0.09
Nodes (31): addEngagementAction(), assignStaffAction(), ClientStatusTarget, createClientAction(), fieldErrors(), removeAssignmentAction(), setCatchUpAction(), setClientStatusAction() (+23 more)

### Community 137 - "tasks/page.tsx"
Cohesion: 0.09
Nodes (50): TaskDetail(), TaskPage(), registrationSteps(), STEP_STATUS, TaskRow, Tasks(), TasksPage(), View (+42 more)

### Community 138 - "pre-review-assistant/README.md"
Cohesion: 0.17
Nodes (9): Pre-review, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), Check it, Pre-Review Assistant's desk (+1 more)

### Community 139 - "Notice"
Cohesion: 0.08
Nodes (43): BatchUpload(), PreviewTable(), PreviewTable(), RegisterUpload(), Release2316Form(), SubmissionReview(), PayrollIntake(), SignOffState (+35 more)

### Community 140 - "payroll/types.ts"
Cohesion: 0.11
Nodes (22): cellText(), CheckedEmployees, checkEmployeeImport(), code(), EMPLOYEE_IMPORT_COLUMNS, EMPLOYEE_SHEET, EmployeeImportRow, readEmployeeFile() (+14 more)

### Community 141 - "payroll/forms.tsx"
Cohesion: 0.08
Nodes (67): checkEmployeeFile(), deleteItemAction(), deletePriorEmployerAction(), EmployeeImportState, fieldErrors(), fileOf(), FormState, friendly() (+59 more)

### Community 142 - "2316/page.tsx"
Cohesion: 0.17
Nodes (18): PrintAll(), PrintAll2316Page(), Certificates(), Form2316Page(), AuthorityPrint(), AuthorityPrintPage(), Payload, Portal2316() (+10 more)

### Community 143 - "work/load.ts"
Cohesion: 0.14
Nodes (19): loadAssets(), filingsBooksReady(), booksReadyMap(), keepBooksReady(), standingLine(), lastMonth(), loadMyWork(), MyWork (+11 more)

### Community 144 - "supabaseAdmin"
Cohesion: 0.10
Nodes (42): cancelMeetingAction(), bookDiscoveryCallAction(), Booking(), BookingPage(), metadata, when, bookClientMeetingAction(), cancelMyMeetingAction() (+34 more)

### Community 145 - "chief-of-staff/README.md"
Cohesion: 0.12
Nodes (12): Format, Morning brief, Rules, Steps, How you work, When the Owner asks something else, Your job, Before you start (TalloCPA OS) (+4 more)

### Community 146 - "server-only"
Cohesion: 0.07
Nodes (57): server-only, @supabase/supabase-js, GET(), GET(), digestMessage(), DigestRow, longDay(), peso (+49 more)

### Community 147 - "site-document.tsx"
Cohesion: 0.11
Nodes (15): GlobalNotFound(), metadata, inter, metadata, montserrat, metadata, SiteLayout(), SiteNotFound() (+7 more)

### Community 148 - "registration/ai-tools.ts"
Cohesion: 0.09
Nodes (31): caseId, draftAuthorityDocument, draftBirRegistrationForm, draftClientRequests, registrationCase, requirementsOf(), RUNNER, stillNeeded() (+23 more)

### Community 149 - "index.ts"
Cohesion: 0.02
Nodes (49): acct(), ADVANCES_FROM, ASSETS, build(), CONTRA, COST, EQUITY, EXPENSES (+41 more)

### Community 150 - "pre-review-tools.ts"
Cohesion: 0.06
Nodes (50): zod, BIR_MAIL_DRAFT, birMailToMatch, CLERK, isoDate, loadMail(), mailId, manilaDay() (+42 more)

### Community 151 - "document-clerk/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Document Clerk's desk, Set up the desk (Cowork, once), Review queue, Rules (+1 more)

### Community 152 - "proof-actions.ts"
Cohesion: 0.27
Nodes (10): amount, date, refresh(), rejectProofAction(), StartProof, submitProof(), submitSchema, text() (+2 more)

### Community 153 - "template.ts"
Cohesion: 0.11
Nodes (19): AUDIT_FIRM_FALLBACK, AUDIT_ITEMS, AUDIT_LABEL, AUDIT_TAXPAYERS, BILLED, BOOKKEEPING_LABEL, DOCUMENT_BANDS, EMPLOYEE_BANDS (+11 more)

### Community 154 - "filings/[id]/page.tsx"
Cohesion: 0.06
Nodes (59): FilingRow, FilingListRow, FilingTable(), bookKind, BookRow, bookStatus, Event, eventText (+51 more)

### Community 155 - "move-bar.tsx"
Cohesion: 0.26
Nodes (14): ApprovedReview(), ApprovedRow, moveSelectedAction(), MoveState, plural(), requestUnlockToDeferAction(), unapproveSelectedAction(), MoveBar() (+6 more)

### Community 156 - "cycle/page.tsx"
Cohesion: 0.15
Nodes (22): Cycle(), CyclePage(), CycleWithClient, DocRow, ExceptionRow, shift(), CloseCycleButton(), Message() (+14 more)

### Community 157 - "[key]/page.tsx"
Cohesion: 0.13
Nodes (28): AiState, ActivityList(), ActivityRow, outcome, when, AddWorkforceButton(), AssignForm(), ConnectorAddress() (+20 more)

### Community 158 - "books/export/route.ts"
Cohesion: 0.11
Nodes (28): dayBefore(), GET(), safe(), accountLabel(), AGING, aging(), agingBucket(), AgingRow (+20 more)

### Community 159 - "seed.ts"
Cohesion: 0.29
Nodes (7): seedDeadlineRules, SeedHoliday, seedHolidays, seedHolidays2026, seedHolidays2027, buildSeedSql(), q()

### Community 160 - "portalContext"
Cohesion: 0.13
Nodes (22): SwitcherBusiness, ALL_BUSINESSES, PORTAL_BUSINESS_COOKIE, PortalClient, portalContext, BusinessBar(), ClosingNotice(), Nav() (+14 more)

### Community 161 - "Rework: one flow from lead to year-end"
Cohesion: 0.13
Nodes (14): After the rework (Owner, 26 November 2026), Books (Manager.io style, staff only), Build plan, Collections and the portal, Decisions (Owner, 25 November 2026), Firm, leads, calendar, year-end, Intake and Inbox, Navigation (+6 more)

### Community 162 - "deadlines/actions.ts"
Cohesion: 0.31
Nodes (8): GET(), generateFilingsNow(), generatePastFilingsAction(), GenerateState, GenerateButton(), runFilingGeneration(), splitHolidays(), runPendingOcr()

### Community 163 - "calendar/page.tsx"
Cohesion: 0.14
Nodes (27): addDays(), dayLabel(), ERRORS, TeamCalendar(), TeamCalendarPage(), AnchorButton(), calendarNote(), CalendarOutcome (+19 more)

### Community 164 - "portal-billing.test.ts"
Cohesion: 0.33
Nodes (3): as(), root, signIn()

### Community 165 - "handler.ts"
Cohesion: 0.07
Nodes (39): denied(), instructionsFor(), McpRequest, McpResponse, Outcome, serverFor(), toolInfo(), RFC-9728 (+31 more)

### Community 166 - "register/page.tsx"
Cohesion: 0.13
Nodes (35): amt(), CertificatesTable(), Href, LineParts(), one(), PartsLink(), PurchasesTable(), Register() (+27 more)

### Community 167 - "opengraph-image.tsx"
Cohesion: 0.40
Nodes (5): alt, contentType, Image(), montserrat(), size

### Community 168 - "binder/page.tsx"
Cohesion: 0.46
Nodes (7): amt(), Binder(), BinderPage(), MonthSection(), one(), RegisterTable(), TIE_STATUS

### Community 169 - "ai-oauth.test.ts"
Cohesion: 0.36
Nodes (6): approve(), as(), later(), NOW, root, sha()

### Community 170 - "ai-employees.test.ts"
Cohesion: 0.22
Nodes (5): BOOKS, CLIENT_RECORDS, DOCUMENT_RECORDS, OWN, root

### Community 171 - "Building UIs with BoardUI"
Cohesion: 0.29
Nodes (7): BoardUI Pro, Building UIs with BoardUI, Choosing components, Design rules, Going deeper, Known gotchas, The workflow

### Community 172 - "workpapers/load.ts"
Cohesion: 0.18
Nodes (18): RegisterLine, Adjustment, c(), loadPeriodFile(), monthEnd(), PeriodFile, quarterStart(), MonthActivity (+10 more)

### Community 173 - "app/documents/page.tsx"
Cohesion: 0.09
Nodes (39): ClientSelect(), ApprovedTable(), BOOKED_TYPES, bundleLabels(), ClientList(), ClientPending(), confirmedMonths(), Documents() (+31 more)

### Community 174 - "catch-up-actions.ts"
Cohesion: 0.48
Nodes (6): amount, CatchUpState, confirmCatchUpAction(), recordCatchUpAction(), refresh(), text()

### Community 175 - "acting-approver.test.ts"
Cohesion: 0.29
Nodes (3): as(), root, signIn()

### Community 176 - "app/settings/page.tsx"
Cohesion: 0.22
Nodes (16): RemoveHolidayButton(), appliesTo(), DeadlineSettings(), fmtDate(), kindLabel, periodNote(), Rule, describeDue() (+8 more)

### Community 177 - "approval-memo.tsx"
Cohesion: 0.18
Nodes (13): amt(), ApprovalMemo(), Db, TIE, ReviewNote, approvalMemo(), Memo, MemoInput (+5 more)

### Community 178 - "cwt-forms.tsx"
Cohesion: 0.57
Nodes (5): Rematch2307Button(), CwtActionState, markCwtFollowedUp(), rematch2307(), trackerPath()

### Community 179 - "Payment Proof Clerk's desk"
Cohesion: 0.13
Nodes (12): Payment proofs, Rules, Steps, How you work, Your job, 1. The payment mailbox (once; docs/SETUP.md → *Payment confirmations mailbox*), 2. TalloCPA OS: Settings → AI employees → **Payment Proof Clerk**, Before you start (+4 more)

### Community 180 - "vitest"
Cohesion: 0.02
Nodes (57): pg, vitest, outDir, pkgDir, require, { version }, dir, ctx (+49 more)

### Community 181 - "leads/actions.ts"
Cohesion: 0.14
Nodes (30): PLACES, assignReviewerAction(), bookingLinkAction(), cancelCallAction(), convertLeadAction(), emailProposalAction(), LeadState, markLostAction() (+22 more)

### Community 182 - "payment-forms.tsx"
Cohesion: 0.22
Nodes (19): PaymentSettings(), accountSchema, addPaymentAccountAction(), movePaymentAccountAction(), PaymentSettingsState, QR_TYPES, refresh(), replaceQrAction() (+11 more)

### Community 183 - "onboarding/ai-tools.ts"
Cohesion: 0.11
Nodes (19): DraftLine, AiOnboardingFacts, cents(), checklistOf(), DRAFT_KINDS, draftBody(), draftInput, DraftInput (+11 more)

### Community 184 - "rates.ts"
Cohesion: 0.23
Nodes (19): AmountRate, CorporateRate, corporateRates(), eightPercentRate(), graduatedIncomeTax(), IncomeTaxTable, mcitRate(), percentageTaxNonbankRate() (+11 more)

### Community 185 - "books/periods.ts"
Cohesion: 0.52
Nodes (5): BOOKS_MONTH_STATUS_LABELS, isLocked(), monthsInPeriod(), onlyBooksReady(), periodLocked()

### Community 186 - "review.ts"
Cohesion: 0.43
Nodes (5): ALWAYS, refsToSign(), reviewGaps(), SIGNED_REFS, quiet

### Community 187 - "documents/labels.ts"
Cohesion: 0.06
Nodes (71): DocReviewActions(), Doc, DocumentsCard(), when(), addBundleInvoiceAction(), deleteBundleInvoiceAction(), pageOf(), setBundlePageAction() (+63 more)

### Community 188 - "social-button.tsx"
Cohesion: 0.20
Nodes (12): DARK_INVERTED_BRANDS, SocialBrand, SocialBrandConfig, SocialButtonAppearance, SocialButtonBaseProps, SocialButtonLinkProps, SocialButtonProps, SocialButtonSize (+4 more)

### Community 189 - "calendar/ai-tools.ts"
Cohesion: 0.20
Nodes (11): mySchedule, asDate(), isoDay(), KIND_ORDER, manilaDay, manilaTime, SCHEDULE_MAX_DAYS, ScheduleItem (+3 more)

### Community 190 - "contribution-remittances.test.ts"
Cohesion: 0.40
Nodes (3): as(), postRun(), root

### Community 191 - "returns-sign-off.test.ts"
Cohesion: 0.40
Nodes (3): as(), attach(), root

### Community 192 - "profile.ts"
Cohesion: 0.06
Nodes (58): BrandSettingsState, finishBrandUpload(), refresh(), saveBrandSectionAction(), SAVED, StartBrandUpload, startBrandUpload(), BrandFileUpload() (+50 more)

### Community 193 - "proof-upload.tsx"
Cohesion: 0.47
Nodes (5): METHODS, ProofUpload(), send(), ProofState, startProofUpload()

### Community 194 - "bir-mail-clerk/README.md"
Cohesion: 0.17
Nodes (9): BIR mail, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), BIR Mail Clerk's desk, Check it (+1 more)

### Community 195 - "registration-runner/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Registration Runner's desk, Set up the desk (Cowork, once), Registration check, Rules (+1 more)

### Community 196 - "quote/page.tsx"
Cohesion: 0.14
Nodes (22): COMPLEXITY_LABEL, Lines(), Preview(), QuotePreviewPage(), QuoteView(), TAXPAYER_LABEL, Total(), complexity() (+14 more)

### Community 197 - "onboarding-officer/project-instructions.md"
Cohesion: 0.15
Nodes (10): Onboard a client, Rules, Steps, How you work, Never, Your job, Before you start (TalloCPA OS), Check it (+2 more)

### Community 198 - "formatAmount"
Cohesion: 0.23
Nodes (14): blankLine(), InvoiceForm(), InvoiceFormValue, fmt(), OpenInvoice, SettlementForm(), SettlementFormValue, BookingFields() (+6 more)

### Community 199 - "safeguards.ts"
Cohesion: 0.10
Nodes (30): invoiceLabel(), MissingNumber, MissingRange, missingRanges(), monthTimeline(), PLAIN, plainForm(), none (+22 more)

### Community 200 - "names.ts"
Cohesion: 0.38
Nodes (5): PARTICLES, PersonName, splitPersonName(), SUFFIXES, tidy()

### Community 201 - "post-button.tsx"
Cohesion: 0.70
Nodes (3): postPayrollAction(), PostState, PostPayrollButton()

### Community 206 - "sign-in-form.tsx"
Cohesion: 0.22
Nodes (13): code, email, sendSignInEmail(), SignInState, signInWithGoogle(), verifySignInCode(), errors, Form() (+5 more)

### Community 208 - "proposal-view.tsx"
Cohesion: 0.15
Nodes (19): PriceRow, metadata, Proposal(), ProposalPage(), jobName(), lineName(), longDate(), money() (+11 more)

### Community 210 - "filings/actions.ts"
Cohesion: 0.27
Nodes (12): advanceFilingAction(), amendFilingAction(), amount, reviewHolding(), stepData(), text(), tieOutsBlocking(), workpapersFrom() (+4 more)

### Community 213 - "holiday-list.ts"
Cohesion: 0.26
Nodes (10): easterSunday(), HolidayKind, HolidayRule, holidayYear(), iso(), normalizeRdo(), STANDARD_HOLIDAYS, StandardHoliday (+2 more)

### Community 214 - "access.ts"
Cohesion: 0.18
Nodes (20): AccessOptions(), AccessRowForm(), AddBusinessForm(), Business, ContactDetailsForm(), NewContactForm(), RemoveBusinessButton(), Result() (+12 more)

### Community 218 - "books-migration.test.ts"
Cohesion: 0.50
Nodes (3): approved(), as(), root

### Community 219 - "tests/books.test.ts"
Cohesion: 0.50
Nodes (3): approved(), as(), root

### Community 221 - "workpapers.test.ts"
Cohesion: 0.50
Nodes (3): as(), bookedDoc(), root

### Community 223 - "workpapers/page.tsx"
Cohesion: 0.16
Nodes (23): ExplainState, explainTieAction(), noteAction(), raiseNoteAction(), SIGNED, signWorkpaperAction(), tickAdjustmentAction(), ExplainForm() (+15 more)

## Knowledge Gaps
- **32 isolated node(s):** `RFC-822`, `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY`, `npx`, `RFC-2047` (+27 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1990 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `form-2307.ts`, `client`, `module-pages.tsx`, `quote.ts`, `clients/[id]/page.tsx`, `Badge`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `fees/types.ts`, `form-1604e.ts`, `ocr/run.ts`, `credentials.ts`, `steps.ts`, `public.ts`, `requireStaff`, `webhook.ts`, `registrations/[id]/page.tsx`, `payroll/data.ts`, `fees/[id]/page.tsx`, `SourceDocument`, `returns/load.ts`, `review-form.tsx`, `ledger/data.ts`, `people/schema.ts`, `lock-bar.tsx`, `returns/books.test.ts`, `supabaseServer`, `Centavos`, `safeguards-load.ts`, `fixed-assets/page.tsx`, `authorize/page.tsx`, `Card`, `notes.ts`, `parties/[id]/page.tsx`, `portal/reports/page.tsx`, `settings/actions.ts`, `idle-watcher.tsx`, `document-scanner.tsx`, `intake-picker.tsx`, `sign-off.ts`, `ledger/books.ts`, `deadlines/page.tsx`, `calendar/staff.ts`, `statements/[id]/page.tsx`, `addDays`, `year-end/page.tsx`, `payment-proof/poll.ts`, `portal/page.tsx`, `opening.ts`, `marketing/attribution.ts`, `package.json`, `notification-bell.tsx`, `tieouts.test.ts`, `onboarding/page.tsx`, `batch/register.ts`, `[clientId]/page.tsx`, `read.test.ts`, `return-file-actions.ts`, `tax-codes.ts`, `invoice-pages.tsx`, `collections/ai-tools.ts`, `blocks.tsx`, `clients/actions.ts`, `tasks/page.tsx`, `payroll/forms.tsx`, `work/load.ts`, `supabaseAdmin`, `server-only`, `registration/ai-tools.ts`, `index.ts`, `pre-review-tools.ts`, `template.ts`, `filings/[id]/page.tsx`, `move-bar.tsx`, `cycle/page.tsx`, `books/export/route.ts`, `portalContext`, `calendar/page.tsx`, `portal-billing.test.ts`, `handler.ts`, `register/page.tsx`, `ai-oauth.test.ts`, `ai-employees.test.ts`, `app/documents/page.tsx`, `acting-approver.test.ts`, `app/settings/page.tsx`, `approval-memo.tsx`, `onboarding/ai-tools.ts`, `rates.ts`, `books/periods.ts`, `review.ts`, `documents/labels.ts`, `calendar/ai-tools.ts`, `contribution-remittances.test.ts`, `returns-sign-off.test.ts`, `profile.ts`, `quote/page.tsx`, `safeguards.ts`, `names.ts`, `filings/actions.ts`, `holiday-list.ts`, `books-migration.test.ts`, `tests/books.test.ts`, `workpapers.test.ts`?**
  _High betweenness centrality (0.128) - this node is a cross-community bridge._
- **What connects `RFC-822`, `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY` to the rest of the system?**
  _32 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `form-2307.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07511737089201878 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `form-2307.ts`, `module-pages.tsx`, `quote.ts`, `dependencies`, `manilaToday`, `clients/[id]/page.tsx`, `Badge`, `books/forms.tsx`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `fees/types.ts`, `steps.ts`, `requireStaff`, `leads/[id]/page.tsx`, `registrations/[id]/page.tsx`, `payroll/data.ts`, `fees/[id]/page.tsx`, `returns/load.ts`, `review-form.tsx`, `app/layout.tsx`, `lock-bar.tsx`, `marketing/page.tsx`, `supabaseServer`, `fixed-assets/page.tsx`, `authorize/page.tsx`, `@remixicon/react`, `Card`, `notes.ts`, `parties/[id]/page.tsx`, `how-we-work/page.tsx`, `app/settings/notifications/page.tsx`, `cx.ts`, `modal.tsx`, `button.tsx`, `portal/reports/page.tsx`, `idle-watcher.tsx`, `document-scanner.tsx`, `intake-picker.tsx`, `bir-mail/[id]/page.tsx`, `documents/[id]/page.tsx`, `ledger/books.ts`, `deadlines/page.tsx`, `cx`, `calendar/staff.ts`, `statements/[id]/page.tsx`, `Button`, `year-end/page.tsx`, `portal/page.tsx`, `collections/forms.tsx`, `package.json`, `notification-bell.tsx`, `onboarding/page.tsx`, `batch/register.ts`, `getIdentity`, `[clientId]/page.tsx`, `tax-codes.ts`, `invoice-pages.tsx`, `runner-drafts.tsx`, `blocks.tsx`, `clients/actions.ts`, `tasks/page.tsx`, `Notice`, `payroll/forms.tsx`, `2316/page.tsx`, `supabaseAdmin`, `site-document.tsx`, `filings/[id]/page.tsx`, `move-bar.tsx`, `cycle/page.tsx`, `[key]/page.tsx`, `portalContext`, `deadlines/actions.ts`, `calendar/page.tsx`, `register/page.tsx`, `binder/page.tsx`, `app/documents/page.tsx`, `app/settings/page.tsx`, `cwt-forms.tsx`, `payment-forms.tsx`, `documents/labels.ts`, `social-button.tsx`, `profile.ts`, `proof-upload.tsx`, `quote/page.tsx`, `formatAmount`, `post-button.tsx`, `sign-in-form.tsx`, `proposal-view.tsx`, `access.ts`, `workpapers/page.tsx`?**
  _High betweenness centrality (0.109) - this node is a cross-community bridge._
- **Should `client` be split into smaller, more focused modules?**
  _Cohesion score 0.03701298701298701 - nodes in this community are weakly interconnected._
- **Why does `next` connect `supabaseServer` to `form-2307.ts`, `module-pages.tsx`, `dependencies`, `manilaToday`, `clients/[id]/page.tsx`, `Badge`, `books/forms.tsx`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `fees/types.ts`, `credentials.ts`, `steps.ts`, `requireOwner`, `requireStaff`, `webhook.ts`, `leads/[id]/page.tsx`, `registrations/[id]/page.tsx`, `payroll/data.ts`, `fees/[id]/page.tsx`, `returns/load.ts`, `review-form.tsx`, `ledger/data.ts`, `people/schema.ts`, `app/layout.tsx`, `lock-bar.tsx`, `marketing/page.tsx`, `lib/books/actions.ts`, `fixed-assets/page.tsx`, `authorize/page.tsx`, `Card`, `transactions-actions.ts`, `parties/[id]/page.tsx`, `app/settings/notifications/page.tsx`, `modal.tsx`, `portal/reports/page.tsx`, `settings/actions.ts`, `idle-watcher.tsx`, `intake-picker.tsx`, `form-2316.tsx`, `bir-mail/[id]/page.tsx`, `documents/[id]/page.tsx`, `ledger/books.ts`, `deadlines/page.tsx`, `cx`, `calendar/staff.ts`, `statements/[id]/page.tsx`, `react`, `Button`, `year-end/page.tsx`, `payment-proof/poll.ts`, `portal/page.tsx`, `collections/forms.tsx`, `marketing/attribution.ts`, `package.json`, `notification-bell.tsx`, `onboarding/page.tsx`, `batch/register.ts`, `getIdentity`, `[clientId]/page.tsx`, `return-file-actions.ts`, `invoice-pages.tsx`, `runner-drafts.tsx`, `blocks.tsx`, `clients/actions.ts`, `tasks/page.tsx`, `Notice`, `payroll/forms.tsx`, `2316/page.tsx`, `supabaseAdmin`, `server-only`, `site-document.tsx`, `proof-actions.ts`, `filings/[id]/page.tsx`, `move-bar.tsx`, `cycle/page.tsx`, `[key]/page.tsx`, `books/export/route.ts`, `portalContext`, `deadlines/actions.ts`, `calendar/page.tsx`, `register/page.tsx`, `opengraph-image.tsx`, `binder/page.tsx`, `app/documents/page.tsx`, `catch-up-actions.ts`, `app/settings/page.tsx`, `approval-memo.tsx`, `cwt-forms.tsx`, `leads/actions.ts`, `payment-forms.tsx`, `documents/labels.ts`, `profile.ts`, `proof-upload.tsx`, `quote/page.tsx`, `post-button.tsx`, `sign-in-form.tsx`, `proposal-view.tsx`, `filings/actions.ts`, `access.ts`, `workpapers/page.tsx`?**
  _High betweenness centrality (0.098) - this node is a cross-community bridge._
- **Should `migrate.yml` be split into smaller, more focused modules?**
  _Cohesion score 0.07407407407407407 - nodes in this community are weakly interconnected._