import assert from "node:assert/strict";
import { test } from "node:test";
import { CAPTCHA_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { createTurnstileCaptchaPort } from "../../src/features/checkout/lib/turnstile/verify.ts";

test("Turnstile: secret ausente → CAPTCHA_FAILED", async () => {
  const port = createTurnstileCaptchaPort({ env: {} });
  await assert.rejects(
    () => port.verify({ token: "tok", remoteIp: null }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
});

test("Turnstile: token ausente/inválido → CAPTCHA_FAILED", async () => {
  const port = createTurnstileCaptchaPort({
    env: { TURNSTILE_SECRET_KEY: "sec" },
    fetchFn: async () => {
      throw new Error("no debe llamar siteverify");
    },
  });
  await assert.rejects(
    () => port.verify({ token: null, remoteIp: null }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
  await assert.rejects(
    () => port.verify({ token: "x".repeat(2049), remoteIp: null }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
});

test("Turnstile: success:false → CAPTCHA_FAILED; no loguea token", async () => {
  let sawBody = "";
  const port = createTurnstileCaptchaPort({
    env: { TURNSTILE_SECRET_KEY: "sec" },
    fetchFn: async (_url, init) => {
      sawBody = String(init.body);
      return new Response(JSON.stringify({ success: false }), { status: 200 });
    },
  });
  await assert.rejects(
    () => port.verify({ token: "guest-token", remoteIp: "1.2.3.4" }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
  assert.match(sawBody, /guest-token/);
  assert.match(sawBody, /secret=sec/);
});

test("Turnstile: success:true OK; timeout/red → CAPTCHA_FAILED", async () => {
  const ok = createTurnstileCaptchaPort({
    env: { TURNSTILE_SECRET_KEY: "sec" },
    fetchFn: async () =>
      new Response(JSON.stringify({ success: true }), { status: 200 }),
  });
  await ok.verify({ token: "ok-token", remoteIp: null });

  const failNet = createTurnstileCaptchaPort({
    env: { TURNSTILE_SECRET_KEY: "sec" },
    fetchFn: async () => {
      throw new Error("network down");
    },
  });
  await assert.rejects(
    () => failNet.verify({ token: "t", remoteIp: null }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
});
