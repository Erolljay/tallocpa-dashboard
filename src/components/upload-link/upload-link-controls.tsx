"use client";

import { RiCheckLine, RiLinkM, RiLinkUnlinkM, RiMessage2Line, RiRefreshLine } from "@remixicon/react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { uploadLinkAction, uploadLinkOffAction } from "@/lib/upload-links/actions";
import { pinMessage } from "@/lib/upload-links/shared";
import { cx } from "@/utils/cx";

/**
 * Staff (Owner or assigned): the client's upload link, to pin in its Viber or Messenger
 * group. "Copy message" adds the pinned note. "New link" stops the old one (it reached
 * someone it should not); "Turn off" stops uploads by link altogether.
 */
export function UploadLinkControls({ clientId, clientName, initialPath }: { clientId: string; clientName: string; initialPath: string | null }) {
  const [path, setPath] = useState(initialPath);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const [pending, start] = useTransition();
  const url = path && typeof window !== "undefined" ? `${window.location.origin}${path}` : null;

  function copy(what: "link" | "message", renew = false) {
    setError(null);
    start(async () => {
      let p = renew ? null : path;
      if (!p) {
        const r = await uploadLinkAction(clientId, renew);
        if (r.error || !r.path) {
          setError(r.error ?? "Could not make the link.");
          return;
        }
        p = r.path;
        setPath(p);
      }
      const full = `${window.location.origin}${p}`;
      try {
        await navigator.clipboard.writeText(what === "link" ? full : `${pinMessage(clientName)}\n\n${full}`);
        setCopied(what);
        setTimeout(() => setCopied(null), 2000);
      } catch {
        setError("Copy did not work here. Select the link below and copy it.");
      }
    });
  }

  function off() {
    if (!window.confirm("Turn off the upload link? It stops working in every group it was pinned in.")) return;
    setError(null);
    start(async () => {
      const r = await uploadLinkOffAction(clientId);
      if (r.error) setError(r.error);
      else setPath(null);
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => copy("message")}>
          {copied === "message" ? <RiCheckLine aria-hidden className="size-4" /> : <RiMessage2Line aria-hidden className="size-4" />}
          {copied === "message" ? "Message copied" : "Copy message to pin"}
        </Button>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => copy("link")}>
          {copied === "link" ? <RiCheckLine aria-hidden className="size-4" /> : <RiLinkM aria-hidden className="size-4" />}
          {copied === "link" ? "Link copied" : path ? "Copy link" : "Make link"}
        </Button>
        {path && (
          <>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => copy("link", true)}>
              <RiRefreshLine aria-hidden className="size-4" /> New link
            </Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={off}>
              <RiLinkUnlinkM aria-hidden className="size-4" /> Turn off
            </Button>
          </>
        )}
      </div>
      <p role="status" aria-live="polite" className={cx("text-caption-1-regular", error ? "text-text-error-primary" : "text-text-tertiary")}>
        {error ?? (url ? <span dir="ltr" className="break-all font-mono">{url}</span> : pending ? "Making the link…" : "No link yet.")}
      </p>
    </div>
  );
}
