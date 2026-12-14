import "server-only";
import { CAPTCHA_FAILED } from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import { logEvent } from "../../../../lib/log/app-log";
import type { CaptchaPort } from "../ports";
import { isProductionEnv, isTurnstileTestKey } from "./guard";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TOKEN_MAX = 2048;
const DEFAULT_TIMEOUT_MS = 5000;

type EnvMap = Record<string, string | undefined>;

/** Nombre canónico único (R2): los alias históricos no se leen. */
export function resolveTurnstileSecret(env: EnvMap = process.env): string | null {
  const secret = env.TURNSTILE_SECRET_KEY?.trim() ?? "";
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

      if (isProductionEnv(env)) {
        const siteKey = env.TURNSTILE_SITE_KEY?.trim() ?? "";
        let blocked = false;
        if (isTurnstileTestKey(secret)) {
          logEvent("warn", "turnstile.test_key_in_production", {
            variable: "TURNSTILE_SECRET_KEY",
          });
          blocked = true;
        }
        if (siteKey && isTurnstileTestKey(siteKey)) {
          logEvent("warn", "turnstile.test_key_in_production", {
            variable: "TURNSTILE_SITE_KEY",
          });
          blocked = true;
        }
        if (blocked) throw new BusinessError(CAPTCHA_FAILED);
      }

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
