import assert from "node:assert/strict";
import test from "node:test";
import { appBaseUrl, verifyEmailUrl } from "../../src/lib/account/links";
import {
  assertPublicAppUrl,
  DEV_APP_URL,
  getAppUrl,
} from "../../src/lib/email/app-url";
import {
  getAppUrl as getEmailLinksAppUrl,
  getOrdersUrl,
  resolvePublicHref,
} from "../../emails/lib/email-links";

const PROD = { NODE_ENV: "production" } as const;
const DEV = { NODE_ENV: "development" } as const;
const PUBLIC_URL = "https://playnexstore.com";

test("AC-EM-23: development sin la variable usa el fallback documentado", () => {
  assert.equal(DEV_APP_URL, "http://localhost:3000");
  assert.equal(getAppUrl(DEV), DEV_APP_URL);
  assert.equal(getAppUrl({ ...DEV, NEXT_PUBLIC_APP_URL: "   " }), DEV_APP_URL);
  assert.equal(assertPublicAppUrl(DEV, { mode: "build" }), DEV_APP_URL);
  assert.equal(assertPublicAppUrl(DEV, { mode: "runtime" }), DEV_APP_URL);
});

test("AC-EM-23: production sin la variable falla en build con mensaje accionable", () => {
  assert.throws(
    () => assertPublicAppUrl(PROD, { mode: "build" }),
    (error: Error) => {
      assert.match(error.message, /Falta NEXT_PUBLIC_APP_URL en el build/);
      assert.match(error.message, /localhost/);
      assert.match(error.message, /https:\/\/playnexstore\.com/);
      return true;
    },
  );
});

test("AC-EM-23: production sin la variable falla en runtime, nunca localhost", () => {
  assert.throws(
    () => assertPublicAppUrl(PROD, { mode: "runtime" }),
    /Falta NEXT_PUBLIC_APP_URL en runtime/,
  );
});

test("AC-EM-23: production con la variable devuelve la base absoluta", () => {
  const env = { ...PROD, NEXT_PUBLIC_APP_URL: `${PUBLIC_URL}/` };
  assert.equal(assertPublicAppUrl(env, { mode: "build" }), PUBLIC_URL);
  assert.equal(assertPublicAppUrl(env, { mode: "runtime" }), PUBLIC_URL);
  assert.equal(getAppUrl(env), PUBLIC_URL);
  assert.equal(
    getAppUrl({ ...PROD, NEXT_PUBLIC_APP_URL: `  ${PUBLIC_URL}  ` }),
    PUBLIC_URL,
  );
});

test("AC-EM-23: una base inválida falla en cualquier modo", () => {
  for (const value of [
    "localhost:3000",
    "not a url",
    "javascript:alert(1)",
    "ftp://playnexstore.com",
    "https://user:pass@playnexstore.com",
    "/relative/path",
  ]) {
    const env = { NEXT_PUBLIC_APP_URL: value, NODE_ENV: "development" };
    assert.throws(
      () => assertPublicAppUrl(env, { mode: "runtime" }),
      /no es una URL absoluta http\/https válida/,
      value,
    );
  }
});

test("AC-EM-23: producción rechaza un loopback explícito", () => {
  for (const value of [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://0.0.0.0:3000",
  ]) {
    const env = { NEXT_PUBLIC_APP_URL: value, NODE_ENV: "production" };
    assert.throws(
      () => assertPublicAppUrl(env, { mode: "build" }),
      /apunta a localhost en producción/,
      value,
    );
    assert.equal(
      assertPublicAppUrl({ ...env, NODE_ENV: "development" }, { mode: "build" }),
      value,
    );
  }
});

test("[PATH-DEBT] caracterización: emails/lib/email-links.ts cae silencioso a localhost", () => {
  const previous = process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.NEXT_PUBLIC_APP_URL;
  try {
    assert.equal(getEmailLinksAppUrl(), "http://localhost:3000");
    assert.equal(getOrdersUrl(), "http://localhost:3000/cuenta/ordenes");
    assert.equal(resolvePublicHref("/soporte"), "http://localhost:3000/soporte");

    process.env.NEXT_PUBLIC_APP_URL = "https://playnexstore.com/";
    assert.equal(getEmailLinksAppUrl(), "https://playnexstore.com");
    assert.equal(getOrdersUrl(), "https://playnexstore.com/cuenta/ordenes");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previous;
  }
});

test("[PATH-DEBT] caracterización: src/lib/account/links.ts cae silencioso a localhost", () => {
  assert.equal(appBaseUrl({ NODE_ENV: "development" }), "http://localhost:3000");
  assert.equal(
    appBaseUrl({
      NODE_ENV: "development",
      NEXT_PUBLIC_APP_URL: "https://playnexstore.com/",
    }),
    "https://playnexstore.com",
  );
  assert.equal(
    verifyEmailUrl("token con espacio", { NODE_ENV: "development" }),
    "http://localhost:3000/verificar-correo?token=token%20con%20espacio",
  );
});
