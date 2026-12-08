import { CATALOG_UNAVAILABLE } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";

/**
 * Frontera de lectura del catálogo: un error de negocio pasa tal cual; cualquier otra falla
 * (BD caída, timeout) se loguea y sale como `CATALOG_UNAVAILABLE` para que la UI y los
 * Route Handlers hablen el contrato de errores en vez de filtrar internos.
 */
export async function guardCatalogRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof BusinessError) throw error;
    const unavailable = new BusinessError(CATALOG_UNAVAILABLE);
    console.error("catalog read failed", { correlationId: unavailable.correlationId, error });
    throw unavailable;
  }
}
