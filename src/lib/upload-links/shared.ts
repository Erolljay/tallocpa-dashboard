/** Upload links (migration 20270112000001): what the upload page and its actions share. */
import type { DocType } from "@/lib/documents/labels";

/** A link's token: 64 hex characters. */
export const isLinkToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{64}$/.test(t);

/** What a sender may say a file is. Nothing chosen means Not sure (filed as Other). */
export const LINK_DOC_TYPES = ["sales_invoice", "purchase_receipt", "bir_2307_received", "bir_2307_issued", "cor", "other"] as const satisfies readonly DocType[];
export type LinkDocType = (typeof LINK_DOC_TYPES)[number];

/** Short labels for the buttons on a phone. */
export const LINK_TYPE_LABELS: Record<LinkDocType, string> = {
  sales_invoice: "Sales invoice / OR",
  purchase_receipt: "Expense or purchase receipt",
  bir_2307_received: "2307 from a customer",
  bir_2307_issued: "2307 we issued",
  cor: "BIR COR (2303)",
  other: "Something else",
};

/** The note staff pin in the client's group chat, before the link. */
export const pinMessage = (clientName: string) =>
  `📎 ${clientName}: send your receipts, invoices and BIR forms to Tallo CPA here. Tap the link, choose the photos or PDFs, then Send. No sign-in needed.`;
