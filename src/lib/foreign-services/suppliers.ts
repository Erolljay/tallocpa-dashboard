/**
 * Foreign suppliers of digital services that Philippine clients commonly buy from. A name
 * found here only asks staff to enter the pesos before the invoice is approved: an invoice
 * in dollars would otherwise be booked as pesos. It decides nothing about the VAT.
 */
const NAMES =
  /\b(google|youtube|meta platforms|facebook|instagram|microsoft|linkedin|github|openai|chatgpt|anthropic|claude|zoom|canva|adobe|amazon web services|aws|apple services|apple distribution|dropbox|slack|atlassian|trello|notion labs|figma|shopify|mailchimp|intuit|quickbooks|xero|hubspot|salesforce|zendesk|spotify|netflix|tiktok|bytedance|wix|squarespace|godaddy|namecheap|cloudflare|vercel|supabase|digitalocean|hostinger|grammarly|elevenlabs|semrush|calendly|asana|monday\.com|docusign|twilio|resend|airbnb|booking\.com|agoda|upwork|fiverr)\b/i;
/** The same names on a local company are pesos: "Microsoft Philippines, Inc.". */
const LOCAL = /\b(philippines|phils?|pilipinas)\b/i;

export function isForeignSupplier(name: string | null | undefined): boolean {
  const n = name ?? "";
  return NAMES.test(n) && !LOCAL.test(n);
}
