import "server-only";

export type BinancePayConfig = {
  apiKey: string;
  apiSecret: string;
  merchantId: string;
  webhookPublicKey: string;
  baseUrl: string;
};

/**
 * Credenciales completas o null. Sin credenciales el método queda disabled
 * y el adaptador NO se registra (spec).
 */
/** Env parcial permitido (tests / inyección); production usa process.env. */
export type EnvLike = NodeJS.ProcessEnv | Record<string, string | undefined>;

export function loadBinancePayConfig(
  env: EnvLike = process.env,
): BinancePayConfig | null {
  const apiKey = (env.BINANCE_PAY_API_KEY ?? "").trim();
  const apiSecret = (env.BINANCE_PAY_API_SECRET ?? "").trim();
  const merchantId = (env.BINANCE_PAY_MERCHANT_ID ?? "").trim();
  const webhookPublicKey = (env.BINANCE_PAY_WEBHOOK_PUBLIC_KEY ?? "").trim();
  const baseUrl = (
    env.BINANCE_PAY_BASE_URL ?? "https://bpay.binanceapi.com"
  ).trim();
  if (!apiKey || !apiSecret || !merchantId || !webhookPublicKey) return null;
  return { apiKey, apiSecret, merchantId, webhookPublicKey, baseUrl };
}

export function isBinancePayConfigured(env: EnvLike = process.env): boolean {
  return loadBinancePayConfig(env) !== null;
}
