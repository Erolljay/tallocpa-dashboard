"use client";

import { createClient } from "@supabase/supabase-js";
import { RiCameraLine, RiCheckboxCircleLine, RiErrorWarningLine, RiFileUploadLine, RiLoader4Line } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";
import { Field, Input, Select } from "@/components/ui";
import { MONTH_GROUP_HINT, MONTH_GROUP_NOTE, type MonthGroup } from "@/lib/documents/cutoff";
import { showMonth } from "@/lib/documents/labels";
import { shrinkImage } from "@/lib/documents/shrink";
import { finishLinkUpload, startLinkUpload } from "@/lib/upload-links/public-actions";
import { LINK_DOC_TYPES, LINK_TYPE_LABELS, type LinkDocType } from "@/lib/upload-links/shared";
import { cx } from "@/utils/cx";

type Item = { key: string; name: string; state: "waiting" | "sending" | "done" | "failed"; error?: string };

/** The sender's name, remembered on this phone only (a convenience; the page works without it). */
const SENDER_KEY = "tallo-upload-sender";
const remembered = () => {
  try {
    return window.localStorage.getItem(SENDER_KEY) ?? "";
  } catch {
    return "";
  }
};
const remember = (name: string) => {
  try {
    window.localStorage.setItem(SENDER_KEY, name);
  } catch {
    // Private window or blocked storage: they type it again next time.
  }
};

/**
 * The upload link's page: choose photos or PDFs, and they are sent. Everything else is
 * optional (who is sending, what it is, which month): staff sort the rest in review.
 *
 * `openMonth` is the month the database files in when none is sent. In the quarterly close
 * the page also gets the months of the open quarter (`monthGroups` says why a month is
 * outside it), the month to start on, and a line naming the quarter and its cutoff.
 */
export function LinkUpload({
  token,
  clientName,
  openMonth,
  months,
  defaultMonth = openMonth,
  monthGroups,
  quarterNote,
}: {
  token: string;
  clientName: string;
  openMonth: string;
  months: string[];
  defaultMonth?: string;
  monthGroups?: Record<string, MonthGroup>;
  quarterNote?: string;
}) {
  const [docType, setDocType] = useState<LinkDocType | "">("");
  const [month, setMonth] = useState(defaultMonth);
  const monthHint = monthGroups ? MONTH_GROUP_HINT[monthGroups[month] ?? "open"] : null;
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const senderInput = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  // Fill in the remembered name after the page loads (the server cannot know it).
  useEffect(() => {
    if (senderInput.current && !senderInput.current.value) senderInput.current.value = remembered();
  }, []);

  const set = (key: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const sent = items.filter((i) => i.state === "done").length;

  function send(list: FileList | null) {
    if (!list || list.length === 0) return;
    const picked = Array.from(list);
    queue.current = queue.current.then(() => upload(picked));
  }

  async function upload(picked: File[]) {
    const batch = picked.map((f, n) => ({ key: `${Date.now()}-${n}-${f.name}`, name: f.name || "Photo", state: "waiting" as const }));
    setItems((cur) => [...batch, ...cur]);
    setBusy(true);
    const sender = (senderInput.current?.value ?? "").trim();
    if (sender) remember(sender);
    const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    }).storage.from("documents");

    for (let n = 0; n < picked.length; n++) {
      const key = batch[n].key;
      set(key, { state: "sending" });
      try {
        const file = await shrinkImage(picked[n]);
        const started = await startLinkUpload({
          token,
          docType: docType || null,
          month: month === openMonth ? null : month,
          sender,
          fileName: file.name || `photo-${Date.now()}.jpg`,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
        });
        if ("error" in started) throw new Error(started.error);
        const { error } = await storage.uploadToSignedUrl(started.path, started.token, file, { contentType: file.type });
        if (error) throw new Error(error.message);
        const done = await finishLinkUpload({ token, documentId: started.documentId });
        if ("error" in done) throw new Error(done.error);
        set(key, { state: "done" });
      } catch (e) {
        set(key, { state: "failed", error: (e as Error).message });
      }
    }
    setBusy(false);
    if (camera.current) camera.current.value = "";
    if (files.current) files.current.value = "";
  }

  return (
    <section className="space-y-5 rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6">
      <div>
        <p className="text-caption-1-semibold text-text-tertiary">Send documents to Tallo CPA</p>
        <h1 className="mt-1 text-title-2-medium text-text-primary">{clientName}</h1>
        <p className="mt-2 text-body-regular text-text-secondary">Receipts, invoices, 2307s, BIR forms: take a photo or choose files. They go straight to your accountant.</p>
      </div>

      <div className="grid gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => camera.current?.click()}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-accent-600 px-4 py-3 text-headline-medium text-text-white outline-none hover:bg-accent-700 focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:opacity-60"
        >
          <RiCameraLine aria-hidden className="size-5" /> Take a photo
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => files.current?.click()}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3 text-headline-medium text-text-primary outline-none hover:bg-background-tertiary-default focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:opacity-60"
        >
          <RiFileUploadLine aria-hidden className="size-5" /> Choose photos or PDFs
        </button>
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => send(e.target.files)} />
        <input ref={files} type="file" accept="image/*,application/pdf" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => send(e.target.files)} />
      </div>

      {items.length > 0 && (
        <div className="space-y-2">
          {sent > 0 && !busy && (
            <p role="status" className="text-body-medium text-status-lime-text">
              {sent} file{sent === 1 ? "" : "s"} sent. Salamat! You can send more anytime.
            </p>
          )}
          <ul className="divide-y divide-separator-border rounded-xl border border-separator-border text-body-regular" aria-live="polite">
            {items.map((i) => (
              <li key={i.key} className="flex items-start gap-3 px-3 py-2">
                {i.state === "done" ? (
                  <RiCheckboxCircleLine aria-hidden className="mt-0.5 size-4 shrink-0 text-status-lime-text" />
                ) : i.state === "failed" ? (
                  <RiErrorWarningLine aria-hidden className="mt-0.5 size-4 shrink-0 text-text-error-primary" />
                ) : (
                  <RiLoader4Line aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-text-tertiary" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-text-primary">{i.name}</p>
                  <p className={cx("text-caption-1-regular", i.state === "failed" ? "text-text-error-primary" : "text-text-tertiary")}>
                    {i.state === "done" ? "Sent" : i.state === "failed" ? i.error : i.state === "sending" ? "Sending…" : "Waiting"}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="group rounded-xl border border-separator-border">
        <summary className="cursor-pointer list-none rounded-xl px-4 py-3 text-body-medium text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
          Add details <span className="text-text-tertiary">(optional)</span>
        </summary>
        <div className="grid gap-4 px-4 pb-4">
          <Field label="Your name" hint="Remembered on this phone." htmlFor="link_sender">
            <Input ref={senderInput} id="link_sender" defaultValue="" maxLength={80} autoComplete="name" />
          </Field>
          <Field label="What are you sending?" htmlFor="link_type">
            <Select id="link_type" value={docType} onChange={(e) => setDocType(e.target.value as LinkDocType | "")}>
              <option value="">Not sure: Tallo CPA will sort it</option>
              {LINK_DOC_TYPES.map((t) => <option key={t} value={t}>{LINK_TYPE_LABELS[t]}</option>)}
            </Select>
          </Field>
          <Field label="For the month of" hint={quarterNote} htmlFor="link_month">
            <Select id="link_month" value={month} onChange={(e) => setMonth(e.target.value)}>
              {months.map((m) => {
                const note = monthGroups ? MONTH_GROUP_NOTE[monthGroups[m] ?? "open"] : m === openMonth ? "now open" : null;
                return <option key={m} value={m}>{showMonth(m)}{note ? ` (${note})` : ""}</option>;
              })}
            </Select>
            {monthHint && <p role="status" className="text-caption-1-regular text-text-tertiary">{monthHint}</p>}
          </Field>
        </div>
      </details>

      <p className="text-caption-1-regular text-text-tertiary">This link only sends files to Tallo CPA. It does not show any of your records.</p>
    </section>
  );
}
