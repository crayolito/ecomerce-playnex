import { isProductionEnv, isTurnstileTestKey } from "./guard";
import { resolveTurnstileSiteKey } from "./site-key";
import { createTurnstileCaptchaPort, resolveTurnstileSecret } from "./verify";

export type LoginCaptchaEnv = Record<string, string | undefined>;

export type LoginCaptchaDecision =
  | { status: "skip"; reason: "off" | "development" }
  | { status: "required"; siteKey: string }
  | { status: "misconfigured"; missing: string[] };

/** Ausente o desconocido = enforce. `off` es el corte de emergencia. */
export function resolveTurnstileLoginMode(raw: string | undefined): "enforce" | "off" {
  return raw === "off" ? "off" : "enforce";
}

/**
 * Decisión pura, leída del env de ESA petición. No loguea: el action avisa
 * cuando salta el captcha o cuando producción está sin claves.
 * Una clave de prueba en producción cuenta como ausente (el guard ya la rechaza).
 */
export function decideLoginCaptcha(env: LoginCaptchaEnv): LoginCaptchaDecision {
  if (resolveTurnstileLoginMode(env.TURNSTILE_LOGIN_MODE) === "off") {
    return { status: "skip", reason: "off" };
  }
  const siteKey = resolveTurnstileSiteKey(env);
  let secret = resolveTurnstileSecret(env);
  if (secret && isProductionEnv(env) && isTurnstileTestKey(secret)) secret = null;
  if (siteKey && secret) return { status: "required", siteKey };
  if (!isProductionEnv(env)) return { status: "skip", reason: "development" };
  const missing: string[] = [];
  if (!siteKey) missing.push("TURNSTILE_SITE_KEY");
  if (!secret) missing.push("TURNSTILE_SECRET_KEY");
  return { status: "misconfigured", missing };
}

/** Puerto nuevo por petición: el modo y el secret no se cachean. */
export async function verifyLoginCaptcha(
  env: LoginCaptchaEnv,
  input: { token: string; remoteIp: string | null },
): Promise<void> {
  await createTurnstileCaptchaPort({ env }).verify(input);
}
