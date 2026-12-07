"use client";

import { createClient } from "@supabase/supabase-js";
import { RiDeleteBinLine, RiFileUploadLine } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { AlertDialog } from "@/components/base/modal/modal";
import { finishUpload, startReplacement, withdrawReturnedDocument } from "@/lib/documents/actions";
import { shrinkImage } from "@/lib/documents/shrink";
import { cx } from "@/utils/cx";

const SHEETS = ".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";
/** Some browsers send spreadsheets without a type: take it from the extension. */
const typeFromName = (name: string) =>
  ({ xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", csv: "text/csv" })[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/**
 * Replace file and Delete, beside Reply, on a document we returned (migration
 * 20270124000002_portal_withdraw_returned.sql). The new file goes through the usual upload:
 * registered (as a replacement), sent straight to storage, then confirmed, which withdraws
 * the returned one. Delete withdraws it after a confirmation. Either way Tallo keeps the
 * returned file on record; it leaves this list and the staff Inbox.
 */
export function ReturnedActions({ documentId, payroll }: { documentId: string; payroll: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy?: string; error?: string }>({});
  const [confirming, setConfirming] = useState(false);

  async function replace(list: FileList | null) {
    const picked = list?.[0];
    if (!picked) return;
    setState({ busy: "Sending the new file…" });
    try {
      const file = await shrinkImage(picked);
      const mimeType = file.type || typeFromName(file.name);
      const started = await startReplacement({ documentId, fileName: file.name || `photo-${Date.now()}.jpg`, mimeType, size: file.size });
      if ("error" in started) throw new Error(started.error);
      const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      }).storage.from("documents");
      const { error } = await storage.uploadToSignedUrl(started.path, started.token, file, { contentType: mimeType });
      if (error) throw new Error(error.message);
      const done = await finishUpload(started.documentId);
      if ("error" in done) throw new Error(done.error);
      setState({});
      router.refresh();
    } catch (e) {
      setState({ error: (e as Error).message });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    const r = await withdrawReturnedDocument(documentId);
    if ("error" in r) {
      setState({ error: r.error });
      // Keeps the dialog open; the error shows beside the buttons once it closes.
      throw new Error(r.error);
    }
    setState({});
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="small" leadingIcon={RiFileUploadLine} disabled={Boolean(state.busy)} onClick={() => input.current?.click()}>
          Replace file
        </Button>
        <Button variant="secondary" size="small" leadingIcon={RiDeleteBinLine} disabled={Boolean(state.busy)} onClick={() => setConfirming(true)}>
          Delete
        </Button>
        <input
          ref={input}
          type="file"
          accept={payroll ? `image/*,application/pdf,${SHEETS}` : "image/*,application/pdf"}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => replace(e.target.files)}
        />
      </div>
      {(state.busy || state.error) && (
        <p role="status" className={cx("text-caption-1-regular", state.error ? "text-text-error-primary" : "text-text-secondary")}>
          {state.error ?? state.busy}
        </p>
      )}
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Delete this file?"
        description="Tallo CPA will no longer see it."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        onConfirm={remove}
      />
    </div>
  );
}
