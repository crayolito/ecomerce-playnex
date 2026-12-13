/**
 * Bordes puros del login con Google (AC-OAUTH-1/2/3/7, AC-SEG-2/3): PKCE,
 * state firmado con TTL, allowlist de `returnTo`, URL de autorización y specs
 * de rate limit. Sin red ni Next: todo lo que se prueba acá es determinista.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  codeChallengeS256,
  createCodeVerifier,
  createOAuthNonce,
  createOAuthState,
  randomUrlSafe,
  timingSafeEqualString,
} from "../../src/lib/auth/google/pkce.ts";
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_MS,
  clearedOAuthStateCookieOptions,
  cookieSecure,
  oauthStateCookieOptions,
  signOAuthState,
  verifyOAuthState,
  type OAuthStatePayload,
} from "../../src/lib/auth/google/state.ts";
import {
  ALLOWED_RETURN_PATHS,
  buildAuthorizationUrl,
  safeReturnTo,
} from "../../src/lib/auth/google/authorize-url.ts";
import {
  GOOGLE_JWKS_URI,
  GOOGLE_SCOPE,
  googleOAuthConfig,
  requireGoogleOAuthConfig,
} from "../../src/lib/auth/google/config.ts";
import {
  GOOGLE_CALLBACK_IP,
  GOOGLE_START_IP,
  GOOGLE_UNLINK_USER,
  googleCallbackIpSpec,
  googleStartIpSpec,
  googleUnlinkUserSpec,
} from "../../src/lib/auth/google/rate-limit.ts";
import { CONFIG_MISSING, OAUTH_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

const SECRET = "test-secret-no-real";
const T0 = new Date("2026-12-12T10:00:00.000Z");

function payload(overrides: Partial<OAuthStatePayload> = {}): OAuthStatePayload {
  return {
    state: createOAuthState(),
    nonce: createOAuthNonce(),
    verifier: createCodeVerifier(),
    intent: "login",
    userId: null,
    returnTo: "/cuenta",
    iat: T0.getTime(),
    ...overrides,
  };
}

test("AC-OAUTH-1: state/nonce ≥32 bytes y verifier 43–128 chars", () => {
  for (let i = 0; i < 50; i++) {
    const state = createOAuthState();
    const nonce = createOAuthNonce();
    const verifier = createCodeVerifier();
    // base64url de 32 bytes = 43 chars (sin padding).
    assert.equal(state.length, 43);
    assert.equal(nonce.length, 43);
    assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  }
  const sample = new Set(Array.from({ length: 100 }, () => createOAuthState()));
  assert.equal(sample.size, 100, "el CSPRNG no debe repetir state");
});

test("AC-OAUTH-1: randomUrlSafe rechaza entropía insuficiente", () => {
  assert.throws(() => randomUrlSafe(15), /randomUrlSafe: bytes insuficientes/);
  assert.throws(() => randomUrlSafe(1.5), /bytes insuficientes/);
  // 16 bytes es el mínimo exacto: base64url de 16 bytes = 22 chars sin padding.
  const min = randomUrlSafe(16);
  assert.match(min, /^[A-Za-z0-9_-]{22}$/);
});

test("AC-OAUTH-1: code_challenge = S256(verifier) (vector RFC 7636)", () => {
  assert.equal(
    codeChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
  // Sin padding y url-safe.
  assert.doesNotMatch(codeChallengeS256("abc"), /[+/=]/);
});

test("AC-OAUTH-3: comparación de state/nonce es timing-safe y estricta", () => {
  assert.equal(timingSafeEqualString("abc", "abc"), true);
  assert.equal(timingSafeEqualString("abc", "abd"), false);
  assert.equal(timingSafeEqualString("abc", "abcd"), false);
  assert.equal(timingSafeEqualString("", ""), true);
});

test("AC-OAUTH-3: state firmado verifica con el mismo secreto", () => {
  const p = payload();
  const signed = signOAuthState(p, SECRET);
  assert.deepEqual(verifyOAuthState(signed, SECRET, T0), p);
});

test("AC-OAUTH-3: firma adulterada, secreto ajeno o formato roto ⇒ null", () => {
  const signed = signOAuthState(payload(), SECRET);
  const [body, signature] = signed.split(".");
  const tampered = Buffer.from(
    JSON.stringify({ ...payload(), intent: "link", userId: "attacker" }),
    "utf8",
  ).toString("base64url");
  assert.equal(verifyOAuthState(`${tampered}.${signature}`, SECRET, T0), null);
  assert.equal(verifyOAuthState(signed, "otro-secreto", T0), null);
  assert.equal(verifyOAuthState(`${body}.`, SECRET, T0), null);
  assert.equal(verifyOAuthState(body ?? "", SECRET, T0), null);
  assert.equal(verifyOAuthState("a.b.c", SECRET, T0), null);
  assert.equal(verifyOAuthState("!!!.???", SECRET, T0), null);
});

test("AC-OAUTH-3: state vence a los 10 min (reloj congelado)", () => {
  const p = payload();
  const signed = signOAuthState(p, SECRET);
  assert.ok(verifyOAuthState(signed, SECRET, new Date(T0.getTime() + OAUTH_STATE_TTL_MS)));
  assert.equal(
    verifyOAuthState(signed, SECRET, new Date(T0.getTime() + OAUTH_STATE_TTL_MS + 1)),
    null,
  );
  // El skew de 60 s solo tolera `iat` adelantado, no extiende el TTL.
  assert.ok(verifyOAuthState(signed, SECRET, new Date(T0.getTime() + 60_000)));
  assert.ok(verifyOAuthState(signed, SECRET, new Date(T0.getTime() + 60_001)));
});

test("AC-OAUTH-3: payload bien firmado pero inválido se rechaza", () => {
  const cases: Array<[string, OAuthStatePayload]> = [
    ["state corto", payload({ state: "x".repeat(42) })],
    ["nonce corto", payload({ nonce: "x".repeat(42) })],
    ["verifier corto", payload({ verifier: "a".repeat(42) })],
    ["verifier largo", payload({ verifier: "a".repeat(129) })],
    ["verifier con chars inválidos", payload({ verifier: "a".repeat(42) + "+" })],
    ["verifier con prefijo inválido", payload({ verifier: "!" + "a".repeat(43) })],
    ["verifier con sufijo inválido", payload({ verifier: "a".repeat(43) + "!" })],
    ["intent desconocido", payload({ intent: "other" as never })],
    ["link sin userId", payload({ intent: "link", userId: null })],
    ["link con userId vacío", payload({ intent: "link", userId: "   " })],
    ["login con userId", payload({ userId: "u1" })],
    ["returnTo externo", payload({ returnTo: "https://evil.example" })],
    ["returnTo con espacios alrededor", payload({ returnTo: " /cuenta " })],
    ["returnTo sin allowlist", payload({ returnTo: "/carrito" })],
    ["iat futuro > skew", payload({ iat: T0.getTime() + 61_000 })],
    ["iat no numérico", payload({ iat: Number.NaN })],
    ["iat infinito", payload({ iat: Number.POSITIVE_INFINITY })],
    ["iat nulo", payload({ iat: null as never })],
  ];
  for (const [label, p] of cases) {
    const signed = signOAuthState(p, SECRET);
    assert.equal(verifyOAuthState(signed, SECRET, T0), null, label);
  }
  // Bordes aceptados: 43/128 chars de verifier, skew exacto e `iat` de ahora.
  for (const verifier of ["a".repeat(43), "a".repeat(128)]) {
    const signed = signOAuthState(payload({ verifier }), SECRET);
    assert.equal(verifyOAuthState(signed, SECRET, T0)?.verifier, verifier);
  }
  const atSkew = signOAuthState(payload({ iat: T0.getTime() + 60_000 }), SECRET);
  assert.ok(verifyOAuthState(atSkew, SECRET, T0));
  const atTtl = signOAuthState(payload({ iat: T0.getTime() - OAUTH_STATE_TTL_MS }), SECRET);
  assert.ok(verifyOAuthState(atTtl, SECRET, T0));
  const query = signOAuthState(payload({ returnTo: "/cuenta/ajustes?tab=seguridad" }), SECRET);
  assert.equal(verifyOAuthState(query, SECRET, T0)?.returnTo, "/cuenta/ajustes?tab=seguridad");
  const okLink = signOAuthState(payload({ intent: "link", userId: "u1" }), SECRET);
  assert.equal(verifyOAuthState(okLink, SECRET, T0)?.userId, "u1");
  const okLogin = signOAuthState(payload(), SECRET);
  assert.equal(verifyOAuthState(okLogin, SECRET, T0)?.userId, null);
});

test("AC-OAUTH-3: firma con partes vacías o base64 inválido ⇒ null", () => {
  const signed = signOAuthState(payload(), SECRET);
  const [body, signature] = signed.split(".");
  // Un solo separador se conserva, pero body o firma vacíos no verifican.
  assert.equal(verifyOAuthState(`.${signature ?? ""}`, SECRET, T0), null);
  assert.equal(verifyOAuthState(`${body}.`, SECRET, T0), null);
  assert.equal(verifyOAuthState(".", SECRET, T0), null);
  // Body con base64 válido pero JSON primitivo (no objeto) no es payload.
  for (const primitive of [123, "texto", null, true, [1, 2]]) {
    const raw = Buffer.from(JSON.stringify(primitive), "utf8").toString("base64url");
    const sig = createHmac("sha256", SECRET).update(raw, "utf8").digest("base64url");
    assert.equal(verifyOAuthState(`${raw}.${sig}`, SECRET, T0), null, String(primitive));
  }
});

test("AC-SEG-2: cookie de state HttpOnly/Lax/Secure y TTL de 10 min", () => {
  assert.equal(OAUTH_STATE_COOKIE, "playnex_oauth_state");
  assert.deepEqual(oauthStateCookieOptions({ NODE_ENV: "test" }), {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  assert.equal(cookieSecure({ NODE_ENV: "production" }), true);
  assert.equal(cookieSecure({ NODE_ENV: "production", PLAYNEX_COOKIE_SECURE: "0" }), true);
  assert.equal(cookieSecure({ NODE_ENV: "test", PLAYNEX_COOKIE_SECURE: "1" }), true);
  assert.equal(cookieSecure({ NODE_ENV: "test", PLAYNEX_COOKIE_SECURE: "true" }), false);
  assert.equal(cookieSecure({ NODE_ENV: "test" }), false);
  assert.equal(oauthStateCookieOptions({ NODE_ENV: "production" }).secure, true);
  assert.deepEqual(clearedOAuthStateCookieOptions({ NODE_ENV: "production" }), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
});

test("AC-OAUTH-7: safeReturnTo solo permite rutas internas allowlist", () => {
  for (const path of ALLOWED_RETURN_PATHS) {
    assert.equal(safeReturnTo(path), path);
  }
  assert.equal(safeReturnTo("/cuenta?tab=ajustes"), "/cuenta?tab=ajustes");
  const rejected = [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "/cuenta/../admin",
    "/admin",
    "/cuenta/ajustes%0d%0aSet-Cookie:x",
    "",
  ];
  for (const raw of rejected) {
    assert.equal(safeReturnTo(raw), "/cuenta", raw);
  }
  assert.equal(safeReturnTo(null, "/"), "/");
  assert.equal(safeReturnTo("https://evil.example", "/cuenta/ajustes"), "/cuenta/ajustes");
  assert.equal(safeReturnTo(undefined, "/"), "/");
  // Se recorta el valor crudo antes de decidir.
  assert.equal(safeReturnTo(" /cuenta ", "/"), "/cuenta");
  // Backslash o caracteres de control en el query no se reflejan nunca.
  assert.equal(safeReturnTo("/cuenta?x=\\evil", "/"), "/");
  assert.equal(safeReturnTo("/cuenta?x=\u0000", "/"), "/");
  assert.equal(safeReturnTo("/cuenta?tab=ajustes", "/"), "/cuenta?tab=ajustes");
  // Query/hash se descartan solo para comparar contra la allowlist.
  assert.equal(safeReturnTo("/cuenta#top", "/"), "/cuenta#top");
});

test("AC-OAUTH-2: la URL de autorización usa exactamente los params OAuth", () => {
  const config = {
    clientId: "client-123",
    clientSecret: "super-secret",
    redirectUri: "https://shop.example/api/auth/google/callback",
    authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenEndpoint: "https://oauth2.googleapis.com/token",
    jwksUri: GOOGLE_JWKS_URI,
  };
  const url = new URL(
    buildAuthorizationUrl({
      config,
      state: "s".repeat(43),
      nonce: "n".repeat(43),
      codeChallenge: "challenge",
      intent: "login",
    }),
  );
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "client-123");
  assert.equal(url.searchParams.get("redirect_uri"), config.redirectUri);
  assert.equal(url.searchParams.get("scope"), GOOGLE_SCOPE);
  assert.equal(url.searchParams.get("state"), "s".repeat(43));
  assert.equal(url.searchParams.get("nonce"), "n".repeat(43));
  assert.equal(url.searchParams.get("code_challenge"), "challenge");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(url.toString().includes("super-secret"), false, "el secret no viaja en la URL");
  assert.equal(url.searchParams.get("access_type"), null);

  const link = new URL(
    buildAuthorizationUrl({
      config,
      state: "s".repeat(43),
      nonce: "n".repeat(43),
      codeChallenge: "c",
      intent: "link",
    }),
  );
  assert.equal(link.searchParams.get("prompt"), "login");
});

test("AC-SEG-2: config fail-closed y solo por nombre de variable", () => {
  assert.equal(googleOAuthConfig({ NODE_ENV: "test" }), null);
  assert.equal(googleOAuthConfig({ NODE_ENV: "test", GOOGLE_CLIENT_ID: "  " }), null);
  assert.equal(googleOAuthConfig({ NODE_ENV: "test", GOOGLE_CLIENT_ID: "id" }), null);

  const config = googleOAuthConfig({
    NODE_ENV: "test",
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    NEXT_PUBLIC_APP_URL: "https://shop.example",
  });
  assert.ok(config);
  assert.equal(config.clientId, "id");
  assert.equal(config.clientSecret, "secret");
  assert.equal(config.redirectUri, "https://shop.example/api/auth/google/callback");
  assert.equal(config.redirectUri.endsWith("/"), false);
  assert.equal(config.jwksUri, GOOGLE_JWKS_URI);

  try {
    requireGoogleOAuthConfig({ NODE_ENV: "test" });
    assert.fail("debió fallar sin configuración");
  } catch (error) {
    assert.ok(error instanceof BusinessError);
    assert.equal(error.code, CONFIG_MISSING);
    // El copy público no filtra el nombre de las variables.
    assert.equal(error.detail.includes("GOOGLE_CLIENT_SECRET"), false);
  }
});

test("AC-SEG-3: specs de rate limit por borde", () => {
  assert.equal(GOOGLE_START_IP.limit, 10);
  assert.equal(GOOGLE_CALLBACK_IP.limit, 20);
  assert.equal(GOOGLE_UNLINK_USER.limit, 5);
  assert.equal(googleStartIpSpec("1.2.3.4").key, "google:start:ip:1.2.3.4");
  assert.equal(googleCallbackIpSpec(null).key, "google:callback:ip:0.0.0.0");
  assert.equal(googleUnlinkUserSpec("u1").key, "google:unlink:user:u1");
});

test("AC-OAUTH-3: fallo genérico no enumera (código público único)", () => {
  const error = new BusinessError(OAUTH_FAILED);
  assert.equal(error.code, OAUTH_FAILED);
  assert.match(error.detail, /No pudimos completar el ingreso con Google/);
  for (const leak of ["no existe", "suspendida", "otro usuario", "identidad"]) {
    assert.equal(error.detail.toLowerCase().includes(leak), false, leak);
  }
});
