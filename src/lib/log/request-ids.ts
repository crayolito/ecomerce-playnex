import "server-only";
import { headers } from "next/headers";
import { type RequestIds, resolveRequestIdsFromHeaders } from "../errors/correlation";

/**
 * IDs de la request actual en Server Actions/RSC (D4): se leen de `headers()`
 * con la misma validación que en Route Handlers; sin estado de módulo.
 */
export async function getCurrentRequestIds(): Promise<RequestIds> {
  const h = await headers();
  return resolveRequestIdsFromHeaders((name) => h.get(name));
}
