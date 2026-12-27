import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { emailKey, invoiceNumberOf, judge, looksLikeReceipt, newName, parseFrom, sortFound, supplierOf, tidyName, type EmailFile } from "./classify";
import { gmailFiles, gmailQuery } from "./gmail";
import { outlookFiles, outlookSearch } from "./outlook";
import { searchRange } from "./range";
import { microsoftAuthUrl } from "./sign-in";

const file = (p: Partial<EmailFile>): EmailFile => ({
  provider: "google", messageId: "m1", attachmentId: "a1", rfcId: "<1@globe.example>", fromName: "Globe Telecom", fromEmail: "billing@globe.example", subject: "Your bill is ready",
  date: "2026-12-05", fileName: "Invoice_8841207.pdf", mimeType: "application/pdf", size: 90_000, inline: false, ...p,
});

describe("which files are invoices", () => {
  it("takes invoices and receipts", () => {
    expect(judge(file({}))).toBe("invoice");
    expect(judge(file({ fileName: "scan001.pdf", subject: "Official Receipt No. 0012" }))).toBe("invoice");
    expect(judge(file({ fileName: "e-invoice 55.PDF", mimeType: "application/octet-stream", subject: "" }))).toBe("invoice");
  });
  it("is not sure of a photo or a plain name from a billing address", () => {
    expect(judge(file({ fileName: "IMG_2210.jpg", mimeType: "image/jpeg", size: 400_000, subject: "receipt for lunch" }))).toBe("unsure");
    expect(judge(file({ fileName: "document.pdf", subject: "December" }))).toBe("unsure");
  });
  it("leaves out other papers, logos and files that are not photos or PDFs", () => {
    for (const p of [
      { fileName: "Quotation 12.pdf" }, { fileName: "logo.png", mimeType: "image/png", size: 5_000 }, { fileName: "invoice.xlsx", mimeType: "application/vnd.ms-excel" },
      { fileName: "photo.jpg", mimeType: "image/jpeg", size: 300_000, inline: true }, { fileName: "notes.pdf", subject: "Hello", fromEmail: "ana@friend.example", fromName: "Ana" },
    ]) expect(judge(file(p))).toBe("no");
  });
  it("never lists private papers, not even as not sure", () => {
    for (const fileName of ["Payslip_Nov.pdf", "Bank Statement Nov.pdf", "Laboratory Results.pdf", "passport.pdf"]) expect(judge(file({ fileName }))).toBe("no");
    expect(judge(file({ fileName: "invoice.pdf", subject: "Your credit card statement" }))).toBe("no");
    expect(looksLikeReceipt("Your loan billing")).toBe(false);
    expect(looksLikeReceipt("Your receipt from Grab")).toBe(true);
  });
  it("lists the same invoice once, however many times it was sent", () => {
    const { invoices } = sortFound([file({}), file({ messageId: "m2", date: "2026-12-09", subject: "Reminder: your bill" }), file({ messageId: "m3", fileName: "Invoice_9900001.pdf" })]);
    expect(invoices.map((f) => f.messageId)).toEqual(["m1", "m3"]);
  });
});

describe("the new name", () => {
  it("is the date, the supplier and the number", () => {
    expect(newName(file({}))).toBe("2026-12-05 Globe Telecom 8841207.pdf");
    expect(newName(file({ fromName: "", fromEmail: "billing@moloprint.com", fileName: "scan.pdf", subject: "Receipt" }))).toBe("2026-12-05 Moloprint.pdf");
  });
  it("reads suppliers and numbers", () => {
    expect(supplierOf("no-reply", "billing@mail.globe.com.ph")).toBe("Globe");
    expect(invoiceNumberOf("scan.pdf", "Invoice No. SI-2026-0012 from Molo Print")).toBe("SI-2026-0012");
    expect(invoiceNumberOf("invoice-20261205.pdf", "")).toBeNull();
  });
  it("keeps a typed name safe, with its own type", () => {
    expect(tidyName("Globe / Dec: bill", "a.pdf")).toBe("Globe Dec bill.pdf");
    expect(tidyName("  ", "a.pdf")).toBe("a.pdf");
  });
});

describe("what is asked of the mailbox", () => {
  it("asks Gmail for matching emails of those Manila days", () => {
    const q = gmailQuery("2026-12-01", "2026-12-31");
    expect(q).toContain(`after:${Date.parse("2026-11-30T16:00:00Z") / 1000} before:${Date.parse("2026-12-31T16:00:00Z") / 1000}`);
    expect(q).toContain("{invoice receipt");
  });
  it("searches the month and the 10 days after it, never past today", () => {
    expect(searchRange("2026-11-01", "2026-12-27")).toEqual({ from: "2026-11-01", to: "2026-12-10" });
    expect(searchRange("2026-12-01", "2026-12-27")).toEqual({ from: "2026-12-01", to: "2026-12-27" });
  });
  it("lists attachments, in Gmail and Outlook alike", () => {
    const from = parseFrom('"Globe Telecom" <billing@globe.example>');
    expect(from).toEqual({ name: "Globe Telecom", email: "billing@globe.example" });
    expect(
      gmailFiles({ id: "g1", internalDate: String(Date.parse("2026-12-05T17:00:00Z")), payload: { headers: [{ name: "From", value: '"Globe Telecom" <billing@globe.example>' }, { name: "Subject", value: "Your bill" }], parts: [{ mimeType: "multipart/mixed", parts: [{ filename: "a.pdf", mimeType: "application/pdf", body: { attachmentId: "x", size: 10 } }, { filename: "", mimeType: "text/plain", body: { size: 5 } }] }] } }),
    ).toMatchObject([{ messageId: "g1", attachmentId: "x", fileName: "a.pdf", date: "2026-12-06", fromName: "Globe Telecom", subject: "Your bill" }]);
    expect(
      outlookFiles({ id: "o1", subject: "Bill", receivedDateTime: "2026-12-05T01:00:00Z", hasAttachments: true, from: { emailAddress: { name: "Globe", address: "billing@globe.example" } } }, [
        { "@odata.type": "#microsoft.graph.fileAttachment", id: "f", name: "b.pdf", contentType: "application/pdf", size: 9, isInline: false },
        { "@odata.type": "#microsoft.graph.itemAttachment", id: "i", name: "An email", contentType: null, size: 9, isInline: false },
      ]),
    ).toMatchObject([{ provider: "microsoft", fileName: "b.pdf", date: "2026-12-05" }]);
    expect(outlookSearch("2026-12-01", "2026-12-31")).toContain("received>=11/30/2026 AND received<=01/01/2027");
  });
  it("asks Microsoft for reading only, with the answer in the address fragment", () => {
    const u = new URL(microsoftAuthUrl("id", "https://app.example/email-finder-return.html", "s", "c"));
    expect(u.searchParams.get("scope")).toBe("https://graph.microsoft.com/Mail.Read");
    expect(u.searchParams.get("response_mode")).toBe("fragment");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
  });
  it("marks a sent file with the same fingerprint every time", async () => {
    expect(await emailKey(file({}))).toMatch(/^[0-9a-f]{64}$/);
    expect(await emailKey(file({ messageId: "other" }))).toBe(await emailKey(file({})));
    expect(await emailKey(file({ fileName: "b.pdf" }))).not.toBe(await emailKey(file({})));
  });
});

describe("the promise that we cannot read the client's email", () => {
  const read = (p: string) => readFileSync(path.resolve(import.meta.dirname, p), "utf8");
  it("gives the server nothing but the files the client sends", () => {
    const actions = read("actions.ts");
    expect(actions).not.toMatch(/gmail|graph\.microsoft|sign-in|access_token/i);
    expect(/startEmailUpload\(input: \{([^}]*)\}/.exec(actions)![1].match(/\w+(?=:)/g)).toEqual(["clientId", "month", "fileName", "mimeType", "size", "emailKey", "fileHash"]);
  });
  it("calls the mailbox only from the browser, asks for no lasting permission, and stores nothing", () => {
    const browser = ["gmail.ts", "outlook.ts", "sign-in.ts", "../../app/(platform)/portal/upload/email/finder.tsx"].map(read).join("\n");
    expect(browser).not.toMatch(/offline_access|refresh_token|localStorage|sessionStorage|document\.cookie|"use server"/);
    expect(read("outlook.ts")).not.toMatch(/\$select=[^`]*body/i);
  });
});
