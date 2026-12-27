/**
 * Expense finder (docs/EXPENSE-FINDER.md): which attached files in a client's own email are
 * invoices or receipts, what to name them, and which are the same invoice twice. Pure rules,
 * no AI and no network: they run in the client's browser, so nothing about an email leaves it.
 */

export type Provider = "google" | "microsoft";

/** One attached file, with only what is needed to list it. The email's text is never read. */
export interface EmailFile {
  provider: Provider;
  messageId: string;
  attachmentId: string;
  /** The email's own Message-ID header, the same in any mailbox program; "" when absent. */
  rfcId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  /** The day it was received, Manila time: YYYY-MM-DD. */
  date: string;
  fileName: string;
  mimeType: string;
  size: number;
  inline: boolean;
}

/** An email that reads like a receipt but has no file to send. */
export interface EmailWithoutFile {
  fromName: string;
  fromEmail: string;
  subject: string;
  date: string;
}

export interface SearchResult {
  files: EmailFile[];
  noFile: EmailWithoutFile[];
  /** True when the mailbox had more matching emails than one search reads. */
  more: boolean;
}

export type Verdict = "invoice" | "unsure" | "no";

const EXT_TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" };
const TYPE_EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };

/** The type to send the file as; null when it is not a photo or a PDF. Many senders label a PDF octet-stream. */
export function fileType(fileName: string, mimeType: string): string | null {
  const m = mimeType.toLowerCase().split(";")[0].trim();
  if (TYPE_EXT[m]) return m;
  if (m === "image/jpg") return "image/jpeg";
  if (m === "" || m === "application/octet-stream" || m === "application/x-pdf") return EXT_TYPES[fileName.toLowerCase().split(".").pop() ?? ""] ?? null;
  return null;
}

/** File names and subjects as plain words: "INV_2026-0012.pdf" → "inv 2026 0012 pdf". */
const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

const INVOICE = / (e ?invoices?|invoices?|inv|receipts?|resibo|official receipt|billing( statement| invoice)?|statement of account|soa|bill|ebill|payment (received|confirmation)) /;
/** Not expenses, or not an invoice yet. */
const NOT_INVOICE = / (quotations?|quote|proposal|pro ?forma|estimate|purchase order|po|resume|cv|curriculum vitae|contract|agreement|brochure|catalogue?|newsletter|webinar|itinerary|boarding pass|minutes|2307|2316|2550q|1701q?|1702q?) /;
/** Private papers: never listed, not even as "not sure". */
const PRIVATE = / (pay ?slips?|payroll|bank statement|statement of savings|credit card|card statement|e ?statement|loan|medical|laboratory|lab results?|diagnosis|prescription|passport|birth certificate|marriage|insurance policy|will and testament|affidavit) /;
const BILLER = /(^|[._-])(billing|invoices?|e?receipts?|payments?|accounting|accounts?receivable|ar|collections?)([._-]|@)/;

export function judge(f: Pick<EmailFile, "fileName" | "mimeType" | "subject" | "fromEmail" | "size" | "inline">): Verdict {
  const type = fileType(f.fileName, f.mimeType);
  if (!type) return "no";
  // Logos and signatures: small or pasted pictures.
  if (type !== "application/pdf" && (f.inline || f.size < 30_000 || /^(image\d*|logo|signature|icon|banner)[\d_.-]*\./i.test(f.fileName))) return "no";
  const name = words(f.fileName);
  const subject = words(f.subject);
  if (PRIVATE.test(name) || PRIVATE.test(subject)) return "no";
  if (NOT_INVOICE.test(name)) return "no";
  if (INVOICE.test(name)) return "invoice";
  if (NOT_INVOICE.test(subject)) return INVOICE.test(subject) ? "unsure" : "no";
  if (INVOICE.test(subject)) return type === "application/pdf" ? "invoice" : "unsure";
  return BILLER.test(f.fromEmail.toLowerCase()) ? "unsure" : "no";
}

/** Emails that read like a receipt, for the "no file attached" list. */
export const looksLikeReceipt = (subject: string) => {
  const s = words(subject);
  return INVOICE.test(s) && !NOT_INVOICE.test(s) && !PRIVATE.test(s);
};

const GENERIC = /^(no ?reply|do ?not ?reply|billing|payments?|accounts?|accounting|invoices?|receipts?|notifications?|info|sales|support|admin|customer (care|service))$/i;

/** The supplier, from the sender: the shown name, else the website's name ("billing@globe.com.ph" → "Globe"). */
export function supplierOf(fromName: string, fromEmail: string): string {
  const shown = fromName.replace(/["<>]/g, "").replace(/\s+(via|from)\s+.*$/i, "").replace(/\b(billing|payments?|invoices?|receipts?|no-?reply|notifications?)\b/gi, " ").replace(/[^\p{L}\p{N}&'. -]/gu, " ").replace(/\s+/g, " ").replace(/^[ .-]+|[ .-]+$/g, "");
  if (shown.length > 1 && !GENERIC.test(shown)) return shown.slice(0, 60);
  const parts = (fromEmail.split("@")[1] ?? "").toLowerCase().split(".").filter((p) => p && !/^(com|net|org|gov|edu|ph|co|io|app|www|mail|email|e|billing|notifications?)$/.test(p));
  const host = parts.at(-1) ?? "";
  return host ? host[0].toUpperCase() + host.slice(1) : "Unknown supplier";
}

/** The invoice number, from the file name, then the subject; null when neither shows one. */
export function invoiceNumberOf(fileName: string, subject: string): string | null {
  const stem = fileName.replace(/\.[a-z0-9]{2,5}$/i, "");
  const labelled = /(?:invoice|inv|receipt|billing|bill|soa|o\.?r|s\.?i)[\s_#.:-]*(?:no|number|num)?[\s_#.:-]*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{3,29})(?![A-Z0-9])/i;
  const isDate = (v: string) => /^(19|20)\d{2}-?(0[1-9]|1[0-2])(-?[0-3]\d)?$/.test(v);
  for (const text of [stem, subject]) {
    const m = labelled.exec(text);
    if (m && !isDate(m[1])) return m[1].toUpperCase();
  }
  return /^\d{6,20}$/.test(stem) && !isDate(stem) ? stem : null;
}

/** The name the receipt is filed under: "2026-12-05 Globe Telecom 8841207.pdf". */
export function newName(f: Pick<EmailFile, "fromName" | "fromEmail" | "subject" | "date" | "fileName" | "mimeType">): string {
  const ext = TYPE_EXT[fileType(f.fileName, f.mimeType) ?? ""] ?? "pdf";
  const number = invoiceNumberOf(f.fileName, f.subject);
  return `${[f.date, supplierOf(f.fromName, f.fromEmail), number].filter(Boolean).join(" ").slice(0, 110)}.${ext}`;
}

/** A name the client typed, made safe and kept on the file's own type. */
export function tidyName(typed: string, original: string): string {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(original)?.[1].toLowerCase() ?? "pdf";
  const stem = typed.replace(new RegExp(`\\.${ext}$`, "i"), "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  return stem ? `${stem.slice(0, 110)}.${ext}` : original;
}

const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";

/** Drops the same invoice met twice (one invoice sent to two addresses, or a reminder with it attached again). Keeps the earliest. */
export function withoutRepeats(files: EmailFile[]): EmailFile[] {
  const seen = new Set<string>();
  return [...files]
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((f) => {
      const number = invoiceNumberOf(f.fileName, f.subject);
      const keys = [`${domainOf(f.fromEmail)}|${f.fileName.toLowerCase()}|${f.size}`, ...(number ? [`${domainOf(f.fromEmail)}|#${number}`] : [])];
      const repeat = keys.some((k) => seen.has(k));
      for (const k of keys) seen.add(k);
      return !repeat;
    });
}

/** What the finder shows: the invoices, the ones it is not sure of, and nothing else. */
export function sortFound(files: EmailFile[]): { invoices: EmailFile[]; unsure: EmailFile[] } {
  const judged = files.map((f) => [f, judge(f)] as const).filter(([, v]) => v !== "no");
  const keep = withoutRepeats(judged.map(([f]) => f));
  const verdict = new Map(judged);
  return { invoices: keep.filter((f) => verdict.get(f) === "invoice"), unsure: keep.filter((f) => verdict.get(f) === "unsure") };
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (data: BufferSource) => hex(await crypto.subtle.digest("SHA-256", data));

/** The fingerprint that marks a file as sent. Only sent files' fingerprints are ever stored. */
export const emailKey = (f: Pick<EmailFile, "rfcId" | "provider" | "messageId" | "fileName" | "size">) =>
  sha256(new TextEncoder().encode(`${f.rfcId.toLowerCase() || `${f.provider}:${f.messageId}`}|${f.fileName}|${f.size}`));

const manila = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
/** A moment as its Manila day, YYYY-MM-DD. */
export const manilaDay = (at: Date) => manila.format(at);

/** "Name <a@b.com>" → name and address. */
export function parseFrom(header: string): { name: string; email: string } {
  const m = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(header);
  return m ? { name: m[1].replace(/^"|"$/g, "").trim(), email: m[2].trim() } : { name: "", email: header.trim() };
}
