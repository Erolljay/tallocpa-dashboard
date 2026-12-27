import Link from "next/link";
import { Suspense } from "react";
import { PrintButton } from "@/components/bir/print-button";
import { Certificate } from "@/components/training/certificate";
import { Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { supabaseServer } from "@/lib/supabase/server";
import { loadTraining } from "@/lib/training/load";
import { tracksLabel } from "@/lib/training/progress";
import { ClaimCertificate } from "./claim";

export default function TrainingCertificatePage() {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <MyCertificate />
    </Suspense>
  );
}

/** The congratulations screen at the end of the training, with the certificate to print or save as PDF. */
async function MyCertificate() {
  const { me, status } = await loadTraining();
  const supabase = await supabaseServer();
  const { data: rows } = await supabase
    .from("training_certificates")
    .select("id, number, full_name, tracks, title, body, issued_at")
    .eq("user_id", me.userId)
    .order("issued_at", { ascending: false });
  const certificates = (rows ?? []) as { id: string; number: string; full_name: string; tracks: string[]; title: string; body: string; issued_at: string }[];
  // A person who took another track later has one certificate per set of tracks.
  const current = certificates.some((c) => c.tracks.length === status.tracks.length && c.tracks.every((t) => status.tracks.includes(t)));
  const done = status.finished || certificates.length > 0;
  return (
    <>
      <p className="mb-3 text-body-regular print:hidden"><Link href="/app/training" className="text-button-ghost-foreground hover:underline">Training</Link></p>
      <div className="print:hidden">
        <PageHeader
          title={done ? `Congratulations, ${me.staff.fullName.split(" ")[0]}!` : "Your certificate"}
          description={done ? "You finished your training. The lessons stay open to you whenever you need them." : "It is ready once you pass every module of your training."}
          actions={certificates.length > 0 && <PrintButton />}
        />
      </div>
      <div className="flex flex-col gap-6">
        {!done && <Card><LinkButton href="/app/training">Back to your training</LinkButton></Card>}
        {status.finished && !current && me.staff.role !== "owner" && (status.certificate_ready ? <Card><ClaimCertificate /></Card> : <Notice>Your certificate comes once the Owner approves its wording. Your result is saved.</Notice>)}
        {certificates.map((c) => (
          <Certificate key={c.id} name={c.full_name} title={c.title} text={c.body} track={tracksLabel(c.tracks)} number={c.number} issuedAt={c.issued_at} />
        ))}
      </div>
    </>
  );
}
