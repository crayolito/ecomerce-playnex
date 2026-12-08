import "server-only";
import { cache } from "react";
import { getSession } from "../../../lib/session/get-session";

/**
 * Sesión del request de `/cuenta` deduplicada por render (`React.cache`).
 * Lee cookies: usala SOLO dentro de `<Suspense>` (cacheComponents).
 */
export const getCuentaSession = cache(async () => getSession());
