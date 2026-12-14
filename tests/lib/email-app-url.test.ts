import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { appBaseUrl, verifyEmailUrl } from "../../src/lib/account/links";
import {
  assertPublicAppUrl,
  DEV_APP_URL,
  getAppUrl,
} from "../../src/lib/email/app-url";
import {
  getAppUrl as getEmailLinksAppUrl,
  getOrdersUrl,
  getSupportUrl,
} from "../../emails/lib/email-links";

const CHECK_PUBLIC_ENV = fileURLToPath(
  new URL("../../scripts/check-public-env.mjs", import.meta.url),
);
const EMAIL_LINKS = fileURLToPath(
  new URL("../../emails/lib/email-links.ts", import.meta.url),
);
const emailLinksSource = readFileSync(EMAIL_LINKS, "utf8");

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

test("AC-EM-23: los links de los previews ya no declaran un fallback propio", () => {
  // El fallback vive en un solo lugar (`src/lib/email/app-url.ts`); el módulo de
  // los previews no puede volver a inventar un localhost productivo.
  assert.ok(
    emailLinksSource.includes('from "../../src/lib/email/app-url"'),
    "emails/lib/email-links.ts debe importar la base compartida",
  );
  assert.ok(
    !emailLinksSource.includes("http://localhost:3000"),
    "emails/lib/email-links.ts no declara localhost propio",
  );
  assert.ok(
    !emailLinksSource.includes("FALLBACK_APP_URL"),
    "emails/lib/email-links.ts no declara un fallback paralelo",
  );
});

test("AC-EM-23: los links de los previews siguen el base compartido", () => {
  assert.equal(getEmailLinksAppUrl(DEV), DEV_APP_URL);
  assert.equal(
    getEmailLinksAppUrl({ ...PROD, NEXT_PUBLIC_APP_URL: `${PUBLIC_URL}/` }),
    PUBLIC_URL,
  );

  const previous = process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.NEXT_PUBLIC_APP_URL;
  try {
    assert.equal(getOrdersUrl(), `${DEV_APP_URL}/cuenta/ordenes`);
    assert.equal(getSupportUrl(), `${DEV_APP_URL}/soporte`);

    process.env.NEXT_PUBLIC_APP_URL = `${PUBLIC_URL}/`;
    assert.equal(getOrdersUrl(), `${PUBLIC_URL}/cuenta/ordenes`);
    assert.equal(getSupportUrl(), `${PUBLIC_URL}/soporte`);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previous;
  }
});

test("AC-EM-23: los links de Cuenta en desarrollo mantienen el fallback documentado", () => {
  assert.equal(appBaseUrl(DEV), DEV_APP_URL);
  assert.equal(
    appBaseUrl({ ...DEV, NEXT_PUBLIC_APP_URL: `${PUBLIC_URL}/` }),
    PUBLIC_URL,
  );
  assert.equal(
    verifyEmailUrl("token con espacio", DEV),
    `${DEV_APP_URL}/verificar-correo?token=token%20con%20espacio`,
  );
});

test("AC-EM-23: los links de Cuenta en producción fallan sin la variable", () => {
  assert.throws(
    () => appBaseUrl(PROD),
    /Falta NEXT_PUBLIC_APP_URL en runtime/,
  );
  assert.throws(
    () => verifyEmailUrl("token", PROD),
    /Falta NEXT_PUBLIC_APP_URL en runtime/,
  );
  assert.throws(
    () => appBaseUrl({ ...PROD, NEXT_PUBLIC_APP_URL: "http://localhost:3000" }),
    /apunta a localhost en producción/,
  );
});

test("AC-EM-23: los links de Cuenta en producción usan el dominio público", () => {
  const env = { ...PROD, NEXT_PUBLIC_APP_URL: `${PUBLIC_URL}/` };
  assert.equal(appBaseUrl(env), PUBLIC_URL);
  assert.equal(
    verifyEmailUrl("token con espacio", env),
    `${PUBLIC_URL}/verificar-correo?token=token%20con%20espacio`,
  );
});

test("AC-EM-23: check-public-env sale 1 sin la variable y 0 con ella", () => {
  const envWithout = { ...process.env };
  delete envWithout.NEXT_PUBLIC_APP_URL;

  const missing = spawnSync(process.execPath, [CHECK_PUBLIC_ENV], {
    env: envWithout,
    encoding: "utf8",
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Falta NEXT_PUBLIC_APP_URL en el build/);

  const ok = spawnSync(process.execPath, [CHECK_PUBLIC_ENV], {
    env: { ...envWithout, NEXT_PUBLIC_APP_URL: PUBLIC_URL },
    encoding: "utf8",
  });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /OK/);

  const loopback = spawnSync(process.execPath, [CHECK_PUBLIC_ENV], {
    env: { ...envWithout, NEXT_PUBLIC_APP_URL: DEV_APP_URL },
    encoding: "utf8",
  });
  assert.equal(loopback.status, 1);
  assert.match(loopback.stderr, /apunta a localhost en producción/);
});
