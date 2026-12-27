/**
 * Outlook and Hotmail (Microsoft Graph), read from the client's own browser with a
 * short-lived token (./sign-in.ts). `$select` leaves out the body and its preview, so the
 * text of an email is never downloaded.
 */
import { looksLikeReceipt, manilaDay, type EmailFile, type SearchResult } from "./classify";
import { MAX_EMAILS } from "./gmail";

const API = "https://graph.microsoft.com/v1.0/me";

export interface GraphMessage {
  id: string;
  subject: string | null;
  receivedDateTime: string;
  hasAttachments: boolean;
  isDraft?: boolean;
  parentFolderId?: string;
  internetMessageId?: string | null;
  from?: { emailAddress?: { name?: string; address?: string } } | null;
}
export interface GraphAttachment {
  "@odata.type"?: string;
  id: string;
  name: string | null;
  contentType: string | null;
  size: number;
  isInline: boolean;
}

const usDate = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}/${day.slice(0, 4)}`;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Graph's $search. Its days are not Manila's, so it looks a day wider and the caller trims. */
export function outlookSearch(from: string, to: string): string {
  return `"(invoice OR receipt OR resibo OR billing OR \\"statement of account\\") AND received>=${usDate(addDays(from, -1))} AND received<=${usDate(addDays(to, 1))}"`;
}

export function outlookFiles(m: GraphMessage, attachments: GraphAttachment[]): EmailFile[] {
  return attachments
    .filter((a) => a.name && (a["@odata.type"] ?? "#microsoft.graph.fileAttachment") === "#microsoft.graph.fileAttachment")
    .map((a) => ({
      provider: "microsoft" as const,
      messageId: m.id,
      attachmentId: a.id,
      rfcId: m.internetMessageId ?? "",
      fromName: m.from?.emailAddress?.name ?? "",
      fromEmail: m.from?.emailAddress?.address ?? "",
      subject: m.subject ?? "",
      date: manilaDay(new Date(m.receivedDateTime)),
      fileName: a.name!,
      mimeType: a.contentType ?? "",
      size: a.size,
      inline: a.isInline,
    }));
}

async function call(token: string, url: string): Promise<Response> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 401) throw new Error("The connection to your email has ended. Connect it again.");
  if (!res.ok) throw new Error(`Outlook could not answer (${res.status}). Please try again.`);
  return res;
}
const json = async <T>(token: string, url: string) => (await (await call(token, url)).json()) as T;

export async function searchOutlook(token: string, from: string, to: string, onProgress: (done: number, total: number) => void): Promise<SearchResult> {
  const sent = await json<{ id: string }>(token, `${API}/mailFolders/sentitems?$select=id`);
  const found: GraphMessage[] = [];
  let url: string | undefined = `${API}/messages?$search=${encodeURIComponent(outlookSearch(from, to))}&$top=100&$select=id,subject,receivedDateTime,hasAttachments,isDraft,parentFolderId,internetMessageId,from`;
  while (url && found.length < MAX_EMAILS) {
    const page: { value: GraphMessage[]; "@odata.nextLink"?: string } = await json(token, url);
    found.push(...page.value);
    // The next page is followed only on Microsoft's own address, since the token goes with it.
    const next: string | undefined = page["@odata.nextLink"];
    url = next?.startsWith("https://graph.microsoft.com/") ? next : undefined;
  }
  const more = Boolean(url) || found.length > MAX_EMAILS;
  const messages = found.slice(0, MAX_EMAILS).filter((m) => {
    const day = manilaDay(new Date(m.receivedDateTime));
    return !m.isDraft && m.parentFolderId !== sent.id && day >= from && day <= to;
  });
  onProgress(0, messages.length);

  const result: SearchResult = { files: [], noFile: [], more };
  for (let i = 0; i < messages.length; i += 4) {
    await Promise.all(
      messages.slice(i, i + 4).map(async (m) => {
        const files = m.hasAttachments
          ? outlookFiles(m, (await json<{ value: GraphAttachment[] }>(token, `${API}/messages/${encodeURIComponent(m.id)}/attachments?$select=id,name,contentType,size,isInline`)).value)
          : [];
        result.files.push(...files);
        if (!files.some((f) => !f.inline) && looksLikeReceipt(m.subject ?? "")) {
          result.noFile.push({ fromName: m.from?.emailAddress?.name ?? "", fromEmail: m.from?.emailAddress?.address ?? "", subject: m.subject ?? "", date: manilaDay(new Date(m.receivedDateTime)) });
        }
      }),
    );
    onProgress(Math.min(i + 4, messages.length), messages.length);
  }
  return result;
}

export async function downloadOutlook(token: string, f: EmailFile): Promise<Uint8Array<ArrayBuffer>> {
  const res = await call(token, `${API}/messages/${encodeURIComponent(f.messageId)}/attachments/${encodeURIComponent(f.attachmentId)}/$value`);
  return new Uint8Array(await res.arrayBuffer());
}
