"use client";

import { createClient } from "@supabase/supabase-js";
import { RiEyeLine, RiGoogleFill, RiMailSendLine, RiMicrosoftFill } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Card, Field, Input, Notice, Select } from "@/components/ui";
import { finishUpload } from "@/lib/documents/actions";
import { showMonth } from "@/lib/documents/labels";
import { startEmailUpload } from "@/lib/email-finder/actions";
import { emailKey, fileType, newName, sha256, sortFound, supplierOf, tidyName, type EmailFile, type EmailWithoutFile, type Provider } from "@/lib/email-finder/classify";
import { downloadGmail, searchGmail } from "@/lib/email-finder/gmail";
import { downloadOutlook, searchOutlook } from "@/lib/email-finder/outlook";
import { searchRange } from "@/lib/email-finder/range";
import { connectGoogle, connectMicrosoft, loadGoogle, type MailConnection } from "@/lib/email-finder/sign-in";
import { showDate } from "@/lib/filings/labels";

export interface FinderClient {
  id: string;
  name: string;
  months: string[];
  month: string;
  /** Fingerprints of the files already sent. */
  sent: string[];
}

interface Row {
  key: string;
  file: EmailFile;
  name: string;
  sure: boolean;
  ticked: boolean;
  state: "found" | "sending" | "sent" | "failed";
  error?: string;
}

const MAIL: Record<Provider, string> = { google: "Gmail", microsoft: "Outlook" };
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Everything here happens on the client's own device. The mailbox's permission stays in
 * `connection` (memory only): no action or address of ours is ever given it. An invoice
 * reaches Tallo CPA only through send().
 */
export function EmailFinder({ clients, today, google, microsoft }: { clients: FinderClient[]; today: string; google: string | null; microsoft: string | null }) {
  const router = useRouter();
  const [clientId, setClientId] = useState(clients[0].id);
  const client = clients.find((c) => c.id === clientId) ?? clients[0];
  const [month, setMonth] = useState(client.month);
  const [connected, setConnected] = useState<Provider | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [noFile, setNoFile] = useState<EmailWithoutFile[]>([]);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<{ key: string; url: string; pdf: boolean } | null>(null);
  const connection = useRef<MailConnection | null>(null);
  const files = useRef(new Map<string, File>());

  // Google's window opens only straight from the tap, so its script is loaded before it.
  useEffect(() => {
    if (google) loadGoogle().catch(() => {});
  }, [google]);
  // Leaving the page ends the permission.
  useEffect(() => () => connection.current?.end(), []);

  const patch = (key: string, p: Partial<Row>) => setRows((cur) => cur?.map((r) => (r.key === key ? { ...r, ...p } : r)) ?? null);
  const clear = () => {
    setRows(null);
    setNoFile([]);
    setMore(false);
    setError(null);
    if (open) URL.revokeObjectURL(open.url);
    setOpen(null);
  };

  async function connect(provider: Provider) {
    setError(null);
    setBusy(`Waiting for ${MAIL[provider]}…`);
    try {
      connection.current = provider === "google" ? await connectGoogle(google!) : await connectMicrosoft(microsoft!);
      setConnected(provider);
      await search();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  function disconnect() {
    connection.current?.end();
    connection.current = null;
    files.current.clear();
    setConnected(null);
    clear();
  }

  async function search() {
    const c = connection.current;
    if (!c) return;
    clear();
    setBusy("Looking for invoices…");
    try {
      const { from, to } = searchRange(month, today);
      const progress = (done: number, total: number) => setBusy(`Looking for invoices: ${done} of ${total} emails…`);
      const found = c.provider === "google" ? await searchGmail(c.token, from, to, progress) : await searchOutlook(c.token, from, to, progress);
      const { invoices, unsure } = sortFound(found.files);
      const sent = new Set(client.sent);
      const list = await Promise.all(
        [...invoices.map((file) => ({ file, sure: true })), ...unsure.map((file) => ({ file, sure: false }))].map(async ({ file, sure }): Promise<Row> => {
          const key = await emailKey(file);
          const done = sent.has(key);
          return { key, file, name: newName(file), sure, state: done ? "sent" : "found", ticked: sure && !done && file.date.slice(0, 7) === month.slice(0, 7) };
        }),
      );
      setRows(list);
      setNoFile(found.noFile);
      setMore(found.more);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  /** The file itself, fetched from the mailbox to this device only when it is opened or sent. */
  async function fetchFile(row: Row): Promise<File> {
    const had = files.current.get(row.key);
    if (had) return had;
    const c = connection.current;
    if (!c) throw new Error("Connect your email again.");
    const bytes = await (c.provider === "google" ? downloadGmail : downloadOutlook)(c.token, row.file);
    if (bytes.length === 0) throw new Error("The file is empty.");
    const file = new File([bytes], row.file.fileName, { type: fileType(row.file.fileName, row.file.mimeType) ?? "application/pdf" });
    files.current.set(row.key, file);
    return file;
  }

  async function view(row: Row) {
    if (open) URL.revokeObjectURL(open.url);
    if (open?.key === row.key) return setOpen(null);
    try {
      const file = await fetchFile(row);
      setOpen({ key: row.key, url: URL.createObjectURL(file), pdf: file.type === "application/pdf" });
    } catch (e) {
      patch(row.key, { error: (e as Error).message });
    }
  }

  async function send() {
    const picked = (rows ?? []).filter((r) => r.ticked && r.state !== "sent");
    const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from("documents");
    for (const [n, row] of picked.entries()) {
      setBusy(`Sending ${n + 1} of ${picked.length}…`);
      patch(row.key, { state: "sending", error: undefined });
      try {
        const file = await fetchFile(row);
        if (file.size > MAX_BYTES) throw new Error("This file is over 20 MB.");
        const started = await startEmailUpload({ clientId, month, fileName: tidyName(row.name, newName(row.file)), mimeType: file.type, size: file.size, emailKey: row.key, fileHash: await sha256(await file.arrayBuffer()) });
        if ("error" in started) throw new Error(started.error);
        const { error: failed } = await storage.uploadToSignedUrl(started.path, started.token, file, { contentType: file.type });
        if (failed) throw new Error(failed.message);
        const done = await finishUpload(started.documentId);
        if ("error" in done) throw new Error(done.error);
        patch(row.key, { state: "sent", ticked: false });
      } catch (e) {
        patch(row.key, { state: "failed", error: (e as Error).message });
      }
    }
    setBusy(null);
    router.refresh();
  }

  const chosen = (rows ?? []).filter((r) => r.ticked && r.state !== "sent").length;
  const line = (row: Row) => (
    <li key={row.key} className="py-3">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5 shrink-0 accent-accent-600"
          aria-label={`Send ${row.name}`}
          checked={row.ticked}
          disabled={Boolean(busy) || row.state === "sent"}
          onChange={(e) => patch(row.key, { ticked: e.target.checked })}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="flex flex-wrap items-center gap-2 text-body-medium text-text-primary">
            {supplierOf(row.file.fromName, row.file.fromEmail)}
            {row.state === "sent" && <Badge tone="done">Sent</Badge>}
            {row.state === "sending" && <Badge tone="progress">Sending</Badge>}
            {row.state !== "sent" && row.file.date.slice(0, 7) !== month.slice(0, 7) && <Badge tone="waiting">Received after {showMonth(month)}</Badge>}
          </p>
          <p className="text-caption-1-regular break-words text-text-secondary">{showDate(row.file.date)} · {row.file.subject || "No subject"}</p>
          {row.state === "sent" ? null : (
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="File name" className="max-w-md min-w-0 flex-1" value={row.name} disabled={Boolean(busy)} onChange={(e) => patch(row.key, { name: e.target.value })} />
              <Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => view(row)}>
                <RiEyeLine aria-hidden className="size-4" /> {open?.key === row.key ? "Close" : "Open"}
              </Button>
            </div>
          )}
          {row.error && <p className="text-caption-1-regular text-text-error-primary">{row.error}</p>}
          {open?.key === row.key &&
            (open.pdf ? (
              <iframe title={row.name} src={open.url} className="h-96 w-full rounded-xl border border-separator-border" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- a file on this device, not a page asset
              <img alt={row.name} src={open.url} className="max-h-96 rounded-xl border border-separator-border" />
            ))}
        </div>
      </div>
    </li>
  );
  const sure = (rows ?? []).filter((r) => r.sure);
  const unsure = (rows ?? []).filter((r) => !r.sure);

  return (
    <>
      <Card title={connected ? `Connected to ${MAIL[connected]}` : "Connect your email"} actions={connected ? <Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={disconnect}>Disconnect</Button> : undefined}>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {clients.length > 1 && (
            <Field label="Business" htmlFor="ef_client">
              <Select id="ef_client" value={clientId} disabled={Boolean(busy)} onChange={(e) => { setClientId(e.target.value); setMonth(clients.find((c) => c.id === e.target.value)!.month); clear(); }}>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Invoices for the month of" htmlFor="ef_month">
            <Select id="ef_month" value={month} disabled={Boolean(busy)} onChange={(e) => { setMonth(e.target.value); clear(); }}>
              {client.months.map((m) => <option key={m} value={m}>{showMonth(m)}</option>)}
            </Select>
          </Field>
        </div>
        {!connected && (
          <>
            <ul className="mb-4 list-disc space-y-1 ps-5 text-body-regular text-text-secondary">
              <li>The search runs here, on your own device. Tallo CPA never receives your password or the permission to your mailbox.</li>
              <li>{google && microsoft ? "Google and Microsoft have" : google ? "Google has" : "Microsoft has"} no permission for invoices only, so the permission you see will say it can read all your email. This page asks only for emails that mention an invoice or a receipt, and only for the sender, subject, date and file names. It does not download what the emails say.</li>
              <li>Nothing is sent until you choose the files and press Send. We never see the rest.</li>
              <li>The connection ends when you leave this page, and after about an hour at most.</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              {google && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => connect("google")}><RiGoogleFill aria-hidden className="size-5" /> Connect Gmail</Button>}
              {microsoft && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => connect("microsoft")}><RiMicrosoftFill aria-hidden className="size-5" /> Connect Outlook</Button>}
            </div>
            <p className="mt-3 text-caption-1-regular text-text-tertiary">Another email service? Save the invoices and send them on the Upload page.</p>
          </>
        )}
        {connected && !rows && !busy && <Button onClick={() => search()}>Find invoices</Button>}
        {busy && <p role="status" className="text-body-regular text-text-secondary">{busy}</p>}
        {error && <div className="mt-3"><Notice tone="blocked">{error}</Notice></div>}
      </Card>

      {rows && (
        <Card title={sure.length ? `${sure.length} invoice${sure.length === 1 ? "" : "s"} found` : "No invoices found"}>
          {more && <div className="mb-3"><Notice>You have many matching emails, so only the 200 newest were searched. Some invoices may be missing here.</Notice></div>}
          {rows.length === 0 && <p className="text-body-regular text-text-secondary">No email with an invoice or receipt attached was received for {showMonth(month)}. Try another month, or send the files on the Upload page.</p>}
          <ul className="divide-y divide-separator-border">{sure.map(line)}</ul>
          {unsure.length > 0 && (
            <>
              <h3 className="mt-5 text-headline-medium text-text-primary">Not sure about these</h3>
              <p className="text-caption-1-regular text-text-secondary">Open them, and tick the ones that are invoices for the business.</p>
              <ul className="divide-y divide-separator-border">{unsure.map(line)}</ul>
            </>
          )}
          {rows.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-separator-border pt-4">
              <Button disabled={Boolean(busy) || chosen === 0} onClick={send}>
                <RiMailSendLine aria-hidden className="size-5" /> Send {chosen} to Tallo CPA
              </Button>
              <span className="text-caption-1-regular text-text-secondary">Files not ticked stay in your email. Leave out anything personal.</span>
            </div>
          )}
        </Card>
      )}

      {noFile.length > 0 && (
        <Card title="Receipts with no file attached">
          <p className="mb-2 text-body-regular text-text-secondary">These emails read like receipts but have no file to send. Open the email yourself, save it as a PDF or download the invoice from the supplier, then send it on the Upload page.</p>
          <ul className="divide-y divide-separator-border text-body-regular">
            {noFile.map((m, i) => (
              <li key={i} className="py-2">
                <span className="text-text-primary">{supplierOf(m.fromName, m.fromEmail)}</span>
                <span className="block text-caption-1-regular text-text-secondary">{showDate(m.date)} · {m.subject}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
