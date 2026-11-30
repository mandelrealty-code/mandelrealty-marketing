/**
 * Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) with node:crypto only.
 * Keys come from environment config: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (base64url, raw P-256),
 * VAPID_SUBJECT (mailto: or https: contact for the push service). Nothing is hard-coded.
 */
import {
  createECDH,
  createCipheriv,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign as cryptoSign,
} from "node:crypto";

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };

function b64urlToBuf(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}
function bufToB64url(b: Buffer): string {
  return b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function envKey(name: string): string {
  let v = process.env[name]?.trim() || "";
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1).trim();
  return v;
}

export function vapidPublicKey(): string {
  return envKey("VAPID_PUBLIC_KEY");
}

export function isWebPushConfigured(): boolean {
  return Boolean(envKey("VAPID_PUBLIC_KEY") && envKey("VAPID_PRIVATE_KEY") && envKey("VAPID_SUBJECT"));
}

function hmac(key: Buffer, data: Buffer): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function vapidAuthHeader(endpoint: string): string {
  const pub = b64urlToBuf(vapidPublicKey());
  const d = envKey("VAPID_PRIVATE_KEY");
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d,
      x: bufToB64url(pub.subarray(1, 33)),
      y: bufToB64url(pub.subarray(33, 65)),
    },
    format: "jwk",
  });
  const aud = new URL(endpoint).origin;
  const header = bufToB64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bufToB64url(
    Buffer.from(
      JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: envKey("VAPID_SUBJECT") }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const sig = cryptoSign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${bufToB64url(sig)}, k=${vapidPublicKey()}`;
}

function encryptPayload(sub: PushSubscriptionKeys, payload: Buffer): Buffer {
  const uaPublic = b64urlToBuf(sub.p256dh);
  const authSecret = b64urlToBuf(sub.auth);
  const ecdh = createECDH("prime256v1");
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);

  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);

  const salt = randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** Sends one push. `gone` = the subscription is dead (404/410) and should be deleted. */
export async function sendWebPush(
  sub: PushSubscriptionKeys,
  data: Record<string, unknown>,
): Promise<{ ok: boolean; gone?: boolean; error?: string }> {
  if (!isWebPushConfigured()) return { ok: false, error: "Web push is not configured." };
  try {
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidAuthHeader(sub.endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "600",
        Urgency: "high",
      },
      body: encryptPayload(sub, Buffer.from(JSON.stringify(data))),
    });
    if (res.status === 404 || res.status === 410) return { ok: false, gone: true, error: `HTTP ${res.status}` };
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Push failed" };
  }
}
