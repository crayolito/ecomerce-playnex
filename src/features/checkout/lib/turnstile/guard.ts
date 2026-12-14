/** Patrón de claves de prueba publicadas por Cloudflare (1x/2x/3x + ceros). */
export const TURNSTILE_TEST_KEY_RE = /^[123]x0{10,}/;

/** Evalúa el patrón sobre el valor recortado, sin distinguir valores reales. */
export function isTurnstileTestKey(value: string): boolean {
  return TURNSTILE_TEST_KEY_RE.test(value.trim());
}

/** Fuente única de la condición de producción para el guard R5. */
export function isProductionEnv(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV === "production";
}
