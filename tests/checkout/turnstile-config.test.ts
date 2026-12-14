import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CAPTCHA_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  isProductionEnv,
  isTurnstileTestKey,
} from "../../src/features/checkout/lib/turnstile/guard.ts";
import { resolveTurnstileSiteKey } from "../../src/features/checkout/lib/turnstile/site-key.ts";
import {
  createTurnstileCaptchaPort,
  resolveTurnstileSecret,
} from "../../src/features/checkout/lib/turnstile/verify.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

async function captureWarn<T>(
  fn: () => Promise<T>,
): Promise<{ result?: T; warnings: string[] }> {
  const original = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  try {
    const result = await fn();
    return { result, warnings };
  } catch (err) {
    return { warnings };
  } finally {
    console.warn = original;
  }
}

test("AC-CFG-1: resolveTurnstileSecret lee sólo TURNSTILE_SECRET_KEY (trim)", () => {
  assert.equal(
    resolveTurnstileSecret({ TURNSTILE_SECRET_KEY: "  sec-real  " }),
    "sec-real",
  );
  assert.equal(resolveTurnstileSecret({ TURNSTILE_SECRET_KEY: "   " }), null);
  assert.equal(
    resolveTurnstileSecret({
      CLOUDFLARE_TURNSTILE_SECRET_KEY: "alias-1",
      TURNSTILE_SECRET: "alias-2",
    }),
    null,
  );
  assert.equal(
    resolveTurnstileSecret({
      TURNSTILE_SECRET_KEY: "canon",
      CLOUDFLARE_TURNSTILE_SECRET_KEY: "alias-1",
    }),
    "canon",
  );
});

test("AC-CFG-1/4: alias viejos sin canónico → CAPTCHA_FAILED sin fetch", async () => {
  let calls = 0;
  const port = createTurnstileCaptchaPort({
    env: {
      CLOUDFLARE_TURNSTILE_SECRET_KEY: "alias-1",
      TURNSTILE_SECRET: "alias-2",
    },
    fetchFn: async () => {
      calls += 1;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    },
  });
  await assert.rejects(
    () => port.verify({ token: "tok", remoteIp: null }),
    (e: unknown) => e instanceof BusinessError && e.code === CAPTCHA_FAILED,
  );
  assert.equal(calls, 0);
});

test("AC-CFG-3: resolveTurnstileSiteKey lee runtime, trim y vacío", () => {
  assert.equal(resolveTurnstileSiteKey({}), null);
  assert.equal(resolveTurnstileSiteKey({ TURNSTILE_SITE_KEY: "   " }), null);
  assert.equal(
    resolveTurnstileSiteKey({ TURNSTILE_SITE_KEY: "  key-a  " }),
    "key-a",
  );
  assert.equal(
    resolveTurnstileSiteKey({
      NODE_ENV: "development",
      TURNSTILE_SITE_KEY: "key-b",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "public-ignored",
    }),
    "key-b",
  );
  assert.equal(
    resolveTurnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "public-only" }),
    null,
  );
});

test("AC-GUARD-4: site key test en producción → null + un warning sin valor", async () => {
  const { result, warnings } = await captureWarn(async () =>
    resolveTurnstileSiteKey({
      NODE_ENV: "production",
      TURNSTILE_SITE_KEY: "2x0000000000SITE_SECRET",
    }),
  );
  assert.equal(result, null);
  assert.equal(warnings.length, 1);
  const line = JSON.parse(warnings[0]) as Record<string, unknown>;
  assert.equal(line.level, "warn");
  assert.equal(line.event, "turnstile.test_key_in_production");
  assert.equal(line.variable, "TURNSTILE_SITE_KEY");
  assert.equal(warnings[0].includes("2x0000000000SITE_SECRET"), false);
});

test("AC-GUARD-3/4: dev/test permiten claves test; patrón sobre trim", () => {
  assert.equal(isTurnstileTestKey("1x000000000"), false);
  assert.equal(isTurnstileTestKey("1x0000000000"), true);
  assert.equal(isTurnstileTestKey(" 3x0000000000  "), true);
  assert.equal(isTurnstileTestKey("0x0000000000"), false);
  assert.equal(isTurnstileTestKey("1X0000000000"), false);
  for (const nodeEnv of ["development", "test"]) {
    assert.equal(
      resolveTurnstileSiteKey({
        NODE_ENV: nodeEnv,
        TURNSTILE_SITE_KEY: "1x0000000000",
      }),
      "1x0000000000",
    );
  }
  assert.equal(isProductionEnv({ NODE_ENV: "production" }), true);
  assert.equal(isProductionEnv({ NODE_ENV: "development" }), false);
});

test("AC-CFG-1: lib/turnstile no referencia alias ni NEXT_PUBLIC", () => {
  const dir = join(root, "src/features/checkout/lib/turnstile");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = readFileSync(join(dir, file), "utf8");
    assert.equal(source.includes("CLOUDFLARE_TURNSTILE_SECRET_KEY"), false);
    assert.equal(/\bTURNSTILE_SECRET\b/.test(source), false);
    assert.equal(source.includes("NEXT_PUBLIC_TURNSTILE_"), false);
  }
});
