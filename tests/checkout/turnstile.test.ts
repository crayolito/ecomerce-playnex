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

async function captureWarn<T>(
  fn: () => Promise<T>,
): Promise<{ result?: T; warnings: string[]; error?: unknown }> {
  const original = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  try {
    const result = await fn();
    return { result, warnings };
  } catch (error) {
    return { warnings, error };
  } finally {
    console.warn = original;
  }
}

test("Turnstile: body incluye remoteip y timeout no cuelga", async () => {
  let seenBody = "";
  const ok = createTurnstileCaptchaPort({
    env: { TURNSTILE_SECRET_KEY: "sec" },
    fetchFn: async (_url, init) => {
      seenBody = String(init.body);
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    },
  });
  await ok.verify({ token: "tok", remoteIp: "9.8.7.6" });
  assert.match(seenBody, /remoteip=9.8.7.6/);

  const slow = createTurnstileCaptchaPort({
    env: { TURNSTILE_SECRET_KEY: "sec" },
    timeoutMs: 15,
    fetchFn: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      }),
  });
  await assert.rejects(
    () => slow.verify({ token: "tok", remoteIp: null }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
});

test("AC-GUARD-1: prod + secret test → CAPTCHA_FAILED, sin fetch, warn sin valor", async () => {
  let calls = 0;
  const secret = "1x0000000000SECRET_VALUE";
  const token = "TOKEN_VALUE_123";
  const port = createTurnstileCaptchaPort({
    env: { NODE_ENV: "production", TURNSTILE_SECRET_KEY: secret },
    fetchFn: async () => {
      calls += 1;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    },
  });
  const outcome = await captureWarn(() =>
    port.verify({ token, remoteIp: null }),
  );
  assert.equal(calls, 0);
  assert.ok(outcome.error instanceof BusinessError);
  assert.equal((outcome.error as BusinessError).code, CAPTCHA_FAILED);
  assert.equal(outcome.warnings.length, 1);
  const line = JSON.parse(outcome.warnings[0]) as Record<string, unknown>;
  assert.equal(line.level, "warn");
  assert.equal(line.event, "turnstile.test_key_in_production");
  assert.equal(line.variable, "TURNSTILE_SECRET_KEY");
  assert.equal(outcome.warnings[0].includes(secret), false);
  assert.equal(outcome.warnings[0].includes(token), false);
});

test("AC-GUARD-2: prod + site key test (y ambas) → CAPTCHA_FAILED, un warn por variable", async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls += 1;
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };
  const siteKey = "2x0000000000SITE_VALUE";
  const onlySite = createTurnstileCaptchaPort({
    env: {
      NODE_ENV: "production",
      TURNSTILE_SECRET_KEY: "sec-real",
      TURNSTILE_SITE_KEY: siteKey,
    },
    fetchFn,
  });
  const first = await captureWarn(() =>
    onlySite.verify({ token: "tok", remoteIp: null }),
  );
  assert.equal(calls, 0);
  assert.ok(first.error instanceof BusinessError);
  assert.equal(first.warnings.length, 1);
  assert.equal(
    (JSON.parse(first.warnings[0]) as { variable?: string }).variable,
    "TURNSTILE_SITE_KEY",
  );
  assert.equal(first.warnings[0].includes(siteKey), false);

  const secret = "3x0000000000SECRET_VALUE";
  const both = createTurnstileCaptchaPort({
    env: {
      NODE_ENV: "production",
      TURNSTILE_SECRET_KEY: secret,
      TURNSTILE_SITE_KEY: siteKey,
    },
    fetchFn,
  });
  const second = await captureWarn(() =>
    both.verify({ token: "tok", remoteIp: null }),
  );
  assert.equal(calls, 0);
  assert.ok(second.error instanceof BusinessError);
  assert.equal(second.warnings.length, 2);
  const vars = second.warnings
    .map((w) => (JSON.parse(w) as { variable?: string }).variable)
    .sort();
  assert.deepEqual(vars, ["TURNSTILE_SECRET_KEY", "TURNSTILE_SITE_KEY"]);
  for (const w of second.warnings) {
    assert.equal(w.includes(secret), false);
    assert.equal(w.includes(siteKey), false);
  }
});

test("AC-GUARD-3: dev/test permiten claves test y el borde de 9/10 ceros", async () => {
  for (const nodeEnv of ["development", "test"]) {
    let seenBody = "";
    const port = createTurnstileCaptchaPort({
      env: {
        NODE_ENV: nodeEnv,
        TURNSTILE_SECRET_KEY: "1x0000000000",
        TURNSTILE_SITE_KEY: "2x0000000000",
      },
      fetchFn: async (_url, init) => {
        seenBody = String(init.body);
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      },
    });
    await port.verify({ token: "ok", remoteIp: null });
    assert.match(seenBody, /secret=1x0000000000/);
    assert.match(seenBody, /response=ok/);
  }

  for (const secret of ["1x000000000", "0x0000000000", "1X0000000000"]) {
    let calls = 0;
    const port = createTurnstileCaptchaPort({
      env: { NODE_ENV: "production", TURNSTILE_SECRET_KEY: secret },
      fetchFn: async () => {
        calls += 1;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      },
    });
    await port.verify({ token: "ok", remoteIp: null });
    assert.equal(calls, 1, `${secret} no debe disparar el guard`);
  }
});
