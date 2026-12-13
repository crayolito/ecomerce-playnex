/**
 * Stub de `next/headers` para `node --test`.
 *
 * Next no expone un mapa `exports`, así que el resolver ESM de Node no puede
 * encontrar `next/headers` fuera del bundler. Por defecto el stub FALLA: los
 * tests de sesión inyectan el plaintext (`getSession({ plaintext })`) y nunca
 * deben leer el cookie jar real.
 *
 * Excepción explícita: los tests que ejecutan una Server Action completa
 * (authz por cookie, `x-forwarded-for`) opt-in con
 * `globalThis.__PLAYNEX_HEADERS_CONTEXT__ = { cookies, headers }`. Si no está
 * seteado, sigue fallando fuerte en vez de devolver un valor inventado.
 */

function context() {
  return globalThis.__PLAYNEX_HEADERS_CONTEXT__;
}

export async function cookies() {
  const ctx = context();
  if (!ctx) {
    throw new Error(
      "next/headers stub: el test debe inyectar plaintext (getSession({ plaintext })) en vez de leer cookies.",
    );
  }
  return ctx.cookies;
}

export async function headers() {
  const ctx = context();
  if (!ctx) {
    throw new Error(
      "next/headers stub: el test no debe depender de headers reales.",
    );
  }
  return ctx.headers;
}
