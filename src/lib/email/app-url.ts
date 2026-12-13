/**
 * App URL pública y guard de producción. Isomorfo como el resto del motor: lo
 * usa el renderer, la preview del Admin y los links de los correos.
 *
 * `NEXT_PUBLIC_APP_URL` se inlinea en build: un guard solo de runtime no repara
 * un build sin la variable, por eso `next.config.ts` llama a
 * `assertPublicAppUrl(env, { mode: "build" })`.
 */

export type EnvLike = Readonly<Record<string, string | undefined>>;

/** Fallback de desarrollo, explícito: nunca se usa en producción. */
export const DEV_APP_URL = "http://localhost:3000";

const ENV_EXAMPLE = "https://playnexstore.com";

function withoutTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function isLoopback(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "0.0.0.0"
  );
}

/** Normaliza una base absoluta http/https; `null` si no sirve para un correo. */
function normalizeAppUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.hostname.length === 0) return null;
  if (parsed.username || parsed.password) return null;
  return withoutTrailingSlashes(raw);
}

/** Base de links; en desarrollo cae a `DEV_APP_URL` de forma documentada. */
export function getAppUrl(env: EnvLike = process.env): string {
  const raw = env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return DEV_APP_URL;
  return withoutTrailingSlashes(raw);
}

/**
 * Base de links de producción. Sin la variable en producción falla con un
 * mensaje accionable (build o runtime); en desarrollo devuelve el fallback.
 */
export function assertPublicAppUrl(
  env: EnvLike,
  opts: { mode: "build" | "runtime" },
): string {
  const raw = env.NEXT_PUBLIC_APP_URL?.trim();
  const isProduction = env.NODE_ENV === "production";
  const phase = opts.mode === "build" ? "el build" : "runtime";

  if (!raw) {
    if (!isProduction) return DEV_APP_URL;
    throw new Error(
      `[app-url] Falta NEXT_PUBLIC_APP_URL en ${phase} de producción: los links de los correos no pueden apuntar a localhost. Definila con el dominio público de la tienda (por ejemplo ${ENV_EXAMPLE}) en el entorno de deploy.`,
    );
  }

  const normalized = normalizeAppUrl(raw);
  if (!normalized) {
    throw new Error(
      `[app-url] NEXT_PUBLIC_APP_URL no es una URL absoluta http/https válida (valor: "${raw}"). Usá el dominio público, por ejemplo ${ENV_EXAMPLE}.`,
    );
  }

  if (isProduction && isLoopback(new URL(normalized).hostname)) {
    throw new Error(
      `[app-url] NEXT_PUBLIC_APP_URL apunta a localhost en producción (valor: "${raw}"): los links de los correos llegarían a ninguna parte. Usá el dominio público, por ejemplo ${ENV_EXAMPLE}.`,
    );
  }

  return normalized;
}
