import { createHash, createHmac, randomUUID } from "node:crypto";

/**
 * Firma canónica de Hexz v1:
 * `${timestamp}\n${nonce}\n${METHOD}\n${pathAndQuery}\n${sha256(rawBody)}`
 * HMAC-SHA256 con el secreto derivado de la API key.
 */
export function buildHexzCanonicalString(input: {
  timestamp: string;
  nonce: string;
  method: string;
  pathAndQuery: string;
  rawBody: string;
}): string {
  const bodyHash = createHash("sha256").update(input.rawBody, "utf8").digest("hex");
  return [
    input.timestamp,
    input.nonce,
    input.method.toUpperCase(),
    input.pathAndQuery,
    bodyHash,
  ].join("\n");
}

export function computeHexzSignature(input: {
  secret: string;
  timestamp: string;
  nonce: string;
  method: string;
  pathAndQuery: string;
  rawBody: string;
}): string {
  // La API v1 espera el HMAC en hexadecimal puro (sin prefijo `sha256=`).
  // El prefijo con `sha256=` es solo del webhook (`provider-webhook-signature`).
  const canonical = buildHexzCanonicalString(input);
  return createHmac("sha256", input.secret).update(canonical, "utf8").digest("hex");
}

export function hexzAuthHeaders(input: {
  keyId: string;
  secret: string;
  method: string;
  url: string;
  rawBody: string;
  nowMs?: number;
  nonce?: string;
}): Record<string, string> {
  const timestamp = String(Math.floor((input.nowMs ?? Date.now()) / 1000));
  const nonce = input.nonce ?? randomUUID();
  const url = new URL(input.url);
  const pathAndQuery = `${url.pathname}${url.search}`;
  const signature = computeHexzSignature({
    secret: input.secret,
    timestamp,
    nonce,
    method: input.method,
    pathAndQuery,
    rawBody: input.rawBody,
  });
  return {
    "X-Hexz-Key": input.keyId,
    "X-Hexz-Timestamp": timestamp,
    "X-Hexz-Nonce": nonce,
    "X-Hexz-Signature": signature,
  };
}
