import { describe, expect, it, vi } from "vitest";
import { geminiBatch, ocrRequest } from "./gemini";

vi.mock("server-only", () => ({}));
const { batchKey, chunkBySize, matchReplies } = await import("./batch");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const input = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/jpeg", docTypeHint: "Purchase or expense receipt" };

describe("geminiBatch", () => {
  it("sends inline requests as Google's SDK does, each with its document's key", async () => {
    const fetch = vi.fn(async () => json({ name: "batches/abc123", metadata: { state: "BATCH_STATE_PENDING" } }));
    const { parts, schema } = ocrRequest("single", input);
    const name = await geminiBatch({ apiKey: "k", model: "m1", fetch }).submit("tallo-ocr", [{ key: "doc-1", parts, schema }]);
    expect(name).toBe("batches/abc123");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/m1:batchGenerateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k");
    const body = JSON.parse(init.body as string);
    expect(body.batch.displayName).toBe("tallo-ocr");
    const req = body.batch.inputConfig.requests.requests[0];
    expect(req.metadata).toEqual({ key: "doc-1" });
    expect(req.request.contents[0].parts[1].inline_data).toEqual({ mime_type: "image/jpeg", data: "AQID" });
    expect(req.request.generationConfig).toMatchObject({ responseMimeType: "application/json", mediaResolution: "MEDIA_RESOLUTION_HIGH", temperature: 0 });
  });

  it("reads each reply by its key once the batch has succeeded", async () => {
    const text = (o: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] });
    const fetch = vi.fn(async () =>
      json({
        name: "batches/abc123",
        metadata: {
          state: "BATCH_STATE_SUCCEEDED",
          output: {
            inlinedResponses: {
              inlinedResponses: [
                { response: text({ fields: { total: "5" }, confidence: {} }), metadata: { key: "doc-2" } },
                { error: { message: "image unreadable" }, metadata: { key: "doc-1" } },
                { response: { candidates: [{ content: { parts: [{ text: "nope" }] } }] }, metadata: { key: "doc-3" } },
              ],
            },
          },
        },
      }),
    );
    const r = await geminiBatch({ apiKey: "k", fetch }).get("batches/abc123");
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("https://generativelanguage.googleapis.com/v1beta/batches/abc123");
    expect(r.state).toBe("succeeded");
    expect(r.items).toEqual([
      { key: "doc-2", json: { fields: { total: "5" }, confidence: {} } },
      { key: "doc-1", error: "image unreadable" },
      { key: "doc-3", error: "Gemini did not return JSON" },
    ]);
  });

  it("reports running, failed, expired and cancelled batches without replies", async () => {
    const state = async (s: string) => (await geminiBatch({ apiKey: "k", fetch: vi.fn(async () => json({ metadata: { state: s } })) }).get("batches/x")).state;
    expect(await state("BATCH_STATE_RUNNING")).toBe("running");
    expect(await state("BATCH_STATE_PENDING")).toBe("pending");
    expect(await state("BATCH_STATE_FAILED")).toBe("failed");
    expect(await state("BATCH_STATE_EXPIRED")).toBe("failed");
    expect(await state("BATCH_STATE_CANCELLED")).toBe("failed");
    await expect(geminiBatch({ apiKey: "k" }).get("models/evil")).rejects.toThrow(/Not a batch name/);
  });

  it("reports a refused batch", async () => {
    await expect(geminiBatch({ apiKey: "k", fetch: vi.fn(async () => json({ error: "quota" }, 429)) }).submit("x", [])).rejects.toThrow(/busy/);
  });
});

describe("chunkBySize", () => {
  it("keeps each batch under the size limit and sets apart a file too big for any batch", () => {
    const items = [{ k: "a", bytes: 6 }, { k: "b", bytes: 6 }, { k: "c", bytes: 20 }, { k: "d", bytes: 3 }, { k: "e", bytes: 10 }];
    const { chunks, tooBig } = chunkBySize(items, 10);
    expect(chunks.map((c) => c.map((i) => i.k))).toEqual([["a"], ["b", "d"], ["e"]]);
    expect(tooBig.map((i) => i.k)).toEqual(["c"]);
  });
});

describe("matchReplies: a reply is saved only to its own client's document", () => {
  const MOLO = "client-molo";
  const JARO = "client-jaro";
  const waiting = [
    { document_id: "doc-1", client_id: MOLO, kind: "single" as const },
    { document_id: "doc-2", client_id: JARO, kind: "single" as const },
    { document_id: "doc-3", client_id: MOLO, kind: "many" as const },
  ];
  const reply = (client: string, doc: string, total: string) => ({ key: batchKey(client, doc), json: { total } });

  it("pairs replies by their client-and-document tag, whatever order Google returns them in", () => {
    const { apply, retry, rejected } = matchReplies(waiting, [reply(MOLO, "doc-3", "300"), reply(MOLO, "doc-1", "100"), reply(JARO, "doc-2", "200")]);
    expect(apply).toEqual([
      { document_id: "doc-1", kind: "single", json: { total: "100" } },
      { document_id: "doc-2", kind: "single", json: { total: "200" } },
      { document_id: "doc-3", kind: "many", json: { total: "300" } },
    ]);
    expect(retry).toEqual([]);
    expect(rejected).toEqual([]);
  });

  it("never saves a reply tagged with another client: that document is read again on its own", () => {
    // doc-2 is Jaro's; a reply claiming it for Molo is refused.
    const { apply, retry, rejected } = matchReplies(waiting, [reply(MOLO, "doc-1", "100"), reply(MOLO, "doc-2", "999"), reply(MOLO, "doc-3", "300")]);
    expect(apply.map((a) => a.document_id)).toEqual(["doc-1", "doc-3"]);
    expect(retry).toEqual(["doc-2"]);
    expect(rejected).toEqual([batchKey(MOLO, "doc-2")]);
  });

  it("ignores replies for documents not in this batch, and reads again any document with no reply, an error or two replies", () => {
    const { apply, retry, rejected } = matchReplies(waiting, [
      reply(JARO, "doc-99", "1"),
      { key: batchKey(MOLO, "doc-1"), error: "image unreadable" },
      reply(JARO, "doc-2", "200"),
      reply(JARO, "doc-2", "201"),
    ]);
    expect(apply).toEqual([]);
    expect(retry).toEqual(["doc-1", "doc-2", "doc-3"]);
    expect(rejected).toEqual([batchKey(JARO, "doc-99"), batchKey(JARO, "doc-2")]);
  });
});
