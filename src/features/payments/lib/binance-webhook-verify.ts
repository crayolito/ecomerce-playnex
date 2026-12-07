import "server-only";
import { createVerify } from "node:crypto";

/**
 * Verifica firma RSA del webhook Binance Pay sobre el body crudo.
 * Public key PEM (certificates-new).
 */
export function verifyBinanceWebhookSignature(input: {
  rawBody: string;
  signatureBase64: string;
  publicKeyPem: string;
}): boolean {
  try {
    const verifier = createVerify("RSA-SHA256");
    verifier.update(input.rawBody);
    return verifier.verify(
      input.publicKeyPem,
      Buffer.from(input.signatureBase64, "base64"),
    );
  } catch {
    return false;
  }
}
