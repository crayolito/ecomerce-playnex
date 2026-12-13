/**
 * Intercambio del authorization code por ID token (AC-OAUTH-4): POST
 * form-encoded, sin secreto en la URL y timeout explícito. Fetch local.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { exchangeAuthorizationCode } from "../../src/lib/auth/google/token-exchange.ts";
import { GOOGLE_JWKS_URI } from "../../src/lib/auth/google/config.ts";
import { OAUTH_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

function expectOauthFailed(error: unknown): boolean {
  return error instanceof BusinessError && error.code === OAUTH_FAILED;
}

test("AC-OAUTH-4: el intercambio es POST form-encoded sin secret en la URL", async () => {
  const config = {
    clientId: "client-id-test",
    clientSecret: "client-secret-test",
    redirectUri: "https://shop.example/api/auth/google/callback",
    authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenEndpoint: "https://oauth2.googleapis.com/token",
    jwksUri: GOOGLE_JWKS_URI,
  };
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const fetchFn = (async (url: string, init: RequestInit) => {
    capturedUrl = url;
    capturedInit = init;
    return {
      ok: true,
      json: async () => ({ id_token: "header.payload.signature", access_token: "at" }),
    } as Response;
  }) as unknown as typeof fetch;

  const result = await exchangeAuthorizationCode(
    { code: "the-code", codeVerifier: "v".repeat(64), config },
    { fetchFn },
  );
  assert.deepEqual(result, { idToken: "header.payload.signature", accessToken: "at" });
  assert.equal(capturedUrl, config.tokenEndpoint);
  assert.equal(capturedUrl.includes("client-secret-test"), false);
  assert.equal(capturedInit?.method, "POST");
  assert.equal(
    (capturedInit?.headers as Record<string, string>)["content-type"],
    "application/x-www-form-urlencoded",
  );
  const body = capturedInit?.body as URLSearchParams;
  assert.ok(body instanceof URLSearchParams);
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("code"), "the-code");
  assert.equal(body.get("redirect_uri"), config.redirectUri);
  assert.equal(body.get("client_id"), config.clientId);
  assert.equal(body.get("client_secret"), config.clientSecret);
  assert.equal(body.get("code_verifier"), "v".repeat(64));
  assert.ok(capturedInit?.signal, "timeout explícito (≤5 s)");
});

test("AC-OAUTH-4: fallo de red, timeout o respuesta inválida ⇒ OAUTH_FAILED", async () => {
  const config = {
    clientId: "c",
    clientSecret: "s",
    redirectUri: "https://shop.example/api/auth/google/callback",
    authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenEndpoint: "https://oauth2.googleapis.com/token",
    jwksUri: GOOGLE_JWKS_URI,
  };
  const input = { code: "code", codeVerifier: "v", config };

  const failing: Array<typeof fetch> = [
    (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch,
    (async () => ({ ok: false, status: 400 }) as unknown as Response) as unknown as typeof fetch,
    (async () =>
      ({
        ok: true,
        json: async () => Promise.reject(new Error("bad json")),
      }) as unknown as Response) as unknown as typeof fetch,
    (async () => ({ ok: true, json: async () => null }) as Response) as unknown as typeof fetch,
    (async () => ({ ok: true, json: async () => ({ access_token: "at" }) }) as Response) as unknown as typeof fetch,
    (async () => ({ ok: true, json: async () => ({ id_token: "  " }) }) as Response) as unknown as typeof fetch,
  ];
  for (const fetchFn of failing) {
    await assert.rejects(exchangeAuthorizationCode(input, { fetchFn }), expectOauthFailed);
  }

  const accessTokenOmitted = (async () => ({
    ok: true,
    json: async () => ({ id_token: "t" }),
  }) as Response) as unknown as typeof fetch;
  assert.deepEqual(
    await exchangeAuthorizationCode(input, { fetchFn: accessTokenOmitted }),
    { idToken: "t", accessToken: null },
  );

  const started = Date.now();
  const hanging = ((_: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as unknown as typeof fetch;
  await assert.rejects(
    exchangeAuthorizationCode(input, { fetchFn: hanging, timeoutMs: 10 }),
    expectOauthFailed,
  );
  assert.ok(Date.now() - started < 2_000, "el timeout corta el intercambio");
});
