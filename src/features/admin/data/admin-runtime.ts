import "server-only";
import { headers } from "next/headers";
import { invalidateCatalog } from "../../../lib/cache/catalog-cache";
import { getPool } from "../../../lib/db/pool";
import { getSession } from "../../../lib/session/get-session";
import type { AdminDeps } from "./admin-mutation";

/** Dependencias reales de las Server Actions admin (sesión por cookie, pool de app, caché de Next). */
export function adminDeps(): AdminDeps {
  return {
    getSession: () => getSession(),
    // Detrás del proxy (Traefik) la IP del cliente llega en x-forwarded-for; solo se usa para audit.
    getIp: async () => (await headers()).get("x-forwarded-for"),
    pool: getPool(),
    invalidate: invalidateCatalog,
  };
}
