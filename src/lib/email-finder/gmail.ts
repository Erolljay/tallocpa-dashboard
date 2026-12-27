/**
 * Gmail, read from the client's own browser with a short-lived token (./sign-in.ts). The
 * calls go straight from the browser to Google; the app's server is not in between.
 *
 * `fields` names what Google may send back: headers, file names and sizes. It leaves out
 * the parts' `data` and the `snippet`, so the text of an email is never downloaded.
 */
import { manilaDay, parseFrom, type EmailFile, type SearchResult, looksLikeReceipt } from "./classify";

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
/** Emails read in one search. */
export const MAX_EMAILS = 200;

const PART = "partId,mimeType,filename,headers(name,value),body(attachmentId,size)";
const FIELDS = `id,internalDate,payload(${PART},parts(${PART},parts(${PART},parts(${PART},parts(${PART})))))`;

interface Part {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { attachmentId?: string; size?: number };
  parts?: Part[];
}
export interface GmailMessage {
  id: string;
  internalDate: string;
  payload?: Part;
}

const startOfDay = (day: string) => Math.floor(Date.parse(`${day}T00:00:00+08:00`) / 1000);

/** The Gmail search: only emails that name an invoice or receipt, received from `from` to `to` (Manila days, inclusive). */
export function gmailQuery(from: string, to: string): string {
  return `after:${startOfDay(from)} before:${startOfDay(to) + 86_400} -in:sent -in:drafts -in:chats {invoice receipt resibo billing "statement of account" "e-invoice" filename:invoice filename:receipt filename:soa}`;
}

const header = (p: Part | undefined, name: string) => p?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";

/** The attached files of one message. */
export function gmailFiles(m: GmailMessage): EmailFile[] {
  const from = parseFrom(header(m.payload, "from"));
  const base = {
    provider: "google" as const,
    messageId: m.id,
    rfcId: header(m.payload, "message-id"),
    fromName: from.name,
    fromEmail: from.email,
    subject: header(m.payload, "subject"),
    date: manilaDay(new Date(Number(m.internalDate))),
  };
  const out: EmailFile[] = [];
  const walk = (p: Part | undefined) => {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) {
      out.push({ ...base, attachmentId: p.body.attachmentId, fileName: p.filename, mimeType: p.mimeType ?? "", size: p.body.size ?? 0, inline: /^\s*inline/i.test(header(p, "content-disposition")) });
    }
    p.parts?.forEach(walk);
  };
  walk(m.payload);
  return out;
}

async function get<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 401) throw new Error("The connection to your email has ended. Connect it again.");
  if (!res.ok) throw new Error(`Gmail could not answer (${res.status}). Please try again.`);
  return (await res.json()) as T;
}

export async function searchGmail(token: string, from: string, to: string, onProgress: (done: number, total: number) => void): Promise<SearchResult> {
  const ids: string[] = [];
  let page: string | undefined;
  do {
    const list = await get<{ messages?: { id: string }[]; nextPageToken?: string }>(
      token,
      `/messages?maxResults=100&fields=messages(id),nextPageToken&q=${encodeURIComponent(gmailQuery(from, to))}${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
    );
    ids.push(...(list.messages ?? []).map((m) => m.id));
    page = list.nextPageToken;
  } while (page && ids.length < MAX_EMAILS);
  const more = Boolean(page) || ids.length > MAX_EMAILS;
  ids.length = Math.min(ids.length, MAX_EMAILS);
  onProgress(0, ids.length);

  const result: SearchResult = { files: [], noFile: [], more };
  for (let i = 0; i < ids.length; i += 8) {
    const batch = await Promise.all(ids.slice(i, i + 8).map((id) => get<GmailMessage>(token, `/messages/${encodeURIComponent(id)}?format=full&fields=${encodeURIComponent(FIELDS)}`)));
    for (const m of batch) {
      const files = gmailFiles(m);
      result.files.push(...files);
      const subject = header(m.payload, "subject");
      if (!files.some((f) => !f.inline) && looksLikeReceipt(subject)) {
        const f = parseFrom(header(m.payload, "from"));
        result.noFile.push({ fromName: f.name, fromEmail: f.email, subject, date: manilaDay(new Date(Number(m.internalDate))) });
      }
    }
    onProgress(Math.min(i + 8, ids.length), ids.length);
  }
  return result;
}

export async function downloadGmail(token: string, f: EmailFile): Promise<Uint8Array<ArrayBuffer>> {
  const a = await get<{ data?: string }>(token, `/messages/${encodeURIComponent(f.messageId)}/attachments/${encodeURIComponent(f.attachmentId)}`);
  const raw = atob((a.data ?? "").replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
