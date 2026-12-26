import { createECDH, createPublicKey, verify } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPushEndpoint } from "./endpoint";
import { encryptPayload, sendPush, vapidAuthorization } from "./webpush";

/** The worked example of RFC 8291, section 5. */
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

function vapidKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const raw = ecdh.getPrivateKey();
  const d = Buffer.concat([Buffer.alloc(32 - raw.length), raw]);
  return { publicKey: ecdh.getPublicKey("base64url"), privateKey: d.toString("base64url"), subject: "mailto:hello@tallocpa.example" };
}

const DEVICE = { endpoint: "https://web.push.apple.com/QABC", p256dh: RFC.uaPublic, auth: RFC.auth };

describe("push addresses", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://web.push.apple.com/QABC",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-sg2p.notify.windows.com/w/?token=abc",
  ])("takes the browser makers' push services: %s", (url) => {
    expect(isPushEndpoint(url)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com.example/x",
    "https://notpush.apple.community/x",
    "https://user@fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://169.254.169.254/latest",
    "https://localhost/x",
    "not a url",
    "",
  ])("refuses any other address: %s", (url) => {
    expect(isPushEndpoint(url)).toBe(false);
  });
});

describe("encryptPayload", () => {
  it("matches the worked example of RFC 8291", () => {
    const body = encryptPayload(RFC.plaintext, { p256dh: RFC.uaPublic, auth: RFC.auth }, { salt: Buffer.from(RFC.salt, "base64url"), privateKey: Buffer.from(RFC.asPrivate, "base64url") });
    expect(body.toString("base64url")).toBe(RFC.body);
  });

  it("uses a new key and salt for every message", () => {
    const a = encryptPayload("hello", DEVICE);
    const b = encryptPayload("hello", DEVICE);
    expect(a.equals(b)).toBe(false);
    expect(a.subarray(0, 16).equals(b.subarray(0, 16))).toBe(false);
  });

  it("refuses a message too long for a push service", () => {
    expect(() => encryptPayload("x".repeat(4000), DEVICE)).toThrow(/too long/);
  });
});

describe("vapidAuthorization", () => {
  it("signs a token for that push service only, good for 12 hours", () => {
    const keys = vapidKeys();
    const header = vapidAuthorization("https://web.push.apple.com/QABC", keys, 1_800_000_000_000);
    const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(keys.publicKey);
    const [h, p, s] = token.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({ aud: "https://web.push.apple.com", exp: 1_800_000_000 + 12 * 3600, sub: keys.subject });
    const pub = Buffer.from(keys.publicKey, "base64url");
    const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") } });
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
  });
});

describe("sendPush", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts the encrypted message to the device's push service", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendPush(DEVICE, "hello", vapidKeys())).toEqual({ status: "sent" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe(DEVICE.endpoint);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(init.headers).toMatchObject({ "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" });
    expect(init.headers.Authorization).toMatch(/^vapid t=/);
    expect(Buffer.from(init.body as Uint8Array).includes("hello")).toBe(false);
  });

  it.each([404, 410])("says when the device is gone (%s)", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("gone", { status })));
    expect((await sendPush(DEVICE, "hello", vapidKeys())).status).toBe("gone");
  });

  it("reports any other answer or a network error as failed, without the device's address", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("no", { status: 500 })));
    expect(await sendPush(DEVICE, "hello", vapidKeys())).toEqual({ status: "failed", error: "web.push.apple.com answered 500" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect timeout")));
    expect(await sendPush(DEVICE, "hello", vapidKeys())).toEqual({ status: "failed", error: "web.push.apple.com: connect timeout" });
  });

  it("never posts to an address that is not a push service", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendPush({ ...DEVICE, endpoint: "https://169.254.169.254/x" }, "hello", vapidKeys())).status).toBe("gone");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
