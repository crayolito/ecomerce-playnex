/**
 * Digest del cuerpo de un webhook entrante, compartido por los escritores de
 * `webhook_events` (Central One, Hexz y Binance) para que el hash tenga una sola
 * semántica.
 *
 * Se hashean los BYTES EXACTOS que verificó el HMAC (AC-HASH-1), no
 * `JSON.stringify(JSON.parse(x))`: re-serializar perdería el espaciado original
 * y dos POST semánticamente iguales darían el mismo hash aunque la firma se
 * hubiera calculado sobre textos distintos.
 */
import { createHash } from "node:crypto";

export type WebhookBodyDigest = { sha256: Buffer; bytes: number };

export function digestWebhookBody(rawBody: string): WebhookBodyDigest {
  return {
    sha256: createHash("sha256")
      .update(Buffer.from(rawBody, "utf8"))
      .digest(),
    bytes: Buffer.byteLength(rawBody, "utf8"),
  };
}
