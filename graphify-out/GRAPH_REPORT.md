# Graph Report - tallocpa-dashboard  (2026-11-29)

## Corpus Check
- 1201 files · ~988,133 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 22 file(s) not represented in the graph (top: .css 11, (none) 4, .woff2 3)

## Summary
- 7249 nodes · 25416 edges · 221 communities (203 shown, 18 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 228 edges (avg confidence: 0.85)
- Token cost: 240,974 input · 0 output

## Graph Freshness
- Built from commit: `5001ee91`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- form-2307.ts
- index.ts
- migrate.yml
- ui.ts
- quote.ts
- dependencies
- peso
- TypeScript Config
- CI Workflow
- Free components
- Deadline Engine Docs
- app/settings/notifications/page.tsx
- Sign-in & Setup Docs
- react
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
- template.ts
- form-1604e.ts
- ocr/run.ts
- payroll/payroll.test.ts
- credentials.ts
- registrations/actions.ts
- scripts
- acting-approver/page.tsx
- cx
- Badge
- webhook.ts
- leads/[id]/page.tsx
- registrations/[id]/page.tsx
- Centavos
- fees/[id]/page.tsx
- tax-codes.ts
- returns/load.ts
- fields.ts
- ledger/data.ts
- people/schema.ts
- app/layout.tsx
- theme-toggle.tsx
- books/forms.tsx
- Apple Design
- lib/books/actions.ts
- returns/books.test.ts
- registrations/forms.tsx
- formatAmount
- next
- assets/schedule.ts
- Rules
- Animation Performance
- authorize/page.tsx
- @remixicon/react
- form.tsx
- vitest
- settlement-pages.tsx
- parties/[id]/page.tsx
- how-we-work/page.tsx
- runner.ts
- cx.ts
- Pro components
- modal.tsx
- button.tsx
- portal/reports/page.tsx
- settings/actions.ts
- register-xlsx.ts
- document-scanner.tsx
- intake-picker.tsx
- form-2316.tsx
- payment-proof/poll.ts
- notification-actions.tsx
- Recipes
- vat.ts
- BoardUI page patterns
- Pro templates
- documents/[id]/page.tsx
- Centavos
- addDays
- cx
- calendar/staff.ts
- boardui
- remittances/forms.tsx
- auth-templates.ts
- addDays
- invoice-pages.tsx
- Notice
- year-end/page.tsx
- Opening balances: checklist for any cut-off
- parse.ts
- portal/page.tsx
- fees/schedule.ts
- structured-data.ts
- bulk-actions.ts
- apply-migrations.sh
- marketing/page.tsx
- package.json
- notification-bell.tsx
- clients/[id]/page.tsx
- onboarding/page.tsx
- batch/register.ts
- Staff and Owner UX review (Phase 1)
- @remixicon/react
- Collections Clerk's desk
- [clientId]/page.tsx
- read.test.ts
- bundle-tools.tsx
- return-file-actions.ts
- deadlines/page.tsx
- chrome.tsx
- portal/reports/page.tsx
- collections/summary.ts
- [slug]/page.tsx
- supabaseServer
- task-form.tsx
- pre-review-assistant/README.md
- sign-off-actions.tsx
- payroll/types.ts
- payroll/forms.tsx
- blocks.tsx
- command-search.tsx
- supabaseAdmin
- chief-of-staff/README.md
- server-only
- rates.ts
- registration/ai-tools.ts
- addDays
- registration/ai-tools.ts
- document-clerk/README.md
- proof-upload.tsx
- steps.ts
- sign-off.ts
- move-bar.tsx
- cycle/page.tsx
- [key]/page.tsx
- books/export/route.ts
- runner-drafts.tsx
- runs.tsx
- Rework: one flow from lead to year-end
- deadlines/actions.ts
- TeamCalendar
- opening-checklist.tsx
- protocol.ts
- register/page.tsx
- opengraph-image.tsx
- Centavos
- manilaToday
- gemini.ts
- Building UIs with BoardUI
- workpapers/load.ts
- documents/[id]/page.tsx
- memo.ts
- acting-approver.test.ts
- parts.ts
- pending-review.tsx
- mailboxes/page.tsx
- Payment Proof Clerk's desk
- filings/actions.ts
- leads/actions.ts
- bir-filing-calendar/page.tsx
- deadlines/dates.ts
- firm/parallel-run/page.tsx
- social-button.tsx
- cancel.ts
- fixed-assets/forms.tsx
- social-button.tsx
- calendar/ai-tools.ts
- [id]/review-form.tsx
- returns-sign-off.test.ts
- profile.ts
- step-files.tsx
- bir-mail-clerk/README.md
- registration-runner/README.md
- params.ts
- onboarding-officer/project-instructions.md
- site-document.tsx
- ticked-allocation.test.ts
- generate-qap-fixture.mjs
- ui.tsx
- batch-reviewer/README.md
- month.ts
- templates/README.md
- package.json
- ledger.test.ts
- public.ts
- portal-nav.tsx
- cycle/actions.ts
- binder/page.tsx
- copy-opencv.mjs
- site/brand.ts
- filters.tsx
- ai-desks/README.md
- catch-up-actions.ts
- names.ts
- tieouts.test.ts
- eslint.config.mjs
- review-forms.tsx

## God Nodes (most connected - your core abstractions)
1. `supabaseServer()` - 460 edges
2. `cx` - 321 edges
3. `react` - 307 edges
4. `Notice()` - 305 edges
5. `Button()` - 286 edges
6. `Skeleton()` - 280 edges
7. `next` - 276 edges
8. `vitest` - 232 edges
9. `Card()` - 218 edges
10. `Badge()` - 211 edges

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

## Communities (221 total, 18 thin omitted)

### Community 0 - "form-2307.ts"
Cohesion: 0.08
Nodes (52): BooksContext, Certificates(), Staff2307Page(), load2307Staff(), print2307Href(), Portal2307(), Portal2307Page(), one() (+44 more)

### Community 1 - "index.ts"
Cohesion: 0.02
Nodes (79): acct(), ADVANCES_FROM, ASSETS, build(), CONTRA, COST, EQUITY, EXPENSES (+71 more)

### Community 2 - "migrate.yml"
Cohesion: 0.07
Nodes (26): concurrency, cancel-in-progress, group, default, description, type, SUPABASE_DB_URL, dry_run (+18 more)

### Community 3 - "ui.ts"
Cohesion: 0.11
Nodes (31): MonthSelect(), TransactionJournal(), BookingFields(), SegmentedControl(), SegmentedControlItem(), taxOn(), BOOKS_MODULES, BOOKS_VIEW_COOKIE (+23 more)

### Community 4 - "quote.ts"
Cohesion: 0.10
Nodes (38): PriceRow, EstimatedProfile, estimateProfile(), gapFor(), GapRow, has(), buildQuote(), catchUpFor() (+30 more)

### Community 5 - "dependencies"
Cohesion: 0.12
Nodes (16): dependencies, exceljs@4.4.0, @internationalized/date@^3.12.4, next@16.4.6, pg@^8.23.1, react@19.3.0, react-aria-components@^1.22.1, @remixicon/react@^4.9.0 (+8 more)

### Community 6 - "peso"
Cohesion: 0.10
Nodes (33): Detail(), maskNumber(), StatementPage(), metadata, Shared(), SharedStatementPage(), Billing(), PortalBilling() (+25 more)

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

### Community 11 - "app/settings/notifications/page.tsx"
Cohesion: 0.30
Nodes (12): Content(), NotificationSettingsPage(), TelegramLinkButton(), TelegramSwitch(), TelegramUnlinkButton(), TelegramEnv, telegramEnv(), LinkState (+4 more)

### Community 12 - "Sign-in & Setup Docs"
Cohesion: 0.20
Nodes (9): First Owner Bootstrap (staff_profiles insert), Google OAuth Sign-In, Magic Link Email with 6-digit Code, Resend Custom SMTP, Setup Guide, Vercel Deployment (app.tallocpa.com), ocr-provider Interface (Gemini paid tier), Technology Stack (+1 more)

### Community 13 - "react"
Cohesion: 0.05
Nodes (82): nextConfig, next, react, BirMailMessagePage(), Mail, manilaDay(), Message(), BirMailPage() (+74 more)

### Community 14 - "Sign-off, Ledger & Payments"
Cohesion: 0.25
Nodes (8): Amendment Workflow, Bookkeeping (Phase 1B double-entry ledger), Collections & Statement of Account, Payment Check at Owner Approval, Period Lock, Roles: Owner, Acting Approver, Reviewer, Staff, Client User, Sign-Off Chain, Tax Computation & Returns

### Community 15 - "books/forms.tsx"
Cohesion: 0.18
Nodes (37): ArapState, changeBooksStartAction(), checkArapFile(), checkOpeningFile(), closeYearAction(), confirmAllAction(), confirmEntryAction(), decideAmendmentAction() (+29 more)

### Community 16 - "Brand, Fees & Service Lines"
Cohesion: 0.29
Nodes (7): Brands & Firm Settings, Clients & Engagements, Appendix A: Draft Fee Bands, Fee Schedule & Pricing, Gross Receipts Watch (P2.5M warning before P3M VAT), Service Lines, Website Calculator Review Findings

### Community 17 - "Portal, OCR & Scores"
Cohesion: 0.38
Nodes (7): Client Compliance Score (green/yellow/red), Client Portal, Dashboards & Scores, Assigning an Uploaded Document to a Period, Monthly Cycle & Cutoff, OCR Intake & Review Queue, Prior-Year Exceptions Queue

### Community 18 - "statements.ts"
Cohesion: 0.08
Nodes (48): WithdrawReportButton(), fmtDate(), lastMonth(), Reports(), ReportsPage(), PortalReport(), Report(), when() (+40 more)

### Community 19 - "Data Model & Security Docs"
Cohesion: 0.33
Nodes (4): Supabase Project Setup (Singapore), Data Model (first draft), Notifications & Automation (Resend, n8n plumbing only), Privacy, Security, Retention

### Community 20 - "income.ts"
Cohesion: 0.08
Nodes (78): BIR_LINES, BirGroup, BirLine, BirLineKey, isBirLine(), annualAttachments(), balanceSheet(), compute1701() (+70 more)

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
Cohesion: 0.09
Nodes (39): OcrRate, OwnerSections(), Queue, QueueCell(), waited(), ClientRow, order, PartCell() (+31 more)

### Community 42 - "compare.ts"
Cohesion: 0.06
Nodes (66): ParallelRun(), ParallelRunPage(), quarterMonths(), Atcs(), Diff(), Documents(), FigureRows(), KIND (+58 more)

### Community 43 - "template.ts"
Cohesion: 0.08
Nodes (34): corp, items, items, schedule, OWNER_PRICES, OWNER_SETTINGS, jobField, ProposalJob (+26 more)

### Community 44 - "form-1604e.ts"
Cohesion: 0.04
Nodes (95): branch4(), branchOfTin(), payeeKeyOf(), tinDashed(), tinDigits(), tinHasBranch(), alphaCols(), Alphalist (+87 more)

### Community 45 - "ocr/run.ts"
Cohesion: 0.09
Nodes (28): isSplittable(), MAX_BUNDLE_PAGES, OcrManyOutput, ocrManySchema, OcrPart, page, parseMany(), pdfPageCount() (+20 more)

### Community 46 - "payroll/payroll.test.ts"
Cohesion: 0.10
Nodes (37): GridRow, MonthGrid(), toInput(), AnnualSummary, annualSummary(), annualTax(), computeEmployeeYear(), dateForYear() (+29 more)

### Community 47 - "credentials.ts"
Cohesion: 0.04
Nodes (66): maxDuration, POST(), createKeyAction(), copy(), expiryFrom(), hashKey(), isKeyShaped(), KEY_PREFIX (+58 more)

### Community 48 - "registrations/actions.ts"
Cohesion: 0.14
Nodes (20): ClientCaseKind, dtiRegisteredOn(), FormState, openYearRenewalsAction(), PROOF_TYPES, YearRenewalsForm(), branchSchema, certificateSchema (+12 more)

### Community 49 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, db:seed:generate, dev, email:auth-templates, lint, postinstall, start (+3 more)

### Community 50 - "acting-approver/page.tsx"
Cohesion: 0.23
Nodes (16): loadLockContext(), Acting(), ActingApproverPage(), Approval, stateBadge, activeFor(), Appointment, appointmentRow() (+8 more)

### Community 51 - "cx"
Cohesion: 0.07
Nodes (37): switchBusinessAction(), BusinessSwitcher(), ALL_BUSINESSES, PORTAL_BUSINESS_COOKIE, Breadcrumb(), BreadcrumbItemProps, BreadcrumbProps, IconComponent (+29 more)

### Community 52 - "Badge"
Cohesion: 0.06
Nodes (88): EmployerCard(), ClientReturnsPage(), FilingRow, Returns(), amt(), one(), shiftMonth(), SignStatus() (+80 more)

### Community 53 - "webhook.ts"
Cohesion: 0.09
Nodes (46): maxDuration, POST(), TelegramApi, telegramApi(), ALLOWED, BUTTON_LABELS, checked(), Choice (+38 more)

### Community 54 - "leads/[id]/page.tsx"
Cohesion: 0.09
Nodes (33): NoteState, NotesCard(), ClientNoteForm(), BookingLink(), DiscoveryCallForm(), LostForm(), ProposalSent, Result() (+25 more)

### Community 55 - "registrations/[id]/page.tsx"
Cohesion: 0.16
Nodes (27): CompleteButton(), StepBadge(), caseStatus, CertificateDetails, certificateLabel(), fmt(), Registration(), RegistrationPage() (+19 more)

### Community 56 - "Centavos"
Cohesion: 0.07
Nodes (59): EmployeeDetail(), EmployeePage(), buildAlphalist(), Certificates2316, certificatesFromRaw(), form2316(), Form2316Employer, Form2316Signatory (+51 more)

### Community 57 - "fees/[id]/page.tsx"
Cohesion: 0.14
Nodes (32): activateAction(), createFromTemplateAction(), deleteDraftAction(), FeeFormState, newDraftSchema, refresh(), savePricesAction(), saveSettingsAction() (+24 more)

### Community 58 - "tax-codes.ts"
Cohesion: 0.17
Nodes (17): SettingsPage(), loadTaxCodes(), appliesTo(), canGoOn(), formsFor(), InvoiceKind, placeOf(), RETURN_LINES (+9 more)

### Community 59 - "returns/load.ts"
Cohesion: 0.08
Nodes (51): markCwtFollowedUpAction(), recomputeWorksheetAction(), WorksheetState, qapBuckets(), sawtBuckets(), ATC_MASTER, AtcInfo, lookupAtc() (+43 more)

### Community 60 - "fields.ts"
Cohesion: 0.13
Nodes (22): checkFields(), Issue, num(), msgs(), ok, dateFarFromMonth(), iso(), month() (+14 more)

### Community 61 - "ledger/data.ts"
Cohesion: 0.09
Nodes (33): Accounts(), AccountsPage(), GROUPS, AccountForm(), CASH_FLOW_CLASSES, CashFlowClass, defaultCashFlow(), codes (+25 more)

### Community 62 - "people/schema.ts"
Cohesion: 0.11
Nodes (34): addContactBusinessAction(), ContactFormState, createContactAction(), errorsOf(), refresh(), removeContactBusinessAction(), saveContactDetailsAction(), updateContactAccessAction() (+26 more)

### Community 63 - "app/layout.tsx"
Cohesion: 0.09
Nodes (40): AppLayout(), nav, ownerNav, OwnerNavLinks(), roleLabel, UserMenu(), items, Links() (+32 more)

### Community 64 - "theme-toggle.tsx"
Cohesion: 0.08
Nodes (37): react-dom@19.3.0, react-dom, EmailSwitches(), EmailSwitchGroup, applyTheme(), applyThemeWithTransition(), createBlurCircleMask(), currentTheme() (+29 more)

### Community 65 - "books/forms.tsx"
Cohesion: 0.17
Nodes (21): AmendmentDecision(), ArapDecision(), BookPicker(), ConfirmAllButton(), ConfirmButton(), PermitForm(), RelockForm(), RepostRegisterButton() (+13 more)

### Community 66 - "Apple Design"
Cohesion: 0.09
Nodes (21): 10. Gesture design details (the "feel" checklist), 11. Frame-level smoothness, 12. Materials & depth — translucency conveys hierarchy, 13. Multimodal feedback — motion + sound + haptics, 14. Reduced motion & accessibility, 15. Typography — optical sizing, tracking, leading, 16. Design foundations — the eight principles, 17. Process (+13 more)

### Community 67 - "lib/books/actions.ts"
Cohesion: 0.09
Nodes (44): blankLine(), InvoiceFormValue, decideUnlockAction(), lockMonthAction(), LockState, refresh(), requestLockAction(), requestUnlockAction() (+36 more)

### Community 68 - "returns/books.test.ts"
Cohesion: 0.13
Nodes (25): form1701, form1702RT, year, BUSINESS_TAX_FORMS, form1701Q, form1702Q, individual, individual (+17 more)

### Community 69 - "registrations/forms.tsx"
Cohesion: 0.12
Nodes (28): openClientCaseAction(), caseNote, caseTitle, Check(), ChecklistPreview(), ClientCaseForm(), statusTone, submitLabel (+20 more)

### Community 70 - "formatAmount"
Cohesion: 0.10
Nodes (44): BankAccountsRoute(), booksContext(), booksViewFor(), fmtDate(), fmtMonth(), one(), BooksFrame(), BooksList() (+36 more)

### Community 71 - "next"
Cohesion: 0.07
Nodes (50): RemoveBusinessButton(), AuditRow, Contact(), ContactPage(), day, when, SignOffActions(), Detail() (+42 more)

### Community 72 - "assets/schedule.ts"
Cohesion: 0.35
Nodes (10): accumulated(), bookFor(), CAPITALIZATION_THRESHOLD, depreciationFor(), monthIndex(), monthTotals(), rangeTotals(), RESIDUAL (+2 more)

### Community 73 - "Rules"
Cohesion: 0.09
Nodes (20): caveman, Example output, How to invoke, See also, What it does, 1. Answer first, 2. Kill ceremony, 3. Short word (+12 more)

### Community 74 - "Animation Performance"
Cohesion: 0.11
Nodes (17): Animation Performance, Hard Rules, Initial Response, Operating Posture, Phase 1: Find what animates, Phase 2: Diagnose, Phase 3: Report, React: Don't Animate Through State (+9 more)

### Community 75 - "authorize/page.tsx"
Cohesion: 0.06
Nodes (49): RFC-7636, RFC-8414, allowAction(), check(), Checked, ConsentState, denyAction(), AuthorizePage() (+41 more)

### Community 76 - "@remixicon/react"
Cohesion: 0.06
Nodes (46): DashboardStat, DashboardStats(), icons, DEFAULT_FOOTER_STATS, DEFAULT_STATS, DELTA_STYLES, DeltaPill(), FooterStatCard() (+38 more)

### Community 77 - "form.tsx"
Cohesion: 0.14
Nodes (32): GET(), Link, pageAttribution(), previewQuoteAction(), PreviewState, quoteFields(), requestQuoteAction(), SERVICES (+24 more)

### Community 78 - "vitest"
Cohesion: 0.02
Nodes (64): pg, vitest, dir, poolConfig(), ctx, input, root, root (+56 more)

### Community 79 - "settlement-pages.tsx"
Cohesion: 0.11
Nodes (26): PaymentsNewPage(), PaymentsListPage(), PaymentsEditPage(), PaymentsViewPage(), ReceiptsNewPage(), ReceiptsListPage(), ReceiptsEditPage(), ReceiptsViewPage() (+18 more)

### Community 80 - "parties/[id]/page.tsx"
Cohesion: 0.08
Nodes (46): fieldErrors(), mergePartyAction(), PartyFormState, savePartyAction(), setPresetAccountAction(), fmtDate(), PartyPage(), datAddress() (+38 more)

### Community 81 - "how-we-work/page.tsx"
Cohesion: 0.15
Nodes (30): HowWeWorkPage(), metadata, Pair(), Split(), step(), StepText(), TimelineFigure(), Chip() (+22 more)

### Community 82 - "runner.ts"
Cohesion: 0.09
Nodes (40): StepRow, Row, CaseRow, taxpayerTypeLabel, CaseDetail, caseId, CaseListRow, CaseStepDetail (+32 more)

### Community 83 - "cx.ts"
Cohesion: 0.05
Nodes (41): AvatarColor, AvatarProps, AvatarSize, styles, CHIP_COLORS, ChipProps, ChipVariant, styles (+33 more)

### Community 84 - "Pro components"
Cohesion: 0.06
Nodes (31): Activity Rings Card, Agent Avatar, Agent Creator, Agent Limits Card, Agent Progress, Area Chart Card, Bar List Card, Calendar (+23 more)

### Community 85 - "modal.tsx"
Cohesion: 0.09
Nodes (36): DecideUnlock(), LockControl(), LockMonth(), Message(), RequestLock(), UnlockDialog(), Button(), ButtonLinkProps (+28 more)

### Community 86 - "button.tsx"
Cohesion: 0.09
Nodes (27): apply(), cookieSaysCollapsed(), isCollapsed(), SidebarToggle(), subscribe(), IconButton(), IconButtonProps, IconButtonSize (+19 more)

### Community 87 - "portal/reports/page.tsx"
Cohesion: 0.10
Nodes (54): Books(), PortalBooks(), basePeriod(), HeldNote(), holdsWhat(), BooksSection(), NavRow(), PortalReports() (+46 more)

### Community 88 - "settings/actions.ts"
Cohesion: 0.27
Nodes (9): easterSunday(), HolidayKind, HolidayRule, holidayYear(), iso(), STANDARD_HOLIDAYS, StandardHoliday, suggestedDate() (+1 more)

### Community 89 - "register-xlsx.ts"
Cohesion: 0.11
Nodes (32): file(), GET(), safe(), PayrollDocument(), ReadPayrollButton(), buildEmployeeTemplate(), sortItems(), targetOptions() (+24 more)

### Community 90 - "document-scanner.tsx"
Cohesion: 0.18
Nodes (20): Adjuster(), DocumentScanner(), capture(), saveScan(), Stage, CV, detectDocument(), loadCv() (+12 more)

### Community 91 - "intake-picker.tsx"
Cohesion: 0.13
Nodes (24): SelectItem(), AttributionKeeper(), noop(), readAttribution(), useAttribution(), IntakePicker(), EwtKind, ATTRIBUTION_KEY (+16 more)

### Community 92 - "form-2316.tsx"
Cohesion: 0.23
Nodes (15): amount(), BoxCells(), cx(), DateBoxes(), Form2316(), Form2316Set(), Item(), mmddyyyy() (+7 more)

### Community 93 - "payment-proof/poll.ts"
Cohesion: 0.08
Nodes (47): RFC-822, GET(), addDays(), BIR_MAIL_KINDS, classifyBirMail(), findTins(), isBirSender(), iso() (+39 more)

### Community 94 - "notification-actions.tsx"
Cohesion: 0.09
Nodes (28): NotificationFilterTabs(), NotificationRowData, SegmentedControlItemProps, SegmentedControlProps, SegmentedControlVariant, Thumb, IconComponent, PillTab() (+20 more)

### Community 95 - "Recipes"
Cohesion: 0.14
Nodes (13): BoardUI motion reference, Charts and data, Checklist before shipping motion, Duration scale, Hover and press, Modals, Popovers, dropdowns, selects (the soft blur-in), Principles (+5 more)

### Community 96 - "vat.ts"
Cohesion: 0.15
Nodes (34): tin9(), invoiceLabel(), sawtAnnualAttachments(), SawtAnnualForm, sawtAttachments(), sawtCsv(), sawtDat(), SawtForm (+26 more)

### Community 97 - "BoardUI page patterns"
Cohesion: 0.12
Nodes (14): BoardUI component catalog, AI chat page, Auth page, BoardUI page patterns, Dashboard page, Settings, Table page, When a template fits, use it (+6 more)

### Community 98 - "Pro templates"
Cohesion: 0.18
Nodes (11): AI Chat Template, AI Image Generation Template, AI Profile Template, Finance Dashboard Template, Home Dashboard Template, HR Management Template, Marketing Dashboard Template, Medical Report Template (+3 more)

### Community 99 - "documents/[id]/page.tsx"
Cohesion: 0.09
Nodes (40): applyColumnsAction(), done(), payrollDocument(), PayrollReadState, readPayrollAction(), saveColumnMap(), savePayrollReadAction(), KIND_LABEL (+32 more)

### Community 100 - "Centavos"
Cohesion: 0.08
Nodes (36): BookPrint(), BookPrintPage(), PrintButton(), LooseLeafHead, LooseLeafPages(), Pad(), BookEntry, BookKind (+28 more)

### Community 101 - "addDays"
Cohesion: 0.08
Nodes (44): ClientValues, TAX_TYPES, TaxType, CoverageClient, coverageGaps(), Gap, GapKind, isWeekend() (+36 more)

### Community 102 - "cx"
Cohesion: 0.05
Nodes (74): react-aria-components, ChipColor, animateTag(), ComboBox(), ComboBoxItem(), ComboBoxItemProps, ComboBoxProps, ComboBoxSection() (+66 more)

### Community 103 - "calendar/staff.ts"
Cohesion: 0.14
Nodes (31): disconnectCalendarAction(), FormState, GET(), GET(), DisconnectButton(), disconnectMailboxAction(), uuid, GET() (+23 more)

### Community 104 - "boardui"
Cohesion: 0.40
Nodes (4): DO_NOT_TRACK, NODE_USE_ENV_PROXY, npx, boardui

### Community 105 - "remittances/forms.tsx"
Cohesion: 0.19
Nodes (28): DueDateForm(), EmployerNumberForm(), HandlesContributionsSwitch(), PrepareForm(), RemitForm(), RemittanceButton(), RemittanceFileUpload(), send() (+20 more)

### Community 106 - "auth-templates.ts"
Cohesion: 0.21
Nodes (10): dir, readme, templates, afterButton(), AUTH_EMAIL_BRAND, authEmailTemplates(), AuthTemplate, escape() (+2 more)

### Community 107 - "addDays"
Cohesion: 0.08
Nodes (51): Rule, PlannedObligation, compareIso(), IsoDate, lastDayOfMonth(), DeadlineRule, DueRule, EfpsGroup (+43 more)

### Community 108 - "invoice-pages.tsx"
Cohesion: 0.09
Nodes (35): SearchParams, INVOICE_KINDS, InvoiceEdit(), InvoiceList(), InvoiceView(), Kind, Props, STATUS_TONE (+27 more)

### Community 109 - "Notice"
Cohesion: 0.06
Nodes (118): discardBatchAction(), postStagedBatchAction(), BatchReviewForm(), DiscardBatch(), needsLook(), PARTY, ReviewRow, BatchUpload() (+110 more)

### Community 110 - "year-end/page.tsx"
Cohesion: 0.06
Nodes (51): BooksLockBar(), ICON, LockBarFor(), MonthLock(), LockContext, FormState, setYearEndCheckAction(), TickForm() (+43 more)

### Community 111 - "Opening balances: checklist for any cut-off"
Cohesion: 0.40
Nodes (4): Choosing the cut-off, Opening balances: checklist for any cut-off, The checklist, What the app does with a mid-year cut-off

### Community 112 - "parse.ts"
Cohesion: 0.08
Nodes (42): readBirMail, confirmationLines(), field(), FilingConfirmation, formatTin(), lastDay(), monthEnd(), MONTHS (+34 more)

### Community 113 - "portal/page.tsx"
Cohesion: 0.08
Nodes (47): Lines(), lineStyle, Problems(), sameFigures(), Schedule(), when(), Worksheet(), WorksheetPage() (+39 more)

### Community 114 - "fees/schedule.ts"
Cohesion: 0.12
Nodes (21): dateFmt, statusLabel, statusTone, Supabase, conditionsSchema, FEE_ITEM_COLUMNS, FEE_SCHEDULE_COLUMNS, FeeItemRow (+13 more)

### Community 115 - "structured-data.ts"
Cohesion: 0.14
Nodes (20): robots(), metadata, sitemap(), SiteBrand, BRAND_NAME, QUOTE_LABEL, SITE_URL, siteUrl() (+12 more)

### Community 116 - "bulk-actions.ts"
Cohesion: 0.15
Nodes (21): ApproveItem, approveSelectedAction(), BOOKED, INVOICED, key(), approveDocumentAction(), DocumentCodes, slpCategoryFromCodes() (+13 more)

### Community 118 - "marketing/page.tsx"
Cohesion: 0.10
Nodes (31): createLinkAction(), MarketingState, text(), ArchiveButton(), CopyLink(), CreateLinkForm(), N(), pct() (+23 more)

### Community 119 - "package.json"
Cohesion: 0.12
Nodes (16): devDependencies, @tailwindcss/turbopack@4.3.3, tsx@^4.23.15, @types/node@^20, @types/pg@^8.23.1, @types/react@^19, @types/react-dom@^19, typescript@^5 (+8 more)

### Community 120 - "notification-bell.tsx"
Cohesion: 0.06
Nodes (71): GET(), SheetPreview(), emit(), listeners, markReadLocally(), notifyNotificationsChanged(), onChanged(), onFocus() (+63 more)

### Community 121 - "clients/[id]/page.tsx"
Cohesion: 0.11
Nodes (31): ClientStatusTarget, StaffOptions(), DocumentsCard(), when(), AssignForm(), CatchUpForm(), IncomeTaxMethodForm(), RemoveAssignmentButton() (+23 more)

### Community 122 - "onboarding/page.tsx"
Cohesion: 0.09
Nodes (39): ClientTab, ClientTabs(), UNDER, addClientFile(), KINDS, OnboardingState, refresh(), removeClientFileAction() (+31 more)

### Community 123 - "batch/register.ts"
Cohesion: 0.08
Nodes (47): BatchPreview, BatchState, postBatchAction(), previewBatchAction(), readAndCheck(), GET(), safe(), PortalBatchPreview (+39 more)

### Community 124 - "Staff and Owner UX review (Phase 1)"
Cohesion: 0.18
Nodes (10): Build order, Capital expenditure and depreciation, Data flow: one register, Deadline safeguards, Findings, Owner's decisions (25 November 2026), Recommendations, Sidebar (+2 more)

### Community 125 - "@remixicon/react"
Cohesion: 0.06
Nodes (73): @remixicon/react, RequestDetail(), RequestPage(), Row, TaskDetail(), TaskPage(), registrationSteps(), STEP_STATUS (+65 more)

### Community 126 - "Collections Clerk's desk"
Cohesion: 0.14
Nodes (11): Collections run, Rules, Steps, Where to deposit, How you work, Your job, Before you start (TalloCPA OS), Check it (+3 more)

### Community 127 - "[clientId]/page.tsx"
Cohesion: 0.05
Nodes (82): addChargeAction(), applyCreditAction(), approveLateSurchargeAction(), clearRemittedAction(), date, depositSchema, markRemittedAction(), MoneyState (+74 more)

### Community 128 - "read.test.ts"
Cohesion: 0.05
Nodes (76): RFC-4180, SPREADSHEET_TYPES, geminiJson(), PayrollItem, amountOf(), applyColumns(), CATEGORY_ALIASES, columnsOf() (+68 more)

### Community 129 - "bundle-tools.tsx"
Cohesion: 0.22
Nodes (14): addBundleInvoiceAction(), deleteBundleInvoiceAction(), pageOf(), setBundlePageAction(), BundlePage(), ReadBundleAgain(), RemoveBundleInvoice(), Status() (+6 more)

### Community 130 - "return-file-actions.ts"
Cohesion: 0.09
Nodes (48): RFC-2047, RFC-2822, GET(), RetryBookEntry(), send(), addReturnFile(), checkEsubmissionReplyAction(), markEsubmissionSentAction() (+40 more)

### Community 131 - "deadlines/page.tsx"
Cohesion: 0.14
Nodes (28): AmendmentCard(), BooksStillOpen(), Deadlines(), documentsWaiting(), FilingGroup(), GROUP_HINT, one(), OpenRow (+20 more)

### Community 132 - "chrome.tsx"
Cohesion: 0.18
Nodes (19): GlobalNotFound(), metadata, SiteLayout(), SiteNotFound(), HomePage(), SiteDocument(), ButtonLink(), Lockup() (+11 more)

### Community 133 - "portal/reports/page.tsx"
Cohesion: 0.16
Nodes (13): describeDue(), FREQUENCY_SECTIONS, ordinal(), periodWord, TAX_TYPE_GROUPS, taxTypeOfForm(), FiledFileRow, FiledReturn (+5 more)

### Community 134 - "collections/summary.ts"
Cohesion: 0.24
Nodes (11): bucketFor(), bucketLabel, DEPOSIT_TO, ItemCategory, othersName(), REMITTANCE_BUCKETS, summarize(), SUMMARY_BUCKETS (+3 more)

### Community 135 - "[slug]/page.tsx"
Cohesion: 0.14
Nodes (28): AboutPage(), HOW, metadata, BRING, ContactList(), ContactPage(), metadata, FaqPage() (+20 more)

### Community 136 - "supabaseServer"
Cohesion: 0.04
Nodes (93): addEngagementAction(), assignStaffAction(), createClientAction(), fieldErrors(), FormState, removeAssignmentAction(), setCatchUpAction(), setClientStatusAction() (+85 more)

### Community 137 - "task-form.tsx"
Cohesion: 0.24
Nodes (18): ClientOption, pesos, StaffOption, TaskWorkflow(), askClientAction(), createTaskAction(), fieldErrors(), optionalDate (+10 more)

### Community 138 - "pre-review-assistant/README.md"
Cohesion: 0.17
Nodes (9): Pre-review, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), Check it, Pre-Review Assistant's desk (+1 more)

### Community 139 - "sign-off-actions.tsx"
Cohesion: 0.24
Nodes (11): SignOffState, checkTone, checkWord, needsNote(), noteLabel(), noteRequired(), PaymentCheck, PaymentCheckView() (+3 more)

### Community 140 - "payroll/types.ts"
Cohesion: 0.11
Nodes (23): exceljs, cellText(), CheckedEmployees, checkEmployeeImport(), code(), EMPLOYEE_IMPORT_COLUMNS, EMPLOYEE_SHEET, EmployeeImportRow (+15 more)

### Community 141 - "payroll/forms.tsx"
Cohesion: 0.09
Nodes (60): checkEmployeeFile(), deleteItemAction(), deletePriorEmployerAction(), EmployeeImportState, fieldErrors(), fileOf(), FormState, friendly() (+52 more)

### Community 142 - "blocks.tsx"
Cohesion: 0.14
Nodes (20): FLOW_ICONS, GROUP_SPAN, metadata, metadata, BreadcrumbItem(), Crumb, Crumbs(), H1 (+12 more)

### Community 143 - "command-search.tsx"
Cohesion: 0.14
Nodes (20): globalSearch(), SearchHit, SearchKind, CommandSearch(), Icon, isMac(), KINDS, noop() (+12 more)

### Community 144 - "supabaseAdmin"
Cohesion: 0.08
Nodes (51): GET(), bookDiscoveryCallAction(), Booking(), BookingPage(), metadata, when, bookClientMeetingAction(), CancelState (+43 more)

### Community 145 - "chief-of-staff/README.md"
Cohesion: 0.12
Nodes (12): Format, Morning brief, Rules, Steps, How you work, When the Owner asks something else, Your job, Before you start (TalloCPA OS) (+4 more)

### Community 146 - "server-only"
Cohesion: 0.07
Nodes (56): server-only, @supabase/supabase-js, GET(), GET(), GET(), digestMessage(), DigestRow, longDay() (+48 more)

### Community 147 - "rates.ts"
Cohesion: 0.24
Nodes (18): AmountRate, CorporateRate, corporateRates(), eightPercentRate(), graduatedIncomeTax(), IncomeTaxTable, mcitRate(), percentageTaxNonbankRate() (+10 more)

### Community 148 - "registration/ai-tools.ts"
Cohesion: 0.13
Nodes (22): AUTHORITY_DOCUMENTS, AuthorityDocument, authorityDocumentFor(), authorityRequirement(), BLANK, buildAuthority(), FilledAuthority, FilledField (+14 more)

### Community 149 - "addDays"
Cohesion: 0.15
Nodes (19): loadAssets(), Row, addDays(), parseIso(), standingLine(), lastMonth(), loadMyWork(), MyWork (+11 more)

### Community 150 - "registration/ai-tools.ts"
Cohesion: 0.03
Nodes (118): RFC-2606, zod, DRAFT_KIND_LABELS, DraftLine, NewDraft, saveDraft(), BOOKS_LEVELS, DEPARTMENTS (+110 more)

### Community 151 - "document-clerk/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Document Clerk's desk, Set up the desk (Cowork, once), Review queue, Rules (+1 more)

### Community 152 - "proof-upload.tsx"
Cohesion: 0.19
Nodes (16): METHODS, ProofUpload(), send(), amount, date, ProofState, refresh(), rejectProofAction() (+8 more)

### Community 153 - "steps.ts"
Cohesion: 0.08
Nodes (26): amendmentWords, approval(), BillingFacts, BIR_CHANGES, birForm(), BranchOptions, CaseStep, certificateApplication (+18 more)

### Community 154 - "sign-off.ts"
Cohesion: 0.11
Nodes (18): Row, FilingRow, QueueFiling, QueueViewer, ReviewQueue, availableActions(), FilingState, FilingStatus (+10 more)

### Community 155 - "move-bar.tsx"
Cohesion: 0.33
Nodes (12): moveSelectedAction(), MoveState, plural(), requestUnlockToDeferAction(), unapproveSelectedAction(), MoveBar(), MoveItem, crossesYear() (+4 more)

### Community 156 - "cycle/page.tsx"
Cohesion: 0.21
Nodes (13): Cycle(), CyclePage(), CycleWithClient, DocRow, ExceptionRow, CycleRow, EXCEPTION_DECISIONS, ExceptionDecision (+5 more)

### Community 157 - "[key]/page.tsx"
Cohesion: 0.08
Nodes (50): addWorkforceAction(), AiState, createAiLogin(), disconnectAppAction(), fieldErrors(), grantToolsAction(), refresh(), removeToolAction() (+42 more)

### Community 158 - "books/export/route.ts"
Cohesion: 0.07
Nodes (45): dayBefore(), GET(), safe(), accountLabel(), AGING, aging(), agingBucket(), AgingRow (+37 more)

### Community 159 - "runner-drafts.tsx"
Cohesion: 0.10
Nodes (25): DraftRow, PaymentProofSuggestions(), when, AttachProofState, item, RunnerSendState, sendRunnerRequestsAction(), DraftRow (+17 more)

### Community 160 - "runs.tsx"
Cohesion: 0.17
Nodes (14): postPayrollAction(), PostState, PostPayrollButton(), AGENCIES, Db, LOANS, p(), PayrollRuns() (+6 more)

### Community 161 - "Rework: one flow from lead to year-end"
Cohesion: 0.13
Nodes (14): After the rework (Owner, 26 November 2026), Books (Manager.io style, staff only), Build plan, Collections and the portal, Decisions (Owner, 25 November 2026), Firm, leads, calendar, year-end, Intake and Inbox, Navigation (+6 more)

### Community 162 - "deadlines/actions.ts"
Cohesion: 0.43
Nodes (6): generateFilingsNow(), generatePastFilingsAction(), GenerateState, GenerateButton(), runFilingGeneration(), splitHolidays()

### Community 163 - "TeamCalendar"
Cohesion: 0.30
Nodes (13): addDays(), dayLabel(), TeamCalendar(), manilaInstant(), addDays(), Entry, isTeamEvent(), manilaTime() (+5 more)

### Community 164 - "opening-checklist.tsx"
Cohesion: 0.17
Nodes (16): ChangeBooksStartForm(), Access, OpeningChecklist(), STATUS, Asset, Cutoff, cutoffOf(), PNL_TYPES (+8 more)

### Community 165 - "protocol.ts"
Cohesion: 0.09
Nodes (29): RUNS_ON, instructionsFor(), serverFor(), toolInfo(), usableTools(), ERR, fail(), handleBody() (+21 more)

### Community 166 - "register/page.tsx"
Cohesion: 0.26
Nodes (18): amt(), CertificatesTable(), Href, LineParts(), one(), PartsLink(), PurchasesTable(), Register() (+10 more)

### Community 167 - "opengraph-image.tsx"
Cohesion: 0.40
Nodes (5): alt, contentType, Image(), montserrat(), size

### Community 168 - "Centavos"
Cohesion: 0.06
Nodes (45): AccountStatus, BatchFindings, cents(), LEGAL, money(), monthLabel(), MonthTotal, nameKey() (+37 more)

### Community 169 - "manilaToday"
Cohesion: 0.16
Nodes (21): loadSchedules(), loadTaxOnFee(), longDate(), EngagementRow, FeeGapPage(), Gap(), COMPLEXITY_LABEL, Lines() (+13 more)

### Community 170 - "gemini.ts"
Cohesion: 0.10
Nodes (17): OCR_DOC_TYPES, OCR_READ_FIELDS, BACKOFF, base64(), DEFAULT_FALLBACK_MODEL, DEFAULT_GEMINI_MODEL, GeminiError, call() (+9 more)

### Community 171 - "Building UIs with BoardUI"
Cohesion: 0.29
Nodes (7): BoardUI Pro, Building UIs with BoardUI, Choosing components, Design rules, Going deeper, Known gotchas, The workflow

### Community 172 - "workpapers/load.ts"
Cohesion: 0.17
Nodes (19): RegisterLine, Adjustment, c(), loadPeriodFile(), monthEnd(), PeriodFile, quarterStart(), MonthActivity (+11 more)

### Community 173 - "documents/[id]/page.tsx"
Cohesion: 0.05
Nodes (90): Doc, ApprovedReview(), ApprovedRow, AddBundleInvoice(), BOOKED_TYPES, BundleChild, BundleDocument(), DocumentReviewPage() (+82 more)

### Community 174 - "memo.ts"
Cohesion: 0.17
Nodes (14): ReviewNote, approvalMemo(), Memo, MemoInput, MemoMonth, ALWAYS, REFS_FOR_FORM, refsToSign() (+6 more)

### Community 175 - "acting-approver.test.ts"
Cohesion: 0.29
Nodes (3): as(), root, signIn()

### Community 176 - "parts.ts"
Cohesion: 0.15
Nodes (17): ACCOUNTS, birLabel(), bookkeepingPart(), c(), cr(), dr(), EntryLine, KIND_LABELS (+9 more)

### Community 177 - "pending-review.tsx"
Cohesion: 0.18
Nodes (15): BulkState, Codes, initialCodes(), ocrKeys(), PendingReview(), PendingRow, PendingTaxCodes, ACCOUNT_SOURCES (+7 more)

### Community 178 - "mailboxes/page.tsx"
Cohesion: 0.21
Nodes (15): checkMailboxesNowAction(), MailboxState, setMailboxPurposesAction(), CheckMailboxesButton(), DisconnectMailboxButton(), MailboxPurposesForm(), Result(), ERRORS (+7 more)

### Community 179 - "Payment Proof Clerk's desk"
Cohesion: 0.13
Nodes (12): Payment proofs, Rules, Steps, How you work, Your job, 1. The payment mailbox (once; docs/SETUP.md → *Payment confirmations mailbox*), 2. TalloCPA OS: Settings → AI employees → **Payment Proof Clerk**, Before you start (+4 more)

### Community 180 - "filings/actions.ts"
Cohesion: 0.27
Nodes (14): advanceFilingAction(), amendFilingAction(), amount, reviewHolding(), stepData(), text(), tieOutsBlocking(), workpapersFrom() (+6 more)

### Community 181 - "leads/actions.ts"
Cohesion: 0.09
Nodes (49): PLACES, assignReviewerAction(), bookingLinkAction(), cancelCallAction(), convertLeadAction(), emailProposalAction(), LeadState, markLostAction() (+41 more)

### Community 182 - "bir-filing-calendar/page.tsx"
Cohesion: 0.29
Nodes (10): BirCalendarPage(), metadata, FilingCalendar(), BIR_FORMS, BirForm, deadlinesIn(), FormGroup, formsIn() (+2 more)

### Community 183 - "deadlines/dates.ts"
Cohesion: 0.51
Nodes (7): shift(), addMonths(), toIso(), ymd(), monthChoices(), nextCutoff(), openMonth()

### Community 184 - "firm/parallel-run/page.tsx"
Cohesion: 0.60
Nodes (4): CELL, FirmParallelRunPage(), monthShort(), Summary()

### Community 185 - "social-button.tsx"
Cohesion: 0.20
Nodes (12): DARK_INVERTED_BRANDS, SocialBrand, SocialBrandConfig, SocialButtonAppearance, SocialButtonBaseProps, SocialButtonLinkProps, SocialButtonProps, SocialButtonSize (+4 more)

### Community 186 - "cancel.ts"
Cohesion: 0.26
Nodes (11): cancelMeetingAction(), cancelMyMeetingAction(), calendarNote(), CalendarOutcome, cancelledMessage(), cancelReason(), leadCancellationEmail(), manilaWhen() (+3 more)

### Community 187 - "fixed-assets/forms.tsx"
Cohesion: 0.31
Nodes (10): addOpeningAssetAction(), AssetState, refresh(), runDepreciationAction(), setupAssetAction(), Message(), OpeningAssetForm(), RunDepreciationButton() (+2 more)

### Community 188 - "social-button.tsx"
Cohesion: 0.09
Nodes (32): acceptBirMailMatchAction(), attachBirConfirmationAction(), BirMailState, checkBirMailboxAction(), dismissBirMailAction(), linkBirMailAction(), uuid, GET() (+24 more)

### Community 189 - "calendar/ai-tools.ts"
Cohesion: 0.21
Nodes (10): asDate(), isoDay(), KIND_ORDER, manilaDay, manilaTime, SCHEDULE_MAX_DAYS, ScheduleItem, scheduleItems() (+2 more)

### Community 190 - "[id]/review-form.tsx"
Cohesion: 0.17
Nodes (12): Booking, DirectoryParty, ENTRY_STATUS, fmtDay(), fmtMonthOf(), ONLY_FOR, typeLabel, TaxCode (+4 more)

### Community 191 - "returns-sign-off.test.ts"
Cohesion: 0.40
Nodes (3): as(), attach(), root

### Community 192 - "profile.ts"
Cohesion: 0.06
Nodes (43): BrandSettingsState, refresh(), saveBrandSectionAction(), SAVED, BRAND_FILES, BrandFileKind, birSchema, blank() (+35 more)

### Community 193 - "step-files.tsx"
Cohesion: 0.39
Nodes (8): addStepFile(), removeStepFile(), startStepFileUpload(), FileChip(), StepFile, StepFileList(), StepFileUpload(), send()

### Community 194 - "bir-mail-clerk/README.md"
Cohesion: 0.17
Nodes (9): BIR mail, Rules, Steps, How you work, Your job, Before you start (TalloCPA OS), BIR Mail Clerk's desk, Check it (+1 more)

### Community 195 - "registration-runner/README.md"
Cohesion: 0.17
Nodes (9): How you work, Your job, Before you start (TalloCPA OS), Check it, Registration Runner's desk, Set up the desk (Cowork, once), Registration check, Rules (+1 more)

### Community 196 - "params.ts"
Cohesion: 0.22
Nodes (13): complexity(), count(), EWT_CHOICES, first(), MAX_MONTHS_BEHIND, pick(), profileFromQuery(), profileFromStored() (+5 more)

### Community 197 - "onboarding-officer/project-instructions.md"
Cohesion: 0.15
Nodes (10): Onboard a client, Rules, Steps, How you work, Never, Your job, Before you start (TalloCPA OS), Check it (+2 more)

### Community 198 - "site-document.tsx"
Cohesion: 0.18
Nodes (7): inter, metadata, montserrat, geist, geistMono, montserrat, themeScript

### Community 199 - "ticked-allocation.test.ts"
Cohesion: 0.32
Nodes (4): root, signIn(), submit(), verify()

### Community 200 - "generate-qap-fixture.mjs"
Cohesion: 0.29
Nodes (5): api, ctx, fn, rows, src

### Community 201 - "ui.tsx"
Cohesion: 0.04
Nodes (103): TeamCalendarPage(), BatchReviewPage(), monthLabel(), Review(), Batch(), BatchPage(), one(), toCentavos() (+95 more)

### Community 202 - "batch-reviewer/README.md"
Cohesion: 0.17
Nodes (9): Batch review, Rules, Steps, How you work, Your job, Batch Reviewer's desk, Before you start (TalloCPA OS), Check it (+1 more)

### Community 203 - "month.ts"
Cohesion: 0.26
Nodes (10): invoiceLabel(), MissingNumber, MissingRange, missingRanges(), monthTimeline(), PLAIN, plainForm(), none (+2 more)

### Community 206 - "package.json"
Cohesion: 0.18
Nodes (10): motion@^12.43.0, @techstark/opencv-js@4.12.0-release.1, tailwindcss@4.3.3, name, packageManager, private, version, motion (+2 more)

### Community 207 - "ledger.test.ts"
Cohesion: 0.33
Nodes (3): asCommit(), failsAtCommit(), root

### Community 208 - "public.ts"
Cohesion: 0.11
Nodes (27): acceptProposalAction(), AcceptState, metadata, Proposal(), ProposalPage(), jobName(), lineName(), longDate() (+19 more)

### Community 209 - "portal-nav.tsx"
Cohesion: 0.35
Nodes (8): PortalNav(), activeTab(), GRID_COLS, mainTabs, registrationTab, requestsTab, Tab, under()

### Community 210 - "cycle/actions.ts"
Cohesion: 0.40
Nodes (9): CloseCycleButton(), Message(), NothingToSubmitButton(), closeCycleAction(), CycleState, decideExceptionAction(), nothingToSubmitAction(), refresh() (+1 more)

### Community 211 - "binder/page.tsx"
Cohesion: 0.38
Nodes (8): amt(), Binder(), BinderPage(), MonthSection(), one(), RegisterTable(), TIE_STATUS, PrintButton()

### Community 212 - "copy-opencv.mjs"
Cohesion: 0.33
Nodes (4): outDir, pkgDir, require, { version }

### Community 213 - "site/brand.ts"
Cohesion: 0.33
Nodes (8): metadata, QuotesClosed(), Start(), StartPage(), funnelLive(), clean(), FALLBACK_BRAND, phoneLinks()

### Community 214 - "filters.tsx"
Cohesion: 0.39
Nodes (5): ClientSelect(), PeriodKey, periodRange(), PERIODS, ym()

### Community 216 - "catch-up-actions.ts"
Cohesion: 0.48
Nodes (6): amount, CatchUpState, confirmCatchUpAction(), recordCatchUpAction(), refresh(), text()

### Community 217 - "names.ts"
Cohesion: 0.38
Nodes (5): PARTICLES, PersonName, splitPersonName(), SUFFIXES, tidy()

### Community 218 - "tieouts.test.ts"
Cohesion: 0.29
Nodes (4): base, books, buy, sale

### Community 219 - "eslint.config.mjs"
Cohesion: 0.33
Nodes (5): eslintConfig, eslint@^9, eslint-config-next@16.4.6, eslint, eslint-config-next

### Community 223 - "review-forms.tsx"
Cohesion: 0.23
Nodes (13): ExplainState, explainTieAction(), noteAction(), raiseNoteAction(), SIGNED, signWorkpaperAction(), tickAdjustmentAction(), Msg() (+5 more)

## Knowledge Gaps
- **32 isolated node(s):** `RFC-822`, `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY`, `npx`, `RFC-4180` (+27 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2020 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `form-2307.ts`, `index.ts`, `ui.ts`, `quote.ts`, `peso`, `react`, `statements.ts`, `income.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `template.ts`, `form-1604e.ts`, `ocr/run.ts`, `payroll/payroll.test.ts`, `credentials.ts`, `acting-approver/page.tsx`, `Badge`, `webhook.ts`, `leads/[id]/page.tsx`, `Centavos`, `fees/[id]/page.tsx`, `tax-codes.ts`, `returns/load.ts`, `fields.ts`, `ledger/data.ts`, `people/schema.ts`, `app/layout.tsx`, `returns/books.test.ts`, `registrations/forms.tsx`, `assets/schedule.ts`, `authorize/page.tsx`, `form.tsx`, `parties/[id]/page.tsx`, `runner.ts`, `portal/reports/page.tsx`, `settings/actions.ts`, `document-scanner.tsx`, `intake-picker.tsx`, `payment-proof/poll.ts`, `Centavos`, `addDays`, `calendar/staff.ts`, `addDays`, `invoice-pages.tsx`, `year-end/page.tsx`, `parse.ts`, `portal/page.tsx`, `fees/schedule.ts`, `structured-data.ts`, `bulk-actions.ts`, `package.json`, `notification-bell.tsx`, `clients/[id]/page.tsx`, `onboarding/page.tsx`, `batch/register.ts`, `@remixicon/react`, `[clientId]/page.tsx`, `read.test.ts`, `return-file-actions.ts`, `deadlines/page.tsx`, `portal/reports/page.tsx`, `collections/summary.ts`, `supabaseServer`, `supabaseAdmin`, `server-only`, `rates.ts`, `registration/ai-tools.ts`, `addDays`, `registration/ai-tools.ts`, `sign-off.ts`, `move-bar.tsx`, `cycle/page.tsx`, `books/export/route.ts`, `runs.tsx`, `TeamCalendar`, `opening-checklist.tsx`, `protocol.ts`, `Centavos`, `gemini.ts`, `documents/[id]/page.tsx`, `memo.ts`, `acting-approver.test.ts`, `parts.ts`, `pending-review.tsx`, `bir-filing-calendar/page.tsx`, `deadlines/dates.ts`, `cancel.ts`, `social-button.tsx`, `calendar/ai-tools.ts`, `returns-sign-off.test.ts`, `profile.ts`, `params.ts`, `ticked-allocation.test.ts`, `month.ts`, `package.json`, `ledger.test.ts`, `public.ts`, `portal-nav.tsx`, `filters.tsx`, `names.ts`, `tieouts.test.ts`?**
  _High betweenness centrality (0.175) - this node is a cross-community bridge._
- **What connects `RFC-822`, `DO_NOT_TRACK`, `NODE_USE_ENV_PROXY` to the rest of the system?**
  _32 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `form-2307.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.08173076923076923 - nodes in this community are weakly interconnected._
- **Why does `next` connect `react` to `form-2307.ts`, `ui.ts`, `dependencies`, `peso`, `app/settings/notifications/page.tsx`, `books/forms.tsx`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `credentials.ts`, `registrations/actions.ts`, `acting-approver/page.tsx`, `cx`, `Badge`, `webhook.ts`, `leads/[id]/page.tsx`, `registrations/[id]/page.tsx`, `Centavos`, `fees/[id]/page.tsx`, `returns/load.ts`, `ledger/data.ts`, `people/schema.ts`, `app/layout.tsx`, `books/forms.tsx`, `lib/books/actions.ts`, `formatAmount`, `next`, `authorize/page.tsx`, `form.tsx`, `settlement-pages.tsx`, `parties/[id]/page.tsx`, `portal/reports/page.tsx`, `register-xlsx.ts`, `intake-picker.tsx`, `form-2316.tsx`, `payment-proof/poll.ts`, `notification-actions.tsx`, `documents/[id]/page.tsx`, `Centavos`, `calendar/staff.ts`, `remittances/forms.tsx`, `invoice-pages.tsx`, `Notice`, `year-end/page.tsx`, `portal/page.tsx`, `structured-data.ts`, `bulk-actions.ts`, `marketing/page.tsx`, `notification-bell.tsx`, `clients/[id]/page.tsx`, `onboarding/page.tsx`, `batch/register.ts`, `@remixicon/react`, `[clientId]/page.tsx`, `bundle-tools.tsx`, `return-file-actions.ts`, `deadlines/page.tsx`, `chrome.tsx`, `[slug]/page.tsx`, `supabaseServer`, `task-form.tsx`, `sign-off-actions.tsx`, `payroll/forms.tsx`, `blocks.tsx`, `command-search.tsx`, `supabaseAdmin`, `server-only`, `proof-upload.tsx`, `move-bar.tsx`, `cycle/page.tsx`, `[key]/page.tsx`, `books/export/route.ts`, `runner-drafts.tsx`, `runs.tsx`, `deadlines/actions.ts`, `opening-checklist.tsx`, `register/page.tsx`, `opengraph-image.tsx`, `manilaToday`, `documents/[id]/page.tsx`, `pending-review.tsx`, `filings/actions.ts`, `leads/actions.ts`, `firm/parallel-run/page.tsx`, `fixed-assets/forms.tsx`, `social-button.tsx`, `[id]/review-form.tsx`, `profile.ts`, `step-files.tsx`, `site-document.tsx`, `ui.tsx`, `package.json`, `public.ts`, `portal-nav.tsx`, `cycle/actions.ts`, `binder/page.tsx`, `site/brand.ts`, `catch-up-actions.ts`, `review-forms.tsx`?**
  _High betweenness centrality (0.127) - this node is a cross-community bridge._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.018199233716475097 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `form-2307.ts`, `ui.ts`, `dependencies`, `peso`, `app/settings/notifications/page.tsx`, `books/forms.tsx`, `statements.ts`, `cwt-tracker.ts`, `scores/page.tsx`, `compare.ts`, `template.ts`, `acting-approver/page.tsx`, `cx`, `Badge`, `leads/[id]/page.tsx`, `registrations/[id]/page.tsx`, `Centavos`, `fees/[id]/page.tsx`, `ledger/data.ts`, `people/schema.ts`, `app/layout.tsx`, `theme-toggle.tsx`, `books/forms.tsx`, `lib/books/actions.ts`, `registrations/forms.tsx`, `formatAmount`, `next`, `authorize/page.tsx`, `@remixicon/react`, `settlement-pages.tsx`, `parties/[id]/page.tsx`, `how-we-work/page.tsx`, `cx.ts`, `modal.tsx`, `button.tsx`, `portal/reports/page.tsx`, `document-scanner.tsx`, `intake-picker.tsx`, `notification-actions.tsx`, `documents/[id]/page.tsx`, `Centavos`, `cx`, `calendar/staff.ts`, `remittances/forms.tsx`, `invoice-pages.tsx`, `Notice`, `year-end/page.tsx`, `portal/page.tsx`, `structured-data.ts`, `marketing/page.tsx`, `notification-bell.tsx`, `clients/[id]/page.tsx`, `onboarding/page.tsx`, `batch/register.ts`, `@remixicon/react`, `[clientId]/page.tsx`, `bundle-tools.tsx`, `return-file-actions.ts`, `deadlines/page.tsx`, `chrome.tsx`, `[slug]/page.tsx`, `supabaseServer`, `task-form.tsx`, `sign-off-actions.tsx`, `payroll/forms.tsx`, `blocks.tsx`, `command-search.tsx`, `supabaseAdmin`, `proof-upload.tsx`, `move-bar.tsx`, `cycle/page.tsx`, `[key]/page.tsx`, `runner-drafts.tsx`, `runs.tsx`, `deadlines/actions.ts`, `register/page.tsx`, `manilaToday`, `documents/[id]/page.tsx`, `pending-review.tsx`, `mailboxes/page.tsx`, `leads/actions.ts`, `firm/parallel-run/page.tsx`, `social-button.tsx`, `fixed-assets/forms.tsx`, `social-button.tsx`, `[id]/review-form.tsx`, `step-files.tsx`, `site-document.tsx`, `ui.tsx`, `package.json`, `public.ts`, `cycle/actions.ts`, `binder/page.tsx`, `site/brand.ts`, `filters.tsx`, `review-forms.tsx`?**
  _High betweenness centrality (0.089) - this node is a cross-community bridge._
- **Should `migrate.yml` be split into smaller, more focused modules?**
  _Cohesion score 0.07407407407407407 - nodes in this community are weakly interconnected._