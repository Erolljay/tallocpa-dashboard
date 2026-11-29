import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, zipStore } from "./zip";

/** Reads a stored ZIP back through its central directory, checking each local header and CRC. */
function readZip(zip: Uint8Array): { path: string; text: string }[] {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  let at = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: { path: string; text: string }[] = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(zip.subarray(at + 46, at + 46 + nameLen));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    expect(v.getUint16(local + 8, true)).toBe(0); // stored
    expect(v.getUint32(local + 14, true)).toBe(crc);
    const localName = v.getUint16(local + 26, true);
    const data = zip.subarray(local + 30 + localName, local + 30 + localName + size);
    expect(crc32(data)).toBe(crc);
    out.push({ path: name, text: dec.decode(data) });
    at += 46 + nameLen;
  }
  return out;
}

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe("zipStore", () => {
  const files = [
    { path: "Firm Wiki/Home.md", data: "# Home\n\n[[Deadlines/1601-C]]\n" },
    { path: "Firm Wiki/Deadlines/1601-C.md", data: "Ñ ₱ — UTF-8 text\n" },
    { path: "Firm Wiki/empty.md", data: "" },
  ];

  it("round-trips names and contents with valid headers and CRCs", () => {
    const zip = zipStore(files, new Date(Date.UTC(2026, 10, 29, 9, 30, 0)));
    expect(readZip(zip)).toEqual(files.map((f) => ({ path: f.path, text: f.data })));
  });

  it("refuses duplicate and unsafe paths", () => {
    expect(() => zipStore([files[0], files[0]])).toThrow(/Duplicate/);
    expect(() => zipStore([{ path: "../evil.md", data: "" }])).toThrow(/Unsafe/);
    expect(() => zipStore([{ path: "/abs.md", data: "" }])).toThrow(/Unsafe/);
    expect(() => zipStore([{ path: "a\\b.md", data: "" }])).toThrow(/Unsafe/);
  });

  const hasUnzip = spawnSync("unzip", ["-v"]).status === 0;
  it.skipIf(!hasUnzip)("passes `unzip -t`", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "zip-test-"));
    try {
      const file = path.join(dir, "vault.zip");
      writeFileSync(file, zipStore(files));
      const r = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain("No errors detected");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
