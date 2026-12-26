import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";
import { isPushEndpoint } from "./endpoint";

/**
 * Web Push with Node's own crypto: the message is encrypted for the one device (RFC 8291,
 * aes128gcm) and the request signed with the firm's alert keys (VAPID, RFC 8292), so the
 * push service in between can neither read it nor accept one from anybody else.
 */

export interface PushDevice {
  endpoint: string;
  /** The device's public key and secret, base64url, as the browser gives them. */
  p256dh: string;
  auth: string;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** Who the push service may contact: a mailto: or https: address. */
  subject: string;
}

export type PushResult = { status: "sent" } | { status: "gone" } | { status: "failed"; error: string };

const RECORD_SIZE = 4096;
/** Push services take 4,096 bytes in all: the 86-byte header, the end mark and the 16-byte seal come off that. */
const MAX_PLAINTEXT = RECORD_SIZE - 86 - 1 - 16;
const TTL_SECONDS = 24 * 60 * 60;
const TIMEOUT_MS = 8000;

const fromB64 = (s: string) => Buffer.from(s, "base64url");
const hkdf = (secret: Buffer, salt: Buffer, info: Buffer, length: number) => Buffer.from(hkdfSync("sha256", secret, salt, info, length));

/** The request body for one device. `fixed` is for the RFC's worked example in the tests only. */
export function encryptPayload(text: string, device: Pick<PushDevice, "p256dh" | "auth">, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const plain = Buffer.from(text, "utf8");
  if (plain.length > MAX_PLAINTEXT) throw new Error("The alert is too long for a push service.");
  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const ours = ecdh.getPublicKey();
  const theirs = fromB64(device.p256dh);
  const salt = fixed?.salt ?? randomBytes(16);

  const ikm = hkdf(ecdh.computeSecret(theirs), fromB64(device.auth), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, ours]), 32);
  const key = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);

  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  const sealed = Buffer.concat([cipher.update(plain), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, sealed]);
}

/** The Authorization header: a token signed with our key, for this push service only. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now = Date.now()): string {
  const pub = fromB64(keys.publicKey);
  const key = createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", d: keys.privateKey, x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33, 65).toString("base64url") },
  });
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}

/** Sends one alert to one device. Never throws. `gone`: forget the device (alerts turned off there, or the app removed). */
export async function sendPush(device: PushDevice, payload: string, keys: VapidKeys): Promise<PushResult> {
  if (!isPushEndpoint(device.endpoint)) return { status: "gone" };
  const host = new URL(device.endpoint).host;
  try {
    const res = await fetch(device.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidAuthorization(device.endpoint, keys),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "high",
      },
      body: new Uint8Array(encryptPayload(payload, device)),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 200 && res.status < 300) return { status: "sent" };
    if (res.status === 404 || res.status === 410) return { status: "gone" };
    return { status: "failed", error: `${host} answered ${res.status}` };
  } catch (e) {
    return { status: "failed", error: `${host}: ${e instanceof Error ? e.message : String(e)}` };
  }
}
