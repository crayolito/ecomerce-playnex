import "server-only";
import { CAPTCHA_FAILED } from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import type { CaptchaPort } from "../ports";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TOKEN_MAX = 2048;
const DEFAULT_TIMEOUT_MS = 5000;

type EnvMap = Record<string, string | undefined>;

/** Nombres env NO VERIFICADOS — sin secret ⇒ falla cerrada. */
export function resolveTurnstileSecret(env: EnvMap = process.env): string | null {
  const secret =
    env.TURNSTILE_SECRET_KEY?.trim() ||
    env.CLOUDFLARE_TURNSTILE_SECRET_KEY?.trim() ||
    env.TURNSTILE_SECRET?.trim() ||
    "";
  return secret.length > 0 ? secret : null;
}

export type TurnstileFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

export function createTurnstileCaptchaPort(opts?: {
  env?: EnvMap;
  fetchFn?: TurnstileFetch;
  timeoutMs?: number;
}): CaptchaPort {
  const env = opts?.env ?? process.env;
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async verify({ token, remoteIp }) {
      const secret = resolveTurnstileSecret(env);
      if (!secret) throw new BusinessError(CAPTCHA_FAILED);

      const raw = typeof token === "string" ? token.trim() : "";
      if (!raw || raw.length > TOKEN_MAX) {
        throw new BusinessError(CAPTCHA_FAILED);
      }

      const body = new URLSearchParams();
      body.set("secret", secret);
      body.set("response", raw);
      if (remoteIp) body.set("remoteip", remoteIp);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(SITEVERIFY_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body,
          signal: controller.signal,
        });
        if (!res.ok) throw new BusinessError(CAPTCHA_FAILED);
        const json = (await res.json()) as { success?: boolean };
        if (json.success !== true) throw new BusinessError(CAPTCHA_FAILED);
      } catch (err) {
        if (err instanceof BusinessError) throw err;
        throw new BusinessError(CAPTCHA_FAILED);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
