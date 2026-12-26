import Link from "next/link";
import { Suspense } from "react";
import { Certificate } from "@/components/training/certificate";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { manilaToday } from "@/lib/filings/run";
import { showDate } from "@/lib/filings/labels";
import { supabaseServer } from "@/lib/supabase/server";
import { isTrack, tracksLabel } from "@/lib/training/progress";
import { CertificateForm, PersonForm, SettingsForm } from "./forms";

export default function ManageTrainingPage() {
  return (
    <>
      <p className="mb-3 text-body-regular"><Link href="/app/training" className="text-button-ghost-foreground hover:underline">Training</Link></p>
      <PageHeader title="Manage training" description="Open the training, decide if it comes before work, approve the certificate, and see how each person is doing. A new staff member starts on the lessons of their role with nothing to set up." />
      <Suspense fallback={<Skeleton rows={8} />}>
        <Manage />
      </Suspense>
    </>
  );
}

interface PersonRow {
  user_id: string;
  tracks: string[] | null;
  finish_by: string | null;
  let_through_at: string | null;
  let_through_reason: string | null;
}

async function Manage() {
  await requireOwner();
  const supabase = await supabaseServer();
  const [{ data: settings }, { data: staff }, { data: people }, { data: modules }, { data: attempts }, { data: certificates }] = await Promise.all([
    supabase.from("training_settings").select("open_to_staff, require_training, one_training_for_all, pass_mark, certificate_title, certificate_text, certificate_approved_at").maybeSingle(),
    supabase.from("staff_profiles").select("user_id, full_name, role").eq("active", true).neq("role", "owner").order("full_name"),
    supabase.from("training_people").select("user_id, tracks, finish_by, let_through_at, let_through_reason"),
    supabase.from("training_modules").select("id, tracks").eq("active", true),
    supabase.from("training_attempts").select("user_id, module_id").eq("passed", true).limit(5000),
    supabase.from("training_certificates").select("user_id, number"),
  ]);
  if (!settings) return <Notice tone="blocked">The training settings could not be loaded.</Notice>;
  const today = manilaToday();
  const personOf = new Map(((people ?? []) as PersonRow[]).map((p) => [p.user_id, p]));
  const list = (modules ?? []) as { id: string; tracks: string[] }[];
  const rows = (staff ?? []).map((s) => {
    const p = personOf.get(s.user_id);
    const byRole = s.role === "reviewer" ? ["reviewer"] : ["staff"];
    // The same rule as private.training_tracks().
    const tracks = settings.one_training_for_all ? ["staff", "reviewer", "admin"] : (p?.tracks ?? byRole);
    const required = list.filter((m) => m.tracks.includes("all") || m.tracks.some((t) => tracks.includes(t)));
    const passed = new Set((attempts ?? []).filter((a) => a.user_id === s.user_id).map((a) => a.module_id as string));
    const done = required.filter((m) => passed.has(m.id)).length;
    const finished = required.length > 0 && done === required.length;
    const held = settings.require_training && settings.open_to_staff && !finished && required.length > 0 && !p?.let_through_at && (!p?.finish_by || p.finish_by < today);
    return { ...s, p, tracks, total: required.length, done, finished, held, certificate: (certificates ?? []).filter((c) => c.user_id === s.user_id).map((c) => c.number as string) };
  });

  return (
    <div className="flex flex-col gap-6">
      {list.length === 0 && <Notice>No lessons are loaded yet, so nothing can be opened or required.</Notice>}
      <Card title="Settings">
        <SettingsForm open={settings.open_to_staff} require={settings.require_training} oneForAll={settings.one_training_for_all} passMark={settings.pass_mark} />
      </Card>
      <Card title={`People (${rows.length})`}>
        {rows.length === 0 ? (
          <p className="text-body-regular text-text-secondary">No staff yet. Add them on the <Link href="/app/staff" className="text-button-ghost-foreground hover:underline">Staff</Link> page.</p>
        ) : (
          <ul className="divide-y divide-separator-border">
            {rows.map((r) => (
              <li key={r.user_id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-body-medium text-text-primary">{r.full_name}</p>
                    <p className="text-caption-1-regular text-text-tertiary">
                      {tracksLabel(r.tracks)} · {r.done} of {r.total} modules passed{r.p?.finish_by && !r.finished ? ` · finish by ${showDate(r.p.finish_by)}` : ""}{r.certificate.length ? ` · certificate ${r.certificate.join(", ")}` : ""}
                    </p>
                    {r.p?.let_through_reason && <p className="text-caption-1-regular text-text-tertiary">Let through: {r.p.let_through_reason}</p>}
                  </div>
                  {r.finished ? <Badge tone="done">Finished</Badge> : r.held ? <Badge tone="blocked">Training first</Badge> : r.p?.let_through_at ? <Badge tone="waiting">Let through</Badge> : r.done > 0 ? <Badge tone="progress">In progress</Badge> : <Badge>Not started</Badge>}
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-body-regular text-button-ghost-foreground">Change</summary>
                  <PersonForm userId={r.user_id} name={r.full_name} tracks={(r.p?.tracks ?? []).filter(isTrack)} finishBy={r.p?.finish_by ?? null} reason={r.p?.let_through_reason ?? null} oneForAll={settings.one_training_for_all} />
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Certificate" actions={settings.certificate_approved_at ? <Badge tone="done">Approved</Badge> : <Badge tone="waiting">Waiting for your approval</Badge>}>
        <CertificateForm title={settings.certificate_title} text={settings.certificate_text} />
      </Card>
      <Certificate sample name="Sample Name" title={settings.certificate_title} text={settings.certificate_text} track="Staff" number="Sample" issuedAt={`${today}T00:00:00+08:00`} />
    </div>
  );
}
