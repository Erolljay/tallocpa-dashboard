import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { Badge, Card, LinkButton, Notice, PageHeader, peso, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { bundleLabel, bundleSummary, DOC_TYPES, docStatusLabel, docStatusTone, showMonth, SOURCE_LABELS, SPREADSHEET_TYPES, type DocType } from "@/lib/documents/labels";
import { isSplittable, MAX_BUNDLE_PAGES } from "@/lib/ocr/bundle";
import { ITEM_LOCK_STATUSES, lockKind, lockingFiling, type LockFiling } from "@/lib/documents/lock";
import { checkFields } from "@/lib/ocr/checks";
import type { OcrConfidence, OcrFields } from "@/lib/ocr/fields";
import { manilaToday } from "@/lib/filings/run";
import { lookupParties } from "@/lib/parties/lookup";
import { resolveParty } from "@/lib/parties/resolve";
import { partyKey } from "@/lib/parties/tin";
import { supabaseServer } from "@/lib/supabase/server";
import { BOOKS_STATUS, figurePairs, type BooksStatusRow } from "@/lib/documents/books-status";
import { formatAmount } from "@/lib/returns/money";
import { cx } from "@/utils/cx";
import { ACCOUNT_TYPES } from "@/lib/ledger/types";
import { attachAccounts, COA_RULE_COLUMNS, matchRule, ruleFromRow } from "@/lib/ledger/coa-rules";
import { pendingDocumentTaxCodes, type AllocationPortion } from "@/lib/books/actions";
import { portionOfCode } from "@/lib/documents/invoice-figures";
import { vatWindowsFor } from "@/lib/documents/vat-registered";
import { dayOf, vatRegisteredIn } from "@/lib/documents/vat-windows";
import { loadTaxCodes } from "@/lib/books/data";
import { loadEmployees, loadItems } from "@/lib/payroll/data";
import { sortItems } from "@/lib/payroll/items";
import { targetOptions } from "@/lib/payroll/read/columns";
import { initialDraft, matchesOf } from "@/lib/payroll/read/draft";
import type { PayrollDraft, PayrollRead } from "@/lib/payroll/read/types";
import { byName, displayName } from "@/lib/payroll/year";
import { PayrollIntake } from "./payroll-intake";
import { ColumnMapping, PayrollReadReview, ReadPayrollButton, SheetPreview } from "./payroll-read";
import { ReviewForm, type Booking } from "./review-form";
import { CwtMatch } from "./cwt-match";
import { ForeignServicePanel } from "./foreign-service";
import { foreignInput, loadForeignService } from "@/lib/foreign-services/load";
import { isForeignSupplier } from "@/lib/foreign-services/suppliers";
import { ZoomPreview } from "./zoom-preview";
import { ZReadingDocument } from "./z-reading";
import { AttachBatchImage } from "@/components/attach-batch-image";
import { clerkLines, withClerkCategories, type ClerkLine } from "@/lib/documents/clerk-prefill";
import { AiDraftsPanel } from "@/components/ai/ai-drafts-panel";
import { ClerkCorrection } from "@/components/auto-approval/clerk-correction";
import { AutoApprovalNotice } from "@/components/auto-approval/document-notice";
import { AddBundleInvoice, BundlePage, ReadBundleAgain, RemoveBundleInvoice } from "./bundle-tools";
import { DocumentTypeChanger } from "@/components/upload-link/document-type-changer";
import { LINK_DOC_TYPES, type LinkDocType } from "@/lib/upload-links/shared";

export default function DocumentReviewPage(props: PageProps<"/app/documents/[id]">) {
  return (
    <Suspense fallback={<Skeleton rows={10} />}>
      <Review params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Review({ params, searchParams }: Pick<PageProps<"/app/documents/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  const me = await requireStaff();
  const supabase = await supabaseServer();
  const { data: doc } = await supabase
    .from("documents")
    .select("id, client_id, doc_type, period, document_month, late, prior_year, file_name, mime_type, status, source, uploaded_by, sender_name, return_reason, client_reply, created_at, ledger_account_id, bundle_id, bundle_page, bundle_index, bundle_count, bundle_pages, storage_path, image_attached_at, image_attached_by, replaces_document_id, withdrawn_at, withdrawn_by, withdrawn_reason, clients(name)")
    .eq("id", id)
    .maybeSingle();
  if (!doc) notFound();
  const posted = doc.status === "posted";
  const [{ data: ext }, { data: team }, { data: filed }, { data: queued }] = await Promise.all([
    supabase.from("extractions").select("status, model, fields, confidence, error, approved_fields, approved_at").eq("document_id", id).maybeSingle(),
    supabase.from("staff_assignments").select("user_id").eq("client_id", doc.client_id).eq("user_id", me.userId),
    posted
      ? supabase.from("filing_instances").select("id, client_id, form, period_label, period_start, period_end, status").eq("client_id", doc.client_id).in("status", ITEM_LOCK_STATUSES)
      : Promise.resolve({ data: [] as LockFiling[] }),
    // Waiting for the night's OCR batch (migration 20270112000002).
    supabase.from("ocr_queue").select("submitted_at").eq("document_id", id).maybeSingle(),
  ]);
  const canAct = me.staff.role === "owner" || (team ?? []).length > 0;
  // How it came in and who sent it, e.g. "via Telegram · Maria Molo".
  const [{ data: staffName }, { data: clientName }] = await Promise.all([
    supabase.from("staff_profiles").select("full_name").eq("user_id", doc.uploaded_by).maybeSingle(),
    supabase.from("client_users").select("full_name").eq("user_id", doc.uploaded_by).eq("client_id", doc.client_id).maybeSingle(),
  ]);
  // An upload link's files are sent by whoever has the link: show the name they typed, not the link's maker.
  const sender = doc.source === "link" ? (doc.sender_name ?? "sender not named") : (staffName?.full_name ?? clientName?.full_name);
  const via = `via ${[SOURCE_LABELS[doc.source] ?? doc.source, sender].filter(Boolean).join(" · ")}`;
  // Replaced a returned file, or withdrawn by the client (migration 20270124000002).
  const history = await historyNotes(supabase, doc);
  if (doc.doc_type === "payroll") return <>{history}<PayrollDocument doc={doc} canAct={canAct} via={via} /></>;
  if (doc.doc_type === "z_reading") return <>{history}<ZReadingDocument doc={doc} canAct={canAct} via={via} /></>;
  if (doc.status === "split") return <>{history}<BundleDocument doc={doc} canAct={canAct} via={via} /></>;
  // An invoice of a bundled PDF: its place in the bundle, and the bundle's file at its page.
  const bundle = doc.bundle_id ? await loadBundle(supabase, doc.bundle_id) : null;
  const at = bundle ? bundle.children.findIndex((c) => c.id === doc.id) : -1;
  const prev = bundle && at > 0 ? bundle.children[at - 1] : null;
  const next = bundle && at >= 0 && at < bundle.children.length - 1 ? bundle.children[at + 1] : null;
  const fileHref = doc.bundle_page ? `/files/${doc.id}#page=${doc.bundle_page}` : `/files/${doc.id}`;
  // An approved document stays editable until a return prepared from its kind of document is filed for its month.
  const lock = posted ? lockingFiling(doc.client_id, doc.document_month, (filed ?? []) as LockFiling[], lockKind(doc.doc_type, ext?.approved_fields ?? ext?.fields)) : null;
  const read = (ext?.approved_fields ?? ext?.fields ?? {}) as OcrFields;
  // Until a person approves it, the Document Clerk's own lines fill in the VAT categories (parts and service apart); staff check them.
  const clerk = !ext?.approved_at && ["received", "under_review"].includes(doc.status) ? await clerkLines(supabase, doc.id) : null;
  const fields = clerk ? withClerkCategories(read, clerk, doc.doc_type) : read;
  const confidence = (ext?.approved_fields ? {} : ext?.confidence ?? {}) as OcrConfidence;

  // Billed in a foreign currency: the invoice's own amounts, kept behind its peso figures (migration 20270213000002).
  const purchase = doc.doc_type === "purchase_receipt";
  const foreign = purchase ? await loadForeignService(supabase, id) : null;

  // Duplicate: another approved document of this client with the same supplier TIN and number.
  let duplicateOf: string | null = null;
  if (fields.party_tin && fields.number) {
    const { data: dup } = await supabase
      .from("extractions")
      .select("document_id, documents!inner(client_id, status)")
      .eq("documents.client_id", doc.client_id)
      // A file the client withdrew is not a duplicate of its replacement.
      .neq("documents.status", "withdrawn")
      .eq("approved_fields->>party_tin", fields.party_tin)
      .eq("approved_fields->>number", fields.number)
      .neq("document_id", id)
      .limit(1);
    duplicateOf = dup?.[0]?.document_id ?? null;
  }
  // The parties directory: registered name and address for this TIN, and whether OCR disagrees.
  const key = partyKey(fields.party_tin);
  // A directory that cannot be read never blocks the review.
  const entry = key ? (await lookupParties(supabase, [fields.party_tin]).catch(() => null))?.get(key) : undefined;
  const resolved = entry ? resolveParty(fields.party_name, fields.party_tin, fields.party_address, entry) : null;
  const issues = checkFields(fields, { today: manilaToday(), duplicateOf, priorYear: doc.prior_year, documentMonth: doc.document_month, foreignEntered: Boolean(foreign?.peso_paid) || !purchase });
  const client = doc.clients as unknown as { name: string } | null;
  const invoiceDoc = doc.doc_type === "sales_invoice" || doc.doc_type === "purchase_receipt";
  const [booking, inBooks, vatWindows] = await Promise.all([
    loadBooking(supabase, doc, entry?.id ?? null, fields, clerk),
    posted && BOOKED_TYPES.includes(doc.doc_type)
      ? supabase.rpc("document_books_status", { p_documents: [doc.id] }).then(({ data }) => ((data ?? []) as BooksStatusRow[])[0] ?? null)
      : Promise.resolve(null),
    // Sales and purchases show the VAT lines only for a VAT-registered client (a 2550Q obligation on the date).
    // The form gets the obligations' dates so it can switch as the date is corrected.
    invoiceDoc ? vatWindowsFor(supabase, doc.client_id) : Promise.resolve(null),
  ]);
  // A read that fails counts as VAT-registered (the fuller form).
  const vatDay = dayOf(fields.date) ?? dayOf(doc.document_month) ?? new Date().toISOString().slice(0, 10);
  const vatRegistered = vatWindows ? vatRegisteredIn(vatWindows, vatDay) : true;
  const isPdf = doc.mime_type === "application/pdf";
  const maxPage = bundle?.pages ?? MAX_BUNDLE_PAGES;
  // A batch row (B1) has no file until staff attach its image.
  const noImage = doc.source === "batch" && !doc.storage_path;
  const attachedBy = doc.image_attached_by
    ? (await supabase.from("staff_profiles").select("full_name").eq("user_id", doc.image_attached_by).maybeSingle()).data?.full_name ?? null
    : null;
  const place = bundle && doc.bundle_index && doc.bundle_page ? bundleLabel(doc.doc_type, doc.bundle_index, bundle.count, doc.bundle_page) : null;
  // A PDF read as one invoice that holds more: staff can add the others by hand.
  const canSplit = canAct && !bundle && isSplittable(doc.doc_type, doc.mime_type) && ["received", "under_review"].includes(doc.status);
  // The kind can be corrected until the reading is approved (set_document_type, migration 20270112000001).
  const canChangeType = canAct && !bundle && !ext?.approved_at && ["received", "under_review"].includes(doc.status) && (LINK_DOC_TYPES as readonly string[]).includes(doc.doc_type);

  return (
    <>
      <PageHeader
        title={place ? `${DOC_TYPES[doc.doc_type as DocType]} · ${place}` : DOC_TYPES[doc.doc_type as DocType]}
        description={
          <span>
            <Link href={`/app/clients/${doc.client_id}`} className="text-button-ghost-foreground hover:underline">{client?.name}</Link> · {showMonth(doc.period)}
            {doc.late ? " · late" : ""}{doc.prior_year ? " · prior taxable year" : ""} · {via}
          </span>
        }
        actions={<Badge tone={docStatusTone[doc.status as keyof typeof docStatusTone]}>{docStatusLabel[doc.status]}</Badge>}
      />
      {history}
      {canChangeType && <div className="mb-4"><DocumentTypeChanger documentId={doc.id} current={doc.doc_type as LinkDocType} /></div>}
      {purchase && canAct && !ext?.approved_at && ["received", "under_review"].includes(doc.status) && (
        <ForeignServicePanel
          key={`foreign-${foreign?.updated_at ?? "new"}`}
          documentId={doc.id}
          initial={foreignInput(foreign, fields, await searchParams)}
          saved={Boolean(foreign)}
          vatRegistered={vatRegistered}
          hasTin={Boolean(fields.party_tin)}
          asked={isForeignSupplier(fields.party_name)}
        />
      )}
      <ReviewForm
            // New peso figures start the form again with them.
            key={`figures-${foreign?.updated_at ?? "own"}`}
            documentId={doc.id}
            docType={doc.doc_type}
            fields={fields}
            confidence={confidence}
            issues={issues}
            canAct={canAct && (["received", "under_review"].includes(doc.status) || (posted && !lock))}
            mode={posted ? "edit" : "approve"}
            canRead={canAct && !ext?.approved_at && !bundle}
            model={ext?.model ?? null}
            directory={resolved && { partyId: resolved.party!.id, name: resolved.name, tin: resolved.tin, address: resolved.address, verified: Boolean(resolved.party!.verified_at), warning: resolved.warning }}
            booking={booking}
            vatRegistered={vatRegistered}
            vatWindows={vatWindows}
            documentMonth={doc.document_month}
        image={
        <Card title={doc.file_name}>
          {noImage ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl bg-background-secondary-default p-4">
              <Badge tone="waiting">Batch · no image</Badge>
              <p className="text-body-regular text-text-secondary">
                This row came from a batch upload, so there is no image behind it yet. Attach the invoice&rsquo;s photo or PDF as evidence. Its approved figures and entries stay as they are, even in a locked month.
              </p>
              {canAct ? <AttachBatchImage documentId={doc.id} size="md" /> : <p className="text-caption-1-regular text-text-tertiary">Staff assigned to the client can attach it.</p>}
            </div>
          ) : isPdf ? (
            // Keyed by its address so moving to an invoice on another page reloads the viewer there.
            <iframe key={fileHref} src={fileHref} title={doc.file_name} className="h-[70vh] w-full rounded-lg border border-separator-border" />
          ) : (
            <ZoomPreview src={`/files/${doc.id}`} alt={`${DOC_TYPES[doc.doc_type as DocType]} uploaded by the client`} />
          )}
          {!noImage && <a href={fileHref} target="_blank" rel="noopener" className="mt-2 inline-block text-body-regular text-button-ghost-foreground hover:underline">Open full size</a>}
          {doc.image_attached_at && (
            <p className="mt-1 text-caption-1-regular text-text-tertiary">
              Image attached to the batch row{attachedBy ? ` by ${attachedBy}` : ""} on {String(doc.image_attached_at).slice(0, 10)}.
            </p>
          )}
        </Card>
        }
        asideTop={
          <>
          {bundle && place && doc.bundle_page && (
            <div className="space-y-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body-medium text-text-primary">
                  {place}
                  <span className="text-body-regular text-text-secondary">
                    {" · from "}
                    <Link href={`/app/documents/${bundle.id}`} className="text-button-ghost-foreground hover:underline">{bundleSummary(doc.doc_type, bundle.count, bundle.pages)}</Link>
                  </span>
                </p>
                <nav aria-label="Invoices in this PDF" className="flex items-center gap-1">
                  {prev && (
                    <LinkButton href={`/app/documents/${prev.id}`} size="sm" variant="ghost" aria-label={`Previous: ${prev.bundle_index}`}>
                      <RiArrowLeftSLine aria-hidden className="size-4 rtl:rotate-180" />
                      {prev.bundle_index}
                    </LinkButton>
                  )}
                  {next && (
                    <LinkButton href={`/app/documents/${next.id}`} size="sm" variant="ghost" aria-label={`Next: ${next.bundle_index}`}>
                      {next.bundle_index}
                      <RiArrowRightSLine aria-hidden className="size-4 rtl:rotate-180" />
                    </LinkButton>
                  )}
                </nav>
              </div>
              {canAct && (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <BundlePage documentId={doc.id} page={doc.bundle_page} maxPage={maxPage} />
                  {!posted && <RemoveBundleInvoice documentId={doc.id} label={place} />}
                </div>
              )}
              {canAct && <AddBundleInvoice documentId={doc.id} maxPage={maxPage} defaultPage={doc.bundle_page} />}
            </div>
          )}
          <AutoApprovalNotice supabase={supabase} documentId={doc.id} status={doc.status} canAct={canAct} locked={Boolean(lock)} />
          {posted && <ClerkCorrection supabase={supabase} documentId={doc.id} canAct={canAct} />}
          {doc.client_reply && <Notice tone="waiting">Client replied: “{doc.client_reply}”</Notice>}
          {!ext && <Notice>OCR has not read this document yet{process.env.GEMINI_API_KEY ? "." : " (no GEMINI_API_KEY is set). You can type the figures yourself."}</Notice>}
          {queued && !ext && (
            <Notice>
              {queued.submitted_at ? "Sent to tonight's OCR batch: the reading arrives by morning." : "Waiting for tonight's OCR batch (about half the cost)."} Use “Read again with OCR” if you need it now.
            </Notice>
          )}
          {ext?.status === "pending" && <Notice>OCR is reading this document. Refresh in a moment.</Notice>}
          {ext?.status === "failed" && <Notice tone="blocked">OCR could not read it: {ext.error}. Read it again, or type the figures.</Notice>}
          {ext?.approved_at && lock && (
            <Notice tone="done">Approved and locked: the {lock.form} return for {lock.period_label} has been filed, so these figures can no longer change.</Notice>
          )}
          {ext?.approved_at && !lock && (
            <Notice tone="done">Approved. {posted && canAct ? "You can still correct these figures until the return for this month is filed." : "These are the approved figures."}</Notice>
          )}
          </>
        }
        asideBottom={
          <>
          {inBooks && <DocumentVsBooks status={inBooks} clientId={doc.client_id} received={doc.created_at} approved={ext?.approved_at ?? null} via={via} />}
          {canAct && ["received", "under_review"].includes(doc.status) && (
            <AiDraftsPanel subject={{ table: "documents", id: doc.id }} path={`/app/documents/${doc.id}`} title="Suggested by the Document Clerk" />
          )}
          </>
        }
      />
      <div className="mt-6 space-y-4">
          {canSplit && (
            <details className="rounded-3xl border border-border-button-default bg-background-primary-default p-4">
              <summary className="cursor-pointer text-body-medium text-button-ghost-foreground">This PDF holds more than one invoice?</summary>
              <div className="mt-3 space-y-2">
                <p className="text-caption-1-regular text-text-tertiary">Adding one splits the PDF into one line per invoice: what was read above becomes invoice 1, on page 1. Or read it again with OCR.</p>
                <AddBundleInvoice documentId={doc.id} maxPage={maxPage} defaultPage={2} />
              </div>
            </details>
          )}
          {doc.doc_type === "bir_2307_received" && doc.status !== "returned" && (
            <CwtMatch supabase={supabase} doc={doc} fields={fields} partyId={entry?.id ?? null} canAct={canAct} />
          )}
      </div>
    </>
  );
}

const BOOKED_TYPES = ["sales_invoice", "purchase_receipt", "bir_2307_received", "bir_2307_issued"];

type Supabase = Awaited<ReturnType<typeof supabaseServer>>;

const onDay = (iso: string) => new Intl.DateTimeFormat("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(iso));

/**
 * The client's Replace file and Delete in the portal (migration 20270124000002): a
 * replacement links to the returned file it replaced; a withdrawn file says when and how,
 * and links to its replacement. Withdrawn files are kept on record, out of the Inbox.
 */
async function historyNotes(
  supabase: Supabase,
  doc: { id: string; client_id: string; status: string; replaces_document_id: string | null; withdrawn_at: string | null; withdrawn_by: string | null; withdrawn_reason: string | null },
): Promise<ReactNode> {
  if (!doc.replaces_document_id && doc.status !== "withdrawn") return null;
  const [{ data: old }, { data: replacement }, { data: who }] = await Promise.all([
    doc.replaces_document_id
      ? supabase.from("documents").select("id, file_name").eq("id", doc.replaces_document_id).maybeSingle()
      : Promise.resolve({ data: null }),
    doc.withdrawn_reason === "replaced"
      ? supabase.from("documents").select("id, file_name").eq("replaces_document_id", doc.id).neq("status", "uploading").order("created_at", { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
    doc.withdrawn_by
      ? supabase.from("client_users").select("full_name").eq("user_id", doc.withdrawn_by).eq("client_id", doc.client_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  return (
    <div className="mb-4 space-y-2">
      {doc.replaces_document_id && (
        <Notice tone="waiting">
          Replaced a returned file
          {old ? <>: <Link href={`/app/documents/${old.id}`} className="text-button-ghost-foreground hover:underline">{old.file_name}</Link></> : "."}
        </Notice>
      )}
      {doc.status === "withdrawn" && doc.withdrawn_at && (
        <Notice>
          Withdrawn by {who?.full_name ?? "the client"} on {onDay(doc.withdrawn_at)} (
          {doc.withdrawn_reason === "replaced" ? (
            <>
              replaced
              {replacement ? <> by <Link href={`/app/documents/${replacement.id}`} className="text-button-ghost-foreground hover:underline">{replacement.file_name}</Link></> : null}
            </>
          ) : (
            "deleted"
          )}
          ). Kept on record; it is no longer in the Inbox.
        </Notice>
      )}
    </div>
  );
}
interface BundleChild {
  id: string;
  bundle_index: number;
  bundle_page: number;
  status: string;
  extractions: { fields: Record<string, string | null> | null; approved_fields: Record<string, string | null> | null } | null;
}

/** A bundled PDF and its invoices in order. */
async function loadBundle(supabase: Supabase, bundleId: string) {
  const [{ data: b }, { data: children }] = await Promise.all([
    supabase.from("documents").select("id, bundle_count, bundle_pages").eq("id", bundleId).maybeSingle(),
    supabase.from("documents").select("id, bundle_index, bundle_page, status, extractions(fields, approved_fields)").eq("bundle_id", bundleId).order("bundle_index"),
  ]);
  if (!b) return null;
  const list = (children ?? []) as unknown as BundleChild[];
  return { id: b.id as string, count: (b.bundle_count as number | null) ?? list.length, pages: (b.bundle_pages as number | null) ?? null, children: list };
}

/**
 * A bundled PDF (split into one line per invoice): the file, what was found, and the
 * invoices to open one by one. The bundle itself is not reviewed.
 */
async function BundleDocument({ doc, canAct, via }: { via: string; canAct: boolean; doc: { id: string; client_id: string; doc_type: string; period: string; late: boolean; prior_year: boolean; file_name: string; clients: unknown } }) {
  const supabase = await supabaseServer();
  const [bundle, { data: ext }] = await Promise.all([
    loadBundle(supabase, doc.id),
    supabase.from("extractions").select("status, error").eq("document_id", doc.id).maybeSingle(),
  ]);
  const client = doc.clients as { name: string } | null;
  const children = bundle?.children ?? [];
  const approved = children.filter((c) => c.status === "posted").length;
  const summary = bundleSummary(doc.doc_type, bundle?.count ?? children.length, bundle?.pages);
  return (
    <>
      <PageHeader
        title={`${DOC_TYPES[doc.doc_type as DocType]} · bundled PDF`}
        description={
          <span>
            <Link href={`/app/clients/${doc.client_id}`} className="text-button-ghost-foreground hover:underline">{client?.name}</Link> · {showMonth(doc.period)}
            {doc.late ? " · late" : ""}{doc.prior_year ? " · prior taxable year" : ""} · {via}
          </span>
        }
        actions={<Badge tone="done">{summary}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={doc.file_name}>
          <iframe src={`/files/${doc.id}`} title={doc.file_name} className="h-[70vh] w-full rounded-lg border border-separator-border" />
          <a href={`/files/${doc.id}`} target="_blank" rel="noopener" className="mt-2 inline-block text-body-regular text-button-ghost-foreground hover:underline">Open full size</a>
        </Card>
        <div className="space-y-4">
          <Notice tone="done">
            {summary}. Each is its own line in the Inbox, reviewed and approved on its own{approved ? `; ${approved} approved so far` : ""}.
          </Notice>
          {ext?.status === "failed" && <Notice tone="blocked">The last read failed: {ext.error}</Notice>}
          {ext?.status === "pending" && <Notice>OCR is reading the PDF again. Refresh in a moment.</Notice>}
          <Card title="Invoices in this PDF" actions={canAct && approved === 0 && Boolean(process.env.GEMINI_API_KEY) ? <ReadBundleAgain documentId={doc.id} /> : null}>
            <ul className="divide-y divide-separator-border">
              {children.map((c) => {
                const f = c.extractions?.approved_fields ?? c.extractions?.fields ?? {};
                const total = f.total != null && f.total !== "" ? Number(f.total) : null;
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <Link href={`/app/documents/${c.id}`} className="text-body-medium text-button-ghost-foreground hover:underline">
                        {bundleLabel(doc.doc_type, c.bundle_index, bundle?.count, c.bundle_page)}
                        {f.number ? ` · ${f.number}` : ""}
                      </Link>
                      <p className="truncate text-caption-1-regular text-text-tertiary">{f.party_name ?? "Not read: type the figures"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="amount text-body-regular tabular-nums text-text-primary">{total == null || Number.isNaN(total) ? "—" : peso.format(total)}</span>
                      <Badge tone={docStatusTone[c.status as keyof typeof docStatusTone]}>{docStatusLabel[c.status]}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
            {canAct && (
              <div className="mt-4 space-y-2 border-t border-separator-border pt-4">
                <AddBundleInvoice documentId={doc.id} maxPage={bundle?.pages ?? MAX_BUNDLE_PAGES} />
                {approved > 0 && <p className="text-caption-1-regular text-text-tertiary">Some invoices are approved, so the PDF is not read again (it would duplicate them). Add or remove invoices by hand.</p>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

/**
 * Payroll in the client's own format (no register line): the file beside the
 * Tallo register read from it, for staff on the client to check, edit and load
 * into the month; or the manual steps when it has not been read.
 */
async function PayrollDocument({ doc, canAct, via }: { via: string; doc: { id: string; client_id: string; doc_type: string; period: string; late: boolean; file_name: string; mime_type: string; status: string; source: string; clients: unknown }; canAct: boolean }) {
  const client = doc.clients as { name: string } | null;
  const ym = doc.period.slice(0, 7);
  const isPdf = doc.mime_type === "application/pdf";
  const isImage = doc.mime_type.startsWith("image/");
  const open = ["received", "under_review"].includes(doc.status);
  const supabase = await supabaseServer();
  // RLS: only the Owner and staff assigned to the client read the payroll reading.
  const { data: ext } = canAct ? await supabase.from("payroll_extractions").select("status, result, draft, error, loaded_at, finished_at").eq("document_id", doc.id).maybeSingle() : { data: null };
  const read = ext?.status === "done" ? (ext.result as PayrollRead | null) : null;
  const sheetFile = SPREADSHEET_TYPES.includes(doc.mime_type) || /\.(xlsx|csv)$/i.test(doc.file_name);
  const canRead = canAct && open && (sheetFile || Boolean(process.env.GEMINI_API_KEY));
  let review: ReactNode = null;
  if (read) {
    const [items, employees] = await Promise.all([loadItems(supabase, doc.client_id), loadEmployees(supabase, doc.client_id)]);
    const draft = (ext?.draft as PayrollDraft | null) ?? initialDraft(read, employees);
    const active = sortItems(items.filter((i) => i.active));
    review = (
      <div className="space-y-4">
        {read.sheet && open && <ColumnMapping key={String(ext?.finished_at)} documentId={doc.id} read={read} options={targetOptions(items)} />}
        <PayrollReadReview
          key={String(ext?.finished_at)}
          documentId={doc.id}
          read={read}
          draft={draft}
          matches={matchesOf(read, employees)}
          employees={[...employees].sort(byName).map((e) => ({ id: e.id, label: `${displayName(e)}${e.employeeNo ? ` · ${e.employeeNo}` : ""}${e.active ? "" : " (inactive)"}` }))}
          items={active.map((i) => ({ id: i.id, name: i.name, kind: i.kind }))}
          open={open}
          downloadHref={`/app/clients/${doc.client_id}/payroll/export?kind=read&document=${doc.id}`}
        />
      </div>
    );
  }
  return (
    <>
      <PageHeader
        title={`Payroll · ${showMonth(doc.period)}`}
        description={
          <span>
            <Link href={`/app/clients/${doc.client_id}`} className="text-button-ghost-foreground hover:underline">{client?.name}</Link>
            {doc.late ? " · late" : ""} · {via}
          </span>
        }
        actions={<Badge tone={docStatusTone[doc.status as keyof typeof docStatusTone]}>{doc.status === "posted" ? "Loaded" : docStatusLabel[doc.status]}</Badge>}
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title={doc.file_name} className="xl:sticky xl:top-4 xl:self-start">
          {isPdf ? (
            <iframe src={`/files/${doc.id}`} title={doc.file_name} className="h-[70vh] w-full rounded-lg border border-separator-border" />
          ) : isImage ? (
            <ZoomPreview src={`/files/${doc.id}`} alt={`Payroll for ${showMonth(doc.period)} sent by the client`} />
          ) : read?.sheet ? (
            <>
              <p className="mb-2 text-body-2-regular text-text-secondary">Sheet “{read.sheet.name}” as read; the heading row is shaded.</p>
              <SheetPreview grid={read.sheet.grid} headerRow={read.sheet.headerRow} />
            </>
          ) : (
            <p className="text-body-regular text-text-secondary">The client&apos;s own spreadsheet. Download it to open in Excel.</p>
          )}
          <a href={`/files/${doc.id}`} target="_blank" rel="noopener" className="mt-2 inline-block text-body-regular text-button-ghost-foreground hover:underline">
            {isPdf || isImage ? "Open full size" : "Download the client's file"}
          </a>
        </Card>
        <div className="min-w-0 space-y-6">
          {canAct && (
            <Card title="Tallo payroll register" actions={canRead ? <ReadPayrollButton documentId={doc.id} again={Boolean(ext)} /> : null}>
              <div className="space-y-4">
                {ext?.loaded_at && <Notice tone="done">Loaded into payroll.</Notice>}
                {!ext && <p className="text-body-regular text-text-secondary">{canRead ? "Not read yet. “Read payroll” fills the register from the client's file for you to check." : open ? "A PDF or photo needs the OCR key (GEMINI_API_KEY) to be read; copy it into the template below." : "Not read."}</p>}
                {ext?.status === "pending" && <Notice>Reading the client&apos;s file. Refresh in a moment.</Notice>}
                {ext?.status === "failed" && <Notice tone="blocked">The file could not be read: {ext.error}</Notice>}
                {review}
              </div>
            </Card>
          )}
          <Card title={read ? "Or by hand" : "Load into payroll"}>
            {canAct ? (
              <PayrollIntake
                documentId={doc.id}
                open={open}
                templateHref={`/app/clients/${doc.client_id}/payroll/export?kind=template&month=${ym}`}
                monthHref={`/app/clients/${doc.client_id}/payroll/month/${ym}`}
              />
            ) : (
              <p className="text-body-regular text-text-secondary">Only the Owner and the staff assigned to this client can load its payroll.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

/** The books side of the review: only for clients whose books are set up, and document types that are booked. */
async function loadBooking(
  supabase: Awaited<ReturnType<typeof supabaseServer>>,
  doc: { id: string; client_id: string; doc_type: string; ledger_account_id: string | null; status: string },
  partyId: string | null,
  fields: OcrFields,
  clerk: ClerkLine[] | null = null,
): Promise<Booking | null> {
  if (!BOOKED_TYPES.includes(doc.doc_type)) return null;
  const { data: books } = await supabase.from("client_books").select("client_id").eq("client_id", doc.client_id).maybeSingle();
  if (!books) return null;
  const [{ data: accounts }, { data: def }, { data: entries }, history, preset, { data: ruleRows }] = await Promise.all([
    supabase.from("ledger_accounts").select("id, code, name, type, active, control").eq("client_id", doc.client_id).order("sort_order").order("code"),
    supabase.rpc("document_account_default", { p_document: doc.id }),
    supabase.from("journal_entries").select("status, created_at").eq("document_id", doc.id).order("created_at", { ascending: false }).limit(1),
    partyId ? supabase.from("client_party_accounts").select("account_id").eq("client_id", doc.client_id).eq("party_id", partyId).limit(1) : Promise.resolve({ data: [] }),
    partyId ? supabase.from("parties").select("preset_account_key").eq("id", partyId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("coa_mapping_rules").select(COA_RULE_COLUMNS).eq("client_id", doc.client_id).eq("status", "active"),
  ]);
  // The client's active mapping rule comes before its history (docs/SECOND-MEMORY.md §9): it
  // only preselects the account and says why; the reviewer still chooses and posts.
  const rule = doc.ledger_account_id
    ? null
    : matchRule(
        { party_name: fields.party_name, party_tin: fields.party_tin, atc: fields.atc, doc_type: doc.doc_type },
        attachAccounts((ruleRows ?? []).map((r) => ruleFromRow(r)), (accounts ?? []).filter((a) => a.active) as { id: string; code: string; name: string }[]),
      );
  const ruleAccount = rule && (accounts ?? []).some((a) => a.id === rule.account.id && a.active) ? rule : null;
  // The clerk's account fills in where there is only the default for this kind of document: a rule, the document's own choice, the client's history or a preset come first.
  const known = Boolean(doc.ledger_account_id || ruleAccount || (history.data ?? []).length || (preset.data as { preset_account_key: string | null } | null)?.preset_account_key);
  const clerkAccount = !known && clerk?.length && (accounts ?? []).some((a) => a.id === clerk[0].account_id && a.active) ? clerk[0] : null;
  const accountId = ruleAccount?.account.id ?? clerkAccount?.account_id ?? (def as string | null) ?? null;
  // The Books (rework): suggested tax codes while waiting; the invoice once posted.
  const invoiceKind = doc.doc_type === "sales_invoice" ? "sales" : doc.doc_type === "purchase_receipt" ? "purchase" : null;
  const [codes, taxCodes, { data: posted }] = await Promise.all([
    invoiceKind && ["received", "under_review"].includes(doc.status)
      ? pendingDocumentTaxCodes(doc.client_id, supabase).then((all) => all.find((x) => x.document_id === doc.id) ?? null).catch(() => null)
      : Promise.resolve(null),
    invoiceKind ? loadTaxCodes(supabase) : Promise.resolve([]),
    supabase.from("book_invoices").select("id, kind, withholding_code_id, vat_withholding_code_id").eq("document_id", doc.id).is("voided_at", null).maybeSingle(),
  ]);
  // Approving again: the account-title rows start from the invoice's lines (tax code → tax line).
  // …and the withholding rows from its ATCs (book_invoice_withholdings; none before that migration).
  const [{ data: postedLines }, { data: postedWithholdings }] = posted
    ? await Promise.all([
        supabase.from("book_invoice_lines").select("account_id, amount, tax_code_id, line_no").eq("invoice_id", posted.id).order("line_no"),
        supabase.from("book_invoice_withholdings").select("tax_code_id, amount, base").eq("invoice_id", posted.id).then((r) => (r.error ? { data: null } : r)),
      ])
    : [{ data: null }, { data: null }];
  const codeById = new Map(taxCodes.map((t) => [t.id, t]));
  const clerkRows = !posted && clerk && clerk.length > 1 && clerk.every((l) => l.amount && (accounts ?? []).some((a) => a.id === l.account_id && a.active))
    ? clerk.map((l) => ({ account_id: l.account_id, amount: l.amount as string, tax_code_id: l.tax_code_id }))
    : null;
  const rows = (postedLines ?? clerkRows ?? [])
    .map((l) => ({ accountId: l.account_id as string, portion: portionOfCode(l.tax_code_id ? codeById.get(l.tax_code_id) : null), amount: String(l.amount) }))
    .filter((r): r is { accountId: string; portion: AllocationPortion; amount: string } => r.portion != null);
  const source = clerkRows
    ? "The Document Clerk split it by line: check each one."
    : clerkAccount
    ? `Suggested by the Document Clerk${clerkAccount.account_basis === "guess" ? ", as a guess: check it." : "."}`
    : doc.ledger_account_id
    ? "Chosen for this document."
    : ruleAccount
      ? `${ruleAccount.label}.`
      : (history.data ?? []).length
      ? "The account last used for this supplier or customer."
      : (preset.data as { preset_account_key: string | null } | null)?.preset_account_key
        ? "The preset account title for this supplier in the parties directory."
        : "The default for this kind of document; change it if needed.";
  return {
    accounts: (accounts ?? [])
      .filter((a) => a.active || a.id === accountId)
      .map((a) => ({ id: a.id, label: `${a.code} · ${a.name}`, group: ACCOUNT_TYPES[a.type as keyof typeof ACCOUNT_TYPES] })),
    cashAccounts: (accounts ?? []).filter((a) => a.active && (a.control === "cash" || a.control === "bank")).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` })),
    accountId,
    source,
    entry: entries?.[0] ? { status: entries[0].status as "suggested" | "posted" | "reversed" | "superseded" } : null,
    terms: doc.doc_type === "sales_invoice" || doc.doc_type === "purchase_receipt",
    booksHref: `/app/clients/${doc.client_id}/books`,
    invoiceKind,
    codes,
    taxCodes,
    rows: rows.length ? rows : null,
    postedCodes: posted
      ? {
          withholding_code_id: posted.withholding_code_id ?? null,
          vat_withholding_code_id: posted.vat_withholding_code_id ?? null,
          withholdings: ((postedWithholdings ?? []) as { tax_code_id: string | null; amount: string | number }[])
            .filter((w) => w.tax_code_id)
            .map((w) => ({ tax_code_id: w.tax_code_id as string, amount: String(w.amount) })),
          line_codes: (postedLines ?? []).map((l) => (l.tax_code_id ? codeById.get(l.tax_code_id)?.code : null)).filter((c): c is string => Boolean(c)),
        }
      : null,
    inBooks: posted ? `/app/clients/${doc.client_id}/books/${posted.kind === "sales" ? "sales-invoices" : "purchase-invoices"}/${posted.id}` : null,
  };
}

/**
 * An approved document beside the Books (document_books_status, migration
 * 20270120000004): each figure on both sides, what it became, and how it got there.
 * The Books' entries change only from here: approve it again, or take it back.
 */
function DocumentVsBooks({ status: st, clientId, received, approved, via }: { status: BooksStatusRow; clientId: string; received: string; approved: string | null; via: string }) {
  const s = BOOKS_STATUS[st.status];
  const pairs = figurePairs(st);
  const fmt = (v: number | string | null) => (v == null ? "—" : typeof v === "string" ? v : formatAmount(v));
  const invoiceHref = st.invoice_id ? `/app/clients/${clientId}/books/${st.invoice_kind === "sales" ? "sales-invoices" : "purchase-invoices"}/${st.invoice_id}` : null;
  const settlementHref = st.settlement_id ? `/app/clients/${clientId}/books/${st.settlement_kind === "receipt" ? "receipts" : "payments"}/${st.settlement_id}` : null;
  const when = (iso: string) => new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }).format(new Date(iso));
  return (
    <Card title="Document vs Books" actions={<Badge tone={s.tone}>{s.label}</Badge>}>
      <div className="space-y-4">
        {st.status === "differs" && (
          <Notice tone="blocked">The Books do not carry this document&apos;s figures, so its month cannot be locked. Correct the figures below if they were read wrong, then approve it again: the Books are rebuilt from the document.</Notice>
        )}
        {st.status === "not_in_books" && <Notice>Approved but not in the Books, so its month cannot be locked. Approve it again below to post it.</Notice>}
        {st.status === "before_books" && <p className="text-body-regular text-text-secondary">Dated before the client&apos;s books start: it is not posted, and returns read it from the document.</p>}
        {st.status === "not_matched" && <p className="text-body-regular text-text-secondary">Not matched to a Sales Invoice yet: match it below so the invoice&apos;s CWT is supported.</p>}
        {pairs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[24rem] text-body-regular">
              <thead className="text-start text-caption-1-medium text-text-tertiary">
                <tr>
                  <th scope="col" className="pb-1.5 text-start">Figure</th>
                  <th scope="col" className="pb-1.5 text-end">Document</th>
                  <th scope="col" className="pb-1.5 text-end">Books</th>
                  <th scope="col" className="pb-1.5 ps-3 text-start"><span className="sr-only">Check</span></th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p) => (
                  <tr key={p.label} className={cx("border-t border-separator-border", !p.agrees && "bg-status-rose-background/40")}>
                    <th scope="row" className="py-1.5 text-start font-normal text-text-secondary">{p.label}</th>
                    <td className="py-1.5 text-end tabular-nums text-text-primary">{fmt(p.doc)}</td>
                    <td className="py-1.5 text-end tabular-nums text-text-primary">{fmt(p.books)}</td>
                    <td className={cx("py-1.5 ps-3 text-caption-1-medium", p.agrees ? "text-status-lime-text" : "text-status-rose-text")}>{p.agrees ? "Agrees" : "Differs"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(invoiceHref || settlementHref) && (
          <div>
            <h3 className="mb-1 text-body-medium text-text-primary">Posted to the Books</h3>
            <ul className="space-y-0.5 text-body-regular">
              {invoiceHref && (
                <li>
                  <Link href={invoiceHref} className="text-button-ghost-foreground hover:underline">
                    {st.status === "matched" ? "The Sales Invoice it supports" : st.invoice_kind === "sales" ? "Sales Invoice" : "Purchase Invoice"}
                  </Link>
                </li>
              )}
              {settlementHref && (
                <li>
                  <Link href={settlementHref} className="text-button-ghost-foreground hover:underline">{st.settlement_kind === "receipt" ? "Receipt" : "Payment"}</Link>
                </li>
              )}
            </ul>
            {st.status !== "matched" && <p className="mt-1 text-caption-1-regular text-text-tertiary">These entries change only from this document: in the Books they link back here and cannot be voided.</p>}
          </div>
        )}
        <div>
          <h3 className="mb-1 text-body-medium text-text-primary">History</h3>
          <ol className="space-y-1 text-body-regular">
            <li className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3"><span className="text-caption-1-regular text-text-tertiary tabular-nums">{when(received)}</span><span className="text-text-secondary">Received {via}</span></li>
            {approved && (
              <li className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3">
                <span className="text-caption-1-regular text-text-tertiary tabular-nums">{when(approved)}</span>
                <span className="text-text-secondary">Approved{invoiceHref && st.status !== "matched" ? " and posted to the Books" : ""} (last approval)</span>
              </li>
            )}
          </ol>
        </div>
      </div>
    </Card>
  );
}
