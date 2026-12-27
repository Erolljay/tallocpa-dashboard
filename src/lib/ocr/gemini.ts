/**
 * Gemini as the OCR provider (spec §3.5, Q9). Paid-tier API key only (the free
 * tier may use data for training). High media resolution for handwritten
 * receipts; the reply is constrained to a JSON schema and then validated.
 */
import { parseMany, type OcrManyOutput } from "./bundle";
import { OCR_DOC_TYPES, OCR_READ_FIELDS, normalizeFields, ocrOutputSchema, type OcrOutput } from "./fields";
import type { OcrInput, OcrProvider } from "./provider";

/** Default model; set GEMINI_MODEL to compare Flash and Pro (open item O4). */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

const PROMPT = `You read Philippine business documents for an accounting firm: sales invoices and official receipts, purchase and expense receipts, BIR Form 2307 (Certificate of Creditable Tax Withheld at Source) and BIR Form 2303 (Certificate of Registration). Many are handwritten or photographed on a phone.

Return every field you can read; use null for a field that is not on the document or that you cannot read. Never guess.
- doc_type: one of ${OCR_DOC_TYPES.join(", ")} ("bir_2307" for Form 2307).
- date: the document date copied EXACTLY as printed or written (for example "11/27/2026", "11-27-26" or "Nov. 27, 2026"); do not reorder, convert or complete it, and never take the year from today's date. Philippine invoices print dates month first (MM/DD/YYYY). Read each digit of the year carefully.
- number: the invoice / receipt / serial number as printed.
- atp_date: on an invoice or receipt, the "Date Issued" in the printer's box at the foot (beside the BIR ATP / Authority to Print number, the printer's name and the approved serial range), copied EXACTLY as printed like date. It is when the pad was printed, not the document date: never copy one into the other. Null if there is no printer's box.
- party_name, party_tin, party_address: the OTHER party — the seller on a purchase receipt, the buyer/customer on a sales invoice, the payor (withholding agent) on a 2307.
- party_kind: "individual" when the other party is a natural person (a sole proprietor, a professional, a person buying or selling in their own name), "non_individual" for a corporation, partnership, cooperative or other entity. A sole proprietor's business is still "individual": its BIR registered name is the owner's name (often printed as "JUAN S. DELA CRUZ - Prop." under the trade name).
- party_last_name, party_first_name, party_middle_name: for an individual only, the person's name split as the BIR lists want it. Keep a compound surname together ("Dela Cruz", "De los Santos"); put Jr./Sr./III with the first name; give the middle name or initial as printed, null if none. For a sole proprietor this is the owner's name, while party_name keeps what is printed as the business name. Null for a non-individual.
- vatable, vat_exempt, zero_rated, vat, total: amounts in pesos as plain numbers, no currency sign or commas.
- atc and withholding: on a 2307, the ATC code and the tax withheld. On a sales invoice, official receipt or purchase receipt, only if it prints income tax withheld ("Less: Withholding Tax", "EWT", "CWT", "2307"): the peso amount withheld, and the ATC only if it is printed (two letters and three digits, e.g. WC158). Never work either out from a rate, and never put VAT withheld here. total stays the amount before this deduction.
- discount: on a sales invoice, the senior citizen or PWD discount deducted (the "Less: SC/PWD discount" line), as a plain number; null if none.
- vat_withheld: on a sales invoice or OR, VAT withheld by a government customer (often "Less: withholding VAT" or 5% final VAT); null if none.
- other_deduction: any other amount deducted from what was received or paid, such as bank or card charges; null if none.
- payment_terms: on an invoice or receipt, "cash" if it is a cash sale / paid in cash (the "Cash" box is ticked or it is an official receipt for payment), "charge" if it is a charge / credit sale on account (the "Charge" box is ticked, or it shows terms such as "30 days"); null if the document does not say.
- items: on an invoice or receipt, what was bought or sold, one item per line of text as "description | amount | goods" or "description | amount | service", with the amount as printed on that line. Labor, repair, rent, hauling and professional work are "service"; parts, materials and merchandise are "goods". At most 30 lines; null if no item can be read.
- seller_non_vat: on a purchase receipt, "yes" only if it prints that the seller is not VAT-registered ("NON-VAT Reg. TIN", or "not valid for claim of input tax"); null if it prints "VAT Reg. TIN" or does not say.
For each field also give your confidence from 0 to 1 that you read it exactly right.`;

const nullableString = { type: "STRING", nullable: true };
const responseSchema = {
  type: "OBJECT",
  properties: {
    fields: { type: "OBJECT", properties: Object.fromEntries(OCR_READ_FIELDS.map((f) => [f.key, nullableString])) },
    confidence: { type: "OBJECT", properties: Object.fromEntries(OCR_READ_FIELDS.map((f) => [f.key, { type: "NUMBER" }])) },
  },
  required: ["fields", "confidence"],
};

/**
 * A file that may bundle several documents (a PDF of many invoices): the same field
 * instructions as PROMPT, for each document found, with where it is.
 */
const MANY_PROMPT = `${PROMPT}

This file may hold more than one separate document: several pages, and a page may hold one or more invoices, receipts or 2307s. Return one entry in "documents" for EACH separate document, in the order they appear, with the fields and confidence above for that document alone:
- page: the page (1 = first page of the file) the document starts on.
- position: where it is on that page when a page holds more than one ("top", "bottom", "left", "right", "1 of 3"…); null when it fills the page.
A document that runs over several pages is one entry, on its first page. Do not return the same document twice (a duplicate copy, a carbon copy or a continuation page is not a new document). Pages with no document (a cover page, a blank page) have no entry.
- page_count: the number of pages in the file.`;

const manyResponseSchema = {
  type: "OBJECT",
  properties: {
    page_count: { type: "INTEGER" },
    documents: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          page: { type: "INTEGER" },
          position: nullableString,
          fields: responseSchema.properties.fields,
          confidence: responseSchema.properties.confidence,
        },
        required: ["page", "fields", "confidence"],
      },
    },
  },
  required: ["page_count", "documents"],
};

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

/** Gemini errors worth trying again: overloaded, rate-limited, or a passing server fault. */
const RETRYABLE = new Set([429, 500, 503, 504]);
/** Waits between tries of one model (ms). */
const BACKOFF = [2000, 6000];
/** Second model to try when the main one stays busy; set GEMINI_FALLBACK_MODEL to change it. */
export const DEFAULT_FALLBACK_MODEL = "gemini-2.5-flash";

class GeminiError extends Error {
  constructor(readonly status: number, body: string) {
    super(status === 503 || status === 429 ? `Gemini is busy right now (${status}); try again later.` : `Gemini ${status}: ${body.slice(0, 300)}`);
  }
}

/** One part of a Gemini request: text, or a file sent inline. */
export type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface GeminiOptions {
  apiKey: string;
  model?: string;
  fallbackModel?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * A JSON-only Gemini call shared by every reader (documents, payroll): the reply
 * is constrained to `schema`; busy errors are retried (2 s, then 6 s) on the main
 * model, then on the fallback model; other errors stop at once. `check` validates
 * the parsed reply and throws if it has the wrong shape (not retried).
 */
export function geminiJson(opts: GeminiOptions) {
  const model = opts.model || DEFAULT_GEMINI_MODEL;
  const fallback = opts.fallbackModel === undefined ? DEFAULT_FALLBACK_MODEL : opts.fallbackModel;
  const models = [model, ...(fallback && fallback !== model ? [fallback] : [])];
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function call<T>(name: string, parts: GeminiPart[], schema: object, highRes: boolean, check: (json: unknown) => T): Promise<T> {
    const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": opts.apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: generationConfig(schema, highRes),
      }),
    });
    if (!res.ok) throw new GeminiError(res.status, await res.text().catch(() => ""));
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("Gemini did not return JSON");
    }
    return check(parsed);
  }

  return {
    model,
    async generate<T>(parts: GeminiPart[], schema: object, check: (json: unknown) => T, { highRes = false }: { highRes?: boolean } = {}): Promise<{ data: T; model: string }> {
      let last: unknown;
      for (const name of models) {
        for (let attempt = 0; attempt <= BACKOFF.length; attempt++) {
          if (attempt > 0) await sleep(BACKOFF[attempt - 1]);
          try {
            return { data: await call(name, parts, schema, highRes, check), model: name };
          } catch (e) {
            last = e;
            if (!(e instanceof GeminiError && RETRYABLE.has(e.status))) throw e;
          }
        }
      }
      throw last;
    },
  };
}

export const inlineFile = (mimeType: string, bytes: Uint8Array): GeminiPart => ({ inline_data: { mime_type: mimeType, data: base64(bytes) } });

/** How a file is read: as one document, or as a list of the documents in it (a bundled PDF). */
export type ReadKind = "single" | "many";

/** The validated reply for one document. Throws on the wrong shape. */
export function checkSingle(parsed: unknown) {
  const out = ocrOutputSchema.safeParse(parsed);
  if (!out.success) throw new Error(`Gemini returned an unexpected shape: ${out.error.issues[0]?.message}`);
  return out.data;
}

/**
 * The parts and reply schema of a reading, shared by the instant call and the nightly
 * batch (lib/ocr/batch.ts), so both ask Gemini exactly the same thing.
 */
export function ocrRequest(kind: ReadKind, input: OcrInput): { parts: GeminiPart[]; schema: object } {
  return kind === "many"
    ? { parts: [{ text: `${MANY_PROMPT}\n\nThe uploader says these are: ${input.docTypeHint}.` }, inlineFile(input.mimeType, input.bytes)], schema: manyResponseSchema }
    : { parts: [{ text: `${PROMPT}\n\nThe uploader says this is: ${input.docTypeHint}.` }, inlineFile(input.mimeType, input.bytes)], schema: responseSchema };
}

/** A reply's JSON turned into what the provider returns. Throws on the wrong shape. */
export function ocrResult(kind: "single", json: unknown, model: string): OcrOutput;
export function ocrResult(kind: "many", json: unknown, model: string): OcrManyOutput;
export function ocrResult(kind: ReadKind, json: unknown, model: string): OcrOutput | OcrManyOutput {
  if (kind === "many") return { ...parseMany(json), model };
  const data = checkSingle(json);
  return { fields: normalizeFields(data.fields), confidence: data.confidence, model };
}

/** The generation settings of every reading: JSON only, high resolution for handwritten receipts. */
export const generationConfig = (schema: object, highRes: boolean) => ({
  temperature: 0,
  responseMimeType: "application/json",
  responseSchema: schema,
  ...(highRes ? { mediaResolution: "MEDIA_RESOLUTION_HIGH" } : {}),
});

export function geminiProvider(opts: GeminiOptions): OcrProvider {
  const gemini = geminiJson(opts);
  return {
    name: "gemini",
    model: gemini.model,
    /**
     * Tries the main model up to three times when Gemini is busy (waiting 2 s, then
     * 6 s), then the fallback model the same way. Other errors stop at once.
     */
    async extract(input: OcrInput): Promise<OcrOutput> {
      const { parts, schema } = ocrRequest("single", input);
      const { data, model } = await gemini.generate(parts, schema, (j) => j, { highRes: true });
      return ocrResult("single", data, model);
    },
    /** Every document in the file, each with its page; same retries and fallback as extract(). */
    async extractMany(input: OcrInput): Promise<OcrManyOutput> {
      const { parts, schema } = ocrRequest("many", input);
      const { data, model } = await gemini.generate(parts, schema, (j) => j, { highRes: true });
      return ocrResult("many", data, model);
    },
  };
}

/** The configured provider, or null when no key is set (uploads still work). */
export function ocrProviderFromEnv(): OcrProvider | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return geminiProvider({ apiKey, model: process.env.GEMINI_MODEL, fallbackModel: process.env.GEMINI_FALLBACK_MODEL });
}

/*
 * Gemini Batch API (about half the price of instant calls; results within 24 hours,
 * usually much sooner). REST shapes as Google's own SDK sends them (@google/genai 3.6):
 *   POST models/{model}:batchGenerateContent
 *        { batch: { displayName, inputConfig: { requests: { requests: [{ request, metadata }] } } } }
 *        → { name: "batches/…", metadata: { state, … } }
 *   GET  batches/{id}
 *        → { name, metadata: { state: "BATCH_STATE_…", output: { inlinedResponses: { inlinedResponses: [{ response | error, metadata }] } } } }
 * Each request carries its own key in metadata, so results are matched by key, not order.
 */
export type BatchState = "pending" | "running" | "succeeded" | "failed";
export interface BatchRequest {
  key: string;
  parts: GeminiPart[];
  schema: object;
}
export type BatchItem = { key: string; json: unknown } | { key: string; error: string };

const BATCH_STATES: Record<string, BatchState> = {
  BATCH_STATE_PENDING: "pending",
  BATCH_STATE_RUNNING: "running",
  BATCH_STATE_SUCCEEDED: "succeeded",
  BATCH_STATE_FAILED: "failed",
  BATCH_STATE_CANCELLED: "failed",
  BATCH_STATE_EXPIRED: "failed",
};

export function geminiBatch(opts: { apiKey: string; model?: string; fetch?: typeof fetch }) {
  const model = opts.model || DEFAULT_GEMINI_MODEL;
  const doFetch = opts.fetch ?? fetch;
  const base = "https://generativelanguage.googleapis.com/v1beta";
  const headers = { "content-type": "application/json", "x-goog-api-key": opts.apiKey };

  return {
    model,
    /** Sends the requests as one batch; returns its name ("batches/…"). */
    async submit(displayName: string, requests: BatchRequest[]): Promise<string> {
      const res = await doFetch(`${base}/models/${encodeURIComponent(model)}:batchGenerateContent`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          batch: {
            displayName,
            inputConfig: {
              requests: {
                requests: requests.map((r) => ({
                  request: { contents: [{ role: "user", parts: r.parts }], generationConfig: generationConfig(r.schema, true) },
                  metadata: { key: r.key },
                })),
              },
            },
          },
        }),
      });
      if (!res.ok) throw new GeminiError(res.status, await res.text().catch(() => ""));
      const json = (await res.json()) as { name?: string };
      if (!json.name || !/^batches\/[^/]+$/.test(json.name)) throw new Error("Gemini did not return a batch name");
      return json.name;
    },
    /** A batch's state and, once it succeeded, each request's reply (parsed JSON) or error. */
    async get(name: string): Promise<{ state: BatchState; raw: string; items: BatchItem[] }> {
      if (!/^batches\/[^/]+$/.test(name)) throw new Error(`Not a batch name: ${name}`);
      const res = await doFetch(`${base}/${name}`, { headers });
      if (!res.ok) throw new GeminiError(res.status, await res.text().catch(() => ""));
      type Inlined = { response?: { candidates?: { content?: { parts?: { text?: string }[] } }[] }; error?: { message?: string }; metadata?: { key?: string } };
      const json = (await res.json()) as {
        metadata?: { state?: string; output?: { inlinedResponses?: { inlinedResponses?: Inlined[] } } };
        response?: { inlinedResponses?: { inlinedResponses?: Inlined[] } };
      };
      const raw = json.metadata?.state ?? "BATCH_STATE_UNSPECIFIED";
      const state = BATCH_STATES[raw] ?? "pending";
      if (state !== "succeeded") return { state, raw, items: [] };
      const list = json.metadata?.output?.inlinedResponses?.inlinedResponses ?? json.response?.inlinedResponses?.inlinedResponses ?? [];
      const items: BatchItem[] = [];
      for (const r of list) {
        const key = r.metadata?.key;
        if (!key) continue;
        if (r.error || !r.response) {
          items.push({ key, error: r.error?.message ?? "No reply" });
          continue;
        }
        const text = r.response.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        try {
          items.push({ key, json: JSON.parse(text) });
        } catch {
          items.push({ key, error: "Gemini did not return JSON" });
        }
      }
      return { state, raw, items };
    },
  };
}

/** The batch client, or null when no key is set. */
export function ocrBatchFromEnv() {
  const apiKey = process.env.GEMINI_API_KEY;
  return apiKey ? geminiBatch({ apiKey, model: process.env.GEMINI_MODEL }) : null;
}
