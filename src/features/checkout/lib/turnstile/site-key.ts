import "server-only";
import { logEvent } from "../../../../lib/log/app-log";
import { isProductionEnv, isTurnstileTestKey } from "./guard";

/**
 * Site key runtime leída sólo en servidor (R1). Nunca usa `NEXT_PUBLIC_*`.
 * En producción una clave de prueba se trata como no usable y se registra sin valor.
 */
export function resolveTurnstileSiteKey(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const key = env.TURNSTILE_SITE_KEY?.trim() ?? "";
  if (!key) return null;
  if (isProductionEnv(env) && isTurnstileTestKey(key)) {
    logEvent("warn", "turnstile.test_key_in_production", {
      variable: "TURNSTILE_SITE_KEY",
    });
    return null;
  }
  return key;
}
