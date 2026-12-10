import { timingSafeEqual } from "node:crypto";
import { INTERNAL_TICK_UNAUTHORIZED } from "../errors/codes";
import { BusinessError, toProblemResponse } from "../errors/problem";

/**
 * Comparación en tiempo constante. Longitudes distintas fallan sin comparar
 * (nunca se filtra el prefijo correcto por timing).
 */
export function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Gate único de los ticks internos (un solo lugar, un solo control).
 * Devuelve la respuesta 401 cuando hay que cortar, o `null` si el request
 * está autorizado. Sin `CRON_SECRET` falla cerrado.
 */
export function requireCronBearer(
  req: Request,
  instance: string,
  unauthorizedCode: string = INTERNAL_TICK_UNAUTHORIZED,
): Response | null {
  const expected = (process.env.CRON_SECRET ?? "").trim();
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!expected || !token || !secretsEqual(token, expected)) {
    return toProblemResponse(new BusinessError(unauthorizedCode), { instance });
  }
  return null;
}
