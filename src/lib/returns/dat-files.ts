/**
 * The DAT files a worksheet offers at the top of its page, beside the eBIRForms file
 * (Owner, 25 December 2026): the monthly lists whose layout was compared with files the
 * BIR's validation module accepted. The QAP and the 1604-C / 1604-E alphalists stay under
 * Attachments until theirs match.
 */
const TOP_KINDS = /^(sls|slp|sawt)_dat_/;

export function topDatFiles<T extends { kind: string }>(attachments: T[]): T[] {
  return attachments.filter((a) => TOP_KINDS.test(a.kind));
}
