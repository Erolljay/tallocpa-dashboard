import Link from "next/link";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { showMonth } from "@/lib/documents/labels";
import { supabaseServer } from "@/lib/supabase/server";
import { LOW_CONFIDENCE } from "@/lib/ocr/fields";
import { Z_AMOUNTS, type ZReading } from "@/lib/z-reading/fields";
import { ZoomPreview } from "./zoom-preview";
import { ZReadingForm } from "./z-reading-form";

/**
 * A POS Z-reading (migration 20270113000004): OCR's draft beside the photo; staff who
 * keep the books confirm the machine, the day (or month) and the figures. A control
 * document only: it is never booked; the sales register is checked against it.
 */
export async function ZReadingDocument({ doc, canAct, via }: { via: string; doc: { id: string; client_id: string; period: string; file_name: string; mime_type: string; status: string; clients: unknown }; canAct: boolean }) {
  const client = doc.clients as { name: string } | null;
  const supabase = await supabaseServer();
  const [{ data: z }, { data: machines }] = await Promise.all([
    supabase.from("z_readings").select("*").eq("document_id", doc.id).maybeSingle(),
    supabase.from("client_pos_machines").select("id, min, branch, z_frequency, active").eq("client_id", doc.client_id).order("min"),
  ]);
  const reading = (z?.reading ?? null) as ZReading | null;
  const unsure = reading ? Object.entries(reading.confidence ?? {}).filter(([, c]) => (c as number) < LOW_CONFIDENCE).map(([k]) => k) : [];
  const confirmed = z?.status === "confirmed";
  const str = (v: unknown) => (v == null ? "" : String(v));
  const isPdf = doc.mime_type === "application/pdf";
  return (
    <>
      <PageHeader
        title={`Z-reading · ${z?.period_start ? (z.report_kind === "monthly" ? showMonth(z.period_start) : z.period_start) : showMonth(doc.period)}`}
        description={<span><Link href={`/app/clients/${doc.client_id}`} className="text-button-ghost-foreground hover:underline">{client?.name}</Link> · {via}</span>}
        actions={confirmed ? <Badge tone="done">Confirmed</Badge> : z ? <Badge tone="waiting">Read: check and confirm</Badge> : <Badge tone="neutral">Not read yet</Badge>}
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title={doc.file_name} className="xl:sticky xl:top-4 xl:self-start">
          {isPdf ? <iframe src={`/files/${doc.id}`} title={doc.file_name} className="h-[70vh] w-full rounded-lg border border-separator-border" /> : <ZoomPreview src={`/files/${doc.id}`} alt="Z-reading sent by the client" />}
          <a href={`/files/${doc.id}`} target="_blank" rel="noopener" className="mt-2 inline-block text-body-regular text-button-ghost-foreground hover:underline">Open full size</a>
        </Card>
        <Card title="Figures">
          {!z && <p className="mb-4 text-body-regular text-text-secondary">OCR has not read this Z-reading yet (it needs the OCR key). Type the figures from the photo.</p>}
          {confirmed && <div className="mb-4"><Notice tone="done">Confirmed. Correct a figure and confirm again if needed.</Notice></div>}
          <ZReadingForm
            documentId={doc.id}
            machines={(machines ?? []).filter((m) => m.active || m.id === z?.machine_id)}
            minRead={z?.min_read ?? null}
            unsure={unsure}
            editable={canAct}
            initial={{
              machine_id: str(z?.machine_id),
              report_kind: (z?.report_kind as "daily" | "monthly") ?? "daily",
              period_start: str(z?.period_start),
              z_counter: str(z?.z_counter),
              amounts: Object.fromEntries(Z_AMOUNTS.map((a) => [a.key, str((z as Record<string, unknown> | null)?.[a.key])])),
            }}
          />
        </Card>
      </div>
    </>
  );
}
