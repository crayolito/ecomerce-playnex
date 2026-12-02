/**
 * Stub de `next/headers` para `node --test`.
 *
 * Next no expone un mapa `exports`, así que el resolver ESM de Node no puede
 * encontrar `next/headers` fuera del bundler. Los tests de sesión inyectan el
 * plaintext (`getSession({ plaintext })`) y nunca deben leer el cookie jar real:
 * si alguien lo intenta, falla explícito en vez de devolver un valor inventado.
 */
export async function cookies() {
  throw new Error(
    "next/headers stub: el test debe inyectar plaintext (getSession({ plaintext })) en vez de leer cookies.",
  );
}

export async function headers() {
  throw new Error(
    "next/headers stub: el test no debe depender de headers reales.",
  );
}
