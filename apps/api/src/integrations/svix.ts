import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Svix webhook signature verification (Resend uses Svix for webhooks).
 *
 * Signed payload: `${svix-id}.${svix-timestamp}.${rawBody}`
 * Key: base64 part of the `whsec_...` signing secret.
 * Header: `svix-signature: v1,<base64> v1,<base64>` (space separated).
 */
export function verifySvixSignature(input: {
  secret: string;
  id: string;
  timestamp: string;
  signature: string;
  rawBody: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const { secret, id, timestamp, signature, rawBody } = input;
  if (!secret || !id || !timestamp || !signature) return false;

  const ts = Number(timestamp);
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = input.toleranceSeconds ?? 300;
  if (!Number.isFinite(ts) || Math.abs(now - ts) > tolerance) return false;

  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret, "base64");
  if (key.length === 0) return false;

  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");
  const expectedBuf = Buffer.from(expected);

  for (const entry of signature.split(/\s+/)) {
    const comma = entry.indexOf(",");
    if (comma === -1) continue;
    const version = entry.slice(0, comma).trim();
    if (version !== "v1") continue;
    const provided = Buffer.from(entry.slice(comma + 1).trim());
    if (provided.length === expectedBuf.length && timingSafeEqual(provided, expectedBuf)) return true;
  }
  return false;
}
