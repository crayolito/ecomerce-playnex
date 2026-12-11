/**
 * Firma del webhook de Vemper (U6, `docs/proveedores/vemper-api.md` §7).
 * Puro sobre `node:crypto`. Contrato del diseño (INV-6): HMAC-SHA256 sobre el
 * **body crudo** —nunca sobre el JSON re-serializado—, cabecera
 * `X-Webhook-Signature: sha256=<hex>` con el prefijo que hay que quitar antes
 * de comparar (trampa documentada §7.1). Comparación timing-safe.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const VEMPER_SIGNATURE_HEADER = "X-Webhook-Signature";

/** Extrae `<hex>` de `sha256=<hex>`; `null` si falta el prefijo o el formato. */
export function parseSignatureHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  const value = header.trim();
  const PREFIX = "sha256=";
  if (!value.toLowerCase().startsWith(PREFIX)) return null;
  const hex = value.slice(PREFIX.length).trim();
  return /^[0-9a-fA-F]{64}$/.test(hex) ? hex.toLowerCase() : null;
}

/** HMAC-SHA256 del body crudo con el secreto; hex en minúsculas. */
export function computeSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/**
 * Verificación timing-safe del body crudo contra la cabecera. Cualquier
 * anomalía (header ausente, prefijo incorrecto, hex inválido) es inválida:
 * el route responde 401 y no revela cuál de las dos mitades falló.
 */
export function verifyWebhookSignature(input: {
  rawBody: string;
  secret: string;
  header: string | null | undefined;
}): boolean {
  const provided = parseSignatureHeader(input.header);
  if (!provided) return false;
  const expected = computeSignature(input.rawBody, input.secret);
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(provided, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
