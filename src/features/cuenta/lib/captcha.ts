import "server-only";
import { createTurnstileCaptchaPort } from "../../checkout/lib/turnstile/verify";
import type { CaptchaPort } from "../../checkout/lib/ports";

/**
 * Turnstile de Checkout (módulo único dueño). Cuenta lo consume; sin secret
 * configurado el puerto falla cerrado con `CAPTCHA_FAILED`.
 */
let cached: CaptchaPort | null = null;

export function getCaptchaPort(env: NodeJS.ProcessEnv = process.env): CaptchaPort {
  if (!cached) cached = createTurnstileCaptchaPort({ env });
  return cached;
}

export function __resetCaptchaPortForTests(): void {
  cached = null;
}
