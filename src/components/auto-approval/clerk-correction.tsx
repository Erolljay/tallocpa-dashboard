import { Notice } from "@/components/ui";
import { correctionWords, type ClerkCorrectionRow } from "@/lib/documents/auto-approve";
import type { supabaseServer } from "@/lib/supabase/server";
import { CorrectionReason } from "./forms";

/** On a booked document whose account or VAT category staff changed from the Document Clerk's: what changed, and why. Nothing when they agreed. */
export async function ClerkCorrection({ supabase, documentId, canAct }: { supabase: Awaited<ReturnType<typeof supabaseServer>>; documentId: string; canAct: boolean }) {
  const { data } = await supabase.rpc("clerk_corrections", { p_document: documentId });
  const c = ((data ?? []) as ClerkCorrectionRow[])[0];
  if (!c) return null;
  const w = correctionWords(c);
  return (
    <Notice tone="waiting">
      <p>The Document Clerk suggested {w.suggested}. Staff booked {w.chosen}.</p>
      {canAct ? <CorrectionReason documentId={documentId} why={c.why} /> : c.why && <p className="mt-1">Why: {c.why}</p>}
    </Notice>
  );
}
