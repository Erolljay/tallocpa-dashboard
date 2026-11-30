import { LIMITS } from "./minutes";

/** The OCR reply for uploaded minutes: the transcribed text, trimmed to what a meeting keeps. Throws on the wrong shape. */
export function parseTranscript(json: unknown): string {
  const t = (json as { text?: unknown } | null)?.text;
  if (typeof t !== "string") throw new Error("The reading has no text");
  return t.replace(/\r\n?/g, "\n").trim().slice(0, LIMITS.sourceText);
}
