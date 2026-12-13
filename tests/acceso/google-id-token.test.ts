/**
 * Verificación del ID token de Google (AC-OAUTH-4/5/6) sin llamar a Google:
 * el JWKS y el token endpoint son dobles locales (fetch inyectado). Cada claim
 * inválido tiene su test, y la rotación de `kid` se prueba con una clave nueva.
 */
import assert from "node:assert/strict";
import {
  generateKeyPairSync,
  sign as signRsa,
  type KeyObject,
} from "node:crypto";
import { test } from "node:test";
import {
  GoogleClaimError,
  verifyGoogleIdToken,
  type GoogleClaimReason,
  type GoogleJwk,
} from "../../src/lib/auth/google/id-token.ts";
import {
  __resetGoogleJwksCache,
  getGoogleJwks,
  verifyGoogleIdTokenWithJwks,
} from "../../src/lib/auth/google/jwks.ts";
import { GOOGLE_JWKS_URI } from "../../src/lib/auth/google/config.ts";
import { OAUTH_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

const CLIENT_ID = "client-id-test";
const NONCE = "n".repeat(43);
const NOW = new Date("2026-12-12T10:00:00.000Z");
const NOW_SEC = Math.floor(NOW.getTime() / 1000);

type RsaKey = { kid: string; privateKey: KeyObject; jwk: GoogleJwk };

function rsaKey(kid: string): RsaKey {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const jwk = publicKey.export({ format: "jwk" }) as GoogleJwk;
  return { kid, privateKey, jwk: { ...jwk, kid, alg: "RS256", use: "sig" } };
}

const KEY1 = rsaKey("kid-1");
const KEY2 = rsaKey("kid-2");

const b64 = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

function defaultClaims(): Record<string, unknown> {
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    azp: CLIENT_ID,
    exp: NOW_SEC + 300,
    iat: NOW_SEC - 10,
    nonce: NONCE,
    sub: "google-sub-1",
    email: "User@Example.com",
    email_verified: true,
    name: "  Ana Pérez  ",
  };
}

function token(
  overrides: Record<string, unknown> = {},
  opts: { key?: RsaKey | null; header?: Record<string, unknown> } = {},
): string {
  const key = opts.key === undefined ? KEY1 : opts.key;
  const header = opts.header ?? { alg: "RS256", kid: key?.kid ?? KEY1.kid, typ: "JWT" };
  const payload = { ...defaultClaims(), ...overrides };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete payload[k];
  }
  const signingInput = `${b64(header)}.${b64(payload)}`;
  const signature =
    key === null
      ? "Zm9yZ2Vk"
      : signRsa("RSA-SHA256", Buffer.from(signingInput, "utf8"), key.privateKey).toString(
          "base64url",
        );
  return `${signingInput}.${signature}`;
}

/** Token con header/payload crudos (no necesariamente objetos) y firma válida. */
function rawToken(header: unknown, rawPayload: string, key: RsaKey | null = KEY1): string {
  const signingInput = `${b64(header)}.${rawPayload}`;
  const signature =
    key === null
      ? "Zm9yZ2Vk"
      : signRsa("RSA-SHA256", Buffer.from(signingInput, "utf8"), key.privateKey).toString(
          "base64url",
        );
  return `${signingInput}.${signature}`;
}

function verify(
  idToken: string,
  keys: GoogleJwk[] = [KEY1.jwk],
  now: Date = NOW,
) {
  return verifyGoogleIdToken({ idToken, clientId: CLIENT_ID, nonce: NONCE, keys, now });
}

function expectReason(
  idToken: string,
  reason: GoogleClaimReason,
  keys: GoogleJwk[] = [KEY1.jwk],
  now: Date = NOW,
): void {
  try {
    verify(idToken, keys, now);
    assert.fail(`debió rechazar con ${reason}`);
  } catch (error) {
    assert.ok(error instanceof GoogleClaimError, String(error));
    assert.equal(error.reason, reason);
    assert.equal(error.name, "GoogleClaimError");
    assert.equal(error.message, `google_id_token_invalid:${reason}`);
  }
}

function expectOauthFailed(error: unknown): boolean {
  return error instanceof BusinessError && error.code === OAUTH_FAILED;
}

test("AC-OAUTH-5: token válido devuelve claims normalizados", () => {
  assert.deepEqual(verify(token()), {
    sub: "google-sub-1",
    email: "user@example.com",
    emailVerified: true,
    name: "Ana Pérez",
  });
  const noName = verify(token({ name: "" }));
  assert.equal(noName.name, null);
});

test("AC-OAUTH-5: iss/aud/azp/exp/iat/nbf inválidos se rechazan", () => {
  expectReason(token({ iss: "https://evil.example" }), "ISS");
  expectReason(token({ iss: "accounts.google.com.evil" }), "ISS");
  expectReason(token({ iss: 123 }), "ISS");
  assert.ok(verify(token({ iss: "accounts.google.com" })));
  expectReason(token({ aud: "otro-client" }), "AUD");
  expectReason(token({ azp: "otro-client" }), "AZP");
  // `azp` ausente es válido (Google solo lo envía en algunos flujos).
  assert.ok(verify(token({ azp: undefined })));
  // exp: borde exacto del skew (−60 s se acepta, −61 s no).
  expectReason(token({ exp: NOW_SEC - 61 }), "EXP");
  assert.ok(verify(token({ exp: NOW_SEC - 60, iat: NOW_SEC })));
  expectReason(token({ exp: "9999999999" }), "EXP");
  expectReason(token({ exp: Number.NaN }), "EXP");
  expectReason(token({ exp: Number.POSITIVE_INFINITY }), "EXP");
  expectReason(token({ exp: undefined }), "EXP");
  // iat: no puede venir más de 60 s en el futuro.
  expectReason(token({ iat: NOW_SEC + 61 }), "IAT");
  assert.ok(verify(token({ iat: NOW_SEC + 60, exp: NOW_SEC + 300 })));
  expectReason(token({ iat: Number.NaN }), "IAT");
  expectReason(token({ iat: "x" }), "IAT");
  expectReason(token({ iat: undefined }), "IAT");
  // nbf: opcional; si viene, tolera 60 s y rechaza el resto.
  expectReason(token({ nbf: NOW_SEC + 61 }), "IAT");
  expectReason(token({ nbf: "x" }), "IAT");
  expectReason(token({ nbf: null }), "IAT");
  assert.ok(verify(token({ nbf: NOW_SEC - 120 })));
  assert.ok(verify(token({ nbf: NOW_SEC + 60, exp: NOW_SEC + 300 })));
  // Dentro del skew de 60 s se tolera.
  assert.ok(verify(token({ exp: NOW_SEC - 30, iat: NOW_SEC + 30 })));
});

test("AC-OAUTH-5: nonce, sub y email se validan", () => {
  expectReason(token({ nonce: "otro-nonce" }), "NONCE");
  expectReason(token({ nonce: NONCE + "x" }), "NONCE");
  expectReason(token({ nonce: 123 }), "NONCE");
  expectReason(token({ nonce: undefined }), "NONCE");
  expectReason(token({ sub: "   " }), "SUB");
  expectReason(token({ sub: 123 }), "SUB");
  expectReason(token({ sub: "" }), "SUB");
  expectReason(token({ email: "" }), "EMAIL");
  expectReason(token({ email: "   " }), "EMAIL");
  expectReason(token({ email: undefined }), "EMAIL");
  expectReason(token({ email: 123 }), "EMAIL");
  const normalized = verify(
    token({ sub: " sub-con-espacios ", email: " Ana@Example.COM " }),
  );
  assert.equal(normalized.sub, " sub-con-espacios ");
  assert.equal(normalized.email, "ana@example.com");
});

test("AC-OAUTH-5: name ausente o en blanco ⇒ null; texto se recorta", () => {
  for (const name of [undefined, "", "   ", 123, null]) {
    assert.equal(verify(token({ name })).name, null, String(name));
  }
  assert.equal(verify(token({ name: "  Ana  " })).name, "Ana");
});

test("AC-OAUTH-6: email_verified debe ser el booleano true", () => {
  for (const value of [false, "true", 1, null, undefined]) {
    expectReason(token({ email_verified: value }), "EMAIL_UNVERIFIED");
  }
});

test("AC-OAUTH-5: alg none/HS256 y firma inválida se rechazan", () => {
  expectReason(
    token({}, { header: { alg: "none", kid: "kid-1" } }),
    "ALG",
    [KEY1.jwk],
  );
  expectReason(
    token({}, { header: { alg: "HS256", kid: "kid-1" } }),
    "ALG",
  );
  // Firma con otra clave pero header de KEY1 ⇒ SIGNATURE.
  const forged = token({}, { key: KEY2, header: { alg: "RS256", kid: KEY1.kid } });
  expectReason(forged, "SIGNATURE");
  // Payload alterado después de firmar ⇒ SIGNATURE.
  const valid = token();
  const [h, , s] = valid.split(".");
  const alteredPayload = b64({ ...defaultClaims(), email_verified: false });
  expectReason(`${h}.${alteredPayload}.${s}`, "SIGNATURE");
});

test("AC-OAUTH-5: header/payload malformados, kid ausente o desconocido", () => {
  expectReason("solo-una-parte", "MALFORMED");
  expectReason("a.b", "MALFORMED");
  expectReason("a.b.", "MALFORMED");
  expectReason("!!!.???.***", "MALFORMED");
  // Header con JSON válido pero primitivo (no objeto) es MALFORMED.
  for (const header of [123, "texto", null, true]) {
    expectReason(rawToken(header, b64(defaultClaims())), "MALFORMED", [KEY1.jwk], NOW);
  }
  // Payload con JSON válido pero primitivo, firmado válidamente, es MALFORMED.
  for (const payload of [123, "texto", null, true]) {
    expectReason(rawToken({ alg: "RS256", kid: "kid-1" }, b64(payload)), "MALFORMED");
  }
  expectReason(rawToken({ alg: "RS256", kid: "kid-1" }, b64([1, 2])), "ISS");
  expectReason(token({}, { header: { alg: "RS256" } }), "KID");
  expectReason(token({}, { header: { alg: "RS256", kid: "" } }), "KID");
  expectReason(token({}, { header: { alg: "RS256", kid: 123 } }), "KID");
  expectReason(token({}, { header: { alg: "RS256", kid: "  " } }), "KID");
  expectReason(token({}, { key: KEY2 }), "KID", [KEY1.jwk]);
  // Una clave con otro `alg` no sirve aunque el kid coincida.
  expectReason(token(), "KID", [{ ...KEY1.jwk, alg: "RS512" }]);
  // JWK sin `alg` explícito sí vale (Google a veces lo omite).
  assert.ok(verify(token(), [{ ...KEY1.jwk, alg: undefined }]));
  // Una JWK con el kid correcto pero material inservible ⇒ KID, no firma.
  expectReason(token(), "KID", [{ kid: "kid-1", kty: "RSA", alg: "RS256" }]);
});

test("AC-OAUTH-5: JWKS cachea con TTL y refresca al vencer", async () => {
  __resetGoogleJwksCache();
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return { ok: true, json: async () => ({ keys: [KEY1.jwk] }) } as Response;
  }) as unknown as typeof fetch;

  const first = await getGoogleJwks({ fetchFn, now: () => NOW, ttlMs: 60_000 });
  assert.equal(first.keys.length, 1);
  await getGoogleJwks({ fetchFn, now: () => new Date(NOW.getTime() + 30_000) });
  assert.equal(calls, 1, "dentro del TTL no se vuelve a pedir");

  await getGoogleJwks({ fetchFn, now: () => new Date(NOW.getTime() + 60_001) });
  assert.equal(calls, 2, "vencido el TTL se refresca");
  await getGoogleJwks({ fetchFn, now: () => NOW, force: true });
  assert.equal(calls, 3, "force ignora el cache");
});

test("AC-OAUTH-5: rotación de kid ⇒ refresca UNA vez y verifica", async () => {
  __resetGoogleJwksCache();
  const idToken = token({}, { key: KEY2 });
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    const keys = calls === 1 ? [KEY1.jwk] : [KEY1.jwk, KEY2.jwk];
    return { ok: true, json: async () => ({ keys }) } as Response;
  }) as unknown as typeof fetch;

  const claims = await verifyGoogleIdTokenWithJwks(
    { idToken, clientId: CLIENT_ID, nonce: NONCE, now: NOW },
    { fetchFn, now: () => NOW },
  );
  assert.equal(claims.sub, "google-sub-1");
  assert.equal(calls, 2);
});

test("AC-OAUTH-5: un kid desconocido que sigue ausente tras refrescar ⇒ KID", async () => {
  __resetGoogleJwksCache();
  const idToken = token({}, { key: KEY2 });
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return { ok: true, json: async () => ({ keys: [KEY1.jwk] }) } as Response;
  }) as unknown as typeof fetch;

  await assert.rejects(
    verifyGoogleIdTokenWithJwks(
      { idToken, clientId: CLIENT_ID, nonce: NONCE, now: NOW },
      { fetchFn, now: () => NOW },
    ),
    (error: unknown) => error instanceof GoogleClaimError && error.reason === "KID",
  );
  assert.equal(calls, 2, "un solo refresco, sin reintentos");
});

test("AC-OAUTH-5: JWKS caído/no-JSON/sin claves ⇒ OAUTH_FAILED sin detalles", async () => {
  __resetGoogleJwksCache();
  const cases: Array<() => Promise<Response>> = [
    async () => {
      throw new Error("network down");
    },
    async () => ({ ok: false, status: 503, json: async () => ({}) }) as unknown as Response,
    async () =>
      ({ ok: true, json: async () => Promise.reject(new Error("boom")) }) as unknown as Response,
    async () => ({ ok: true, json: async () => ({ keys: [] }) }) as unknown as Response,
    async () => ({
      ok: true,
      json: async () => ({ keys: [{ kty: "EC", kid: "x", crv: "P-256" }] }),
    }) as Response,
  ];
  for (const json of cases) {
    __resetGoogleJwksCache();
    await assert.rejects(getGoogleJwks({ fetchFn: (json as unknown) as typeof fetch }), expectOauthFailed);
  }
  // El endpoint real se usa solo como constante; ningún test lo llama.
  assert.match(GOOGLE_JWKS_URI, /^https:\/\/www\.googleapis\.com\/oauth2\/v3\/certs$/);
});
