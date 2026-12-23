import "server-only";
import type { EnvLike } from "./binance-config";

/**
 * Credenciales de la API SAPI de Binance (solo lectura, solo servidor).
 * Nunca se exponen al cliente ni se loguean.
 */
export type BinanceSapiConfig = {
  apiKey: string;
  apiSecret: string;
  baseUrl: string;
  timeoutMs: number;
};

export const BINANCE_SAPI_DEFAULT_BASE_URL = "https://api.binance.com";
export const BINANCE_SAPI_TIMEOUT_MS = 10_000;

/** Allowlist de base URL: HTTPS absoluto, sin credenciales ni query. */
export function isAllowedBinanceSapiBaseUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "" &&
    url.pathname.replace(/\/+$/, "") === ""
  );
}

/** Credenciales completas o `null` (fail-closed). */
export function loadBinanceSapiConfig(
  env: EnvLike = process.env,
): BinanceSapiConfig | null {
  const apiKey = (env.BINANCE_SAPI_API_KEY ?? "").trim();
  const apiSecret = (env.BINANCE_SAPI_API_SECRET ?? "").trim();
  if (!apiKey || !apiSecret) return null;
  const baseUrl = (env.BINANCE_SAPI_BASE_URL ?? BINANCE_SAPI_DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
  if (!isAllowedBinanceSapiBaseUrl(baseUrl)) return null;
  return { apiKey, apiSecret, baseUrl, timeoutMs: BINANCE_SAPI_TIMEOUT_MS };
}

export function isBinanceSapiConfigured(env: EnvLike = process.env): boolean {
  return loadBinanceSapiConfig(env) !== null;
}
