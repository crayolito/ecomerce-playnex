import "server-only";
import { isIP } from "node:net";

const FORWARDED_FOR_HEADER = "x-forwarded-for";

/**
 * Cantidad de proxies confiables declarada por el deploy (`TRUST_PROXY_HOPS`).
 * Falla cerrado (`null`) si falta o no es un entero positivo: sin saber cuántos
 * hops confiar, el extremo izquierdo de `x-forwarded-for` lo controla el cliente.
 */
export function parseTrustProxyHops(raw: string | null | undefined): number | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!/^[1-9]\d*$/.test(value)) return null;
  const hops = Number(value);
  return Number.isSafeInteger(hops) ? hops : null;
}

/**
 * Toma el hop confiable contando desde la derecha: `trustedHops = 1` devuelve el
 * último valor (el que agregó el proxy de borde), nunca el extremo izquierdo que
 * puede spoofear el cliente. Devuelve `null` si no hay hops suficientes o el
 * candidato no es una IP válida (`isIP`).
 */
export function clientIpFromForwardedFor(
  forwardedFor: string | null | undefined,
  trustedHops: number | null,
): string | null {
  if (!forwardedFor) return null;
  const hops = trustedHops ?? 0;
  if (!Number.isSafeInteger(hops) || hops < 1) return null;
  // `.at(-n)` cuenta desde la derecha; fuera de rango devuelve undefined → null.
  const candidate = forwardedFor
    .split(",")
    .map((value) => value.trim())
    .at(-hops);
  return candidate && isIP(candidate) !== 0 ? candidate : null;
}

/**
 * Fuente única de la IP del cliente en el servidor. Sirve para `Request`
 * (Route Handlers) y para `{ headers: await headers() }` (Server Actions).
 */
export function resolveClientIp(
  request: { headers: Headers },
  rawTrustProxyHops: string | null | undefined = process.env.TRUST_PROXY_HOPS,
): string | null {
  return clientIpFromForwardedFor(
    request.headers.get(FORWARDED_FOR_HEADER),
    parseTrustProxyHops(rawTrustProxyHops),
  );
}
