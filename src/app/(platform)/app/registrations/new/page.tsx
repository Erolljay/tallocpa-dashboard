import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button, Card, Field, PageHeader, Select, Skeleton } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import type { Branch } from "@/lib/branches";
import type { TaxpayerType } from "@/lib/clients/obligations";
import { dtiRenewalDue } from "@/lib/registration/steps";
import { supabaseServer } from "@/lib/supabase/server";
import type { ClientCaseKind } from "../actions";
import { ClientCaseForm, LoaNote, NewRegistrationForm } from "../forms";
import { manilaDate } from "@/lib/registration/slip";

const clientCase: Record<ClientCaseKind, { title: string; description: string }> = {
  renewal: { title: "Annual renewal", description: "barangay, fire, sanitary and mayor's permits, and the DTI business name when due." },
  bir_update: { title: "BIR update / SEC amendment", description: "change of address or RDO, tax types, name or line of business (Form 1905), and SEC amendments such as primary purpose, capital stock, directors or fiscal year, with the DTI/SEC and City Hall changes that go with them." },
  branch: { title: "New branch", description: "the branch's barangay clearance and mayor's permit, and BIR registration with a branch code, COR, books and invoices." },
  sec_filing: { title: "SEC annual filings", description: "the General Information Sheet and annual financial statements through eFAST." },
  certificate: { title: "BIR certificate or clearance", description: "e.g. a tax clearance: the application, requirements, fees and the BIR's release." },
  employer: { title: "Employer registration", description: "SSS, PhilHealth and Pag-IBIG employer registration and the first employees reported." },
  closure: { title: "Close the business", description: "barangay and City Hall retirement, BIR cancellation, DTI or SEC, and the employer numbers." },
  ad_hoc: { title: "Ad hoc job", description: "agreed-upon procedures, CAS implementation, systems implementation or AI automation: the engagement letter, the work, the report or turnover, and the client's acceptance." },
};

/**
 * /app/registrations/new — a new business; ?client=…&kind=renewal|bir_update|branch|sec_filing|certificate|employer|closure|ad_hoc
 * — a case for an existing client; ?kind=ad_hoc without a client — choose the client first.
 */
export default function NewRegistrationPage(props: PageProps<"/app/registrations/new">) {
  return (
    <Suspense fallback={<><PageHeader title="New registration" /><Skeleton rows={8} /></>}>
      <OwnerOnly searchParams={props.searchParams} />
    </Suspense>
  );
}

async function OwnerOnly({ searchParams }: Pick<PageProps<"/app/registrations/new">, "searchParams">) {
  await requireOwner();
  const { client: clientId, kind } = await searchParams;
  const supabase = await supabaseServer();

  if (kind === "ad_hoc" && typeof clientId !== "string") {
    const { data: clients } = await supabase.from("clients").select("id, code, name").in("status", ["active", "onboarding"]).order("name");
    return (
      <>
        <PageHeader title={clientCase.ad_hoc.title} description={`Choose the client: ${clientCase.ad_hoc.description}`} />
        <Card title="The client">
          <form method="get" action="/app/registrations/new" className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <input type="hidden" name="kind" value="ad_hoc" />
            <Field label="Client" htmlFor="client">
              <Select id="client" name="client" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </Select>
            </Field>
            <Button type="submit">Continue</Button>
          </form>
          <div className="mt-4 border-t border-separator-border pt-4"><LoaNote /></div>
        </Card>
      </>
    );
  }

  if (typeof clientId === "string" && typeof kind === "string" && kind in clientCase) {
    const k = kind as ClientCaseKind;
    const { data: client } = await supabase.from("clients").select("id, name, taxpayer_type").eq("id", clientId).maybeSingle();
    if (!client) notFound();
    if (k === "sec_filing" && client.taxpayer_type === "individual") notFound();
    const today = manilaDate(new Date());
    // From October on, the renewal being prepared is next year's.
    const year = Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 10 ? 1 : 0);
    const { data: dti } = await supabase
      .from("registration_steps")
      .select("done_on, registration_cases!inner(client_id, kind)")
      .eq("registration_cases.client_id", clientId)
      .eq("registration_cases.kind", "new_business")
      .eq("code", "dti_business_name")
      .eq("status", "done")
      .maybeSingle();
    // The client's city from its latest case: permits are handled only in Iloilo City.
    const { data: last } = await supabase
      .from("registration_cases")
      .select("lgu")
      .eq("client_id", clientId)
      .not("lgu", "is", null)
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return (
      <>
        <PageHeader title={clientCase[k].title} description={`${client.name}: ${clientCase[k].description}`} />
        <ClientCaseForm clientId={client.id} taxpayerType={client.taxpayer_type as TaxpayerType} kind={k} year={year} dtiDue={dtiRenewalDue(dti?.done_on ?? null, year)} city={(last?.lgu as string | null) ?? null} />
      </>
    );
  }

  const [{ data: staff }, { data: branches }] = await Promise.all([
    supabase.from("staff_profiles").select("user_id, full_name, role, branch_id").eq("active", true).order("full_name"),
    supabase.from("branches").select("id, code, name, address, active").order("name"),
  ]);
  return (
    <>
      <PageHeader title="New registration" description="Register a new business: DTI or SEC, barangay, City Hall, BIR, and SSS, PhilHealth and Pag-IBIG." />
      <NewRegistrationForm staff={staff ?? []} branches={(branches ?? []) as Branch[]} />
    </>
  );
}
