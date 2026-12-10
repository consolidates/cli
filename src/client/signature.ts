/**
 * Pure Web Crypto HMAC-SHA256 webhook signature generator.
 * Matches Consolidate's `Consolidate-Signature: t=<unix>,v1=<hex>` header format.
 */
export async function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(signedPayload));
  const hex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `t=${timestampSec},v1=${hex}`;
}
