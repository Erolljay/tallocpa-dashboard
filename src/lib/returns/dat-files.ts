/**
 * The DAT files and Excel lists a worksheet offers at the top of its page, beside the eBIRForms file
 * (Owner, 25 December 2026): the monthly SLS, SLP, SAWT and QAP, and the yearly alphalists
 * of the 1604-C and 1604-E. Their layouts were compared with files the BIR's validation
 * module accepted. The Excel lists (SLS, SLP, QAP, SAWT) are for looking at the same rows.
 */
const TOP_KINDS = /^((sls|slp|sawt|qap)_(dat_|xlsx$)|alphalist_dat$)/;

export function topDatFiles<T extends { kind: string }>(attachments: T[]): T[] {
  return attachments.filter((a) => TOP_KINDS.test(a.kind));
}
