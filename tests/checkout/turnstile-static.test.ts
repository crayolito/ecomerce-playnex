import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  INITIAL_TURNSTILE_CHALLENGE,
  turnstileChallengeReducer,
} from "../../src/components/turnstile/model.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) =>
  readFileSync(join(root, relativePath), "utf8");

function listFiles(dir: string): string[] {
  const absolute = join(root, dir);
  if (!statSync(absolute).isDirectory()) return [absolute];
  return readdirSync(absolute).flatMap((entry) => {
    const child = join(absolute, entry);
    return statSync(child).isDirectory()
      ? [child]
      : [child];
  }).flatMap((child) => {
    if (statSync(child).isDirectory()) {
      return listFiles(relative(root, child));
    }
    return /\.(ts|tsx|mjs|js)$/.test(child) ? [child] : [];
  });
}

test("U4: /checkout/pago y /pedido/recuperar resuelven la site key en servidor", () => {
  const checkoutPage = read("src/app/(shop)/checkout/pago/page.tsx");
  assert.equal(checkoutPage.trimStart().startsWith('"use client"'), false);
  assert.match(checkoutPage, /resolveTurnstileSiteKey/);
  assert.match(
    checkoutPage,
    /from "@\/features\/checkout\/lib\/turnstile\/site-key"/,
  );
  assert.match(checkoutPage, /const turnstileSiteKey = resolveTurnstileSiteKey\(\)/);
  assert.match(checkoutPage, /turnstileSiteKey=\{turnstileSiteKey\}/);

  const recoverPage = read("src/app/(shop)/pedido/recuperar/page.tsx");
  assert.equal(recoverPage.trimStart().startsWith('"use client"'), false);
  assert.match(recoverPage, /import \{ connection \} from "next\/server"/);
  assert.match(
    recoverPage,
    /from "@\/features\/checkout\/lib\/turnstile\/site-key"/,
  );
  assert.match(recoverPage, /<Suspense[\s\S]*?<RecoverBody/);
  assert.ok(
    recoverPage.indexOf("await connection()") <
      recoverPage.indexOf("resolveTurnstileSiteKey()"),
    "connection() debe ejecutarse antes de resolver la site key",
  );
  assert.match(recoverPage, /turnstileSiteKey=\{turnstileSiteKey\}/);
});

test("U4: ningún archivo de src usa NEXT_PUBLIC_TURNSTILE_", () => {
  const files = listFiles("src");
  const offenders = files.filter((file) =>
    read(relative(root, file)).includes("NEXT_PUBLIC_TURNSTILE_"),
  );
  assert.deepEqual(offenders, []);
  const clientFiles = [
    "src/features/checkout/components/guest-turnstile-slot.tsx",
    "src/features/checkout/components/checkout-payment-client.tsx",
    "src/features/checkout/components/order-recover-client.tsx",
    "src/components/turnstile/TurnstileWidget.tsx",
  ];
  for (const file of clientFiles) {
    assert.equal(read(file).includes("NEXT_PUBLIC_TURNSTILE_"), false, file);
  }
});

test("U4: los componentes cliente no leen la site key ni el entorno", () => {
  const clients = [
    "src/features/checkout/components/guest-turnstile-slot.tsx",
    "src/features/checkout/components/checkout-payment-client.tsx",
    "src/features/checkout/components/order-recover-client.tsx",
  ];
  for (const file of clients) {
    const source = read(file);
    assert.equal(source.trimStart().startsWith('"use client"'), true, file);
    assert.equal(source.includes("resolveTurnstileSiteKey"), false, file);
    assert.equal(source.includes("TURNSTILE_SITE_KEY"), false, file);
    assert.equal(source.includes("process.env"), false, file);
  }
});

test("U4: hay un único render de Turnstile en todo src", () => {
  const srcFiles = listFiles("src");
  const renderCalls = srcFiles.filter((file) =>
    /api\.render\(/.test(read(relative(root, file))),
  );
  assert.deepEqual(
    renderCalls.map((file) => relative(root, file)),
    ["src/components/turnstile/TurnstileWidget.tsx"],
  );
  const loaderUrl = srcFiles.filter((file) =>
    read(relative(root, file)).includes(
      "challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    ),
  );
  assert.deepEqual(
    loaderUrl.map((file) => relative(root, file)),
    ["src/components/turnstile/load-turnstile-script.ts"],
  );
  const slotFiles = srcFiles.filter((file) =>
    /export function (GuestTurnstileSlot|TurnstileSlot)\b/.test(
      read(relative(root, file)),
    ),
  );
  assert.equal(slotFiles.length, 2);
});

test("U4: CheckoutPaymentClient monta el slot sólo como invitado e integra hook y reset", () => {
  const source = read(
    "src/features/checkout/components/checkout-payment-client.tsx",
  );
  assert.match(source, /useTurnstileChallenge\(\)/);
  assert.match(source, /const isGuest = sessionEmail === null;/);
  assert.match(source, /\{isGuest \? \([\s\S]*?<GuestTurnstileSlot/);
  assert.match(source, /siteKey=\{turnstileSiteKey\}/);
  assert.match(source, /onToken=\{setTokenFromWidget\}/);
  assert.match(source, /resetKey=\{turnstileResetKey\}/);
  assert.match(source, /captchaOk = !isGuest \|\| captchaToken\.length > 0/);
  assert.match(source, /\.\.\.\(captchaToken \? \{ captchaToken \} : \{\}\)/);
  assert.match(source, /"Idempotency-Key": idempotencyKey/);
  assert.match(source, /receivedResponse = true/);
  assert.match(source, /if \(receivedResponse\) resetCaptchaAfterResponse\(\);/);
  assert.match(source, /else resetCaptchaAfterNetworkError\(\);/);
  assert.match(source, /checkoutErrorCopy\(errorCode\)/);
  assert.equal(source.includes("problem.detail"), false);
});

test("U4: OrderRecoverClient siempre monta el slot y resetea tras Response", () => {
  const source = read(
    "src/features/checkout/components/order-recover-client.tsx",
  );
  assert.match(source, /useTurnstileChallenge\(\)/);
  assert.match(source, /<GuestTurnstileSlot/);
  assert.match(source, /siteKey=\{turnstileSiteKey\}/);
  assert.match(source, /onToken=\{setTokenFromWidget\}/);
  assert.match(source, /resetKey=\{turnstileResetKey\}/);
  assert.match(source, /captchaToken !== ""/);
  assert.match(source, /captchaToken,/);
  assert.match(source, /receivedResponse = true/);
  assert.match(source, /if \(receivedResponse\) resetCaptchaAfterResponse\(\);/);
  assert.match(source, /else resetCaptchaAfterNetworkError\(\);/);
  assert.match(source, /checkoutErrorCopy\(errorCode\)/);
});

test("U6: .env.example declara las variables canónicas comentadas y sin valores", () => {
  const example = read(".env.example");
  assert.match(example, /^# TURNSTILE_SITE_KEY=$/m);
  assert.match(example, /^# TURNSTILE_SECRET_KEY=$/m);
  assert.equal(/^TURNSTILE_SITE_KEY=.+/m.test(example), false);
  assert.equal(/^TURNSTILE_SECRET_KEY=.+/m.test(example), false);
  assert.equal(example.includes("NEXT_PUBLIC_TURNSTILE_"), false);
});

test("U6: el módulo de Turnstile no conserva alias de secreto", () => {
  const files = listFiles("src/features/checkout/lib/turnstile");
  for (const file of files) {
    const source = read(relative(root, file));
    assert.equal(source.includes("CLOUDFLARE_TURNSTILE_SECRET_KEY"), false, file);
    assert.equal(/\bTURNSTILE_SECRET\b/.test(source), false, file);
  }
});

test("U6: ningún archivo de src ni test accede a NEXT_PUBLIC_TURNSTILE_*", () => {
  for (const dir of ["src", "tests"]) {
    const files = listFiles(dir);
    const accessors = files.filter((file) =>
      /(?:process\.env|import\.meta\.env)[^\n]*NEXT_PUBLIC_TURNSTILE_|NEXT_PUBLIC_TURNSTILE_[A-Z0-9_]+\s*(?:\?\?|\|\|)/.test(
        read(relative(root, file)),
      ),
    );
    assert.deepEqual(accessors.map((file) => relative(root, file)), [], dir);
  }
  const srcFiles = listFiles("src");
  const literal = srcFiles.filter((file) =>
    read(relative(root, file)).includes("NEXT_PUBLIC_TURNSTILE_"),
  );
  assert.deepEqual(literal.map((file) => relative(root, file)), []);
});

test("U6: env-produccion.md y despliegue-1.md no presentan alias como activos", () => {
  const docs = [
    "docs/ops/env-produccion.md",
    "docs/ops/despliegue-1.md",
    "docs/ops/dokploy-estado.md",
  ];
  for (const doc of docs) {
    const source = read(doc);
    assert.equal(source.includes("CLOUDFLARE_TURNSTILE_SECRET_KEY"), false, doc);
    assert.equal(/\bTURNSTILE_SECRET\b/.test(source), false, doc);
    assert.equal(source.includes("NEXT_PUBLIC_TURNSTILE_"), false, doc);
  }
  const envDoc = read("docs/ops/env-produccion.md");
  assert.match(envDoc, /\| `TURNSTILE_SITE_KEY` \| declarada \(comentada\) \|/);
  assert.match(envDoc, /\| `TURNSTILE_SECRET_KEY` \| declarada \(comentada\) \|/);
  const deployDoc = read("docs/ops/despliegue-1.md");
  assert.match(deployDoc, /TURNSTILE_SITE_KEY/);
  assert.match(deployDoc, /TURNSTILE_SECRET_KEY/);
});

test("U4: CAPTCHA_FAILED y éxito resetean token/resetKey; error de red conserva token", () => {
  const withToken = turnstileChallengeReducer(INITIAL_TURNSTILE_CHALLENGE, {
    type: "tokenReceived",
    token: "token-de-un-solo-uso",
  });
  for (const responseType of ["resetAfterResponse"] as const) {
    const afterCaptchaFailed = turnstileChallengeReducer(withToken, {
      type: responseType,
    });
    assert.equal(afterCaptchaFailed.token, "");
    assert.equal(afterCaptchaFailed.resetKey, 1);

    const afterSuccess = turnstileChallengeReducer(withToken, {
      type: responseType,
    });
    assert.equal(afterSuccess.token, "");
    assert.notEqual(afterSuccess.resetKey, withToken.resetKey);

    const networkError = turnstileChallengeReducer(withToken, {
      type: "resetAfterNetworkError",
    });
    assert.equal(networkError.token, "token-de-un-solo-uso");
    assert.equal(networkError.resetKey, withToken.resetKey);
  }
  // Sin token el submit queda bloqueado; con token nuevo se habilita.
  assert.equal(withToken.token.length > 0, true);
  assert.equal(
    turnstileChallengeReducer(withToken, { type: "resetAfterResponse" }).token !== "",
    false,
  );
});
