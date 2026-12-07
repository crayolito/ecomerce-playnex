import "server-only";
import { createVerify, timingSafeEqual } from "node:crypto";

/**
 * Verifica firma RSA del webhook Binance Pay sobre el body crudo.
 * Public key PEM (certificates-new). Timing-safe en comparación de OK.
 */
export function verifyBinanceWebhookSignature(input: {
  rawBody: string;
  signatureBase64: string;
  publicKeyPem: string;
}): boolean {
  try {
    const verifier = createVerify("RSA-SHA256");
    verifier.update(input.rawBody);
    verifier.end();
    const ok = verifier.verify(
      input.publicKeyPem,
      Buffer.from(input.signatureBase64, "base64"),
    );
    // Evita short-circuit observable: compara booleans vía buffers.
    const a = Buffer.from(ok ? "1" : "0");
    const b = Buffer.from("1");
    return a.length === b.length && timingSafeEqual(a, b) && ok;
  } catch {
    return false;
  }
}
