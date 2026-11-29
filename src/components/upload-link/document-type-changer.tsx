"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Select } from "@/components/ui";
import { DOC_TYPES } from "@/lib/documents/labels";
import { setDocumentTypeAction } from "@/lib/upload-links/actions";
import { LINK_DOC_TYPES, type LinkDocType } from "@/lib/upload-links/shared";
import { cx } from "@/utils/cx";

/**
 * Staff: correct the kind of a document not yet approved (often one sent through an
 * upload link as Other). OCR reads it again with the new kind.
 */
export function DocumentTypeChanger({ documentId, current }: { documentId: string; current: LinkDocType }) {
  const router = useRouter();
  const [value, setValue] = useState<LinkDocType>(current);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="doc_kind" className="text-body-medium text-text-secondary">Kind</label>
      <Select id="doc_kind" value={value} onChange={(e) => setValue(e.target.value as LinkDocType)} className="w-auto">
        {LINK_DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPES[t]}</option>)}
      </Select>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending || value === current}
        onClick={() =>
          start(async () => {
            const r = await setDocumentTypeAction(documentId, value);
            setMsg(r);
            if (r.ok) router.refresh();
          })
        }
      >
        Change kind
      </Button>
      {(msg.ok || msg.error) && (
        <span role="status" className={cx("text-caption-1-regular", msg.error ? "text-text-error-primary" : "text-text-tertiary")}>{msg.error ?? msg.ok}</span>
      )}
    </div>
  );
}
