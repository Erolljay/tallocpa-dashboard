import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { AddIndustryForm, IndustryRowForm } from "./forms";

export default function IndustriesPage() {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/settings" className="text-button-ghost-foreground hover:underline">Settings</Link>
      </p>
      <PageHeader
        title="Industries"
        description="The list a client's industry is chosen from, on the client's Brief, each with its Industry Playbook. A client may have several; one with none shows as Not yet classified. Industry changes no filing, deadline or tax figure, and the client portal never shows it."
      />
      <Suspense fallback={<Skeleton rows={5} />}>
        <Industries />
      </Suspense>
    </>
  );
}

async function Industries() {
  await requireOwner();
  const supabase = await supabaseServer();
  const [{ data: industries }, { data: tagged }, { data: suggested }, { data: approved }] = await Promise.all([
    supabase.from("industries").select("id, name, active").order("active", { ascending: false }).order("sort_order").order("name"),
    supabase.from("client_industries").select("industry_id"),
    supabase.from("industry_benchmark_lines").select("industry_id"),
    supabase.from("industry_playbook_sections").select("industry_id").not("approved_version", "is", null),
  ]);
  const count = (rows: { industry_id: string }[] | null, id: string) => (rows ?? []).filter((r) => r.industry_id === id).length;
  return (
    <div className="space-y-6">
      <Card title="Add an industry">
        <AddIndustryForm />
      </Card>
      <Card title="Industries">
        <ul className="flex flex-col divide-y divide-separator-border">
          {((industries ?? []) as { id: string; name: string; active: boolean }[]).map((i) => (
            <li key={i.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <p className="flex flex-wrap items-center gap-2 text-body-medium text-text-primary">
                {i.name}
                {!i.active && <Badge>Not offered</Badge>}
                <span className="text-caption-1-regular text-text-tertiary">
                  {count(tagged, i.id)} client{count(tagged, i.id) === 1 ? "" : "s"} · {count(suggested, i.id)} suggested benchmark line{count(suggested, i.id) === 1 ? "" : "s"} ·{" "}
                  {count(approved, i.id)} of 6 playbook sections approved
                </span>
                <Link href={`/app/settings/industries/${i.id}/playbook`} className="ms-auto text-body-regular text-button-ghost-foreground hover:underline">Playbook</Link>
              </p>
              <IndustryRowForm industry={i} />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-caption-1-regular text-text-tertiary">
          An industry no longer offered stays on the clients that have it; staff cannot choose it for others. Industries are never deleted.
        </p>
      </Card>
    </div>
  );
}
