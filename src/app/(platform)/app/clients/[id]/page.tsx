import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, LinkButton, Notice, PageHeader, peso, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { ACCESS_LABEL, ACCESS_TONE, isContactAccess } from "@/lib/contacts/access";
import type { Branch } from "@/lib/branches";
import { months, portalAccessEndsOn, statusLabel, statusTone, taxpayerTypeLabel } from "@/lib/clients/labels";
import { showDate } from "@/lib/filings/labels";
import { manilaToday } from "@/lib/filings/run";
import { TAX_TYPES, type TaxType } from "@/lib/clients/obligations";
import { caseKindLabel } from "@/lib/registration/steps";
import { PARTY_ROLES, type PartyRole } from "@/lib/parties/format";
import { supabaseServer } from "@/lib/supabase/server";
import { telegramEnv } from "@/lib/env";
import { EmailFinderCard } from "@/components/email-finder/client-card";
import { TelegramSwitch, TelegramUnlinkButton } from "@/components/telegram/telegram-link";
import { UploadLinkControls } from "@/components/upload-link/upload-link-controls";
import { StandingSwitches } from "@/components/requests/standing-forms";
import { AuditRiskBadge } from "./audit-risk-badge";
import { SecCard } from "./sec-card";
import { isSecRegistrant } from "@/lib/sec/deadlines";
import { ClientTabs } from "./client-tabs";
import { DocumentsCard } from "./documents-card";
import { EmployerCard } from "./employer-card";
import { NotesCard } from "./notes-card";
import { DeleteDialog } from "@/components/delete-dialog";
import { deleteClientAction } from "../actions";
import { AssignForm, CatchUpForm, ClientUserForm, EngagementForm, RetainerBillingForm, IncomeTaxMethodForm, PortalNetIncomeSwitch, RemoveAssignmentButton, RemoveClientUserButton, StatusButton, TopWithholdingAgentForm } from "./forms";

export default function ClientPage(props: PageProps<"/app/clients/[id]">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <ClientDetail params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const frequencyLabel: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly", annual: "Annual" };
const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const fmtMonth = (d: string) => new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

async function ClientDetail({ params, searchParams }: Pick<PageProps<"/app/clients/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  const { error: pageError } = await searchParams;
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();

  const { data: client } = await supabase.from("clients").select("*").eq("id", id).maybeSingle();
  if (!client) notFound();

  const [registration, obligations, engagements, team, serviceLines, staff, portalUsers, parties, branchRows, registrationCase] = await Promise.all([
    supabase.from("client_registrations").select("registration_date, tax_types").eq("client_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("obligations").select("id, form, frequency, start_date, end_date").eq("client_id", id).order("form"),
    supabase.from("engagements").select("id, service_line, monthly_retainer, start_date, status, service_lines(name)").eq("client_id", id).order("start_date"),
    supabase.from("staff_assignments").select("user_id, role, staff_profiles(full_name)").eq("client_id", id),
    supabase.from("service_lines").select("code, name").eq("available", true).order("sort_order"),
    isOwner ? supabase.from("staff_profiles").select("user_id, full_name, role, branch_id").eq("active", true).order("full_name") : Promise.resolve({ data: [] }),
    supabase.from("client_users").select("user_id, full_name, mobile, position, access").eq("client_id", id).order("full_name"),
    supabase.from("client_parties").select("party_id, role, last_seen, parties(display_name, tin, branch_code)").eq("client_id", id).order("last_seen", { ascending: false }).limit(10),
    supabase.from("branches").select("id, code, name, address, active").order("name"),
    supabase.from("registration_cases").select("id, kind, period_year, details, status, opened_at").eq("client_id", id).order("opened_at", { ascending: false }),
  ]);
  const [{ data: telegramLinks }, { data: standingRows }, { data: bankAccounts }, { data: uploadLink }, { count: linkUploads }] = await Promise.all([
    supabase.from("telegram_links").select("chat_id, user_id, username, linked_at").eq("client_id", id).eq("staff", false),
    supabase.from("client_standing_requests").select("kind, accounts").eq("client_id", id),
    supabase.from("ledger_accounts").select("name").eq("client_id", id).eq("control", "bank").eq("active", true).order("sort_order").order("code"),
    // RLS: only the Owner and staff assigned to the client see its link.
    supabase.from("upload_links").select("token, last_used_at").eq("client_id", id).maybeSingle(),
    supabase.from("documents").select("id", { count: "exact", head: true }).eq("client_id", id).eq("source", "link").gte("created_at", new Date(Date.parse(`${manilaToday()}T00:00:00+08:00`) - 30 * 86_400_000).toISOString()),
  ]);
  const standingOf = new Map((standingRows ?? []).map((r) => [r.kind as string, (r.accounts ?? []) as string[]]));
  const branches = (branchRows.data ?? []) as Branch[];
  const portalIds = (portalUsers.data ?? []).map((u) => u.user_id);
  const [{ data: portalEmails }, { data: otherLinks }] = portalIds.length
    ? await Promise.all([
        supabase.rpc("user_emails", { p_user_ids: portalIds }),
        // The same contacts' other businesses (the ones this staff member may see).
        supabase.from("client_users").select("user_id, client_id").in("user_id", portalIds).neq("client_id", id),
      ])
    : [{ data: [] }, { data: [] as { user_id: string; client_id: string }[] }];
  const otherCount = new Map<string, number>();
  for (const l of otherLinks ?? []) otherCount.set(l.user_id, (otherCount.get(l.user_id) ?? 0) + 1);
  const portalEmailOf = new Map(((portalEmails ?? []) as { user_id: string; email: string; last_sign_in_at: string | null }[]).map((e) => [e.user_id, e]));

  const cases = registrationCase.data ?? [];
  const openNewBusiness = cases.some((c) => c.kind === "new_business" && c.status === "open");
  const taxTypes = ((registration.data?.tax_types ?? []) as TaxType[]).map((t) => TAX_TYPES[t] ?? t);
  const canWork = isOwner || (team.data ?? []).some((a) => a.user_id === me.userId);
  const retainerTotal = (engagements.data ?? []).filter((e) => e.status === "active").reduce((s, e) => s + Number(e.monthly_retainer), 0);

  return (
    <>
      <PageHeader
        title={client.name}
        description={<span className="tabular-nums">{client.code} · {taxpayerTypeLabel[client.taxpayer_type]}{client.tin ? ` · TIN ${client.tin}` : ""}</span>}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Suspense fallback={null}>
              <AuditRiskBadge clientId={id} fiscalYearEndMonth={(client.fiscal_year_end_month as number | null) ?? 12} />
            </Suspense>
            <Badge tone={statusTone[client.status as keyof typeof statusTone]}>{statusLabel[client.status]}</Badge>
            {isOwner && <LinkButton href={`/app/clients/${id}/edit`} variant="secondary">Edit</LinkButton>}
            {isOwner && client.status === "onboarding" && !openNewBusiness && <StatusButton clientId={id} to="active" label="Mark active" />}
            {isOwner && client.status === "active" && <StatusButton clientId={id} to="inactive" label="Mark inactive" />}
            {isOwner && (client.status === "inactive" || client.status === "archived") && <StatusButton clientId={id} to="active" label="Reactivate" />}
            {isOwner && client.status !== "archived" && client.status !== "onboarding" && <StatusButton clientId={id} to="archived" label="Archive" />}
            {isOwner && (
              <DeleteDialog
                action={deleteClientAction.bind(null, id)}
                title={`Delete ${client.name}?`}
                description="For a client entered by mistake. The client, its tax setup, team, engagements, registrations and unfiled returns are removed for good. A client with filed returns, books entries or documents cannot be deleted: archive it instead."
                confirmWord={client.code}
              />
            )}
          </div>
        }
      />
      <ClientTabs clientId={id} active="overview" work={canWork} />
      {client.inactive_since && <PortalClosingNote endsOn={portalAccessEndsOn(client.inactive_since)} />}
      <nav aria-label="Work areas" className="mb-6 flex flex-wrap gap-2">
        <LinkButton href={`/app/clients/${id}/onboarding`} variant="secondary" size="sm">Onboarding</LinkButton>
        {canWork && (
          <>
            <LinkButton href={`/app/clients/${id}/workpapers`} variant="secondary" size="sm">Workpapers</LinkButton>
            <LinkButton href={`/app/clients/${id}/payroll`} variant="secondary" size="sm">Payroll</LinkButton>
            <LinkButton href={`/app/clients/${id}/fixed-assets`} variant="secondary" size="sm">Fixed assets</LinkButton>
          </>
        )}
      </nav>
      {client.status === "onboarding" && (
        <div className="mb-6"><Notice tone="waiting">This client is onboarding. The <Link href={`/app/clients/${id}/onboarding`} className="underline">Onboarding tab</Link> has the checklist, the proposal and the signed contract.</Notice></div>
      )}
      {pageError === "assign_failed" && (
        <div className="mb-6"><Notice tone="blocked">The client was saved, but the preparer or reviewer could not be assigned. Assign them under Team below.</Notice></div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Registration">
          <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-body-regular">
            <dt className="text-text-tertiary">Branch</dt><dd className="min-w-0 break-words text-text-primary">{branches.find((b) => b.id === client.branch_id)?.name ?? "—"}</dd>
            <dt className="text-text-tertiary">RDO</dt><dd className="min-w-0 break-words text-text-primary">{client.rdo_code ?? "—"}</dd>
            <dt className="text-text-tertiary">Address</dt><dd className="min-w-0 break-words text-text-primary">{[client.registered_address, client.zip_code].filter(Boolean).join(" ") || "—"}</dd>
            <dt className="text-text-tertiary">Registered</dt><dd className="min-w-0 break-words text-text-primary">{registration.data?.registration_date ? fmtDate(registration.data.registration_date) : "—"}</dd>
            <dt className="text-text-tertiary">Tax types</dt><dd className="min-w-0 break-words text-text-primary">{taxTypes.join(", ") || "—"}</dd>
            {client.vat_registered_since && (
              <>
                <dt className="text-text-tertiary">VAT-registered since</dt><dd className="min-w-0 break-words text-text-primary">{fmtDate(client.vat_registered_since)}</dd>
              </>
            )}
            <dt className="text-text-tertiary">Taxable year</dt><dd className="min-w-0 break-words text-text-primary">Ends {months[client.fiscal_year_end_month - 1]}</dd>
            <dt className="text-text-tertiary">Filing</dt><dd className="min-w-0 break-words text-text-primary">{client.filing_channel === "efps" ? `eFPS, Group ${client.efps_group}` : "eBIRForms"}</dd>
            <dt className="text-text-tertiary">Books</dt><dd className="min-w-0 break-words text-text-primary">{client.book_type === "loose_leaf" ? "Loose-leaf" : "Manual"}</dd>
            <dt className="text-text-tertiary">BIR payment</dt><dd className="min-w-0 break-words text-text-primary">{client.payment_mode === "firm_remits" ? "We remit for the client" : "Client pays directly"}</dd>
            <dt className="text-text-tertiary">Document cutoff</dt><dd className="min-w-0 break-words text-text-primary">Day {client.submission_cutoff_day} of the following month</dd>
          </dl>
        </Card>

        <Card title="Income tax">
          <IncomeTaxMethodForm clientId={id} value={client.income_tax_method ?? null} individual={client.taxpayer_type === "individual"} canEdit={canWork} />
          {!canWork && <p className="mt-3 text-caption-1-regular text-text-tertiary">Only the Owner and staff assigned to this client change it.</p>}
        </Card>

        <Card title="Withholding on purchases">
          <TopWithholdingAgentForm clientId={id} value={client.top_withholding_agent ?? null} canEdit={canWork} />
          {!canWork && <p className="mt-3 text-caption-1-regular text-text-tertiary">Only the Owner and staff assigned to this client change it.</p>}
        </Card>

        {(isOwner || client.catch_up_through) && (
          <Card title="Catch-up accounting" actions={client.catch_up_through ? <Badge tone="waiting">Through {fmtMonth(client.catch_up_through)}</Badge> : undefined}>
            <p className="mb-4 text-body-regular text-text-secondary">
              {client.catch_up_through
                ? `Returns up to ${fmtMonth(client.catch_up_through)} were filed outside the app. Staff record each one on its return page and the reviewer confirms it. They skip the client's approval, the payment check and billing, and are not scored late. Documents for those months stay in their own month, with no late flag or surcharge. The Books months lock when catch-up ends.`
                : "For a client whose past returns were already filed outside the app. Staff record each past return and the reviewer confirms it, with no other step. Use Create past returns on the Returns tab to add the returns first."}
            </p>
            {isOwner && <CatchUpForm clientId={id} through={client.catch_up_through ?? null} />}
          </Card>
        )}

        <Card title="Filing obligations">
          {(obligations.data ?? []).length === 0 ? (
            <p className="text-body-regular text-text-secondary">No obligations yet.</p>
          ) : (
            <table className="w-full text-body-regular">
              <thead className="text-start text-body-medium text-text-tertiary">
                <tr><th scope="col" className="text-start pb-2">Form</th><th scope="col" className="text-start pb-2">Frequency</th><th scope="col" className="text-start pb-2">From</th></tr>
              </thead>
              <tbody>
                {obligations.data!.map((o) => (
                  <tr key={o.id} className="border-t border-separator-border transition-colors duration-150 hover:bg-background-secondary-hover">
                    <td className="py-2 font-medium text-text-primary">{o.form}</td>
                    <td className="py-2 text-text-secondary">{frequencyLabel[o.frequency]}</td>
                    <td className="py-2 tabular-nums text-text-secondary">{fmtDate(o.start_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Suspense fallback={<Card title="SSS, PhilHealth and Pag-IBIG"><Skeleton rows={3} /></Card>}>
          <EmployerCard clientId={id} canWork={canWork} owner={isOwner} handles={Boolean(client.handles_contributions)} />
        </Suspense>

        <div id="engagements" className="min-w-0 scroll-mt-6">
        <Card title="Engagements" actions={<span className="text-body-regular tabular-nums text-text-secondary">{peso.format(retainerTotal)} / month</span>}>
          {(engagements.data ?? []).length === 0 ? (
            <p className="text-body-regular text-text-secondary">No engagement recorded yet.</p>
          ) : (
            <ul className="divide-y divide-separator-border text-body-regular">
              {engagements.data!.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <p className="font-medium text-text-primary">{(e.service_lines as unknown as { name: string } | null)?.name ?? e.service_line}</p>
                    <p className="text-caption-1-regular text-text-tertiary">From {fmtDate(e.start_date)}</p>
                  </div>
                  <span className="amount tabular-nums text-text-primary">{peso.format(Number(e.monthly_retainer))}</span>
                </li>
              ))}
            </ul>
          )}
          <RetainerBillingForm clientId={id} value={client.retainer_billing === "arrears" ? "arrears" : "advance"} canEdit={isOwner} />
          {isOwner && <EngagementForm clientId={id} serviceLines={serviceLines.data ?? []} />}
        </Card>
        </div>

        <Card title="Team">
          {(team.data ?? []).length === 0 ? (
            <p className="text-body-regular text-text-secondary">Nobody is assigned yet.</p>
          ) : (
            <ul className="divide-y divide-separator-border text-body-regular">
              {team.data!.map((a) => (
                <li key={`${a.user_id}-${a.role}`} className="flex items-center justify-between gap-4 py-2">
                  <span className="text-text-primary">{(a.staff_profiles as unknown as { full_name: string } | null)?.full_name}</span>
                  <span className="flex items-center gap-3">
                    <span className="text-text-secondary">{a.role === "preparer" ? "Preparer" : "Reviewer"}</span>
                    {isOwner && <RemoveAssignmentButton clientId={id} userId={a.user_id} role={a.role as "preparer" | "reviewer"} />}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {isOwner && <AssignForm clientId={id} staff={(staff.data ?? []) as { user_id: string; full_name: string; role: string; branch_id: string | null }[]} branches={branches} branch={client.branch_id} />}
        </Card>

        <Card title="Registrations">
          {cases.length === 0 ? (
            <p className="text-body-regular text-text-secondary">No registration cases.</p>
          ) : (
            <ul className="divide-y divide-separator-border text-body-regular">
              {cases.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-4 py-2">
                  <Link href={`/app/registrations/${c.id}`} className="font-medium text-text-primary hover:underline">
                    {caseKindLabel(c.kind)}{c.period_year ? ` ${c.period_year}` : ""}{c.kind === "branch" ? ` · ${(c.details as { branch_name?: string }).branch_name}` : ""}
                  </Link>
                  <Badge tone={c.status === "open" ? "progress" : c.status === "completed" ? "done" : "neutral"}>{c.status === "open" ? "Open" : c.status === "completed" ? "Completed" : "Cancelled"}</Badge>
                </li>
              ))}
            </ul>
          )}
          {isOwner && (client.status === "active" || client.status === "onboarding") && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-separator-border pt-4">
              <LinkButton href={`/app/registrations/new?client=${id}&kind=renewal`} variant="secondary" size="sm">Annual renewal</LinkButton>
              <LinkButton href={`/app/registrations/new?client=${id}&kind=bir_update`} variant="secondary" size="sm">BIR update / SEC amendment</LinkButton>
              <LinkButton href={`/app/registrations/new?client=${id}&kind=branch`} variant="secondary" size="sm">New branch</LinkButton>
              {client.taxpayer_type !== "individual" && <LinkButton href={`/app/registrations/new?client=${id}&kind=sec_filing`} variant="secondary" size="sm">SEC filings (GIS / AFS)</LinkButton>}
              <LinkButton href={`/app/registrations/new?client=${id}&kind=certificate`} variant="secondary" size="sm">BIR certificate</LinkButton>
              <LinkButton href={`/app/registrations/new?client=${id}&kind=atp`} variant="secondary" size="sm">ATP / printing of invoices</LinkButton>
              <LinkButton href={`/app/registrations/new?client=${id}&kind=employer`} variant="secondary" size="sm">Employer registration</LinkButton>
              <LinkButton href={`/app/registrations/new?client=${id}&kind=closure`} variant="secondary" size="sm">Close the business</LinkButton>
            </div>
          )}
        </Card>

        {isSecRegistrant(client.taxpayer_type) && (
          <Suspense fallback={<Card title="Annual meeting and SEC filings"><Skeleton rows={3} /></Card>}>
            <SecCard clientId={id} canWork={canWork} />
          </Suspense>
        )}

        <DocumentsCard
          clientId={id}
          clientName={client.name}
          cutoffDay={client.submission_cutoff_day}
          canAct={isOwner || (team.data ?? []).some((a) => a.user_id === me.userId)}
        />

        <Card title="Customers & suppliers" actions={<Link href={`/app/parties?client=${id}`} className="text-body-regular text-button-ghost-foreground hover:underline">See all</Link>}>
          {(parties.data ?? []).length === 0 ? (
            <p className="text-body-regular text-text-secondary">None yet. They are added when this client&rsquo;s documents are approved.</p>
          ) : (
            <ul className="divide-y divide-separator-border text-body-regular">
              {parties.data!.map((cp) => {
                const p = cp.parties as unknown as { display_name: string; tin: string; branch_code: string } | null;
                return (
                  <li key={cp.party_id} className="flex items-center justify-between gap-4 py-2">
                    <div className="min-w-0">
                      <Link href={`/app/parties/${cp.party_id}`} className="font-medium text-text-primary hover:underline">{p?.display_name}</Link>
                      <p className="text-caption-1-regular tabular-nums text-text-tertiary">{p?.tin}-{p?.branch_code} · last {fmtDate(cp.last_seen)}</p>
                    </div>
                    <span className="shrink-0 text-text-secondary">{PARTY_ROLES[cp.role as PartyRole]}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Upload link" actions={<Badge tone={uploadLink ? "done" : "neutral"}>{uploadLink ? "On" : "Off"}</Badge>}>
          <p className="mb-4 text-body-regular text-text-secondary">
            Pin it in the client&apos;s Viber or Messenger group. Whoever taps it sends photos or PDFs straight to this client&apos;s Inbox, without signing in. The link only sends files; it shows nothing but the client&apos;s name.
          </p>
          {uploadLink && (
            <p className="mb-4 text-body-regular text-text-secondary">
              {uploadLink.last_used_at ? `Last used ${fmtDate(String(uploadLink.last_used_at).slice(0, 10))}` : "Not used yet"} · {linkUploads ?? 0} file{linkUploads === 1 ? "" : "s"} in the last 30 days
            </p>
          )}
          {canWork ? (
            <UploadLinkControls clientId={id} clientName={client.name} initialPath={uploadLink ? `/u/${uploadLink.token}` : null} />
          ) : (
            <p className="text-body-regular text-text-tertiary">The Owner or staff assigned to this client manage its link.</p>
          )}
        </Card>

        <Card title="Telegram uploads" actions={<Badge tone={client.telegram_enabled ? "done" : "neutral"}>{client.telegram_enabled ? "On" : "Off"}</Badge>}>
          <p className="mb-4 text-body-regular text-text-secondary">
            {client.telegram_enabled
              ? "Portal users can link Telegram from their Upload page and send documents to the bot. They arrive in the Inbox as Telegram uploads, and the client's notifications are also sent there."
              : "Off: the client does not see Telegram anywhere. Turn it on only if the client asks to send documents by Telegram."}
          </p>
          {!telegramEnv() && <div className="mb-4"><Notice tone="waiting">The Telegram bot is not set up yet (docs/SETUP.md, “Telegram uploads”).</Notice></div>}
          {(telegramLinks ?? []).length > 0 && (
            <ul className="mb-4 divide-y divide-separator-border text-body-regular">
              {telegramLinks!.map((l) => (
                <li key={l.chat_id} className="flex items-center justify-between gap-4 py-2">
                  <span className="text-text-primary">
                    {(portalUsers.data ?? []).find((u) => u.user_id === l.user_id)?.full_name ?? "Portal user"}
                    {l.username ? <span className="text-text-secondary"> · <bdi dir="ltr">@{l.username}</bdi></span> : null}
                  </span>
                  {canWork && <TelegramUnlinkButton chatId={l.chat_id} />}
                </li>
              ))}
            </ul>
          )}
          {canWork && <TelegramSwitch clientId={id} on={Boolean(client.telegram_enabled)} />}
        </Card>

        <Card
          title="Standing monthly requests"
          actions={<Badge tone={standingOf.size ? "done" : "neutral"}>{standingOf.size ? "On" : "Off"}</Badge>}
        >
          <p className="mb-4 text-body-regular text-text-secondary">
            Each month a request opens by itself in the client&apos;s portal, due on the document cutoff. The client uploads the files; you accept or return them under Requests. Missing ones block nothing.
          </p>
          {canWork ? (
            <StandingSwitches
              clientId={id}
              on={{ arap_update: standingOf.has("arap_update"), bank_statements: standingOf.has("bank_statements") }}
              accounts={standingOf.get("bank_statements") ?? []}
              booksAccounts={(bankAccounts ?? []).map((a) => a.name as string)}
            />
          ) : (
            <p className="text-body-regular text-text-secondary">{standingOf.size ? [...standingOf.keys()].map((k) => (k === "arap_update" ? "AR/AP update" : "Bank statements")).join(" · ") : "None."}</p>
          )}
        </Card>

        <EmailFinderCard db={supabase} clientId={id} canWork={canWork} />

        {(isOwner || client.portal_net_income_card) && (
          <Card title="Net income on the portal" actions={<Badge tone={client.portal_net_income_card ? "done" : "neutral"}>{client.portal_net_income_card ? "On" : "Off"}</Badge>}>
            <p className="mb-4 text-body-regular text-text-secondary">
              {client.portal_net_income_card
                ? "The client sees its net income so far this year on the portal Home, marked as an estimate. It is before income tax and before quarter-end adjustments, and shows no tax figure."
                : "Off: the client does not see a net income figure on the portal Home. When on, it shows net income so far this year, before income tax and before quarter-end adjustments, with no tax figure."}
            </p>
            {isOwner ? <PortalNetIncomeSwitch clientId={id} on={Boolean(client.portal_net_income_card)} /> : <p className="text-caption-1-regular text-text-tertiary">Only the Owner changes it.</p>}
          </Card>
        )}

        <Card title="Portal contacts" actions={<Link href="/app/contacts" className="text-body-medium text-button-ghost-foreground hover:underline">All contacts</Link>}>
          {(portalUsers.data ?? []).length === 0 ? (
            <p className="text-body-regular text-text-secondary">Nobody from the client can sign in yet.</p>
          ) : (
            <ul className="divide-y divide-separator-border text-body-regular">
              {portalUsers.data!.map((u) => {
                const info = portalEmailOf.get(u.user_id);
                const access = isContactAccess(u.access) ? u.access : "full";
                const others = otherCount.get(u.user_id) ?? 0;
                return (
                  <li key={u.user_id} className="flex items-center justify-between gap-4 py-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/contacts/${u.user_id}`} className="text-body-medium text-text-primary hover:underline">{u.full_name}</Link>
                        {u.position ? <span className="text-text-secondary">{u.position}</span> : null}
                        <Badge tone={ACCESS_TONE[access]}>{ACCESS_LABEL[access]}</Badge>
                      </p>
                      <p className="text-caption-1-regular text-text-tertiary">
                        <bdi dir="ltr">{info?.email ?? "—"}</bdi>{u.mobile ? <> · <bdi dir="ltr">{u.mobile}</bdi></> : null}{info && !info.last_sign_in_at ? " · has not signed in yet" : ""}
                        {others > 0 ? ` · also sees ${others} other business${others === 1 ? "" : "es"}` : ""}
                      </p>
                    </div>
                    {isOwner && <RemoveClientUserButton clientId={id} userId={u.user_id} />}
                  </li>
                );
              })}
            </ul>
          )}
          {isOwner && <ClientUserForm clientId={id} />}
        </Card>

        <Suspense fallback={<Skeleton rows={3} />}>
          <NotesCard clientId={id} canWrite={canWork} me={{ userId: me.userId, isOwner }} />
        </Suspense>
      </div>
    </>
  );
}

/** On an inactive or archived client: what its portal contacts can still do, and until when. */
function PortalClosingNote({ endsOn }: { endsOn: string }) {
  const ended = endsOn < manilaToday();
  return (
    <div className="mb-6">
      <Notice tone={ended ? "blocked" : "waiting"}>
        {ended
          ? `Portal access for this client's contacts ended on ${showDate(endsOn)}. Reactivate the client to give it back.`
          : `This client's contacts have view-only portal access until ${showDate(endsOn)}, to download their returns and files. After that they lose access. Reactivating gives back their usual access.`}
      </Notice>
    </div>
  );
}
