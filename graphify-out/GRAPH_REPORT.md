# Graph Report - tallocpa-dashboard  (2026-11-29)

## Corpus Check
- 1198 files · ~978,472 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 22 file(s) not represented in the graph (top: .css 11, (none) 4, .woff2 3)

## Summary
- 7228 nodes · 25388 edges · 228 communities (202 shown, 26 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 229 edges (avg confidence: 0.85)
- Token cost: 240,974 input · 0 output

## Graph Freshness
- Built from commit: `5c9c2e8d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- server-only
- client
- migrate.yml
- ui.ts
- quote.ts
- dependencies
- @remixicon/react
- TypeScript Config
- CI Workflow
- Free components
- Deadline Engine Docs
- Centavos
- Sign-in & Setup Docs
- Badge
- Sign-off, Ledger & Payments
- authorize/page.tsx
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
- Centavos
- clients/[id]/page.tsx
- returns/types.ts
- ocr/run.ts
- register-xlsx.ts
- credentials.ts
- steps.ts
- scripts
- form.tsx
- ledger/types.ts
- remittances/[id]/page.tsx
- webhook.ts
- leads/[id]/page.tsx
- runner.ts
- bir-mail/forms.tsx
- fees/[id]/page.tsx
- [month]/page.tsx
- returns/load.ts
- fields.ts
- books/forms.tsx
- access.ts
- pending-review.tsx
- lock-bar.tsx
- marketing/page.tsx
- Apple Design
- ledger/data.ts
- testing.ts
- supabaseServer
- payroll/data.ts
- deadlines/page.tsx
- ocr/run.ts
- Rules
- Animation Performance
- ai-oauth.test.ts
- stat-cards.tsx
- formatAmount
- quote/page.tsx
- payroll/payroll.test.ts
- parties/[id]/page.tsx
- how-we-work/page.tsx
- webhook/route.ts
- cx.ts
- Pro components
- modal.tsx
- link-button.tsx
- portal/reports/page.tsx
- settings/actions.ts
- app/layout.tsx
- document-scanner.tsx
- intake-picker.tsx
- form-2316.tsx
- next
- pg
- Recipes
- sawt.ts
- BoardUI page patterns
- Pro templates
- runs.tsx
- ledger/books.ts
- remittances/forms.tsx
- cx
- calendar/staff.ts
- boardui
- parties/[id]/page.tsx
- auth-templates.ts
- engine.ts
- react
- Notice
- year-end/page.tsx
- Opening balances: checklist for any cut-off
- parse.ts
- settlement-pages.tsx
- onboarding/ai-tools.ts
- link-upload.tsx
- registration/ai-tools.ts
- apply-migrations.sh
- public.ts
- devDependencies
- Centavos
- tieouts.test.ts
- documents/actions.ts
- batch/register.ts
- Staff and Owner UX review (Phase 1)
- Textarea
- Collections Clerk's desk
- requireOwner
- read.test.ts
- move-bar.tsx
- return-file-actions.ts
- module-pages.tsx
- invoice-pages.tsx
- registrations/forms.tsx
- collections/summary.ts
- blocks.tsx
- returns/books.test.ts
- requireStaff
- pre-review-assistant/README.md
- sign-off-actions.tsx
- employees-xlsx.ts
- payroll/forms.tsx
- onboarding/page.tsx
- work/page.tsx
- supabaseAdmin
- chief-of-staff/README.md
- server-only
- site-document.tsx
- authority-templates.ts
- index.ts
- pre-review-tools.ts
- document-clerk/README.md
- bundle-tools.tsx
- template.ts
- filings/[id]/page.tsx
- tests/register.test.ts
- clients/schema.ts
- [key]/page.tsx
- step-files.tsx
- ocr/schedule.ts
- ai-oauth.test.ts
- Rework: one flow from lead to year-end
- books/periods.ts
- calendar/page.tsx
- portal-billing.test.ts
- handler.ts
- register/page.tsx
- opengraph-image.tsx
- @remixicon/react
- lead-attribution.test.ts
- ai-employees.test.ts
- fixed-assets/forms.tsx
- workpapers/load.ts
- app/documents/page.tsx
- ticked-allocation.test.ts
- acting-approver.test.ts
- registrations/[id]/page.tsx
- books-2307.test.ts
- authority-sheet.tsx
- Payment Proof Clerk's desk
- vitest
- contact-access.test.ts
- app/settings/page.tsx
- catch-up.test.ts
- rates.ts
- tests/payroll.test.ts
- returns-books.test.ts
- showMonth
- social-button.tsx
- calendar/ai-tools.ts
- contribution-remittances.test.ts
- ref_node_path
- profile.ts
- names.ts
- bir-mail-clerk/README.md
- registration-runner/README.md
- clients/actions.ts
- onboarding-officer/project-instructions.md
- notes.ts
- documents/[id]/page.tsx
- year-end.test.ts
- split-bundled-pdfs.test.ts
- ledger-lock.test.ts
- templates/README.md
- idle-watcher.tsx
- funnel.test.ts
- proposal-view.tsx
- [id]/books/page.tsx
- filings/actions.ts
- lib/books/actions.ts
- connected-mailboxes.test.ts
- ai-desks/README.md
- confirmation.ts
- ref_node_fs
- books-migration.test.ts
- tests/books.test.ts
- fixed-assets.test.ts
- workpapers.test.ts
- adjustments.test.ts
- tieouts.ts
- proof-actions.ts
- workpapers/page.tsx
- Building UIs with BoardUI
- cwt-2307-tracker.test.ts
- ledger.test.ts
- inactive-client-portal.test.ts
- returns-sign-off.test.ts

## God Nodes (most connected - your core abstractions)
1. `supabaseServer()` - 463 edges
2. `cx` - 325 edges
3. `react` - 308 edges
4. `Notice()` - 297 edges
5. `Button()` - 286 edges
6. `Skeleton()` - 278 edges
7. `next` - 277 edges
8. `vitest` - 230 edges
9. `Card()` - 212 edges
10. `Badge()` - 204 edges

## Surprising Connections (you probably didn't know these)
- `Design rules` --references--> `cx()`  [INFERRED]
  .claude/skills/boardui/SKILL.md → src/components/bir/form-2316.tsx
- `The workflow` --references--> `cx()`  [INFERRED]
  .claude/skills/boardui/SKILL.md → src/components/bir/form-2316.tsx
- `worksheet()` --indirect_call--> `employeeFromRow()`  [INFERRED]
  supabase/tests/december-rehearsal.test.ts → src/lib/payroll/rows.ts
- `worksheet()` --indirect_call--> `itemFromRow()`  [INFERRED]
  supabase/tests/december-rehearsal.test.ts → src/lib/payroll/rows.ts
- `worksheet()` --indirect_call--> `priorEmployerFromRow()`  [INFERRED]
  supabase/tests/december-rehearsal.test.ts → src/lib/payroll/rows.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Invite-only authentication setup** — docs_setup_invite_only_sign_in, docs_setup_magic_link_otp, docs_setup_google_oauth_sign_in, docs_setup_resend_custom_smtp, docs_setup_first_owner_bootstrap [EXTRACTED 1.00]
- **Return lifecycle: intake to filed return** — docs_spec_ocr_intake_review_queue, docs_spec_bookkeeping, docs_spec_tax_computation_returns, docs_spec_sign_off_chain, docs_spec_period_lock [EXTRACTED 1.00]
- **Deadline generation flow** — docs_spec_deadline_rules_as_data, docs_spec_holiday_rollforward, docs_spec_calendar_year_withholding, docs_spec_filing_instance_generation, readme_bir_deadline_engine, docs_setup_generate_filings_cron [INFERRED 0.85]

## Communities (228 total, 26 thin omitted)

### Community 0 - "server-only"
Cohesion: 0.12
Nodes (37): Certificates(), Staff2307Page(), load2307Staff(), print2307Href(), Portal2307(), Portal2307Page(), one(), portal2307() (+29 more)

### Community 1 - "client"
Cohesion: 0.05
Nodes (19): as(), client(), root, generateFilings(), send(), root, waiting(), doc() (+11 more)

### Community 2 - "migrate.yml"
Cohesion: 0.07
Nodes (26): concurrency, cancel-in-progress, group, default, description, type, SUPABASE_DB_URL, dry_run (+18 more)

### Community 3 - "ui.ts"
Cohesion: 0.09
Nodes (39): blankLine(), InvoiceForm(), InvoiceFormValue, MonthSelect(), SummaryCard(), TransactionJournal(), BookingFields(), ComboBoxItem() (+31 more)

### Community 4 - "quote.ts"
Cohesion: 0.11
Nodes (34): EstimatedProfile, estimateProfile(), gapFor(), has(), buildQuote(), catchUpFor(), CatchUpLine, cents() (+26 more)

### Community 5 - "dependencies"
Cohesion: 0.10
Nodes (20): dependencies, exceljs@4.4.0, @internationalized/date@^3.12.4, motion@^12.43.0, next@16.4.6, pg@^8.23.1, react@19.3.0, react-aria-components@^1.22.1 (+12 more)

### Community 6 - "@remixicon/react"
Cohesion: 0.05
Nodes (65): Payroll(), PayrollPage(), amt(), Binder(), BinderPage(), MonthSection(), one(), RegisterTable() (+57 more)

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

### Community 11 - "Centavos"
Cohesion: 0.16
Nodes (18): CheckedOpening, checkOpening(), fmt(), ItemRow, OpeningItem, OpeningLine, sheetOf(), TbRow (+10 more)

### Community 12 - "Sign-in & Setup Docs"
Cohesion: 0.20
Nodes (9): First Owner Bootstrap (staff_profiles insert), Google OAuth Sign-In, Magic Link Email with 6-digit Code, Resend Custom SMTP, Setup Guide, Vercel Deployment (app.tallocpa.com), ocr-provider Interface (Gemini paid tier), Technology Stack (+1 more)

### Community 13 - "Badge"
Cohesion: 0.06
Nodes (68): ClientList(), ClientsPage(), Row, SORTS, STATUS_GROUPS, Contacts(), ContactsPage(), SORTS (+60 more)

### Community 14 - "Sign-off, Ledger & Payments"
Cohesion: 0.25
Nodes (8): Amendment Workflow, Bookkeeping (Phase 1B double-entry ledger), Collections & Statement of Account, Payment Check at Owner Approval, Period Lock, Roles: Owner, Acting Approver, Reviewer, Staff, Client User, Sign-Off Chain, Tax Computation & Returns

### Community 15 - "authorize/page.tsx"
Cohesion: 0.14
Nodes (27): RFC-7636, RFC-8414, allowAction(), check(), Checked, ConsentState, denyAction(), ConsentForm() (+19 more)

### Community 16 - "Brand, Fees & Service Lines"
Cohesion: 0.29
Nodes (7): Brands & Firm Settings, Clients & Engagements, Appendix A: Draft Fee Bands, Fee Schedule & Pricing, Gross Receipts Watch (P2.5M warning before P3M VAT), Service Lines, Website Calculator Review Findings

### Community 17 - "Portal, OCR & Scores"
Cohesion: 0.38
Nodes (7): Client Compliance Score (green/yellow/red), Client Portal, Dashboards & Scores, Assigning an Uploaded Document to a Period, Monthly Cycle & Cutoff, OCR Intake & Review Queue, Prior-Year Exceptions Queue

### Community 18 - "statements.ts"
Cohesion: 0.08
Nodes (45): PortalReport(), Report(), when(), FinancialStatementsView(), StatementTable(), CASH_FLOW_CLASSES, CashFlowClass, defaultCashFlow() (+37 more)

### Community 19 - "Data Model & Security Docs"
Cohesion: 0.33
Nodes (4): Supabase Project Setup (Singapore), Data Model (first draft), Notifications & Automation (Resend, n8n plumbing only), Privacy, Security, Retention

### Community 20 - "income.ts"
Cohesion: 0.09
Nodes (73): annualAttachments(), balanceSheet(), compute1701(), compute1702RT(), deductionSchedule(), empty(), inputs1701(), inputs1702RT() (+65 more)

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
Nodes (48): amount(), CwtMatch(), dateFmt, InvoiceList(), showDate(), Rematch2307Button(), CwtLooseDocuments(), CwtTrackerGroups() (+40 more)

### Community 41 - "scores/page.tsx"
Cohesion: 0.09
Nodes (39): OcrRate, OwnerSections(), Queue, QueueCell(), waited(), ClientRow, order, PartCell() (+31 more)

### Community 42 - "Centavos"
Cohesion: 0.07
Nodes (55): KIND, REASON, Section(), shortDate(), STATUS_TONE, AtcComparison, atcRows(), BookInvoiceRow (+47 more)

### Community 43 - "clients/[id]/page.tsx"
Cohesion: 0.11
Nodes (36): removeAssignmentAction(), setCatchUpAction(), setClientStatusAction(), AssignForm(), CatchUpForm(), ClientUserForm(), IncomeTaxMethodForm(), RemoveAssignmentButton() (+28 more)

### Community 44 - "returns/types.ts"
Cohesion: 0.04
Nodes (100): branch4(), branchOfTin(), ParsedTin, payeeKeyOf(), tin9(), tinDashed(), tinDigits(), tinHasBranch() (+92 more)

### Community 45 - "ocr/run.ts"
Cohesion: 0.07
Nodes (42): GET(), maxDuration, batchKey(), chunkBySize(), collectBatches(), matchReplies(), readNow(), replyProvider() (+34 more)

### Community 46 - "register-xlsx.ts"
Cohesion: 0.11
Nodes (24): RFC-4180, PayrollItem, filled(), Grid, GridResult, isCsv(), isXls(), MAX_COLS (+16 more)

### Community 47 - "credentials.ts"
Cohesion: 0.04
Nodes (62): expiryFrom(), hashKey(), isKeyShaped(), KEY_LIFETIMES, KEY_PREFIX, keyHint(), KeyLifetime, keyMatches() (+54 more)

### Community 48 - "steps.ts"
Cohesion: 0.09
Nodes (24): amendmentWords, BillingFacts, BIR_CHANGES, BranchOptions, CaseStep, Certificate, certificateApplication, ClosureOptions (+16 more)

### Community 49 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, db:seed:generate, dev, email:auth-templates, lint, postinstall, start (+3 more)

### Community 50 - "form.tsx"
Cohesion: 0.12
Nodes (40): LeadSource(), GET(), Link, pageAttribution(), previewQuoteAction(), PreviewState, quoteFields(), requestQuoteAction() (+32 more)

### Community 51 - "ledger/types.ts"
Cohesion: 0.10
Nodes (32): Access, STATUS, accumulated(), Asset, bookFor(), CAPITALIZATION_THRESHOLD, depreciationFor(), monthIndex() (+24 more)

### Community 52 - "remittances/[id]/page.tsx"
Cohesion: 0.13
Nodes (34): EmployerCard(), GET(), ListRow, ORDER, Remittance(), RemittancePage(), STEPS, Remittances() (+26 more)

### Community 53 - "webhook.ts"
Cohesion: 0.10
Nodes (42): TelegramApi, ALLOWED, BUTTON_LABELS, checked(), Choice, clientButtons(), clientQuery(), CODE_OF (+34 more)

### Community 54 - "leads/[id]/page.tsx"
Cohesion: 0.10
Nodes (42): PLACES, assignReviewerAction(), bookingLinkAction(), cancelCallAction(), convertLeadAction(), emailProposalAction(), LeadState, markLostAction() (+34 more)

### Community 55 - "runner.ts"
Cohesion: 0.11
Nodes (26): EngagementRow, TaxpayerType, ExistingClient, CaseDetail, CaseListRow, CaseStepDetail, AuthorityFacts, birFormFields() (+18 more)

### Community 56 - "bir-mail/forms.tsx"
Cohesion: 0.09
Nodes (32): acceptBirMailMatchAction(), attachBirConfirmationAction(), BirMailState, checkBirMailboxAction(), dismissBirMailAction(), linkBirMailAction(), uuid, GET() (+24 more)

### Community 57 - "fees/[id]/page.tsx"
Cohesion: 0.14
Nodes (32): activateAction(), createFromTemplateAction(), deleteDraftAction(), FeeFormState, newDraftSchema, refresh(), savePricesAction(), saveSettingsAction() (+24 more)

### Community 58 - "[month]/page.tsx"
Cohesion: 0.12
Nodes (36): saveMonthAction(), file(), GET(), safe(), PayrollMonth(), PayrollMonthPage(), when(), PayrollRuns() (+28 more)

### Community 59 - "returns/load.ts"
Cohesion: 0.08
Nodes (49): markCwtFollowedUpAction(), recomputeWorksheetAction(), WorksheetState, GET(), LOCKED_STATUSES, DatFiles, datFiles(), Db (+41 more)

### Community 60 - "fields.ts"
Cohesion: 0.08
Nodes (38): DirectoryParty, ENTRY_STATUS, fmtDay(), fmtMonthOf(), ONLY_FOR, typeLabel, BatchRow, CODE_SOURCE_LABELS (+30 more)

### Community 61 - "books/forms.tsx"
Cohesion: 0.16
Nodes (41): ArapState, changeBooksStartAction(), checkArapFile(), checkOpeningFile(), closeYearAction(), confirmAllAction(), confirmEntryAction(), decideAmendmentAction() (+33 more)

### Community 62 - "access.ts"
Cohesion: 0.10
Nodes (36): addContactBusinessAction(), ContactFormState, createContactAction(), errorsOf(), refresh(), removeContactBusinessAction(), saveContactDetailsAction(), updateContactAccessAction() (+28 more)

### Community 63 - "pending-review.tsx"
Cohesion: 0.10
Nodes (32): ApproveItem, approveSelectedAction(), BOOKED, BulkState, INVOICED, key(), approveDocumentAction(), Booking (+24 more)

### Community 64 - "lock-bar.tsx"
Cohesion: 0.17
Nodes (21): BooksLockBar(), ICON, LockBarFor(), MonthLock(), loadLockContext(), LockContext, BooksMonthsPage(), Months() (+13 more)

### Community 65 - "marketing/page.tsx"
Cohesion: 0.10
Nodes (27): archiveLinkAction(), createLinkAction(), MarketingState, text(), ArchiveButton(), CopyLink(), N(), pct() (+19 more)

### Community 66 - "Apple Design"
Cohesion: 0.09
Nodes (21): 10. Gesture design details (the "feel" checklist), 11. Frame-level smoothness, 12. Materials & depth — translucency conveys hierarchy, 13. Multimodal feedback — motion + sound + haptics, 14. Reduced motion & accessibility, 15. Typography — optical sizing, tracking, leading, 16. Design foundations — the eight principles, 17. Process (+13 more)

### Community 67 - "ledger/data.ts"
Cohesion: 0.07
Nodes (55): exceljs, dayBefore(), GET(), safe(), AmendmentDecision(), ArapDecision(), ConfirmAllButton(), ConfirmButton() (+47 more)

### Community 68 - "testing.ts"
Cohesion: 0.18
Nodes (18): year, individual, individual, amounts(), cert2307(), ctxFor(), doc(), DocInput (+10 more)

### Community 69 - "supabaseServer"
Cohesion: 0.07
Nodes (63): addEngagementAction(), assignStaffAction(), addChargeAction(), applyCreditAction(), approveLateSurchargeAction(), clearRemittedAction(), date, depositSchema (+55 more)

### Community 70 - "payroll/data.ts"
Cohesion: 0.08
Nodes (54): EmployeeDetail(), EmployeePage(), Certificates2316, certificatesFromRaw(), form2316(), Form2316Employer, Form2316Signatory, mmdd() (+46 more)

### Community 71 - "deadlines/page.tsx"
Cohesion: 0.05
Nodes (90): DashboardStats(), FilingTable(), AmendmentCard(), BooksStillOpen(), Deadlines(), DeadlinesPage(), documentsWaiting(), FilingGroup() (+82 more)

### Community 72 - "ocr/run.ts"
Cohesion: 0.09
Nodes (26): MAX_BUNDLE_PAGES, OcrManyOutput, ocrManySchema, OcrPart, page, planRead(), ReadPlan, SPLIT_DOC_TYPES (+18 more)

### Community 73 - "Rules"
Cohesion: 0.09
Nodes (20): caveman, Example output, How to invoke, See also, What it does, 1. Answer first, 2. Kill ceremony, 3. Short word (+12 more)

### Community 74 - "Animation Performance"
Cohesion: 0.11
Nodes (17): Animation Performance, Hard Rules, Initial Response, Operating Posture, Phase 1: Find what animates, Phase 2: Diagnose, Phase 3: Report, React: Don't Animate Through State (+9 more)

### Community 75 - "ai-oauth.test.ts"
Cohesion: 0.13
Nodes (20): maxDuration, POST(), OPTIONS, POST(), RFC-7591, OPTIONS, POST(), GET() (+12 more)

### Community 76 - "stat-cards.tsx"
Cohesion: 0.05
Nodes (49): DashboardStat, icons, DEFAULT_FOOTER_STATS, DEFAULT_STATS, DELTA_STYLES, DeltaPill(), FooterStatCard(), IconComponent (+41 more)

### Community 77 - "formatAmount"
Cohesion: 0.16
Nodes (21): Accreditation(), amount(), AmountRow(), DateCells(), Form2307(), Form2307Set(), padded(), PartyFields() (+13 more)

### Community 78 - "quote/page.tsx"
Cohesion: 0.11
Nodes (30): dateFmt, loadSchedules(), loadTaxOnFee(), longDate(), nextEffectiveDate(), statusLabel, statusTone, Supabase (+22 more)

### Community 79 - "payroll/payroll.test.ts"
Cohesion: 0.12
Nodes (28): AlphaCols, AlphalistRow, buildAlphalist(), AnnualSummary, annualSummary(), annualTax(), computeEmployeeYear(), dateForYear() (+20 more)

### Community 80 - "parties/[id]/page.tsx"
Cohesion: 0.13
Nodes (24): displayName(), fullAddress(), listNameCols(), Party, PARTY_COLUMNS, partyTinLabel(), person, ABBREVIATIONS (+16 more)

### Community 81 - "how-we-work/page.tsx"
Cohesion: 0.13
Nodes (34): HowWeWorkPage(), metadata, Pair(), Split(), step(), StepText(), TimelineFigure(), Chip() (+26 more)

### Community 82 - "webhook/route.ts"
Cohesion: 0.31
Nodes (6): maxDuration, POST(), TelegramEnv, ClaimedNotification, telegramApi(), notifyTelegram()

### Community 83 - "cx.ts"
Cohesion: 0.03
Nodes (95): react-dom@19.3.0, react-dom, switchBusinessAction(), BusinessSwitcher(), ALL_BUSINESSES, PORTAL_BUSINESS_COOKIE, DotBadge(), NotificationBell() (+87 more)

### Community 84 - "Pro components"
Cohesion: 0.06
Nodes (31): Activity Rings Card, Agent Avatar, Agent Creator, Agent Limits Card, Agent Progress, Area Chart Card, Bar List Card, Calendar (+23 more)

### Community 85 - "modal.tsx"
Cohesion: 0.06
Nodes (59): decideUnlockAction(), lockMonthAction(), LockState, refresh(), requestLockAction(), requestUnlockAction(), run(), text() (+51 more)

### Community 86 - "link-button.tsx"
Cohesion: 0.07
Nodes (34): apply(), cookieSaysCollapsed(), isCollapsed(), SidebarToggle(), subscribe(), ButtonLinkProps, ButtonProps, ButtonSize (+26 more)

### Community 87 - "portal/reports/page.tsx"
Cohesion: 0.08
Nodes (67): PortalClient, portalContext, Portal2316(), Portal2316Page(), Books(), PortalBooks(), PortalCwt2307Page(), Tracker() (+59 more)

### Community 88 - "settings/actions.ts"
Cohesion: 0.20
Nodes (17): addHolidayAction(), addHolidayYearAction(), fieldErrors(), refreshAfterChange(), removeHolidayAction(), RuleRow, SettingsState, updateRuleAction() (+9 more)

### Community 89 - "app/layout.tsx"
Cohesion: 0.08
Nodes (47): @remixicon/react, AppLayout(), nav, ownerNav, OwnerNavLinks(), roleLabel, UserMenu(), items (+39 more)

### Community 90 - "document-scanner.tsx"
Cohesion: 0.18
Nodes (20): Adjuster(), DocumentScanner(), capture(), saveScan(), Stage, CV, detectDocument(), loadCv() (+12 more)

### Community 91 - "intake-picker.tsx"
Cohesion: 0.09
Nodes (33): metadata, Start(), StartPage(), Checkbox(), CheckboxProps, CheckboxGlyph(), CheckboxGlyphState, CheckboxSize (+25 more)

### Community 92 - "form-2316.tsx"
Cohesion: 0.28
Nodes (13): amount(), BoxCells(), cx(), DateBoxes(), Form2316(), Item(), mmddyyyy(), PartyFields() (+5 more)

### Community 93 - "next"
Cohesion: 0.08
Nodes (38): nextConfig, next, BirMailMessagePage(), Mail, manilaDay(), Message(), BirMailPage(), MailList() (+30 more)

### Community 94 - "pg"
Cohesion: 0.07
Nodes (9): pg, poolConfig(), root, root, root, Row, root, root (+1 more)

### Community 95 - "Recipes"
Cohesion: 0.14
Nodes (13): BoardUI motion reference, Charts and data, Checklist before shipping motion, Duration scale, Hover and press, Modals, Popovers, dropdowns, selects (the soft blur-in), Principles (+5 more)

### Community 96 - "sawt.ts"
Cohesion: 0.10
Nodes (41): sawtBuckets(), ATC_MASTER, AtcInfo, lookupAtc(), normalizeAtc(), AtcInfo, atcInfo(), AtcKind (+33 more)

### Community 97 - "BoardUI page patterns"
Cohesion: 0.12
Nodes (14): BoardUI component catalog, AI chat page, Auth page, BoardUI page patterns, Dashboard page, Settings, Table page, When a template fits, use it (+6 more)

### Community 98 - "Pro templates"
Cohesion: 0.18
Nodes (11): AI Chat Template, AI Image Generation Template, AI Profile Template, Finance Dashboard Template, Home Dashboard Template, HR Management Template, Marketing Dashboard Template, Medical Report Template (+3 more)

### Community 99 - "runs.tsx"
Cohesion: 0.16
Nodes (12): postPayrollAction(), PostState, PostPayrollButton(), AGENCIES, Db, LOANS, p(), Run (+4 more)

### Community 100 - "ledger/books.ts"
Cohesion: 0.08
Nodes (44): BookPrint(), BookPrintPage(), PrintButton(), BookPrint(), PortalBookPrint(), LooseLeafHead, LooseLeafPages(), Pad() (+36 more)

### Community 101 - "remittances/forms.tsx"
Cohesion: 0.19
Nodes (28): DueDateForm(), EmployerNumberForm(), HandlesContributionsSwitch(), PrepareForm(), RemitForm(), RemittanceButton(), RemittanceFileUpload(), send() (+20 more)

### Community 102 - "cx"
Cohesion: 0.05
Nodes (69): react-aria-components, ChipColor, animateTag(), ComboBox(), ComboBoxItemProps, ComboBoxProps, ComboBoxSectionProps, ComboBoxSelectionMode (+61 more)

### Community 103 - "calendar/staff.ts"
Cohesion: 0.08
Nodes (61): disconnectCalendarAction(), GET(), GET(), checkMailboxesNowAction(), disconnectMailboxAction(), MailboxState, uuid, GET() (+53 more)

### Community 104 - "boardui"
Cohesion: 0.40
Nodes (4): DO_NOT_TRACK, NODE_USE_ENV_PROXY, npx, boardui

### Community 105 - "parties/[id]/page.tsx"
Cohesion: 0.15
Nodes (23): fieldErrors(), mergePartyAction(), PartyFormState, savePartyAction(), setPartyVerifiedAction(), setPresetAccountAction(), VerifyButton(), fmtDate() (+15 more)

### Community 106 - "auth-templates.ts"
Cohesion: 0.21
Nodes (10): dir, readme, templates, afterButton(), AUTH_EMAIL_BRAND, authEmailTemplates(), AuthTemplate, escape() (+2 more)

### Community 107 - "engine.ts"
Cohesion: 0.05
Nodes (70): Rule, invoiceLabel(), MissingNumber, MissingRange, missingRanges(), PLAIN, plainForm(), none (+62 more)

### Community 108 - "react"
Cohesion: 0.08
Nodes (50): react, Batch(), BatchPage(), one(), toCentavos(), Accounts(), AccountsPage(), GROUPS (+42 more)

### Community 109 - "Notice"
Cohesion: 0.07
Nodes (99): setupMissingChartsAction(), BatchUpload(), PreviewTable(), AccountForm(), AmendmentRequestForm(), ArapUpload(), BookPicker(), ChangeBooksStartForm() (+91 more)

### Community 110 - "year-end/page.tsx"
Cohesion: 0.11
Nodes (31): ClientTab, ClientTabs(), UNDER, FormState, setYearEndCheckAction(), TickForm(), ANNUAL_FORMS, BADGE (+23 more)

### Community 111 - "Opening balances: checklist for any cut-off"
Cohesion: 0.40
Nodes (4): Choosing the cut-off, Opening balances: checklist for any cut-off, The checklist, What the app does with a mid-year cut-off

### Community 112 - "parse.ts"
Cohesion: 0.06
Nodes (58): RFC-822, GET(), GET(), ingestBirMail(), MailMessage, MailPart, get(), getAttachment() (+50 more)

### Community 113 - "settlement-pages.tsx"
Cohesion: 0.14
Nodes (20): PaymentsListPage(), PaymentsViewPage(), ReceiptsListPage(), ReceiptsViewPage(), fmt(), OpenInvoice, SettlementForm(), SettlementFormValue (+12 more)

### Community 114 - "onboarding/ai-tools.ts"
Cohesion: 0.12
Nodes (18): DraftLine, AiOnboardingFacts, cents(), checklistOf(), draftBody(), draftInput, DraftInput, draftOnboardingItem (+10 more)

### Community 115 - "link-upload.tsx"
Cohesion: 0.20
Nodes (18): metadata, Upload(), UploadLinkPage(), DocumentTypeChanger(), Item, LinkUpload(), send(), upload() (+10 more)

### Community 116 - "registration/ai-tools.ts"
Cohesion: 0.04
Nodes (80): zod, DRAFT_KIND_LABELS, NewDraft, saveDraft(), BIR_MAIL_DRAFT, birMailToMatch, CLERK, isoDate (+72 more)

### Community 118 - "public.ts"
Cohesion: 0.09
Nodes (36): complexity(), count(), EWT_CHOICES, first(), MAX_MONTHS_BEHIND, pick(), profileFromQuery(), profileFromStored() (+28 more)

### Community 119 - "devDependencies"
Cohesion: 0.10
Nodes (27): eslintConfig, devDependencies, eslint@^9, eslint-config-next@16.4.6, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, tsx@^4.23.15, @types/node@^20 (+19 more)

### Community 120 - "Centavos"
Cohesion: 0.06
Nodes (38): BatchCheck, Prior, BIR_LINES, BirGroup, BirLine, BirLineKey, isBirLine(), BookLine (+30 more)

### Community 121 - "tieouts.test.ts"
Cohesion: 0.17
Nodes (8): RegisterRow, base, books, buy, sale, approved(), as(), root

### Community 122 - "documents/actions.ts"
Cohesion: 0.22
Nodes (16): AttachBatchImage(), attach(), DocumentUpload(), send(), upload(), Item, typeFromName(), ALLOWED (+8 more)

### Community 123 - "batch/register.ts"
Cohesion: 0.10
Nodes (38): BatchPreview, BatchState, postBatchAction(), previewBatchAction(), readAndCheck(), GET(), safe(), loadAccounts() (+30 more)

### Community 124 - "Staff and Owner UX review (Phase 1)"
Cohesion: 0.18
Nodes (10): Build order, Capital expenditure and depreciation, Data flow: one register, Deadline safeguards, Findings, Owner's decisions (25 November 2026), Recommendations, Sidebar (+2 more)

### Community 125 - "Textarea"
Cohesion: 0.11
Nodes (39): amount, CatchUpState, confirmCatchUpAction(), recordCatchUpAction(), refresh(), text(), PortalRequest(), RequestDetail() (+31 more)

### Community 126 - "Collections Clerk's desk"
Cohesion: 0.14
Nodes (11): Collections run, Rules, Steps, Where to deposit, How you work, Your job, Before you start (TalloCPA OS), Check it (+3 more)

### Community 127 - "requireOwner"
Cohesion: 0.06
Nodes (67): ClientCollectionsPage(), Deposit, Detail(), Due, maskNumber(), ApplyCreditButton(), LateSurchargeActions(), ReasonAction() (+59 more)

### Community 128 - "read.test.ts"
Cohesion: 0.05
Nodes (76): applyColumnsAction(), done(), payrollDocument(), readPayrollAction(), saveColumnMap(), savePayrollReadAction(), geminiJson(), BirCategory (+68 more)

### Community 129 - "move-bar.tsx"
Cohesion: 0.33
Nodes (12): moveSelectedAction(), MoveState, plural(), requestUnlockToDeferAction(), unapproveSelectedAction(), MoveBar(), MoveItem, crossesYear() (+4 more)

### Community 130 - "return-file-actions.ts"
Cohesion: 0.08
Nodes (51): RFC-2047, RFC-2822, checkEsubmissionReplyAction(), markEsubmissionSentAction(), recordEsubmissionErrorsAction(), refresh(), retryReturnBookEntryAction(), ReturnFileState (+43 more)

### Community 131 - "module-pages.tsx"
Cohesion: 0.07
Nodes (48): BankAccountsRoute(), fmtDate(), SearchParams, BooksList(), Column, ListRow, RowLink(), CustomersRoute() (+40 more)

### Community 132 - "invoice-pages.tsx"
Cohesion: 0.08
Nodes (40): INVOICE_KINDS, InvoiceEdit(), InvoiceList(), InvoiceView(), Kind, Props, STATUS_TONE, PurchaseInvoicesEditPage() (+32 more)

### Community 133 - "registrations/forms.tsx"
Cohesion: 0.07
Nodes (54): StaffOptions(), cancelRegistrationAction(), ClientCaseKind, dtiRegisteredOn(), fieldErrors(), FormState, openClientCaseAction(), openRegistrationAction() (+46 more)

### Community 134 - "collections/summary.ts"
Cohesion: 0.24
Nodes (11): bucketFor(), bucketLabel, DEPOSIT_TO, ItemCategory, othersName(), REMITTANCE_BUCKETS, summarize(), SUMMARY_BUCKETS (+3 more)

### Community 135 - "blocks.tsx"
Cohesion: 0.06
Nodes (92): QuotesClosed(), robots(), AboutPage(), HOW, metadata, BirCalendarPage(), metadata, BRING (+84 more)

### Community 136 - "returns/books.test.ts"
Cohesion: 0.18
Nodes (9): client, row(), form1701, form1702RT, form1701Q, form1702Q, form2551Q, form2550Q (+1 more)

### Community 137 - "requireStaff"
Cohesion: 0.09
Nodes (49): addClientNoteAction(), attachPaymentProofAction(), RequestDetail(), RequestPage(), TaskDetail(), TaskPage(), registrationSteps(), STEP_STATUS (+41 more)

### Community 138 - "pre-review-assistant/README.md"
Cohesion: 0.17
Nodes (9): Pre-review, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), Check it, Pre-Review Assistant's desk (+1 more)

### Community 139 - "sign-off-actions.tsx"
Cohesion: 0.24
Nodes (11): SignOffState, checkTone, checkWord, needsNote(), noteLabel(), noteRequired(), PaymentCheck, PaymentCheckView() (+3 more)

### Community 140 - "employees-xlsx.ts"
Cohesion: 0.12
Nodes (19): cellText(), CheckedEmployees, checkEmployeeImport(), code(), EMPLOYEE_IMPORT_COLUMNS, EMPLOYEE_SHEET, EmployeeImportRow, readEmployeeFile() (+11 more)

### Community 141 - "payroll/forms.tsx"
Cohesion: 0.09
Nodes (50): checkEmployeeFile(), deleteItemAction(), deletePriorEmployerAction(), EmployeeImportState, fieldErrors(), fileOf(), FormState, friendly() (+42 more)

### Community 142 - "onboarding/page.tsx"
Cohesion: 0.12
Nodes (30): addClientFile(), KINDS, OnboardingState, refresh(), removeClientFileAction(), startClientFileUpload(), tickOnboardingAction(), ClientFileForm() (+22 more)

### Community 143 - "work/page.tsx"
Cohesion: 0.09
Nodes (36): amt(), FixedAssets(), FixedAssetsPage(), one(), shiftMonth(), shortMonth(), Row, Action() (+28 more)

### Community 144 - "supabaseAdmin"
Cohesion: 0.09
Nodes (42): GET(), generateFilingsNow(), generatePastFilingsAction(), GenerateState, GenerateButton(), bookDiscoveryCallAction(), Booking(), BookingPage() (+34 more)

### Community 145 - "chief-of-staff/README.md"
Cohesion: 0.12
Nodes (12): Format, Morning brief, Rules, Steps, How you work, When the Owner asks something else, Your job, Before you start (TalloCPA OS) (+4 more)

### Community 146 - "server-only"
Cohesion: 0.07
Nodes (63): server-only, @supabase/supabase-js, GET(), GET(), GET(), digestMessage(), DigestRow, longDay() (+55 more)

### Community 147 - "site-document.tsx"
Cohesion: 0.11
Nodes (15): GlobalNotFound(), metadata, inter, metadata, montserrat, metadata, SiteLayout(), SiteNotFound() (+7 more)

### Community 148 - "authority-templates.ts"
Cohesion: 0.13
Nodes (21): AUTHORITY_DOCUMENTS, AuthorityDocument, authorityDocumentFor(), BLANK, buildAuthority(), FilledAuthority, FilledField, fillTemplate() (+13 more)

### Community 149 - "index.ts"
Cohesion: 0.03
Nodes (34): acct(), ADVANCES_FROM, ASSETS, build(), COA_TEMPLATES, CONTRA, COST, EQUITY (+26 more)

### Community 150 - "pre-review-tools.ts"
Cohesion: 0.13
Nodes (22): compareLines(), LineChange, NEAR_SHARE, NOTABLE_AMOUNT, NOTABLE_PCT, pesos(), quarterStart(), ThresholdStatus (+14 more)

### Community 151 - "document-clerk/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Document Clerk's desk, Set up the desk (Cowork, once), Review queue, Rules (+1 more)

### Community 152 - "bundle-tools.tsx"
Cohesion: 0.36
Nodes (9): addBundleInvoiceAction(), deleteBundleInvoiceAction(), pageOf(), setBundlePageAction(), BundlePage(), ReadBundleAgain(), RemoveBundleInvoice(), Status() (+1 more)

### Community 153 - "template.ts"
Cohesion: 0.06
Nodes (45): corp, items, items, schedule, OWNER_PRICES, OWNER_SETTINGS, JobBand, jobField (+37 more)

### Community 154 - "filings/[id]/page.tsx"
Cohesion: 0.05
Nodes (63): ClientReturnsPage(), FilingRow, Returns(), FilingListRow, bookKind, BookRow, bookStatus, Event (+55 more)

### Community 155 - "tests/register.test.ts"
Cohesion: 0.40
Nodes (4): DocumentRow, approved(), as(), root

### Community 156 - "clients/schema.ts"
Cohesion: 0.19
Nodes (8): assignmentSchema, clientFields, editClientSchema, efpsGroupError, engagementSchema, NewClient, newClientSchema, base

### Community 157 - "[key]/page.tsx"
Cohesion: 0.09
Nodes (46): RFC-2606, AiState, ActivityList(), ActivityRow, outcome, when, AddWorkforceButton(), AssignForm() (+38 more)

### Community 158 - "step-files.tsx"
Cohesion: 0.39
Nodes (8): addStepFile(), removeStepFile(), startStepFileUpload(), FileChip(), StepFile, StepFileList(), StepFileUpload(), send()

### Community 159 - "ocr/schedule.ts"
Cohesion: 0.43
Nodes (5): readOrQueue(), CLIENT_SOURCES, inCutoffDays(), ocrTiming(), base

### Community 160 - "ai-oauth.test.ts"
Cohesion: 0.36
Nodes (6): approve(), as(), later(), NOW, root, sha()

### Community 161 - "Rework: one flow from lead to year-end"
Cohesion: 0.13
Nodes (14): After the rework (Owner, 26 November 2026), Books (Manager.io style, staff only), Build plan, Collections and the portal, Decisions (Owner, 25 November 2026), Firm, leads, calendar, year-end, Intake and Inbox, Navigation (+6 more)

### Community 162 - "books/periods.ts"
Cohesion: 0.52
Nodes (5): BOOKS_MONTH_STATUS_LABELS, isLocked(), monthsInPeriod(), onlyBooksReady(), periodLocked()

### Community 163 - "calendar/page.tsx"
Cohesion: 0.12
Nodes (32): cancelMeetingAction(), FormState, DisconnectButton(), addDays(), dayLabel(), ERRORS, TeamCalendar(), TeamCalendarPage() (+24 more)

### Community 164 - "portal-billing.test.ts"
Cohesion: 0.33
Nodes (3): as(), root, signIn()

### Community 165 - "handler.ts"
Cohesion: 0.07
Nodes (40): callsToday(), denied(), instructionsFor(), manilaDay(), McpRequest, McpResponse, Outcome, serverFor() (+32 more)

### Community 166 - "register/page.tsx"
Cohesion: 0.12
Nodes (35): amt(), CertificatesTable(), Href, LineParts(), one(), PartsLink(), PurchasesTable(), Register() (+27 more)

### Community 167 - "opengraph-image.tsx"
Cohesion: 0.40
Nodes (5): alt, contentType, Image(), montserrat(), size

### Community 168 - "@remixicon/react"
Cohesion: 0.04
Nodes (95): GET(), Content(), PortalNotificationSettingsPage(), emit(), listeners, markReadLocally(), notifyNotificationsChanged(), onChanged() (+87 more)

### Community 169 - "lead-attribution.test.ts"
Cohesion: 0.29
Nodes (4): LEAD, LinkRow, ReportRow, root

### Community 170 - "ai-employees.test.ts"
Cohesion: 0.22
Nodes (5): BOOKS, CLIENT_RECORDS, DOCUMENT_RECORDS, OWN, root

### Community 171 - "fixed-assets/forms.tsx"
Cohesion: 0.31
Nodes (10): addOpeningAssetAction(), AssetState, refresh(), runDepreciationAction(), setupAssetAction(), Message(), OpeningAssetForm(), RunDepreciationButton() (+2 more)

### Community 172 - "workpapers/load.ts"
Cohesion: 0.14
Nodes (20): Adjustment, PeriodFile, ReviewNote, Memo, MemoInput, MemoMonth, ALWAYS, MonthActivity (+12 more)

### Community 173 - "app/documents/page.tsx"
Cohesion: 0.08
Nodes (39): ApprovedReview(), ApprovedRow, ClientSelect(), ApprovedTable(), BOOKED_TYPES, bundleLabels(), ClientList(), ClientPending() (+31 more)

### Community 174 - "ticked-allocation.test.ts"
Cohesion: 0.32
Nodes (4): root, signIn(), submit(), verify()

### Community 175 - "acting-approver.test.ts"
Cohesion: 0.29
Nodes (3): as(), root, signIn()

### Community 176 - "registrations/[id]/page.tsx"
Cohesion: 0.12
Nodes (39): completeRegistrationAction(), CompleteButton(), StepBadge(), StepRow, YearRenewalsForm(), caseStatus, CertificateDetails, certificateLabel() (+31 more)

### Community 177 - "books-2307.test.ts"
Cohesion: 0.33
Nodes (3): Data, root, Row

### Community 178 - "authority-sheet.tsx"
Cohesion: 0.39
Nodes (6): AuthoritySheet(), AuthorityText(), Blank, blanksOf(), Piece, piecesOf()

### Community 179 - "Payment Proof Clerk's desk"
Cohesion: 0.13
Nodes (12): Payment proofs, Rules, Steps, How you work, Your job, 1. The payment mailbox (once; docs/SETUP.md → *Payment confirmations mailbox*), 2. TalloCPA OS: Settings → AI employees → **Payment Proof Clerk**, Before you start (+4 more)

### Community 180 - "vitest"
Cohesion: 0.06
Nodes (11): vitest, root, root, root, HASH, LEAD, root, Row (+3 more)

### Community 182 - "app/settings/page.tsx"
Cohesion: 0.11
Nodes (39): RemoveHolidayButton(), appliesTo(), DeadlineSettings(), fmtDate(), kindLabel, OcrSettings(), PaymentSettings(), periodNote() (+31 more)

### Community 184 - "rates.ts"
Cohesion: 0.24
Nodes (18): AmountRate, CorporateRate, corporateRates(), eightPercentRate(), graduatedIncomeTax(), IncomeTaxTable, mcitRate(), percentageTaxNonbankRate() (+10 more)

### Community 187 - "showMonth"
Cohesion: 0.04
Nodes (109): Doc, DocumentsCard(), when(), Cycle(), CyclePage(), CycleWithClient, DocRow, ExceptionRow (+101 more)

### Community 188 - "social-button.tsx"
Cohesion: 0.20
Nodes (12): DARK_INVERTED_BRANDS, SocialBrand, SocialBrandConfig, SocialButtonAppearance, SocialButtonBaseProps, SocialButtonLinkProps, SocialButtonProps, SocialButtonSize (+4 more)

### Community 189 - "calendar/ai-tools.ts"
Cohesion: 0.21
Nodes (10): asDate(), isoDay(), KIND_ORDER, manilaDay, manilaTime, SCHEDULE_MAX_DAYS, ScheduleItem, scheduleItems() (+2 more)

### Community 190 - "contribution-remittances.test.ts"
Cohesion: 0.40
Nodes (3): as(), postRun(), root

### Community 191 - "ref_node_path"
Cohesion: 0.06
Nodes (10): ctx, input, root, root, root, HASH, LEAD, root (+2 more)

### Community 192 - "profile.ts"
Cohesion: 0.06
Nodes (58): BrandSettingsState, finishBrandUpload(), refresh(), saveBrandSectionAction(), SAVED, StartBrandUpload, startBrandUpload(), BrandFileUpload() (+50 more)

### Community 193 - "names.ts"
Cohesion: 0.38
Nodes (5): PARTICLES, PersonName, splitPersonName(), SUFFIXES, tidy()

### Community 194 - "bir-mail-clerk/README.md"
Cohesion: 0.17
Nodes (9): BIR mail, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), BIR Mail Clerk's desk, Check it (+1 more)

### Community 195 - "registration-runner/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Registration Runner's desk, Set up the desk (Cowork, once), Registration check, Rules (+1 more)

### Community 196 - "clients/actions.ts"
Cohesion: 0.10
Nodes (33): ClientStatusTarget, createClientAction(), fieldErrors(), FormState, setIncomeTaxMethodAction(), updateClientAction(), ClientForm(), ClientValues (+25 more)

### Community 197 - "onboarding-officer/project-instructions.md"
Cohesion: 0.15
Nodes (10): Onboard a client, Rules, Steps, How you work, Never, Your job, Before you start (TalloCPA OS), Check it (+2 more)

### Community 198 - "notes.ts"
Cohesion: 0.17
Nodes (16): NoteState, NotesCard(), ClientNoteForm(), ICON, NotesTimeline(), when, inquiryAnswers(), NoteEntry (+8 more)

### Community 199 - "documents/[id]/page.tsx"
Cohesion: 0.09
Nodes (37): BOOKED_TYPES, BundleChild, PayrollDocument(), Supabase, PayrollReadState, KIND_LABEL, MATCH_BADGE, PayrollReadReview() (+29 more)

### Community 201 - "split-bundled-pdfs.test.ts"
Cohesion: 0.29
Nodes (3): bundle(), Part, root

### Community 202 - "ledger-lock.test.ts"
Cohesion: 0.33
Nodes (3): BOOK_LOCK_FORMS, doc(), root

### Community 206 - "idle-watcher.tsx"
Cohesion: 0.19
Nodes (19): POST(), ACTIVITY, IdleWatcher(), readCookie(), writeCookie(), formatIdleCookie(), IDLE_COOKIE, IDLE_COOKIE_MAX_AGE (+11 more)

### Community 207 - "funnel.test.ts"
Cohesion: 0.33
Nodes (3): HASH, LEAD, root

### Community 208 - "proposal-view.tsx"
Cohesion: 0.13
Nodes (19): acceptProposalAction(), AcceptState, jobName(), lineName(), longDate(), money(), php, ProposalView() (+11 more)

### Community 209 - "[id]/books/page.tsx"
Cohesion: 0.15
Nodes (29): booksContext(), BooksContext, booksViewFor(), fmtMonth(), one(), BooksFrame(), BooksSummaryPage(), Summary() (+21 more)

### Community 210 - "filings/actions.ts"
Cohesion: 0.15
Nodes (22): advanceFilingAction(), amendFilingAction(), amount, reviewHolding(), stepData(), text(), tieOutsBlocking(), workpapersFrom() (+14 more)

### Community 211 - "lib/books/actions.ts"
Cohesion: 0.13
Nodes (30): books(), checkInvoice(), checkSettlement(), invoiceModule(), revalidate(), saveInvoiceAction(), saveSettlementAction(), settlementModule() (+22 more)

### Community 216 - "confirmation.ts"
Cohesion: 0.25
Nodes (13): readBirMail, confirmationLines(), field(), FilingConfirmation, formatTin(), lastDay(), monthEnd(), MONTHS (+5 more)

### Community 217 - "ref_node_fs"
Cohesion: 0.06
Nodes (14): outDir, pkgDir, require, { version }, dir, api, ctx, fn (+6 more)

### Community 218 - "books-migration.test.ts"
Cohesion: 0.50
Nodes (3): approved(), as(), root

### Community 219 - "tests/books.test.ts"
Cohesion: 0.50
Nodes (3): approved(), as(), root

### Community 220 - "fixed-assets.test.ts"
Cohesion: 0.50
Nodes (3): as(), purchase(), root

### Community 221 - "workpapers.test.ts"
Cohesion: 0.50
Nodes (3): as(), bookedDoc(), root

### Community 223 - "tieouts.ts"
Cohesion: 0.22
Nodes (11): ExplainState, explainTieAction(), SIGNED, RegisterLine, purchases(), sales(), TIE_IDS, TieId (+3 more)

### Community 226 - "proof-actions.ts"
Cohesion: 0.21
Nodes (15): METHODS, ProofUpload(), send(), amount, date, ProofState, refresh(), rejectProofAction() (+7 more)

### Community 228 - "workpapers/page.tsx"
Cohesion: 0.19
Nodes (19): noteAction(), raiseNoteAction(), signWorkpaperAction(), tickAdjustmentAction(), ExplainForm(), amt(), one(), shiftMonth() (+11 more)

### Community 232 - "Building UIs with BoardUI"
Cohesion: 0.29
Nodes (7): BoardUI Pro, Building UIs with BoardUI, Choosing components, Design rules, Going deeper, Known gotchas, The workflow

### Community 233 - "cwt-2307-tracker.test.ts"
Cohesion: 0.47
Nodes (4): approve(), as(), root, send2307()

### Community 234 - "ledger.test.ts"
Cohesion: 0.33
Nodes (3): asCommit(), failsAtCommit(), root

### Community 241 - "returns-sign-off.test.ts"
Cohesion: 0.40
Nodes (3): as(), attach(), root

## Knowledge Gaps
- **32 isolated node(s):** `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY`, `npx`, `RFC-822`, `RFC-4180` (+27 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1999 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **26 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `next` to `server-only`, `ui.ts`, `dependencies`, `@remixicon/react`, `Badge`, `authorize/page.tsx`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `Centavos`, `clients/[id]/page.tsx`, `ocr/run.ts`, `form.tsx`, `ledger/types.ts`, `remittances/[id]/page.tsx`, `leads/[id]/page.tsx`, `bir-mail/forms.tsx`, `fees/[id]/page.tsx`, `[month]/page.tsx`, `returns/load.ts`, `fields.ts`, `books/forms.tsx`, `access.ts`, `pending-review.tsx`, `lock-bar.tsx`, `marketing/page.tsx`, `ledger/data.ts`, `supabaseServer`, `payroll/data.ts`, `deadlines/page.tsx`, `ai-oauth.test.ts`, `formatAmount`, `quote/page.tsx`, `webhook/route.ts`, `cx.ts`, `modal.tsx`, `portal/reports/page.tsx`, `settings/actions.ts`, `app/layout.tsx`, `intake-picker.tsx`, `form-2316.tsx`, `runs.tsx`, `ledger/books.ts`, `remittances/forms.tsx`, `calendar/staff.ts`, `parties/[id]/page.tsx`, `react`, `Notice`, `year-end/page.tsx`, `parse.ts`, `settlement-pages.tsx`, `link-upload.tsx`, `devDependencies`, `documents/actions.ts`, `batch/register.ts`, `Textarea`, `requireOwner`, `read.test.ts`, `move-bar.tsx`, `return-file-actions.ts`, `module-pages.tsx`, `invoice-pages.tsx`, `registrations/forms.tsx`, `blocks.tsx`, `requireStaff`, `sign-off-actions.tsx`, `payroll/forms.tsx`, `onboarding/page.tsx`, `work/page.tsx`, `supabaseAdmin`, `server-only`, `site-document.tsx`, `bundle-tools.tsx`, `filings/[id]/page.tsx`, `[key]/page.tsx`, `step-files.tsx`, `calendar/page.tsx`, `register/page.tsx`, `opengraph-image.tsx`, `@remixicon/react`, `fixed-assets/forms.tsx`, `app/documents/page.tsx`, `registrations/[id]/page.tsx`, `app/settings/page.tsx`, `showMonth`, `profile.ts`, `clients/actions.ts`, `documents/[id]/page.tsx`, `idle-watcher.tsx`, `proposal-view.tsx`, `[id]/books/page.tsx`, `filings/actions.ts`, `lib/books/actions.ts`, `tieouts.ts`, `proof-actions.ts`, `workpapers/page.tsx`?**
  _High betweenness centrality (0.129) - this node is a cross-community bridge._
- **What connects `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY`, `npx` to the rest of the system?**
  _32 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `server-only` be split into smaller, more focused modules?**
  _Cohesion score 0.1196808510638298 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `server-only`, `client`, `ui.ts`, `quote.ts`, `@remixicon/react`, `Centavos`, `Badge`, `authorize/page.tsx`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `Centavos`, `returns/types.ts`, `ocr/run.ts`, `credentials.ts`, `form.tsx`, `ledger/types.ts`, `remittances/[id]/page.tsx`, `webhook.ts`, `leads/[id]/page.tsx`, `runner.ts`, `bir-mail/forms.tsx`, `fees/[id]/page.tsx`, `returns/load.ts`, `fields.ts`, `access.ts`, `pending-review.tsx`, `lock-bar.tsx`, `ledger/data.ts`, `testing.ts`, `payroll/data.ts`, `deadlines/page.tsx`, `ocr/run.ts`, `payroll/payroll.test.ts`, `parties/[id]/page.tsx`, `portal/reports/page.tsx`, `settings/actions.ts`, `app/layout.tsx`, `document-scanner.tsx`, `intake-picker.tsx`, `pg`, `runs.tsx`, `ledger/books.ts`, `calendar/staff.ts`, `engine.ts`, `year-end/page.tsx`, `parse.ts`, `onboarding/ai-tools.ts`, `public.ts`, `devDependencies`, `Centavos`, `tieouts.test.ts`, `batch/register.ts`, `requireOwner`, `read.test.ts`, `move-bar.tsx`, `return-file-actions.ts`, `module-pages.tsx`, `invoice-pages.tsx`, `registrations/forms.tsx`, `collections/summary.ts`, `blocks.tsx`, `returns/books.test.ts`, `requireStaff`, `onboarding/page.tsx`, `work/page.tsx`, `supabaseAdmin`, `server-only`, `authority-templates.ts`, `index.ts`, `pre-review-tools.ts`, `template.ts`, `filings/[id]/page.tsx`, `tests/register.test.ts`, `clients/schema.ts`, `ocr/schedule.ts`, `ai-oauth.test.ts`, `books/periods.ts`, `calendar/page.tsx`, `portal-billing.test.ts`, `handler.ts`, `register/page.tsx`, `@remixicon/react`, `lead-attribution.test.ts`, `ai-employees.test.ts`, `workpapers/load.ts`, `app/documents/page.tsx`, `ticked-allocation.test.ts`, `acting-approver.test.ts`, `registrations/[id]/page.tsx`, `books-2307.test.ts`, `contact-access.test.ts`, `app/settings/page.tsx`, `catch-up.test.ts`, `rates.ts`, `tests/payroll.test.ts`, `returns-books.test.ts`, `showMonth`, `calendar/ai-tools.ts`, `contribution-remittances.test.ts`, `ref_node_path`, `profile.ts`, `names.ts`, `clients/actions.ts`, `notes.ts`, `year-end.test.ts`, `split-bundled-pdfs.test.ts`, `ledger-lock.test.ts`, `idle-watcher.tsx`, `funnel.test.ts`, `proposal-view.tsx`, `filings/actions.ts`, `connected-mailboxes.test.ts`, `confirmation.ts`, `ref_node_fs`, `books-migration.test.ts`, `tests/books.test.ts`, `fixed-assets.test.ts`, `workpapers.test.ts`, `adjustments.test.ts`, `cwt-2307-tracker.test.ts`, `ledger.test.ts`, `inactive-client-portal.test.ts`, `returns-sign-off.test.ts`?**
  _High betweenness centrality (0.123) - this node is a cross-community bridge._
- **Should `client` be split into smaller, more focused modules?**
  _Cohesion score 0.052564102564102565 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `server-only`, `ui.ts`, `dependencies`, `@remixicon/react`, `Badge`, `authorize/page.tsx`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `Centavos`, `clients/[id]/page.tsx`, `form.tsx`, `remittances/[id]/page.tsx`, `leads/[id]/page.tsx`, `bir-mail/forms.tsx`, `fees/[id]/page.tsx`, `[month]/page.tsx`, `fields.ts`, `books/forms.tsx`, `access.ts`, `pending-review.tsx`, `lock-bar.tsx`, `marketing/page.tsx`, `ledger/data.ts`, `supabaseServer`, `payroll/data.ts`, `deadlines/page.tsx`, `stat-cards.tsx`, `quote/page.tsx`, `how-we-work/page.tsx`, `cx.ts`, `modal.tsx`, `link-button.tsx`, `portal/reports/page.tsx`, `settings/actions.ts`, `app/layout.tsx`, `document-scanner.tsx`, `intake-picker.tsx`, `next`, `runs.tsx`, `ledger/books.ts`, `remittances/forms.tsx`, `cx`, `calendar/staff.ts`, `parties/[id]/page.tsx`, `Notice`, `year-end/page.tsx`, `settlement-pages.tsx`, `link-upload.tsx`, `devDependencies`, `documents/actions.ts`, `batch/register.ts`, `Textarea`, `requireOwner`, `move-bar.tsx`, `module-pages.tsx`, `invoice-pages.tsx`, `registrations/forms.tsx`, `blocks.tsx`, `requireStaff`, `sign-off-actions.tsx`, `payroll/forms.tsx`, `onboarding/page.tsx`, `work/page.tsx`, `supabaseAdmin`, `site-document.tsx`, `bundle-tools.tsx`, `template.ts`, `filings/[id]/page.tsx`, `[key]/page.tsx`, `step-files.tsx`, `calendar/page.tsx`, `register/page.tsx`, `@remixicon/react`, `fixed-assets/forms.tsx`, `app/documents/page.tsx`, `registrations/[id]/page.tsx`, `authority-sheet.tsx`, `app/settings/page.tsx`, `showMonth`, `social-button.tsx`, `profile.ts`, `clients/actions.ts`, `notes.ts`, `documents/[id]/page.tsx`, `idle-watcher.tsx`, `[id]/books/page.tsx`, `tieouts.ts`, `proof-actions.ts`, `workpapers/page.tsx`?**
  _High betweenness centrality (0.098) - this node is a cross-community bridge._
- **Should `migrate.yml` be split into smaller, more focused modules?**
  _Cohesion score 0.07407407407407407 - nodes in this community are weakly interconnected._