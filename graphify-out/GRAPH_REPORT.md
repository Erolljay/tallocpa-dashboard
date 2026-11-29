# Graph Report - tallocpa-dashboard  (2026-11-29)

## Corpus Check
- 1264 files · ~1,059,753 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 23 file(s) not represented in the graph (top: .css 11, (none) 5, .woff2 3)

## Summary
- 7753 nodes · 26546 edges · 219 communities (201 shown, 18 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 251 edges (avg confidence: 0.85)
- Token cost: 240,974 input · 0 output

## Graph Freshness
- Built from commit: `50f3e7b6`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- LinkButton
- client
- migrate.yml
- form-1601c.ts
- quote/page.tsx
- portalContext
- TypeScript Config
- CI Workflow
- Free components
- Deadline Engine Docs
- opening.ts
- Sign-in & Setup Docs
- Badge
- Sign-off, Ledger & Payments
- rules.ts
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
- next
- form-1604e.ts
- gemini.ts
- [key]/page.tsx
- handler.ts
- requireStaff
- marketing/page.tsx
- fixed-assets/page.tsx
- returns/types.ts
- webhook.ts
- vat.ts
- validate-coverage-ledger.cjs
- app/settings/page.tsx
- fees/[id]/page.tsx
- payroll/types.ts
- source.ts
- z-reading/fields.ts
- books/forms.tsx
- clients/[id]/page.tsx
- portal/page.tsx
- validate-findings.cjs
- settlement-pages.tsx
- Apple Design
- app/page.tsx
- vitest
- Card
- marketing/ai-tools.ts
- safeguards.ts
- blocks.tsx
- Rules
- Animation Performance
- ledger/types.ts
- stat-cards.tsx
- lib/books/actions.ts
- supabaseServer
- Centavos
- tin.ts
- how-we-work/page.tsx
- registration/ai-tools.ts
- cx
- Pro components
- modal.tsx
- button.tsx
- portal/reports/page.tsx
- register-xlsx.ts
- portal/layout.tsx
- document-scanner.tsx
- intake-picker.tsx
- form-2316.tsx
- ingest.ts
- arap.ts
- Recipes
- server-only
- BoardUI page patterns
- Pro templates
- return-file-actions.ts
- ledger/books.ts
- acting-approver/page.tsx
- combobox.tsx
- env.ts
- boardui
- parallel-run.tsx
- approval-memo.tsx
- filings/run.ts
- gap/page.tsx
- react
- year-end/page.tsx
- Opening balances: checklist for any cut-off
- payment-proof/poll.ts
- board.ts
- [id]/books/page.tsx
- link-upload.tsx
- zod
- apply-migrations.sh
- [clientId]/[year]/page.tsx
- package.json
- onboarding/ai-tools.ts
- register/page.tsx
- documents/[id]/page.tsx
- batch/register.ts
- Staff and Owner UX review (Phase 1)
- @remixicon/react
- Collections Clerk's desk
- [id]/review-form.tsx
- read.test.ts
- move-bar.tsx
- formatAmount
- Skeleton
- invoice-pages.tsx
- steps.ts
- transactions-actions.ts
- filed-returns.ts
- batch/review.ts
- tasks/page.tsx
- pre-review-assistant/README.md
- money.ts
- business-switcher.tsx
- payroll/data.ts
- notes.ts
- auth-templates.ts
- supabaseAdmin
- chief-of-staff/README.md
- dispatch.ts
- template.ts
- authority-templates.ts
- ref_node_path
- pre-review-tools.ts
- document-clerk/README.md
- documents/actions.ts
- quote.ts
- ledger/data.ts
- cycle/page.tsx
- cancel-server.ts
- leads/page.tsx
- proposal-view.tsx
- validate-findings.test.cjs
- Rework: one flow from lead to year-end
- validate-coverage-ledger.test.cjs
- calendar/page.tsx
- portal-billing.test.ts
- protocol.ts
- books/periods.ts
- opengraph-image.tsx
- notification-bell.tsx
- lead-attribution.test.ts
- Security Audit
- step-files.tsx
- workpapers/load.ts
- app/documents/page.tsx
- ticked-allocation.test.ts
- acting-approver.test.ts
- [draft]/page.tsx
- portal/layout.tsx
- Payment Proof Clerk's desk
- site-document.tsx
- holiday-list.ts
- rates.ts
- ui.ts
- ATTACK-CLASSES.md
- addDays
- calendar/schedule.ts
- contribution-remittances.test.ts
- profile.ts
- bir-mail-clerk/README.md
- registration-runner/README.md
- social-button.tsx
- onboarding-officer/project-instructions.md
- toCentavos
- ocr/fields.ts
- batch-reviewer/README.md
- Client-Side and Browser Hunting
- templates/README.md
- books/data.ts
- Desktop, Mobile, and Local IPC Hunting
- collections/ai-tools.ts
- Memory Safety, Binary, and Kernel Hunting
- preflightJsonText
- seed.ts
- ai-desks/README.md
- AI, LLM, and Agent Hunting
- Cloud and Deployment Hunting
- Vulnerability Hunting
- Protocols, RPC, and Messaging Hunting
- Resource Exhaustion and Availability Hunting
- HTTP-Protocol and Authentication Hunting
- Data Isolation and Lifecycle Hunting
- Supply Chain and Release Hunting
- Validation, Structured Output, Verification, and Reporting
- workpapers/page.tsx
- ref_node_fs
- payroll/forms.tsx
- ledger.test.ts
- binder/page.tsx
- parallel-run.test.ts
- returns-sign-off.test.ts
- portal-sw.js

## God Nodes (most connected - your core abstractions)
1. `supabaseServer()` - 472 edges
2. `cx` - 329 edges
3. `react` - 314 edges
4. `Notice()` - 309 edges
5. `Button()` - 296 edges
6. `next` - 287 edges
7. `Skeleton()` - 282 edges
8. `vitest` - 242 edges
9. `Card()` - 221 edges
10. `Badge()` - 214 edges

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

## Communities (219 total, 18 thin omitted)

### Community 0 - "LinkButton"
Cohesion: 0.07
Nodes (59): BooksContext, one(), Certificates(), Staff2307Page(), Print(), Print2307Page(), load2307Staff(), print2307Href() (+51 more)

### Community 1 - "client"
Cohesion: 0.29
Nodes (3): bundle(), Part, root

### Community 2 - "migrate.yml"
Cohesion: 0.07
Nodes (26): concurrency, cancel-in-progress, group, default, description, type, SUPABASE_DB_URL, dry_run (+18 more)

### Community 3 - "form-1601c.ts"
Cohesion: 0.11
Nodes (46): EmployerCard(), GET(), ListRow, ORDER, Remittance(), RemittancePage(), STEPS, Remittances() (+38 more)

### Community 4 - "quote/page.tsx"
Cohesion: 0.13
Nodes (23): COMPLEXITY_LABEL, Lines(), Preview(), QuotePreviewPage(), QuoteView(), TAXPAYER_LABEL, Total(), TAXPAYER_TYPES (+15 more)

### Community 6 - "portalContext"
Cohesion: 0.05
Nodes (65): Detail(), maskNumber(), StatementPage(), AuditRow, Contact(), ContactPage(), day, when (+57 more)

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

### Community 11 - "opening.ts"
Cohesion: 0.12
Nodes (23): CheckedOpening, checkOpening(), fmt(), ItemRow, OpeningItem, OpeningLine, openingPayload(), sheetOf() (+15 more)

### Community 12 - "Sign-in & Setup Docs"
Cohesion: 0.20
Nodes (9): First Owner Bootstrap (staff_profiles insert), Google OAuth Sign-In, Magic Link Email with 6-digit Code, Resend Custom SMTP, Setup Guide, Vercel Deployment (app.tallocpa.com), ocr-provider Interface (Gemini paid tier), Technology Stack (+1 more)

### Community 13 - "Badge"
Cohesion: 0.06
Nodes (77): ClientList(), ClientsPage(), Row, SORTS, STATUS_GROUPS, Contacts(), ContactsPage(), SORTS (+69 more)

### Community 14 - "Sign-off, Ledger & Payments"
Cohesion: 0.25
Nodes (8): Amendment Workflow, Bookkeeping (Phase 1B double-entry ledger), Collections & Statement of Account, Payment Check at Owner Approval, Period Lock, Roles: Owner, Acting Approver, Reviewer, Staff, Client User, Sign-Off Chain, Tax Computation & Returns

### Community 15 - "rules.ts"
Cohesion: 0.10
Nodes (38): RFC-7636, RFC-8414, allowAction(), check(), Checked, ConsentState, denyAction(), ConsentForm() (+30 more)

### Community 16 - "Brand, Fees & Service Lines"
Cohesion: 0.29
Nodes (7): Brands & Firm Settings, Clients & Engagements, Appendix A: Draft Fee Bands, Fee Schedule & Pricing, Gross Receipts Watch (P2.5M warning before P3M VAT), Service Lines, Website Calculator Review Findings

### Community 17 - "Portal, OCR & Scores"
Cohesion: 0.38
Nodes (7): Client Compliance Score (green/yellow/red), Client Portal, Dashboards & Scores, Assigning an Uploaded Document to a Period, Monthly Cycle & Cutoff, OCR Intake & Review Queue, Prior-Year Exceptions Queue

### Community 18 - "statements.ts"
Cohesion: 0.07
Nodes (50): PortalReport(), Report(), when(), FinancialStatementsView(), StatementTable(), CASH_FLOW_CLASSES, CashFlowClass, defaultCashFlow() (+42 more)

### Community 19 - "Data Model & Security Docs"
Cohesion: 0.33
Nodes (4): Supabase Project Setup (Singapore), Data Model (first draft), Notifications & Automation (Resend, n8n plumbing only), Privacy, Security, Retention

### Community 20 - "income.ts"
Cohesion: 0.10
Nodes (55): BirLineKey, balanceSheet(), compute1701(), compute1702RT(), deductionSchedule(), empty(), inputs1701(), inputs1702RT() (+47 more)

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
Cohesion: 0.07
Nodes (55): Cwt2307TrackerPage(), Tracker(), amount(), CwtMatch(), dateFmt, InvoiceList(), showDate(), CwtFollowUpForm() (+47 more)

### Community 41 - "scores/page.tsx"
Cohesion: 0.11
Nodes (32): OcrRate, Queue, QueueCell(), waited(), ClientRow, order, PartCell(), ScoredClient (+24 more)

### Community 42 - "compare.ts"
Cohesion: 0.06
Nodes (71): ParallelRun(), ParallelRunPage(), quarterMonths(), th(), Atcs(), Diff(), Documents(), FigureRows() (+63 more)

### Community 43 - "next"
Cohesion: 0.07
Nodes (44): acceptBirMailMatchAction(), attachBirConfirmationAction(), BirMailState, checkBirMailboxAction(), dismissBirMailAction(), linkBirMailAction(), uuid, AttachProofState (+36 more)

### Community 44 - "form-1604e.ts"
Cohesion: 0.04
Nodes (85): branchOfTin(), payeeKeyOf(), tinHasBranch(), client, form1701, form1702RT, BUSINESS_TAX_FORMS, form1701Q (+77 more)

### Community 45 - "gemini.ts"
Cohesion: 0.07
Nodes (42): GET(), maxDuration, batchKey(), chunkBySize(), collectBatches(), matchReplies(), readNow(), replyProvider() (+34 more)

### Community 46 - "[key]/page.tsx"
Cohesion: 0.06
Nodes (79): RFC-2606, addWorkforceAction(), AiState, assignClientAction(), createAiLogin(), createKeyAction(), disconnectAppAction(), fieldErrors() (+71 more)

### Community 47 - "handler.ts"
Cohesion: 0.03
Nodes (70): RFC-9728, copy(), hashKey(), isKeyShaped(), keyMatches(), newKey(), asAi(), borrow() (+62 more)

### Community 48 - "requireStaff"
Cohesion: 0.05
Nodes (90): ClientReturnsPage(), FilingRow, Returns(), Client, CollectionsPage(), OpenDue, Overview(), Stat() (+82 more)

### Community 50 - "marketing/page.tsx"
Cohesion: 0.11
Nodes (42): GET(), Link, acceptProposalAction(), AcceptState, pageAttribution(), previewQuoteAction(), PreviewState, quoteFields() (+34 more)

### Community 51 - "fixed-assets/page.tsx"
Cohesion: 0.10
Nodes (30): blankLine(), InvoiceForm(), InvoiceFormValue, addOpeningAssetAction(), AssetState, refresh(), runDepreciationAction(), setupAssetAction() (+22 more)

### Community 52 - "returns/types.ts"
Cohesion: 0.09
Nodes (46): addChargeAction(), applyCreditAction(), approveLateSurchargeAction(), clearRemittedAction(), date, depositSchema, markRemittedAction(), MoneyState (+38 more)

### Community 53 - "webhook.ts"
Cohesion: 0.06
Nodes (67): maxDuration, POST(), metadata, Upload(), UploadLinkPage(), Item, LinkUpload(), send() (+59 more)

### Community 54 - "vat.ts"
Cohesion: 0.12
Nodes (55): tin9(), tinDashed(), tinDigits(), annualAttachments(), costsOf(), incomeAttachments(), salesOf(), compute() (+47 more)

### Community 55 - "validate-coverage-ledger.cjs"
Cohesion: 0.12
Nodes (41): ATTEMPT_FIELDS, ATTEMPT_STATUSES, canonicalCoverageId(), collectUnitErrors(), createErrorList(), encodeCanonicalRef(), escapeUnsafeDiagnosticCharacters(), fs (+33 more)

### Community 56 - "app/settings/page.tsx"
Cohesion: 0.11
Nodes (37): appliesTo(), DeadlineSettings(), fmtDate(), kindLabel, OcrSettings(), PaymentSettings(), periodNote(), SettingsPage() (+29 more)

### Community 57 - "fees/[id]/page.tsx"
Cohesion: 0.07
Nodes (58): activateAction(), createFromTemplateAction(), deleteDraftAction(), FeeFormState, newDraftSchema, refresh(), savePricesAction(), saveSettingsAction() (+50 more)

### Community 58 - "payroll/types.ts"
Cohesion: 0.11
Nodes (22): cellText(), CheckedEmployees, checkEmployeeImport(), code(), EMPLOYEE_IMPORT_COLUMNS, EMPLOYEE_SHEET, EmployeeImportRow, readEmployeeFile() (+14 more)

### Community 59 - "source.ts"
Cohesion: 0.08
Nodes (43): newDocs(), oldDocs(), qapBuckets(), sawtBuckets(), ATC_MASTER, AtcInfo, lookupAtc(), normalizeAtc() (+35 more)

### Community 60 - "z-reading/fields.ts"
Cohesion: 0.13
Nodes (20): checkFields(), Issue, num(), msgs(), ok, dateFarFromMonth(), iso(), month() (+12 more)

### Community 61 - "books/forms.tsx"
Cohesion: 0.10
Nodes (52): Accounts(), AccountsPage(), GROUPS, ArapState, changeBooksStartAction(), checkArapFile(), checkOpeningFile(), closeYearAction() (+44 more)

### Community 62 - "clients/[id]/page.tsx"
Cohesion: 0.11
Nodes (33): removeAssignmentAction(), ClientTab, ClientTabs(), UNDER, RemoveAssignmentButton(), RemoveClientUserButton(), StatusButton(), NotesCard() (+25 more)

### Community 63 - "portal/page.tsx"
Cohesion: 0.06
Nodes (63): approveDocumentAction(), Lines(), lineStyle, Problems(), sameFigures(), Schedule(), when(), Worksheet() (+55 more)

### Community 64 - "validate-findings.cjs"
Cohesion: 0.10
Nodes (39): canonicalKey(), append(), encode(), codePointLength(), collect(), collectDataLimitErrors(), collectFindingSemanticErrors(), collectSchemaErrors() (+31 more)

### Community 65 - "settlement-pages.tsx"
Cohesion: 0.11
Nodes (21): PaymentsNewPage(), PaymentsListPage(), PaymentsEditPage(), PaymentsViewPage(), ReceiptsNewPage(), ReceiptsListPage(), ReceiptsEditPage(), ReceiptsViewPage() (+13 more)

### Community 66 - "Apple Design"
Cohesion: 0.09
Nodes (21): 10. Gesture design details (the "feel" checklist), 11. Frame-level smoothness, 12. Materials & depth — translucency conveys hierarchy, 13. Multimodal feedback — motion + sound + haptics, 14. Reduced motion & accessibility, 15. Typography — optical sizing, tracking, leading, 16. Design foundations — the eight principles, 17. Process (+13 more)

### Community 67 - "app/page.tsx"
Cohesion: 0.10
Nodes (34): addContactBusinessAction(), ContactFormState, createContactAction(), errorsOf(), refresh(), removeContactBusinessAction(), saveContactDetailsAction(), updateContactAccessAction() (+26 more)

### Community 68 - "vitest"
Cohesion: 0.18
Nodes (18): year, individual, individual, amounts(), cert2307(), ctxFor(), doc(), DocInput (+10 more)

### Community 69 - "Card"
Cohesion: 0.08
Nodes (49): statementLinkAction(), ClientCollectionsPage(), Deposit, Detail(), Due, maskNumber(), ApplyCreditButton(), VoidDepositForm() (+41 more)

### Community 70 - "marketing/ai-tools.ts"
Cohesion: 0.09
Nodes (24): day, draftFollowUp, draftProposal, feeSchedule, firmProfile, FOLLOW_UP_KIND, lead, leadId (+16 more)

### Community 71 - "safeguards.ts"
Cohesion: 0.08
Nodes (42): TAX_TYPES, CoverageClient, coverageGaps(), Gap, GapKind, line(), longDay(), NEEDS (+34 more)

### Community 72 - "blocks.tsx"
Cohesion: 0.05
Nodes (96): metadata, QuotesClosed(), Start(), StartPage(), robots(), AboutPage(), HOW, metadata (+88 more)

### Community 73 - "Rules"
Cohesion: 0.09
Nodes (20): caveman, Example output, How to invoke, See also, What it does, 1. Answer first, 2. Kill ceremony, 3. Short word (+12 more)

### Community 74 - "Animation Performance"
Cohesion: 0.11
Nodes (17): Animation Performance, Hard Rules, Initial Response, Operating Posture, Phase 1: Find what animates, Phase 2: Diagnose, Phase 3: Report, React: Don't Animate Through State (+9 more)

### Community 75 - "ledger/types.ts"
Cohesion: 0.08
Nodes (45): ChangeBooksStartForm(), Access, OpeningChecklist(), STATUS, loadAssets(), Row, accumulated(), Asset (+37 more)

### Community 76 - "stat-cards.tsx"
Cohesion: 0.05
Nodes (49): DashboardStat, icons, DEFAULT_FOOTER_STATS, DEFAULT_STATS, DELTA_STYLES, DeltaPill(), FooterStatCard(), IconComponent (+41 more)

### Community 77 - "lib/books/actions.ts"
Cohesion: 0.10
Nodes (42): decideUnlockAction(), lockMonthAction(), LockState, refresh(), requestLockAction(), requestUnlockAction(), run(), text() (+34 more)

### Community 78 - "supabaseServer"
Cohesion: 0.06
Nodes (52): addEngagementAction(), assignStaffAction(), ClientStatusTarget, createClientAction(), fieldErrors(), FormState, setCatchUpAction(), setClientStatusAction() (+44 more)

### Community 79 - "Centavos"
Cohesion: 0.06
Nodes (74): AlphaCols, alphaCols(), Alphalist, AlphalistAgent, alphalistCsv(), alphalistDat(), AlphalistRow, branch4() (+66 more)

### Community 80 - "tin.ts"
Cohesion: 0.11
Nodes (34): VerifyButton(), fmtDate(), PartyDetail(), PartyPage(), datAddress(), datNameCols(), displayName(), fullAddress() (+26 more)

### Community 81 - "how-we-work/page.tsx"
Cohesion: 0.12
Nodes (35): HowWeWorkPage(), metadata, Pair(), Split(), step(), StepText(), TimelineFigure(), Chip() (+27 more)

### Community 82 - "registration/ai-tools.ts"
Cohesion: 0.06
Nodes (63): StepRow, Row, CaseRow, CaseDetail, caseId, CaseListRow, CaseStepDetail, draftAuthorityDocument (+55 more)

### Community 83 - "cx"
Cohesion: 0.03
Nodes (72): computeMode(), dismiss(), emit(), getServerSnapshot(), getSnapshot(), install(), InstallPromptEvent, listeners (+64 more)

### Community 84 - "Pro components"
Cohesion: 0.06
Nodes (31): Activity Rings Card, Agent Avatar, Agent Creator, Agent Limits Card, Agent Progress, Area Chart Card, Bar List Card, Calendar (+23 more)

### Community 85 - "modal.tsx"
Cohesion: 0.08
Nodes (46): DecideUnlock(), LockControl(), LockMonth(), Message(), RequestLock(), UnlockDialog(), SearchHit, SearchKind (+38 more)

### Community 86 - "button.tsx"
Cohesion: 0.06
Nodes (37): apply(), cookieSaysCollapsed(), isCollapsed(), SidebarToggle(), subscribe(), inter, metadata, montserrat (+29 more)

### Community 87 - "portal/reports/page.tsx"
Cohesion: 0.09
Nodes (57): Portal2316(), Portal2316Page(), Books(), PortalBooks(), PortalCwt2307Page(), Tracker(), basePeriod(), HeldNote() (+49 more)

### Community 88 - "register-xlsx.ts"
Cohesion: 0.12
Nodes (30): EmployeeDetail(), EmployeePage(), NewEmployee(), NewEmployeePage(), EmployeeForm(), certificatesFromRaw(), loadPriorEmployers(), payAccountsOf() (+22 more)

### Community 89 - "portal/layout.tsx"
Cohesion: 0.11
Nodes (28): EmailSwitches(), EmailSwitchGroup, applyTheme(), applyThemeWithTransition(), createBlurCircleMask(), currentTheme(), elementCenter(), installThemeTransitionStyle() (+20 more)

### Community 90 - "document-scanner.tsx"
Cohesion: 0.18
Nodes (20): Adjuster(), DocumentScanner(), capture(), saveScan(), Stage, CV, detectDocument(), loadCv() (+12 more)

### Community 91 - "intake-picker.tsx"
Cohesion: 0.11
Nodes (28): Checkbox(), CheckboxProps, CheckboxGlyph(), CheckboxGlyphState, CheckboxSize, checkboxSizes, SelectItem(), AttributionKeeper() (+20 more)

### Community 92 - "form-2316.tsx"
Cohesion: 0.12
Nodes (27): BoardUI Pro, Building UIs with BoardUI, Choosing components, Design rules, Going deeper, Known gotchas, The workflow, PrintAll() (+19 more)

### Community 93 - "ingest.ts"
Cohesion: 0.12
Nodes (29): GET(), readBirMail, addDays(), BIR_MAIL_KINDS, classifyBirMail(), findTins(), isBirSender(), iso() (+21 more)

### Community 94 - "arap.ts"
Cohesion: 0.15
Nodes (20): accountLabel(), AGING, aging(), agingBucket(), AgingRow, CashAccount, CheckedUpdate, checkUpdate() (+12 more)

### Community 95 - "Recipes"
Cohesion: 0.15
Nodes (13): BoardUI motion reference, Charts and data, Checklist before shipping motion, Duration scale, Hover and press, Modals, Popovers, dropdowns, selects (the soft blur-in), Principles (+5 more)

### Community 96 - "server-only"
Cohesion: 0.11
Nodes (38): FirmPage(), PLACES, Places(), REVIEWER_PLACES, assignReviewerAction(), bookingLinkAction(), cancelCallAction(), convertLeadAction() (+30 more)

### Community 97 - "BoardUI page patterns"
Cohesion: 0.18
Nodes (7): BoardUI component catalog, Architecture, BoardUI theming reference, Dark mode, Rebranding, Semantic color families, Type scale

### Community 98 - "Pro templates"
Cohesion: 0.18
Nodes (11): AI Chat Template, AI Image Generation Template, AI Profile Template, Finance Dashboard Template, Home Dashboard Template, HR Management Template, Marketing Dashboard Template, Medical Report Template (+3 more)

### Community 99 - "return-file-actions.ts"
Cohesion: 0.10
Nodes (43): RFC-2047, RFC-2822, GET(), checkEsubmissionReplyAction(), markEsubmissionSentAction(), recordEsubmissionErrorsAction(), refresh(), ReturnFileState (+35 more)

### Community 100 - "ledger/books.ts"
Cohesion: 0.06
Nodes (52): BookPrint(), BookPrintPage(), PrintButton(), BookPrint(), PortalBookPrint(), PrintButton(), LooseLeafHead, LooseLeafPages() (+44 more)

### Community 101 - "acting-approver/page.tsx"
Cohesion: 0.09
Nodes (30): archiveLinkAction(), createLinkAction(), MarketingState, text(), ArchiveButton(), CopyLink(), CreateLinkForm(), N() (+22 more)

### Community 102 - "combobox.tsx"
Cohesion: 0.04
Nodes (88): react-aria-components, switchBusinessAction(), BusinessSwitcher(), ALL_BUSINESSES, PORTAL_BUSINESS_COOKIE, ChipColor, Breadcrumb(), BreadcrumbItemProps (+80 more)

### Community 103 - "env.ts"
Cohesion: 0.15
Nodes (29): disconnectCalendarAction(), GET(), GET(), disconnectMailboxAction(), uuid, GET(), GET(), accountProblem() (+21 more)

### Community 104 - "boardui"
Cohesion: 0.40
Nodes (4): DO_NOT_TRACK, NODE_USE_ENV_PROXY, npx, boardui

### Community 105 - "parallel-run.tsx"
Cohesion: 0.10
Nodes (24): maxDuration, POST(), OPTIONS, POST(), RFC-7591, OPTIONS, POST(), GET() (+16 more)

### Community 106 - "approval-memo.tsx"
Cohesion: 0.14
Nodes (25): BirMailMessagePage(), Mail, manilaDay(), Message(), BirMailPage(), MailList(), MailTable(), Row (+17 more)

### Community 107 - "filings/run.ts"
Cohesion: 0.09
Nodes (47): Rule, PlannedObligation, TimelineFiling, TimelineItem, compareIso(), IsoDate, lastDayOfMonth(), DeadlineRule (+39 more)

### Community 108 - "gap/page.tsx"
Cohesion: 0.13
Nodes (27): fieldErrors(), mergePartyAction(), PartyFormState, savePartyAction(), isSplittable(), MAX_BUNDLE_PAGES, pdfPageCount(), planRead() (+19 more)

### Community 109 - "react"
Cohesion: 0.05
Nodes (134): react, setupMissingChartsAction(), postStagedBatchAction(), BatchReviewPage(), monthLabel(), Review(), BatchReviewForm(), DiscardBatch() (+126 more)

### Community 110 - "year-end/page.tsx"
Cohesion: 0.07
Nodes (54): BooksLockBar(), ICON, LockBarFor(), MonthLock(), loadLockContext(), LockContext, BooksMonthsPage(), Months() (+46 more)

### Community 111 - "Opening balances: checklist for any cut-off"
Cohesion: 0.40
Nodes (4): Choosing the cut-off, Opening balances: checklist for any cut-off, The checklist, What the app does with a mid-year cut-off

### Community 112 - "payment-proof/poll.ts"
Cohesion: 0.08
Nodes (48): MailMessage, MailPart, get(), getAttachment(), getMessage(), GMAIL_READONLY, MAILBOX_SCOPES, recordCheck() (+40 more)

### Community 113 - "board.ts"
Cohesion: 0.20
Nodes (17): FilingGroup(), StepProgress(), CauseTag, causeTag(), DUE_GROUP_LABELS, DueGroup, FILED, FIVE_STEPS (+9 more)

### Community 114 - "[id]/books/page.tsx"
Cohesion: 0.13
Nodes (25): dayBefore(), GET(), safe(), Released, fromWorkbookData(), accountFromRow(), Amendment, AmendmentStatus (+17 more)

### Community 115 - "link-upload.tsx"
Cohesion: 0.13
Nodes (22): RFC-822, checkMailboxesNowAction(), MailboxState, setMailboxPurposesAction(), CheckMailboxesButton(), DisconnectMailboxButton(), MailboxPurposesForm(), Result() (+14 more)

### Community 116 - "zod"
Cohesion: 0.05
Nodes (67): zod, saveDraft(), batchesToReview, batchId, loadReview(), money(), readBatch, REVIEWER (+59 more)

### Community 118 - "[clientId]/[year]/page.tsx"
Cohesion: 0.19
Nodes (19): addClientFile(), KINDS, OnboardingState, refresh(), removeClientFileAction(), SalesChannelsInput, saveSalesChannelsAction(), startClientFileUpload() (+11 more)

### Community 119 - "package.json"
Cohesion: 0.04
Nodes (60): eslintConfig, dependencies, exceljs@4.4.0, @internationalized/date@^3.12.4, motion@^12.43.0, next@16.4.6, pg@^8.23.1, react@19.3.0 (+52 more)

### Community 120 - "onboarding/ai-tools.ts"
Cohesion: 0.07
Nodes (31): DRAFT_KIND_LABELS, DraftLine, NewDraft, AiOnboardingFacts, cents(), checklistOf(), DRAFT_KINDS, draftBody() (+23 more)

### Community 121 - "register/page.tsx"
Cohesion: 0.16
Nodes (16): ACCOUNTS, birLabel(), bookkeepingPart(), c(), cr(), dr(), EntryLine, KIND_LABELS (+8 more)

### Community 122 - "documents/[id]/page.tsx"
Cohesion: 0.03
Nodes (130): @remixicon/react, Doc, DocumentsCard(), when(), amt(), FixedAssets(), FixedAssetsPage(), one() (+122 more)

### Community 123 - "batch/register.ts"
Cohesion: 0.07
Nodes (50): BatchPreview, BatchState, discardBatchAction(), postBatchAction(), previewBatchAction(), readAndCheck(), Batch(), BatchPage() (+42 more)

### Community 124 - "Staff and Owner UX review (Phase 1)"
Cohesion: 0.18
Nodes (10): Build order, Capital expenditure and depreciation, Data flow: one register, Deadline safeguards, Findings, Owner's decisions (25 November 2026), Recommendations, Sidebar (+2 more)

### Community 125 - "@remixicon/react"
Cohesion: 0.10
Nodes (39): ReplyForm(), send(), uploadRequestFile(), ReturnStandingForm(), StandingUpload(), send(), METHODS, ProofUpload() (+31 more)

### Community 126 - "Collections Clerk's desk"
Cohesion: 0.14
Nodes (11): Collections run, Rules, Steps, Where to deposit, How you work, Your job, Before you start (TalloCPA OS), Check it (+3 more)

### Community 127 - "[id]/review-form.tsx"
Cohesion: 0.09
Nodes (34): ApproveItem, approveSelectedAction(), BOOKED, BulkState, INVOICED, key(), Booking, Codes (+26 more)

### Community 128 - "read.test.ts"
Cohesion: 0.05
Nodes (76): RFC-4180, exceljs, BirCategory, PayrollItem, amountOf(), applyColumns(), CATEGORY_ALIASES, columnsOf() (+68 more)

### Community 129 - "move-bar.tsx"
Cohesion: 0.26
Nodes (14): ApprovedReview(), ApprovedRow, moveSelectedAction(), MoveState, plural(), requestUnlockToDeferAction(), unapproveSelectedAction(), MoveBar() (+6 more)

### Community 130 - "formatAmount"
Cohesion: 0.13
Nodes (12): OcrManyOutput, ocrManySchema, OcrPart, page, ReadPlan, SPLIT_DOC_TYPES, OcrOutput, ocrOutputSchema (+4 more)

### Community 131 - "Skeleton"
Cohesion: 0.07
Nodes (62): BankAccountsRoute(), booksContext(), fmtDate(), SearchParams, BooksFrame(), BooksList(), Column, ListRow (+54 more)

### Community 132 - "invoice-pages.tsx"
Cohesion: 0.39
Nodes (7): daysBetween(), InvoiceForStatus, InvoiceStatus, invoiceStatus(), InvoiceStatusKind, invoiceTotals(), plural()

### Community 133 - "steps.ts"
Cohesion: 0.04
Nodes (111): StaffOptions(), addStepFile(), cancelRegistrationAction(), ClientCaseKind, completeRegistrationAction(), dtiRegisteredOn(), fieldErrors(), FormState (+103 more)

### Community 134 - "transactions-actions.ts"
Cohesion: 0.09
Nodes (10): outDir, pkgDir, require, { version }, api, ctx, fn, rows (+2 more)

### Community 135 - "filed-returns.ts"
Cohesion: 0.18
Nodes (12): ACTION_LABEL, availableActions(), FilingState, SIGN_OFF_STEPS, stepIndex(), client, owner, preparer (+4 more)

### Community 136 - "batch/review.ts"
Cohesion: 0.16
Nodes (18): AccountStatus, BatchFindings, cents(), LEGAL, money(), monthLabel(), MonthTotal, nameKey() (+10 more)

### Community 137 - "tasks/page.tsx"
Cohesion: 0.08
Nodes (52): RequestDetail(), RequestPage(), Row, registrationSteps(), STEP_STATUS, TaskRow, Tasks(), TasksPage() (+44 more)

### Community 138 - "pre-review-assistant/README.md"
Cohesion: 0.17
Nodes (9): Pre-review, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), Check it, Pre-Review Assistant's desk (+1 more)

### Community 139 - "money.ts"
Cohesion: 0.16
Nodes (13): Candidate, cents(), CLERK, FilingRow, MailDetail, mailDetail(), mailId, MailRow (+5 more)

### Community 140 - "business-switcher.tsx"
Cohesion: 0.24
Nodes (11): SignOffState, checkTone, checkWord, needsNote(), noteLabel(), noteRequired(), PaymentCheck, PaymentCheckView() (+3 more)

### Community 141 - "payroll/data.ts"
Cohesion: 0.08
Nodes (56): previewRegisterAction(), saveMonthAction(), file(), GET(), safe(), PayrollMonth(), PayrollMonthPage(), when() (+48 more)

### Community 142 - "notes.ts"
Cohesion: 0.25
Nodes (8): postPayrollAction(), PostState, PostPayrollButton(), AGENCIES, Db, LOANS, p(), Run

### Community 143 - "auth-templates.ts"
Cohesion: 0.19
Nodes (11): dir, readme, templates, afterButton(), AUTH_EMAIL_BRAND, authEmailTemplates(), AuthTemplate, escape() (+3 more)

### Community 144 - "supabaseAdmin"
Cohesion: 0.09
Nodes (43): GET(), GET(), GET(), bookDiscoveryCallAction(), Booking(), BookingPage(), metadata, when (+35 more)

### Community 145 - "chief-of-staff/README.md"
Cohesion: 0.12
Nodes (12): Format, Morning brief, Rules, Steps, How you work, When the Owner asks something else, Your job, Before you start (TalloCPA OS) (+4 more)

### Community 146 - "dispatch.ts"
Cohesion: 0.08
Nodes (47): server-only, @supabase/supabase-js, GET(), digestMessage(), DigestRow, longDay(), peso, time() (+39 more)

### Community 147 - "template.ts"
Cohesion: 0.06
Nodes (55): loadTaxOnFee(), EngagementRow, FeeGapPage(), Gap(), TaxpayerType, EstimatedProfile, estimateProfile(), ExistingClient (+47 more)

### Community 148 - "authority-templates.ts"
Cohesion: 0.20
Nodes (7): Before you start (TalloCPA OS), Check it, Set up the desk (Cowork, once), Taskman's desk (the Owner's task assistant), Rules, Steps, Taskman

### Community 149 - "ref_node_path"
Cohesion: 0.02
Nodes (61): acct(), ADVANCES_FROM, ASSETS, build(), CONTRA, COST, EQUITY, EXPENSES (+53 more)

### Community 150 - "pre-review-tools.ts"
Cohesion: 0.11
Nodes (24): compareLines(), LineChange, NEAR_SHARE, NOTABLE_AMOUNT, NOTABLE_PCT, pesos(), quarterStart(), ThresholdStatus (+16 more)

### Community 151 - "document-clerk/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Document Clerk's desk, Set up the desk (Cowork, once), Review queue, Rules (+1 more)

### Community 152 - "documents/actions.ts"
Cohesion: 0.04
Nodes (102): nextConfig, next, setIncomeTaxMethodAction(), addClientNoteAction(), amt(), CertificatesTable(), Href, LineParts() (+94 more)

### Community 153 - "quote.ts"
Cohesion: 0.08
Nodes (46): PriceRow, ProposalData, corp, items, proposal(), buildProposalQuote(), JobBand, jobField (+38 more)

### Community 155 - "ledger/data.ts"
Cohesion: 0.17
Nodes (21): AmendmentDecision(), ArapDecision(), BookPicker(), ConfirmAllButton(), ConfirmButton(), PermitForm(), RelockForm(), RepostRegisterButton() (+13 more)

### Community 156 - "cycle/page.tsx"
Cohesion: 0.39
Nodes (9): shift(), addMonths(), isWeekend(), parseIso(), toIso(), ymd(), monthChoices(), nextCutoff() (+1 more)

### Community 157 - "cancel-server.ts"
Cohesion: 0.20
Nodes (14): cancelMeetingAction(), cancelMyMeetingAction(), CancelState, BookingState, calendarNote(), CalendarOutcome, cancelledMessage(), cancelReason() (+6 more)

### Community 158 - "leads/page.tsx"
Cohesion: 0.33
Nodes (8): invoiceLabel(), MissingNumber, MissingRange, missingRanges(), monthTimeline(), PLAIN, plainForm(), none

### Community 159 - "proposal-view.tsx"
Cohesion: 0.07
Nodes (46): ProposalSent, bookedTime, Lead(), LeadPage(), LeadSource(), LeadTouch, Person, sentDate (+38 more)

### Community 160 - "validate-findings.test.cjs"
Cohesion: 0.14
Nodes (15): LIMITS, assert, confirmed(), evidence(), fs, needsValidation(), os, path (+7 more)

### Community 161 - "Rework: one flow from lead to year-end"
Cohesion: 0.13
Nodes (14): After the rework (Owner, 26 November 2026), Books (Manager.io style, staff only), Build plan, Collections and the portal, Decisions (Owner, 25 November 2026), Firm, leads, calendar, year-end, Intake and Inbox, Navigation (+6 more)

### Community 162 - "validate-coverage-ledger.test.cjs"
Cohesion: 0.11
Nodes (13): LIMITS, archivedAttempt(), assert, fs, localCheck(), os, path, sourceCheck() (+5 more)

### Community 163 - "calendar/page.tsx"
Cohesion: 0.12
Nodes (33): FormState, DisconnectButton(), addDays(), dayLabel(), ERRORS, TeamCalendar(), TeamCalendarPage(), addDays() (+25 more)

### Community 164 - "portal-billing.test.ts"
Cohesion: 0.33
Nodes (3): as(), root, signIn()

### Community 165 - "protocol.ts"
Cohesion: 0.14
Nodes (17): ERR, fail(), handleBody(), handleMessage(), Id, isRequest(), LATEST_VERSION, McpServer (+9 more)

### Community 166 - "books/periods.ts"
Cohesion: 0.31
Nodes (5): Row, QueueFiling, QueueViewer, ReviewQueue, reviewQueue()

### Community 167 - "opengraph-image.tsx"
Cohesion: 0.40
Nodes (5): alt, contentType, Image(), montserrat(), size

### Community 168 - "notification-bell.tsx"
Cohesion: 0.04
Nodes (91): GET(), SheetPreview(), emit(), listeners, markReadLocally(), notifyNotificationsChanged(), onChanged(), onFocus() (+83 more)

### Community 169 - "lead-attribution.test.ts"
Cohesion: 0.42
Nodes (6): isAlwaysLate(), isLateMonth(), LATE_SUBMITTER_RULES, LateSubmitter, lateSubmitters(), ScorecardRow

### Community 170 - "Security Audit"
Cohesion: 0.11
Nodes (18): Anti-patterns, Core principles, Cost budget, Coverage and prior runs, Full audit planning, Full audit setup, Full audit workflow, Operating modes (+10 more)

### Community 171 - "step-files.tsx"
Cohesion: 0.22
Nodes (5): BOOKS, CLIENT_RECORDS, DOCUMENT_RECORDS, OWN, root

### Community 172 - "workpapers/load.ts"
Cohesion: 0.07
Nodes (49): advanceFilingAction(), amendFilingAction(), amount, reviewHolding(), stepData(), text(), tieOutsBlocking(), workpapersFrom() (+41 more)

### Community 173 - "app/documents/page.tsx"
Cohesion: 0.48
Nodes (4): PeriodKey, periodRange(), PERIODS, ym()

### Community 174 - "ticked-allocation.test.ts"
Cohesion: 0.32
Nodes (4): root, signIn(), submit(), verify()

### Community 175 - "acting-approver.test.ts"
Cohesion: 0.29
Nodes (3): as(), root, signIn()

### Community 176 - "[draft]/page.tsx"
Cohesion: 0.29
Nodes (7): AI chat page, Auth page, BoardUI page patterns, Dashboard page, Settings, Table page, When a template fits, use it

### Community 177 - "portal/layout.tsx"
Cohesion: 0.06
Nodes (54): AppLayout(), nav, ownerNav, OwnerNavLinks(), roleLabel, UserMenu(), items, Links() (+46 more)

### Community 179 - "Payment Proof Clerk's desk"
Cohesion: 0.13
Nodes (12): Payment proofs, Rules, Steps, How you work, Your job, 1. The payment mailbox (once; docs/SETUP.md → *Payment confirmations mailbox*), 2. TalloCPA OS: Settings → AI employees → **Payment Proof Clerk**, Before you start (+4 more)

### Community 181 - "site-document.tsx"
Cohesion: 0.15
Nodes (13): GlobalNotFound(), metadata, metadata, SiteLayout(), SiteNotFound(), geist, geistMono, montserrat (+5 more)

### Community 182 - "holiday-list.ts"
Cohesion: 0.16
Nodes (16): easterSunday(), HolidayKind, HolidayRule, holidayYear(), iso(), parseRdoList(), STANDARD_HOLIDAYS, StandardHoliday (+8 more)

### Community 184 - "rates.ts"
Cohesion: 0.22
Nodes (20): AmountRate, CorporateRate, corporateRates(), eightPercentRate(), graduatedIncomeTax(), IncomeTaxTable, mcitRate(), osdRate() (+12 more)

### Community 185 - "ui.ts"
Cohesion: 0.10
Nodes (43): booksViewFor(), fmtMonth(), MonthSelect(), BooksSummaryPage(), Summary(), SummaryCard(), fmtDate(), lastMonth() (+35 more)

### Community 186 - "ATTACK-CLASSES.md"
Cohesion: 0.14
Nodes (7): Attack Classes, Attack classes — choose and split based on Phase 1, Architecture summary and companion selection, Deterministic coverage ledger, Phase 1: Map the source and plan coverage, Prior-run input, Reconnaissance

### Community 188 - "addDays"
Cohesion: 0.22
Nodes (10): MyWork, byUrgency(), filingItem(), nextActions(), RANK, Role, Urgency, URGENCY_LABELS (+2 more)

### Community 189 - "calendar/schedule.ts"
Cohesion: 0.21
Nodes (10): asDate(), isoDay(), KIND_ORDER, manilaDay, manilaTime, SCHEDULE_MAX_DAYS, ScheduleItem, scheduleItems() (+2 more)

### Community 190 - "contribution-remittances.test.ts"
Cohesion: 0.40
Nodes (3): as(), postRun(), root

### Community 192 - "profile.ts"
Cohesion: 0.06
Nodes (54): BrandSettingsState, finishBrandUpload(), refresh(), saveBrandSectionAction(), SAVED, StartBrandUpload, startBrandUpload(), BrandFileUpload() (+46 more)

### Community 194 - "bir-mail-clerk/README.md"
Cohesion: 0.17
Nodes (9): BIR mail, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), BIR Mail Clerk's desk, Check it (+1 more)

### Community 195 - "registration-runner/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Registration Runner's desk, Set up the desk (Cowork, once), Registration check, Rules (+1 more)

### Community 196 - "social-button.tsx"
Cohesion: 0.20
Nodes (12): DARK_INVERTED_BRANDS, SocialBrand, SocialBrandConfig, SocialButtonAppearance, SocialButtonBaseProps, SocialButtonLinkProps, SocialButtonProps, SocialButtonSize (+4 more)

### Community 197 - "onboarding-officer/project-instructions.md"
Cohesion: 0.15
Nodes (10): Onboard a client, Rules, Steps, How you work, Never, Your job, Before you start (TalloCPA OS), Check it (+2 more)

### Community 199 - "toCentavos"
Cohesion: 0.08
Nodes (42): applyColumnsAction(), done(), payrollDocument(), PayrollReadState, readPayrollAction(), saveColumnMap(), savePayrollReadAction(), KIND_LABEL (+34 more)

### Community 200 - "ocr/fields.ts"
Cohesion: 0.12
Nodes (19): FieldKey, keys, normalizeFields(), normalizePartyKind(), normalizeTerms(), OCR_DOC_TYPES, OCR_FIELDS, OCR_READ_FIELDS (+11 more)

### Community 202 - "batch-reviewer/README.md"
Cohesion: 0.13
Nodes (11): Batch review, Rules, Steps, How you work, Your job, Batch Reviewer's desk, Before you start (TalloCPA OS), Check it (+3 more)

### Community 203 - "Client-Side and Browser Hunting"
Cohesion: 0.18
Nodes (10): Client-Side and Browser Hunting, Core discipline (include in every agent prompt for this domain), Cross-origin messaging and network attack classes (subagent_type: `general`), Cross-site information leak classes (subagent_type: `general`), DOM and object-state attack classes (subagent_type: `general`), Service-worker and browser-storage attack classes (subagent_type: `general`), UI-redress and navigation attack classes (subagent_type: `general`), Universal moves (apply across the above) (+2 more)

### Community 206 - "books/data.ts"
Cohesion: 0.08
Nodes (31): AllocationRow, InvoiceLineRow, InvoiceRow, loadClientParties(), loadInvoices(), loadModuleCounts(), loadPartyBalances(), loadSettlements() (+23 more)

### Community 207 - "Desktop, Mobile, and Local IPC Hunting"
Cohesion: 0.18
Nodes (10): Application-state and device-lifecycle attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), Deep-link, callback, and navigation attack classes (subagent_type: `general`), Desktop, Mobile, and Local IPC Hunting, Local IPC and exported-component attack classes (subagent_type: `general`), Privileged-helper and local-file attack classes (subagent_type: `general`), Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here) (+2 more)

### Community 209 - "collections/ai-tools.ts"
Cohesion: 0.24
Nodes (11): bucketFor(), bucketLabel, DEPOSIT_TO, ItemCategory, othersName(), REMITTANCE_BUCKETS, summarize(), SUMMARY_BUCKETS (+3 more)

### Community 212 - "Memory Safety, Binary, and Kernel Hunting"
Cohesion: 0.18
Nodes (10): Binary loading and runtime attack classes (subagent_type: `general`), Bounds, integer, and representation attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), FFI and ABI attack classes (subagent_type: `general`), Kernel and privileged-interface attack classes (subagent_type: `general`), Lifetime, type, and concurrency attack classes (subagent_type: `general`), Memory Safety, Binary, and Kernel Hunting, Universal moves (apply across the above) (+2 more)

### Community 213 - "preflightJsonText"
Cohesion: 0.40
Nodes (11): JsonStructureError, preflightJsonText(), beginContainer(), beginString(), beginValue(), closeContainer(), countValue(), currentContainer() (+3 more)

### Community 214 - "seed.ts"
Cohesion: 0.29
Nodes (7): seedDeadlineRules, SeedHoliday, seedHolidays, seedHolidays2026, seedHolidays2027, buildSeedSql(), q()

### Community 215 - "ai-desks/README.md"
Cohesion: 0.25
Nodes (7): 1. TalloCPA OS (once), 2. Claude Code (once per computer), 3. Add your marketing skills from GitHub, 4. `CLAUDE.md` for the marketing folder, 5. Example prompts by role, Check it, Marketing Team (Claude Code)

### Community 218 - "AI, LLM, and Agent Hunting"
Cohesion: 0.20
Nodes (9): AI, LLM, and Agent Hunting, Context, retrieval, and memory attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), MCP and sub-agent trust classes (subagent_type: `general`), Output and disclosure attack classes (subagent_type: `general`), Tool and action attack classes (subagent_type: `general`), Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here) (+1 more)

### Community 219 - "Cloud and Deployment Hunting"
Cohesion: 0.20
Nodes (10): Cloud and Deployment Hunting, Configuration and secret lifecycle attack classes (subagent_type: `general`), Container and orchestration attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), Ingress, network, and control-plane attack classes (subagent_type: `general`), Managed storage, events, and edge attack classes (subagent_type: `general`), Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here) (+2 more)

### Community 220 - "Vulnerability Hunting"
Cohesion: 0.20
Nodes (10): Core hunting method — include in every hunter prompt, Core validation rules — include in every hunter prompt, Coverage-critic waves, Local validation boundaries, Parent consolidation and ledger update, Phase 2: Run coverage-led hunting waves, Promotion procedure — copy this promotion procedure verbatim into every hunter prompt, Required hunter prompt (+2 more)

### Community 221 - "Protocols, RPC, and Messaging Hunting"
Cohesion: 0.20
Nodes (9): Broker and queue isolation attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), Framing, schema, and interpretation attack classes (subagent_type: `general`), Protocols, RPC, and Messaging Hunting, Replay, ordering, and transaction attack classes (subagent_type: `general`), RPC identity and authorization attack classes (subagent_type: `general`), Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here) (+1 more)

### Community 222 - "Resource Exhaustion and Availability Hunting"
Cohesion: 0.20
Nodes (9): Computational amplification attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), Failure and recovery attack classes (subagent_type: `general`), Quota and scheduling attack classes (subagent_type: `general`), Resource accumulation attack classes (subagent_type: `general`), Resource Exhaustion and Availability Hunting, Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here) (+1 more)

### Community 223 - "HTTP-Protocol and Authentication Hunting"
Cohesion: 0.20
Nodes (10): API-key and mTLS attack classes (subagent_type: `general`), Browser-session attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), Federated-identity attack classes (subagent_type: `general`), HTTP framing and cache attack classes (subagent_type: `general`), HTTP-Protocol and Authentication Hunting, MFA, passkey, and account-transition attack classes (subagent_type: `general`), Universal moves (apply across the above) (+2 more)

### Community 224 - "Data Isolation and Lifecycle Hunting"
Cohesion: 0.22
Nodes (9): Core discipline (include in every agent prompt for this domain), Data Isolation and Lifecycle Hunting, Deletion, revocation, and lifecycle attack classes (subagent_type: `general`), Derived-data and disclosure attack classes (subagent_type: `general`), Export, backup, restore, and migration attack classes (subagent_type: `general`), Tenant and object-isolation attack classes (subagent_type: `general`), Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here) (+1 more)

### Community 225 - "Supply Chain and Release Hunting"
Cohesion: 0.22
Nodes (8): CI and automation attack classes (subagent_type: `general`), Core discipline (include in every agent prompt for this domain), Dependency and build-input attack classes (subagent_type: `general`), Release and update attack classes (subagent_type: `general`), Supply Chain and Release Hunting, Universal moves (apply across the above), Validation rules (apply before reporting ANY finding here), When to use this file

### Community 227 - "Validation, Structured Output, Verification, and Reporting"
Cohesion: 0.22
Nodes (9): Candidate-verifier prompt, `FINDINGS-DETAIL.md`, `NEEDS-VALIDATION.md`, Phase 3: Independently validate every candidate, Phase 4: Write and validate `findings.json`, Phase 5: Verify the final records with fresh eyes, Phase 6: Produce target-neutral reports from final records, `REPORT.md` (+1 more)

### Community 228 - "workpapers/page.tsx"
Cohesion: 0.23
Nodes (13): ExplainState, explainTieAction(), noteAction(), raiseNoteAction(), SIGNED, signWorkpaperAction(), tickAdjustmentAction(), Msg() (+5 more)

### Community 230 - "ref_node_fs"
Cohesion: 0.02
Nodes (61): pg, vitest, poolConfig(), ctx, input, root, root, root (+53 more)

### Community 231 - "payroll/forms.tsx"
Cohesion: 0.08
Nodes (52): checkEmployeeFile(), deleteItemAction(), deletePriorEmployerAction(), EmployeeImportState, fieldErrors(), fileOf(), FormState, friendly() (+44 more)

### Community 234 - "ledger.test.ts"
Cohesion: 0.33
Nodes (3): asCommit(), failsAtCommit(), root

### Community 238 - "binder/page.tsx"
Cohesion: 0.15
Nodes (20): amt(), Binder(), BinderPage(), MonthSection(), one(), RegisterTable(), TIE_STATUS, amt() (+12 more)

### Community 243 - "parallel-run.test.ts"
Cohesion: 0.40
Nodes (4): approved(), as(), root, Row

### Community 248 - "returns-sign-off.test.ts"
Cohesion: 0.40
Nodes (3): as(), attach(), root

## Knowledge Gaps
- **32 isolated node(s):** `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY`, `npx`, `RFC-7591`, `RFC-8414` (+27 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2269 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `ref_node_fs` to `LinkButton`, `client`, `form-1601c.ts`, `quote/page.tsx`, `portalContext`, `opening.ts`, `Badge`, `rules.ts`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `next`, `form-1604e.ts`, `gemini.ts`, `[key]/page.tsx`, `handler.ts`, `requireStaff`, `marketing/page.tsx`, `webhook.ts`, `app/settings/page.tsx`, `fees/[id]/page.tsx`, `source.ts`, `z-reading/fields.ts`, `books/forms.tsx`, `portal/page.tsx`, `app/page.tsx`, `vitest`, `Card`, `marketing/ai-tools.ts`, `safeguards.ts`, `blocks.tsx`, `ledger/types.ts`, `supabaseServer`, `Centavos`, `tin.ts`, `registration/ai-tools.ts`, `portal/reports/page.tsx`, `register-xlsx.ts`, `document-scanner.tsx`, `intake-picker.tsx`, `ingest.ts`, `arap.ts`, `server-only`, `return-file-actions.ts`, `ledger/books.ts`, `env.ts`, `parallel-run.tsx`, `filings/run.ts`, `gap/page.tsx`, `year-end/page.tsx`, `payment-proof/poll.ts`, `board.ts`, `link-upload.tsx`, `zod`, `package.json`, `onboarding/ai-tools.ts`, `register/page.tsx`, `documents/[id]/page.tsx`, `batch/register.ts`, `[id]/review-form.tsx`, `read.test.ts`, `move-bar.tsx`, `formatAmount`, `invoice-pages.tsx`, `steps.ts`, `transactions-actions.ts`, `filed-returns.ts`, `batch/review.ts`, `tasks/page.tsx`, `auth-templates.ts`, `dispatch.ts`, `template.ts`, `ref_node_path`, `pre-review-tools.ts`, `quote.ts`, `cycle/page.tsx`, `cancel-server.ts`, `leads/page.tsx`, `proposal-view.tsx`, `calendar/page.tsx`, `portal-billing.test.ts`, `protocol.ts`, `books/periods.ts`, `notification-bell.tsx`, `lead-attribution.test.ts`, `step-files.tsx`, `workpapers/load.ts`, `app/documents/page.tsx`, `ticked-allocation.test.ts`, `acting-approver.test.ts`, `portal/layout.tsx`, `holiday-list.ts`, `rates.ts`, `ui.ts`, `addDays`, `calendar/schedule.ts`, `contribution-remittances.test.ts`, `profile.ts`, `toCentavos`, `ocr/fields.ts`, `books/data.ts`, `collections/ai-tools.ts`, `ledger.test.ts`, `parallel-run.test.ts`, `returns-sign-off.test.ts`?**
  _High betweenness centrality (0.172) - this node is a cross-community bridge._
- **What connects `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY`, `npx` to the rest of the system?**
  _32 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `LinkButton` be split into smaller, more focused modules?**
  _Cohesion score 0.07330618289522399 - nodes in this community are weakly interconnected._
- **Why does `next` connect `documents/actions.ts` to `LinkButton`, `form-1601c.ts`, `quote/page.tsx`, `portalContext`, `Badge`, `rules.ts`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `next`, `gemini.ts`, `[key]/page.tsx`, `requireStaff`, `marketing/page.tsx`, `fixed-assets/page.tsx`, `returns/types.ts`, `webhook.ts`, `app/settings/page.tsx`, `fees/[id]/page.tsx`, `books/forms.tsx`, `clients/[id]/page.tsx`, `portal/page.tsx`, `settlement-pages.tsx`, `app/page.tsx`, `Card`, `blocks.tsx`, `ledger/types.ts`, `lib/books/actions.ts`, `supabaseServer`, `tin.ts`, `cx`, `modal.tsx`, `button.tsx`, `portal/reports/page.tsx`, `register-xlsx.ts`, `intake-picker.tsx`, `form-2316.tsx`, `ingest.ts`, `server-only`, `return-file-actions.ts`, `ledger/books.ts`, `acting-approver/page.tsx`, `combobox.tsx`, `env.ts`, `parallel-run.tsx`, `approval-memo.tsx`, `gap/page.tsx`, `react`, `year-end/page.tsx`, `[id]/books/page.tsx`, `[clientId]/[year]/page.tsx`, `package.json`, `documents/[id]/page.tsx`, `batch/register.ts`, `@remixicon/react`, `[id]/review-form.tsx`, `move-bar.tsx`, `Skeleton`, `steps.ts`, `tasks/page.tsx`, `business-switcher.tsx`, `payroll/data.ts`, `notes.ts`, `supabaseAdmin`, `dispatch.ts`, `template.ts`, `ledger/data.ts`, `cancel-server.ts`, `proposal-view.tsx`, `calendar/page.tsx`, `opengraph-image.tsx`, `notification-bell.tsx`, `workpapers/load.ts`, `portal/layout.tsx`, `site-document.tsx`, `ui.ts`, `profile.ts`, `toCentavos`, `workpapers/page.tsx`, `payroll/forms.tsx`, `binder/page.tsx`?**
  _High betweenness centrality (0.102) - this node is a cross-community bridge._
- **Should `migrate.yml` be split into smaller, more focused modules?**
  _Cohesion score 0.07407407407407407 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `LinkButton`, `form-1601c.ts`, `quote/page.tsx`, `portalContext`, `Badge`, `rules.ts`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `next`, `[key]/page.tsx`, `requireStaff`, `marketing/page.tsx`, `fixed-assets/page.tsx`, `returns/types.ts`, `webhook.ts`, `app/settings/page.tsx`, `fees/[id]/page.tsx`, `books/forms.tsx`, `clients/[id]/page.tsx`, `portal/page.tsx`, `settlement-pages.tsx`, `app/page.tsx`, `Card`, `blocks.tsx`, `stat-cards.tsx`, `lib/books/actions.ts`, `supabaseServer`, `tin.ts`, `how-we-work/page.tsx`, `cx`, `modal.tsx`, `button.tsx`, `portal/reports/page.tsx`, `register-xlsx.ts`, `portal/layout.tsx`, `document-scanner.tsx`, `intake-picker.tsx`, `form-2316.tsx`, `server-only`, `ledger/books.ts`, `acting-approver/page.tsx`, `combobox.tsx`, `approval-memo.tsx`, `year-end/page.tsx`, `link-upload.tsx`, `[clientId]/[year]/page.tsx`, `package.json`, `documents/[id]/page.tsx`, `batch/register.ts`, `@remixicon/react`, `[id]/review-form.tsx`, `move-bar.tsx`, `Skeleton`, `steps.ts`, `tasks/page.tsx`, `business-switcher.tsx`, `payroll/data.ts`, `notes.ts`, `supabaseAdmin`, `template.ts`, `documents/actions.ts`, `quote.ts`, `ledger/data.ts`, `proposal-view.tsx`, `calendar/page.tsx`, `notification-bell.tsx`, `app/documents/page.tsx`, `portal/layout.tsx`, `site-document.tsx`, `ui.ts`, `profile.ts`, `social-button.tsx`, `toCentavos`, `workpapers/page.tsx`, `payroll/forms.tsx`, `binder/page.tsx`?**
  _High betweenness centrality (0.075) - this node is a cross-community bridge._
- **Should `form-1601c.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11041229909154437 - nodes in this community are weakly interconnected._