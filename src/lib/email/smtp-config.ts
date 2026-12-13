import "server-only";

/**
 * Configuración SMTP leída **solo** de entorno (nunca de la DB): el password no
 * se guarda ni se serializa. Este módulo devuelve el objeto completo únicamente
 * para el transporte; hacia afuera del proceso solo sale `{ configured }`.
 *
 * Espeja el contrato vigente de `createSmtpTransportFromEnv` (puerto 465/TLS por
 * defecto, `SMTP_SECURE` true/1) y agrega remitente, EHLO y dominio del
 * `Message-ID` para la entregabilidad (specs/plantillas-correo D7/D9).
 */

export const SMTP_DEFAULTS = {
  port: 465,
  secure: true,
  fromName: "PlayNexStore",
} as const;

/**
 * Dominio de respaldo para `EHLO`/`Message-ID` cuando el remitente resuelve a
 * loopback (`dev@localhost`): un EHLO `localhost` no sirve en producción.
 * Es el dominio confirmado del producto (specs/plantillas-correo).
 */
const FALLBACK_DOMAIN = "playnexstore.com";

export type SmtpRuntimeConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  fromName: string;
  helo: string;
  replyTo: string | null;
  messageIdDomain: string;
};

/** Estado apto para el Admin: un booleano, jamás un valor de configuración. */
export type SmtpStatus = { configured: boolean };

function trimOrEmpty(value: string | undefined): string {
  return value?.trim() ?? "";
}

function parsePort(raw: string | undefined): number {
  const parsed = Number(trimOrEmpty(raw) || String(SMTP_DEFAULTS.port));
  // Mismo criterio que el transporte actual: entero positivo o el default.
  return Number.isInteger(parsed) && parsed > 0 ? parsed : SMTP_DEFAULTS.port;
}

/** `true` solo con `true`/`1`; cualquier otro valor (o ausente) queda en `false`. */
function parseSecure(raw: string | undefined): boolean {
  const secureRaw = (raw ?? String(SMTP_DEFAULTS.secure)).trim().toLowerCase();
  return secureRaw === "true" || secureRaw === "1";
}

function hostnameOf(address: string): string | null {
  const at = address.lastIndexOf("@");
  if (at <= 0 || at === address.length - 1) return null;
  const host = address.slice(at + 1).trim().toLowerCase();
  if (host.length === 0 || /\s/.test(host)) return null;
  if (host.startsWith(".") || host.endsWith(".")) return null;
  return host;
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "0.0.0.0"
  );
}

/** `SMTP_HELO` si es usable; si no, el dominio del remitente; nunca `localhost`. */
function resolveHelo(configured: string, fromDomain: string | null): string {
  if (configured.length > 0 && !isLoopbackHost(configured)) return configured;
  if (fromDomain !== null && !isLoopbackHost(fromDomain)) return fromDomain;
  return FALLBACK_DOMAIN;
}

/**
 * Config completa o `null` si falta alguna de las tres credenciales
 * (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`). No lanza: la falta de config es una
 * condición esperada que el adapter traduce a `SMTP_CONFIG_MISSING`.
 */
export function readSmtpConfig(
  env: NodeJS.ProcessEnv = process.env,
): SmtpRuntimeConfig | null {
  const host = trimOrEmpty(env.SMTP_HOST);
  const user = trimOrEmpty(env.SMTP_USER);
  const pass = trimOrEmpty(env.SMTP_PASS);
  if (host.length === 0 || user.length === 0 || pass.length === 0) return null;

  const from = trimOrEmpty(env.SMTP_FROM) || user;
  const fromDomain = hostnameOf(from);
  const fromName = trimOrEmpty(env.SMTP_FROM_NAME) || SMTP_DEFAULTS.fromName;

  return {
    host,
    port: parsePort(env.SMTP_PORT),
    secure: parseSecure(env.SMTP_SECURE),
    user,
    pass,
    from,
    fromName,
    helo: resolveHelo(trimOrEmpty(env.SMTP_HELO), fromDomain),
    replyTo: trimOrEmpty(env.SMTP_REPLY_TO) || null,
    messageIdDomain: fromDomain ?? hostnameOf(user) ?? FALLBACK_DOMAIN,
  };
}

/** Coherente con `readSmtpConfig`: `true` solo si el envío puede autenticarse. */
export function isSmtpConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return readSmtpConfig(env) !== null;
}

/** Única forma de exponer el estado al Admin/Configuración: sin valores. */
export function readSmtpStatus(env: NodeJS.ProcessEnv = process.env): SmtpStatus {
  return { configured: isSmtpConfigured(env) };
}
