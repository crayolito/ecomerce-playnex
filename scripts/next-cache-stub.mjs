/**
 * Stub de `next/cache` para `node --test`.
 *
 * Next no publica `exports`, así que el resolver ESM de Node no encuentra
 * `next/cache` fuera del bundler. Las Server Actions se pueden ejecutar en un
 * test (authz/validación/revalidate) si `revalidatePath` queda observable en
 * vez de tocar un caché inexistente.
 *
 * Estado por proceso y deliberadamente mínimo: los tests llaman
 * `resetRevalidations()` antes de cada caso.
 */

/** Tags/paths que las actions revalidaron en el proceso actual. */
export const revalidatedPaths = [];

export function resetRevalidations() {
  revalidatedPaths.length = 0;
}

export function revalidatePath(path) {
  revalidatedPaths.push(path);
}

export function revalidateTag() {
  // No-op: la caché real de Next no existe en tests.
}

export function unstable_cache(callback) {
  return callback;
}

export function updateTag() {}

export function refresh() {}
