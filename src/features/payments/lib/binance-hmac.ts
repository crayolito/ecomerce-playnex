import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Firma HMAC-SHA512 de Binance Pay (payload = timestamp + "\n" + nonce + "\n" + body + "\n").
 */
export function binancePaySign(input: {
  timestamp: string;
  nonce: string;
  body: string;
  apiSecret: string;
}): string {
  const payload = `${input.timestamp}\n${input.nonce}\n${input.body}\n`;
  return createHmac("sha512", input.apiSecret).update(payload, "utf8").digest("hex");
}

export function binancePaySignaturesEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
